import { rank, findPlace, trend, timing, MIN_DAYS, OFFERS, LOCK, lockActive, lockOffer } from './logic.js';
import { brandOf, brandNames } from './brands.js';

const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const money = n => `$${n.toFixed(2)}`;
const day = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });

const defaults = { fuel: 'U91', litres: 45, economy: 8, radius: 30, discounts: [], place: '', spot: null, offers: [], lock: null };
let my = { ...defaults };
try { my = { ...defaults, ...JSON.parse(localStorage.getItem('petrol')) }; } catch { /* start fresh */ }
const remember = () => { try { localStorage.setItem('petrol', JSON.stringify(my)); } catch { /* private browsing */ } };
// Earlier versions checked Google for live prices. Clear the key and typed prices they saved.
for (const old of ['key', 'used', 'checked', 'typed']) if (old in my) { delete my[old]; remember(); }

let data = null, months = [], here = null, shown = 15;
const stations = () => data?.stations ?? [];

async function load(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function start() {
  try { data = await load('data/latest.json'); }
  catch { $('asof').textContent = "Couldn't load prices. Check your connection and reload."; return; }
  if (!data) { $('asof').textContent = ''; $('empty').hidden = false; fillForms(); return; }
  await loadHistory();
  ready();
}

async function loadHistory() {
  months = [];
  try {
    const index = await load('data/index.json');
    if (!index?.fuels.includes(my.fuel)) return;
    months = (await Promise.all(index.months.slice(-3).map(m => load(`data/history/${my.fuel}-${m}.json`)))).filter(Boolean);
  } catch { /* the ranking still works without history */ }
}

function ready() {
  const age = Math.round((Date.now() - new Date(data.fetchedAt)) / 864e5);
  $('asof').textContent = data.sample ? 'Made-up stations and prices, for trying the app.'
    : `Prices from ${day(data.date)}.${age > 2 ? ` No update for ${age} days.` : ''}`;
  $('empty').hidden = true;
  fillForms();
  if (data.sample) return;
  if (my.place) goTo(my.place);
  else { if (my.spot) here = { ...my.spot, label: 'your last location' }; draw(); }
}

function fillForms() {
  const known = data?.sample ? [] : brandNames;
  const brands = [...new Set([...known, ...(data?.stations ?? []).map(s => s.brand && brandOf(s.brand)).filter(Boolean)])].sort();
  $('d-brand').replaceChildren(...brands.map(b => new Option(b, b)));
  const fuels = [...new Set([my.fuel, ...(data?.stations ?? []).flatMap(s => Object.keys(s.p))])].sort();
  const names = { U91: 'Unleaded 91', P95: 'Premium 95', P98: 'Premium 98', DSL: 'Diesel', PDSL: 'Premium diesel' };
  $('fuel').replaceChildren(...fuels.map(f => new Option(names[f] ?? f, f)));
  for (const k of ['fuel', 'litres', 'economy', 'radius']) $(k).value = my[k];
  $('where').value = my.place;
  drawOffers();
  drawDiscounts();
  drawLock();
}

function goTo(text) {
  const found = data && findPlace(data.stations, text);
  if (!found) { $('msg').textContent = data ? `No stations found with “${text}” in their address.` : 'Suburb search starts working once daily prices are being saved.'; return; }
  here = found;
  if (!data.sample) { my.place = text; my.spot = null; remember(); }
  $('msg').textContent = '';
  draw();
}

// "12 Example Rd, Carlton VIC 3000, Australia" becomes "Example Rd, Carlton", to tell apart stations with the same name.
function street(s) {
  const [road = '', suburb = ''] = s.address.split(',').map(t => t.trim());
  return [road.replace(/^\d[\w/-]*\s+(?=\D)/, ''), suburb.replace(/\s+VIC\b.*$/i, '')].filter(Boolean).join(', ');
}
const COLOURS = { '7-Eleven': ['7E', '#00704a'], Ampol: ['Am', '#1f3fae'], Shell: ['Sh', '#ffd500', '#7a0f0f'], BP: ['BP', '#007a33'], United: ['Un', '#d4401b'], Mobil: ['Mo', '#0b4ea2'], Costco: ['Co', '#b3122e'], Liberty: ['Li', '#23408e'], Metro: ['Me', '#6a2c91'] };
function badge(s) {
  const [text, back, ink = '#fff'] = COLOURS[brandOf(s.brand || s.name)] ?? [s.name.slice(0, 2), '#4a5d61'];
  const b = el('span', text, 'badge');
  b.style.background = back; b.style.color = ink; b.ariaHidden = 'true';
  return b;
}

const directions = s => Object.assign(el('a', 'Directions'), { href: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, target: '_blank', rel: 'noopener' });

const allDiscounts = () => [...OFFERS.filter(o => my.offers.includes(o.id)).map(o => ({ ...o, on: true })), ...my.discounts];

function drawOffers() {
  $('offers').replaceChildren(...OFFERS.map(o => {
    const li = el('li'), label = el('label'), text = el('span', `${o.brand}: ${o.cents}c off a litre${o.maxLitres ? `, up to ${o.maxLitres} L` : ''} (${o.note})`);
    const box = Object.assign(el('input'), { type: 'checkbox', checked: my.offers.includes(o.id) });
    box.addEventListener('change', () => { my.offers = box.checked ? [...my.offers, o.id] : my.offers.filter(i => i !== o.id); remember(); draw(); });
    label.append(box, text); li.append(label);
    return li;
  }));
}

function drawLock() {
  const locked = lockActive(my.lock, my.fuel, Date.now());
  const ends = locked && new Date(my.lock.at + LOCK.days * 864e5).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  $('lock-now').textContent = locked ? `Locked at ${my.lock.price.toFixed(1)} until ${ends}. The ranking counts it at 7-Eleven.`
    : my.lock && my.lock.fuel === my.fuel ? 'Your last lock has ended.' : 'No lock running.';
  $('lock-clear').hidden = !my.lock;
  const offer = here ? lockOffer(stations(), here, my.fuel) : null;
  if (!offer) { $('lock-advice').textContent = 'Set your location once daily prices are being saved to see what a lock might cost.'; return; }
  const t = timing(trend(months, localIds()));
  const when = !t.ready ? `Advice on when to lock starts after ${MIN_DAYS} days of saved prices.`
    : { low: 'Prices are near their recent low, so this looks like a good time to lock.', high: 'Prices are near their recent high, so waiting is probably better.', middle: 'Prices are mid-range.', steady: 'Prices have barely moved, so a lock is unlikely to save much.' }[t.verdict];
  $('lock-advice').textContent = `On ${day(data.date)} 7-Eleven would probably have offered about ${offer.p[my.fuel].toFixed(1)} (${offer.name}). ${when}`;
}

const open = new Set();
function row(r, nearest, low, span) {
  const li = el('li'), box = el('details'), head = el('summary'), text = el('span'), more = el('div', '', 'more');
  const third = span < 0.5 ? 1 : Math.min(2, Math.floor((r.net - low) / span * 3));
  const cost = el('span', '', `cost ${['low', 'mid', 'high'][third]}`);
  const diff = r === nearest ? 'Nearest to you' : r.saving >= 0.005 ? `Saves ${money(r.saving)}` : `Costs ${money(-r.saving)} more`;
  text.append(el('strong', r.s.name), ...(r.s.address ? [el('small', street(r.s))] : []), el('small', `${r.km.toFixed(1)} km, ${diff[0].toLowerCase()}${diff.slice(1)}`));
  cost.append(el('b', r.net.toFixed(1)), el('small', `${money(r.total)} all up`));
  head.append(badge(r.s), text, cost);
  if (r.s.address) more.append(el('p', r.s.address));
  if (r.discount) more.append(el('p', `${r.price.toFixed(1)} at the pump, less ${r.discount.cents}c${r.discount.note ? ` (${r.discount.note})` : ''}`));
  more.append(directions(r.s));
  box.open = open.has(r.s.id);
  box.addEventListener('toggle', () => { if (box.open) open.add(r.s.id); else open.delete(r.s.id); });
  box.append(head, more); li.append(box);
  return li;
}

// The stations that count as local, or every station until a location is set.
const ranked = () => here && stations().length ? rank(stations(), { here, ...my, discounts: allDiscounts() }) : { rows: [] };
const localIds = () => here ? ranked().rows.map(r => r.s.id) : stations().map(s => s.id);

function draw() {
  drawLock();
  drawTiming();
  const { rows, nearest } = ranked();
  $('results').hidden = !rows.length;
  $('nowhere').hidden = !data || !!rows.length;
  if (!rows.length) {
    if (here && stations().length) $('msg').textContent = `No stations with this fuel within ${my.radius} km. Try a longer drive under Setup.`;
    return;
  }
  $('basis').textContent = `${data.sample ? 'Made-up prices' : `Prices from ${day(data.date)}`}, for ${my.litres} L plus the return drive. Green was cheapest, red was dearest.`;
  const nets = rows.map(r => r.net), low = Math.min(...nets), span = Math.max(...nets) - low;
  $('list').replaceChildren(...rows.slice(0, shown).map(r => row(r, nearest, low, span)));
  $('more').hidden = rows.length <= shown;
}

const VERDICTS = {
  low: ['Good time to buy', 'Prices are near their recent low.'],
  high: ['Wait if you can', 'Prices are near their recent high. Buy only what you need.'],
  middle: ['Middle of the range', 'Prices are between their recent low and high.'],
  steady: ['No rush', 'Prices have barely moved, so timing makes little difference.'],
};
function drawTiming() {
  const days = trend(months, localIds()), t = timing(days), last = days.at(-1);
  $('board').hidden = !last;
  $('history').hidden = days.length < 2;
  if (!last) return;
  const price = el('div', '', 'price'), text = el('div', '', 'why');
  const [title, why] = t.ready ? VERDICTS[t.verdict] : ['Still learning', `${t.days} of ${MIN_DAYS} days saved. Buying advice starts at ${MIN_DAYS}.`];
  price.append(el('b', last.mid.toFixed(1)), el('span', 'cents a litre,\ntypical pump price'));
  text.append(el('p', why), el('p', `${here ? `Within ${my.radius} km of ${here.label}` : 'Across all of Victoria. Set your location for local prices'}.`));
  $('board').replaceChildren(el('div', title, 'name'), price, text);
  $('range').textContent = t.ready ? `Over the last ${t.days} days it ranged from ${t.low.toFixed(1)} to ${t.high.toFixed(1)}.` : '';
  if (days.length > 1 && $('chart').clientWidth) drawChart(days.slice(-60));
}

function drawChart(days) {
  const svg = $('chart'), w = svg.clientWidth, H = 190, ns = 'http://www.w3.org/2000/svg';
  const v = days.map(d => d.mid), lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const x = i => 48 + i * (w - 60) / (days.length - 1), y = p => 20 + (hi - p) / span * (H - 60);
  const add = (tag, at, text) => { const n = document.createElementNS(ns, tag); for (const k in at) n.setAttribute(k, at[k]); if (text) n.textContent = text; svg.append(n); };
  svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
  for (const p of hi - lo > 0 ? [hi, lo] : [hi]) { add('line', { x1: 48, x2: w - 12, y1: y(p), y2: y(p), stroke: 'var(--line)' }); add('text', { x: 0, y: y(p) + 5 }, p.toFixed(1)); }
  add('polyline', { points: v.map((p, i) => `${x(i)},${y(p)}`).join(' '), fill: 'none', stroke: 'var(--link)', 'stroke-width': 3, 'stroke-linejoin': 'round' });
  add('circle', { cx: x(v.length - 1), cy: y(v.at(-1)), r: 5, fill: 'var(--hot)' });
  const short = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  add('text', { x: 48, y: H - 6 }, short(days[0].date));
  add('text', { x: w - 12, y: H - 6, 'text-anchor': 'end' }, short(days.at(-1).date));
}

function drawDiscounts() {
  $('discounts').replaceChildren(...my.discounts.map((d, i) => {
    const li = el('li'), label = el('label'), box = Object.assign(el('input'), { type: 'checkbox', checked: d.on });
    box.addEventListener('change', () => { d.on = box.checked; remember(); draw(); });
    label.append(box, `${d.brand}: ${d.cents}c off a litre${d.maxLitres ? `, up to ${d.maxLitres} L` : ''}${d.note ? ` (${d.note})` : ''}`);
    const remove = Object.assign(el('button', 'Remove'), { type: 'button', ariaLabel: `Remove ${d.brand} discount` });
    remove.addEventListener('click', () => { my.discounts.splice(i, 1); remember(); drawDiscounts(); draw(); });
    li.append(label, remove);
    return li;
  }));
}

$('place').addEventListener('submit', e => { e.preventDefault(); goTo($('where').value); });
const locate = () => new Promise((ok, fail) => {
  if (!navigator.geolocation) { fail(new Error('This browser cannot share your location. Search for a suburb instead.')); return; }
  navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude }),
    () => fail(new Error("Couldn't get your location. Allow it in your browser settings, or search for a suburb.")), { timeout: 15000, maximumAge: 60000 });
});
$('locate').addEventListener('click', async () => {
  if (data?.sample) { $('msg').textContent = "These are made-up stations, so your location isn't used."; return; }
  $('locate').disabled = true; $('msg').textContent = 'Finding you…';
  try {
    const at = await locate();
    here = { ...at, label: 'your location' };
    my.spot = { lat: +at.lat.toFixed(2), lon: +at.lon.toFixed(2) }; my.place = ''; $('where').value = ''; // about 1 km, enough for next time
    remember();
    $('msg').textContent = data ? '' : 'Location saved for when daily prices start.';
    draw();
  } catch (e) { $('msg').textContent = e.message; }
  finally { $('locate').disabled = false; }
});
$('lock').addEventListener('submit', e => {
  e.preventDefault();
  const at = $('lock-at').value ? new Date($('lock-at').value).getTime() : Date.now();
  my.lock = { price: +$('lock-price').value, at, fuel: my.fuel };
  remember(); e.target.reset(); draw();
});
$('lock-clear').addEventListener('click', () => { my.lock = null; remember(); draw(); });
$('add').addEventListener('submit', e => {
  e.preventDefault();
  if (!$('d-brand').value) return;
  my.discounts.push({ brand: $('d-brand').value, cents: +$('d-cents').value, maxLitres: +$('d-max').value || null, note: $('d-note').value.trim(), on: true });
  remember(); e.target.reset(); drawDiscounts(); draw();
});
for (const k of ['litres', 'economy', 'radius']) $(k).addEventListener('change', () => {
  if (!$(k).value || !$(k).checkValidity()) { $(k).value = my[k]; return; }
  my[k] = +$(k).value; remember(); draw();
});
$('fuel').addEventListener('change', async () => { my.fuel = $('fuel').value; remember(); if (!data?.sample) await loadHistory(); draw(); });
$('more').addEventListener('click', () => { shown += 15; draw(); });
$('sample').addEventListener('click', async () => {
  const s = await import('./sample.js');
  data = s.data; months = s.months;
  ready();
  $('where').value = '3000';
  goTo('3000');
});
addEventListener('resize', () => { if ($('chart').clientWidth) drawTiming(); });
function show() {
  const names = ['cycle', 'stations', 'setup'], name = names.find(n => `#${n}` === location.hash) ?? 'cycle';
  for (const v of document.querySelectorAll('[data-view]')) v.hidden = !v.dataset.view.split(' ').includes(name);
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${name}`);
  scrollTo(0, 0);
  if (name === 'cycle') drawTiming();
}
addEventListener('hashchange', show);
show();
start();
