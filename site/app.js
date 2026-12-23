import { rank, findPlace, trend, timing, MIN_DAYS, OFFERS, LOCK, lockActive, lockOffer } from './logic.js';
import { livePrices, explain, merge, brandOf, brandNames } from './live.js';

const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const money = n => `$${n.toFixed(2)}`;
const day = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });

const defaults = { fuel: 'U91', litres: 45, economy: 8, radius: 30, discounts: [], place: '', key: '', offers: [], lock: null };
let my = { ...defaults };
try { my = { ...defaults, ...JSON.parse(localStorage.getItem('petrol')) }; } catch { /* start fresh */ }
const remember = () => { try { localStorage.setItem('petrol', JSON.stringify(my)); } catch { /* private browsing */ } };

let data = null, months = [], here = null, shown = 15, live = null;
const stations = () => live ?? data?.stations ?? [];

async function load(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function start() {
  try { data = await load('data/latest.json'); }
  catch { $('asof').textContent = "Couldn't load prices. Check your connection and reload."; return; }
  if (!data) { $('asof').textContent = 'Waiting for the first prices.'; $('empty').hidden = false; fillForms(); return; }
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
  if (my.place) goTo(my.place); else draw();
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
  $('key').value = my.key;
  $('live').hidden = !my.key;
  drawOffers();
  drawDiscounts();
  drawLock();
}

function goTo(text) {
  const found = data && findPlace(data.stations, text);
  if (!found) { $('msg').textContent = data ? `No stations found with “${text}” in their address.` : 'Suburb search needs the daily prices. Use your location for now.'; return; }
  here = found; live = null; if (!data.sample) { my.place = text; remember(); }
  $('msg').textContent = `Measuring from around ${found.label}.`;
  draw();
}

function age(s) {
  const t = s.seen?.[my.fuel];
  if (t === 0) return 'Google Maps, update time not given';
  if (!t) return data?.sample ? '' : `Price from ${day(data.date)}`;
  const h = Math.max(0, (Date.now() - t) / 36e5);
  return `Google Maps, updated ${h < 1 ? 'in the last hour' : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`}`;
}

const directions = s => Object.assign(el('a', 'Directions'), { href: `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, target: '_blank', rel: 'noopener' });

const allDiscounts = () => [...OFFERS.filter(o => my.offers.includes(o.id)).map(o => ({ ...o, on: true })), ...my.discounts];

