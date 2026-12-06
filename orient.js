// Orchestrator orientation: where the conductor faces, and how their arms move, from MediaPipe pose
// worldLandmarks (metres, origin between the hips, X = image right, Y = down, Z = away from the camera).
// Bearing is compass degrees seen from above: 0 = facing the camera, 90 = turned to their own right.
// Shoulder vector s = left - right; at bearing b, s = (cos b, -sin b) in (X,Z), so b = atan2(-s.z, s.x).
// No DOM in here: Orienter runs next to the camera, figure3d next to the screen or the tests.

export const ORIENT = {
  torsoVis: 0.5,      // mean visibility of shoulders + hips below which the conductor counts as gone
  wristVis: 0.4,      // a wrist needs this much confidence before its arm counts
  yawTau: 0.12,       // s, circular smoothing of the facing angle
  liftTau: 0.08,      // s, smoothing of arm height
  spreadTau: 0.1,     // s, smoothing of arm spread
  flipDeg: 120,       // a raw yaw this far from the filtered one is probably a left/right swap
  flipMs: 300,        // ...unless it persists this long, then it is a real jump
  armOn: -55,         // elevation (deg) where a resting arm wakes up
  armOff: -68,        // ...and where it goes back to sleep (hysteresis)
  liftLo: -50, liftHi: 75, // elevation mapped onto lift 0..1 (horizontal is 0.4)
  spreadSpan: 3,      // extra wrist distance, in shoulder widths, between closed and full spread
  hipW: 0.6,          // hips corroborate the shoulders' facing at this weight
};

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp01 = v => Math.max(0, Math.min(1, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const wrap = d => ((d + 180) % 360 + 360) % 360 - 180; // signed angle difference, -180..180

// A conductor in MediaPipe's pose shapes, for demo mode and the tests. yaw: bearing. lElev / rElev:
// -90 arm hanging, 0 horizontal, +90 overhead. lAz / rAz: 0 = out to its own side, 90 = straight forward.
// Returns { landmarks, worldLandmarks }, 33 points each ({x,y,z,visibility}); landmarks are an
// orthographic projection into a picture of the given aspect, the figure `size` of the picture tall.
export function figure3d({ yaw = 0, lElev = -85, rElev = -85, lAz = 0, rAz = 0, x = 0.5, size = 0.6 } = {}, aspect = 16 / 9) {
  const b = yaw * D2R, s = { x: Math.cos(b), z: -Math.sin(b) }, f = { x: -Math.sin(b), z: -Math.cos(b) };
  const W = { lSh: { x: 0.18 * s.x, y: -0.5, z: 0.18 * s.z }, rSh: { x: -0.18 * s.x, y: -0.5, z: -0.18 * s.z },
    lHip: { x: 0.09 * s.x, y: 0, z: 0.09 * s.z }, rHip: { x: -0.09 * s.x, y: 0, z: -0.09 * s.z } };
  const arm = (S, side, elev, az) => {
    const e = elev * D2R, a = az * D2R, ce = Math.cos(e);
    const d = { x: (side * Math.cos(a) * s.x + Math.sin(a) * f.x) * ce, y: -Math.sin(e), z: (side * Math.cos(a) * s.z + Math.sin(a) * f.z) * ce };
    W.wr = { x: S.x + 0.55 * d.x, y: S.y + 0.55 * d.y, z: S.z + 0.55 * d.z };
    W.el = { x: S.x + 0.28 * d.x, y: S.y + 0.28 * d.y, z: S.z + 0.28 * d.z };
  };
  arm(W.lSh, 1, lElev, lAz); const lEl = W.el, lWr = W.wr;
  arm(W.rSh, -1, rElev, rAz); const rEl = W.el, rWr = W.wr;
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0.5, visibility: 0.2 }));
  const put = (i, p) => world[i] = { ...p, visibility: 0.99 };
  put(0, { x: 0, y: -0.68, z: -0.06 }); put(11, W.lSh); put(12, W.rSh); put(13, lEl); put(14, rEl);
  put(15, lWr); put(16, rWr); put(23, W.lHip); put(24, W.rHip);
  put(25, { x: 0.09 * s.x, y: 0.45, z: 0.09 * s.z }); put(26, { x: -0.09 * s.x, y: 0.45, z: -0.09 * s.z });
  put(27, { x: 0.09 * s.x, y: 0.95, z: 0.09 * s.z }); put(28, { x: -0.09 * s.x, y: 0.95, z: -0.09 * s.z });
  const scale = size / 1.75, hipY = 0.5 + 0.4 * size; // 1.75 m of figure spans `size` of the picture height
  const landmarks = world.map(p => ({ x: x + p.x * scale / aspect, y: hipY + p.y * scale, z: p.z * scale, visibility: p.visibility }));
  return { landmarks, worldLandmarks: world };
}

