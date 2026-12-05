// Play styles: how a hand starts and stops notes. Pinching is precise but tiring; the others use the whole hand or arm.
//   pinch   : thumb + index pinch holds a note                     (precise, good for melodies)
//   open    : an open hand sounds, a fist is silence               (relaxed, like a theremin)
//   strike  : a downward stroke plays the note at that height      (percussive; harder stroke = louder)
//   conduct : the music plays itself, one step for every beat you give. Stop beating and it stops.
// All of it comes from gestures.js (fist, openness, beat), so it works on the phone-camera path too.

export const STYLES = [
  { id: 'pinch', name: 'Pinch', hint: 'Pinch thumb and index to play. Height picks the note.' },
  { id: 'open', name: 'Open hand', hint: 'An open hand sings, a fist is silence. Height picks the note.' },
  { id: 'strike', name: 'Strike', hint: 'Strike downward to play the note at that height. Hit harder for louder. Hold still to stop.' },
  { id: 'conduct', name: 'Conduct', hint: 'Beat time with your right hand and the music follows, one step per beat. Bigger beats are louder. Raise an open left hand to bring in the bass; a fist cuts it off.' },
];
const PINCH_ON = 0.30, PINCH_OFF = 0.45;   // thumb–index distance / palm size
const OPEN_ON = 0.55, OPEN_OFF = 0.30;     // gestures.js openness, 0 fist .. 1 splayed
const STILL = 0.06, STILL_MS = 450;        // strike: a note ends once the hand has been this still for this long

// What should this hand do this frame? -> 'on' | 'off' | 'strike' | 'follow' | null
// st: hand state from index.html (down, g = gestures, struck). pinch: thumb–index distance / palm.
export function gate(style, st, pinch, now) {
  const g = st.g;
  if (style === 'open') {
    if (st.down) return g.fist || g.open < OPEN_OFF ? 'off' : 'follow';
    return !g.fist && g.open > OPEN_ON ? 'on' : null;
  }
  if (style === 'strike') {
    if (g.beat && !g.fist) { st.struck = now; return 'strike'; }
    return st.down && (g.fist || (g.speed < STILL && now - (st.struck || 0) > STILL_MS)) ? 'off' : null; // the rebound must not bend the pitch
  }
  if (st.down) return g.fist || pinch > PINCH_OFF ? 'off' : 'follow';
  return pinch < PINCH_ON && !g.fist ? 'on' : null;
}

// Conduct: a melody that takes one step per beat. It walks the current scale in small steps, turns around at the
// edges of the range and comes home to the tonic every 8 beats. Indices are into the page's `notes` array.
export class Conductor {
  constructor() { this.reset(); }
  reset() { this.idx = null; this.count = 0; this.dir = 1; this.last = 0; this.interval = 600; }
  // perOct: scale steps per octave. n: notes available. -> { lead, pass, bass }
  beat(now, perOct, n) {
    if (this.last && now - this.last < 3000) this.interval += (now - this.last - this.interval) * 0.5;
    this.last = now;
    const lo = Math.min(perOct, n - 1), hi = n - 1;                 // stay in the upper part; the bass has the bottom octave
    if (this.idx == null || this.idx > hi) this.idx = Math.min(hi, perOct * 2 > hi ? lo : perOct * 2 - perOct);
    if (this.count % 8 === 7) this.idx = Math.max(lo, Math.min(hi, Math.round(this.idx / perOct) * perOct));  // cadence: nearest tonic
    else {
      if (Math.random() < 0.2) this.dir = -this.dir;
      const step = Math.random() < 0.12 ? 3 : Math.random() < 0.35 ? 2 : 1;
      let next = this.idx + this.dir * step;
      if (next > hi || next < lo) { this.dir = -this.dir; next = this.idx + this.dir * step; }
      this.idx = Math.max(lo, Math.min(hi, next));
    }
    const pass = Math.max(lo, Math.min(hi, this.idx + this.dir));    // a passing note halfway to the next beat
    const fifth = Math.round(perOct * 4 / 7);
    const bass = this.count % 4 === 2 ? Math.min(fifth, n - 1) : 0;  // tonic, tonic, fifth, tonic
    this.count++;
    return { lead: this.idx, pass, bass };
  }
  // true once the conductor has stopped: no beat for a bit more than two beats
  lapsed(now) { return this.last > 0 && now - this.last > Math.max(1400, this.interval * 2.3); }
}
