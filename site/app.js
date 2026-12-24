import { rank, findPlace, trend, timing, MIN_DAYS, OFFERS, LOCK, lockActive, lockOffer, parsePrice, stillHolds, withChecked, typedStations } from './logic.js';
import { livePrices, explain, merge, brandOf, brandNames, MAX_SEARCHES } from './live.js';

const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const money = n => `$${n.toFixed(2)}`;
const day = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });

const defaults = { fuel: 'U91', litres: 45, economy: 8, radius: 30, discounts: [], place: '', key: '', offers: [], lock: null, checked: {}, typed: [], used: { month: '', n: 0 } };
let my = { ...defaults };
try { my = { ...defaults, ...JSON.parse(localStorage.getItem('petrol')) }; } catch { /* start fresh */ }
for (const id in my.checked) if (!Object.values(my.checked[id]).some(c => stillHolds(c.at, Date.now()))) delete my.checked[id];
my.typed = my.typed.filter(t => stillHolds(t.at, Date.now()));
let real = null; // the user's own typed prices, set aside while made-up stations are showing
const remember = () => { try { localStorage.setItem('petrol', JSON.stringify({ ...my, ...real })); } catch { /* private browsing */ } };

let data = null, months = [], here = null, shown = 15, live = null;
const dataTime = () => data && !data.sample ? Date.parse(data.fetchedAt) - 864e5 : undefined; // the daily feed runs a day behind
const listed = () => withChecked(live ?? data?.stations ?? [], my.checked, dataTime());
const stations = () => [...listed(), ...(here ? typedStations(my.typed, here) : [])];
const ranked = () => rank(stations(), { here, ...my, discounts: allDiscounts(), dataTime: dataTime() });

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
  drawUsed();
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
  if (my.key && !data.sample) checkLive();
}

function ago(t) {
  const h = Math.max(0, (Date.now() - t) / 36e5);
  return h < 1 ? 'under 1 h ago' : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
}
function age(s) {
  const t = s.seen?.[my.fuel];
  if (s.mine?.[my.fuel]) return `You checked ${ago(t)}`;
  if (t === 0) return 'Update time unknown';
  return t ? `Updated ${ago(t)}` : `Price from ${day(data.date)}`;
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

const directions = s => Object.assign(el('a', 'Directions'), { href: `https://www.google.com/maps/dir/?api=1&destination=${s.km === undefined ? `${s.lat},${s.lon}` : encodeURIComponent(s.name)}`, target: '_blank', rel: 'noopener' });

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
  const offer = here ? lockOffer(listed(), here, my.fuel) : null;
  if (!offer) { $('lock-advice').textContent = 'Load 7-Eleven prices near you to see what a lock might cost.'; return; }
  const t = timing(trend(months, stations().map(s => s.id).filter(id => months.some(m => m.prices[id]))));
  const when = !t.ready ? `Advice on when to lock starts after ${MIN_DAYS} days of saved prices.`
    : { low: 'Prices are near their recent low, so this looks like a good time to lock.', high: 'Prices are near their recent high, so waiting is probably better.', middle: 'Prices are mid-range.', steady: 'Prices have barely moved, so a lock is unlikely to save much.' }[t.verdict];
  $('lock-advice').textContent = `7-Eleven would probably offer about ${offer.p[my.fuel].toFixed(1)} (${offer.name}). ${when}`;
}

// A price box with Save, plus Same when there is a listed price to agree with.
function editor(r, id) {
  const form = el('form', '', 'edit'), note = el('p');
  const input = Object.assign(el('input'), { id, inputMode: 'decimal', placeholder: r.price.toFixed(1), ariaLabel: `Current price at ${r.s.name}, cents a litre` });
  const same = Object.assign(el('button', 'Same', 'plain'), { type: 'button', ariaLabel: `Price at ${r.s.name} is the same` });
  const save = price => {
    const at = Date.now(), own = my.typed.find(t => t.id === r.s.id);
    if (own) Object.assign(own, { price, at });
    else my.checked[r.s.id] = { ...my.checked[r.s.id], [my.fuel]: { price, at } };
    remember(); draw();
  };
  same.addEventListener('click', () => save(r.price));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const price = parsePrice(input.value);
    if (price === null) note.textContent = 'Type a price such as 189.9.'; else save(price);
  });
  form.append(input, el('button', 'Save'), same, note);
  return form;
}