function drawOffers() {
  $('offers').replaceChildren(...OFFERS.map(o => {
    const li = el('li'), label = el('label'), text = el('span', `${o.brand}: ${o.cents}c off a litre${o.maxLitres ? `, up to ${o.maxLitres} L` : ''} (${o.note})`);
    const box = Object.assign(el('input'), { type: 'checkbox', checked: my.offers.includes(o.id) });
    box.addEventListener('change', () => { my.offers = box.checked ? [...my.offers, o.id] : my.offers.filter(i => i !== o.id); remember(); draw(); });
    if (o.warning) text.append(el('small', o.warning));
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
  if (!offer) { $('lock-advice').textContent = 'Load 7-Eleven prices near you to see what a lock might cost.'; return; }
  const t = timing(trend(months, stations().map(s => s.id).filter(id => months.some(m => m.prices[id]))));
  const when = !t.ready ? `Advice on when to lock starts after ${MIN_DAYS} days of saved prices.`
    : { low: 'Prices are near their recent low, so this looks like a good time to lock.', high: 'Prices are near their recent high, so waiting is probably better.', middle: 'Prices are mid-range.', steady: 'Prices have barely moved, so a lock is unlikely to save much.' }[t.verdict];
  $('lock-advice').textContent = `7-Eleven would probably offer about ${offer.p[my.fuel].toFixed(1)} (${offer.name}). ${when}`;
}

function draw() {
  drawLock();
  const { rows, nearest } = here && stations().length ? rank(stations(), { here, ...my, discounts: allDiscounts() }) : { rows: [] };
  $('board').hidden = $('results').hidden = $('when').hidden = !rows.length;
  if (!rows.length) {
    if (here && stations().length) $('msg').textContent = `No stations with this fuel within ${my.radius} km. Try a longer drive.`;
    return;
  }
  const top = rows[0];
  const why = top === nearest ? 'It is also your nearest station, so no longer drive is worth it.'
    : `Saves ${money(top.saving)} compared with ${nearest.s.name}, your nearest, after paying for the drive.`;
  $('board').replaceChildren(el('strong', top.s.name), el('b', top.net.toFixed(1)),
    el('span', `cents a litre${top.discount ? ` after your discount (${top.price.toFixed(1)} at the pump)` : ''}, ${top.km.toFixed(1)} km away`), el('p', why), el('p', age(top.s)), directions(top.s));
  $('basis').textContent = `Filling ${my.litres} L, plus fuel for the return drive at ${my.economy} L per 100 km. Distances are estimates.`;
  $('list').replaceChildren(...rows.slice(0, shown).map(r => {
    const li = el('li');
    const name = el('strong', r.s.name);
    const diff = r === nearest ? 'Nearest to you' : r.saving >= 0.005 ? `Saves ${money(r.saving)}` : `Costs ${money(-r.saving)} more`;
    li.append(name, el('b', r.net.toFixed(1)),
      el('span', `${r.s.address} · ${r.km.toFixed(1)} km`), el('span', `${money(r.total)} all up`, 'r'));
    const left = el('span');
    if (r.discount) left.append(`${r.discount.cents}c off${r.discount.note ? ` (${r.discount.note})` : ''}, ${r.price.toFixed(1)} at the pump `);
    left.append(directions(r.s), ` ${age(r.s)}`);
    li.append(left, el('span', diff, `r${r.saving >= 0.005 ? ' good' : ''}`));
    return li;
  }));
  $('more').hidden = rows.length <= shown;
  drawTiming(rows.map(r => r.s.id));
}

function drawTiming(ids) {
  const days = trend(months, ids), t = timing(days);
  $('chart').toggleAttribute('hidden', days.length < 2);
  if (!t.ready) {
    $('verdict').textContent = `${t.days} of ${MIN_DAYS} days saved. Advice on timing starts once there are four weeks of local prices.`;
  } else {
    const range = `The typical local pump price is ${t.now.toFixed(1)}. Over ${t.days} days it has ranged from ${t.low.toFixed(1)} to ${t.high.toFixed(1)}.`;
    $('verdict').textContent = { low: 'Yes, prices are near their recent low. ', high: 'Prices are near their recent high. Buy only what you need if you can wait. ', middle: 'Prices are mid-range. ', steady: 'Prices have barely moved, so timing makes little difference. ' }[t.verdict] + range;
  }
  if (days.length > 1) drawChart(days.slice(-60));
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
$('gps').addEventListener('click', () => {
  if (!navigator.geolocation) { $('msg').textContent = 'This browser cannot share your location. Search for a suburb instead.'; return; }
  $('msg').textContent = 'Finding you…';
  navigator.geolocation.getCurrentPosition(p => {
    live = null;
    here = { lat: p.coords.latitude, lon: p.coords.longitude };
    $('msg').textContent = 'Measuring from your current location.';
    draw();
  }, () => { $('msg').textContent = "Couldn't get your location. Allow it in your browser settings, or search for a suburb."; }, { timeout: 15000, maximumAge: 60000 });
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
$('live').addEventListener('click', async () => {
  if (!here) { $('msg').textContent = 'Use your location or search for a suburb first.'; return; }
  const from = here;
  $('live').disabled = true; $('msg').textContent = 'Checking live prices…';
  try {
    const best = data ? rank(data.stations, { here, ...my, discounts: allDiscounts() }).rows.slice(0, 10).map(r => r.s) : [];
    const found = await livePrices(my.key, here, my.radius, best);
    if (from !== here) return;
    const priced = found.filter(g => g.p[my.fuel] !== undefined).length;
    live = merge(data?.stations ?? [], found, data ? Date.parse(data.fetchedAt) - 864e5 : 0);
    const why = priced || !found.length ? '' : ` ${await explain(my.key, found)}`;
    if (from !== here) return;
    if (live.length) $('empty').hidden = true;
    draw();
    $('msg').textContent = `Google Maps has prices for ${priced} of the ${found.length} stations checked.${why}`;
  } catch (e) { $('msg').textContent = `Couldn't get live prices: ${e.message}`; }
  finally { $('live').disabled = false; }
});
$('key').addEventListener('change', () => { my.key = $('key').value.trim(); remember(); $('live').hidden = !my.key; });
$('more').addEventListener('click', () => { shown += 15; draw(); });
$('sample').addEventListener('click', async () => {
  const s = await import('./sample.js');
  data = s.data; months = s.months; live = null;
  ready();
  $('where').value = '3000';
  goTo('3000');
});
addEventListener('resize', () => { if (here) draw(); });
start();
