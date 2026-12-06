// Plays a note file (tools/score2json.py) through samples, under a conductor: VSCO-2 CE for strings, brass and
// percussion (conduct/vsco/, with short, sustained, tremolo and pizzicato recordings and two loudness layers),
// FluidR3_GM for the rest (conduct/sf/); `samples: 'fluid'` plays everything pitched through FluidR3_GM. The playhead is in
// quarter notes and only moves while `go` is set; tempo, loudness, balance and articulation are set live.
// While nobody conducts, the piece holds: a quiet ostinato on the current bass note. Sections go to one
// speaker each (FL FR RL RR) when the output has four channels, else to stereo.

const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const PLUCKED = new Set(['timpani', 'orchestral_harp', 'pizzicato_strings']);
// score instrument -> FluidR3_GM instrument, for whatever VSCO does not cover (and for samples: 'fluid')
const FLUID = { violins: 'string_ensemble_1', violas: 'string_ensemble_1', cellos: 'cello', basses: 'contrabass', horns: 'french_horn',
  trumpets: 'trumpet', trombones: 'trombone', tuba: 'tuba' };
const STRINGS = new Set(['violins', 'violas', 'cellos', 'basses']);
// loudness trims, from the measured level of the sample sets (VSCO files are normalised much hotter than FluidR3's)
const GAIN = { timpani: 1.5, orchestral_harp: 0.9, pizzicato_strings: 1.3, church_organ: 0.5, piccolo: 0.5, trumpet: 0.8, french_horn: 0.9,
  trombone: 0.9, tuba: 1.0, string_ensemble_1: 0.8, tremolo_strings: 0.8, cello: 0.9, contrabass: 1.1,
  sus: 0.42, trem: 0.42, short: 0.24, pizz: 0.26, roll: 0.4, 'snare/hit': 0.3, 'bass_drum/hit': 0.55, 'cymbal/hit': 0.25, 'tam_tam/hit': 0.3, 'basses/sus': 0.55, 'tuba/sus': 0.5 };