const open = new Set();
function row(r, nearest, low, span) {
  const li = el('li'), box = el('details'), head = el('summary'), text = el('span'), more = el('div', '', 'more');
  const third = span < 0.5 ? 1 : Math.min(2, Math.floor((r.net - low) / span * 3));
  const cost = el('span', '', `cost ${['low', 'mid', 'high'][third]}`);
  const diff = r === nearest ? 'Nearest to you' : r.saving >= 0.005 ? `Saves ${money(r.saving)}` : `Costs ${money(-r.saving)} more`;
  text.append(el('strong', r.s.name), ...(r.s.address ? [el('small', street(r.s))] : []), el('small', `${r.km.toFixed(1)} km, ${diff[0].toLowerCase()}${diff.slice(1)}`), el('small', age(r.s), r.risk ? 'stale' : ''));
  cost.append(el('b', r.net.toFixed(1)), el('small', `${money(r.total)} all up`));
  head.append(badge(r.s), text, cost);
  if (r.s.address) more.append(el('p', r.s.address));
  if (r.discount) more.append(el('p', `${r.price.toFixed(1)} at the pump, less ${r.discount.cents}c${r.discount.note ? ` (${r.discount.note})` : ''}`));
  if (r.risk) more.append(el('p', `This price may be out of date, so it's ranked as if it were ${r.risk}c dearer.`));
  more.append(directions(r.s), editor(r, `e-${r.s.id}`));
  if (my.typed.some(t => t.id === r.s.id)) {
    const gone = Object.assign(el('button', 'Remove station', 'plain'), { type: 'button' });
    gone.style.marginTop = '8px';
    gone.addEventListener('click', () => { my.typed = my.typed.filter(t => t.id !== r.s.id); remember(); draw(); });
    more.append(gone);
  }
  box.open = open.has(r.s.id);
  box.addEventListener('toggle', () => { if (box.open) open.add(r.s.id); else open.delete(r.s.id); });
  box.append(head, more); li.append(box);
  return li;
}

