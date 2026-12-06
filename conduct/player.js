// Plays a note file (tools/score2json.py) through FluidR3_GM samples, under a conductor. The playhead is in
// quarter notes and only moves while `go` is set; tempo, loudness, balance and articulation are set live.
// While nobody conducts, the piece holds: a quiet ostinato on the current bass note. Sections go to one
// speaker each (FL FR RL RR) when the output has four channels, else to stereo.

const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const PLUCKED = new Set(['timpani', 'orchestral_harp', 'pizzicato_strings']);
const GAIN = { timpani: 1.5, orchestral_harp: 0.9, pizzicato_strings: 1.3, church_organ: 0.5, piccolo: 0.5, trumpet: 0.8, french_horn: 0.9,
  trombone: 0.9, tuba: 1.0, string_ensemble_1: 0.8, tremolo_strings: 0.8, cello: 0.9, contrabass: 1.1 };
const ATTACK = { 0: 0.07, 1: 0.035, 2: 0.03, 3: 0.03 };       // s, per section, when played smoothly
// bearing of each section around the conductor, its speaker (FL FR RL RR) and its place in stereo
export const SECTIONS = [
  { id: 'strings', label: 'Strings', bearing: 315, ch: 0, pan: -0.6, hue: 205 },
  { id: 'woodwinds', label: 'Woodwinds', bearing: 45, ch: 1, pan: 0.4, hue: 140 },
  { id: 'brass', label: 'Brass', bearing: 135, ch: 3, pan: 0.7, hue: 38 },
  { id: 'battery', label: 'Timpani, harps, organ', bearing: 225, ch: 2, pan: -0.25, hue: 4 },
];
export const PLAY = {
  look: 0.14,         // s scheduled ahead
  tempoTau: 0.7,      // s, how fast the tempo follows the hands
  stopTau: 0.25,      // s, how fast the piece comes to rest
  holdAfter: 0.5,     // s at rest before the waiting pulse starts
  holdBpm: 92, holdLevel: 0.2,
  OSTINATO: [0, 1 / 3, 2 / 3, 1, 2, 3, 3.5, 4],  // the Mars rhythm, in quarter notes of a 5/4 bar
};
const clamp01 = v => Math.max(0, Math.min(1, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

export async function loadScore(url) {
  const s = await (await fetch(url)).json();
  s.barOf = beat => { let lo = 0, hi = s.bars.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s.bars[m] <= beat + 1e-6) lo = m; else hi = m - 1; } return lo; };
  s.bpmAt = beat => { let v = s.tempo[0]?.[1] ?? 120; for (const [b, t] of s.tempo) if (b <= beat + 1e-6) v = t; return v; };
  return s;
}

