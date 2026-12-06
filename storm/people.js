// People → sources for the storm. Two feeds: a stand-in crowd (demo) and the phone/ tracker's keypoint messages.
// Output of both: [{ id, x, y (0..1 along / across the room), energy 0..1, turb 0..1, wx, wy (wind, -1..1) }]
export const PEOPLE = { maxSeen: 12, maxSenders: 16,
  walkFull: 1.2,      // walking speed (m/s) that counts as full movement
  wristMin: 0.4, wristFull: 2.5,   // wrist speed (torso lengths / s) where arm movement starts to count / is full (same as phone/config.js move)
  attackS: 2.0, releaseS: 3.5,     // how fast the energy follows movement up and down
  goneMs: 1500, matchM: 1.2, torsoM: 0.5,
};
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export function energyOf(walk, wrist) {
  return clamp(0.6 * clamp(walk / PEOPLE.walkFull) + 0.8 * clamp((wrist - PEOPLE.wristMin) / PEOPLE.wristFull));
}
const follow = (cur, target, dt) => cur + (target - cur) * (1 - Math.exp(-dt / (target > cur ? PEOPLE.attackS : PEOPLE.releaseS)));

// ---- demo: 1..6 simulated people. act: 'stand' | 'walk' | 'wave' | 'mix' (each person changes every 8 s) ----
export class DemoCrowd {
  constructor(n = 2, act = 'mix', room = { len: 8, wid: 4 }) { this.n = n; this.act = act; this.room = room; this.e = []; this.last = null; }
  actOf(i, t) { return this.act !== 'mix' ? this.act : ['walk', 'wave', 'both', 'stand'][(Math.floor(t / 8) + i) % 4]; }
  at(t) {
    const dt = this.last == null ? 0 : clamp(t - this.last, 0, 0.2); this.last = t;
    const out = [], { len, wid } = this.room;
    for (let i = 0; i < this.n; i++) {
      const act = this.actOf(i, t), home = { x: (i + 0.5) / this.n, y: 0.5 + 0.22 * (i % 2 ? 1 : -1) * (this.n > 1 ? 1 : 0) };
      // walkers go round a slow loop about their place; everyone else stays where the loop left them
      const s = this.walkPhase?.[i] ?? 0, walking = act === 'walk' || act === 'both';
      this.walkPhase ??= []; this.walkPhase[i] = s + (walking ? dt : 0);
      const rx = Math.min(0.3, 0.8 / this.n + 0.08), a = s * 0.45 + i * 2.1;
      const x = clamp(home.x + rx * Math.sin(a), 0.06, 0.94), y = clamp(home.y + 0.25 * Math.sin(a * 1.6 + i), 0.1, 0.9);
      const walk = walking ? Math.hypot(rx * 0.45 * Math.cos(a) * len, 0.25 * 0.72 * Math.cos(a * 1.6 + i) * wid) : 0;
      const waving = act === 'wave' || act === 'both', wrist = waving ? 3 : 0.1, sw = Math.sin(t * 5 + i);
      this.e[i] = follow(this.e[i] ?? 0, energyOf(walk, wrist), dt);
      out.push({ id: i, x, y, energy: this.e[i], turb: waving ? 0.9 : 0, wx: waving ? 0.25 * sw : 0, wy: waving ? 0.8 * sw : 0, act });
    }
    return out;
  }
}