function draw() {
  drawLock();
  const { rows, nearest } = here && stations().length ? ranked() : { rows: [] };
  $('board').hidden = $('results').hidden = $('confirm').hidden = !rows.length;
  $('addown').hidden = !here;
  drawTiming(rows.map(r => r.s.id));
  if (!rows.length) {
    if (here && stations().length) $('msg').textContent = `No stations with this fuel within ${my.radius} km. Try a longer drive under Setup.`;
    return;
  }
  const top = rows[0];
  const why = top === nearest ? "It's also your nearest station."
    : top.saving >= 0.005 ? `Saves ${money(top.saving)} compared with ${nearest.s.name}, your nearest, after paying for the drive.`
    : `${nearest.s.name} is nearer, but its price may be out of date.`;
  const name = el('div', '', 'name'), price = el('div', '', 'price'), text = el('div', '', 'why');
  const title = el('span', top.s.name);
  if (top.s.address) title.append(el('small', street(top.s)));
  name.append(badge(top.s), title);
  price.append(el('b', top.net.toFixed(1)), el('span', top.discount ? `cents a litre\nafter ${top.discount.cents}c off` : 'cents a litre'));
  text.append(el('p', `${top.km.toFixed(1)} km away${top.discount ? `, ${top.price.toFixed(1)} at the pump` : ''}`, 'facts'), el('p', why), el('p', age(top.s), top.risk ? 'stale' : ''), directions(top.s));
  $('board').replaceChildren(name, price, text);

  const three = rows.slice(0, 3), done = three.filter(r => r.s.mine?.[my.fuel]).length;
  $('top3').replaceChildren(...three.map((r, i) => {
    const li = el('li'), mine = r.s.mine?.[my.fuel];
    li.append(el('strong', r.s.name), ...(r.s.address ? [el('small', street(r.s), 'at')] : []), el('small', `${mine ? 'You entered' : 'Listed at'} ${r.price.toFixed(1)}. ${age(r.s)}.`), editor(r, `c-${i}`));
    return li;
  }));
  $('checked').textContent = done === three.length ? `All ${done} checked. Your prices are kept until 6am.` : done ? `${done} of ${three.length} checked. The order updates as you go.` : '';

  $('basis').textContent = `For ${my.litres} L plus the return drive. Green is cheapest, red is dearest. Tap a station for more.`;
  const nets = rows.map(r => r.net), low = Math.min(...nets), span = Math.max(...nets) - low;
  $('list').replaceChildren(...rows.slice(0, shown).map(r => row(r, nearest, low, span)));
  $('more').hidden = rows.length <= shown;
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
$('check').addEventListener('click', async () => {
  if (data?.sample) { $('msg').textContent = "These are made-up prices, so there's nothing to check."; return; }
  $('check').disabled = true; $('msg').textContent = 'Finding you…';
  try {
    here = await locate(); live = null;
    $('msg').textContent = 'Measuring from your current location.';
    draw();
    await checkLive();
  } catch (e) { $('msg').textContent = e.message; }
  finally { $('check').disabled = false; }
});
$('own').addEventListener('submit', e => {
  e.preventDefault();
  const price = parsePrice($('o-price').value), at = Date.now();
  $('o-msg').textContent = price === null ? 'Type a price such as 189.9.' : '';
  if (price === null) return;
  my.typed.push({ id: `t:${at}`, name: $('o-name').value.trim(), km: +$('o-km').value, price, fuel: my.fuel, at, lat: here.lat, lon: here.lon });
  remember(); e.target.reset(); draw();
  $('o-msg').textContent = 'Added. It stays in the ranking until 6am.';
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
const month = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const usedNow = () => my.used.month === month() ? my.used.n : 0;
const FREE = 1000;
function drawUsed() { $('used').textContent = usedNow() ? `About ${usedNow()} used on this device this month.` : ''; }

async function checkLive() {
  if (!my.key) {
    if (!stations().length) $('msg').textContent = 'Found you, but there are no prices yet. Add a Google Maps key under Setup, or add a station below.';
    return;
  }
  if (usedNow() + MAX_SEARCHES > FREE) { $('msg').textContent = "Not checking Google, because you've used about all of this month's free searches."; return; }
  const from = here;
  $('msg').textContent = 'Checking current prices…';
  try {
    const best = data ? ranked().rows.filter(r => r.s.km === undefined).slice(0, 10).map(r => r.s) : [];
    const found = await livePrices(my.key, here, my.radius, best, () => { my.used = { month: month(), n: usedNow() + 1 }; });
    if (from !== here) return;
    const priced = found.filter(g => g.p[my.fuel] !== undefined).length;
    live = merge(data?.stations ?? [], found, dataTime() ?? 0);
    const why = priced || !found.length ? '' : ` ${await explain(my.key, found)}`;
    if (from !== here) return;
    if (live.length) $('empty').hidden = true;
    draw();
    $('asof').textContent = `Google prices for ${priced} of ${found.length} stations`;
    $('msg').textContent = why.trim();
  } catch (e) { $('msg').textContent = `Couldn't get current prices: ${e.message}`; }
  finally { remember(); drawUsed(); }
}
$('key').addEventListener('change', () => { my.key = $('key').value.trim(); remember(); });
$('more').addEventListener('click', () => { shown += 15; draw(); });
$('sample').addEventListener('click', async () => {
  const s = await import('./sample.js');
  real = { checked: my.checked, typed: my.typed }; my.checked = {}; my.typed = [];
  data = s.data; months = s.months; live = null;
  ready();
  $('where').value = '3000';
  goTo('3000');
});
addEventListener('resize', () => { if (here && $('chart').clientWidth) draw(); });
function show() {
  const views = [...document.querySelectorAll('[data-view]')], name = views.find(v => `#${v.dataset.view}` === location.hash)?.dataset.view ?? 'prices';
  for (const v of views) v.hidden = v.dataset.view !== name;
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.hash === `#${name}`);
  scrollTo(0, 0);
  if (name === 'timing') draw();
}
addEventListener('hashchange', show);
show();
start();
