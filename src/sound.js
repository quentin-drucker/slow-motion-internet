// Drops falling into milk, synthesized. A real plip is a trapped air bubble ringing, and it rises in pitch as it closes.
let ctx = null;
let out;
let room;
let volume = 0.7;
let last = 0;

export function wake() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  if (!window.AudioContext) return;
  ctx = new AudioContext();
  out = ctx.createGain();
  out.gain.value = volume;
  const limit = ctx.createDynamicsCompressor();
  out.connect(limit).connect(ctx.destination);
  const len = ctx.sampleRate * 0.9;
  const tail = ctx.createBuffer(2, len, ctx.sampleRate);
  for (const c of [0, 1]) tail.getChannelData(c).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 5; });
  room = ctx.createConvolver();
  room.buffer = tail;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;
  room.connect(wet).connect(out);
  // The studio itself: a lamp transformer humming, kept barely there.
  const hum = ctx.createGain();
  hum.gain.value = 0.006;
  for (const f of [60, 120.3, 180]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(hum); o.start(); }
  hum.connect(out);
}
export function setVolume(v) { volume = v; if (out) out.gain.setTargetAtTime(v, ctx.currentTime, 0.03); }

/** slow: how many times slower than life. Slower time sounds lower and longer, like tape. */
export function plip(bytes, ink, slow, pan = 0) {
  if (!ctx || ctx.state !== 'running' || volume === 0) return;
  const t = ctx.currentTime;
  if (t - last < 0.028) return; // a downpour is a texture, not a thousand voices
  last = t;
  const big = Math.min(1, Math.log10(Math.max(bytes, 40) / 40) / 4);
  const drag = Math.max(1, slow) ** 0.09;
  const f = ((ink ? 1500 : 1050) * (1 - 0.62 * big) * (0.88 + Math.random() * 0.24)) / drag;
  const long = (0.06 + 0.16 * big) * drag;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f * 0.72, t);
  o.frequency.exponentialRampToValueAtTime(f * 1.75, t + long);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime((ink ? 0.07 : 0.12) + 0.13 * big, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0005, t + long);
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
  o.connect(g).connect(p);
  p.connect(out);
  p.connect(room);
  o.start(t);
  o.stop(t + long + 0.02);
}

/** The camera shutter: two short clacks. */
export function shutter() {
  if (!ctx || ctx.state !== 'running') return;
  for (const [delay, f] of [[0, 2600], [0.055, 1700]]) {
    const n = ctx.createBufferSource();
    const b = ctx.createBuffer(1, ctx.sampleRate * 0.02, ctx.sampleRate);
    b.getChannelData(0).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; });
    n.buffer = b;
    const q = ctx.createBiquadFilter();
    q.type = 'bandpass';
    q.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0.35;
    n.connect(q).connect(g).connect(out);
    n.start(ctx.currentTime + delay);
  }
}
