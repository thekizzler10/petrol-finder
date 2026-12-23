// Pure calculations, shared by the page and the tests.
import { brandOf } from './live.js';

export const ROAD_FACTOR = 1.3; // roads are roughly 30% longer than a straight line

export function straightKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Well-known offers anyone can tick. They are off until ticked.
export const OFFERS = [
  { id: 'linkt', brand: '7-Eleven', cents: 6, maxLitres: 120, note: 'Linkt Rewards' },
  { id: 'woolworths', brand: 'Ampol', cents: 4, maxLitres: null, note: 'Woolworths $30 shop' },
];

// 7-Eleven Price Lock: lasts 7 days, up to 150 litres, saves at most 25 cents a litre,
// and cannot be combined with another fuel discount.
export const LOCK_NOTE = 'your Price Lock';
export const LOCK = { days: 7, litres: 150, maxCents: 25 };
export const lockActive = (lock, fuel, now) => !!lock && lock.fuel === fuel && now >= lock.at && now < lock.at + LOCK.days * 864e5;

// The app offers the cheapest price among the five closest 7-Elevens.
export function lockOffer(stations, here, fuel) {
  return stations.filter(s => brandOf(s.brand || s.name) === '7-Eleven' && s.p[fuel] !== undefined)
    .sort((a, b) => straightKm(here, a) - straightKm(here, b)).slice(0, 5)
    .reduce((a, b) => (!a || b.p[fuel] < a.p[fuel] ? b : a), null);
}

// The single best discount that applies. Discounts are not added together.
export function bestDiscount(station, discounts, litres, lockedAt = null, price = 0) {
  const brand = brandOf(station.brand).toLowerCase();
  let best = null;
  for (const d of discounts) {
    if (!d.on || !(d.cents > 0) || brandOf(d.brand).toLowerCase() !== brand) continue;
    const saves = d.cents * Math.min(litres, d.maxLitres || Infinity) / 100;
    if (!best || saves > best.saves) best = { ...d, saves };
  }
  if (lockedAt !== null && brand === '7-eleven') {
    const cents = Math.round(Math.min(price - lockedAt, LOCK.maxCents) * 10) / 10;
    const saves = cents * Math.min(litres, LOCK.litres) / 100;
    if (cents > 0 && (!best || saves > best.saves)) best = { brand: station.brand, cents, note: LOCK_NOTE, saves };
  }
  return best;
}

// Victorian stations set each day's maximum price at 6am. Until the next 6am a price can only fall.
const melbourneClock = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function minuteOfDay(t) {
  const part = Object.fromEntries(melbourneClock.formatToParts(t).map(x => [x.type, +x.value]));
  return part.hour * 60 + part.minute;
}
export function lastReset(t) {
  const at = Math.floor(t / 6e4) * 6e4 - (minuteOfDay(t) - 360 + 1440) % 1440 * 6e4;
  return at + (360 - minuteOfDay(at)) * 6e4; // puts back the hour when daylight saving changed in between
}
export const nextReset = t => lastReset(lastReset(t) + 26 * 36e5);

// Cents a litre added when ranking a price that may have gone up since it was seen. These are rules of thumb.
export function ageRisk(seen, now) {
  if (seen === undefined) return 0;
  if (!seen) return 5; // the source gave no time
  const reset = lastReset(now);
  return seen >= reset ? 0 : Math.min(8, 2 + Math.floor((reset - seen) / 864e5));
}

// Accepts 189.9 or 1.899 and returns cents a litre, or null.
export function parsePrice(text) {
  const n = Number(String(text).trim().replace(/^\$/, '') || NaN), cents = Math.round((n < 10 ? n * 100 : n) * 10) / 10;
  return cents >= 50 && cents <= 500 ? cents : null;
}

export const stillHolds = (at, now) => at <= now && now < nextReset(at);

