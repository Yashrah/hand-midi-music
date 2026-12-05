// Whole-body play. MediaPipe pose landmarks for the people in a room become the two "hands" the rest of the
// app already understands, so every mode, look and MIDI route works for someone dancing three metres away.
//   moving a raised hand        note on (the pinch closes); resting or dropping the hand lets it ring out
//   hand height on their body   pitch: hip = lowest note, just above the head = highest, at any distance
//   arms wide / pulled in       fingers open / closed, which the modes already hear as brightness
//   near or far from camera     palm size (already dry <-> spacious) and a zone that picks the instrument
//   a sharp downward stroke     the note is struck again
//   a full turn                 a quick run up the scale
// One person plays both voices, one per arm. Two or more people get a voice each (the two who move most).
// No DOM in here: BodyTracker runs next to the camera, bodyHands() next to the screen. Camera glue: bodycam.js.

export const BODY = {
  people: 3,                  // bodies tracked at once
  reach: 1.7,                 // pitch range in torso lengths, upward from hip height
  raise: -0.05,               // a hand below this (0 = hip, 1 = top of the range) stays silent, so walking arms don't play
  moveOn: 0.9, moveOff: 0.35, // hand speed, in torso lengths per second, that starts / no longer sustains a note
  holdMs: 300,                // a note outlives the last movement by this long (bridges the turn at the end of a sweep)
  strike: 2.4,                // a downward stroke faster than this that stops within 140 ms strikes the note again
  zones: [0.47, 0.62],        // body size (standing height / picture height) where far -> middle -> near
  twirlMs: 2500,              // a full turn has to finish within this
  runMs: 700,                 // length of the run a twirl plays
  stage: 1.25,                // the middle 80% of the camera picture spans the whole screen
  mirror: true,               // camera faces the dancers (they face the screen). false: camera behind them
};
export const ZONE_NAMES = ['far', 'middle', 'near', 'front'];
const TORSO_PER_STATURE = 0.288, HAND_LEN = 0.38; // shoulder-to-hip / standing height; wrist-to-fingertip / torso
const LOST_MS = 600, SETTLE_MS = 400;             // forget a body after this; a newcomer waits this long for a voice
const GIRTH = 0.7;                                // thickness of a drawn limb, as a fraction of the torso length on screen

const J = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26 }; // MediaPipe pose indices
// joints sent to the screen, in this order. The last five are worked out, not tracked: hand tips from the forearm,
// neck and pelvis as midpoints, crown above the nose.
export const OUT = ['nose', 'lSh', 'rSh', 'lEl', 'rEl', 'lWr', 'rWr', 'lHip', 'rHip', 'lKnee', 'rKnee', 'lTip', 'rTip', 'neck', 'pelvis', 'crown'];
const O = Object.fromEntries(OUT.map((n, i) => [n, i]));
// bones between OUT joints. third value: 0 = middle of the body, 1 = the dancer's left side, 2 = right side
// A pictogram, not a skeleton: shoulder bar, spine, hip bar and head. Outlining the torso instead leaves it hollow,
// because a limb is drawn only GIRTH thick.
export const BONES = [
  [O.lSh, O.rSh, 0], [O.lHip, O.rHip, 0], [O.neck, O.pelvis, 0], [O.neck, O.crown, 0],
  [O.lSh, O.lEl, 1], [O.lEl, O.lWr, 1], [O.lWr, O.lTip, 1], [O.lHip, O.lKnee, 1],
  [O.rSh, O.rEl, 2], [O.rEl, O.rWr, 2], [O.rWr, O.rTip, 2], [O.rHip, O.rKnee, 2],
];

const clamp01 = v => Math.max(0, Math.min(1, v));
const lerp = (a, b, k) => a + (b - a) * k;
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const newArm = () => ({ dir: null, rel: null, tip: null, vis: 0, speed: 0, h: 0, open: 0, gate: false, moved: 0, since: 0, strike: false, peak: 0, peakT: 0 });

