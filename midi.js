// Web MIDI output -> IAC Driver -> Logic Pro (or any DAW / hardware synth).
// Tracks every sounding note so nothing can get stuck, and offers MidiVoice,
// a drop-in for the synth Voice in index.html (same on/move/off/shape interface).

export const MIDI_CHANNELS = { Right: 1, Left: 2, tap: 3 }; // one Logic track per channel
export const VELOCITY = 100;
export const PREFERRED_OUTPUT = 'IAC';   // auto-select the first output whose name contains this
const CC_INTERVAL_MS = 30;               // per-voice throttle for continuous controllers

// continuous hand dimensions (0..1, pan -1..1) -> controllers. Edit to taste per instrument.
const CC_MAP = {
  bright:  [{ cc: 74, lo: 0, hi: 127 }, { cc: 11, lo: 40, hi: 127 }], // filter cutoff + expression
  space:   [{ cc: 91, lo: 0, hi: 127 }],                              // reverb send
  shimmer: [{ cc: 1, lo: 0, hi: 127 }],                               // mod wheel (vibrato / dynamics)
  pan:     [{ cc: 10, lo: 0, hi: 127 }],
};

export const midi = {
  access: null,
  output: null,
  active: new Map(),   // "ch:note" -> { ch, note }  every note turned on and not yet off
  status: 'MIDI: off',
  level: 'off',        // off | ok | warn | err
  last: '',            // most recent message, for the HUD
  sent: 0,
};

const clamp7 = v => Math.max(0, Math.min(127, Math.round(v)));
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = n => NAMES[n % 12] + (Math.floor(n / 12) - 1); // 60 = C4, as Logic names it

let onStatus = () => {};
function setStatus(text, level) { midi.status = text; midi.level = level; onStatus(text, level); }

function send(bytes, desc) {
  if (!midi.output) return false;
  try { midi.output.send(bytes); } catch (e) { console.error('MIDI send failed', bytes, e); return false; }
  midi.sent++;
  if (desc) midi.last = desc;
  return true;
}

export function noteOn(ch, note, vel = VELOCITY) {
  note = clamp7(note);
  const key = `${ch}:${note}`;
  if (midi.active.has(key)) noteOff(ch, note);   // keep on/off strictly paired
  midi.active.set(key, { ch, note });
  send([0x90 | (ch - 1), note, Math.max(1, clamp7(vel))], `ch${ch} on  ${noteName(note)}`);
}

export function noteOff(ch, note) {
  note = clamp7(note);
  midi.active.delete(`${ch}:${note}`);
  send([0x80 | (ch - 1), note, 0], `ch${ch} off ${noteName(note)}`);
}

export function controlChange(ch, cc, value) {
  send([0xB0 | (ch - 1), cc, clamp7(value)]);
}

export function releaseActiveNotes() {
  for (const { ch, note } of [...midi.active.values()]) noteOff(ch, note);
}

// Tracked note-offs, then CC123 All Notes Off on all 16 channels.
export function panic(reason = 'panic') {
  releaseActiveNotes();
  for (let ch = 1; ch <= 16; ch++) controlChange(ch, 123, 0);
  midi.last = `PANIC (${reason})`;
}

// Same interface as the synth Voice, so a hand can drive either or both.
export class MidiVoice {
  constructor(ch) { this.ch = ch; this.note = null; this.cc = {}; this.lastCC = -Infinity; }
  on(m, vel = VELOCITY) { m = Math.round(m); if (this.held()) noteOff(this.ch, this.note); this.note = m; noteOn(this.ch, m, vel); } // MIDI has no quarter-tones
  held() { return this.note != null && midi.active.has(`${this.ch}:${this.note}`); }
  move(m) {
    m = Math.round(m);
    if (m === this.note) return;
    const old = this.note; this.note = m;
    noteOn(this.ch, m); if (old != null) noteOff(this.ch, old); // new note first so legato patches glide
  }
  off() { if (this.held()) noteOff(this.ch, this.note); this.note = null; }
  shape(dims) {
    const now = performance.now();
    if (now - this.lastCC < CC_INTERVAL_MS) return;
    this.lastCC = now;
    for (const [dim, targets] of Object.entries(CC_MAP)) {
      const x = dim === 'pan' ? (dims.pan + 1) / 2 : dims[dim];
      if (x == null) continue;
      for (const { cc, lo, hi } of targets) {
        const v = clamp7(lo + Math.max(0, Math.min(1, x)) * (hi - lo));
        if (this.cc[cc] === v) continue;
        this.cc[cc] = v; controlChange(this.ch, cc, v);
      }
    }
  }
  applySound() {}
}

function setOutput(out) {
  if (midi.output && midi.output !== out) panic('output changed'); // silence the old port first
  midi.output = out;
  if (!out) return;
  const isPref = out.name.toLowerCase().includes(PREFERRED_OUTPUT.toLowerCase());
  setStatus(`MIDI → ${out.name}`, isPref ? 'ok' : 'warn');
}

function refreshOutputs(select) {
  const outputs = [...midi.access.outputs.values()].filter(o => o.state !== 'disconnected');
  const prevId = midi.output?.id;
  if (select) select.innerHTML = '';
  if (!outputs.length) {
    if (select) { select.disabled = true; select.add(new Option('(no MIDI outputs)', '')); }
    setOutput(null);
    setStatus('MIDI: no outputs. Audio MIDI Setup > Window > Show MIDI Studio > IAC Driver > "Device is online"', 'err');
    return;
  }
  if (select) { select.disabled = false; for (const o of outputs) select.add(new Option(o.name, o.id)); }
  const pref = PREFERRED_OUTPUT.toLowerCase();
  const chosen = outputs.find(o => o.id === prevId)
    ?? outputs.find(o => o.name.toLowerCase().includes(pref))
    ?? outputs[0];
  if (select) select.value = chosen.id;
  setOutput(chosen);
}

// select: optional <select> to list outputs in. status(text, level) is called on every change.
export async function initMidi({ select = null, status = () => {} } = {}) {
  onStatus = status;
  if (midi.access) return true;
  if (!navigator.requestMIDIAccess) { setStatus('MIDI: not supported here (use Chrome)', 'err'); return false; }
  setStatus('MIDI: requesting access…', 'warn');
  try { midi.access = await navigator.requestMIDIAccess({ sysex: false }); }
  catch (e) { console.error(e); setStatus('MIDI: access denied (allow it in the address bar, then reload)', 'err'); return false; }
  midi.access.onstatechange = e => { if (e.port.type === 'output') refreshOutputs(select); };
  select?.addEventListener('change', e => { setOutput(midi.access.outputs.get(e.target.value) ?? null); e.target.blur(); });
  refreshOutputs(select);
  return true;
}
