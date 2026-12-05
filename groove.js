// Rhythm for the modes that have none of their own: one clock, percussion that the room has to earn by moving, and
// an optional lock that lets a dancer's pitch change only on the beat grid, so a sweep of the arm lands in time.
//   nobody moving     silence (the clock keeps counting)
//   someone moving    a low drum marks the bar
//   more movement     the mode's pattern fills in, then the shaker doubles
//   a sharp stroke    an accent, at once
// Tempo starts from the mode and leans towards the dancers' own bounce when they have one.
// Techno keeps its own drum machine, so the groove stays out of it. Drums mirror to MIDI channel 10 like techno's.
import { noteOn, noteOff } from './midi.js';
import { BODY, OUT } from './body.js';

// Per mode: tempo, three 16-step patterns, and the character of the drums. A pattern value is the energy (0..1)
// the room needs before that step sounds; _ never sounds. A mode can carry its own `groove: {...}` in profiles.js.
const _ = 9;
export const FEEL = {
  default:    { bpm: 108, low: [.1,_,_,_, _,_,.35,_, .1,_,_,_, _,_,.6,_],  mid: [_,_,_,_, .5,_,_,_, _,_,_,_, .5,_,_,_],   high: [.3,.7,.3,.7, .3,.7,.3,.7, .3,.7,.3,.7, .3,.7,.3,.7] },
  stravinsky: { bpm: 126, low: [.1,_,_,.35, _,_,.35,_, .1,_,_,.5, _,_,.5,_], mid: [_,_,_,_, .6,_,_,_, _,_,_,_, .6,_,_,_],   high: [.3,_,.3,_, .3,_,.3,_, .3,_,.3,_, .3,_,.3,_] },          // accents in 3+3+2
  dvorak:     { bpm: 104, low: [.1,_,_,_, _,_,_,_, .1,_,_,_, _,_,_,_],      mid: [_,_,_,_, .3,_,_,_, _,_,_,_, .3,_,_,_],   high: [.55,_,.55,_, .55,_,.55,_, .55,_,.55,_, .55,_,.75,.75] }, // oom-pah, then tambourine
  egypt:      { bpm: 96,  low: [.1,_,_,_, _,_,_,_, .1,_,_,_, _,_,_,_],      mid: [_,_,.25,_, _,_,.25,_, _,_,_,_, .25,_,_,_], high: [_,_,_,_, .6,_,_,_, _,_,.6,_, _,_,.6,_], midHz: 2600, lowHz: 95 }, // maqsum: dum tek . tek dum . tek .
  debussy:    { bpm: 76,  low: [.15,_,_,_, _,_,_,_, _,_,.45,_, _,_,_,_],    mid: [_,_,_,_, _,_,_,_, _,_,_,_, _,_,_,_],     high: [.35,_,_,_, .35,_,.65,_, .35,_,_,_, .35,_,.65,_], level: 0.7, highHz: 4200 },
  takemitsu:  { bpm: 66,  low: [.15,_,_,_, _,_,_,_, _,_,_,_, _,_,_,_],      mid: [_,_,_,_, _,_,_,_, _,_,.45,_, _,_,_,.8],  high: Array(16).fill(_), level: 0.6, lowHz: 72, lowDecay: 0.7, midHz: 900 }, // one drum a bar, a woodblock now and then
  part:       { bpm: 60,  low: [.2,_,_,_, _,_,_,_, _,_,_,_, _,_,_,_],       mid: [_,_,_,_, _,_,_,_, .5,_,_,_, _,_,_,_],    high: Array(16).fill(_), level: 0.5, lowHz: 66, lowDecay: 0.9, midHz: 1200 },
};
export const GROOVE_MODES = ['off', 'beat', 'beat + lock'];
const DRUM_CH = 10, GM = { low: 36, mid: 37, high: 70, accent: 47 };
const clamp01 = v => Math.max(0, Math.min(1, v));

// A tempo the dancers are moving at, brought into the range this mode can lean to (their bounce may be half or double time).
export function foldTempo(bpm, base) {
  if (!(bpm > 20)) return base;
  while (bpm < base * 0.72) bpm *= 2;
  while (bpm > base * 1.42) bpm /= 2;
  return bpm >= base * 0.72 ? bpm : base;
}

