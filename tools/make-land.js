// Draws the continents (Natural Earth, public domain) as a height map of poured milk: public/land.webp
// Red: a crisp coast, blurred just enough to give the milk a rounded lip. Green: a wide swell for the body of it.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { feature } from 'topojson-client';

const W = 4096;
const H = W / 2;
const topo = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/land-50m.json')));
const land = feature(topo, topo.objects.land);
const shapes = land.type === 'FeatureCollection' ? land.features.map((f) => f.geometry) : [land.geometry];
// The outlines run straight across the date line, so follow each one around and draw it once per turn of the map.
function outline(ring) {
  let shift = 0;
  const pts = ring.map(([x, y], i) => {
    if (i) { const jump = x - ring[i - 1][0]; if (jump > 180) shift -= 360; else if (jump < -180) shift += 360; }
    return [x + shift, y];
  });
  if (Math.abs(pts.at(-1)[0] - pts[0][0]) > 180) pts.push([pts.at(-1)[0], -90], [pts[0][0], -90]); // Antarctica circles the pole
  return [-360, 0, 360].map((turn) => `M${pts.map(([x, y]) => `${(((x + turn + 180) / 360) * W).toFixed(1)} ${(((90 - y) / 180) * H).toFixed(1)}`).join('L')}Z`).join('');
}
const d = shapes.flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)).flat().map(outline).join('');
const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%"/><path d="${d}" fill="#fff" fill-rule="evenodd"/></svg>`);
const layer = (sigma) => sharp(svg, { limitInputPixels: false }).blur(sigma).greyscale().raw().toBuffer();
const [lip, body] = await Promise.all([layer(2.6), layer(14)]);
const rgb = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++) { rgb[i * 3] = lip[i]; rgb[i * 3 + 1] = body[i]; }
const info = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 88 }).toFile('public/land.webp');
console.log(`public/land.webp ${Math.round(info.size / 1024)} KB`);
