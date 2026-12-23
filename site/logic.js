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
  { id: 'racv', brand: 'Ampol', cents: 5, maxLitres: 150, note: 'RACV app', warning: 'Reported to have ended on 21 September 2026. Check the RACV app before relying on it.' },
];

// 7-Eleven Price Lock: lasts 7 days, up to 150 litres, saves at most 25 cents a litre,
// and cannot be combined with another fuel discount.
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
    if (cents > 0 && (!best || saves > best.saves)) best = { brand: station.brand, cents, note: 'your Price Lock', saves };
  }
  return best;
}

// Ranks stations by the whole trip: fuel after discount, plus fuel burned driving there and back.
export function rank(stations, { here, fuel, litres, economy, radius, discounts, lock, now = Date.now() }) {
  const lockedAt = lockActive(lock, fuel, now) ? lock.price : null;
  const rows = [];
  for (const s of stations) {
    const price = s.p[fuel];
    if (price === undefined) continue;
    const km = straightKm(here, s) * ROAD_FACTOR;
    if (km > radius) continue;
    const discount = bestDiscount(s, discounts, litres, lockedAt, price);
    const fill = price * litres / 100 - (discount?.saves ?? 0);
    const drive = 2 * km * economy / 100 * price / 100;
    rows.push({ s, price, km, discount, fill, drive, total: fill + drive, net: fill / litres * 100 });
  }
  const nearest = rows.reduce((a, b) => (!a || b.km < a.km ? b : a), null);
  for (const r of rows) r.saving = nearest.total - r.total;
  return { rows: rows.sort((a, b) => a.total - b.total || a.km - b.km), nearest };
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
