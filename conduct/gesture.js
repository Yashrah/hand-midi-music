// The conductor's beating gesture, from pose world landmarks (metres, Y down). Pure: no DOM, no clock.
// Baton.update() returns { moving, bpm, size, sharp, energy, ictus, hands } where bpm is the beat the hands
// are giving (0 = none clear), size 0..1 how large the gestures are, sharp 0..1 smooth..jerky.

export const GEST = {
  onSpeed: 0.28,      // m/s: hands faster than this are conducting
  offSpeed: 0.14,     // ...and slower than this for stillMs are not
  stillMs: 700,
  window: 1.6,        // s of hand positions kept for size and sharpness
  sizeLo: 0.08, sizeHi: 0.75, // m of hand travel mapped onto size 0..1
  ictusDown: 0.25,    // m/s downward before a turn upward counts as a beat
  ictusMinMs: 240,
  beats: 4,           // intervals remembered for the tempo
  sharpLo: 1.7, sharpHi: 3.2, // peak/mean hand speed: a sine wave gives 1.57, a flick much more
};

const clamp01 = v => Math.max(0, Math.min(1, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

export class Baton {
  constructor(opts = {}) {
    this.o = { ...GEST, ...opts };
    this.h = [0, 1].map(() => ({ p: null, v: { x: 0, y: 0, z: 0 }, sp: 0, wasDown: false, hist: [] }));
    this.last = null; this.energy = 0; this.moving = false; this.stillT = 0; this.ticks = []; this.ictusN = 0;
    this.size = 0; this.sharp = 0;
  }
  // yaw: the facing Orienter settled on (deg). It ignores the tracker's left/right swaps, so pass it when there is one.
  update(world, nowMs, yaw = null) {
    const o = this.o;
    const out = { moving: this.moving, bpm: 0, size: this.size, sharp: this.sharp, energy: this.energy, ictus: this.ictusN, hands: null };
    if (!world || world.length < 25) {   // nobody there: forget the hands, so whoever steps in next is not measured against them
      for (const H of this.h) { H.p = null; H.raw = []; H.hist = []; H.sp = 0; H.wasDown = false; H.v = { x: 0, y: 0, z: 0 }; }
      this.last = null; this.energy = 0; this.ticks.length = 0; this.moving = out.moving = false; return out; }
    const dt = this.last == null ? 0.033 : Math.min(0.2, Math.max(0.001, (nowMs - this.last) / 1000));
    this.last = nowMs;
    const mid = { x: (world[11].x + world[12].x) / 2, y: (world[11].y + world[12].y) / 2, z: (world[11].z + world[12].z) / 2 };
    let top = 0;
    // the shoulders give the body's frame with no lag; the settled facing only says when they are swapped
    const sx = world[11].x - world[12].x, sz = world[11].z - world[12].z, sl = Math.hypot(sx, sz) || 1;
    let ax = sx / sl, az = sz / sl;
    if (yaw != null && ax * Math.cos(yaw * Math.PI / 180) - az * Math.sin(yaw * Math.PI / 180) < -0.5) { ax = -ax; az = -az; }
    // in the body's own frame (x along the shoulders, z out in front), so turning on the spot is not arm movement
    const P = [15, 16].map(wi => { const w = world[wi], dx = w.x - mid.x, dz = w.z - mid.z; return { x: dx * ax + dz * az, y: w.y - mid.y, z: dz * ax - dx * az, vis: w.visibility ?? 1 }; });
    // the tracker swapping left and right: each wrist lands where the other one was. Keep each hand with its own wrist.
    const [a0, a1] = this.h.map(H => H.p), d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    if (a0 && a1 && d(P[0], a1) + d(P[1], a0) + 0.1 < d(P[0], a0) + d(P[1], a1)) P.reverse();
    out.hands = [];
    P.forEach((raw, k) => {
      const H = this.h[k];
      out.hands.push(raw);
      if (raw.vis < 0.4) { H.p = null; H.raw = []; H.sp *= 0.8; return; }
      // median of the last three poses: one misplaced wrist in one frame is not a gesture
      (H.raw ??= []).push(raw); if (H.raw.length > 3) H.raw.shift();
      const med = q => H.raw.map(r => r[q]).sort((a, b) => a - b)[H.raw.length >> 1], p = { x: med('x'), y: med('y'), z: med('z') };
      if (H.p) {
        const a = ease(dt, 0.05);
        for (const q of ['x', 'y', 'z']) H.v[q] += ((p[q] - H.p[q]) / dt - H.v[q]) * a;
        H.sp = Math.hypot(H.v.x, H.v.y, H.v.z);
      }
      H.p = p;
      H.hist.push({ t: nowMs, x: p.x, y: p.y, z: p.z, sp: H.sp });
      while (H.hist.length && nowMs - H.hist[0].t > o.window * 1000) H.hist.shift();
      if (H.sp > top) top = H.sp;
    });
    this.energy += (top - this.energy) * ease(dt, 0.2);
    if (this.energy > o.onSpeed) { this.moving = true; this.stillT = nowMs; }
    else if (this.energy > o.offSpeed) this.stillT = nowMs;
    else if (nowMs - this.stillT > o.stillMs) this.moving = false;

    // a beat: a hand was going down and turns upward (both hands together count once)
    for (const H of this.h) {
      if (H.v.y > o.ictusDown) H.wasDown = true;
      else if (H.wasDown && H.v.y < 0) {
        H.wasDown = false;
        if (!this.ticks.length || nowMs - this.ticks[this.ticks.length - 1] > o.ictusMinMs) { this.ticks.push(nowMs); this.ictusN++; }
        if (this.ticks.length > o.beats + 1) this.ticks.shift();
      }
    }
    const gaps = [];
    for (let i = 1; i < this.ticks.length; i++) gaps.push(this.ticks[i] - this.ticks[i - 1]);
    if (gaps.length >= 2) {
      const med = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
      if (nowMs - this.ticks[this.ticks.length - 1] < med * 2.2 && med < 2500) out.bpm = 60000 / med;
      else if (nowMs - this.ticks[this.ticks.length - 1] > 3000) this.ticks.length = 0;
    }

    // size: how far the busier hand travelled in the window; sharp: how peaky its speed was
    let size = 0, sharp = 0;
    for (const G of this.h) {
      if (G.hist.length < 4) continue;
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, sum = 0, pk = 0;
      for (const q of G.hist) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); sum += q.sp; pk = Math.max(pk, q.sp); }
      const ext = Math.hypot(x1 - x0, y1 - y0, z1 - z0), mean = sum / G.hist.length;
      if (ext > size) { size = ext; sharp = mean > 0.05 ? pk / mean : 0; }
    }
    this.size += (clamp01((size - o.sizeLo) / (o.sizeHi - o.sizeLo)) - this.size) * ease(dt, 0.35);
    this.sharp += (clamp01((sharp - o.sharpLo) / (o.sharpHi - o.sharpLo)) - this.sharp) * ease(dt, 0.5);
    out.moving = this.moving; out.size = this.size; out.sharp = this.sharp; out.energy = this.energy; out.ictus = this.ictusN;
    return out;
  }
}