export class Player {
  constructor(ctx, score, { sf = 'conduct/sf', speakers = 'auto', silent = false } = {}) {
    // silent: no sound is made and the piece runs on the page's clock (a suspended context has none)
    this.ctx = ctx; this.silent = silent; this.score = score; this.sf = sf; this.banks = new Map();
    this.quad = ctx.destination.maxChannelCount >= 4 && speakers !== 2;
    this.beat = 0; this.idx = 0; this.rate = 0; this.go = false; this.holding = true; this.restT = 0;
    this.c = { ratio: 1, dyn: 0.5, art: 0, lv: SECTIONS.map(() => 0.55) };
    this.live = new Set(); this.held = []; this.carry = []; this.pending = []; this.onNote = null; this.holdBeat = 0; this.lastT = null; this.voices = 0;
    this.act = SECTIONS.map(() => 0);
    const comp = () => { const c = ctx.createDynamicsCompressor(); c.threshold.value = -16; c.knee.value = 14; c.ratio.value = 4; c.attack.value = 0.004; c.release.value = 0.25; return c; };
    const ir = this.impulse(2.2);
    let outs;
    if (this.quad) {   // a compressor and a convolver carry two channels at most: one mono chain per speaker
      ctx.destination.channelCount = 4; ctx.destination.channelInterpretation = 'discrete';
      const merge = ctx.createChannelMerger(4); merge.connect(ctx.destination);
      outs = [0, 1, 2, 3].map(ch => { const g = ctx.createGain(); g.channelCount = 1; g.channelCountMode = 'explicit'; g.connect(comp()).connect(merge, 0, ch); return g; });
    } else { const c = comp(); c.connect(ctx.destination); outs = [c]; }
    this.bus = SECTIONS.map(sec => {
      const g = ctx.createGain(), fl = ctx.createBiquadFilter(), wet = ctx.createGain(), rv = ctx.createConvolver(), hold = ctx.createGain();
      fl.type = 'lowpass'; fl.Q.value = 0.4; fl.frequency.value = 6000; wet.gain.value = 0.35; rv.buffer = ir; hold.gain.value = 1;
      g.connect(fl); hold.connect(fl); fl.connect(wet).connect(rv);
      if (this.quad) { rv.channelCount = 1; rv.channelCountMode = 'explicit'; fl.connect(outs[sec.ch]); rv.connect(outs[sec.ch]); }
      else { const p = ctx.createStereoPanner(); p.pan.value = sec.pan; fl.connect(p); rv.connect(p); p.connect(outs[0]); }
      return { g, fl, hold };
    });
  }
  impulse(sec) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * sec), b = this.ctx.createBuffer(2, n, sr);
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff - 1;
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = rnd() * Math.exp(-3.2 * i / n) * (i < 400 ? i / 400 : 1) * 0.5; }
    return b;
  }
  async loadSamples(progress) {
    const man = await (await fetch(`${this.sf}/manifest.json`)).json();
    const jobs = [];
    for (const name of this.score.instruments) for (const m of man[name] || []) jobs.push([name, m]);
    let done = 0;
    await Promise.all(jobs.map(async ([name, m]) => {
      try {
        const r = await fetch(`${this.sf}/${name}/${FLAT[m % 12]}${Math.floor(m / 12) - 1}.mp3`);
        if (r.ok) { if (!this.banks.has(name)) this.banks.set(name, new Map()); this.banks.get(name).set(m, await this.ctx.decodeAudioData(await r.arrayBuffer())); }
      } catch (e) { console.warn('sample failed', name, m, e); }
      progress?.(++done, jobs.length);
    }));
    return done;
  }
  seek(bar) { const b = Math.max(0, Math.min(this.score.bars.length - 1, bar)); this.beat = this.score.bars[b]; this.reindex(); this.release(0.1); }
  reindex() { const N = this.score.notes; let i = 0; this.carry = [];
    while (i < N.length && N[i][0] < this.beat - 1e-6) { if (N[i][0] + N[i][1] > this.beat + 0.5) this.carry.push(N[i]); i++; }
    this.idx = i; }
  get bar() { return this.score.barOf(this.beat); }
  get ended() { return this.beat >= this.score.beats; }
  set(c) { Object.assign(this.c, c); }
  // let go of everything that is sounding
  release(tau = 0.3) { this.held.length = 0; const t = this.ctx.currentTime; for (const v of this.live) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, tau); v.s.stop(t + tau * 6); } catch {} } this.live.clear(); }

  voice(name, midi, t, len, amp, bus, attack, release, endBeat = null) {
    const bank = this.banks.get(name); if (!bank?.size || this.silent) return null;
    let key = null, bd = 1e9; for (const k of bank.keys()) { const d = Math.abs(k - midi); if (d < bd) { bd = d; key = k; } }
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), buf = bank.get(key), rate = 2 ** ((midi - key) / 12);
    s.buffer = buf; s.playbackRate.value = rate;
    const plucked = PLUCKED.has(name);
    if (!plucked && len * rate > buf.duration * 0.6) { s.loop = true; s.loopStart = buf.duration * 0.3; s.loopEnd = buf.duration * 0.75; }
    const end = t + (plucked ? Math.max(len, 0.9) : len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + attack);
    s.connect(g).connect(bus); s.start(t, plucked ? 0 : 0.02);
    const v = { s, g, release }; this.live.add(v); this.voices++;
    s.onended = () => { this.live.delete(v); this.voices--; };
    if (endBeat == null) this.end(v, Math.max(end, t + attack));
    else { v.endBeat = endBeat; this.held.push(v); }           // a long note ends where the score says, whatever the tempo does meanwhile
    return v;
  }
  end(v, at) { try { v.g.gain.setTargetAtTime(0, at, v.release); v.s.stop(at + v.release * 7); } catch {} }
  // sound one note of the score from beat b for d beats
  sound(n, b, d, now, spb) {
    const [, , midi, inst, sec, level, flags, cnt] = n, c = this.c, S = this.score;
    const t = Math.max(now + 0.005, now + (b - this.beat) * spb), name = S.instruments[inst], plucked = PLUCKED.has(name);
    const short = flags & 1 ? 0.5 : flags & 16 ? 1 : 1 - 0.5 * c.art;               // staccato, tenuto, or as the hands say
    const len = Math.max(0.07, d * spb * (plucked ? 1 : short));
    const amp = Math.pow(level, 1.5) * (GAIN[name] ?? 1) * Math.sqrt(cnt) * (flags & 2 ? 1 + 0.3 * c.art : 1) * 0.6;
    const attack = plucked ? 0.003 : Math.min(len * 0.5, ATTACK[sec] * (1 - 0.75 * c.art));
    this.voice(name, midi, t, len, amp, this.bus[sec].g, attack, plucked ? 0.25 : 0.05 + 0.07 * (1 - c.art), !plucked && d > 1.5 ? b + d * short : null);
    this.pending.push({ t, sec, midi, level, dur: len, inst: name, flags, n: cnt, hold: 0 });
  }

  // call often (a 25 ms timer). Advances the playhead and schedules what comes due.
  tick() {
    const now = this.silent ? performance.now() / 1000 : this.ctx.currentTime, dt = this.lastT == null ? 0 : Math.min(0.25, now - this.lastT), o = PLAY, S = this.score, c = this.c;
    this.lastT = now;
    const go = this.go && !this.ended, bps = S.bpmAt(this.beat) / 60;
    if (go && this.holding) {                // the conductor is back: take the bar from its start
      this.holding = false; this.beat = S.bars[this.bar]; this.reindex(); this.rate = bps * c.ratio * 0.7;
    }
    const target = go ? bps * c.ratio : 0;
    this.rate += (target - this.rate) * ease(dt, go ? o.tempoTau : o.stopTau);
    if (!go && this.rate < 0.25 * bps) {
      if (this.rate > 0) { this.rate = 0; this.restT = now; this.release(0.35); }
      if (!this.holding && now - this.restT > o.holdAfter) { this.holding = true; this.holdBeat = 0; this.holdT = now; }
    }
    // sound of each section: balance times the conductor's loudness; louder is also brighter
    const dyn = 0.32 + 0.98 * Math.pow(clamp01(c.dyn), 1.2);
    this.gains = SECTIONS.map((_, i) => (0.3 + 1.25 * clamp01(c.lv[i])) * dyn);
    if (!this.silent) this.bus.forEach((b, i) => { b.g.gain.setTargetAtTime(this.gains[i] * 0.95, now, 0.08); b.fl.frequency.setTargetAtTime(1100 * 2 ** (3.6 * clamp01(0.25 + 0.75 * c.dyn)), now, 0.1); });

    if (this.rate > 0) {
      this.beat += this.rate * dt;
      const horizon = this.beat + this.rate * o.look, N = S.notes, spb = 1 / this.rate;
      for (const n of this.carry) this.sound(n, this.beat, n[0] + n[1] - this.beat, now, spb);   // notes already sounding where the playhead landed
      this.carry.length = 0;
      while (this.idx < N.length && N[this.idx][0] < horizon) { const n = N[this.idx++]; this.sound(n, n[0], n[1], now, spb); }
      this.held = this.held.filter(v => { if (v.endBeat >= horizon) return true; this.end(v, Math.max(now, now + (v.endBeat - this.beat) * spb)); return false; });
    } else if (this.holding) {
      this.holdT ??= now;
      // waiting: the ostinato, very quietly, on the bass note of the bar the piece stopped in
      const hb = (now - this.holdT) * o.holdBpm / 60, bar5 = Math.floor(this.holdBeat / 5);
      const root = this.root();
      while (true) {
        const k = this.holdN ?? 0, at = Math.floor(k / o.OSTINATO.length) * 5 + o.OSTINATO[k % o.OSTINATO.length];
        if (at > hb + o.look * o.holdBpm / 60) break;
        this.holdN = k + 1;
        const t = Math.max(now + 0.005, this.holdT + at * 60 / o.holdBpm), acc = k % o.OSTINATO.length === 0 ? 1.3 : 1;
        this.voice('timpani', root, t, 0.5, o.holdLevel * acc, this.bus[3].hold, 0.003, 0.2);
        this.voice('pizzicato_strings', root - 12 < 31 ? root : root - 12, t, 0.3, o.holdLevel * 0.8 * acc, this.bus[0].hold, 0.003, 0.15);
        this.pending.push({ t, sec: 3, midi: root, level: 0.16 * acc, dur: 0.35, inst: 'timpani', flags: 0, n: 1, hold: 1 });
        this.pending.push({ t, sec: 0, midi: root, level: 0.14 * acc, dur: 0.25, inst: 'pizzicato_strings', flags: 8, n: 1, hold: 1 });
      }
    }
    if (!this.holding) { this.holdN = 0; }
    // hand each note to the listener at the moment it sounds
    if (this.pending.length) {
      const due = now + 0.012; let k = 0;
      this.pending.sort((a, b) => a.t - b.t);
      while (k < this.pending.length && this.pending[k].t <= due) { const ev = this.pending[k++]; this.act[ev.sec] = Math.min(1.5, this.act[ev.sec] + ev.level * 0.5); this.onNote?.(ev); }
      if (k) this.pending.splice(0, k);
    }
    for (let i = 0; i < this.act.length; i++) this.act[i] *= Math.exp(-dt / 0.3);
  }
  // lowest note of the current bar, moved into the timpani's range
  root() {
    const S = this.score, b = this.bar, lo = S.bars[b], hi = S.bars[b + 1] ?? S.beats;
    if (this._rb === b) return this._root;
    let m = 999; for (const n of S.notes) { if (n[0] >= hi) break; if (n[0] + n[1] > lo && n[2] < m) m = n[2]; }
    let r = m === 999 ? 43 : m; while (r < 41) r += 12; while (r > 52) r -= 12;
    this._rb = b; this._root = r; return r;
  }
}
