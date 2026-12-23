import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildSnapshot, addToMonth, priceDate, save } from '../scripts/collect.mjs';
import { OFFERS, lockActive, lockOffer, rank, bestDiscount, findPlace, trend, timing, straightKm, lastReset, nextReset, ageRisk, parsePrice, withChecked, typedStations } from '../site/logic.js';
import { readPlace, merge, brandOf, livePrices, MAX_SEARCHES } from '../site/live.js';

const detail = (id, price, extra = {}) => ({
  fuelStation: { id, name: id, brandId: 'b1', address: '1 Main St, Carlton VIC 3000', location: { latitude: -37.81, longitude: 144.96 } },
  fuelPrices: [{ fuelType: 'U91', price, isAvailable: true, ...extra }],
});
const brands = { brands: [{ id: 'b1', name: 'Shell' }] };

test('price date is the previous day in Melbourne', () => {
  assert.equal(priceDate(new Date('2026-12-22T20:00:00Z')), '2026-12-22'); // 7am on the 23rd
  assert.equal(priceDate(new Date('2026-12-22T10:00:00Z')), '2026-12-21'); // 9pm on the 22nd
});
test('snapshot drops unavailable and nonsense prices', () => {
  const s = buildSnapshot({ fuelPriceDetails: [detail('a', 180), detail('b', 180, { isAvailable: false }), detail('c', 999.9), detail('d', null)] }, brands, new Date());
  assert.deepEqual(s.stations.map(x => x.id), ['a']);
  assert.equal(s.stations[0].brand, 'Shell');
});
test('empty or malformed responses are refused', () => {
  assert.throws(() => buildSnapshot({}, brands, new Date()));
  assert.throws(() => buildSnapshot({ fuelPriceDetails: [] }, brands, new Date()));
});
test('history aligns new, missing, repeated and late days', () => {
  const snap = o => ({ stations: Object.entries(o).map(([id, p]) => ({ id, p: { U91: p } })) });
  let m = addToMonth(null, '2026-12-01', snap({ a: 180 }), 'U91');
  m = addToMonth(m, '2026-12-03', snap({ b: 170 }), 'U91');
  m = addToMonth(m, '2026-12-02', snap({ a: 175 }), 'U91');
  m = addToMonth(m, '2026-12-03', snap({ b: 171 }), 'U91');
  assert.deepEqual(m, { dates: ['2026-12-01', '2026-12-02', '2026-12-03'], prices: { a: [180, 175, null], b: [null, null, 171] } });
});
test('files are written and re-read', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'petrol-'));
  for (const d of ['2026-11-30T20:00:00Z', '2026-12-01T20:00:00Z']) await save(dir, buildSnapshot({ fuelPriceDetails: [detail('a', 180)] }, brands, new Date(d)), ['U91']);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'index.json'))).months, ['2026-11', '2026-12']);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'history/U91-2026-12.json'))).dates, ['2026-12-01']);
});

const here = { lat: -37.8, lon: 144.96 };
const st = (id, km, price, brand = 'X') => ({ id, brand, address: '', lat: here.lat + km / 1.3 / 111.195, lon: here.lon, p: { U91: price } });
const opt = { here, fuel: 'U91', litres: 50, economy: 8, radius: 30, discounts: [] };

