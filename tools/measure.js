// Asks real computers around the world how long it takes them to reach the servers behind the recorded pages.
// Uses Globalping, a free public network of probes (240 checks here; it allows 250 an hour without an account).
// Writes public/world.json. Also writes public/cities.json, the list people can type from (Natural Earth, public domain).
import { writeFile, readFile, readdir } from 'node:fs/promises';
import { codeFromHeaders, codeFromHostname, kmBetween, fastestRoundTrip } from '../src/places.js';

const FROM = ['New York', 'Los Angeles', 'Mexico City', 'Sao Paulo', 'London', 'Frankfurt', 'Istanbul', 'Lagos', 'Nairobi',
  'Johannesburg', 'Dubai', 'Mumbai', 'Singapore', 'Tokyo', 'Sydney', 'Auckland'];
const HOSTS = ['www.iitb.ac.in', 'info.cern.ch', 'english.hi.is', 'www.uonbi.ac.ke', 'www5.usp.br', 'www.gov.to',
  'www.u-tokyo.ac.jp', 'www.spacejam.com', 'weather.com', 'en.wikipedia.org', 'thumb.wikimedia.org', 'upload.wikimedia.org',
  'www.googletagmanager.com', 'fonts.gstatic.com', 'cm.g.doubleclick.net'];
const API = 'https://api.globalping.io/v1/measurements';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (url, options) => {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${url}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
};

const towns = (await json('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_populated_places_simple.geojson'))
  .features.map((f) => f.properties).sort((a, b) => b.pop_max - a.pop_max)
  .map((p) => [p.name, p.adm0name, +p.latitude.toFixed(2), +p.longitude.toFixed(2), ...(p.nameascii === p.name ? [] : [p.nameascii])]);
await writeFile('public/cities.json', JSON.stringify(towns));
const spots = FROM.map((name) => { const t = towns.find((x) => x[0] === name || x[4] === name); if (!t) throw new Error(name); return t; });

const paths = {};
let served = 0;
for (const f of await readdir('public/recordings')) {
  for (const r of JSON.parse(await readFile(`public/recordings/${f}`)).requests) if (r.status === 200 && !r.path.endsWith('…')) paths[r.host] ??= [r.path, r.secure];
}
const airports = new Map(Object.values(await json('https://raw.githubusercontent.com/mwgg/Airports/master/airports.json'))
  .filter((a) => a.iata).map((a) => [a.iata, { city: a.city, country: a.country, lat: a.lat, lon: a.lon }]));
const ips = new Map();
const aboutIp = (ip) => { if (!ips.has(ip)) ips.set(ip, json(`https://ipinfo.io/${ip}/json`).catch(() => ({}))); return ips.get(ip); };

async function measure(host) {
  const [path, secure] = paths[host] ?? ['/', true];
  const { id } = await json(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    type: 'http', target: host, locations: FROM.map((magic) => ({ magic, limit: 1 })),
    measurementOptions: { protocol: secure ? 'HTTPS' : 'HTTP', request: { method: 'HEAD', path } } }) });
  let m;
  for (let i = 0; i < 40; i++) { await sleep(1000); m = await json(`${API}/${id}`); if (m.status !== 'in-progress') break; }
  const answers = [];
  for (const { probe, result } of m.results) {
    const trip = result.timings?.tcp;
    if (result.status !== 'finished' || !(trip >= 0) || !result.resolvedAddress) continue;
    const here = { city: probe.city, country: probe.country, lat: probe.latitude, lon: probe.longitude };
    const from = spots.map((s, i) => [kmBetween({ lat: s[2], lon: s[3] }, here), i]).sort((a, b) => a[0] - b[0])[0];
    if (from[0] > 150) continue; // a probe that is not really in the city we asked for
    const headers = Object.fromEntries(Object.entries(result.headers ?? {}).map(([k, v]) => [k, String(v)]));
    const info = await aboutIp(result.resolvedAddress);
    const [lat, lon] = (info.loc ?? '').split(',').map(Number);
    const possible = (p) => p && fastestRoundTrip(kmBetween(here, p)) <= trip + 1.5; // these times are whole milliseconds
    const [how, spot] = [['header', airports.get(codeFromHeaders(headers))], ['hostname', airports.get(codeFromHostname(info.hostname))],
      ['address', info.anycast || !info.loc ? null : { city: info.city, country: info.country, lat, lon }]].find(([, p]) => possible(p)) ?? ['nearby', here];
    answers.push({ from: from[1], trip: Math.max(trip, 0.5), how, city: spot.city, country: spot.country, lat: +spot.lat.toFixed(2), lon: +spot.lon.toFixed(2), nearby: how === 'nearby' });
    served++;
  }
  console.log(host, answers.map((a) => `${FROM[a.from]}>${a.nearby ? 'nearby' : a.city} ${a.trip}`).join(', '));
  return [host, answers];
}
const hosts = Object.fromEntries(await Promise.all(HOSTS.map((h, i) => sleep(i * 400).then(() => measure(h)).catch((e) => { console.error(h, e.message); return [h, []]; }))));
await writeFile('public/world.json', JSON.stringify({ measured: new Date().toISOString().slice(0, 10), from: spots.map(([city, country, lat, lon]) => ({ city, country, lat, lon })), hosts }));
console.log(`${served} of ${FROM.length * HOSTS.length} answers kept`);
