import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relocate, retime } from '../src/relocate.js';
import { dropsOf, endOf, roundTrip, storyAt } from '../src/trace.js';
import { kmBetween, fastestRoundTrip } from '../src/places.js';
import { PAGES } from '../src/pages.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../public/${f}`, import.meta.url)));
const world = read('world.json');
const cities = read('cities.json');
const pages = Object.fromEntries(PAGES.map(({ id }) => [id, read(`recordings/${id}.json`)]));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('with the same round trips, a page load comes out exactly as recorded', () => {
  for (const rec of Object.values(pages)) {
    const same = retime(rec, rec.requests.map((r) => roundTrip(rec, r)));
    rec.requests.forEach((r, i) => { for (const k of ['start', 'send', 'first', 'end']) if (r.first - r.send >= 0.1) near(same.requests[i][k], r[k]); });
  }
});

test('every page works from every measured city and from far-flung places', () => {
  const spots = [...world.from, ...['Reykjavík', 'Honolulu', 'Perth', 'Ushuaia', 'Suva'].map((n) => cities.find((c) => c[0] === n)).filter(Boolean)
    .map(([city, country, lat, lon]) => ({ city, country, lat, lon }))];
  assert.ok(spots.length >= 19);
  for (const rec of Object.values(pages)) for (const spot of spots) {
    const moved = relocate(rec, world, spot);
    assert.equal(moved.requests.length, rec.requests.length);
    const end = endOf(moved);
    assert.ok(Number.isFinite(end) && end > 0 && end < 120000, `${rec.name} from ${spot.city}: ${end}`);
    for (const d of dropsOf(moved)) assert.ok(d.t1 > d.t0 && d.t1 <= end + 0.01 && d.t0 > -0.01);
    for (const r of moved.requests) assert.ok(r.trip + 2 >= fastestRoundTrip(kmBetween(moved.from, moved.places[r.place])), 'faster than light');
    assert.ok(!/undefined|NaN/.test(storyAt(moved, end / 3)));
  }
});

test('moving the reader changes the answer the way the measurements say', () => {
  const from = (name) => world.from.find((f) => f.city.startsWith(name));
  const main = (rec) => rec.places[rec.requests[0].place].city;
  assert.equal(main(relocate(pages.wikipedia, world, from('Sydney'))), 'Singapore');
  assert.equal(main(relocate(pages.wikipedia, world, from('London'))), 'Amsterdam');
  assert.equal(main(relocate(pages.iceland, world, from('London'))), 'Reykjavík');
  assert.ok(endOf(relocate(pages.cern, world, from('Frankfurt'))) < endOf(relocate(pages.cern, world, from('Auckland'))));
});
