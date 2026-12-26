// Rebuilds a recorded page load as if the reader sat in another city.
// Where real connections from that city were measured (tools/measure.js), those are used. Otherwise the nearest known
// server is chosen and the trip is worked out from the distance.
import { kmBetween, fastestRoundTrip } from './places.js';
import { roundTrip } from './trace.js';

/** Real cables wander and routers take time: the measured trips come to roughly this. */
const guessTrip = (km) => fastestRoundTrip(km) * 1.8 + 3;

function answerFor(host, request, recording, world, city) {
  const known = world.hosts[host] ?? [];
  const index = world.from.findIndex((f) => kmBetween(f, city) < 60);
  const measured = known.find((a) => a.from === index);
  if (measured) {
    const place = measured.nearby ? { ...city, nearby: true } : { city: measured.city, country: measured.country, lat: measured.lat, lon: measured.lon, nearby: false };
    return { place, how: measured.how, trip: measured.trip, measured: true };
  }
  const recorded = recording.places[request.place];
  const near = known.map((a) => [kmBetween(a, city), a]).sort((a, b) => a[0] - b[0])[0]
    ?? (request.how === 'address' ? [kmBetween(recorded, city), recorded] : null);
  if (near && (near[0] > 300 || !near[1].nearby)) {
    const [km, a] = near;
    return { place: { city: a.city, country: a.country, lat: a.lat, lon: a.lon, nearby: false }, how: 'assumed', trip: guessTrip(km), measured: false };
  }
  return { place: { ...city, nearby: true }, how: 'network', trip: 8, measured: false }; // a network with servers in most big cities
}

/** Replays the same requests with new round trips. `trips[i]` is the round trip for request i. */
export function retime(recording, trips) {
  const order = recording.requests.map((r, i) => i).sort((a, b) => recording.requests[a].start - recording.requests[b].start);
  // A browser asks for a file because of something that arrived before. We can't see what, so a request waits for
  // everything that had arrived by the time it was made.
  const arrivals = recording.requests.flatMap((r, i) => [...r.chunks.map((c, k) => [c[0], i, k]), [r.end, i, -1]]).sort((a, b) => a[0] - b[0]);
  const out = [];
  let next = 0;
  let latest = 0;
  let moved = 0;
  const shiftTo = (t) => {
    for (; next < arrivals.length && arrivals[next][0] <= t && out[arrivals[next][1]]; next++) {
      const [at, i, k] = arrivals[next];
      latest = at;
      moved = Math.max(moved, k < 0 ? out[i].end : out[i].chunks[k][0]);
    }
    return moved + (t - latest);
  };
  for (const i of order) {
    const r = recording.requests[i];
    const change = trips[i] - roundTrip(recording, r);
    let shift = shiftTo(r.start) - r.start;
    const n = { ...r, start: r.start + shift, trip: trips[i] };
    const move = (span) => span && span.map((t) => t + shift);
    /** A step that holds one round trip gets longer or shorter by the difference. */
    const stretch = (span) => {
      if (!span) return null;
      const long = Math.max(0.1, span[1] - span[0] + change);
      const moved_ = [span[0] + shift, span[0] + shift + long];
      shift += long - (span[1] - span[0]);
      return moved_;
    };
    n.dns = move(r.dns);
    n.connect = stretch(r.connect);
    n.tls = stretch(r.tls);
    [n.send, n.first] = stretch([r.send, r.first]);
    n.end = r.end + shift;
    n.chunks = r.chunks.map(([t, b]) => [t + shift, b]);
    out[i] = n;
  }
  return { ...recording, requests: out, load: recording.load === null ? null : shiftTo(recording.load) };
}

export function relocate(recording, world, city) {
  if (kmBetween(city, recording.from) < 60) return recording;
  const places = [];
  const answers = recording.requests.map((r) => answerFor(r.host, r, recording, world, city));
  const from = { city: city.city, country: city.country, lat: city.lat, lon: city.lon };
  const moved = { ...recording, from, places };
  const requests = answers.map((a, i) => {
    let place = places.findIndex((p) => p.nearby === a.place.nearby && kmBetween(p, a.place) < 80);
    if (place < 0) place = places.push(a.place) - 1;
    return { place, how: a.how, measured: a.measured, trip: roundTrip(moved, { place, trip: a.trip }) };
  });
  const timed = retime(recording, requests.map((r) => r.trip));
  return { ...timed, from, places, requests: timed.requests.map((r, i) => ({ ...r, ...requests[i] })),
    rebuilt: { measured: requests.filter((r) => r.measured).length, date: world.measured } };
}
