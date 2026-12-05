// Orchestral instruments in the browser: FluidR3_GM soundfont samples (MIT) streamed from
// gleitz.github.io, one MP3 per note. We load every 3rd semitone and pitch-shift the rest,
// so an instrument is ~30 small files instead of 88. SectionVoice has the same interface
// as the synth Voice in index.html (on / move / off / shape / applySound).

const BASE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM';
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const STRIDE = 3;
const SKIP = 0.02; // bowed and blown samples start with ~20-40 ms of quiet bow / breath noise; start just inside it
// these die away on their own; looping them would repeat the pluck
const PLUCKED = new Set(['orchestral_harp', 'celesta', 'acoustic_guitar_nylon', 'dulcimer', 'timpani', 'koto', 'sitar', 'pizzicato_strings']);
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
export const fileName = m => FLAT[m % 12] + (Math.floor(m / 12) - 1); // 60 -> C4, 61 -> Db4

export const sampler = { ctx: null, out: null, send: null, banks: new Map(), loading: new Set() };

export function initSampler(ctx, out, send) { sampler.ctx = ctx; sampler.out = out; sampler.send = send; }

// instrument: GM name as in names.json (e.g. 'violin', 'french_horn'). range: [lo, hi] midi.
export async function loadInstrument(instrument, range = [36, 96]) {
  const key = instrument;
  if (sampler.banks.has(key)) return sampler.banks.get(key);
  const bank = { buffers: new Map(), ready: false, range };
  sampler.banks.set(key, bank);
  sampler.loading.add(key);
  const wanted = [];
  for (let m = range[0]; m <= range[1]; m += STRIDE) wanted.push(m);
  await Promise.all(wanted.map(async m => {
    try {
      const r = await fetch(`${BASE}/${instrument}-mp3/${fileName(m)}.mp3`);
      if (!r.ok) return;
      bank.buffers.set(m, await sampler.ctx.decodeAudioData(await r.arrayBuffer()));
    } catch (e) { console.warn('sample failed', instrument, m, e); }
  }));
  bank.ready = bank.buffers.size > 0;
  sampler.loading.delete(key);
  return bank;
}

function nearest(bank, m) {
  let best = null, bd = 1e9;
  for (const k of bank.buffers.keys()) { const d = Math.abs(k - m); if (d < bd) { bd = d; best = k; } }
  return best;
}

export class SectionVoice {
  // opts: { attack, release, gain, loop } seconds / 0..1
  constructor(instrument, opts = {}) {
    const c = sampler.ctx;
    this.instrument = instrument;
    this.o = { attack: 0.02, release: 0.4, gain: 0.8, ...opts };
    this.amp = c.createGain(); this.amp.gain.value = 0;
    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 8000; this.filter.Q.value = 0.5;
    this.pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
    this.sendG = c.createGain(); this.sendG.gain.value = 0.3;
    this.filter.connect(this.amp); this.amp.connect(this.pan);
    this.pan.connect(sampler.out); this.pan.connect(this.sendG);
    if (sampler.send) this.sendG.connect(sampler.send);
    this.src = null; this.note = null; this.level = 1;
    loadInstrument(instrument);
  }
  setInstrument(instrument) { this.instrument = instrument; loadInstrument(instrument); if (this.note != null) this.on(this.note, this.level); }
  _start(m) {
    const bank = sampler.banks.get(this.instrument);
    if (!bank?.ready) return false;
    const k = nearest(bank, m), c = sampler.ctx;
    if (this.src) { try { this.src.stop(c.currentTime + 0.05); } catch {} }
    const s = c.createBufferSource();
    s.buffer = bank.buffers.get(k);
    s.playbackRate.value = midiHz(m) / midiHz(k);
    s.loop = !PLUCKED.has(this.instrument); s.loopStart = Math.min(0.6, s.buffer.duration * 0.3); s.loopEnd = s.buffer.duration * 0.95;
    s.connect(this.filter); s.start(0, s.loop ? SKIP : 0);
    this.src = s; this.key = k;
    return true;
  }
  on(m, level = 1) {
    this.note = m; this.level = level;
    const t = sampler.ctx.currentTime;
    if (!this._start(m)) { loadInstrument(this.instrument).then(() => { if (this.note === m) this._start(m); }); }
    this.amp.gain.cancelScheduledValues(t); this.amp.gain.setTargetAtTime(this.o.gain * level, t, this.o.attack);
  }
  move(m) {
    if (m === this.note) return;
    this.note = m;
    const bank = sampler.banks.get(this.instrument);
    if (!bank?.ready || !this.src) return this.on(m, this.level);
    if (Math.abs(m - this.key) > STRIDE + 1) return this._start(m); // too far to bend cleanly, retrigger
    this.src.playbackRate.setTargetAtTime(midiHz(m) / midiHz(this.key), sampler.ctx.currentTime, 0.02);
  }
  off() {
    const t = sampler.ctx.currentTime, s = this.src;
    this.note = null;
    this.amp.gain.cancelScheduledValues(t); this.amp.gain.setTargetAtTime(0, t, this.o.release / 3);
    if (s) { try { s.stop(t + this.o.release + 0.5); } catch {} this.src = null; }
  }
  shape({ bright = 0.5, space = 0.5, pan = 0 }) {
    const t = sampler.ctx.currentTime, k = 0.05;
    this.filter.frequency.setTargetAtTime(600 * Math.pow(2, bright * 4), t, k);
    this.sendG.gain.setTargetAtTime(0.1 + space * 0.7, t, k);
    if (this.pan.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, k);
  }
  applySound() {}
}

export const loadingCount = () => sampler.loading.size;
