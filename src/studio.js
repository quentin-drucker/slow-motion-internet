// Everything three.js: the globe, the drops, the crowns and the camera.
import * as THREE from 'three';
import * as shaders from './shaders.js';

const MOST = { drops: 900, ghosts: 3200, crowns: 48 };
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
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 30);
  const color = () => ({ value: new THREE.Color() });
  const shared = { uPaper: color(), uDeep: color(), uLacquer: color(), uAspect: { value: 1 }, uTime: { value: 0 }, uLand: { value: null } };
  const material = (s, extra) => new THREE.ShaderMaterial({ ...s, uniforms: shared, ...extra });

  const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(shaders.paper, { depthTest: false, depthWrite: false }));
  paper.frustumCulled = false;
  paper.renderOrder = -2;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), material(shaders.globe));
  globe.renderOrder = -1;
  scene.add(paper, globe);
  const ready = new THREE.TextureLoader().loadAsync('land.webp').then((t) => {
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
  const shades = crowd(new THREE.CircleGeometry(1, 20), MOST.drops, { aPos: 3, aLook: 2 }, material(shaders.shade, soft));
  const pools = crowd(new THREE.RingGeometry(0, 1, 64, 18), 2, { aPos: 3, aLook: 4 }, material(shaders.pool));
  const solid = crowd(new THREE.SphereGeometry(1, 20, 14), MOST.drops, { aPos: 3, aDir: 3, aLook: 4 }, material(shaders.drop));
  const ghosts = crowd(new THREE.SphereGeometry(1, 12, 8), MOST.ghosts, { aPos: 3, aDir: 3, aLook: 4 }, material(shaders.drop, soft));
  const crowns = crowd(new THREE.PlaneGeometry(1, 1, 110, 22).translate(0.5, 0.5, 0), MOST.crowns, { aPos: 3, aLook: 4 }, material(shaders.crown, { side: THREE.DoubleSide }));
  const beads = crowd(new THREE.SphereGeometry(1, 12, 8), MOST.crowns * 16, { aPos: 3, aLook: 4, aBead: 1 }, material(shaders.beads));
  shades.mesh.renderOrder = 1;
  ghosts.mesh.renderOrder = 3;

  // The camera hangs over a point on the globe and leans back as it comes down, so nearby hops show their height.
  const view = { lat: 30, lon: -60, alt: 2.6, heading: 0, lean: 0 }; // heading and lean (radians) are the viewer's own tilt on top
  const goal = { ...view };
  const inset = { bottom: 0 };
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const look = new THREE.Vector3();
  function aim() {
    toVec(view.lat, view.lon, P);
    N.set(0, 1, 0).addScaledVector(P, -P.y).normalize().applyAxisAngle(P, view.heading);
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

  /** A crossing between two points: position at 0..1 along it. */
  function arc(a, b) {
    const angle = a.angleTo(b);
    const side = new THREE.Vector3().copy(b).addScaledVector(a, -a.dot(b)).normalize();
    return {
      at(t, out) {
        const height = (0.045 * Math.min(angle * 12, 1) + 0.3 * angle * (1 - angle / 7) * 0.62) * 4 * t * (1 - t);
        return out.copy(a).multiplyScalar(Math.cos(angle * t)).addScaledVector(side, Math.sin(angle * t)).multiplyScalar(1.002 + height);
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
      shades.add({ aPos: p0.toArray(), aLook: [u * (1.5 + up * 6), 0.62 / (1 + up * 7)] });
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
    ready, view, goal, inset, pick, arc, resize, unit, aim,
    dye(name) {
      const d = DYES[name] ?? DYES.red;
      shared.uPaper.value.set(d.paper); shared.uDeep.value.set(d.deep); shared.uLacquer.value.set(d.lacquer);
    },
    /** Frames a set of points around home. */
    frame(home, points) {
      const far = points.reduce((m, p) => (p.angleTo(home) > m.angleTo(home) ? p : m), home);
      const mid = home.clone().add(far).normalize();
      const reach = Math.max(...points.map((p) => p.angleTo(mid)), 0.02);
      Object.assign(goal, toLatLon(mid), { heading: 0, lean: 0 });
      goal.alt = Math.min(3.5, Math.max(0.95, reach * 3.5)) * Math.max(1, Math.min(1.75, 1.05 / camera.aspect));
      goal.lat = Math.max(-70, Math.min(70, goal.lat));
    },
    draw(paint, seconds, dt, instant) {
      const k = instant ? 1 : 1 - Math.exp(-dt * 5);
      view.lat += (goal.lat - view.lat) * k;
      view.lon += (((goal.lon - view.lon + 540) % 360 + 360) % 360 - 180) * k;
      view.alt *= (goal.alt / view.alt) ** k;
      view.heading += Math.atan2(Math.sin(goal.heading - view.heading), Math.cos(goal.heading - view.heading)) * k;
      view.lean += (goal.lean - view.lean) * k;
      shared.uTime.value = seconds;
      aim();
      for (const c of [shades, pools, solid, ghosts, crowns, beads]) c.start();
      paint(pen);
      for (const c of [shades, pools, solid, ghosts, crowns, beads]) c.finish();
      renderer.render(scene, camera);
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
