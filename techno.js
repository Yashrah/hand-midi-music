// Techno / DJ mode: a 16-step Web Audio clock with synthesized kick, hat, clap and bass, stab chords
// on pinch, a noise riser when you wave, a drop when you make a fist, tempo from conducting beats.
// Everything is mirrored to MIDI (drums ch10, bass ch11, stab ch12) for Logic.

import { sampler } from './sampler.js';
import { noteOn, noteOff, controlChange } from './midi.js';
import { WaveLayer } from './orchestra.js';

const DRUM_CH = 10, BASS_CH = 11, STAB_CH = 12;
const KICK = [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0];
const CLAP = [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0];
const HAT8 = [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0];
const BASS = [1,0,0,1, 0,0,1,0, 1,0,0,1, 0,1,0,0];

export class TechnoEngine {
  constructor(route) {
    this.route = route; this.bpm = 128; this.step = 0; this.next = 0; this.timer = null;
    this.cutoff = 0.4; this.hatDensity = 0.3; this.drop = false; this.bassNote = 33; this.running = false;
    this.waves = { Left: 0, Right: 0 }; this.height = 0.5; this.pulse = 0; // pulse: 1 on each kick, read by the visuals
    this.events = []; // { t: 'kick' | 'hat' | 'clap' | 'bass' | 'stab', note } since the last frame, drained by the visuals
    const c = sampler.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(sampler.out);
    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 6; this.filter.connect(this.master);
    this.drums = c.createGain(); this.drums.connect(this.master);
    this.riser = new WaveLayer(this.master);
    const n = c.sampleRate, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }
  start() { if (this.running) return; this.running = true; this.next = sampler.ctx.currentTime + 0.05; this.step = 0; this.timer = setInterval(() => this.tick(), 25); }
  stop() { this.running = false; clearInterval(this.timer); this.waves = { Left: 0, Right: 0 }; this.riser.set(0, 0.5, 'riser'); this.setDrop(false); this.master.gain.setTargetAtTime(0, sampler.ctx.currentTime, 0.05); setTimeout(() => { this.master.gain.value = 0.9; }, 400); }
  setTempo(bpm) { if (bpm >= 100 && bpm <= 160) this.bpm += (bpm - this.bpm) * 0.3; }
  midi(ch, note, dur, vel = 110) { if (!this.route().midi) return; noteOn(ch, note, vel); setTimeout(() => noteOff(ch, note), dur * 1000); }
  env(g, t, peak, dur) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + dur); }
  burst(t, hz, type, dur, peak) {
    const c = sampler.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = hz; s.connect(f); f.connect(g); g.connect(this.drums);
    this.env(g, t, peak, dur); s.start(t); s.stop(t + dur + 0.05);
  }
  kick(t) {
    const c = sampler.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(g); g.connect(this.drums); this.env(g, t, 1.0, 0.35); o.start(t); o.stop(t + 0.4);
    this.midi(DRUM_CH, 36, 0.1);
  }
  tick() {
    const c = sampler.ctx, spb = 60 / this.bpm / 4, browser = this.route().browser;
    while (this.next < c.currentTime + 0.1) {
      const t = this.next, s = this.step;
      if (KICK[s]) { this.pulse = 1; this.ev('kick'); if (browser) this.kick(t); else this.midi(DRUM_CH, 36, 0.1); }
      if (!this.drop) {
        const hat = HAT8[s] || (s % 2 === 1 && Math.random() < this.hatDensity) || (this.hatDensity > 0.8 && s % 2 === 0);
        if (hat) { this.ev('hat'); if (browser) this.burst(t, 7000, 'highpass', HAT8[s] ? 0.07 : 0.035, 0.25); this.midi(DRUM_CH, 42, 0.05, 80); }
        if (CLAP[s]) { this.ev('clap'); if (browser) { for (let i = 0; i < 3; i++) this.burst(t + i * 0.012, 1500, 'bandpass', 0.12, 0.35); } this.midi(DRUM_CH, 39, 0.1); }
        if (BASS[s]) { this.ev('bass', this.bassNote); this.bass(t, spb * 0.9); }
      }
      this.next += spb; this.step = (s + 1) % 16;
    }
    this.filter.frequency.setTargetAtTime(120 * Math.pow(2, this.cutoff * 6), c.currentTime, 0.03);
  }
  bass(t, dur) {
    if (this.route().browser) {
      const c = sampler.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = 440 * Math.pow(2, (this.bassNote - 69) / 12);
      o.connect(g); g.connect(this.filter); this.env(g, t, 0.5, dur); o.start(t); o.stop(t + dur + 0.05);
    }
    this.midi(BASS_CH, this.bassNote, dur);
  }
  ev(t, note) { if (this.events.length < 32) this.events.push({ t, note }); }
  stab(m) {
    this.ev('stab', m);
    const c = sampler.ctx, t = c.currentTime, notes = [m, m + 3, m + 7, m + 10];
    if (this.route().browser) for (const n of notes) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12); o.detune.value = Math.random() * 14 - 7;
      o.connect(g); g.connect(this.filter); this.env(g, t, 0.22, 0.45); o.start(t); o.stop(t + 0.5);
    }
    for (const n of notes) this.midi(STAB_CH, n, 0.3);
  }
  setDrop(on) {
    if (on === this.drop) return; this.drop = on;
    const t = sampler.ctx.currentTime;
    this.drums.gain.setTargetAtTime(on ? 0.6 : 1, t, 0.05);
    if (this.route().midi) controlChange(BASS_CH, 7, on ? 0 : 100);
  }
}

export class TechnoPlayer { // one per hand; Right = stabs + filter + tempo, Left = bass note + drop + hat density
  constructor(key, engine) { this.key = key; this.engine = engine; this.m = null; }
  on(m) { this.m = m; this.key === 'Right' ? this.engine.stab(m + 24) : this.engine.bassNote = m; }
  move(m) { if (m === this.m) return; this.on(m); }
  off() { this.m = null; }
  shape() {}
  applySound() {}
  sync() {}
  gesture(g, y01) {
    const e = this.engine;
    if (this.key === 'Right') { e.cutoff = y01; if (g.beat && !g.pinch.index && g.bpm) e.setTempo(g.bpm); }
    else { e.hatDensity = y01; e.setDrop(g.fist); }
    e.waves[this.key] = g.wave;
    e.riser.set(Math.max(e.waves.Left, e.waves.Right), y01, 'riser');
  }
  idle() { const e = this.engine; e.waves[this.key] = 0; e.riser.set(Math.max(e.waves.Left, e.waves.Right), 0.5, 'riser'); if (this.key === 'Left') e.setDrop(false); }
  dispose() { this.idle(); }
  active() { return []; }
  status() { return this.key === 'Right' ? `stab · filter ${Math.round(this.engine.cutoff * 100)}% · ${Math.round(this.engine.bpm)} bpm` : `bass · hats ${Math.round(this.engine.hatDensity * 100)}%${this.engine.drop ? ' · DROP' : ''}`; }
}
