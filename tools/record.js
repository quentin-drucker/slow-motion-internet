// Records real page loads: node tools/record.js name=https://example.com ...
// Drives a fresh Chrome over its debugging protocol and writes public/recordings/<name>.json.
// The file holds the city this ran from, so run it with the "Record pages" GitHub workflow to keep yours private.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeFromHeaders, codeFromHostname, kmBetween, fastestRoundTrip } from '../src/places.js';

const CHROME = process.env.CHROME ?? (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const OUT = process.env.OUT ?? 'public/recordings';
const LONGEST = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};

const airports = new Map(Object.values(await json('https://raw.githubusercontent.com/mwgg/Airports/master/airports.json'))
  .filter((a) => a.iata).map((a) => [a.iata, { city: a.city, country: a.country, lat: a.lat, lon: a.lon }]));
const ipCache = new Map();
const aboutIp = (ip) => {
  if (!ipCache.has(ip)) ipCache.set(ip, json(`https://ipinfo.io/${ip}${ip ? '/' : ''}json`).catch(() => ({})));
  return ipCache.get(ip);
};
const toPlace = (info) => {
  if (!info.loc) return null;
  const [lat, lon] = info.loc.split(',').map(Number);
  return { city: info.city, country: info.country, lat, lon };
};
const home = toPlace(await aboutIp(''));
if (!home) throw new Error('Could not tell which city this machine is in');

async function openChrome(profile) {
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable', '--disable-quic', // QUIC folds two handshakes into one; TCP lets us time a bare round trip
    '--disable-background-networking', '--disable-component-update', '--window-size=1280,900', 'about:blank']);
  const address = await new Promise((resolve, reject) => {
    let text = '';
    chrome.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) resolve(m[0]); });
    chrome.on('exit', () => reject(new Error(`Chrome quit: ${text}`)));
    chrome.on('error', reject);
  });
  const ws = new WebSocket(address);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const waiting = new Map();
  const listeners = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    } else for (const f of listeners) f(m);
  };
  return {
    on: (f) => listeners.push(f),
    send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    }),
    close: () => { ws.close(); chrome.kill(); },
  };
}

async function record(name, url) {
  const chrome = await openChrome(await mkdtemp(join(tmpdir(), 'slow-motion-')));
  try {
    const live = new Map();
    const done = [];
    let loadAt = null;
    let lastNews = Date.now();
    const watch = async (session) => {
      const quiet = () => {}; // frames can vanish while we attach
      await Promise.all([
        chrome.send('Network.enable', {}, session).catch(quiet),
        chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, session).catch(quiet),
        chrome.send('Runtime.runIfWaitingForDebugger', {}, session).catch(quiet),
      ]);
    };
    let page;
    chrome.on(({ method, params: p, sessionId }) => {
      if (method === 'Target.attachedToTarget') { watch(p.sessionId); return; }
      if (method === 'Page.loadEventFired' && sessionId === page) { loadAt = p.timestamp; return; }
      if (!method.startsWith('Network.')) return;
      const key = `${sessionId}/${p.requestId}`;
      const r = live.get(key);
      lastNews = Date.now();
      if (method === 'Network.requestWillBeSent') {
        if (r && p.redirectResponse) { r.response = p.redirectResponse; r.end = p.timestamp; done.push(r); }
        if (/^https?:/.test(p.request.url)) live.set(key, { url: p.request.url, type: p.type, asked: p.timestamp, chunks: [], bytes: 0 });
      } else if (!r) { /* not a web request */ }
      else if (method === 'Network.responseReceived') { r.response = p.response; r.type = p.type; }
      else if (method === 'Network.requestServedFromCache') live.delete(key);
      else if (method === 'Network.dataReceived') r.chunks.push([p.timestamp, p.encodedDataLength || p.dataLength]);
      else if (method === 'Network.loadingFinished') { r.end = p.timestamp; r.bytes = p.encodedDataLength; done.push(r); live.delete(key); }
      else if (method === 'Network.loadingFailed') live.delete(key);
    });

    const { targetInfos } = await chrome.send('Target.getTargets');
    const { targetId } = targetInfos.find((t) => t.type === 'page');
    ({ sessionId: page } = await chrome.send('Target.attachToTarget', { targetId, flatten: true }));
    await watch(page);
    await chrome.send('Page.enable', {}, page);
    // Headless Chrome announces itself as a robot, and some sites then send a different page.
    const { userAgent } = await chrome.send('Browser.getVersion');
    await chrome.send('Network.setUserAgentOverride', { userAgent: userAgent.replace('Headless', '') }, page);
    const began = Date.now();
    const nav = await chrome.send('Page.navigate', { url }, page);
    if (nav.errorText) throw new Error(nav.errorText);
    while (Date.now() - began < LONGEST && !(loadAt && Date.now() - lastNews > 1500)) await sleep(100);
    const { result } = await chrome.send('Runtime.evaluate', { expression: 'document.title' }, page);
    return await tidy(name, url, result.value, done, loadAt);
  } finally { chrome.close(); }
}