class Person {
  constructor(id, now) {
    this.id = id; this.born = now; this.seen = -1; this.j = null; this.c = null; this.torso = 0; this.size = 0; this.zone = 0;
    this.arm = { L: newArm(), R: newArm() }; this.lead = 'R'; this.swapT = null; this.energy = 0;
    this.face = 0; this.flip = null; this.spin = -1e9; this.spinH = { L: 0, R: 0 }; // twirl: facing, the last half turn, when the last full turn ended and how high each hand was
    this.shY = 0; this.downPeak = 0; this.lastBeat = 0; this.beats = []; this.bpm = 0;
  }
  // q: this frame's joints in picture-height units ({x, y, v}). All speeds are relative to the body and its size.
  update(q, now, o) {
    const first = !this.j, dt = first ? 0.033 : Math.min(0.2, Math.max(0.001, (now - this.seen) / 1000)), k = first ? 1 : ease(dt, 0.045);
    this.j ??= {};
    for (const i of Object.values(J)) { const p = q[i], s = this.j[i] ??= { x: p.x, y: p.y, v: p.v }; s.x += (p.x - s.x) * k; s.y += (p.y - s.y) * k; s.v = p.v; }
    const j = this.j, mid = (a, b) => ({ x: (j[a].x + j[b].x) / 2, y: (j[a].y + j[b].y) / 2 });
    const sh = mid(J.lSh, J.rSh), hip = mid(J.lHip, J.rHip), torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
    const T = this.torso = first ? torso : this.torso + (torso - this.torso) * ease(dt, 0.3);
    const travel = first ? 0 : Math.hypot(hip.x - this.c.x, hip.y - this.c.y) / dt / T;
    this.c = hip; this.seen = now; this.size = T / TORSO_PER_STATURE;
    while (this.zone < o.zones.length && this.size > o.zones[this.zone] + 0.02) this.zone++;
    while (this.zone > 0 && this.size < o.zones[this.zone - 1] - 0.02) this.zone--;

    for (const [side, S, E, W] of [['L', J.lSh, J.lEl, J.lWr], ['R', J.rSh, J.rEl, J.rWr]]) {
      const A = this.arm[side], from = j[E].v > 0.3 ? j[E] : j[S];
      let dx = j[W].x - from.x, dy = j[W].y - from.y; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
      if (!A.dir) A.dir = { x: dx, y: dy };
      else { A.dir.x += (dx - A.dir.x) * k; A.dir.y += (dy - A.dir.y) * k; const m = Math.hypot(A.dir.x, A.dir.y) || 1; A.dir.x /= m; A.dir.y /= m; }
      const tip = { x: j[W].x + HAND_LEN * T * A.dir.x, y: j[W].y + HAND_LEN * T * A.dir.y };
      const rel = { x: (tip.x - sh.x) / T, y: (tip.y - sh.y) / T };
      const vx = A.rel ? (rel.x - A.rel.x) / dt : 0, vy = A.rel ? (rel.y - A.rel.y) / dt : 0;  // vy > 0 is downward
      A.rel = rel; A.tip = tip; A.vis = j[W].v;
      A.speed += (Math.hypot(vx, vy) - A.speed) * ease(dt, 0.08);
      A.h = (hip.y - tip.y) / (o.reach * T);
      A.open = clamp01((Math.abs(tip.x - sh.x) / T - 0.35) / 1.25);
      const raised = A.vis > 0.3 && A.h > (A.gate ? o.raise - 0.1 : o.raise);
      if (raised && A.speed > o.moveOn) { if (!A.gate) A.since = now; A.gate = true; A.moved = now; }
      else if (A.gate) { if (raised && A.speed > o.moveOff) A.moved = now; if (!raised || now - A.moved > o.holdMs) A.gate = false; }
      A.strike = false;
      if (vy > A.peak) { A.peak = vy; A.peakT = now; }       // a slow sweep also slows down at the bottom, but not this abruptly
      if (A.peak > o.strike && vy < A.peak * 0.25) { A.strike = A.gate && now - A.since > 150 && now - A.peakT < 140; A.peak = 0; } else if (vy <= 0) A.peak = 0;
    }
    const L = this.arm.L, R = this.arm.R, cur = this.arm[this.lead], other = this.lead === 'L' ? R : L;
    if ((other.gate && !cur.gate) || other.speed > cur.speed + 0.6) { this.swapT ??= now; if (now - this.swapT > 250) { this.lead = this.lead === 'L' ? 'R' : 'L'; this.swapT = null; } }
    else this.swapT = null;
    this.energy += (clamp01((L.speed + R.speed) / 9 + travel / 6) - this.energy) * ease(dt, 0.4);  // strolling ~0.5, one arm conducting ~0.15, dancing ~0.8

    // a full turn: the shoulders swap sides in the picture and swap back
    const sx = (j[J.lSh].x - j[J.rSh].x) / T, f = sx > 0.3 ? 1 : sx < -0.3 ? -1 : this.face;
    if (f !== this.face) {
      if (this.face && this.flip && now - this.flip.t < o.twirlMs && this.flip.from === f) { this.spin = now; this.spinH = { L: clamp01(L.h), R: clamp01(R.h) }; this.flip = null; }
      else if (this.face) this.flip = { t: now, from: this.face };
      this.face = f;
    }
    // bounce: each time the shoulders stop dropping and rise again is a beat; steady beats give a tempo
    const by = first ? 0 : (sh.y - this.shY) / dt / T; this.shY = sh.y;
    if (by > this.downPeak) this.downPeak = by;
    if (by < -0.15 && this.downPeak > 0.5 && now - this.lastBeat > 260) {
      this.downPeak = 0; this.lastBeat = now; this.beats.push(now); if (this.beats.length > 5) this.beats.shift();
      const iv = this.beats.slice(1).map((t, i) => t - this.beats[i]);
      this.bpm = iv.length >= 3 && Math.max(...iv) / Math.min(...iv) < 1.3 ? 60000 / (iv.reduce((s, v) => s + v, 0) / iv.length) : 0;
    }
    if (now - this.lastBeat > 2000) { this.beats.length = 0; this.bpm = 0; }
  }
}

