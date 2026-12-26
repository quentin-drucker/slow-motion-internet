import test from 'node:test';
import assert from 'node:assert/strict';
import { codeFromHeaders, codeFromHostname, kmBetween, fastestRoundTrip } from '../src/places.js';

test('servers name their own city in reply headers', () => {
  assert.equal(codeFromHeaders({ 'CF-Ray': '9b41d0f3cbd2e1a7-SEA' }), 'SEA');
  assert.equal(codeFromHeaders({ 'x-amz-cf-pop': 'HIO52-P1' }), 'HIO');
  assert.equal(codeFromHeaders({ 'x-served-by': 'cache-iad-kiad7000171-IAD, cache-bfi-krnt7300055-BFI' }), 'BFI');
  assert.equal(codeFromHeaders({ 'x-cache': 'cp2041 miss, cp4037 hit/12' }), 'SFO');
  assert.equal(codeFromHeaders({ server: 'nginx' }), null);
});
test('Google machine names give an airport, old style and new', () => {
  assert.equal(codeFromHostname('iad23s96-in-f14.1e100.net'), 'IAD');
  assert.equal(codeFromHostname('pnseaa-ab-in-f10.1e100.net'), 'SEA');
  assert.equal(codeFromHostname('any-in-2678.1e100.net'), null);
  assert.equal(codeFromHostname('ec2-1-2-3-4.compute.amazonaws.com'), null);
});
test('distance and the speed limit of light in fiber', () => {
  const km = kmBetween({ lat: 40.71, lon: -74.01 }, { lat: 51.51, lon: -0.13 });
  assert.ok(Math.abs(km - 5570) < 20, `${km}`);
  assert.equal(fastestRoundTrip(1000), 10);
});