export class Orienter {
  constructor(opts = {}) { this.o = { ...ORIENT, ...opts }; this.yaw = null; this.lift = 0; this.spread = 0; this.last = null; this.flip = null; this.arm = { L: false, R: false }; }
  update(world, image, nowMs) {
    const o = this.o, f = { seen: false, yaw: this.yaw ?? 0, raw: this.yaw ?? 0, conf: 0, on: false, lift: this.lift, spread: this.spread, eL: -90, eR: -90 };
    if (!world || world.length < 25) { this.last = null; return f; }
    const P = i => world[i], vis = i => P(i).visibility ?? 1;
    const tv = (vis(11) + vis(12) + vis(23) + vis(24)) / 4;
    if (tv < o.torsoVis) { this.last = null; return f; }
    f.seen = true;
    const dt = this.last == null ? 0.033 : Math.min(0.2, Math.max(0.001, (nowMs - this.last) / 1000));
    const first = this.last == null; this.last = nowMs;

    const sx = (P(11).x - P(12).x) + o.hipW * (P(23).x - P(24).x), sz = (P(11).z - P(12).z) + o.hipW * (P(23).z - P(24).z);
    const raw = (Math.atan2(-sz, sx) * R2D + 360) % 360;
    if (first || this.yaw == null) this.yaw = raw;
    else {
      const d = wrap(raw - this.yaw);
      if (Math.abs(d) > o.flipDeg) {                          // likely a left/right swap, unless it lasts
        if (!this.flip || Math.abs(wrap(raw - this.flip.v)) > 60) this.flip = { v: raw, t: nowMs };
        if (nowMs - this.flip.t >= o.flipMs) { this.yaw = raw; this.flip = null; }
      } else {
        if (!this.flip) this.yaw = (this.yaw + d * ease(dt, o.yawTau) + 360) % 360;
        else if (Math.abs(wrap(raw - this.flip.v)) < o.flipDeg && nowMs - this.flip.t >= o.flipMs) { this.yaw = raw; this.flip = null; }
        else if (Math.abs(wrap(raw - this.flip.v)) > 60) this.flip = null;
      }
    }
    f.yaw = this.yaw; f.raw = this.yaw;
    // confidence: torso visibility times how broadside the conductor stands. The shoulders' x extent is
    // the reliable signal — z is the axis the pose model is worst at, so it stays out of it.
    const shx = P(11).x - P(12).x, torso3d = Math.hypot((P(11).x + P(12).x - P(23).x - P(24).x) / 2,
      (P(11).y + P(12).y - P(23).y - P(24).y) / 2, (P(11).z + P(12).z - P(23).z - P(24).z) / 2) || 0.5;
    const swFull = Math.hypot(shx, P(11).y - P(12).y, P(11).z - P(12).z);
    f.conf = tv * Math.max(0.15, Math.min(1, Math.abs(shx) / (0.72 * torso3d)));

    const sw = swFull || 0.36;
    const lifts = [];
    for (const [side, S, Wp, eKey] of [['L', 11, 15, 'eL'], ['R', 12, 16, 'eR']]) {
      const dx = P(Wp).x - P(S).x, dy = P(Wp).y - P(S).y, dz = P(Wp).z - P(S).z, n = Math.hypot(dx, dy, dz) || 1;
      const e = Math.asin(Math.max(-1, Math.min(1, -dy / n))) * R2D; // Y is down: wrist above shoulder is positive
      f[eKey] = e;
      const A = this.arm[side], ok = vis(Wp) >= o.wristVis;
      if (ok && (A ? e > o.armOff : e > o.armOn)) { this.arm[side] = true; lifts.push(clamp01((e - o.liftLo) / (o.liftHi - o.liftLo))); }
      else if (!ok || e < o.armOff) this.arm[side] = false;
    }
    f.on = lifts.length > 0;
    const lift = f.on ? lifts.reduce((a, b) => a + b, 0) / lifts.length : this.lift;
    this.lift = first ? lift : this.lift + (lift - this.lift) * ease(dt, o.liftTau);
    f.lift = this.lift;
    if (vis(15) >= o.wristVis && vis(16) >= o.wristVis) {
      const gap = Math.hypot(P(15).x - P(16).x, P(15).y - P(16).y, P(15).z - P(16).z) / sw;
      const target = clamp01((gap - 1) / o.spreadSpan);
      this.spread = first ? target : this.spread + (target - this.spread) * ease(dt, o.spreadTau);
    }
    f.spread = this.spread;
    return f;
  }
}

