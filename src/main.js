import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-extra-condensed';
import './style.css';
import { createStudio, toVec, toLatLon, DYES, SPLASH } from './studio.js';
import { dropsOf, endOf, storyAt, flashFor, formatBytes, formatMs, fileCount, FLASHES } from './trace.js';
import { kmBetween, fastestRoundTrip } from './places.js';
import { relocate } from './relocate.js';
import { PAGES } from './pages.js';
import * as sound from './sound.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPEEDS = [[1, '1×'], [10, '10×'], [50, '50×'], [200, '200×'], [1000, '1,000×']];
const DEFAULTS = { page: 'wikipedia', slow: 50, volume: 0.7, flash: null, dye: 'red', names: true, traffic: true, from: null };

let settings = { ...DEFAULTS };
try {
  const old = JSON.parse(localStorage.getItem('slow-motion-internet')) ?? {};
  for (const k in DEFAULTS) if (typeof old[k] === typeof DEFAULTS[k] || k === 'flash' || k === 'from') settings[k] = old[k] ?? DEFAULTS[k];
  if (!PAGES.some((p) => p.id === settings.page)) settings.page = DEFAULTS.page;
  if (!SPEEDS.some(([s]) => s === settings.slow)) settings.slow = DEFAULTS.slow;
  if (!FLASHES.includes(settings.flash) && settings.flash !== 0) settings.flash = null;
  const f = settings.from;
  if (!(f && typeof f.city === 'string' && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180)) settings.from = null;
} catch { /* storage can be blocked; the defaults do */ }
const save = () => { try { localStorage.setItem('slow-motion-internet', JSON.stringify(settings)); } catch { /* same */ } };

const studio = createStudio($('scene'));
let show = null; // the recording on stage, with everything worked out from it
let current = settings.page;
let time = 0;
let playing = false;
let paused = true; // stops everybody else too
let pings = [];
let request = 0;
let world = null; // connection times measured from cities around the globe
let cities = []; // every city that can be typed: { city, country, lat, lon, plain }
let others = []; // other readers, loading pages of their own
let watching = false;

// ---------- the recording ----------

const cache = new Map();
const fetchFile = (file) => {
  if (!cache.has(file)) {
    cache.set(file, fetch(file).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch((e) => { cache.delete(file); throw e; }));
  }
  return cache.get(file);
};
const fetchPage = (id) => fetchFile(`recordings/${id}.json`);

function stage(recording) {
  const home = toVec(recording.from.lat, recording.from.lon);
  const spots = recording.places.map((p) => toVec(p.lat, p.lon));
  const reach = Math.max(...spots.map((s) => s.angleTo(home)));
  // Servers in the reader's own city would sit exactly under it, so they step aside far enough to be seen.
  const step = Math.max(0.02, Math.min(0.1, reach * 0.16));
  const up = toVec(recording.from.lat + 90, recording.from.lon);
  let aside = 0;
  const shown = spots.map((s) => {
    if (s.angleTo(home) >= step) return s;
    const turn = 2.4 + 2.1 * aside++;
    return home.clone().addScaledVector(up.clone().applyAxisAngle(home, turn), step).normalize();
  });
  // Frame the places that sent nine files in ten; a stray tracker across the ocean shouldn't pull the camera away.
  const files = recording.places.map((_, i) => recording.requests.filter((r) => r.place === i).length);
  const framed = [home];
  let counted = 0;
  for (const i of files.map((_, k) => k).sort((a, b) => files[b] - files[a])) {
    if (counted >= recording.requests.length * 0.9) break;
    framed.push(shown[i]);
    counted += files[i];
  }
  const drops = dropsOf(recording);
  let longest = 0;
  for (const d of drops) longest = Math.max(longest, d.t1 - d.t0);
  const end = endOf(recording);
  let sum = 0;
  const arrivals = drops.filter((d) => d.kind === 'answer').sort((a, b) => a.t1 - b.t1).map((d) => [d.t1, sum += d.bytes]);
  // Crowns need room to be seen: arrivals within a few ms of each other share one, as big as all of them together.
  const crowns = new Map();
  const lastAt = new Map();
  for (const d of [...drops].sort((a, b) => a.t1 - b.t1)) {
    const spot = d.out ? d.place : 'home';
    const prev = lastAt.get(spot);
    if (prev && d.t1 - prev.t1 < 9) crowns.set(prev, crowns.get(prev) + d.bytes);
    else { crowns.set(d, d.bytes); lastAt.set(spot, d); }
  }
  const landings = drops.map((d, i) => {
    // Answers land all over the pool instead of on one spot.
    const a = i * 2.39996;
    const base = d.out ? shown[d.place] : home;
    const side = up.clone().applyAxisAngle(home, a);
    return { base, side, crown: crowns.get(d) ?? 0, spread: d.out ? 0 : Math.sqrt((i * 0.618) % 1) };
  });
  return { recording, home, shown, drops, landings, longest, end, arrivals, framed, paths: shown.map((s) => studio.route(home, s)) };
}