export class BodyTracker {
  constructor(opts = {}) { this.o = { ...BODY, ...opts }; this.people = []; this.nextId = 1; this.slots = [null, null]; this.chT = null; }
  // poses: MediaPipe pose landmarks, 33 per person, normalised to the picture. aspect: picture width / height.
  // Returns the packet that travels to the screen: { v: [voice | null, voice | null], n, e, bpm, hit }.
  update(poses, now, aspect = 16 / 9) {
    const o = this.o, raw = [];
    for (const lm of poses || []) {
      if (!lm || lm.length < 27) continue;
      const q = lm.map(p => ({ x: p.x * aspect, y: p.y, v: p.visibility ?? 1 }));
      const c = { x: (q[23].x + q[24].x) / 2, y: (q[23].y + q[24].y) / 2 };
      const torso = Math.hypot((q[11].x + q[12].x) / 2 - c.x, (q[11].y + q[12].y) / 2 - c.y);
      if ((q[11].v + q[12].v + q[23].v + q[24].v) / 4 > 0.5 && torso > 0.03) raw.push({ q, c });
    }
    // keep identities: pair each body with the nearest person from the last frames
    const pairs = [], usedP = new Set(), usedR = new Set();
    this.people.forEach((p, pi) => raw.forEach((r, ri) => { const d = Math.hypot(r.c.x - p.c.x, r.c.y - p.c.y); if (d < Math.max(0.25, 1.5 * p.torso)) pairs.push([d, pi, ri]); }));
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [, pi, ri] of pairs) { if (usedP.has(pi) || usedR.has(ri)) continue; usedP.add(pi); usedR.add(ri); this.people[pi].update(raw[ri].q, now, o); }
    raw.forEach((r, ri) => { if (usedR.has(ri) || this.people.length >= o.people + 2) return; const p = new Person(this.nextId++, now); p.update(r.q, now, o); this.people.push(p); });
    this.people = this.people.filter(p => now - p.seen < LOST_MS);

    const live = this.people.filter(p => p.seen === now);
    const picks = this.assign(now, live.filter(p => live.length === 1 || now - p.born >= SETTLE_MS));
    const v = picks.map(pk => pk && this.voice(pk[0], pk[1], pk[2], now, aspect));
    const top = live.reduce((a, p) => !a || p.energy > a.energy ? p : a, null);
    return { v, n: live.length, e: r2(top?.energy || 0), bpm: Math.round(live.find(p => p.bpm)?.bpm || 0), hit: v.some(x => x?.k) ? 1 : 0 };
  }
  // who plays the two voices. Returns [person, arm, side] per voice; side: which half of the body that voice draws.
  assign(now, cand) {
    if (cand.length < 2) { const p = cand[0] || null; if (p) this.slots = [p.id, p.id]; return p ? [[p, 'R', 2], [p, 'L', 1]] : [null, null]; }
    let [a, b] = this.slots.map(id => cand.find(p => p.id === id) || null);
    if (a === b) b = null;                                              // one person was on both voices
    const free = () => cand.filter(p => p !== a && p !== b).sort((x, y) => y.energy - x.energy);
    a ??= free()[0]; b ??= free()[0];
    const ch = free()[0], w = a.energy <= b.energy ? a : b;             // someone without a voice who out-dances a holder for a while takes over
    if (ch && ch.energy > w.energy + 0.25) { this.chT ??= now; if (now - this.chT > 1500) { if (w === a) a = ch; else b = ch; this.chT = null; } } else this.chT = null;
    this.slots = [a.id, b.id];
    return [[a, a.lead, 0], [b, b.lead, 0]];
  }
  voice(p, arm, side, now, aspect) {
    const o = this.o, A = p.arm[arm], T = p.torso, c = p.c, m = o.mirror ? 1 : -1, j = [], at = n => p.j[J[n]];
    const neck = { x: (at('lSh').x + at('rSh').x) / 2, y: (at('lSh').y + at('rSh').y) / 2 }, nose = at('nose');
    const made = { lTip: p.arm.L.tip, rTip: p.arm.R.tip, neck, pelvis: c, crown: { x: neck.x + 1.5 * (nose.x - neck.x), y: neck.y + 1.5 * (nose.y - neck.y) } };
    for (const name of OUT) { const q = made[name] || at(name); j.push(r2(m * (q.x - c.x) / T), r2((q.y - c.y) / T)); }
    const cx = clamp01(0.5 + (c.x / aspect - 0.5) * o.stage), run = (now - p.spin) / o.runMs;
    const out = { c: r3(o.mirror ? cx : 1 - cx), j, a: arm === 'L' ? 0 : 1, sd: side, g: A.gate ? 1 : 0, k: A.strike ? 1 : 0, o: r2(A.open),
      s: r2(clamp01((p.size - 0.35) / 0.6)), z: p.zone, e: r2(p.energy), d: [r2(m * A.dir.x), r2(A.dir.y)] };
    if (run >= 0 && run < 1) { out.h = r2(lerp(p.spinH[arm], 1, run)); out.g = 1; out.k = 0; }   // a twirl: a run from where the hand was to the top note
    return out;
  }
}

