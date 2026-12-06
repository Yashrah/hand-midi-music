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
  // everyone else in the room (crowd.js parts): each person plays with the section on their side of the picture.
  // Their movement opens its brightness and makes it pump on the beat; it never changes how many stems play.
  crowdBr: 0.4,       // brightness added to a section at full movement
  crowdPulse: 0.6,    // how deep that section dips at the start of each beat at full movement
  crowdUpTau: 0.3,    // s, a section follows its person this fast when they start moving
  crowdDownTau: 1.2,  // s, and settles this slowly when they stop
  // the cut: both arms thrown down from above the shoulders jumps the piece to another part on the next bar
  jumpHi: 20,         // deg, both arms above this = raised
  jumpLo: -45,        // deg, both arms below this = down
  jumpMs: 450,        // raised to down within this long is a throw, slower is just lowering the arms
  jumpRefMs: 4000,    // no second cut for this long
  jumpFrac: 1 / 3,    // how far ahead the piece jumps, as a part of its length (rounded to whole phrases)
  jumpPhrase: 4,      // bars per phrase
  beatsPerBar: 4,
};

const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const ang = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);

// When and how far to cut. tt: track position (s). Returns { wait: s until the next bar line, shift: s to jump ahead
// there }. shift is a whole number of bars, so the beat carries straight on in the new place.
export function jumpPlan(tt, bpm, duration, o = CONDUCT) {
  const bar = o.beatsPerBar * 60 / (bpm || 120), ph = bar * o.jumpPhrase;
  const wait = (bar - (tt % bar)) % bar;
  let shift = Math.round(duration * o.jumpFrac / ph) * ph;
  if (shift < bar || shift > duration - bar) shift = Math.max(1, Math.round(duration * o.jumpFrac / bar)) * bar;
  return { wait, shift, bar };
}

export class Orchestra {
  constructor(stems, opts = {}) {
    this.o = { ...CONDUCT, ...opts };
    this.stems = stems;
    // lv, br: what the conductor set. out, bo: what plays (lv and br after everyone else's pulse and brightness).
    // act: how much each section is being moved by someone else, 0..1. k and energy are kept for the views.
    this.s = { sel: -1, caught: false, lv: stems.map(() => 0), br: stems.map(() => 0.6), tutti: 0,
      out: stems.map(() => 0), bo: stems.map(() => 0.6), act: stems.map(() => 0), k: stems.length, energy: null, jumps: 0 };
    this.hiT = -1e9; this.jumpT = -1e9;
    this.lastSeen = -1e9; this.prevLift = 0; this.prevDiff = 0; this.wasOn = false;
    this.rate = 0; this.anchor = 0; this.releaseT = -1e9; this.lastT = null;
    this.heldSince = null; this.ramp = null;
  }
  get state() { return this.s; }
  setAll(v) { this.s.lv.fill(v); this.ramp = null; }
  release() { this.s.caught = false; this.prevDiff = 0; } // a new conductor has to catch the level again

  // crowd: crowd.js's result plus { beat } (track position in beats); null = the conductor is alone.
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

    // the cut: s.jumps counts throws; the page turns each one into a jump on the next bar (jumpPlan)
    if (f.seen) {
      if (Math.min(f.eL, f.eR) >= o.jumpHi) this.hiT = nowMs;
      else if (Math.max(f.eL, f.eR) <= o.jumpLo && nowMs - this.hiT <= o.jumpMs && nowMs - this.jumpT > o.jumpRefMs) {
        s.jumps++; this.jumpT = nowMs; this.hiT = -1e9;
      }
    }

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

    // everyone else: a person standing in the n-th part of the picture (left to right) moves the n-th section
    const n = s.lv.length, parts = crowd?.parts ?? [], want = s.lv.map(() => 0);
    for (const q of parts) { const i = Math.max(0, Math.min(n - 1, Math.floor(q.x * n))); want[i] = Math.max(want[i], q.act || 0); }
    const ph = ((crowd?.beat ?? 0) % 1 + 1) % 1, dip = (1 - ph) * (1 - ph);   // 1 on the beat, back to 0 before the next
    s.energy = crowd?.energy ?? null; s.k = n;
    for (let i = 0; i < n; i++) {
      s.act[i] += (want[i] - s.act[i]) * ease(dt, want[i] > s.act[i] ? o.crowdUpTau : o.crowdDownTau);
      s.out[i] = s.lv[i] * (1 - o.crowdPulse * s.act[i] * dip);
      s.bo[i] = Math.min(1, s.br[i] + o.crowdBr * s.act[i]);
    }
    return s;
  }
}