// ---- live: messages from phone/?role=cam (see poseMsg in phone/index.html): { t:'b', vw, vh, fov, p:[[x,y,score]*13 flat] } ----
const L_SH = 1, R_SH = 2, L_WR = 5, R_WR = 6, L_HIP = 7, R_HIP = 8;
export class Tracker {
  constructor(room = { len: 8, wid: 4, front: [0, 2] }) { this.room = room; this.list = []; this.nextId = 0; }
  // where one skeleton stands: direction from its place in the picture, distance from how long the torso looks
  static locate(k, vw, vh, fov, room) {
    const P = i => ({ x: k[i * 3] * vw, y: k[i * 3 + 1] * vh, v: k[i * 3 + 2] }), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const ls = P(L_SH), rs = P(R_SH), lh = P(L_HIP), rh = P(R_HIP);
    if (Math.min(ls.v, rs.v, lh.v, rh.v) < 0.2) return null;
    const f = (Math.max(vw, vh) / 2) / Math.tan(fov * Math.PI / 360), sh = mid(ls, rs), hip = mid(lh, rh);
    const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y); if (torso < 2) return null;
    const beta = Math.atan(((sh.x + hip.x) / 2 - vw / 2) / f), d = PEOPLE.torsoM / (torso / f);
    const wr = [P(L_WR), P(R_WR)].map(q => ({ x: (q.x - sh.x) / torso, y: (q.y - sh.y) / torso, v: q.v }));
    return { z: room.front[0] + d * Math.cos(beta), y: room.front[1] + d * Math.sin(beta), wr };
  }
  onMessage(msg, now = performance.now()) {
    if (!msg || msg.t !== 'b') return;
    // each relay delivers its own copy: drop repeats and late copies (n counts up per sender; a big drop means the phone reloaded)
    if (msg.s != null && Number.isFinite(msg.n)) {
      const last = (this.seq ??= new Map()).get(msg.s);
      if (last != null && msg.n <= last && last - msg.n < 300) return;
      this.seq.delete(msg.s); this.seq.set(msg.s, msg.n);
      if (this.seq.size > PEOPLE.maxSenders) this.seq.delete(this.seq.keys().next().value);   // forget the sender heard from longest ago
    }
    const seen = (Array.isArray(msg.p) ? msg.p.slice(0, PEOPLE.maxSeen) : []).filter(k => Array.isArray(k) && k.length >= 27).map(k => Tracker.locate(k, msg.vw, msg.vh, msg.fov || 106, this.room)).filter(Boolean);
    for (const q of this.list) q.hit = false;
    for (const s of seen) {
      let best = null, bd = PEOPLE.matchM;
      for (const q of this.list) { const d = Math.hypot(q.z - s.z, q.y - s.y); if (!q.hit && d < bd) { bd = d; best = q; } }
      if (!best) { best = { id: this.nextId++, z: s.z, y: s.y, wr: s.wr, t: now, walk: 0, wrist: 0, lat: 0, e: 0 }; this.list.push(best); }
      const dt = Math.max(0.01, (now - best.t) / 1000), a = 1 - Math.exp(-dt / 0.25);
      // best.z, best.y trail the person by speed x 0.25 s (the smoothing below), so the gap over 0.25 s is the speed
      const walk = Math.hypot(s.z - best.z, s.y - best.y) / 0.25;
      let wrist = 0, lat = 0; s.wr.forEach((q, i) => { const o = best.wr[i]; if (q.v > 0.2 && o.v > 0.2) { wrist = Math.max(wrist, Math.hypot(q.x - o.x, q.y - o.y) / dt); lat += (q.x - o.x) / dt; } });
      best.walk += (Math.min(walk, 4) - best.walk) * a; best.wrist += (Math.min(wrist, 8) - best.wrist) * a; best.lat += (lat - best.lat) * a;
      best.z += (s.z - best.z) * a; best.y += (s.y - best.y) * a; best.wr = s.wr; best.t = now; best.hit = true;
    }
  }
  at(now = performance.now(), dt = 1 / 60) {
    this.list = this.list.filter(q => now - q.t < PEOPLE.goneMs);
    const { len, wid } = this.room;
    return this.list.map(q => {
      const stale = now - q.t > 400; if (stale) { q.walk *= 0.9; q.wrist *= 0.9; }
      q.e = follow(q.e, energyOf(q.walk, q.wrist), dt);
      const arm = clamp((q.wrist - PEOPLE.wristMin) / PEOPLE.wristFull);
      return { id: q.id, x: clamp(q.z / len), y: clamp(q.y / wid), energy: q.e, turb: arm, wx: 0, wy: clamp(q.lat / 4, -1, 1) * arm };
    });
  }
}