const ATTACK = { 0: 0.07, 1: 0.035, 2: 0.03, 3: 0.03 };       // s, per section, when played smoothly
// bearing of each section around the conductor, its speaker (FL FR RL RR) and its place in stereo
export const SECTIONS = [
  { id: 'strings', label: 'Strings', bearing: 315, ch: 0, pan: -0.6, hue: 205 },
  { id: 'woodwinds', label: 'Woodwinds', bearing: 45, ch: 1, pan: 0.4, hue: 140 },
  { id: 'brass', label: 'Brass', bearing: 135, ch: 3, pan: 0.7, hue: 38 },
  { id: 'battery', label: 'Percussion, harps, organ', bearing: 225, ch: 2, pan: -0.25, hue: 4 },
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
  constructor(ctx, score, { sf = 'conduct/sf', vsco = 'conduct/vsco', samples = 'vsco', speakers = 'auto', silent = false } = {}) {
    // silent: no sound is made and the piece runs on the page's clock (a suspended context has none)
    this.ctx = ctx; this.silent = silent; this.score = score; this.sf = sf; this.vscoDir = vsco; this.samples = samples; this.vsco = {}; this.banks = new Map();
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
  // banks: key -> [{ m: sampled midi note, l: loudness layer, buf, a, b: loop in s (0, 0 = none) }]
  async loadSamples(progress) {
    const fluid = await (await fetch(`${this.sf}/manifest.json`)).json();
    if (this.samples !== 'fluid') try { this.vsco = await (await fetch(`${this.vscoDir}/manifest.json`)).json(); } catch { this.vsco = {}; }
    const jobs = [], want = new Set();
    for (const name of this.score.instruments) {
      if (this.vsco[name]) { for (const [art, rows] of Object.entries(this.vsco[name])) for (const [m, l, a, b] of rows) jobs.push([`${name}/${art}`, `${this.vscoDir}/${name}/${art}_${m}_${l}.mp3`, m, l, a, b]); continue; }
      want.add(FLUID[name] ?? name);
      if (STRINGS.has(name)) { want.add('tremolo_strings'); want.add('pizzicato_strings'); }
    }
    want.add('timpani'); if (!this.vsco.cellos) want.add('pizzicato_strings');           // the waiting rhythm
    for (const gm of want) for (const m of fluid[gm] || []) jobs.push([gm, `${this.sf}/${gm}/${FLAT[m % 12]}${Math.floor(m / 12) - 1}.mp3`, m, 0, 0, 0]);
    let done = 0;
    await Promise.all(jobs.map(async ([key, url, m, l, a, b]) => {
      try {
        const r = await fetch(url);
        if (r.ok) { const buf = await this.ctx.decodeAudioData(await r.arrayBuffer()); if (!this.banks.has(key)) this.banks.set(key, []); this.banks.get(key).push({ m, l, buf, a, b }); }
      } catch (e) { console.warn('sample failed', url, e); }
      progress?.(++done, jobs.length);
    }));
    return done;
  }
  // which recording plays a note: { key, once (rings out by itself), art }
  pick(name, flags, len) {
    const A = this.vsco[name];
    if (A) {
      const art = A.hit ? (flags & 4 && A.roll ? 'roll' : 'hit') : flags & 4 && A.trem ? 'trem' : flags & 32 && A.pizz ? 'pizz'
        : (flags & 9 || len < 0.3) && A.short ? 'short' : 'sus';     // col legno, staccato and quick notes take the short bow or tongue
      return { key: `${name}/${art}`, art, once: art !== 'sus' && art !== 'trem' && art !== 'roll', gain: GAIN[`${name}/${art}`] ?? GAIN[art] ?? 1 };
    }
    const gm = STRINGS.has(name) && flags & 4 ? 'tremolo_strings' : STRINGS.has(name) && flags & 40 ? 'pizzicato_strings' : FLUID[name] ?? name;
    return { key: gm, art: 'gm', once: PLUCKED.has(gm), gain: GAIN[gm] ?? 1 };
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

  voice(pk, midi, level, t, len, amp, bus, attack, release, endBeat = null) {
    const bank = this.banks.get(pk.key); if (!bank?.length || this.silent) return null;
    let top = 0; for (const e of bank) if (e.l > top) top = e.l;
    const want = Math.min(top, Math.floor(level * (top + 1) * 0.999));          // louder notes take the louder recording
    let e = null, bd = 1e9; for (const x of bank) { const d = Math.abs(x.m - midi) + (x.l === want ? 0 : 0.6 + 0.1 * Math.abs(x.l - want)); if (d < bd) { bd = d; e = x; } }
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), buf = e.buf, rate = midi ? 2 ** ((midi - e.m) / 12) : 1;
    s.buffer = buf; s.playbackRate.value = rate; g.gain.value = 0;   // silent until its own start, also when a stop cancels that start
    if (!pk.once) {
      if (e.b > 0) { s.loop = true; s.loopStart = e.a; s.loopEnd = e.b; }
      else if (pk.art === 'gm' && len * rate > buf.duration * 0.6) { s.loop = true; s.loopStart = buf.duration * 0.3; s.loopEnd = buf.duration * 0.75; }
    }
    const end = t + (pk.once ? Math.max(len, pk.art === 'gm' ? 0.9 : buf.duration / rate) : len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + attack);
    s.connect(g).connect(bus); s.start(t, pk.once || pk.art !== 'gm' ? 0 : 0.02);
    const v = { s, g, release }; this.live.add(v); this.voices++;
    s.onended = () => { this.live.delete(v); this.voices--; };
    if (endBeat == null || pk.once) this.end(v, Math.max(end, t + attack));
    else { v.endBeat = endBeat; this.held.push(v); }           // a long note ends where the score says, whatever the tempo does meanwhile
    return v;
  }
  end(v, at) { try { v.g.gain.setTargetAtTime(0, at, v.release); v.s.stop(at + v.release * 7); } catch {} }
  // sound one note of the score from beat b for d beats
  sound(n, b, d, now, spb, carried = false) {
    const [, , midi, inst, sec, level, flags, cnt] = n, c = this.c, S = this.score;
    const t = Math.max(now + 0.005, now + (b - this.beat) * spb), name = S.instruments[inst];
    const short = flags & 1 ? 0.5 : flags & 16 ? 1 : 1 - 0.5 * c.art;               // staccato, tenuto, or as the hands say
    const pk = this.pick(name, flags, (carried ? n[1] : d) * spb * short), plucked = pk.once;
    if (!this.banks.get(pk.key)?.length) return;                                    // no recording of it: no sound, so no picture either
    // a note the playhead lands inside: not struck or plucked again, and only what is left of its sounding length
    const stop = carried ? n[0] + n[1] * short : b + d * short;
    if (carried && (plucked || stop - b < 0.05)) return;
    const len = Math.max(0.07, plucked ? d * spb : (stop - b) * spb);
    const amp = Math.pow(level, 1.5) * pk.gain * Math.sqrt(cnt) * (flags & 2 ? 1 + 0.3 * c.art : 1) * 0.6;
    const attack = plucked ? 0.003 : Math.min(len * 0.5, ATTACK[sec] * (1 - 0.75 * c.art));
    this.voice(pk, midi, level, t, len, amp, this.bus[sec].g, attack, plucked ? 0.25 : 0.05 + 0.07 * (1 - c.art), !plucked && d > 1.5 && stop - b > 0.5 ? stop : null);   // a short tail is timed here, so its release cannot come before its attack
    this.pending.push({ t, sec, midi, level, dur: plucked ? Math.max(len, 0.15) : len, inst: name, art: pk.art, flags, n: cnt, hold: 0 });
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
      for (const n of this.carry) this.sound(n, this.beat, n[0] + n[1] - this.beat, now, spb, true);   // notes already sounding where the playhead landed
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
        const tp = this.pick('timpani', 0, 0.5), sp = this.pick('cellos', 32, 0.3);
        this.voice(tp, root, 0.2, t, 0.5, o.holdLevel * acc, this.bus[3].hold, 0.003, 0.2);
        this.voice(sp, root, 0.2, t, 0.3, o.holdLevel * 0.8 * acc * (sp.art === 'gm' ? 1 : 0.3), this.bus[0].hold, 0.003, 0.15);
        this.pending.push({ t, sec: 3, midi: root, level: 0.16 * acc, dur: 0.35, inst: 'timpani', flags: 0, n: 1, hold: 1 });
        this.pending.push({ t, sec: 0, midi: root, level: 0.14 * acc, dur: 0.25, inst: 'cellos', flags: 32, n: 1, hold: 1 });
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
    let m = 999; for (const n of S.notes) { if (n[0] >= hi) break; if (n[2] && n[0] + n[1] > lo && n[2] < m) m = n[2]; }   // unpitched percussion has no note
    let r = m === 999 ? 43 : m; while (r < 41) r += 12; while (r > 52) r -= 12;
    this._rb = b; this._root = r; return r;
  }
}
