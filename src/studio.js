// Everything three.js: the globe, the drops, the crowns and the camera.
import * as THREE from 'three';
import * as shaders from './shaders.js';

const MOST = { drops: 1200, ghosts: 3600, crowns: 80, pools: 24, cables: 9000 };
export const SPLASH = 46; // how long a crown lasts, in ms of the page's own time
export const DYES = {
  red: { paper: '#c0141c', deep: '#4d0409', lacquer: '#c30d14' },
  cobalt: { paper: '#1d4fc4', deep: '#07163f', lacquer: '#0f3fc0' },
  bottle: { paper: '#0f7a54', deep: '#03261b', lacquer: '#05694a' },
  tangerine: { paper: '#e0620f', deep: '#571c02', lacquer: '#e04a05' },
};

export function toVec(lat, lon, out = new THREE.Vector3()) {
  const a = lat * THREE.MathUtils.DEG2RAD;
  const o = lon * THREE.MathUtils.DEG2RAD;
  return out.set(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
}
export const toLatLon = (v) => ({ lat: Math.asin(v.y / v.length()) * THREE.MathUtils.RAD2DEG, lon: Math.atan2(-v.z, v.x) * THREE.MathUtils.RAD2DEG });

const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createStudio(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.06, 20);
  const color = () => ({ value: new THREE.Color() });
  const shared = { uPaper: color(), uDeep: color(), uLacquer: color(), uAspect: { value: 1 }, uTime: { value: 0 }, uUnit: { value: 0.03 }, uLand: { value: null } };
  const material = (s, extra) => new THREE.ShaderMaterial({ ...s, uniforms: shared, ...extra });

  const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(shaders.paper, { depthTest: false, depthWrite: false }));
  paper.frustumCulled = false;
  paper.renderOrder = -2;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), material(shaders.globe));
  globe.renderOrder = -1;
  scene.add(paper, globe);
  let map = null; // the same land picture, readable from here: which spots are water?
  const isLand = (v) => {
    const x = Math.floor((Math.atan2(-v.z, v.x) / (2 * Math.PI) + 0.5) * map.width) % map.width;
    const y = Math.min(map.height - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, v.y))) / Math.PI) * map.height));
    return map.data[(y * map.width + x) * 4] > 127;
  };
  const ready = new THREE.TextureLoader().loadAsync('land.webp').then((t) => {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 1024;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(t.image, 0, 0, c.width, c.height);
    map = g.getImageData(0, 0, c.width, c.height);
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    shared.uLand.value = t;
  });

  function crowd(base, max, attributes, mat) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
    const arrays = {};
    for (const [k, size] of Object.entries(attributes)) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, a);
      arrays[k] = a;
    }
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    let n = 0;
    return {
      mesh, max,
      start() { n = 0; },
      add(values) {
        if (n >= max) return false;
        for (const k in values) arrays[k].set(values[k], n * arrays[k].itemSize);
        n++;
        return true;
      },
      finish() {
        g.instanceCount = n;
        mesh.visible = n > 0;
        for (const k in arrays) { arrays[k].clearUpdateRanges(); arrays[k].addUpdateRange(0, n * arrays[k].itemSize); arrays[k].needsUpdate = true; }
      },
    };
  }
  const soft = { transparent: true, depthWrite: false };
  const shades = crowd(new THREE.CircleGeometry(1, 20), MOST.drops, { aPos: 3, aLook: 3 }, material(shaders.shade, soft));
  const cables = crowd(new THREE.PlaneGeometry(1, 1), MOST.cables, { aPos: 3, aEnd: 3, aLook: 4 }, material(shaders.cable, soft));
  const pools = crowd(new THREE.RingGeometry(0, 1, 64, 18), MOST.pools, { aPos: 3, aLook: 4 }, material(shaders.pool));
  const solid = crowd(new THREE.SphereGeometry(1, 20, 14), MOST.drops, { aPos: 3, aDir: 3, aLook: 4 }, material(shaders.drop));
  const ghosts = crowd(new THREE.SphereGeometry(1, 12, 8), MOST.ghosts, { aPos: 3, aDir: 3, aLook: 4 }, material(shaders.drop, soft));
  const crowns = crowd(new THREE.PlaneGeometry(1, 1, 110, 22).translate(0.5, 0.5, 0), MOST.crowns, { aPos: 3, aLook: 4 }, material(shaders.crown, { side: THREE.DoubleSide }));
  const beads = crowd(new THREE.SphereGeometry(1, 12, 8), MOST.crowns * 16, { aPos: 3, aLook: 4, aBead: 1 }, material(shaders.beads));
  shades.mesh.renderOrder = 1;
  ghosts.mesh.renderOrder = 3;

  // The camera hangs over a point on the globe and leans back as it comes down, so nearby hops show their height.
  // `q` turns the whole view around the globe freely, poles included: there is no direction it can lock up in.
  const view = { q: new THREE.Quaternion(), alt: 2.6, lean: 0 }; // lean (radians) is the viewer's own tilt on top
  const goal = { q: new THREE.Quaternion(), alt: 2.6, lean: 0 };
  const spin = new THREE.Vector3(); // what is left of a throw: axis times radians per second
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const step = new THREE.Quaternion();
  const over = (q) => new THREE.Vector3().copy(Z).applyQuaternion(q); // the point the view hangs over
  const upOf = (q) => new THREE.Vector3().copy(Y).applyQuaternion(q);
  /** How far north is from straight up on screen, in radians. */
  function heading(q = view.q) {
    const p = over(q);
    const n = upOf(q);
    const north = Y.clone().addScaledVector(p, -p.y);
    return Math.atan2(n.clone().cross(north).dot(p), n.dot(north));
  }
  function facing(p) {
    const n = Math.abs(p.y) > 0.9999 ? new THREE.Vector3(1, 0, 0) : Y.clone().addScaledVector(p, -p.y).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(n.clone().cross(p), n, p));
  }
  function turn(axis, angle) {
    step.setFromAxisAngle(axis, angle);
    view.q.premultiply(step).normalize();
    goal.q.premultiply(step).normalize();
  }
  const steer = { free: false, held: false }; // free: the viewer chose which way is up, so leave it alone
  const inset = { bottom: 0 };
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const look = new THREE.Vector3();
  function aim() {
    P.copy(Z).applyQuaternion(view.q);
    N.copy(Y).applyQuaternion(view.q);
    const tilt = Math.max(0, Math.min(1.35, 0.9 * (1 - ease(0.2, 1.9, view.alt)) + view.lean));
    camera.position.copy(P).addScaledVector(P, view.alt * Math.cos(tilt)).addScaledVector(N, -view.alt * Math.sin(tilt));
    look.copy(P).multiplyScalar(Math.max(1 - ease(0.9, 2.3, view.alt), ease(0, 0.5, view.lean)));
    camera.up.copy(N);
    camera.lookAt(look);
    camera.updateMatrixWorld();
  }
  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    shared.uAspect.value = w / h;
    camera.setViewOffset(w, h, 0, inset.bottom / 2, w, h); // center the globe in the space above the strip
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  const ray = new THREE.Raycaster();
  const ball = new THREE.Sphere(new THREE.Vector3(), 1);
  const hit = new THREE.Vector3();
  const mouse = new THREE.Vector2();
  function pick(x, y) {
    mouse.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    ray.setFromCamera(mouse, camera);
    return ray.ray.intersectSphere(ball, hit) ? hit.clone() : null;
  }

  const unit = () => 0.0175 * Math.min(view.alt, 2.4) ** 0.9; // drops keep about the same size on screen at any height

  /** The way from a to b: hops over land, and runs through a cable at sea level wherever there is water. */
  function route(a, b) {
    const angle = Math.max(a.angleTo(b), 1e-4);
    const side = new THREE.Vector3().copy(b).addScaledVector(a, -a.dot(b)).normalize();
    const n = Math.max(12, Math.min(96, Math.round(angle * 60)));
    const ground = (t, out) => out.copy(a).multiplyScalar(Math.cos(angle * t)).addScaledVector(side, Math.sin(angle * t));
    const points = Array.from({ length: n + 1 }, (_, i) => ground(i / n, new THREE.Vector3()));
    const sea = points.slice(1).map((p, i) => !isLand(p.clone().add(points[i]).normalize()));
    // Lakes and narrow straits don't count as sea, and small islands don't interrupt it.
    const runs = () => { const r = []; sea.forEach((s, i) => { if (r.length && r.at(-1).s === s) r.at(-1).to = i + 1; else r.push({ s, from: i, to: i + 1 }); }); return r; };
    const km = (r) => ((r.to - r.from) / n) * angle * 6371;
    for (const r of runs()) if (r.s && km(r) < 260) sea.fill(false, r.from, r.to);
    for (const r of runs()) if (!r.s && km(r) < 160 && r.from > 0 && r.to < n) sea.fill(true, r.from, r.to);
    const legs = runs();
    return {
      points, sea, angle, seaKm: legs.reduce((s, r) => s + (r.s ? km(r) : 0), 0),
      seaAt: (t) => sea[Math.max(0, Math.min(n - 1, Math.floor(t * n)))],
      at(t, out) {
        const x = Math.max(0, Math.min(1, t)) * n;
        const leg = legs.find((r) => x <= r.to) ?? legs.at(-1);
        const long = ((leg.to - leg.from) / n) * angle;
        const f = (x - leg.from) / (leg.to - leg.from);
        const height = leg.s ? 0 : (0.045 * Math.min(long * 12, 1) + 0.19 * long * (1 - long / 7)) * 4 * f * (1 - f);
        return ground(t, out).multiplyScalar(1.002 + height);
      },
    };
  }

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const pen = {
    /** Draws a drop part way along an arc, with its frozen earlier selves if `flashes` lists where those were. */
    drop(path, t, size, ink, phase, flashes) {
      const u = unit() * size;
      path.at(t, p0);
      path.at(Math.min(1, t + 0.01), p1).sub(p0);
      if (t > 0.99) { path.at(t - 0.01, p1).sub(p0).negate(); }
      solid.add({ aPos: p0.toArray(), aDir: p1.toArray(), aLook: [u, ink, 1, phase] });
      const up = p0.length() - 1;
      if (path.seaAt(t)) shades.add({ aPos: p0.toArray(), aLook: [u * 4.6, 0.5, 1] }); // afloat: ripples instead of a shadow
      else shades.add({ aPos: p0.toArray(), aLook: [u * (1.5 + up * 6), 0.62 / (1 + up * 7), 0] });
      flashes?.forEach((f, i) => {
        path.at(f, p0);
        path.at(Math.min(1, f + 0.01), p1).sub(p0);
        ghosts.add({ aPos: p0.toArray(), aDir: p1.toArray(), aLook: [u * 0.86, ink, Math.max(0.12, 0.62 - i * 0.045), phase - i] });
      });
    },
    splash(at, size, ink, age, seed) {
      const look4 = [unit() * size, ink, age, seed];
      const pos = at.toArray();
      if (!crowns.add({ aPos: pos, aLook: look4 })) return;
      for (let i = 0; i < 16; i++) beads.add({ aPos: pos, aLook: look4, aBead: [i] });
    },
    pool(at, size, stir, ink = 0) { if (size > 0) pools.add({ aPos: at.toArray(), aLook: [unit() * size, ink, stir, 0] }); },
  };

  return {
    ready, view, goal, inset, pick, route, resize, unit, aim, turn, heading, spin, steer,
    /** Rotates the picture around its middle. */
    swing(angle) { turn(over(view.q), angle); steer.free = true; },
    /** Turns by a distance on screen, for when there is no spot on the globe to hold on to. */
    push(dx, dy) {
      const k = (2 * Math.min(view.alt, 2.6) * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;
      const right = upOf(view.q).cross(over(view.q));
      turn(upOf(view.q), -dx * k);
      turn(right, -dy * k);
    },
    level() { goal.q.copy(facing(over(goal.q))); goal.lean = 0; steer.free = false; },
    face(p) { goal.q.copy(facing(p)); spin.set(0, 0, 0); steer.free = false; },
    north: Y,
    where: () => toLatLon(over(view.q)),
    /** Lays the cables for the given routes: [route, strength 0..1]. */
    lay(list) {
      cables.start();
      for (const [r, strength] of list) {
        for (let i = 0; i < r.points.length - 1; i++) {
          if (!cables.add({ aPos: r.points[i].toArray(), aEnd: r.points[i + 1].toArray(), aLook: [r.sea[i] ? 1 : 0, strength, i, r.angle] })) break;
        }
      }
      cables.finish();
    },
    dye(name) {
      const d = DYES[name] ?? DYES.red;
      shared.uPaper.value.set(d.paper); shared.uDeep.value.set(d.deep); shared.uLacquer.value.set(d.lacquer);
    },
    /** Frames a set of points around home. */
    frame(home, points) {
      const far = points.reduce((m, p) => (p.angleTo(home) > m.angleTo(home) ? p : m), home);
      const mid = home.clone().add(far).normalize();
      const reach = Math.max(...points.map((p) => p.angleTo(mid)), 0.02);
      goal.q.copy(facing(mid));
      goal.lean = 0;
      spin.set(0, 0, 0);
      steer.free = false;
      goal.alt = Math.min(3.5, Math.max(0.95, reach * 3.5)) * Math.max(1, Math.min(2, 1.05 / camera.aspect));
    },
    draw(paint, seconds, dt, instant) {
      const k = instant ? 1 : 1 - Math.exp(-dt * 5);
      const speed = spin.length();
      if (!steer.held && speed > 0.01) {
        turn(P.copy(spin).divideScalar(speed), speed * dt);
        spin.multiplyScalar(Math.exp(-dt * 2.4));
      }
      // Turning a ball by hand slowly rolls it. Unless the viewer rotated on purpose, let north drift back up.
      if (!steer.held && !steer.free) {
        const off = heading(goal.q);
        if (Math.abs(off) < 1.1 && Math.abs(over(goal.q).y) < 0.92) goal.q.premultiply(step.setFromAxisAngle(over(goal.q), off * (1 - Math.exp(-dt * 1.6))));
      }
      view.q.slerp(goal.q, k);
      view.alt *= (goal.alt / view.alt) ** k;
      view.lean += (goal.lean - view.lean) * k;
      shared.uTime.value = seconds;
      shared.uUnit.value = unit();
      aim();
      for (const c of [shades, pools, solid, ghosts, crowns, beads]) c.start();
      paint(pen);
      for (const c of [shades, pools, solid, ghosts, crowns, beads]) c.finish();
      renderer.render(scene, camera);
    },
    /** The spot on the globe's visible edge nearest to a point around the back. */
    edge(v) {
      const c = p0.copy(camera.position).normalize();
      const cos = 1 / camera.position.length();
      const out = v.clone().addScaledVector(c, -v.dot(c)).normalize();
      p1.copy(c).multiplyScalar(cos).addScaledVector(out, Math.sqrt(1 - cos * cos)).project(camera);
      return { x: (p1.x + 1) / 2 * innerWidth, y: (1 - p1.y) / 2 * innerHeight };
    },
    /** Where a point on the globe is on screen, or null when it is around the back. */
    project(v) {
      p0.copy(camera.position).sub(v);
      if (p0.dot(v) < 0.02 * p0.length()) return null;
      p1.copy(v).project(camera);
      return { x: (p1.x + 1) / 2 * innerWidth, y: (1 - p1.y) / 2 * innerHeight };
    },
    counts: () => ({ drops: solid.mesh.geometry.instanceCount, ghosts: ghosts.mesh.geometry.instanceCount, crowns: crowns.mesh.geometry.instanceCount }),
  };
}
