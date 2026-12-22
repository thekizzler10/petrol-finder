// Made-up stations and prices, only used when someone chooses to try the app without real data.
const N = 24, DAYS = 40;
const wave = (i, d) => 178 + 14 * Math.sin((d + i) / 6) + (i * 7) % 13;
const iso = d => new Date(Date.now() - (DAYS - d) * 864e5).toLocaleDateString('en-CA');
const stations = Array.from({ length: N }, (_, i) => ({
  id: `s${i}`, name: `Sample station ${i + 1}`, brand: `Brand ${'ABCD'[i % 4]}`,
  address: `${i + 1} Example Road${i < 6 ? ', VIC 3000' : ''}`,
  lat: -37.814 + Math.sin(i * 2.4) * i * 0.006, lon: 144.963 + Math.cos(i * 2.4) * i * 0.008,
  p: { U91: +wave(i, DAYS - 1).toFixed(1), P95: +(wave(i, DAYS - 1) + 15).toFixed(1) },
}));
export const data = { sample: true, date: iso(DAYS - 1), fetchedAt: new Date().toISOString(), stations };
export const months = [{
  dates: Array.from({ length: DAYS }, (_, d) => iso(d)),
  prices: Object.fromEntries(stations.map((s, i) => [s.id, Array.from({ length: DAYS }, (_, d) => +wave(i, d).toFixed(1))])),
}];
