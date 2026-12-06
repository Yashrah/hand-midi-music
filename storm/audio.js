// Placeholder sound, only so the events can be heard in the room: filtered noise for rain and wind, a noise burst
// for thunder. One mono chain per speaker. The per-speaker compressor follows StemMixer in ../stems.js: a Web Audio
// DynamicsCompressor carries two channels at most, so a 4-speaker path gets one compressor per channel.
export class StormAudio {
  // speakers: [{ x, y }] in room metres, in output channel order. metresPerMetre: sky distance per metre of floor.
  constructor(speakers, skyScale) {
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const want = speakers.length; this.quad = want >= 4 && ctx.destination.maxChannelCount >= 4;
    this.speakers = this.quad ? speakers.slice(0, 4) : [speakers[0], speakers[1]].map((s, i) => ({ x: (speakers[i].x + (speakers[i + 2]?.x ?? speakers[i].x)) / 2, y: s.y }));
    const n = this.speakers.length; this.skyScale = skyScale;
    ctx.destination.channelCount = n; ctx.destination.channelInterpretation = 'discrete';
    const out = ctx.createChannelMerger(n); out.connect(ctx.destination);
    const len = ctx.sampleRate * 4; this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ch = this.speakers.map((_, i) => {
      const bus = ctx.createGain(); bus.channelCount = 1; bus.channelCountMode = 'explicit';
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
      bus.connect(comp).connect(out, 0, i);
      const src = (type, freq, q) => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopStart = i * 0.37;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = 0;
        s.connect(f).connect(g).connect(bus); s.start(0, i * 0.37); return { f, g }; };
      return { bus, rain: src('highpass', 1800, 0.5), wind: src('bandpass', 320, 1.2) };
    });
  }
  resume() { return this.ctx.resume(); }
  // per-speaker rain and wind, each 0..1
  set(levels) {
    const t = this.ctx.currentTime;
    this.ch.forEach((c, i) => { const l = levels[i] || { rain: 0, wind: 0 };
      c.rain.g.gain.setTargetAtTime(0.35 * Math.min(1, l.rain), t, 0.2);
      c.wind.g.gain.setTargetAtTime(0.3 * Math.min(1, l.wind), t, 0.4); c.wind.f.frequency.setTargetAtTime(220 + 500 * Math.min(1, l.wind), t, 0.4); });
  }
  // a strike at (x, y) in room metres: each speaker gets the thunder later and duller the further away it is in the sky
  thunder(x, y, energy) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    return this.ch.map((c, i) => {
      const dist = Math.hypot(x - this.speakers[i].x, y - this.speakers[i].y) * this.skyScale, delay = dist / 343;
      const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(90, 1400 / (1 + dist / 400));
      const g = ctx.createGain(), peak = (0.5 + 0.8 * energy) / (1 + dist / 1500), dur = 1.5 + 2.5 * energy + dist / 800;
      g.gain.setValueAtTime(0, t0 + delay); g.gain.linearRampToValueAtTime(peak, t0 + delay + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + delay + dur);
      s.connect(f).connect(g).connect(c.bus); s.start(t0 + delay, Math.random() * 3); s.stop(t0 + delay + dur + 0.1);
      return delay;
    });
  }
}