async function load(id, { play = !calm, instant = false, from = settings.from, remember = true, stay = false } = {}) {
  const mine = ++request;
  let recording;
  try { recording = await fetchPage(id); } catch {
    if (mine === request) toast('That recording didn’t load. Check your connection and pick it again.');
    return;
  }
  if (mine !== request) return;
  if (from) {
    if (world) recording = relocate(recording, world, from);
    else { from = null; toast('The city timings didn’t load, so this is the original recording.'); }
  }
  if (remember) { settings.page = id; settings.from = from; save(); }
  current = id;
  show = stage(recording);
  time = 0;
  pings = [];
  closeCard();
  if (!stay) studio.frame(show.home, show.framed);
  if (instant) { studio.view.q.copy(studio.goal.q); studio.view.alt = studio.goal.alt; }
  $('page-name').textContent = PAGES.find((p) => p.id === id).name;
  $('from-name').textContent = recording.from.city;
  const day = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const { rebuilt, requests } = recording;
  $('page-from').textContent = !rebuilt ? `Really recorded there on ${day(recording.recorded)}`
    : rebuilt.measured >= requests.length / 2 ? `Rebuilt from connections measured there on ${day(rebuilt.date)}`
      : 'Worked out from the distance to each server';
  $('strip').setAttribute('aria-valuemax', Math.round(show.end));
  drawPages();
  if (others.some((o) => o.show.recording.from.city === recording.from.city)) others = others.filter((o) => o.show.recording.from.city !== recording.from.city);
  layCables();
  makeLabels();
  makeFilm();
  showFlash();
  setPlaying(play);
}

const flash = () => settings.flash ?? flashFor(show.drops);
const inked = (d) => (d.out ? 1 : 0);
const sizeOf = (bytes) => 0.62 + 0.3 * Math.min(4, Math.log10(Math.max(bytes, 60) / 60));

/** Index of the first drop that could still matter at time t (drops are sorted by when they leave). */
function firstAt(t, of = show) {
  let a = 0;
  let b = of.drops.length;
  while (a < b) { const m = (a + b) >> 1; if (of.drops[m].t0 < t) a = m + 1; else b = m; }
  return a;
}
function arrived(of = show, t = time) {
  const a = of.arrivals;
  let lo = 0;
  let hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m][0] <= t) lo = m + 1; else hi = m; }
  return lo ? a[lo - 1][1] : 0;
}

const scratch = toVec(0, 0);
function paint(pen) {
  if (!show) return;
  const every = flash();
  paintShow(pen, show, time, 1, every);
  for (const o of others) paintShow(pen, o.show, o.t, 0.5, every, 3);
  paintPings(pen, every);
}
/** Draws one page load at time t. `scale` shrinks other readers' traffic; `most` limits its frozen copies. */
function paintShow(pen, of, time, scale, every, most = 14) {
  const { drops, landings, home, paths } = of;
  const u = studio.unit() * scale;
  const got = arrived(of, time);
  const rim = 2 + 2.7 * Math.sqrt(Math.log10(1 + got / 2000) / 3.6);
  pen.pool(home, rim * scale, playing ? 1 : 0.3);
  for (let i = firstAt(time - of.longest - SPLASH, of); i < drops.length && drops[i].t0 <= time; i++) {
    const d = drops[i];
    if (time < d.t1) {
      const span = d.t1 - d.t0;
      const way = d.out ? (x) => x : (x) => 1 - x;
      let frozen;
      if (every) {
        frozen = [];
        for (let f = Math.ceil(time / every) * every - every; f >= d.t0 && frozen.length < most; f -= every) if (f < time) frozen.push(way((f - d.t0) / span));
      }
      pen.drop(paths[d.place], way((time - d.t0) / span), sizeOf(d.bytes) * scale, inked(d), time * 0.35 + i, frozen);
    } else if (landings[i].crown && time < d.t1 + SPLASH) {
      const l = landings[i];
      const size = d.out ? 0.7 : Math.min(rim / 1.9, 0.45 + 1.35 * (sizeOf(l.crown) - 0.62));
      const room = Math.max(0, rim * 0.88 - size * 1.55); // a crown stays inside the milk it lands in
      const at = scratch.copy(l.base).addScaledVector(l.side, l.spread * room * u).normalize();
      pen.splash(at, size * scale, inked(d), (time - d.t1) / SPLASH, (i % 97) / 7);
    }
  }
}
function paintPings(pen, every) {
  for (const p of pings) {
    const leg = p.trip / 2;
    const flying = p.t < leg ? [p.t / leg, 1] : p.t < p.trip ? [2 - p.t / leg, 0] : null;
    if (flying) {
      const f = [];
      for (let k = 1; every && k <= 14; k++) { const at = flying[0] + ((flying[1] ? -k : k) * every) / leg; if (at > 0 && at < 1) f.push(at); }
      pen.drop(p.path, flying[0], 1.25, flying[1], p.t * 0.35, f);
    }
    const age = Math.min(SPLASH, Math.max(SPLASH / 3, p.trip));
    if (p.t >= leg && p.t < leg + SPLASH) pen.splash(p.spot, 1.7, 1, (p.t - leg) / SPLASH, 3);
    if (p.t >= p.trip && p.t < p.trip + age) pen.splash(p.home, 1.7, 0, (p.t - p.trip) / age, 5);
  }
}

