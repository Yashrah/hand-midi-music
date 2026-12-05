// One HandPlayer per hand: a lead section, a harmonizer that fills chord tones on other sections,
// a MIDI mirror of everything (one channel per section), and a layer that reacts to hand waving.
// Same on / move / off / shape interface as the synth Voice in index.html, plus gesture() and setProfile().

import { SectionVoice, sampler, loadInstrument } from './sampler.js';
import { MidiVoice } from './midi.js';
import { channelFor, harmonize } from './profiles.js';

const HARMONY_POOL = 4;

export class WaveLayer { // noise swell ('breath' / 'riser') driven by how much the hand is waving
  constructor(out) {
    const c = sampler.ctx, n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.src = c.createBufferSource(); this.src.buffer = buf; this.src.loop = true;
    this.bp = c.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.Q.value = 2.5;
    this.amp = c.createGain(); this.amp.gain.value = 0;
    this.src.connect(this.bp); this.bp.connect(this.amp); this.amp.connect(out);
    if (sampler.send) { this.sendG = c.createGain(); this.sendG.gain.value = 0.6; this.amp.connect(this.sendG); this.sendG.connect(sampler.send); }
    this.src.start();
  }
  set(amount, height, kind) { // amount 0..1, height 0 (bottom) .. 1 (top)
    const t = sampler.ctx.currentTime;
    const hz = kind === 'riser' ? 200 * Math.pow(2, height * 5 + amount * 1.5) : 300 * Math.pow(2, height * 3.5);
    this.bp.frequency.setTargetAtTime(hz, t, 0.05);
    this.bp.Q.setTargetAtTime(kind === 'riser' ? 6 : 2, t, 0.1);
    this.amp.gain.setTargetAtTime(amount * (kind === 'riser' ? 0.5 : 0.22), t, amount > this.last ? 0.08 : 0.5);
    this.last = amount;
  }
  dispose() {
    const t = sampler.ctx.currentTime;
    this.amp.gain.cancelScheduledValues(t); this.amp.gain.setTargetAtTime(0, t, 0.05);
    try { this.src.stop(t + 0.5); } catch {}
  }
}

export class HandPlayer {
  // key: 'Left' | 'Right'. route(): { browser, midi }. scale(): { steps, root }
  constructor(key, { route, scale, profile }) {
    this.key = key; this.route = route; this.scale = scale;
    this.m = null; this.dims = null; this.octave = 0; this.harmonyOn = true; this.instIdx = 0; this.gain = 1;
    this.lead = null; this.leadMidi = null; this.harm = [];
    this.wave = new WaveLayer(sampler.out);
    this.tremLfo = null;
    this.setProfile(profile);
  }
  get instruments() { return this.profile.hands[this.key]; }
  get instrument() { return this.instruments[this.instIdx % this.instruments.length]; }

  setProfile(p) {
    const was = this.m; this.off();
    this.profile = p; this.instIdx = 0;
    const dyn = p.dyn;
    this.lead?.off(); this.lead = new SectionVoice(this.instrument, { attack: dyn.attack, release: dyn.release, gain: 0.9 });
    this.leadMidi = new MidiVoice(channelFor(this.instrument));
    this.harm = p.harmonySections.length ? Array.from({ length: HARMONY_POOL }, (_, i) => {
      const inst = p.harmonySections[i % p.harmonySections.length];
      return { voice: new SectionVoice(inst, { attack: dyn.swell ?? dyn.attack * 1.5, release: dyn.release * 1.3, gain: 0.7 }), midi: new MidiVoice(channelFor(inst)) };
    }) : [];
    for (const inst of this.instruments) loadInstrument(inst); // warm the cache so switching is instant
    if (was != null) this.on(was);
  }
  nextInstrument(step = 1) {
    this.instIdx = (this.instIdx + step + this.instruments.length) % this.instruments.length;
    this.lead.setInstrument(this.instrument);
    const ch = channelFor(this.instrument);
    if (this.leadMidi.ch !== ch) { this.leadMidi.off(); this.leadMidi = new MidiVoice(ch); if (this.m != null && this.route().midi) this.leadMidi.on(this.m + this.octave); }
  }
  chord(m) { const { steps, root } = this.scale(); return harmonize(this.profile.harmony, m, steps, root); }