// One line for the readout, e.g. "2 · R middle 55% playing · L far 41%": people in view, then each voice's zone and body size.
export function bodyStatus(packet) {
  const tag = (v, name) => v ? `${name} ${ZONE_NAMES[v.z]} ${Math.round((0.35 + v.s * 0.6) * 100)}%${v.g ? ' playing' : ''}` : `${name} –`;
  return packet ? `${packet.n} · ${tag(packet.v[0], 'R')} · ${tag(packet.v[1], 'L')}${packet.bpm ? ` · bounce ${packet.bpm} bpm` : ''}` : 'no data';
}

// A hand the app can read, built around the point where the dancer's hand is. P: pinch point, d: forearm direction,
// L: palm length (all in screen-height units, x divided by the aspect so the shape stays undistorted on any screen).
function hand(P, d, L, pinched, open, aspect) {
  const n = Math.hypot(d.x, d.y) || 1, ax = d.x / n, ay = d.y / n, wrist = { x: P.x - 1.6 * L * ax / aspect, y: P.y - 1.6 * L * ay };
  const at = (r, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return { x: wrist.x + r * L * (ax * c - ay * s) / aspect, y: wrist.y + r * L * (ax * s + ay * c) }; };
  const mix = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) });
  const gap = pinched ? 0.05 : 0.4, f = 1.2 + 0.65 * clamp01(open);    // thumb and index sit either side of the pinch point; f: fingertip distance from the wrist
  const thumb = { x: P.x + gap * L * ay / aspect, y: P.y - gap * L * ax }, index = { x: P.x - gap * L * ay / aspect, y: P.y + gap * L * ax };
  const pts = Array(21);
  pts[0] = wrist; pts[1] = at(0.35, -50); pts[4] = thumb; pts[2] = mix(pts[1], thumb, 1 / 3); pts[3] = mix(pts[1], thumb, 2 / 3);
  for (const [base, mcp, tip] of [[5, at(0.95, -14), index], [9, at(1, 0), at(f, 20)], [13, at(0.95, 14), at(f, 38)], [17, at(0.88, 28), at(f, 56)]]) {
    pts[base] = mcp; pts[base + 1] = mix(mcp, tip, 1 / 3); pts[base + 2] = mix(mcp, tip, 2 / 3); pts[base + 3] = tip;
  }
  return pts;
}