/** Plays whatever landed between two moments, in either direction. */
function hear(from, to) {
  const [a, b] = from < to ? [from, to] : [to, from];
  let loudest = null;
  for (let i = firstAt(a - show.longest); i < show.drops.length && show.drops[i].t0 <= b; i++) {
    const d = show.drops[i];
    if (d.t1 > a && d.t1 <= b && (!loudest || d.bytes > loudest.bytes)) loudest = d;
  }
  if (!loudest) return;
  const at = studio.project(loudest.out ? show.shown[loudest.place] : show.home);
  sound.plip(loudest.bytes, loudest.out, settings.slow, at ? (at.x / innerWidth) * 2 - 1 : 0);
}

// ---------- city names and cards ----------

let labels = [];
function makeLabels() {
  const { recording, home, shown } = show;
  $('labels').replaceChildren();
  const add = (at, cls, text, count, act) => {
    const b = document.createElement('button');
    b.className = `city ${cls}`;
    b.append(text);
    if (count) { const i = document.createElement('i'); i.textContent = count; b.append(i); }
    b.onclick = (e) => { if (e.detail === 0) act(); }; // the keyboard; pointers are handled with the globe, so a drag can start on a flag
    b.act = act;
    $('labels').append(b);
    const label = { at, b, w: b.offsetWidth, text };
    labels.push(label);
    return label;
  };
  labels = [];
  add(home, 'home', `Start: ${recording.from.city}`, null, () => studio.frame(home, show.framed));
  recording.places.map((p, i) => [p, i, recording.requests.filter((r) => r.place === i).length]).sort((a, b) => b[2] - a[2])
    .forEach(([p, i, n]) => add(shown[i], '', p.nearby ? 'Somewhere nearby' : p.city, n, () => openCard(i)));
  for (const o of others) {
    const { from } = o.show.recording;
    add(o.show.home, 'other', from.city, PAGES.find((p) => p.id === o.id).name, () => load(o.id, { from }));
  }
}
function moveLabels() {
  const taken = [];
  const phone = innerWidth <= 760;
  for (const label of labels) {
    const { at, b } = label;
    const isHome = b.classList.contains('home');
    let p = (settings.names || isHome) && studio.project(at);
    let lost = ''; // the start is always on screen: when it is out of sight, its flag waits at the edge and says so
    if (isHome) {
      if (!p) { p = studio.edge(at); lost = 'around the back'; }
      const box = { x0: phone ? 8 : 340, y0: phone ? $('scene').dataset.top * 1 + 40 : 110, y1: phone ? innerHeight - document.getElementById('now').offsetHeight - 100 : innerHeight - 200 };
      if (!lost && (p.x < box.x0 - 60 || p.x > innerWidth - 20 || p.y < box.y0 - 60 || p.y > box.y1 + 90)) lost = 'off screen';
      if (label.lost !== lost) {
        label.lost = lost;
        b.classList.toggle('lost', !!lost);
        b.firstChild.data = lost ? `${label.text}, ${lost}` : label.text;
        label.w = b.offsetWidth;
      }
      if (lost) p = { x: Math.max(box.x0, Math.min(innerWidth - label.w - 8, p.x)), y: Math.max(box.y0, Math.min(box.y1, p.y)) };
      else if (p) p.y = Math.max(box.y0, p.y);
    }
    const w = label.w;
    const h = 24;
    const roof = phone ? $('scene').dataset.top * 1 + 6 : 14;
    const stem = isHome && !lost ? Math.max(14, Math.min(72, p.y - h - roof)) : 14;
    if (isHome) b.style.setProperty('--stem', `${stem}px`); // the reader's flag stands clear of the splashing
    const x = p && Math.min(p.x, Math.max(p.x - w + 2, innerWidth - w - 4)); // near the edge, the flag flies the other way
    const box = p && [x, p.y - h - stem, x + w, p.y - stem];
    const free = box && !taken.some((t) => box[0] < t[2] + 4 && box[2] > t[0] - 4 && box[1] < t[3] + 3 && box[3] > t[1] - 3);
    b.style.visibility = free ? 'visible' : 'hidden';
    if (!free) continue;
    taken.push(box);
    b.style.setProperty('--pole', `${Math.round(p.x - x)}px`);
    b.style.transform = `translate(${Math.round(box[0])}px, ${Math.round(box[1])}px)`;
  }
}

