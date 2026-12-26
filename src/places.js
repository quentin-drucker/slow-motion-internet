// Works out which city really answered a request. An IP address alone misleads: big networks use the same
// address in hundreds of cities, so clues written by the server that answered come first.

const WIKIMEDIA = { 1: 'IAD', 2: 'DFW', 3: 'AMS', 4: 'SFO', 5: 'SIN', 6: 'MRS', 7: 'GRU' };

/** The airport code a server names in its reply headers, or null. */
export function codeFromHeaders(headers) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const find = (name, pattern) => h[name]?.match(pattern)?.[1]?.toUpperCase();
  return find('cf-ray', /-([A-Z]{3})$/)
    ?? find('x-amz-cf-pop', /^([A-Z]{3})\d/)
    ?? find('x-served-by', /-([A-Z]{3})$/) // Fastly lists every cache on the way; the last one is nearest the reader
    ?? find('x-vercel-id', /^([a-z]{3})\d/)
    ?? WIKIMEDIA[h['x-cache']?.match(/cp(\d)\d{3}[^,]*$/)?.[1]]
    ?? null;
}

/** Google names its machines after the nearest airport, e.g. iad23s96-in-f14.1e100.net. */
export function codeFromHostname(name = '') {
  return name.match(/^(?:lc)?([a-z]{3})[a-z0-9]*-.*\.1e100\.net$/)?.[1].toUpperCase() ?? null;
}

const rad = Math.PI / 180;
export function kmBetween(a, b) {
  const s = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Light in glass fiber covers about 200 km each millisecond, so a round trip needs at least this long. */
export const fastestRoundTrip = (km) => km / 100;