// Screen side: turn a packet into what processResults() expects, for a screen of this aspect. top / bottom: the
// playable band of the screen (index.html TOP / BOTTOM). Each dancer is drawn hip at `bottom`, so that the hand's
// place on the screen is also its pitch. Coordinates are 0..1 of the screen, before the app's mirror flip.
export function bodyHands(b, aspect, top = 0.12, bottom = 0.88) {
  const res = { landmarks: [], handedness: [], meta: [] }, torso = (bottom - top) / BODY.reach;
  (b?.v || []).forEach((v, i) => {
    if (!v) return;
    const joints = OUT.map((_, k) => ({ x: v.c + v.j[2 * k] * torso / aspect, y: bottom + v.j[2 * k + 1] * torso })), tip = joints[v.a ? O.rTip : O.lTip];
    const P = { x: Math.max(0.02, Math.min(0.98, tip.x)), y: v.h != null ? bottom - v.h * (bottom - top) : tip.y };   // a reach past the edge still plays at the edge
    const bones = BONES.filter(s => v.sd === 0 || s[2] === v.sd || (v.sd === 2 && s[2] === 0)).map(s => [s[0], s[1]]);
    res.landmarks.push(hand(P, { x: v.d[0], y: v.d[1] }, (0.08 + 0.25 * v.s) * Math.min(1, aspect), v.g && !v.k, v.o, aspect));
    res.handedness.push([{ categoryName: i === 0 ? 'Left' : 'Right' }]);  // the app mirrors: MediaPipe's "Left" plays its Right voice
    res.meta.push({ zone: v.z, energy: v.e, joints, girth: GIRTH * torso, bones });
  });
  return res;
}

// Where a dancer stands picks the instrument: zone 0 (far) is the first entry of that voice's list in profiles.js, and so on.
export function applyZone(voice, zone) {
  const n = voice?.instruments?.length;
  if (!n || zone == null || !voice.nextInstrument) return;
  const step = Math.min(zone, n - 1) - voice.instIdx % n;
  if (step) voice.nextInstrument(step);
}

// A stick figure in MediaPipe's pose format, for the demo dancers and the tests. x: centre (0..1 of the picture),
// S: standing height / picture height, l / r: upper-arm angle from hanging (0 down, PI/2 straight out, PI up),
// lBend / rBend: extra angle at the elbow, yaw: turn about the vertical axis, bob: how far the body has dropped.
export function stickFigure({ x = 0.5, S = 0.6, l = 0.1, r = 0.1, lBend = 0, rBend = 0, yaw = 0, bob = 0 } = {}, aspect = 16 / 9) {
  const lm = Array.from({ length: 33 }, () => ({ x, y: 0.5, visibility: 0.2 })), w = Math.cos(yaw);
  const hipY = 0.95 - 0.53 * S + bob * S, shY = hipY - TORSO_PER_STATURE * S, set = (i, dx, y) => { lm[i] = { x: x + dx / aspect, y, visibility: 0.99 }; };
  set(0, 0, shY - 0.11 * S); set(11, 0.13 * S * w, shY); set(12, -0.13 * S * w, shY); set(23, 0.085 * S * w, hipY); set(24, -0.085 * S * w, hipY);
  set(25, 0.085 * S * w, hipY + 0.245 * S); set(26, -0.085 * S * w, hipY + 0.245 * S); set(27, 0.085 * S * w, 0.95); set(28, -0.085 * S * w, 0.95);
  for (const [sgn, el, wr, a, b] of [[1, 13, 15, l, lBend], [-1, 14, 16, r, rBend]]) {
    const ex = sgn * (0.13 * w + 0.17 * Math.sin(a) * w) * S, ey = shY + 0.17 * S * Math.cos(a);
    set(el, ex, ey); set(wr, ex + sgn * 0.16 * S * Math.sin(a + b) * w, ey + 0.16 * S * Math.cos(a + b));
  }
  return lm;
}

// Synthetic dancers (?body=1&demo=1): the same shape as MediaPipe's pose result, for trying body mode with no camera.
// One dancer sweeps an arm, rests, twirls and walks nearer and farther; a second joins for part of the 24 s loop.
export function demoPoses(t, aspect = 16 / 9) {
  const p = t % 24, resting = p % 8 > 6, sweep = resting ? 1.2 : 1.5 + 1.1 * Math.sin(t * 1.7);
  const out = [stickFigure({ x: 0.38 + 0.08 * Math.sin(t * 0.21), S: 0.58 + 0.2 * Math.sin(t * 0.26), r: sweep, rBend: 0.5, l: resting ? 0.3 : 0.9 + 0.6 * Math.sin(t * 0.9 + 1), lBend: 0.3,
    yaw: p > 12 && p < 13.2 ? (p - 12) / 1.2 * 2 * Math.PI : 0, bob: resting ? 0 : 0.012 * Math.sin(t * 2 * Math.PI * 2) }, aspect)];
  if (p > 5 && p < 19) out.push(stickFigure({ x: 0.68 + 0.05 * Math.sin(t * 0.33 + 2), S: 0.5 + 0.1 * Math.sin(t * 0.4), l: 1.6 + 1.0 * Math.sin(t * 1.3 + 0.5), lBend: 0.4, r: 0.3, rBend: 0.3 }, aspect));
  return out;
}