// The beat the hands give, as a multiple of the written tempo, kept inside musical limits. A visitor who
// beats half as often as the score's pulse is taken to be beating every other beat.
export function tempoRatio(g, scoreBpm, lo = 0.55, hi = 1.4) {
  let r;
  if (g.bpm > 0) { r = g.bpm / scoreBpm; while (r < lo * 0.9) r *= 2; while (r > hi * 1.3) r /= 2; }
  else r = 0.6 + 0.55 * clamp01(g.energy / 1.6);           // no clear beat yet: faster hands, faster music
  return Math.max(lo, Math.min(hi, r));
}

// Scripted conductor for ?demo=1, as figure3d arguments. It waits, starts hesitantly and stops, starts
// again, turns to each section and raises it, builds to large sharp beats, then drops its arms.
// Rows: [t, yaw, arm height (deg), beat size (deg), beats per second, sharp 0..1].
export const DEMO_LEN = 66;
const K = [
  [0, 0, -85, 0, 1.3, 0], [5, 0, -85, 0, 1.3, 0], [6, 0, -30, 7, 1.3, 0], [9.5, 0, -30, 7, 1.4, 0],
  [10.2, 0, -80, 0, 1.4, 0], [12.5, 0, -80, 0, 1.6, 0], [13.5, 315, -15, 12, 1.7, 0], [20, 315, 5, 15, 1.9, 0],
  [22, 225, 20, 17, 2.0, 0.3], [28, 225, 30, 19, 2.1, 0.5], [30, 135, 35, 22, 2.2, 0.7], [37, 135, 50, 25, 2.3, 0.9],
  [39, 45, 45, 27, 2.35, 1], [45, 45, 50, 29, 2.4, 1], [47, 0, 45, 31, 2.4, 1], [55, 0, 50, 32, 2.4, 1],
  [55.6, 0, -85, 0, 2.4, 0], [DEMO_LEN, 0, -85, 0, 1.3, 0],
];
let demoPhase = 0, demoT = null;
export function demoConductor(tSec) {
  const t = tSec % DEMO_LEN;
  let i = 0;
  while (i < K.length - 2 && K[i + 1][0] <= t) i++;
  const a = K[i], b = K[i + 1], k = b[0] > a[0] ? clamp01((t - a[0]) / (b[0] - a[0])) : 1, s = k * k * (3 - 2 * k);
  const L = j => a[j] + (b[j] - a[j]) * s;
  let dy = b[1] - a[1]; if (dy > 180) dy -= 360; if (dy < -180) dy += 360;
  const yaw = ((a[1] + dy * s) % 360 + 360) % 360, base = L(2), amp = L(3), hz = L(4), sharp = L(5);
  if (demoT == null || t < demoT) demoPhase = 0;
  else demoPhase += (t - demoT) * hz;
  demoT = t;
  const ph = demoPhase % 1, smooth = Math.cos(ph * 2 * Math.PI);      // 1 at the top of the beat, -1 at the bottom
  const flick = ph < 0.22 ? 1 - 2 * (ph / 0.22) ** 2 : -1 + 2 * ((ph - 0.22) / 0.78) ** 0.6; // a fast fall, a slow rebound
  const e = base + amp * (smooth * (1 - sharp) + flick * sharp);
  return { yaw, lElev: e, rElev: e - amp * 0.25, lAz: 35, rAz: 35 };
}