const HOW = {
  header: 'The server named its own city in its reply.',
  hostname: 'The machine’s name contains its city.',
  address: 'Placed by looking up its internet address, which can be off.',
  nearby: 'It answered too quickly to be far away, but nothing says which city it is in.',
  assumed: 'The closest known city for this server. Its times are worked out from the distance.',
  network: 'Not measured from here. It belongs to a network with servers near most big cities.',
};
function openCard(i) {
  const { recording } = show;
  const p = recording.places[i];
  const mine = recording.requests.filter((r) => r.place === i);
  const km = kmBetween(recording.from, p);
  const trips = mine.map((r) => r.trip).filter(Boolean);
  const rows = [['Files sent', mine.length.toLocaleString('en-US')], ['Weight', formatBytes(mine.reduce((s, r) => s + r.bytes, 0))]];
  if (!p.nearby) rows.unshift(['Distance', `${Math.round(km).toLocaleString('en-US')} km`]);
  if (trips.length) rows.push(['Quickest round trip', `${formatMs(Math.min(...trips))} ms`]);
  if (show.paths[i].seaKm > 0) rows.splice(1, 0, ['Under the sea', `${Math.round(show.paths[i].seaKm).toLocaleString('en-US')} km`]);
  if (!p.nearby && km > 80) rows.push(['Light in glass, at best', `${formatMs(fastestRoundTrip(km))} ms`]);
  const card = $('card');
  card.replaceChildren();
  const el = (tag, text, parent = card) => { const e = document.createElement(tag); e.textContent = text; parent.append(e); return e; };
  el('h2', p.nearby ? 'Somewhere nearby' : p.city);
  const dl = el('dl', '');
  for (const [k, v] of rows) { el('dt', k, dl); el('dd', v, dl); }
  const hosts = [...new Set(mine.map((r) => r.host))];
  el('p', `${hosts.slice(0, 3).join(', ')}${hosts.length > 3 ? ` and ${hosts.length - 3} more` : ''}`).style.fontWeight = 700;
  for (const h of new Set(mine.map((r) => r.how))) el('p', HOW[h]).style.marginTop = '6px';
  const x = el('button', '×');
  x.className = 'close';
  x.setAttribute('aria-label', 'Close');
  x.onclick = closeCard;
  card.hidden = false;
  sound.shutter();
}
function closeCard() { $('card').hidden = true; }

let toastTimer;
function toast(text, action, act) {
  const box = document.createElement('div');
  box.append(text);
  if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = () => { $('toast').replaceChildren(); act(); }; box.append(' ', b); }
  $('toast').replaceChildren(box);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').replaceChildren(), action ? 9000 : 6500);
}

// ---------- the strip along the bottom ----------

let film = null; // the bars never change during a replay, so they are drawn once and only the needle moves
function makeFilm() {
  if (!show) return;
  const c = $('film');
  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = Math.min(devicePixelRatio, 2);
  c.width = w * dpr;
  c.height = h * dpr;
  film = document.createElement('canvas');
  film.width = c.width;
  film.height = c.height;
  const g = film.getContext('2d');
  g.scale(dpr, dpr);
  const x = (t) => 26 + (t / show.end) * (w - 48);
  const { requests } = show.recording;
  const top = 26;
  const row = Math.min(11, (h - top - 12) / requests.length);
  const steps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  const step = steps.find((s) => (s / show.end) * w > 84) ?? 10000;
  g.font = "600 13px 'Sofia Sans Variable'";
  for (let t = 0; t <= show.end; t += step / 5) {
    const whole = Math.round(t / (step / 5)) % 5 === 0;
    g.fillStyle = whole ? '#fbf7f1' : '#fbf7f177';
    g.fillRect(Math.round(x(t)), 0, 1, whole ? 9 : 5);
    if (whole && x(t) < w - 60) g.fillText(`${Math.round(t).toLocaleString('en-US')} ms`, x(t) + 5, 15);
  }
  requests.forEach((r, i) => {
    const y = top + i * row;
    const tall = Math.max(0.8, row - (row > 3 ? 1.5 : 0));
    const bar = (a, b, color) => { g.fillStyle = color; g.fillRect(x(a), y, Math.max(1, x(b) - x(a)), tall); };
    bar(r.start, r.send, '#fbf7f13a');
    bar(r.send, r.first, DYES[settings.dye].paper);
    bar(r.first, r.end, '#fbf7f1');
  });
  film.x = x;
  drawFilm();
}
function drawFilm() {
  if (!film) return;
  const c = $('film');
  const g = c.getContext('2d');
  const dpr = film.width / c.clientWidth;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  const at = film.x(time) * dpr;
  g.globalAlpha = 0.5; // the part still to come waits in the dark
  g.drawImage(film, 0, 0);
  g.globalAlpha = 1;
  if (at >= 1) g.drawImage(film, 0, 0, at, c.height, 0, 0, at, c.height);
  g.fillStyle = '#fbf7f1';
  g.fillRect(at - dpr, 0, 2 * dpr, c.height);
  g.beginPath();
  g.arc(at, c.height - 8 * dpr, 6 * dpr, 0, 7);
  g.fill();
}

function seek(t) {
  const next = Math.max(0, Math.min(show.end, t));
  hear(time, next);
  time = next;
}
{
  const strip = $('strip');
  let was = false;
  const to = (e) => seek(((e.clientX - 26) / (strip.clientWidth - 48)) * show.end);
  strip.addEventListener('pointerdown', (e) => {
    if (!show) return;
    sound.wake();
    strip.setPointerCapture(e.pointerId);
    was = playing;
    setPlaying(false);
    to(e);
  });
  strip.addEventListener('pointermove', (e) => { if (strip.hasPointerCapture(e.pointerId)) to(e); });
  strip.addEventListener('lostpointercapture', () => { if (was && time < show.end) setPlaying(true); });
}