// Weighted circular mean of several cameras' offset-corrected yaws, weights conf^2. Returns
// { yaw, w } (w = total weight) or null when nobody sees the conductor.
export function fuseYaw(list) {
  let x = 0, y = 0, w = 0;
  for (const f of list || []) {
    const k = (f.conf || 0) ** 2; if (!k) continue;
    const a = (f.yaw ?? 0) * Math.PI / 180; x += k * Math.cos(a); y += k * Math.sin(a); w += k;
  }
  return w ? { yaw: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360, w } : null;
}

// Scripted ~48 s loop for ?demo=1: face each of the four stems in turn and bring it up at a different
// height and spread, quick-drop the arms before each turn, a two-armed tutti hold near the end, then a
// slow fade-out. Returns figure3d arguments.
export function demoFigure(tSec) {
  const t = tSec % 48;
  // [t, yaw, elev, az] keyframes; yaw keeps winding 0 -> 360 so turns never run backwards.
  const K = [
    [0, 0, -85, 30], [3, 0, -85, 30], [7, 0, 10, 45], [9, 0, 10, 45], [9.6, 0, -85, 30],
    [11, 90, -85, 30], [15, 90, 40, 20], [17, 90, 40, 20], [17.6, 90, -85, 30],
    [19, 180, -85, 30], [23, 180, 60, 55], [25, 180, 60, 55], [25.6, 180, -85, 30],
    [27, 270, -85, 30], [31, 270, 30, 8], [33, 270, 30, 8], [33.6, 270, -85, 30],
    [37, 360, -85, 30], [40, 360, 80, 45], [42.5, 360, 80, 45], [47, 360, -85, 30], [48, 360, -85, 30],
  ];
  let i = 0;
  while (i < K.length - 2 && K[i + 1][0] <= t) i++;
  const [t0, y0, e0, a0] = K[i], [t1, y1, e1, a1] = K[i + 1], k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  const L = (a, b) => a + (b - a) * k * k * (3 - 2 * k); // smoothstep, so moves ease in and out
  const yaw = L(y0, y1) % 360, e = L(e0, e1), az = L(a0, a1);
  return { yaw, lElev: e, rElev: e, lAz: az, rAz: az };
}

