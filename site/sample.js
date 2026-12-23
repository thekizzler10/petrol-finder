// Made-up stations and prices, only used when someone chooses to try the app without real data.
const N = 24, DAYS = 40, HOUR = 36e5;
const BRANDS = ['7-Eleven', 'Ampol', 'Shell', 'BP', 'United', 'Mobil'];
const AGES = [2, 5, 30, 1, 9, 80, 3]; // hours since each price was seen
const wave = (i, d) => 178 + 14 * Math.sin((d + i % 3) / 6) + (i * 7) % 13 - Math.min(i, 12);
const iso = d => new Date(Date.now() - (DAYS - d) * 864e5).toLocaleDateString('en-CA');
const stations = Array.from({ length: N }, (_, i) => ({
  id: `s${i}`, name: `${BRANDS[i % 6]} Sample ${i + 1}`, brand: BRANDS[i % 6],
  address: `${i + 1} Example Road${i < 6 ? ', VIC 3000' : ''}`,
  lat: -37.814 + Math.sin(i * 2.4) * (i + 2) * 0.006, lon: 144.963 + Math.cos(i * 2.4) * (i + 2) * 0.008,
  p: { U91: +wave(i, DAYS - 1).toFixed(1), P95: +(wave(i, DAYS - 1) + 15).toFixed(1) },
  seen: { U91: Date.now() - AGES[i % 7] * HOUR, P95: Date.now() - AGES[i % 7] * HOUR },
}));
export const data = { sample: true, date: iso(DAYS - 1), fetchedAt: new Date().toISOString(), stations };
export const months = [{
  dates: Array.from({ length: DAYS }, (_, d) => iso(d)),
  prices: Object.fromEntries(stations.map((s, i) => [s.id, Array.from({ length: DAYS }, (_, d) => +wave(i, d).toFixed(1))])),
}];
