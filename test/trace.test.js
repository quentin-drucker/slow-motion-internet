import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dropsOf, endOf, storyAt, bytesBy, flashFor } from '../src/trace.js';
import { kmBetween, fastestRoundTrip } from '../src/places.js';
import { PAGES } from '../src/pages.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../public/recordings/${id}.json`, import.meta.url)));

test('a known request becomes the right drops', () => {
  const drops = dropsOf({
    from: { lat: 0, lon: 0 }, places: [{ lat: 0, lon: 0 }],
    requests: [{ place: 0, trip: 20, bytes: 5000, start: 0, connect: [10, 30], tls: [30, 52], send: 52, first: 80, end: 95, chunks: [[80, 2000], [95, 3000]] }],
  });
  assert.deepEqual(drops.map((d) => [d.kind, d.out, d.t0, d.t1]), [
    ['knock', true, 10, 20], ['knock', false, 20, 30], ['secret', true, 30, 40], ['secret', false, 42, 52],
    ['ask', true, 52, 62], ['answer', false, 70, 80], ['answer', false, 85, 95]]);
});

test('every page on offer has a recording, and nothing else is shipped', () => {
  const files = readdirSync(new URL('../public/recordings/', import.meta.url)).map((f) => f.replace('.json', '')).sort();
  assert.deepEqual(files, PAGES.map((p) => p.id).sort());
});

for (const { id } of PAGES) {
  test(`${id}: the recording holds together`, () => {
    const rec = load(id);
    const text = JSON.stringify(rec);
    assert.ok(!/"(ip|remoteIPAddress|headers|cookie)"/i.test(text), 'no addresses or headers are published');
    assert.ok(!rec.requests.some((r) => r.path.includes('?')), 'no query strings are published');
    const drops = dropsOf(rec);
    const end = endOf(rec);
    for (const d of drops) assert.ok(d.t1 > d.t0 && d.t0 >= -0.01 && d.t1 <= end, JSON.stringify(d));
    for (const r of rec.requests) {
      if (!r.trip) continue;
      const floor = fastestRoundTrip(kmBetween(rec.from, rec.places[r.place]));
      assert.ok(r.trip + 1.01 >= floor, `${r.host} answered faster than light allows`);
    }
    const flash = flashFor(drops);
    assert.ok(Math.max(...drops.map((d) => d.t1 - d.t0)) / flash < 40);
    const weight = rec.requests.reduce((n, r) => n + r.bytes, 0);
    assert.ok(Math.abs(bytesBy(drops, end) - weight) < 1, 'every byte arrives, once');
    for (let t = 0; t <= end; t += end / 60) assert.ok(!/undefined|NaN/.test(storyAt(rec, t)));
  });
}