test('distance is sane', () => assert.ok(Math.abs(straightKm(here, st('a', 13, 1)) - 10) < 0.01));
test('a long drive for a small saving loses to the nearest station', () => {
  // 1c cheaper saves 50c; 40 km return at 8 L/100 km burns about $5.73
  assert.equal(rank([st('near', 1, 180), st('far', 20, 179)], opt).rows[0].s.id, 'near');
});
test('a long drive for a big saving wins, with the right arithmetic', () => {
  const { rows } = rank([st('near', 1, 200), st('far', 10, 170)], opt);
  assert.equal(rows[0].s.id, 'far');
  assert.ok(Math.abs(rows[0].total - (85 + 20 * 0.08 * 1.7)) < 0.01);
  assert.ok(Math.abs(rows[0].saving - (100 + 2 * 0.08 * 2 - 87.72)) < 0.01);
});
test('best discount wins, respects its cap and its switch, and does not stack', () => {
  const ds = [{ brand: 'shell', cents: 4, on: true }, { brand: 'Shell', cents: 10, maxLitres: 10, on: true }, { brand: 'Shell', cents: 50, on: false }];
  assert.equal(bestDiscount({ brand: 'Shell' }, ds, 50).saves, 2);
  assert.equal(bestDiscount({ brand: 'BP' }, ds, 50), null);
});
test('place search matches whole words and postcodes', () => {
  const s = [{ address: '1 Main St, Carlton VIC 3000', lat: 1, lon: 2 }, { address: '2 Rd, Kew VIC 3101', lat: 3, lon: 4 }];
  assert.equal(findPlace(s, 'carlton').lat, 1);
  assert.equal(findPlace(s, '3101').lat, 3);
  assert.equal(findPlace(s, 'Carl'), null);
});
test('timing waits for four weeks then judges', () => {
  const mk = a => a.map((mid, i) => ({ date: String(i), low: mid, mid }));
  assert.equal(timing(mk([1, 2, 3])).ready, false);
  assert.equal(timing(mk([...Array(27).fill(200), 170])).verdict, 'low');
  assert.equal(timing(mk([170, ...Array(27).fill(200)])).verdict, 'high');
  assert.equal(timing(mk(Array(28).fill(200))).verdict, 'steady');
  assert.deepEqual(trend([{ dates: ['d'], prices: { a: [1], b: [3], c: [null] } }], ['a', 'b', 'c', 'z']), [{ date: 'd', low: 1, mid: 3 }]);
});

const place = (id, name, lat, cents, updateTime = '2026-12-22T09:00:00Z', currencyCode = 'AUD') => ({
  id, displayName: { text: name }, formattedAddress: 'x', location: { latitude: lat, longitude: 144.96 },
  fuelOptions: { fuelPrices: [{ type: 'SP91', updateTime, price: { currencyCode, units: String(Math.floor(cents / 100)), nanos: Math.round(cents % 100 * 1e7) } }] },
});
test('Google places are read as cents, skipping other currencies', () => {
  assert.equal(readPlace(place('a', 'bp', -37.8, 195.9)).p.U91, 195.9);
  assert.deepEqual(readPlace(place('a', 'bp', -37.8, 195.9, undefined, 'USD')).p, {});
  assert.deepEqual(readPlace({ id: 'a', location: { latitude: 1, longitude: 2 } }).p, {});
});
test('live prices replace older ones, never newer ones, and match by brand and place', () => {
  const gov = [{ id: '1', name: 'BP Carlton', brand: 'BP', address: '', lat: -37.8, lon: 144.96, p: { U91: 180 } }];
  const when = Date.parse('2026-12-21T09:00:00Z');
  const run = (...g) => merge(gov, g.map(readPlace), when);
  assert.equal(run(place('a', 'bp', -37.8005, 190))[0].p.U91, 190);
  assert.equal(run(place('a', 'bp', -37.8005, 190, '2026-12-19T00:00:00Z'))[0].p.U91, 180);
  assert.equal(run(place('a', '7-Eleven', -37.8005, 190)).length, 2);
  assert.equal(run(place('a', 'bp', -37.81, 190)).length, 2);
  assert.equal(gov[0].p.U91, 180);
});
test('brand names agree across sources', () => {
  assert.equal(brandOf('Shell Reddy Express Example'), 'Shell');
  assert.equal(brandOf('United Petroleum Northtown'), 'United');
  assert.equal(bestDiscount({ brand: '7-Eleven Pty Ltd' }, [{ brand: '7-Eleven', cents: 4, on: true }], 50).saves, 2);
});

const t0 = Date.parse('2026-12-23T00:00:00Z');
const lock = { price: 170, at: t0, fuel: 'U91' };
const lockRank = (price, extra = {}) => rank([st('a', 1, price, '7-Eleven')], { ...opt, lock, now: t0 + 1000, ...extra }).rows[0];
test('a Price Lock lowers 7-Eleven, is capped at 25c and never stacks', () => {
  assert.equal(lockRank(190).fill, 85);
  assert.equal(lockRank(210).fill, 92.5);
  assert.equal(lockRank(165).discount, null);
  assert.equal(lockRank(172, { discounts: [OFFERS[0]].map(o => ({ ...o, on: true })) }).discount.note, 'Linkt Rewards');
  assert.equal(lockRank(190, { discounts: [{ ...OFFERS[0], on: true }] }).discount.note, 'your Price Lock');
  assert.equal(rank([st('b', 1, 190, 'Ampol')], { ...opt, lock, now: t0 }).rows[0].discount, null);
});
test('a lock lasts 7 days and only for its fuel', () => {
  assert.equal(lockActive(lock, 'U91', t0 + 7 * 864e5 - 1), true);
  assert.equal(lockActive(lock, 'U91', t0 + 7 * 864e5), false);
  assert.equal(lockActive(lock, 'P98', t0), false);
});
test('the likely lock price is the cheapest of the five closest 7-Elevens', () => {
  const s = [1, 2, 3, 4, 5, 6].map(k => st(`s${k}`, k, k === 6 ? 100 : 180 + k, '7-Eleven'));
  assert.equal(lockOffer([...s, st('x', 0, 90, 'BP')], here, 'U91').id, 's1');
});