// ---------- the team's phone page as a camera ----------
// The phone (node-hackathon ?role=cam) runs MoveNet and sends 13 COCO keypoints per person,
// [x, y, score] x 13 in 0..1 image coordinates: nose, l/r shoulder, l/r elbow, l/r wrist, l/r hip,
// l/r knee, l/r ankle. phoneWorld turns one person into Orienter's world landmarks. One 2D view has no
// depth, so the bearing is rebuilt: |cos| from shoulder width over torso length; front or back from the
// shoulders' left/right order and whether the nose is seen (when they agree); which way they turned from
// the nose's offset when facing the phone; otherwise the candidate nearest where the turn was heading
// (st keeps the last bearing and turn rate between frames, so a turn through "back to the phone" carries on).
export const PHONE = {
  seen: 0.3,          // keypoint score that counts as seen (the phone page uses the same)
  noseFront: 0.35,    // nose score above which the face is taken to be towards the phone
  shoulderRatio: 0.72, // shoulder width / torso length when square-on (0.36 m / 0.5 m)
  noseTurn: 0.06,     // nose offset (torso lengths) from the shoulder midpoint that says which way they turned
};
// fov (deg across the longer side, the packet's `fov`): the picture is a perspective view, so someone off
// to one side by the angle beta shows shoulders cos(b - beta) / cos(beta) wide instead of cos(b). With fov
// the bearing is solved for that and comes out relative to the lens axis, wherever they stand.
export function phoneWorld(l, vw = 1, vh = 1, st = null, nowMs = 0, fov = 0) {
  const o = PHONE;
  if (!l || l.length < 39) return null;
  const P = i => ({ x: l[i * 3] * vw, y: l[i * 3 + 1] * vh, v: l[i * 3 + 2] });
  const nose = P(0), lSh = P(1), rSh = P(2), lHip = P(7), rHip = P(8);
  if (Math.min(lSh.v, rSh.v, lHip.v, rHip.v) < o.seen) return null;
  const sh = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 }, hip = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
  if (torso < 1e-6) return null;
  const beta = fov > 0 ? Math.atan(((sh.x + hip.x) / 2 - vw / 2) / (Math.max(vw, vh) / 2 / Math.tan(fov * D2R / 2))) : 0;
  const c = Math.max(-1, Math.min(1, (lSh.x - rSh.x) / (o.shoulderRatio * torso) * Math.cos(beta)));
  const a = Math.acos(Math.abs(c)) * R2D;                  // 0 square-on .. 90 side-on (to the line of sight)
  const byOrder = c > 0.15 ? 1 : c < -0.15 ? -1 : 0, byNose = nose.v >= o.noseFront ? 1 : -1;
  const side = byOrder === 0 ? byNose : byOrder === byNose ? byOrder : 0; // 1 front, -1 back, 0 unsure
  const bd = beta * R2D;
  const cands = (side > 0 ? [a, 360 - a] : side < 0 ? [180 - a, 180 + a] : [a, 360 - a, 180 - a, 180 + a]).map(y => y + bd);
  const dn = (nose.x - sh.x) / torso;
  let yaw;
  if (side > 0 && nose.v >= o.noseFront && Math.abs(dn) > o.noseTurn) yaw = (dn < 0 ? a : 360 - a) + bd; // nose to image left = turned to own right
  else {
    const dt = st?.t != null ? Math.min(0.5, Math.max(0, (nowMs - st.t) / 1000)) : 0;
    const ref = st?.yaw != null ? st.yaw + (st.vel || 0) * dt : side < 0 ? 180 : 0;
    yaw = cands.reduce((b, y) => Math.abs(wrap(y - ref)) < Math.abs(wrap(b - ref)) ? y : b);
  }
  yaw = (yaw + 360) % 360;
  if (st) {
    if (st.yaw != null && st.t != null && nowMs > st.t) {
      const v = wrap(yaw - st.yaw) / ((nowMs - st.t) / 1000);
      st.vel = Math.max(-360, Math.min(360, (st.vel || 0) * 0.7 + v * 0.3));
    }
    st.yaw = yaw; st.t = nowMs;
  }

  // world landmarks: metres from the hip midpoint (torso = 0.5 m), torso rebuilt at the bearing, arms
  // from the picture with the depth the arm's length implies.
  const m = 0.5 / torso, b = yaw * D2R, s = { x: Math.cos(b), z: -Math.sin(b) }, fz = -Math.cos(b);
  const vis = v => (v >= o.seen ? 0.95 : 0.1);
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0.5, visibility: 0.1 }));
  const S0 = { x: (sh.x - hip.x) * m, y: (sh.y - hip.y) * m, z: 0 };
  world[11] = { x: S0.x + 0.18 * s.x, y: S0.y, z: 0.18 * s.z, visibility: vis(lSh.v) };
  world[12] = { x: S0.x - 0.18 * s.x, y: S0.y, z: -0.18 * s.z, visibility: vis(rSh.v) };
  world[23] = { x: 0.09 * s.x, y: 0, z: 0.09 * s.z, visibility: vis(lHip.v) };
  world[24] = { x: -0.09 * s.x, y: 0, z: -0.09 * s.z, visibility: vis(rHip.v) };
  world[0] = { x: S0.x, y: S0.y - 0.18, z: 0.08 * fz, visibility: vis(nose.v) };
  for (const [Si, Ei, Wi, wS, wE, wW] of [[1, 3, 5, 11, 13, 15], [2, 4, 6, 12, 14, 16]]) {
    const S = P(Si), base = world[wS];
    for (const [Ji, wJ, len] of [[Ei, wE, 0.28], [Wi, wW, 0.55]]) {
      const J = P(Ji), dx = (J.x - S.x) * m, dy = (J.y - S.y) * m;
      const dz = Math.sqrt(Math.max(0, len * len - dx * dx - dy * dy)) * (fz < 0 ? -1 : 1);
      world[wJ] = { x: base.x + dx, y: base.y + dy, z: base.z + dz, visibility: vis(J.v) };
    }
  }
  return { world, yaw };
}
