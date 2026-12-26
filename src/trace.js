// Turns a recording into drops in flight. No graphics here, so `node --test` can check it.
// Everything is a function of the page's own clock (ms), which is why time can run backward.
import { kmBetween, fastestRoundTrip } from './places.js';

/** The round trip to a request's server, in ms. */
export function roundTrip(recording, r) {
  const far = fastestRoundTrip(kmBetween(recording.from, recording.places[r.place]));
  // Cables wander and routers queue, but a handshake slower than this lost a packet or found a busy machine:
  // the extra time was spent waiting, not traveling.
  return Math.max(Math.min(r.trip ?? 0, far * 3 + 40), far, 0.2);
}

/** One drop per one-way trip. `out` drops carry a question from the reader, the others carry an answer. */
export function dropsOf(recording) {
  const drops = [];
  recording.requests.forEach((r, request) => {
    const half = roundTrip(recording, r) / 2; // the browser times round trips only, so each way is taken as half of one
    const add = (kind, out, t0, t1, bytes) => drops.push({ request, place: r.place, kind, out, t0, t1: Math.max(t1, t0 + 0.05), bytes });
    const thereAndBack = (kind, [a, b], bytes) => {
      const leg = Math.min(half, (b - a) / 2);
      add(kind, true, a, a + leg, bytes);
      add(kind, false, b - leg, b, bytes);
    };
    if (r.connect) thereAndBack('knock', r.connect, 60);
    if (r.tls) thereAndBack('secret', r.tls, 500);
    const leg = Math.min(half, (r.first - r.send) / 2);
    add('ask', true, r.send, r.send + leg, 400);
    const chunks = r.chunks.length ? r.chunks : [[r.first, r.bytes]];
    // Chrome sometimes counts pieces unzipped; the total it gives for the whole file is what really crossed the wire.
    const scale = r.bytes / (chunks.reduce((n, c) => n + c[1], 0) || 1);
    if (chunks[0][0] > r.first + 1) add('answer', false, r.first - leg, r.first, 0);
    for (const [t, bytes] of chunks) add('answer', false, Math.max(r.send + leg, t - leg), t, bytes * scale);
  });
  return drops.sort((a, b) => a.t0 - b.t0);
}

export const endOf = (recording) => Math.max(recording.load ?? 0, ...recording.requests.map((r) => Math.max(r.end, r.chunks.at(-1)?.[0] ?? 0))) + 60;

/** Bytes that have arrived by time t. */
export const bytesBy = (drops, t) => drops.reduce((s, d) => s + (d.kind === 'answer' && d.t1 <= t ? d.bytes : 0), 0);

export const fileCount = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'file' : 'files'}`;
export const formatBytes = (b) => (b < 1000 ? `${Math.round(b)} bytes` : b < 1e6 ? `${Math.round(b / 1000)} KB` : `${(b / 1e6).toFixed(1)} MB`);
export const formatMs = (ms) => (ms < 10 ? ms.toFixed(1) : Math.round(ms).toLocaleString('en-US'));

/** One sentence on what is happening at time t. */
export function storyAt(recording, t) {
  const { requests, places } = recording;
  const [r] = requests;
  const nameOf = (q) => (places[q.place].nearby ? 'somewhere nearby' : places[q.place].city);
  const city = nameOf(r);
  const within = (span) => span && t >= span[0] && t < span[1];
  if (t >= endOf(recording) - 60) {
    return `All here: ${fileCount(requests.length)} from ${places.length} ${places.length === 1 ? 'place' : 'places'}, in ${((endOf(recording) - 60) / 1000).toFixed(1)} seconds of real time.`;
  }
  if (t < r.first) {
    if (within(r.dns)) return `Looking up the address of ${r.host}.`;
    if (within(r.connect)) return `Knocking on a door${places[r.place].nearby ? '' : ' in'} ${city}. One drop out, one drop back.`;
    if (within(r.tls)) return 'Agreeing on a secret, so nobody can read along.';
    if (t >= r.send) return `Asking a computer${places[r.place].nearby ? '' : ' in'} ${city} for the page, then waiting.`;
    return 'Getting ready to ask.';
  }
  const busy = requests.filter((q) => q.start <= t && q.end > t);
  if (t < r.end && busy.length < 2) return `The page itself is arriving from ${city}.`;
  if (!busy.length) return 'A quiet moment while the browser thinks.';
  const knocking = busy.filter((q) => within(q.connect) || within(q.tls));
  if (knocking.length && knocking.length >= busy.length / 2) {
    return `The page needs more. New doors to knock on: ${[...new Set(knocking.map((q) => q.host))].slice(0, 2).join(', ')}.`;
  }
  return `${fileCount(busy.length)} on the way from ${[...new Set(busy.map(nameOf))].slice(0, 3).join(', ')}.`;
}

const NICE = [0.2, 0.5, 1, 2, 5, 10, 20];
/** A flash interval that freezes the longest crossing about ten times. */
export function flashFor(drops) {
  const longest = Math.max(...drops.map((d) => d.t1 - d.t0));
  return NICE.find((n) => longest / n <= 12) ?? 20;
}
export { NICE as FLASHES };