// ---------- controls ----------

function setPlaying(on) {
  if (on && show && time >= show.end) time = 0;
  playing = on && !!show;
  paused = !playing;
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('play-icon').setAttribute('d', playing ? 'M5 3h5v18H5zM14 3h5v18h-5z' : 'M6 2.5v19L22 12z');
}
function setSlow(s) {
  settings.slow = s;
  save();
  for (const b of $('speeds').children) { const on = +b.dataset.s === s; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
}
for (const [s, name] of SPEEDS) {
  const b = document.createElement('button');
  b.dataset.s = s;
  b.textContent = name;
  b.setAttribute('role', 'radio');
  if (s === 1) b.setAttribute('aria-label', 'Nothing: real time');
  b.onclick = () => { setSlow(s); if (!playing) setPlaying(true); };
  $('speeds').append(b);
}
$('speeds').addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!d) return;
  e.stopPropagation();
  const i = SPEEDS.findIndex(([s]) => s === settings.slow);
  const n = Math.max(0, Math.min(SPEEDS.length - 1, i + d));
  setSlow(SPEEDS[n][0]);
  $('speeds').children[n].focus();
});
$('play').onclick = () => { sound.shutter(); setPlaying(!playing); };

function drawPages() {
  $('pages').replaceChildren(...PAGES.map((p) => {
    const b = document.createElement('button');
    b.setAttribute('aria-current', p.id === current);
    const name = document.createElement('b');
    name.textContent = p.name;
    const note = document.createElement('span');
    note.textContent = p.note;
    b.append(name, note);
    b.onclick = () => { closeSheets(); $('choose').focus({ preventScroll: true }); sound.shutter(); load(p.id); };
    return b;
  }));
}
function open(button, sheet, on = $(sheet).hidden) {
  $(sheet).hidden = !on;
  $(button).setAttribute('aria-expanded', on);
}
const SHEETS = [['choose', 'pages'], ['from', 'places'], ['options', 'panel']];
function closeSheets(except) { for (const [b, s] of SHEETS) if (b !== except) open(b, s, false); }
for (const [b, s] of SHEETS) $(b).onclick = () => { closeSheets(b); open(b, s); if (b === 'from' && !$(s).hidden) { $('city').value = ''; drawCities(); if (!matchMedia('(pointer: coarse)').matches) $('city').focus(); } };

// ---------- where the reader sits ----------

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/ø/g, 'o').toLowerCase();
const startFrom = (c) => load(current, { from: c && { city: c.city, country: c.country, lat: c.lat, lon: c.lon } });
const isMeasured = (c) => world?.from.some((f) => kmBetween(f, c) < 60);
function findCities(text) {
  const q = plain(text.trim());
  if (!q) {
    const list = [];
    // A guess from the clock's time zone: it never leaves this browser.
    const zone = plain((Intl.DateTimeFormat().resolvedOptions().timeZone ?? '').split('/').pop().replace(/_/g, ' '));
    const near = cities.find((c) => c.plain === zone);
    if (near) list.push([near, 'Your time zone']);
    for (const f of world?.from ?? []) if (f.city !== near?.city) list.push([f, f.country]);
    return list;
  }
  const rank = (c) => (c.plain.startsWith(q) ? 0 : c.plain.includes(q) ? 1 : plain(c.country).startsWith(q) ? 2 : 3);
  return cities.map((c) => [c, rank(c)]).filter(([, r]) => r < 3).sort((a, b) => a[1] - b[1]).slice(0, 30).map(([c]) => [c, c.country]); // cities come largest first
}
async function drawCities() {
  const text = $('city').value;
  const rows = findCities(text).map(([c, note]) => [c.city, `${note}${isMeasured(c) ? ' · measured' : ''}`, c]);
  if (!text.trim()) { const base = await fetchPage(current).catch(() => null); if (base) rows.unshift([base.from.city, 'Where this page was really recorded', null]); }
  if (text !== $('city').value) return;
  $('city-list').replaceChildren(...rows.map(([name, note, c]) => {
    const b = document.createElement('button');
    const n = document.createElement('b');
    n.textContent = name;
    const s = document.createElement('span');
    s.textContent = note;
    b.append(n, s);
    b.setAttribute('aria-current', show?.recording.from.city === name);
    b.onclick = () => { closeSheets(); $('from').focus({ preventScroll: true }); sound.shutter(); startFrom(c); };
    return b;
  }));
  $('city-none').hidden = rows.length > 0;
}
$('city').oninput = drawCities;
$('city').onkeydown = (e) => {
  if (e.key === 'Enter') $('city-list').firstChild?.click();
  if (e.key === 'ArrowDown') { e.preventDefault(); $('city-list').firstChild?.focus(); }
};

// ---------- everyone else ----------

