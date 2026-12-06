// The shared clock, the key, and the four corner parts. Everything that sounds starts on an eighth-note
// step of one loop of 4 bars (one chord per bar), so parts recorded at different times always line up.

import { FAMILIES, DRONE } from './audio.js';

export const BPM = 80, STEPS = 32, STEP_S = 60 / BPM / 2;
// D major: Dadd9, Bm7, Gmaj7, A(add9). Pitch classes a hand may land on in each bar.
export const CHORDS = [[2, 6, 9, 4], [11, 2, 6, 9], [7, 11, 2, 6], [9, 1, 4, 11]];
export const CHORD_NAMES = ['D', 'Bm', 'G', 'A'];
const clamp01 = v => Math.max(0, Math.min(1, v));

export function ladder(bar, [lo, hi]) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (CHORDS[bar].includes(m % 12)) out.push(m);
  return out;
}

export class Engine {
  constructor(ctx, bank, speakers, { room = 4, fadeS = 360, reach = 1.25 } = {}) {
    Object.assign(this, { ctx, bank, speakers, room, fadeS, reach });
    this.corners = FAMILIES.map((fam, i) => {
      const partG = ctx.createGain(), bedG = ctx.createGain(); partG.gain.value = 0; bedG.gain.value = 0;
      partG.connect(speakers.in[i]); bedG.connect(speakers.in[i]);
      return { i, fam, x: i % 2 ? room : 0, y: i >= 2 ? room : 0, loop: new Array(STEPS).fill(null), strength: 0,
        prox: 0, live: false, rewriting: false, lastPlay: -99, liveNote: null, voice: null, bed: null, partG, bedG,
        note: null, vel: 0, onset: -1, visits: 0 };
    });
    this.droneG = ctx.createGain(); this.droneG.gain.value = 0.22;
    this.speakers.in.forEach(n => this.droneG.connect(n));
    this.next = 0; this.t0 = 0; this.started = false; this.inCorner = -1;
  }
  start() {
    this.t0 = this.ctx.currentTime + 0.25; this.started = true;
    this.drone = this.bank.play(DRONE.inst, DRONE.note, 1, this.t0, this.droneG, true);
  }
  pos() { return this.started ? Math.max(0, (this.ctx.currentTime - this.t0) / STEP_S) : 0; } // in steps, fractional
  // v: { x, y, h (0..1 hand height), hL, hR, e (0..1 movement) }, simDt: seconds of visitor time since last call
  tick(v, simDt) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    let inC = -1;
    for (const c of this.corners) {
      const d = Math.hypot(v.x - c.x, v.y - c.y);
      c.prox = clamp01(1 - d / (this.room * 0.8));
      if (d < (this.inCorner === c.i ? this.reach * 1.2 : this.reach)) inC = c.i;
    }
    if (inC !== this.inCorner) {
      const old = this.corners[this.inCorner]; if (old) { old.live = false; old.rewriting = false; old.liveNote = null; }
      if (inC >= 0) this.corners[inC].visits++;
      this.inCorner = inC;
    }
    for (const c of this.corners) {
      c.live = c.i === inC;
      const has = c.loop.some(Boolean);
      if (c.live) { if (has) c.strength = 1; }
      else if (has) { c.strength = Math.max(0, c.strength - simDt / this.fadeS); if (c.strength === 0) c.loop.fill(null); }
      c.partLevel = c.live ? 1 : c.strength * (0.35 + 0.65 * c.prox);
      c.bedLevel = Math.pow(c.prox, 1.5) * (has || c.live ? 0.22 : 0.6);
      c.partG.gain.setTargetAtTime(c.partLevel * c.fam.gain, now, 0.15);
      c.bedG.gain.setTargetAtTime(c.bedLevel * c.fam.gain, now, 0.2);
    }
    this.v = v;
    while (this.t0 + this.next * STEP_S < now + 0.15) { this.step(this.next, Math.max(now, this.t0 + this.next * STEP_S)); this.next++; }
  }
  step(n, t) {
    const s = n % STEPS, bar = s >> 3, v = this.v;
    if (this.bank.real && n > 0 && n % 12 === 0) { // an unlooped recording ends, so the held note is bowed again, overlapping
      this.bank.release(this.drone, t, 0.5); this.drone = this.bank.play(DRONE.inst, DRONE.note, 1, t, this.droneG, true); }
    for (const c of this.corners) {
      const f = c.fam, lad = ladder(bar, f.range);
      let e = null;
      if (c.live) {
        if (v.e > 0.18) {
          const note = lad[Math.min(lad.length - 1, Math.floor(clamp01(v.h) * lad.length))];
          e = { n: note, v: 0.45 + 0.55 * clamp01(v.e), tie: f.sustain && c.liveNote === note && s % 8 !== 0, hL: v.hL, hR: v.hR };
          c.lastPlay = n; c.rewriting = true;
        }
        c.liveNote = e ? e.n : null;
        // once they have started playing, their rests are part of the phrase too (for up to 2 bars of standing still)
        if (e || (c.rewriting && n - c.lastPlay < 16)) c.loop[s] = e;
        if (e) c.strength = 1;
      } else e = c.loop[s];
      this.voice(c, e, t, n);
      // the bed: what a corner sounds like before anyone has played it
      if (f.sustain) {
        if (s % 8 === 0) { this.bank.release(c.bed, t, 0.25); c.bed = this.bank.play(f.inst, lad.find(m => m % 12 === CHORDS[bar][0]) ?? lad[0], 0.5, t, c.bedG, true); }
      } else if (s % 4 === 0) this.bank.play(f.inst, lad[((s >> 2) * 3) % Math.min(lad.length, 7)], 0.5, t, c.bedG, false);
    }
  }
  voice(c, e, t, n) {
    if (e && e.tie && c.voice && c.note === e.n) return;
    this.bank.release(c.voice, t); c.voice = null;
    if (!e) { c.note = null; return; }
    c.voice = this.bank.play(c.fam.inst, e.n, e.v, t, c.partG, c.fam.sustain);
    c.note = e.n; c.vel = e.v; c.onset = n;
  }
  clear(i) { const c = this.corners[i]; c.loop.fill(null); c.strength = 0; }
  // what the screens need; small enough to send 20 times a second
  state() {
    const p = this.pos(), v = this.v || { x: this.room / 2, y: this.room / 2, hL: 0, hR: 0, e: 0 };
    return { p, room: this.room, in: this.inCorner, v: { x: v.x, y: v.y, hL: v.hL, hR: v.hR, e: v.e },
      k: this.corners.map(c => ({ prox: c.prox, st: c.strength, live: c.live, pl: c.partLevel || 0, bl: c.bedLevel || 0,
        n: c.note, vel: c.vel, on: c.onset, loop: c.loop.map(e => e && [e.n, Math.round(e.v * 100) / 100, e.tie ? 1 : 0, Math.round(e.hL * 100) / 100, Math.round(e.hR * 100) / 100]) })) };
  }
}
