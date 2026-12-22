// Fetches the latest Servo Saver snapshot and adds it to the saved history.
// Usage: FUEL_API_KEY=... node scripts/collect.mjs
//        node scripts/collect.mjs --from response.json   (offline, for testing)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const BASE = 'https://api.fuel.service.vic.gov.au/open-data/v1';
const DAY = 864e5;

export const melbourneDate = d => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(d);

// The open data is published about 24 hours late, so a snapshot fetched now describes yesterday.
export const priceDate = now => melbourneDate(new Date(now.getTime() - DAY));

// Prices are cents per litre. Anything outside this range is a typo or a placeholder.
const validPrice = p => typeof p === 'number' && p >= 50 && p <= 500;

export function buildSnapshot(prices, brands, now) {
  if (!Array.isArray(prices?.fuelPriceDetails)) throw new Error('Unexpected response: no fuelPriceDetails list');
  const brandNames = Object.fromEntries((brands?.brands ?? []).map(b => [b.id, b.name]));
  const stations = [];
  for (const { fuelStation: s, fuelPrices } of prices.fuelPriceDetails) {
    const lat = Number(s?.location?.latitude), lon = Number(s?.location?.longitude);
    if (!s?.id || !lat || !lon) continue;
    const p = {};
    for (const f of fuelPrices ?? []) if (f.isAvailable !== false && validPrice(f.price)) p[f.fuelType] = f.price;
    if (Object.keys(p).length) {
      stations.push({ id: s.id, name: s.name ?? 'Unnamed station', brand: brandNames[s.brandId] ?? '', address: s.address ?? '', lat, lon, p });
    }
  }
  if (!stations.length) throw new Error('No usable prices in the response; keeping the previous data');
  return { date: priceDate(now), fetchedAt: now.toISOString(), stations };
}

// A month of history is { dates: [...], prices: { stationId: [price or null per date] } }.
export function addToMonth(month, date, snapshot, fuel) {
  const dates = month?.dates ? [...month.dates] : [];
  const prices = structuredClone(month?.prices ?? {});
  let i = dates.indexOf(date);
  if (i < 0) {
    i = dates.findIndex(d => d > date);
    if (i < 0) i = dates.length;
    dates.splice(i, 0, date);
    for (const row of Object.values(prices)) row.splice(i, 0, null);
  } else {
    for (const row of Object.values(prices)) row[i] = null;
  }
  for (const s of snapshot.stations) {
    if (s.p[fuel] === undefined) continue;
    prices[s.id] ??= dates.map(() => null);
    prices[s.id][i] = s.p[fuel];
  }
  return { dates, prices };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

export async function save(dir, snapshot, fuels) {
  await mkdir(path.join(dir, 'history'), { recursive: true });
  const name = snapshot.date.slice(0, 7);
  for (const fuel of fuels) {
    const file = path.join(dir, 'history', `${fuel}-${name}.json`);
    await writeFile(file, JSON.stringify(addToMonth(await readJson(file, null), snapshot.date, snapshot, fuel)));
  }
  const index = await readJson(path.join(dir, 'index.json'), { months: [] });
  index.months = [...new Set([...index.months, name])].sort();
  index.fuels = fuels;
  await writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  await writeFile(path.join(dir, 'latest.json'), JSON.stringify(snapshot));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(route, key) {
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const res = await fetch(BASE + route, {
        headers: { 'User-Agent': 'petrol-finder/1.0', 'x-consumer-id': key, 'x-transactionid': randomUUID() },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) return await res.json();
      problem = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) throw Object.assign(new Error(`${route}: ${problem}`), { final: true });
    } catch (e) {
      if (e.final) throw e;
      problem ??= e.message;
    }
    if (attempt === 4) throw new Error(`${route}: ${problem} after ${attempt} tries`);
    await sleep(65_000 * attempt); // the documentation asks for a full minute after a 429
  }
}

async function main() {
  const from = process.argv.indexOf('--from');
  let prices, brands;
  if (from > 0) {
    ({ prices, brands } = JSON.parse(await readFile(process.argv[from + 1], 'utf8')));
  } else {
    const key = process.env.FUEL_API_KEY;
    if (!key) throw new Error('FUEL_API_KEY is not set');
    prices = await get('/fuel/prices', key);
    brands = await get('/fuel/reference-data/brands', key);
  }
  const snapshot = buildSnapshot(prices, brands, new Date());
  const dir = process.env.DATA_DIR ?? fileURLToPath(new URL('../site/data', import.meta.url));
  await save(dir, snapshot, (process.env.FUELS ?? 'U91').split(','));
  console.log(`Saved ${snapshot.stations.length} stations for ${snapshot.date}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
