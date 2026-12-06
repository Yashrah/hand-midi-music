// Sampled instruments (FluidR3_GM, MIT) and the speaker routing. Samples are read from ./samples first and
// from gleitz.github.io when a local file is missing. The every-3rd-semitone-and-pitch-shift scheme is the
// one in ../sampler.js; this copy exists so walk/ runs on its own from a zip.

const REMOTE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM';
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const fileName = m => FLAT[m % 12] + (Math.floor(m / 12) - 1);
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);

// corner order everywhere: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right
export const FAMILIES = [
  { name: 'Strings', inst: 'string_ensemble_1', load: [54, 84], range: [57, 81], sustain: true, gain: 0.9, color: [255, 176, 92] },
  { name: 'Winds', inst: 'flute', load: [66, 93], range: [69, 91], sustain: true, gain: 0.8, color: [120, 220, 255] },
  { name: 'Brass', inst: 'french_horn', load: [42, 69], range: [45, 67], sustain: true, gain: 1.0, color: [255, 96, 96] },
  { name: 'Harp', inst: 'orchestral_harp', load: [48, 87], range: [50, 86], sustain: false, gain: 1.0, color: [170, 140, 255] },
];
export const DRONE = { inst: 'cello', load: [36, 39], note: 38 };

// &sound=real: recordings of real instruments (VSCO-2 CE, CC0; see samples-real/build.py), 7 s each, played
// from their own attack and never looped. The default set is FluidR3_GM, 3 s notes looped to sustain.
const REAL = { string_ensemble_1: 'violins', flute: 'flute', french_horn: 'horn', orchestral_harp: 'harp', cello: 'cellos' };

export class Bank {
  constructor(ctx, { real = false } = {}) { this.ctx = ctx; this.real = real; this.buf = new Map(); this.stat = { local: 0, remote: 0, failed: 0, total: 0 }; }
  async load(inst, [lo, hi]) {
    const jobs = [];
    if (this.real) {
      this.index ??= fetch('samples-real/index.json').then(r => r.json());
      for (const m of (await this.index)[REAL[inst]]) if (m >= lo - 7 && m <= hi + 7) jobs.push(this.one(inst, m));
      this.stat.total += jobs.length;
      return void await Promise.all(jobs);
    }
    for (let m = lo; m <= hi; m += 3) jobs.push(this.one(inst, m));
    this.stat.total += jobs.length;
    await Promise.all(jobs);
  }
  async one(inst, m) {
    for (const [kind, url] of this.real ? [['local', `samples-real/${REAL[inst]}/${fileName(m)}.mp3`]] : [['local', `samples/${inst}/${fileName(m)}.mp3`], ['remote', `${REMOTE}/${inst}-mp3/${fileName(m)}.mp3`]]) {
      try {
        const r = await fetch(url);
        if (!r.ok) continue;
        this.buf.set(inst + m, await this.ctx.decodeAudioData(await r.arrayBuffer()));
        this.stat[kind]++; return;
      } catch { /* try the next source */ }
    }
    this.stat.failed++;
  }
  nearest(inst, m) {
    let best = null, bd = 99;
    for (let k = m - 7; k <= m + 7; k++) if (this.buf.has(inst + k) && Math.abs(k - m) < bd) { bd = Math.abs(k - m); best = k; }
    return best;
  }
  // start one note at time t into dest; returns a handle for release()
  play(inst, m, vel, t, dest, sustain) {
    const k = this.nearest(inst, m); if (k == null) return null;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buf.get(inst + k); s.playbackRate.value = midiHz(m) / midiHz(k);
    const loop = sustain && !this.real;
    if (loop) { s.loop = true; s.loopStart = Math.min(0.6, s.buffer.duration * 0.3); s.loopEnd = s.buffer.duration * 0.95; }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * (this.real ? 0.22 : 1), t + (loop ? 0.07 : 0.004));
    s.connect(g).connect(dest); s.start(t, loop ? 0.02 : 0);
    if (!loop) s.stop(t + s.buffer.duration / s.playbackRate.value + 0.1);
    return { s, g, sustain };
  }
  release(v, t, tc = 0.1) {
    if (!v || !v.sustain) return; // plucked notes ring out on their own
    v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, tc);
    try { v.s.stop(t + tc * 8); } catch { /* already stopped */ }
  }
}

// Four mono inputs, one per corner. With 4 output channels each corner goes to its own speaker (discrete,
// one compressor per channel because a DynamicsCompressor carries 2 channels at most). Otherwise stereo:
// left corners left, right corners right, and the rear pair quieter and duller.
export class Speakers {
  // reverb (0..1): a small generated room on each corner, kept inside that corner's own channel
  constructor(ctx, { want = 0, order = [0, 1, 2, 3], reverb = 0 } = {}) {
    const max = ctx.destination.maxChannelCount;
    this.quad = want === 4 ? max >= 4 : want === 2 ? false : max >= 4;
    this.maxChannels = max;
    const comp = () => { const c = ctx.createDynamicsCompressor();
      c.threshold.value = -16; c.knee.value = 14; c.ratio.value = 3; c.attack.value = 0.005; c.release.value = 0.25; return c; };
    this.master = ctx.createGain(); this.master.gain.value = 2.6;
    this.in = [0, 1, 2, 3].map(() => { const g = ctx.createGain(); g.channelCount = 1; g.channelCountMode = 'explicit'; return g; });
    this.meters = [];
    const feed = this.in.map(g => {
      if (!(reverb > 0)) return g;
      const len = Math.floor(ctx.sampleRate * 1.8), ir = ctx.createBuffer(1, len, ctx.sampleRate), d = ir.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) * (i < 400 ? i / 400 : 1);
      const cv = ctx.createConvolver(), wet = ctx.createGain(), out = ctx.createGain();
      cv.normalize = true; cv.buffer = ir; cv.channelCount = 1; cv.channelCountMode = 'explicit'; wet.gain.value = reverb;
      out.channelCount = 1; out.channelCountMode = 'explicit';
      g.connect(out); g.connect(cv).connect(wet).connect(out); return out;
    });
    if (this.quad) {
      ctx.destination.channelCount = 4; ctx.destination.channelCountMode = 'explicit'; ctx.destination.channelInterpretation = 'discrete';
      const merge = ctx.createChannelMerger(4);
      feed.forEach((g, i) => { const c = comp(); g.connect(c); c.connect(merge, 0, order[i]); this.meter(ctx, c); });
      merge.connect(this.master); this.master.channelCount = 4; this.master.channelCountMode = 'explicit'; this.master.channelInterpretation = 'discrete';
      this.master.connect(ctx.destination);
    } else {
      const bus = comp();
      feed.forEach((g, i) => {
        const rear = i >= 2, p = ctx.createStereoPanner(); p.pan.value = (i % 2 ? 1 : -1) * (rear ? 0.55 : 0.9);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = rear ? 3200 : 16000;
        const lv = ctx.createGain(); lv.gain.value = rear ? 0.75 : 1;
        g.connect(lp).connect(lv).connect(p).connect(bus); this.meter(ctx, lv);
      });
      bus.connect(this.master); this.master.connect(ctx.destination);
    }
  }
  meter(ctx, node) { const a = ctx.createAnalyser(); a.fftSize = 512; node.connect(a); this.meters.push({ a, d: new Float32Array(512) }); }
  levels() { return this.meters.map(({ a, d }) => { a.getFloatTimeDomainData(d); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); }); }
}