  on(m) {
    this.m = m; const n = m + this.octave, r = this.route(), lvl = this.profile.dyn.level * this.gain;
    if (r.browser) this.lead.on(n, lvl);
    if (r.midi) this.leadMidi.on(n, 30 + 97 * Math.min(1, this.gain));
    if (this.harmonyOn) this.chord(n).forEach((c, i) => {
      const h = this.harm[i]; if (!h) return;
      if (r.browser) h.voice.on(c.note, lvl * this.profile.dyn.harmonyLevel * c.level);
      if (r.midi) h.midi.on(c.note);
    });
    if (this.dims) this.shape(this.dims);
  }
  move(m) {
    this.m = m; const n = m + this.octave, r = this.route();
    if (r.browser) this.lead.move(n);
    if (r.midi) this.leadMidi.move(n);
    if (this.harmonyOn) this.chord(n).forEach((c, i) => { const h = this.harm[i]; if (!h) return; if (r.browser) h.voice.move(c.note); if (r.midi) h.midi.move(c.note); });
  }
  off() {
    this.m = null;
    this.lead?.off(); this.leadMidi?.off();
    for (const h of this.harm) { h.voice.off(); h.midi.off(); }
  }
  shape(d) {
    this.dims = d;
    this.lead?.shape(d); this.leadMidi?.shape(d);
    for (const h of this.harm) { h.voice.shape({ ...d, bright: d.bright * 0.6 }); h.midi.shape(d); }
  }
  applySound() {}
  setGain(x) { this.gain = x; }   // loudness of the next note, 0..1 (strike and conduct styles)
  sync() { if (this.m != null) { const m = this.m; this.off(); this.on(m); } else this.off(); } // after an output switch
  idle() { this.wave.set(0, 0.5, 'breath'); }   // hand left the frame
  dispose() { this.off(); this.wave.dispose(); }
  // every note this hand is sounding, lead first, for the visuals: [{ inst, note }]
  sounding() {
    if (this.m == null) return [];
    const n = this.m + this.octave, out = [{ inst: this.instrument, note: n }];
    if (this.harmonyOn) this.chord(n).forEach((c, i) => { if (this.harm[i]) out.push({ inst: this.harm[i].voice.instrument, note: c.note }); });
    return out;
  }
  // which sections are sounding, for the visuals: [{ inst, level }]
  active() {
    if (this.m == null) return [];
    const a = [{ inst: this.instrument, level: 1 }];
    if (this.harmonyOn) for (const h of this.harm) if (h.voice.note != null) a.push({ inst: h.voice.instrument, level: 0.6 });
    return a;
  }

  // g: gesture state from gestures.js. y01: hand height, 0 bottom .. 1 top.
  gesture(g, y01) {
    if (g.pinchEdge.middle === 1) this.nextInstrument(1);
    if (g.pinchEdge.ring === 1) { this.harmonyOn = !this.harmonyOn; if (this.m != null) { const m = this.m; this.off(); this.on(m); } }
    if (g.pinchEdge.pinky === 1) { this.octave = this.octave === 0 ? 12 : this.octave === 12 ? -12 : 0; if (this.m != null) this.move(this.m); }
    if (g.fistEdge === 1) this.off();
    const kind = this.profile.wave.kind;
    if (kind === 'breath' || kind === 'riser' || kind === 'bells') this.wave.set(g.wave, y01, kind === 'riser' ? 'riser' : 'breath');
    if (kind === 'tremolo') { // waving shakes the lead's level like bowed tremolo
      const t = sampler.ctx.currentTime, a = this.lead.amp.gain;
      if (g.wave > 0.1 && this.m != null) a.setTargetAtTime(this.profile.dyn.level * 0.9 * (0.55 + 0.45 * Math.sin(t * (14 + g.wave * 20))), t, 0.01);
    }
    if (kind === 'bells' && g.wave > 0.3 && this.m != null && Math.random() < g.wave * 0.12) { // scatter bell tones from the chord
      const c = this.chord(this.m + this.octave), pick = c[Math.floor(Math.random() * c.length)], h = this.harm[Math.floor(Math.random() * this.harm.length)];
      if (pick && h) { h.voice.on(pick.note + 12, 0.3); setTimeout(() => h.voice.note === pick.note + 12 && h.voice.off(), 300); }
    }
  }
  status() { return `${this.instrument}${this.harmonyOn ? ' +harm' : ''}${this.octave ? (this.octave > 0 ? ' 8va' : ' 8vb') : ''}`; }
}
