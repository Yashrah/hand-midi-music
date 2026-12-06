// Orchestrator mix logic: the Orienter's features (facing, arm lift, arm spread) become the level and
// brightness of every stem. Levels latch, so you can set a stem and turn away; a stem only moves while
// its level is "caught" by the arms, which needs lift to meet or cross the latched level. No DOM.

export const CONDUCT = {
  selHyst: 12,        // deg: another stem must win by this much to take the selection
  lostMs: 1000,       // without a seen conductor for this long, nothing is selected
  catchTol: 0.06,     // lift within this of the latched level catches it
  releaseMs: 400,     // after a quick-drop release the arms can't re-catch for this long
  anchorRate: -0.5,   // /s: while lift falls slower than this, the current level stays the anchor
  dropRate: -1.0,     // /s: a faster fall is a drop, not a fade; level snaps back to the anchor
  rateTau: 0.1,       // s, smoothing of the lift rate
  brBase: 0.35,       // brightness floor the arms raise from (also where br starts... see state)
  brSpan: 0.65,       // spread 0..1 maps onto this much brightness above the floor
  brTau: 0.15,        // s
  tuttiElev: 60,      // both arms above this elevation
  tuttiHold: 0.7,     // held this long (s) brings everything in
  tuttiRamp: 1.5,     // s to ramp all levels to 1
  tuttiTau: 0.6,      // s, decay of the tutti flash envelope
  // everyone else in the room (crowd.js energy 0..1): how many stems play, and how loud the mix is
  crowdMinStems: 1,   // stems that keep playing when nobody else moves
  crowdHyst: 0.04,    // energy must pass a step by this much to add or drop a stem
  crowdHush: 0.35,    // gain of the whole mix when everyone else stands still
  crowdStill: 0.25,   // energy where the hush has fully lifted
  crowdTau: 0.5,      // s, stems fade in and out this fast
};

const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const ang = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);

export class Orchestra {
  constructor(stems, opts = {}) {
    this.o = { ...CONDUCT, ...opts };
    this.stems = stems;
    // lv: what the conductor set. out: what plays (lv after the crowd's gates). k: stems the crowd allows.
    this.s = { sel: -1, caught: false, lv: stems.map(() => 0), br: stems.map(() => 0.6), tutti: 0,
      out: stems.map(() => 0), k: stems.length, energy: null };
    this.gate = stems.map(() => 1);
    this.lastSeen = -1e9; this.prevLift = 0; this.prevDiff = 0; this.wasOn = false;
    this.rate = 0; this.anchor = 0; this.releaseT = -1e9; this.lastT = null;
    this.heldSince = null; this.ramp = null;
  }
  get state() { return this.s; }
  setAll(v) { this.s.lv.fill(v); this.ramp = null; }
  release() { this.s.caught = false; this.prevDiff = 0; } // a new conductor has to catch the level again

  // crowd: { energy } from crowd.js; null or energy null = the conductor is alone, nothing is gated.
  update(f, nowMs, crowd = null) {
    const o = this.o, s = this.s;
    const dt = this.lastT == null ? 0.033 : Math.min(0.2, Math.max(0.001, (nowMs - this.lastT) / 1000));
    this.lastT = nowMs;
    s.tutti *= Math.exp(-dt / o.tuttiTau);

    if (f.seen) this.lastSeen = nowMs;
    else if (nowMs - this.lastSeen > o.lostMs) { s.sel = -1; s.caught = false; }

    // selection follows the facing even with the arms down
    if (f.seen && this.stems.length) {
      let best = 0, bd = 1e9;
      this.stems.forEach((st, i) => { const d = ang(f.yaw, st.bearing); if (d < bd) { bd = d; best = i; } });
      if (s.sel < 0) s.sel = best;
      else if (best !== s.sel && bd + o.selHyst <= ang(f.yaw, this.stems[s.sel].bearing)) s.sel = best;
      if (s.sel !== this.prevSel) s.caught = false;
    }
    this.prevSel = s.sel;

    if (f.on && !this.wasOn) s.caught = false; // fresh arms always re-catch, never grab
    this.wasOn = !!f.on;

    const inst = (f.lift - this.prevLift) / dt; this.prevLift = f.lift;
    this.rate += (inst - this.rate) * ease(dt, o.rateTau);

    if (f.on && s.sel >= 0) {
      const diff = f.lift - s.lv[s.sel];
      if (!s.caught && nowMs - this.releaseT > o.releaseMs &&
          (Math.abs(diff) < o.catchTol || diff * this.prevDiff < 0)) s.caught = true;
      this.prevDiff = diff;
      if (s.caught) {
        if (this.rate < o.dropRate) { s.lv[s.sel] = this.anchor; s.caught = false; this.releaseT = nowMs; }
        else {
          s.lv[s.sel] = f.lift;
          s.br[s.sel] += (o.brBase + o.brSpan * f.spread - s.br[s.sel]) * ease(dt, o.brTau);
          if (this.rate > o.anchorRate) this.anchor = s.lv[s.sel];
        }
      }
    } else this.prevDiff = 0;

    // tutti: both arms up and held -> everything swells to full
    if (f.eL > o.tuttiElev && f.eR > o.tuttiElev) {
      this.heldSince ??= nowMs;
      if (!this.ramp && nowMs - this.heldSince > o.tuttiHold * 1000) { this.ramp = { from: s.lv.slice(), t: nowMs }; s.tutti = 1; }
    } else this.heldSince = null;
    if (this.ramp) {
      const k = Math.min(1, (nowMs - this.ramp.t) / (o.tuttiRamp * 1000));
      s.lv.forEach((_, i) => s.lv[i] = this.ramp.from[i] + (1 - this.ramp.from[i]) * k);
      if (k >= 1) this.ramp = null;
    }

    // the crowd: the k loudest stems play (the one in the conductor's hands always among them), the rest fade out
    const n = s.lv.length, e = crowd?.energy == null ? null : Math.max(0, Math.min(1, crowd.energy));
    let master = 1;
    if (e == null) s.k = n;
    else {
      const up = Math.ceil((e - o.crowdHyst) * n), down = Math.ceil((e + o.crowdHyst) * n);
      if (up > s.k) s.k = up; else if (down < s.k) s.k = down;
      s.k = Math.max(Math.min(o.crowdMinStems, n), Math.min(n, s.k));
      master = o.crowdHush + (1 - o.crowdHush) * Math.min(1, e / o.crowdStill);
    }
    s.energy = e;
    const held = s.caught ? s.sel : -1;
    const order = s.lv.map((_, i) => i).sort((a, b) => (b === held) - (a === held) || s.lv[b] - s.lv[a] || a - b);
    order.forEach((i, rank) => {
      this.gate[i] += ((rank < s.k ? master : 0) - this.gate[i]) * ease(dt, o.crowdTau);
      s.out[i] = s.lv[i] * this.gate[i];
    });
    return s;
  }
}