export class Groove {
  // out: where the drums go (the master bus). send: the reverb input. route(): { browser, midi } like the voices use.
  constructor(ctx, out, send, route = () => ({ browser: true, midi: false })) {
    this.ctx = ctx; this.route = route; this.mode = 0; this.feel = FEEL.default; this.active = true;
    this.bpm = this.base = this.feel.bpm; this.want = 0; this.wantT = -1e9;
    this.e = 0; this.step = 0; this.next = 0; this.timer = null; this.times = []; this.pulse = 0; this.lastAccent = -1e9; this.held = [null, null]; this.last8 = -1;
    this.bus = ctx.createGain(); this.bus.gain.value = 0.5; this.bus.connect(out);
    if (send) { const s = ctx.createGain(); s.gain.value = 0.25; this.bus.connect(s); s.connect(send); }
    const n = ctx.sampleRate, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }
  setProfile(p) { this.feel = p.groove || FEEL[p.id] || FEEL.default; this.active = p.kind !== 'techno'; this.base = this.bpm = this.feel.bpm; this.want = 0; }
  setMode(m) {
    this.mode = ((m % 3) + 3) % 3;
    if (this.mode && !this.timer) { this.next = this.ctx.currentTime + 0.05; this.timer = setInterval(() => this.tick(), 25); }
    if (!this.mode && this.timer) { clearInterval(this.timer); this.timer = null; this.e = 0; this.times.length = 0; }
  }
  get on() { return this.mode > 0 && this.active; }
  // Every frame: how much the room is moving (0..1), whether someone just struck, and the dancers' own tempo if they have one.
  feed({ energy = 0, hit = false, bpm = 0 } = {}) {
    const e = this.on ? clamp01(energy) : 0;
    this.e += (e - this.e) * (e > this.e ? 0.12 : 0.02);   // in within a third of a second, out over a second or two
    if (bpm && this.on) { this.want = foldTempo(bpm, this.base); this.wantT = this.ctx.currentTime; }
    if (hit && this.on && this.ctx.currentTime - this.lastAccent > 0.12) { this.lastAccent = this.ctx.currentTime; this.drum('accent', this.ctx.currentTime, 0.8); }
  }
  tick() {
    const c = this.ctx, target = c.currentTime - this.wantT < 4 ? this.want : this.base;
    this.bpm += Math.max(-0.05, Math.min(0.05, target - this.bpm));   // at most 2 bpm a second
    while (this.next < c.currentTime + 0.1) {
      const t = this.next, s = this.step % 16, f = this.feel;
      if (this.on) for (const k of ['low', 'mid', 'high']) if (f[k][s] <= this.e) this.drum(k, t, (0.55 + 0.45 * this.e) * (s % 4 ? 0.8 : 1));
      this.times.push({ t, n: this.step }); if (this.times.length > 16) this.times.shift();
      this.next += 60 / this.bpm / 4; this.step++;
    }
  }
  drum(kind, t, vel) {
    const c = this.ctx, f = this.feel, r = this.route(), lvl = vel * (f.level ?? 1);
    if (kind === 'low' || kind === 'accent') this.pulse = Math.max(this.pulse, vel);
    if (r.midi) { const note = GM[kind], wait = Math.max(0, (t - c.currentTime) * 1000); setTimeout(() => { noteOn(DRUM_CH, note, Math.round(40 + 80 * vel)); setTimeout(() => noteOff(DRUM_CH, note), 60); }, wait); }
    if (!r.browser) return;
    const env = (g, peak, dur) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dur); };
    if (kind === 'low' || kind === 'accent') {     // a soft skin drum: a sine that drops in pitch
      const hz = (f.lowHz ?? 110) * (kind === 'accent' ? 1.5 : 1), dur = (f.lowDecay ?? 0.32) * (kind === 'accent' ? 1.4 : 1), o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz / 2, t + dur * 0.4);
      o.connect(g); g.connect(this.bus); env(g, 0.9 * lvl, dur); o.start(t); o.stop(t + dur + 0.05);
    }
    if (kind !== 'low') {                          // rim / tek / shaker: a short burst of filtered noise (the accent has some too)
      const s = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain(), high = kind === 'high';
      s.buffer = this.noise; flt.type = high ? 'highpass' : 'bandpass'; flt.frequency.value = high ? (f.highHz ?? 6500) : kind === 'accent' ? 500 : (f.midHz ?? 1800); flt.Q.value = high ? 0.7 : 4;
      s.connect(flt); flt.connect(g); g.connect(this.bus); env(g, (high ? 0.16 : kind === 'accent' ? 0.3 : 0.45) * lvl, high ? 0.045 : 0.07); s.start(t); s.stop(t + 0.15);
    }
  }
  // Rhythm lock (mode 2), body mode: hold each dancer's pitch between eighth notes. b: the packet from body.js, changed in place.
  lock(b) {
    if (this.mode !== 2 || !this.active || !b?.v) return;
    const now = this.ctx.currentTime;
    while (this.times.length > 1 && this.times[1].t <= now) this.times.shift();
    const n8 = this.times.length && this.times[0].t <= now ? this.times[0].n >> 1 : this.last8, fresh = n8 !== this.last8;
    this.last8 = n8;
    b.v.forEach((v, i) => {
      if (!v || !v.g) { this.held[i] = null; return; }           // silent: the next note starts wherever the hand is
      if (v.h != null) { this.held[i] = v.h; return; }           // a twirl's run plays through
      const h = clamp01(-v.j[2 * OUT.indexOf(v.a ? 'rTip' : 'lTip') + 1] / BODY.reach);
      if (fresh || this.held[i] == null) this.held[i] = h;
      v.h = this.held[i];
    });
  }
  takePulse() { const p = this.pulse; this.pulse = 0; return p; }   // 0..1 when a low drum has just been scheduled; the picture can flash with it
  status() { return !this.mode ? 'off' : !this.active ? 'off in this mode (it has its own beat)' : `${GROOVE_MODES[this.mode]} · ${this.bpm.toFixed(0)} bpm · energy ${'█'.repeat(Math.round(this.e * 10)).padEnd(10, '·')}`; }
}
