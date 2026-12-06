// Movement in, notes out. Pure: no DOM, no audio, time is an argument (seconds on the audio clock).
// Every sound the room makes is one event from here, and the screens draw nothing but these events.
//   event: { id, t, role 1..5, zone 0..2, inst, midi, vel 0..1, sus (0 = struck, rings by itself | seconds held),
//            att, x, y (room metres), bx, by (body frame: torso lengths from the hips, y up), limb, prev, bright }
//   cut:   { cut: id, t }  a held note that ended early (the line moved on)
export const KP = { NOSE: 0, L_SH: 1, R_SH: 2, L_EL: 3, R_EL: 4, L_WR: 5, R_WR: 6, L_HIP: 7, R_HIP: 8, L_KN: 9, R_KN: 10, L_AN: 11, R_AN: 12 };
const LIMBS = [['handL', 'hand', KP.L_WR], ['handR', 'hand', KP.R_WR], ['torso', 'torso', -1], ['legL', 'leg', KP.L_AN], ['legR', 'leg', KP.R_AN]];
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Engine {
  constructor(cfg, emit) {
    this.cfg = cfg; this.emit = emit; this.people = new Map(); this.id = 0;
    this.stepS = 60 / cfg.bpm / 4; this.step = -1; this.harm = 0; this.t0 = null; this.last = null;
  }
  zoneAt(x, prev) {   // thirds of the room's length, with a little hold so the border does not flicker
    const u = x / this.cfg.room.len * 3, z = clamp(Math.floor(u), 0, 2);
    if (prev != null && z !== prev && Math.abs(u - Math.max(z, prev)) < 0.08) return prev;
    return z;
  }
  chord() { return this.cfg.chords[Math.floor(this.harm / (16 * this.cfg.barsPerChord)) % this.cfg.chords.length]; }
  pool(lo, hi, tonesOnly) {
    const c = this.cfg, pcs = tonesOnly ? this.chord().tones : c.scale.map(s => (s + c.key) % 12), out = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) out.push(m);
    return out;
  }
  degree(name, base) {   // lowest note of that chord degree at or above base
    if (name === 'fix') return base;
    const pc = this.chord()[name]; let m = base; while (m % 12 !== pc) m++; return m;
  }

  // people: [{ id, kp: [13 x {x, y, s}] (image, y down), x, y (room metres) }]
  update(people, now) {
    const M = this.cfg.move, seen = new Set();
    for (const q of people) {
      seen.add(q.id);
      let p = this.people.get(q.id);
      if (!p) { p = { id: q.id, limbs: {}, t: now, lastMove: -1e9, moveStart: null, pulse: false, line: null, lineWant: 0, lineNot: 0, wideSince: null, lastSudden: -1e9, lastAccent: -1e9, pend: [], accent: null, zone: null, droneAt: 0 }; this.people.set(q.id, p); }
      const dt = Math.max(1e-3, now - p.t); p.t = now; p.seen = now;
      const k = q.kp, sh = mid(k[KP.L_SH], k[KP.R_SH]), hip = mid(k[KP.L_HIP], k[KP.R_HIP]);
      const T = Math.max(1e-4, Math.hypot(sh.x - hip.x, sh.y - hip.y));
      p.T = p.T ? p.T + (T - p.T) * Math.min(1, dt / 0.5) : T;
      p.x = q.x; p.y = q.y; p.zone = this.zoneAt(q.x, p.zone);
      let moving = false;
      for (const [name, kind, idx] of LIMBS) {
        const ref = kind === 'hand' ? sh : kind === 'leg' ? hip : { x: 0, y: 0 };
        const raw = kind === 'torso' ? sh : k[idx];
        const pos = { x: (raw.x - ref.x) / p.T, y: (raw.y - ref.y) / p.T };
        const L = p.limbs[name] ||= { kind, name, pos, v: 0, travel: 0, hist: [], last: null, vy: 0 };
        const a = Math.min(1, dt / 0.05), sp = { x: L.pos.x + (pos.x - L.pos.x) * a, y: L.pos.y + (pos.y - L.pos.y) * a };
        let d = Math.hypot(sp.x - L.pos.x, sp.y - L.pos.y);
        if (d > 1.5) d = 0;                                   // a jump is a tracking glitch, not a movement
        const v = d / dt;
        L.vy = (L.pos.y - sp.y) / dt; L.pos = sp;
        L.v += (v - L.v) * Math.min(1, dt / 0.06);
        L.bx = (raw.x - hip.x) / p.T; L.by = -(raw.y - hip.y) / p.T;
        L.h = kind === 'hand' ? clamp((-(pos.y) + 1.2) / 2.4, 0, 1) : kind === 'leg' ? clamp((1.6 - pos.y) / 0.9, 0, 1) : 0.5;
        L.hist.push([now, L.v]); while (L.hist.length && now - L.hist[0][0] > M.suddenMs / 1000) L.hist.shift();
        if (L.v > M.vMin[kind]) {
          moving = true; L.travel += L.v * dt;
          if (L.travel >= M.step[kind]) { L.travel = 0; if (!p.pend.some(r => r.L === L)) p.pend.push({ L, vel: clamp(0.35 + L.v / (M.sudden[kind] * 1.2), 0.3, 1) }); }
          if (L.v > M.sudden[kind] && L.hist[0][1] < M.sudden[kind] * 0.45 && now - p.lastSudden > M.accentGapS) { p.lastSudden = now; p.accent = { L, vel: clamp(L.v / (M.sudden[kind] * 2), 0.6, 1) }; }
        } else L.travel *= Math.pow(0.5, dt);
      }
      if (moving) { if (now - p.lastMove > 1.5 || p.moveStart == null) p.moveStart = now; p.lastMove = now; }
      const still = now - p.lastMove;
      if (!p.pulse && p.moveStart != null && still < 1 && now - p.moveStart > M.pulseAfterS) p.pulse = true;
      if (p.pulse && still > M.stillS) { p.pulse = false; p.moveStart = null; }
      if (still > 1.5) p.moveStart = null;
      const hl = p.limbs.handL, hr = p.limbs.handR, hv = Math.max(hl.v, hr.v);
      const wide = Math.hypot(hl.bx - hr.bx, hl.by - hr.by) > M.wide && hl.by > M.wideHigh && hr.by > M.wideHigh;
      const smooth = wide && hv > M.vMin.hand * 0.6 && hv < M.lineMaxV && now - p.lastSudden > 0.6;
      if (smooth) { p.wideSince ??= now; p.lineNot = now; } else if (now - p.lineNot > 0.4) p.wideSince = null;
      p.lineWant = p.pulse && p.wideSince != null && now - p.wideSince > M.lineAfterS && now - p.lineNot < M.lineOffS;
    }
    for (const [id, p] of this.people) if (!seen.has(id) && now - p.seen > 1.5) this.people.delete(id);
  }

  // call often; emits everything due before `now + ahead`
  tick(now, ahead = 0.08) {
    if (this.t0 == null) { this.t0 = now + 0.1; }
    for (;;) {
      const t = this.t0 + (this.step + 1) * this.stepS;
      if (t > now + ahead) break;
      this.step++; this.runStep(this.step, t);
    }
  }
  ev(p, role, o) {
    const e = { id: ++this.id, role, zone: p.zone, x: p.x, y: p.y, bx: 0, by: 0.5, sus: 0, att: 0.005, vel: 0.7, ...o };
    this.emit(e); return e;
  }
  runStep(s, t) {
    const c = this.cfg, eighth = s % 2 === 0, e8 = (s >> 1) % 8;
    let anyPulse = false;
    for (const p of this.people.values()) {
      if (p.zone == null) continue;
      const Z = c.zones[p.zone], struck = i => c.struck.includes(i);
      anyPulse ||= p.pulse;
      // 1: the held low tone, always there while someone is in the room
      if (s >= p.droneAt && s % 4 === 0) {
        const d = Z.drone, len = d.every * this.stepS;
        p.droneAt = s + d.every;
        this.ev(p, 1, { t, inst: d.inst, midi: this.degree('root', d.midi), vel: 0.7, sus: d.struck ? 0 : len, att: d.struck ? 0.005 : len * 0.45, rel: len * 0.45, bright: d.bright, limb: 'ground', by: -1.6 });
      }
      // 2: single ringing notes, one per stretch of movement of a limb; never cut off
      if (p.pend.length && (!p.pulse || eighth)) {
        for (const r of p.pend.splice(0, c.move.maxRingPerStep)) {
          const L = r.L, [inst, lo, hi] = Z.ring[L.kind], pool = this.pool(lo, hi, s % 4 === 0);
          let i = L.kind === 'torso' ? (L.idx ?? (pool.length >> 1)) + (L.vy >= 0 ? 1 : -1) : Math.round(L.h * (pool.length - 1));
          if (L.kind === 'torso') { if (i >= pool.length || i < 0) i = clamp(i, 1, pool.length - 2); }
          i = clamp(i, 0, pool.length - 1);
          if (pool[i] === L.last) i = clamp(i + (L.vy >= 0 ? 1 : -1), 0, pool.length - 1);
          if (pool[i] === L.last) i = clamp(i + (i === 0 ? 1 : -1), 0, pool.length - 1);
          L.idx = i; L.last = pool[i];
          this.ev(p, 2, { t, inst, midi: pool[i], vel: r.vel, sus: struck(inst) ? 0 : (Z.sustain || 0.9), att: 0.02, rel: 0.5, bx: L.bx, by: L.by, limb: L.name });
        }
        p.pend.length = 0;
      }
      // 3: the quiet pulse
      if (p.pulse && eighth) for (const [inst, deg, base, vel, sus] of Z.pulse[e8])
        this.ev(p, 3, { t, inst, midi: this.degree(deg, base), vel, sus: sus || 0, att: 0.01, rel: 0.12, bx: (e8 - 3.5) * 0.3, by: -1.75, limb: 'pulse' });
      // 4: the sustained line on top, following the higher hand
      if (eighth) {
        const ln = p.line;
        if (p.lineWant) {
          const hl = p.limbs.handL, hr = p.limbs.handR, H = hl.by > hr.by ? hl : hr, pool = this.pool(Z.line.lo, Z.line.hi, s % 8 === 0);
          const m = pool[clamp(Math.round(H.h * (pool.length - 1)), 0, pool.length - 1)];
          const age = ln ? s - ln.s : 1e9, live = ln && t < ln.end;
          if (!live || ln.zone !== p.zone || (m !== ln.midi && age >= 2) || age >= 8) {
            const len = 8 * this.stepS, legato = live;
            if (live) { this.emit({ cut: ln.id, t: t + 0.03 }); }
            const e = this.ev(p, 4, { t, inst: Z.line.inst, midi: m, vel: 0.75, sus: len, att: legato ? 0.06 : 0.18, rel: 0.25, bx: H.bx, by: H.by, limb: H.name, prev: live ? ln.id : 0 });
            p.line = { id: e.id, midi: m, s, end: t + len, zone: p.zone };
          }
        }
      }
      // 5: accents, struck on the beat
      if (p.accent && eighth && t - p.lastAccent > c.move.accentGapS && t - p.lastMove < 1) {
        const a = p.accent; p.accent = null; p.lastAccent = t;
        Z.accent.forEach(([inst, deg, base, vel, sus], i) =>
          this.ev(p, 5, { t: t + i * (Z.roll || 0), inst, midi: this.degree(deg, base), vel: vel * a.vel, sus: sus || 0, att: 0.01, rel: 0.35, bx: a.L.bx, by: a.L.by, limb: a.L.name, n: i }));
      } else if (p.accent && t - p.lastSudden > 0.5) p.accent = null;
    }
    if (anyPulse) this.harm++;
  }
  // which roles are sounding for a person right now (for the readout and the tests)
  roles(p, now) { return [true, now - p.lastMove < 1, p.pulse, !!p.line && now < p.line.end, now - p.lastAccent < 1]; }
}