const T = Date.parse;
test('the daily reset is 6am in Melbourne, including across daylight saving', () => {
  assert.equal(lastReset(T('2026-12-23T03:00:30Z')), T('2026-12-22T19:00:00Z')); // 2pm, reset at 6am the same day
  assert.equal(lastReset(T('2026-12-22T18:59:00Z')), T('2026-12-21T19:00:00Z')); // 5:59am belongs to the day before
  assert.equal(nextReset(T('2026-12-23T03:00:00Z')), T('2026-12-23T19:00:00Z'));
  assert.equal(nextReset(T('2026-04-04T09:00:00Z')), T('2026-04-04T20:00:00Z')); // clocks go back on 5 April
  assert.equal(nextReset(T('2026-10-03T09:00:00Z')), T('2026-10-03T19:00:00Z')); // clocks go forward on 4 October
});
const noon = T('2026-12-23T01:00:00Z');
test('older prices rank lower without changing the cost shown', () => {
  assert.equal(ageRisk(undefined, noon), 0);
  assert.equal(ageRisk(noon - 36e5, noon), 0);
  assert.equal(ageRisk(noon - 10 * 36e5, noon), 2);
  assert.equal(ageRisk(noon - 30 * 864e5, noon), 8);
  const old = { ...st('old', 1, 180), seen: { U91: noon - 3 * 864e5 } }, fresh = { ...st('fresh', 1, 182), seen: { U91: noon } };
  const { rows } = rank([old, fresh], { ...opt, now: noon });
  assert.deepEqual(rows.map(r => r.s.id), ['fresh', 'old']);
  assert.equal(rows[1].fill, 90);
});
test('typed prices accept cents or dollars and refuse nonsense', () => {
  assert.equal(parsePrice('189.9'), 189.9);
  assert.equal(parsePrice('$1.899'), 189.9);
  for (const bad of ['', 'abc', '20', '900']) assert.equal(parsePrice(bad), null);
});
test('a checked price wins until 6am unless a newer one arrives', () => {
  const run = (seen, now) => withChecked([{ ...st('a', 1, 180), seen: { U91: seen } }], { a: { U91: { price: 190, at: noon } } }, 0, now)[0].p.U91;
  assert.equal(run(noon - 1, noon + 36e5), 190);
  assert.equal(run(noon + 1, noon + 36e5), 180);
  assert.equal(run(noon - 1, noon + 24 * 36e5), 180);
});
test('a station typed in is ranked by its distance, with discounts, near where it was added', () => {
  const t = { id: 't', name: 'Ampol Example', km: 4, price: 180, fuel: 'U91', at: noon, ...here };
  const r = rank(typedStations([t], here, noon), { ...opt, now: noon, discounts: [{ ...OFFERS[1], on: true }] }).rows[0];
  assert.equal(r.km, 4);
  assert.equal(r.fill, 88);
  assert.equal(typedStations([t], { lat: -37.7, lon: 144.96 }, noon).length, 0);
});
test('the live check searches wider, within its limit', async t => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (_, o) => {
    const c = JSON.parse(o.body).locationRestriction.circle.center;
    asked.push(c);
    return Response.json({ places: Array.from({ length: 20 }, (_, i) => ({ id: `${asked.length}-${i}`, location: { latitude: c.latitude + i * 0.002, longitude: c.longitude } })) });
  });
  let counted = 0;
  assert.equal((await livePrices('k', here, 30, [], () => counted++)).length, 100);
  assert.equal(counted, MAX_SEARCHES);
  assert.equal(new Set(asked.map(c => `${c.latitude},${c.longitude}`)).size, 5);
});