async function tidy(name, url, title, done, loadAt) {
  const real = done.filter((r) => r.response?.timing && r.response.remoteIPAddress
    && !r.response.fromDiskCache && !r.response.fromServiceWorker && !r.response.fromPrefetchCache);
  const zero = Math.min(...real.map((r) => r.response.timing.requestTime));
  const last = loadAt ? loadAt + 0.5 : Infinity; // keep the load itself, not the hours of tracking after it
  const kept = real.filter((r) => r.response.timing.requestTime <= last)
    .sort((a, b) => a.response.timing.requestTime - b.response.timing.requestTime);

  const trips = new Map(); // quickest bare handshake seen for each server address
  for (const { response: { timing: t, remoteIPAddress: ip } } of kept) {
    if (t.connectStart < 0) continue;
    const trip = (t.sslStart > 0 ? t.sslStart : t.connectEnd) - t.connectStart;
    if (trip > 0) trips.set(ip, Math.min(trip, trips.get(ip) ?? Infinity));
  }

  const places = [];
  const placeOf = async (r) => {
    const ip = r.response.remoteIPAddress.replace(/[[\]]/g, '');
    const trip = trips.get(r.response.remoteIPAddress) ?? Infinity;
    const info = await aboutIp(ip);
    const possible = (p) => p && fastestRoundTrip(kmBetween(home, p)) <= trip + 1;
    const options = [['header', airports.get(codeFromHeaders(r.response.headers))],
      ['hostname', airports.get(codeFromHostname(info.hostname))],
      ['address', info.anycast ? null : toPlace(info)]];
    const [how, spot] = options.find(([, p]) => possible(p)) ?? ['nearby', home];
    // One dot per metro area, but never mix "somewhere nearby" with a city we are sure of.
    const known = places.findIndex((p) => p.nearby === (how === 'nearby') && kmBetween(p, spot) < 80);
    return { how, place: known >= 0 ? known : places.push({ ...spot, nearby: how === 'nearby' }) - 1 };
  };

  const requests = [];
  for (const r of kept) {
    const t = r.response.timing;
    const at = (ms) => (ms < 0 ? null : round((t.requestTime - zero) * 1000 + ms));
    const span = (a, b) => (a < 0 ? null : [at(a), at(b)]);
    const { hostname, pathname, protocol } = new URL(r.url); // the query is dropped: it can carry identifiers
    const end = Math.max(round((r.end - zero) * 1000), at(t.receiveHeadersEnd));
    requests.push({
      host: hostname, path: pathname.length > 90 ? `${pathname.slice(0, 89)}…` : pathname, type: r.type,
      status: r.response.status, protocol: r.response.protocol, secure: protocol === 'https:',
      bytes: Math.round(r.bytes || r.response.encodedDataLength),
      start: at(0), dns: span(t.dnsStart, t.dnsEnd),
      connect: t.connectStart < 0 ? null : [at(t.connectStart), at(t.sslStart > 0 ? t.sslStart : t.connectEnd)],
      tls: span(t.sslStart, t.sslEnd),
      send: at(t.sendStart), first: at(t.receiveHeadersEnd), end,
      trip: trips.has(r.response.remoteIPAddress) ? round(trips.get(r.response.remoteIPAddress)) : null,
      ...await placeOf(r),
      chunks: gather(r.chunks.map(([s, b]) => [round((s - zero) * 1000), b]), 10),
    });
  }
  const recording = { name, url, title, recorded: new Date().toISOString().slice(0, 10), from: home,
    load: loadAt ? round((loadAt - zero) * 1000) : null, places, requests };
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, `${name}.json`), JSON.stringify(recording));
  const far = Math.max(...places.map((p) => kmBetween(home, p)));
  console.log(`${name}: "${title}" ${requests.length} requests, load ${recording.load} ms, ${Math.round(requests.reduce((s, r) => s + r.bytes, 0) / 1024)} KB, `
    + `farthest ${Math.round(far)} km, from ${home.city}\n   ${places.map((p, i) => `${p.nearby ? 'nearby' : p.city} (${requests.filter((r) => r.place === i).length})`).join(', ')}`);
}

const round = (ms) => Math.round(ms * 100) / 100;
/** Merges arrivals so a big file is at most `most` drops; each keeps the time its last byte really arrived. */
function gather(chunks, most) {
  const size = Math.ceil(chunks.length / most);
  const out = [];
  for (let i = 0; i < chunks.length; i += size) {
    const part = chunks.slice(i, i + size);
    out.push([part.at(-1)[0], part.reduce((s, c) => s + c[1], 0)]);
  }
  return out;
}

let failed = 0;
for (const arg of process.argv.slice(2)) {
  const [, name, url] = arg.match(/^([a-z0-9-]+)=(https?:\/\/.+)$/) ?? [];
  if (!name) { console.error(`Expected name=https://…, got ${arg}`); failed++; continue; }
  try { await record(name, url); } catch (e) { console.error(`${name}: ${e.message}`); failed++; }
}
process.exit(failed ? 1 : 0);