const CROWD = 9;
const staged = new Map(); // page and city → the finished load, since the same ones come around again
async function newReader(anywhere) {
  const taken = new Set([show.recording.from.city, ...others.map((o) => o.show.recording.from.city)]);
  const free = world.from.filter((f) => !taken.has(f.city));
  const from = free[Math.floor(Math.random() * free.length)];
  const pages = PAGES.filter((p) => p.id !== 'weather'); // its 1,285 requests would drown out everybody
  const { id } = pages[Math.floor(Math.random() * pages.length)];
  const key = `${id}/${from.city}`;
  if (!staged.has(key)) staged.set(key, stage(relocate(await fetchPage(id), world, from)));
  const s = staged.get(key);
  return { id, show: s, t: anywhere ? Math.random() * s.end * 0.7 : 0 };
}
let hiring = false;
async function keepCrowd() {
  if (hiring || !world || !show) return;
  const before = others.length;
  others = settings.traffic ? others.filter((o) => o.t < o.show.end + SPLASH) : [];
  const gone = before !== others.length;
  if (settings.traffic && others.length < CROWD) {
    hiring = true;
    try {
      const o = await newReader(!crowdReady);
      if (o.show.recording.from.city !== show.recording.from.city) others.push(o);
      if (others.length === CROWD) crowdReady = true;
    } catch { /* offline: fewer readers */ }
    hiring = false;
  } else if (!gone) return;
  layCables();
  makeLabels();
}
let crowdReady = false;
setInterval(keepCrowd, 250);
function layCables() { studio.lay([...show.paths.map((p) => [p, 1]), ...others.flatMap((o) => o.show.paths.map((p) => [p, 0]))]); }

// ---------- just watching ----------

let watchTimer;
function watch(on) {
  if (on === watching || !show) return;
  watching = on;
  document.body.classList.toggle('watching', on);
  clearTimeout(watchTimer);
  if (!on) return;
  closeSheets();
  closeCard();
  $('toast').replaceChildren();
  if (!settings.traffic) { settings.traffic = true; apply(); }
  studio.goal.alt = innerWidth < innerHeight ? 4.6 : 2.7;
  studio.goal.lean = 0;
  setPlaying(true);
  const turnOver = () => { watchTimer = setTimeout(next, 40000); };
  const next = async () => {
    const from = world?.from.filter((f) => f.city !== show.recording.from.city);
    const pages = PAGES.filter((p) => p.id !== current && p.id !== 'weather');
    if (from) await load(pages[Math.floor(Math.random() * pages.length)].id, { play: true, from: from[Math.floor(Math.random() * from.length)], remember: false, stay: true });
    if (watching) { studio.face(show.home); turnOver(); }
  };
  studio.face(show.home);
  turnOver();
}
$('watch').onclick = (e) => { e.stopPropagation(); watch(!watching); };
addEventListener('pointerdown', (e) => { if (watching && !e.target.closest('#watch')) watch(false); }, true);
$('compass').onclick = () => studio.level();

function showFlash() {
  if (!show) return;
  const f = flash();
  $('flash').value = f ? FLASHES.indexOf(f) + 1 : 0;
  $('flash-out').textContent = f ? `${f} ms` : 'never';
}
$('flash').oninput = (e) => { settings.flash = FLASHES[e.target.value - 1] ?? 0; save(); showFlash(); };
$('volume').oninput = (e) => { settings.volume = +e.target.value; sound.setVolume(settings.volume); sound.plip(4000, false, 1); save(); };
$('traffic').onchange = (e) => { settings.traffic = e.target.checked; crowdReady = false; save(); };
$('names').onchange = (e) => { settings.names = e.target.checked; save(); };
$('dyes').setAttribute('role', 'radiogroup');
$('dyes').setAttribute('aria-label', 'Lacquer color');
for (const name in DYES) {
  const b = document.createElement('button');
  b.style.setProperty('--c', DYES[name].paper);
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', name[0].toUpperCase() + name.slice(1));
  b.dataset.dye = name;
  b.onclick = () => { settings.dye = name; save(); apply(); };
  $('dyes').append(b);
}
function apply() {
  if (!DYES[settings.dye]) settings.dye = 'red';
  studio.dye(settings.dye);
  document.documentElement.style.setProperty('--paper', DYES[settings.dye].paper);
  document.documentElement.style.setProperty('--deep', DYES[settings.dye].deep);
  for (const b of $('dyes').children) b.setAttribute('aria-checked', b.dataset.dye === settings.dye);
  $('volume').value = settings.volume;
  sound.setVolume(settings.volume);
  $('names').checked = settings.names;
  $('traffic').checked = settings.traffic;
  setSlow(settings.slow);
  showFlash();
  makeFilm();
}
$('reset').onclick = async () => {
  const before = { settings: { ...settings }, time, playing, goal: { ...studio.goal, q: studio.goal.q.clone() } };
  settings = { ...DEFAULTS };
  apply();
  await load(DEFAULTS.page);
  toast('Everything is back to how it started.', 'Undo', async () => {
    settings = { ...before.settings };
    apply();
    await load(settings.page, { play: before.playing });
    time = before.time;
    Object.assign(studio.goal, before.goal);
  });
};

// ---------- the globe under your hand ----------