// Puts prices the user checked over the listed ones, unless the listed one is newer.
export function withChecked(stations, checked, dataTime = 0, now = Date.now()) {
  return stations.map(s => {
    const out = { ...s, p: { ...s.p }, seen: { ...s.seen }, mine: {} };
    for (const [fuel, c] of Object.entries(checked[s.id] ?? {})) {
      if (!stillHolds(c.at, now) || c.at < (s.seen?.[fuel] ?? dataTime)) continue;
      out.p[fuel] = c.price; out.seen[fuel] = c.at; out.mine[fuel] = true;
    }
    return out;
  });
}

// Stations the user typed in themselves. Their distance only makes sense near where they were added.
export const typedStations = (typed, here, now = Date.now()) => typed.filter(t => stillHolds(t.at, now) && straightKm(here, t) < 2)
  .map(t => ({ id: t.id, name: t.name, brand: brandOf(t.name), address: '', lat: t.lat, lon: t.lon, km: t.km, p: { [t.fuel]: t.price }, seen: { [t.fuel]: t.at }, mine: { [t.fuel]: true } }));

// Ranks stations by the whole trip: fuel after discount, plus fuel burned driving there and back.
// Older prices are ranked a little lower, but the costs shown never include that.
export function rank(stations, { here, fuel, litres, economy, radius, discounts, lock, dataTime, now = Date.now() }) {
  const lockedAt = lockActive(lock, fuel, now) ? lock.price : null;
  const rows = [];
  for (const s of stations) {
    const price = s.p[fuel];
    if (price === undefined) continue;
    const km = s.km ?? straightKm(here, s) * ROAD_FACTOR;
    if (km > radius) continue;
    const discount = bestDiscount(s, discounts, litres, lockedAt, price);
    const fill = price * litres / 100 - (discount?.saves ?? 0);
    const drive = 2 * km * economy / 100 * price / 100;
    // A locked price holds whatever the pump says, so its age doesn't matter.
    const risk = discount?.note === LOCK_NOTE ? 0 : ageRisk(s.seen?.[fuel] ?? dataTime, now);
    const total = fill + drive;
    rows.push({ s, price, km, discount, fill, drive, risk, total, score: total + risk * litres / 100, net: fill / litres * 100 });
  }
  const nearest = rows.reduce((a, b) => (!a || b.km < a.km ? b : a), null);
  for (const r of rows) r.saving = nearest.total - r.total;
  return { rows: rows.sort((a, b) => a.score - b.score || a.km - b.km), nearest };
}

// Finds the centre of the stations whose address contains a suburb or postcode.
export function findPlace(stations, text) {
  const q = text.trim().toLowerCase();
  if (q.length < 3) return null;
  const word = new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
  const hits = stations.filter(s => word.test(s.address.toLowerCase()));
  if (!hits.length) return null;
  const mid = k => hits.map(s => s[k]).sort((a, b) => a - b)[hits.length >> 1];
  return { lat: mid('lat'), lon: mid('lon'), label: text.trim() };
}

// The median and lowest pump price per day across the given stations.
export function trend(months, ids) {
  const out = [];
  for (const m of months) {
    const rows = ids.map(id => m.prices[id]).filter(Boolean);
    m.dates.forEach((date, i) => {
      const v = rows.map(r => r[i]).filter(x => x != null).sort((a, b) => a - b);
      if (v.length) out.push({ date, low: v[0], mid: v[v.length >> 1] });
    });
  }
  return out;
}

export const MIN_DAYS = 28; // no buying advice until a few weeks are saved

export function timing(days) {
  if (days.length < MIN_DAYS) return { ready: false, days: days.length };
  const recent = days.slice(-60), now = recent.at(-1).mid;
  const v = recent.map(d => d.mid), low = Math.min(...v), high = Math.max(...v);
  const where = high - low < 3 ? 'flat' : (now - low) / (high - low);
  const verdict = where === 'flat' ? 'steady' : where <= 0.25 ? 'low' : where >= 0.75 ? 'high' : 'middle';
  return { ready: true, days: recent.length, now, low, high, verdict };
}
