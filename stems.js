// Orchestrator tracks and audio. A track is a set of stems; each stem has a compass bearing around the
// conductor, a hue for the room view, a looped audio buffer and `env`: the stem's RMS envelope at 60 Hz,
// normalised across the track so the loudest stem peaks at 1. The room views pulse with env; the
// StemMixer plays everything sample-locked, panned to the room's speakers.

const clamp01 = v => Math.max(0, Math.min(1, v));

export async function loadTrack(name = 'builtin') {
  if (name !== 'builtin') return loadFiles(name);
  return builtin();
}
// RMS envelope of a buffer, one value per 1/60 s.
function envelope(buf) {
  const d = buf.getChannelData(0), n = Math.max(1, Math.floor(buf.sampleRate / 60)), env = new Float32Array(Math.ceil(d.length / n));
  for (let i = 0; i < env.length; i++) { let s = 0, c = 0; for (let j = i * n; j < Math.min(d.length, (i + 1) * n); j++, c++) s += d[j] * d[j]; env[i] = Math.sqrt(s / (c || 1)); }
  return env;
}
export const envAt = (stem, tt) => stem.env[Math.floor(((tt % stem.dur) + stem.dur) % stem.dur * 60) % stem.env.length];

async function loadFiles(name) {
  const meta = await (await fetch(`tracks/${name}/track.json`)).json();
  const octx = new OfflineAudioContext(1, 44100, 44100); // decode without a user gesture
  const stems = await Promise.all(meta.stems.map(async s => {
    const buf = await octx.decodeAudioData(await (await fetch(`tracks/${name}/${s.file}`)).arrayBuffer());
    return { id: s.id, hue: s.hue, bearing: s.bearing, buffer: buf, dur: buf.duration };
  }));
  const duration = Math.max(...stems.map(s => s.dur));
  stems.forEach(s => s.env = envelope(s.buffer));
  let peak = 0;
  for (const s of stems) for (let i = 0; i < s.env.length; i++) if (s.env[i] > peak) peak = s.env[i];
  peak ||= 1;
  stems.forEach(s => { for (let i = 0; i < s.env.length; i++) s.env[i] /= peak; });
  return { name: meta.name ?? name, bpm: meta.bpm, duration, stems };
}