function throwPing(spot) {
  if (!show) return;
  const { recording, home } = show;
  const to = toLatLon(spot);
  const km = kmBetween(recording.from, to);
  if (km < 25) return;
  const trip = fastestRoundTrip(km);
  pings.push({ t: 0, trip, spot, home, path: studio.route(home, spot) });
  if (pings.length > 24) pings.shift();
  sound.plip(200, true, settings.slow);
  const sea = pings.at(-1).path.seaKm;
  const near = cities.length && cities.reduce((m, c) => { const d = kmBetween(c, to); return d < m[0] ? [d, c] : m; }, [400, null])[1];
  toast(`${Math.round(km).toLocaleString('en-US')} km${sea > 0 ? `, ${Math.round(sea).toLocaleString('en-US')} of them under the sea` : ''}. Even light in a perfect cable needs ${formatMs(trip)} ms to get there and back.`,
    near && `Start from ${near.city}`, () => startFrom(near));
}
{
  const c = $('scene');
  const held = new Map();
  let grabbed = null; // the spot on the globe under the finger, which should stay there
  let at = 0;
  let start = null;
  let gap = 0;
  let twist = 0;
  let middle = 0;
  let mode = 'turn';
  const swing = (dx, dy) => {
    const { goal } = studio;
    studio.swing(dx);
    goal.lean = Math.max(-0.9, Math.min(1.3, goal.lean + dy));
  };
  const zoom = (f) => { studio.goal.alt = Math.max(0.14, Math.min(6, studio.goal.alt * f)); };
  const down = (e) => {
    const flag = e.target.closest('.city');
    sound.wake();
    closeSheets();
    studio.spin.set(0, 0, 0);
    studio.steer.held = true;
    c.setPointerCapture(e.pointerId);
    held.set(e.pointerId, e);
    c.classList.add('held');
    mode = e.button === 1 ? 'zoom' : e.button === 2 || e.shiftKey || e.ctrlKey ? 'swing' : 'turn';
    const hit = studio.pick(e.clientX, e.clientY);
    grabbed = hit;
    start = held.size === 1 && mode === 'turn' ? { x: e.clientX, y: e.clientY, hit, moved: false, flag } : null;
    gap = 0;
  };
  c.addEventListener('pointerdown', down);
  $('labels').addEventListener('pointerdown', down);
  c.addEventListener('pointermove', (e) => {
    const old = held.get(e.pointerId);
    if (!old) return;
    held.set(e.pointerId, e);
    if (held.size === 2) {
      const [a, b] = [...held.values()];
      const now = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const angle = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX);
      const y = (a.clientY + b.clientY) / 2;
      if (gap) {
        zoom(gap / now);
        const d = angle - twist;
        swing(Math.atan2(Math.sin(d), Math.cos(d)), (middle - y) * 0.005);
      }
      gap = now;
      twist = angle;
      middle = y;
      return;
    }
    if (mode === 'swing') { swing((e.clientX - old.clientX) * 0.006, (old.clientY - e.clientY) * 0.005); return; }
    if (mode === 'zoom') { zoom(Math.exp((e.clientY - old.clientY) * 0.008)); return; }
    if (!start) return;
    if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
    start.moved = true;
    const dx = e.clientX - old.clientX;
    const dy = e.clientY - old.clientY;
    const now = performance.now();
    const before = studio.view.q.clone();
    const hit = grabbed && studio.pick(e.clientX, e.clientY);
    const angle = hit ? hit.angleTo(grabbed) : 0;
    // Near the edge a few pixels cover half the globe, so past a point it turns by distance on screen instead.
    if (hit && angle < 0.006 * Math.hypot(dx, dy) * Math.min(studio.view.alt, 2.6)) {
      if (angle > 1e-6) studio.turn(hit.cross(grabbed).normalize(), angle);
      studio.aim();
    } else {
      studio.push(dx, dy);
      studio.aim();
      grabbed = studio.pick(e.clientX, e.clientY);
    }
    // Remember how fast it is going, for when it is let go.
    const change = studio.view.q.clone().multiply(before.invert());
    const turned = 2 * Math.acos(Math.min(1, Math.abs(change.w)));
    const axis = grabbed ? grabbed.clone().set(change.x, change.y, change.z).multiplyScalar(Math.sign(change.w) || 1).normalize() : null;
    if (axis) studio.spin.lerp(axis.multiplyScalar(turned / Math.max(0.008, (now - at) / 1000)), 0.4);
    at = now;
  });
  const drop = (e) => {
    if (!held.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && start && !start.moved) { if (start.flag) start.flag.act(); else if (start.hit) throwPing(start.hit); }
    start = null;
    grabbed = null;
    if (held.size) return;
    c.classList.remove('held');
    studio.steer.held = false;
    if (calm || performance.now() - at > 70) studio.spin.set(0, 0, 0); // it was resting before it was let go
    else if (studio.spin.length() > 3) studio.spin.setLength(3);
  };
  for (const el of [c, $('labels')]) el.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
  c.addEventListener('pointerup', drop);
  c.addEventListener('pointercancel', drop);
  const wheel = (e) => { e.preventDefault(); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0028)); };
  for (const el of [c, $('labels')]) el.addEventListener('wheel', wheel, { passive: false });
}

