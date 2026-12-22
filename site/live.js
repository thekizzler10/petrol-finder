// Live pump prices from Google Maps (Places API). The key stays in this browser and goes only to Google.
// Google's terms don't allow saving its place details, so nothing from here is stored.
import { straightKm } from './logic.js';

const TYPES = { U91: ['SP91', 'REGULAR_UNLEADED'], E10: ['SP91_E10', 'E10'], P95: ['SP95'], P98: ['SP98'], DSL: ['DIESEL'], PDSL: ['DIESEL_PLUS'], LPG: ['LPG'], E85: ['E85'] };
const BRANDS = [['7-Eleven', /7.?eleven/i], ['Ampol', /ampol|eg australia/i], ['Shell', /shell|reddy express/i], ['BP', /\bbp\b/i], ['United', /\bunited\b/i], ['Mobil', /mobil/i],
  ['Metro', /\bmetro\b/i], ['Liberty', /liberty/i], ['Caltex', /caltex/i], ['Costco', /costco/i], ['APCO', /\bapco\b/i], ['Vibe', /\bvibe\b/i]];
export const brandNames = BRANDS.map(b => b[0]);
export const brandOf = name => BRANDS.find(b => b[1].test(name))?.[0] ?? name;

export function readPlace(p) {
  const prices = {}, seen = {}, raw = [];
  for (const f of p.fuelOptions?.fuelPrices ?? []) {
    const fuel = Object.keys(TYPES).find(k => TYPES[k].includes(f.type));
    raw.push(`${f.type ?? 'no type'} ${f.price?.currencyCode ?? 'no currency'}${f.updateTime ? '' : ' no time'}`);
    const cents = (Number(f.price?.units ?? 0) + (f.price?.nanos ?? 0) / 1e9) * 100;
    if (!fuel || f.price?.currencyCode !== 'AUD' || cents < 50 || cents > 500) continue;
    prices[fuel] = Math.round(cents * 10) / 10;
    seen[fuel] = Date.parse(f.updateTime) || 0; // 0 means Google gave no time
  }
  const name = p.displayName?.text ?? 'Petrol station';
  return { id: `g:${p.id}`, name, brand: brandOf(name), address: p.formattedAddress ?? '', lat: p.location.latitude, lon: p.location.longitude, p: prices, seen, raw };
}

// Puts live prices over the delayed ones. The newer price wins for each fuel.
export function merge(stations, places, dataTime) {
  const out = stations.map(s => ({ ...s, p: { ...s.p }, seen: {} }));
  for (const g of places) {
    let match = null, gap = 0.12; // the same forecourt is rarely more than 120 m apart in the two sources
    for (const s of out) {
      if (s.id.startsWith('g:')) continue;
      const km = straightKm(s, g);
      if (km < gap && (brandOf(s.brand) === g.brand || brandOf(s.name) === g.brand)) { match = s; gap = km; }
    }
    if (!match) { if (Object.keys(g.p).length) out.push(g); continue; }
    for (const f in g.p) if (match.p[f] === undefined || g.seen[f] > dataTime) { match.p[f] = g.p[f]; match.seen[f] = g.seen[f]; }
  }
  return out;
}

async function check(res) {
  if (res.ok) return res.json();
  throw new Error(res.status === 429 ? 'the daily limit has been reached' : (await res.json().catch(() => null))?.error?.message ?? `HTTP ${res.status}`);
}

// When a search returns no prices at all, asks for one station by itself and says what came back.
export async function explain(key, places) {
  const raw = [...new Set(places.flatMap(g => g.raw))];
  if (raw.length) return `Google sent other fuels only: ${raw.join(', ')}.`;
  let one;
  try {
    one = readPlace(await check(await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(places[0].id.slice(2))}`, {
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'id,displayName,location,fuelOptions' },
    })));
  } catch (e) { return `Google sent no fuel details, and checking one station failed: ${e.message}`; }
  return one.raw.length ? `Google sent no fuel details in the search, but did for one station: ${one.raw.join(', ')}.`
    : 'Google sent the stations but no fuel details at all, even for a single station.';
}

export async function nearby(key, centre, metres) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.fuelOptions' },
    body: JSON.stringify({ includedTypes: ['gas_station'], maxResultCount: 20, rankPreference: 'DISTANCE', regionCode: 'AU',
      locationRestriction: { circle: { center: { latitude: centre.lat, longitude: centre.lon }, radius: metres } } }),
  });
  return ((await check(res)).places ?? []).map(readPlace);
}

// Each search returns 20 stations at most, so after the nearest ones, look again around
// the best far stations. Three searches at most, to stay inside Google's free allowance.
export async function livePrices(key, here, radiusKm, candidates) {
  const found = new Map();
  const search = async (at, m) => { for (const g of await nearby(key, at, m)) found.set(g.id, g); };
  await search(here, Math.min(radiusKm * 1000, 50000));
  let extra = 0;
  for (const c of candidates) {
    if (extra === 2) break;
    if ([...found.values()].some(g => straightKm(g, c) < 0.3)) continue;
    extra++;
    try { await search(c, 3000); } catch { break; }
  }
  return [...found.values()];
}