// --- the builtin track: 8 bars, 124 bpm, Am-F-C-G. Rendered per stem so envelopes are exact, with a
// seeded PRNG for noise so every page in the room computes identical envelopes. ---
async function builtin() {
  const bpm = 124, beat = 60 / bpm, bar = beat * 4, dur = bar * 8, sr = 44100;
  // chord roots + triads (A2/C/E, F2/A/C, C3/E/G, G2/B/D) and arp notes one octave up
  const CH = [[110, 130.81, 164.81], [87.31, 110, 130.81], [130.81, 164.81, 196], [98, 123.47, 146.83]];
  const ARP = [[220, 261.63, 329.63, 261.63], [174.61, 220, 261.63, 220], [261.63, 329.63, 392, 329.63], [196, 246.94, 293.66, 246.94]];
  let seed = 20240;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const noise = len => { const b = new Float32Array(len); for (let i = 0; i < len; i++) b[i] = rnd() * 2 - 1; return b; };

  const stems = [];
  const render = async fn => {
    const ctx = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    fn(ctx);
    return ctx.startRendering();
  };
  const tone = (ctx, { t = 0, d = 0.2, f = 440, type = 'sawtooth', g = 0.2, cut = 4000, att = 0.005, det = 0, pan = 0 }) => {
    const o = ctx.createOscillator(), v = ctx.createGain(), fl = ctx.createBiquadFilter(), p = ctx.createStereoPanner();
    o.type = type; o.frequency.value = f; o.detune.value = det;
    fl.type = 'lowpass'; fl.frequency.value = cut; fl.Q.value = 0.7;
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + att); v.gain.setTargetAtTime(0, t + att, d / 3);
    o.connect(fl).connect(v).connect(p).connect(ctx.destination); p.pan.value = pan;
    o.start(t); o.stop(t + d * 2 + 0.1);
  };
  const hit = (ctx, { t = 0, d = 0.1, g = 0.4, cut = 8000, type = 'highpass', fq = 0, pan = 0 }) => {
    const s = ctx.createBufferSource(), v = ctx.createGain(), fl = ctx.createBiquadFilter(), p = ctx.createStereoPanner();
    s.buffer = ctx.createBuffer(1, Math.ceil(sr * (d + 0.05)), sr); s.buffer.getChannelData(0).set(noise(Math.ceil(sr * (d + 0.05))));
    fl.type = type; fl.frequency.value = cut; fl.Q.value = fq;
    v.gain.setValueAtTime(g, t); v.gain.setTargetAtTime(0, t, d / 4);
    s.connect(fl).connect(v).connect(p).connect(ctx.destination); p.pan.value = pan;
    s.start(t); s.stop(t + d + 0.05);
  };

  stems.push({ id: 'lead', bearing: 0, hue: 45, build: ctx => {
    for (let b = 0; b < 8; b++) { const ch = ARP[Math.floor(b / 2) % 4];
      for (let s = 0; s < 16; s++) tone(ctx, { t: b * bar + s * beat / 4, d: 0.11, f: ch[s % 4] * (s === 14 ? 2 : 1), type: 'square', g: s % 4 === 0 ? 0.16 : 0.11, cut: 2600, pan: 0.15 }); }
  }});
  stems.push({ id: 'pad', bearing: 90, hue: 200, build: ctx => {
    for (let c = 0; c < 4; c++) for (const det of [-6, 5]) for (const f of CH[c])
      tone(ctx, { t: c * 2 * bar, d: 2 * bar * 0.99, f, type: 'sawtooth', g: 0.05, cut: 900, att: 0.6, det, pan: det / 20 });
  }});
  stems.push({ id: 'bass', bearing: 180, hue: 285, build: ctx => {
    for (let b = 0; b < 8; b++) { const root = CH[Math.floor(b / 2) % 4][0] / 2;
      for (const s of [1.5, 3.5]) tone(ctx, { t: b * bar + s * beat / 2, d: 0.3, f: s === 3.5 ? root * 1.5 : root, type: 'sawtooth', g: 0.34, cut: 500, att: 0.008 }); }
  }});
  stems.push({ id: 'drums', bearing: 270, hue: 15, build: ctx => {
    for (let b = 0; b < 8; b++) for (let q = 0; q < 4; q++) {
      const t = b * bar + q * beat;
      // kick: a sine that drops two octaves in 40 ms
      const o = ctx.createOscillator(), v = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.05);
      v.gain.setValueAtTime(0.9, t); v.gain.setTargetAtTime(0, t + 0.02, 0.045);
      o.connect(v).connect(ctx.destination); o.start(t); o.stop(t + 0.25);
      hit(ctx, { t: t + beat / 2, d: 0.05, g: 0.12, cut: 7000 });                    // offbeat hat
      if (q === 1 || q === 3) hit(ctx, { t, d: 0.16, g: 0.3, cut: 1600, type: 'bandpass', fq: 1.2 }); // clap on 2 & 4
    }
  }});

  const duration = dur;
  for (const s of stems) {
    s.buffer = await render(s.build); delete s.build;
    s.dur = duration; s.env = envelope(s.buffer);
  }
  let peak = 0;
  for (const s of stems) for (let i = 0; i < s.env.length; i++) if (s.env[i] > peak) peak = s.env[i];
  peak ||= 1;
  stems.forEach(s => { for (let i = 0; i < s.env.length; i++) s.env[i] /= peak; });
  return { name: 'builtin', bpm, duration, stems };
}