addEventListener('pointerdown', sound.wake);
addEventListener('keydown', (e) => {
  sound.wake();
  if ($('intro').open) return;
  if (e.key === '?') { openIntro(); return; }
  if (!show || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { watch(false); closeSheets(); closeCard(); return; }
  if (e.key === 'w' && !e.target.matches?.('input')) { watch(!watching); return; }
  if (e.key === 'n' && !e.target.matches?.('input')) { studio.level(); return; }
  if (e.target.matches?.('input')) return;
  if (e.key === ' ' && !e.target.matches?.('button')) { e.preventDefault(); setPlaying(!playing); return; }
  const step = show.end / (e.shiftKey ? 20 : 200);
  if (e.key === 'ArrowRight') seek(time + step);
  else if (e.key === 'ArrowLeft') seek(time - step);
  else if (e.key === '+' || e.key === '=') studio.goal.alt = Math.max(0.14, studio.goal.alt * 0.8);
  else if (e.key === '-') studio.goal.alt = Math.min(6, studio.goal.alt * 1.25);
  else if (e.key === 'Home') seek(0);
  else if (e.key === 'End') seek(show.end);
});

// ---------- the welcome window, on every visit ----------

const intro = $('intro');
let after = null; // what to do once it closes
function openIntro() {
  closeSheets();
  watch(false);
  const was = playing;
  setPlaying(false);
  after = () => setPlaying(was);
  intro.showModal();
}
function showControls(kind) {
  for (const b of $('devices').children) b.setAttribute('aria-pressed', b.dataset.kind === kind);
  for (const list of intro.querySelectorAll('dl[data-kind]')) list.hidden = list.dataset.kind !== kind;
}
for (const b of $('devices').children) b.onclick = () => showControls(b.dataset.kind);
showControls(matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse');
intro.addEventListener('click', (e) => { if (e.target === intro) intro.close(); }); // a click outside the sheet
$('start').onclick = $('intro-x').onclick = () => intro.close();
intro.addEventListener('close', () => { sound.wake(); after?.(); after = null; });
$('help').onclick = openIntro;
function welcome() {
  if (!intro.open) intro.showModal();
  after = () => { // the replay behind the window was only a backdrop, so start it again from the top
    time = 0;
    if (calm) toast('Press play, or drag the strip to move through time.');
    else setPlaying(true);
  };
}
addEventListener('pageshow', (e) => { if (e.persisted) welcome(); }); // coming back with the browser's Back button
welcome();

// ---------- every frame ----------

let last = performance.now();
let spoken = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (show) {
    const ms = (dt * 1000) / settings.slow;
    if (playing) {
      const before = time;
      time = Math.min(show.end, time + ms);
      hear(before, time);
      if (time >= show.end) { setPlaying(false); paused = false; } // the page is done, the world goes on
    }
    if (watching) studio.turn(studio.north, dt * 0.05);
    if (!paused) for (const o of others) o.t += ms;
    for (const p of pings) {
      const was = p.t;
      p.t += ms;
      if (was < p.trip / 2 && p.t >= p.trip / 2) sound.plip(300, true, settings.slow);
      if (was < p.trip && p.t >= p.trip) sound.plip(9000, false, settings.slow);
    }
    pings = pings.filter((p) => p.t < p.trip + SPLASH);
    $('ms').textContent = Math.floor(time).toLocaleString('en-US');
    const story = `${storyAt(show.recording, time)} ${time > 1 ? `${formatBytes(arrived())} so far.` : ''}`;
    if (story !== spoken) { $('story').textContent = spoken = story; }
    $('strip').setAttribute('aria-valuenow', Math.round(time));
    $('strip').setAttribute('aria-valuetext', `${Math.round(time)} milliseconds`);
    drawFilm();
  }
  studio.draw(paint, now / 1000, dt, calm);
  const off = studio.heading();
  $('compass').hidden = watching || (Math.abs(off) < 0.12 && Math.abs(studio.goal.lean) < 0.08);
  $('needle').style.transform = `rotate(${off}rad)`;
  moveLabels();
}

function fit() {
  studio.inset.bottom = innerWidth <= 760 ? 170 : 104;
  studio.resize();
  $('scene').dataset.top = document.querySelector('header').offsetHeight;
  makeFilm();
}
addEventListener('resize', fit);
fit();
apply();
drawPages();
document.fonts.ready.then(makeFilm);
await studio.ready;
await Promise.all([
  fetchFile('world.json').then((w) => { world = w; }),
  fetchFile('cities.json').then((list) => { cities = list.map(([city, country, lat, lon, ascii]) => ({ city, country, lat, lon, plain: plain(ascii ?? city) })); }),
]).catch(() => { /* without them there is still the recording */ });
await load(settings.page, { instant: true });
fit();
requestAnimationFrame(frame);

// For the filming and measuring scripts in tools/.
window.stageHand = { studio, watch, get others() { return others; }, get show() { return show; }, seek, load, setPlaying, setSlow, get time() { return time; }, get end() { return show.end; } };
