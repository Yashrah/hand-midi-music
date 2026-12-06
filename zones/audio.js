// Sampled instruments (FluidR3_GM, MIT; loader adapted from ../sampler.js) played as single notes into two or
// four speakers. Samples come from ./samples first (works without internet), then from gleitz.github.io.
const REMOTE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM';
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const STRIDE = 3;
const fileName = m => FLAT[m % 12] + (Math.floor(m / 12) - 1);
const db = d => Math.pow(10, d / 20);

// loudness over time of one sample: peak level, when it has dropped to half, and when it is effectively gone
function measure(buf) {
  const d = buf.getChannelData(0), n = Math.floor(buf.sampleRate / 100), env = [];
  for (let i = 0; i + n <= d.length; i += n) { let s = 0; for (let j = i; j < i + n; j++) s += d[j] * d[j]; env.push(Math.sqrt(s / n)); }
  let pk = 0, pi = 0; env.forEach((v, i) => { if (v > pk) { pk = v; pi = i; } });
  let half = env.length, ring = pi;
  for (let i = pi; i < env.length; i++) { if (env[i] < pk * 0.5 && half === env.length) half = i; if (env[i] > pk * 0.04) ring = i; }
  return { peak: pk, half: Math.max(0.03, (half - pi) / 100), ring: Math.max(0.08, (ring + 1) / 100) };
}

export class Sound {
  constructor(ctx, cfg, { speakers = 'auto', flipx = false, flipy = false } = {}) {
    this.ctx = ctx; this.cfg = cfg; this.flipx = flipx; this.flipy = flipy; this.banks = new Map(); this.live = new Map();
    this.quad = ctx.destination.maxChannelCount >= 4 && speakers !== 2;
    const N = this.n = this.quad ? 4 : 2;
    if (this.quad) { ctx.destination.channelCount = 4; ctx.destination.channelInterpretation = 'discrete'; }
    const out = ctx.createChannelMerger(N); out.connect(ctx.destination);
    // one mono chain per speaker: dry + its own reverb, then its own compressor (a compressor carries 2 channels at most)
    this.bus = Array.from({ length: N }, (_, ch) => {
      const b = ctx.createGain(); b.channelCount = 1; b.channelCountMode = 'explicit';
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.25;
      const rev = ctx.createConvolver(), wet = ctx.createGain(); wet.gain.value = cfg.reverb.wet; rev.buffer = this.impulse(cfg.reverb.seconds);
      b.connect(comp); b.connect(rev).connect(wet).connect(comp); comp.connect(out, 0, ch);
      return b;
    });
  }
  impulse(sec) {   // a plain decaying-noise room, different for each speaker
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / n; lp += ((Math.random() * 2 - 1) - lp) * (0.6 - 0.45 * t); d[i] = lp * Math.pow(1 - t, 2.2) * (i < 400 ? i / 400 : 1); }
    return buf;
  }
  async load(progress) {
    const jobs = [];
    for (const [inst, [lo, hi]] of Object.entries(this.cfg.ranges)) {
      const bank = { notes: new Map(), level: 0.1 }; this.banks.set(inst, bank);
      for (let m = lo; m <= hi; m += STRIDE) jobs.push([inst, m, bank]);
    }
    let done = 0;
    await Promise.all(jobs.map(async ([inst, m, bank]) => {
      for (const base of ['samples/' + inst, `${REMOTE}/${inst}-mp3`]) {
        try {
          const r = await fetch(`${base}/${fileName(m)}.mp3`); if (!r.ok) continue;
          const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
          bank.notes.set(m, { buf, ...measure(buf) }); break;
        } catch (e) {}
      }
      progress?.(++done, jobs.length);
    }));
    // level every instrument to the same peak loudness, so the balance is set by roleDb and note loudness alone
    for (const bank of this.banks.values()) {
      const pk = [...bank.notes.values()].map(n => n.peak).sort((a, b) => a - b);
      bank.level = pk.length ? pk[pk.length >> 1] : 0.1;
    }
    this.missing = [...this.banks].filter(([, b]) => !b.notes.size).map(([k]) => k);
  }
  now() { const c = this.ctx; return c.currentTime - (c.outputLatency || c.baseLatency || 0); }   // what is being heard now
  pan(x, y) {
    const R = this.cfg.room; let u = Math.max(0, Math.min(1, x / R.len)), w = Math.max(0, Math.min(1, y / R.wid));
    if (this.flipx) u = 1 - u; if (this.flipy) w = 1 - w;
    const h = Math.PI / 2;
    if (this.quad) return [Math.cos(u * h) * Math.cos(w * h), Math.cos(u * h) * Math.sin(w * h), Math.sin(u * h) * Math.cos(w * h), Math.sin(u * h) * Math.sin(w * h)];
    const p = 0.12 + 0.76 * u; return [Math.cos(p * h), Math.sin(p * h)];   // two speakers: the room's length runs left to right
  }
  // plays one event and writes onto it how long it will be audible (e.ring) and how fast it dies away (e.half)
  play(e) {
    const c = this.ctx, bank = this.banks.get(e.inst);
    e.ring = e.sus ? e.sus + (e.rel || 0.3) : 1; e.half = 0.4;
    if (!bank?.notes.size) return false;
    let key = null, bd = 1e9; for (const k of bank.notes.keys()) { const d = Math.abs(k - e.midi); if (d < bd) { bd = d; key = k; } }
    const smp = bank.notes.get(key), rate = Math.pow(2, (e.midi - key) / 12), t = Math.max(e.t, c.currentTime);
    const g = this.cfg.master * (0.1 / bank.level) * db(this.cfg.roleDb[e.role] || 0) * Math.pow(e.vel, 1.5);
    const s = c.createBufferSource(); s.buffer = smp.buf; s.playbackRate.value = rate;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.value = e.bright || 1200 * Math.pow(2, e.vel * 3.6);
    const amp = c.createGain();
    s.connect(lp).connect(amp);
    this.pan(e.x, e.y).forEach((w, ch) => { if (w < 0.01) return; const pg = c.createGain(); pg.gain.value = w; amp.connect(pg).connect(this.bus[ch]); });
    if (!e.sus) {   // struck or plucked: the whole sample, never cut off
      amp.gain.value = g; s.start(t);
      e.ring = smp.ring / rate; e.half = smp.half / rate;
    } else {
      const total = e.sus + e.rel, avail = smp.buf.duration / rate;
      if (total > avail - 0.15) { s.loop = true; s.loopStart = smp.buf.duration * 0.3; s.loopEnd = smp.buf.duration * 0.8; }
      amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(g, t + e.att);
      amp.gain.setValueAtTime(g, t + Math.max(e.att, e.sus)); amp.gain.linearRampToValueAtTime(0, t + Math.max(e.att, e.sus) + e.rel);
      s.start(t, 0.02); s.stop(t + total + 0.1);
      this.live.set(e.id, { amp, s, end: t + total });
      s.onended = () => this.live.delete(e.id);
    }
    return true;
  }
  cut(id, t) {
    const v = this.live.get(id); if (!v) return;
    t = Math.max(t, this.ctx.currentTime);
    if (v.amp.gain.cancelAndHoldAtTime) v.amp.gain.cancelAndHoldAtTime(t); else v.amp.gain.cancelScheduledValues(t);
    v.amp.gain.setTargetAtTime(0, t, 0.04);
    try { v.s.stop(t + 0.3); } catch (e) {}
  }
}