// Plays a track's stems sample-locked. Levels arrive via setState({lv, br}); the hub clock via sync(tt).
// Panning: stereo, or quad when the destination has 4 channels (FL, FR, RL, RR). In quad each stem is
// summed to mono and gets a speaker of its own; with more stems than speakers, or an explicit list of
// speaker bearings, it is constant-power panned between the two nearest speakers.
export class StemMixer {
  constructor(ctx, track, { speakers = 'auto' } = {}) {
    this.ctx = ctx; this.track = track; this.started = false; this.t0 = 0; this.tt0 = 0; this.src = []; this.restarts = 0;
    this.quad = ctx.destination.maxChannelCount >= 4 && speakers !== 2;
    this.bearings = Array.isArray(speakers) ? speakers : [315, 45, 225, 135];
    const comp = () => { const c = ctx.createDynamicsCompressor();
      c.threshold.value = -18; c.knee.value = 18; c.ratio.value = 3; c.attack.value = 0.004; c.release.value = 0.2; return c; };
    let bus, solo = null;
    if (this.quad) {
      // a DynamicsCompressor carries two channels at most, so each speaker gets its own mono one
      ctx.destination.channelCount = 4; ctx.destination.channelInterpretation = 'discrete';
      const out = ctx.createChannelMerger(4); out.connect(ctx.destination);
      bus = [0, 1, 2, 3].map(ch => { const b = ctx.createGain(); b.channelCount = 1; b.channelCountMode = 'explicit'; b.connect(comp()).connect(out, 0, ch); return b; });
      if (!Array.isArray(speakers)) solo = this.soloSpeakers(track.stems);
    } else { bus = comp(); bus.connect(ctx.destination); }
    this.nodes = track.stems.map(st => {
      const g = ctx.createGain(); g.gain.value = 0;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 0.7; fl.frequency.value = 180 * 2 ** (0.6 * 6.8);
      const sum = ctx.createGain(); sum.channelCount = 1; sum.channelCountMode = 'explicit';
      g.connect(fl).connect(sum);
      if (this.quad) {
        const [a, b, f] = solo ? [solo.get(st), 0, 0] : this.panPair(st.bearing);
        [[a, Math.cos(f * Math.PI / 2)], [b, Math.sin(f * Math.PI / 2)]].forEach(([ch, w]) => { if (!w) return; const pg = ctx.createGain(); pg.gain.value = w; sum.connect(pg).connect(bus[ch]); });
      } else {
        const p = ctx.createStereoPanner(); p.pan.value = 0.8 * Math.sin(st.bearing * Math.PI / 180);
        sum.connect(p).connect(bus);
      }
      return { st, g, fl };
    });
  }
  // one whole speaker per stem (stem -> channel index) when there are enough speakers: the nearest free
  // one, a tie going to the speaker anticlockwise of the stem, so 0/90/180/270 land on FL/FR/RR/RL.
  soloSpeakers(stems) {
    if (stems.length > this.bearings.length) return null;
    const free = new Set(this.bearings.keys()), map = new Map();
    const turn = (from, to) => (((to - from) % 360) + 540) % 360 - 180; // signed, -180..180
    for (const st of [...stems].sort((x, y) => x.bearing - y.bearing)) {
      let best = -1, bd = Infinity;
      for (const i of free) { const d = turn(st.bearing, this.bearings[i]), c = Math.abs(d) - (d < 0 ? 0.01 : 0); if (c < bd) { bd = c; best = i; } }
      free.delete(best); map.set(st, best);
    }
    return map;
  }
  // two speakers (channel indices) bracketing the bearing; k = fraction toward the second
  panPair(bearing) {
    const sp = this.bearings.map((b, i) => [((b % 360) + 360) % 360, i]).sort((x, y) => x[0] - y[0]);
    const b = ((bearing % 360) + 360) % 360;
    for (let k = 0; k < sp.length; k++) {
      const [a, ia] = sp[k], [bb, ib] = sp[(k + 1) % sp.length];
      const span = k === sp.length - 1 ? 360 - a + bb : bb - a, off = k === sp.length - 1 ? (b - a + 360) % 360 : b - a;
      if (off >= 0 && off <= span) return [ia, ib, off / span];
    }
    return [sp[0][1], sp[0][1], 1];
  }
  start(tt) {
    const lead = 0.08, t = this.ctx.currentTime + lead, at = tt + lead; // the hub clock keeps running while the sources wait to start
    this.src = this.track.stems.map(st => { const s = this.ctx.createBufferSource(); s.buffer = st.buffer; s.loop = true; s.start(t, ((at % st.dur) + st.dur) % st.dur); return s; });
    this.nodes.forEach((n, i) => this.src[i].connect(n.g));
    this.t0 = t; this.tt0 = at; this.started = true;
  }
  // where the mix believes the track clock is, circular
  clock() { return this.started ? ((this.tt0 + this.ctx.currentTime - this.t0) % this.track.duration + this.track.duration) % this.track.duration : 0; }
  sync(tt) {
    if (!this.started) { this.start(tt); return; }
    let d = ((tt - this.clock()) % this.track.duration + this.track.duration * 1.5) % this.track.duration - this.track.duration / 2;
    if (Math.abs(d) > 0.12) { this.restarts++; this.src.forEach(s => { try { s.stop(); } catch {} }); this.start(tt); }
  }
  setState({ lv, br }) {
    const t = this.ctx.currentTime;
    this.nodes.forEach((n, i) => {
      n.g.gain.setTargetAtTime(Math.pow(clamp01(lv[i] ?? 0), 1.6), t, 0.05);
      n.fl.frequency.setTargetAtTime(180 * 2 ** (clamp01(br[i] ?? 0.6) * 6.8), t, 0.05);
    });
  }
  // offline: lay the whole take's levels and brightness onto the graph up front (OfflineAudioContext).
  // Sources start at context time 0 at the first packet's track offset, so the render lands exactly on it.
  schedule(frames) {
    if (!frames.length) return;
    const t00 = frames[0].T ?? 0, tt0 = frames[0].tt ?? 0;
    this.src = this.track.stems.map(st => { const s = this.ctx.createBufferSource(); s.buffer = st.buffer; s.loop = true;
      s.start(0, ((tt0 % st.dur) + st.dur) % st.dur); return s; });
    this.nodes.forEach((n, i) => this.src[i].connect(n.g));
    for (const f of frames) {
      const t = Math.max(0, (f.T ?? 0) - t00);
      this.nodes.forEach((n, i) => {
        n.g.gain.setTargetAtTime(Math.pow(clamp01(f.lv?.[i] ?? 0), 1.6), t, 0.05);
        n.fl.frequency.setTargetAtTime(180 * 2 ** (clamp01(f.br?.[i] ?? 0.6) * 6.8), t, 0.05);
      });
    }
    this.t0 = 0; this.tt0 = tt0; this.started = true;
  }
  stop() { this.src.forEach(s => { try { s.stop(); } catch {} }); this.started = false; }
}
