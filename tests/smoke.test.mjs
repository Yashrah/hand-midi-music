// node tests/smoke.test.mjs  -- loads midi.js and the page script against stub DOM / Web MIDI / Web Audio
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Stub DOM + Web MIDI, then load midi.js and the page's module script.
const sent = [];
const out = { id: 'iac1', name: 'IAC Driver Bus 1', state: 'connected', send: b => sent.push([...b]) };
const other = { id: 'x', name: 'Some Synth', state: 'connected', send: b => sent.push([...b]) };
const access = { outputs: new Map([['x', other], ['iac1', out]]), onstatechange: null };
Object.defineProperty(globalThis, "navigator", { value: { requestMIDIAccess: async () => access, mediaDevices: {}, wakeLock: null }, configurable: true });
globalThis.performance ??= { now: () => Date.now() };
globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value; } };
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// --- midi.js alone ---
const M = await import('../midi.js');
const el = () => { const e = { opts: [], classList: { toggle(){}, add(){}, remove(){} }, style: {}, listeners: {},
  add(o){ this.opts.push(o); }, set innerHTML(v){ this.opts = []; }, addEventListener(t,f){ this.listeners[t]=f; }, blur(){} }; return e; };
const sel = el();
assert(await M.initMidi({ select: sel }), 'initMidi resolves');
assert(M.midi.output === out, 'IAC auto-selected over other output');
assert(sel.value === 'iac1' && sel.opts.length === 2, 'select lists 2 outputs, IAC chosen');
const v = new M.MidiVoice(1);
v.on(60); v.move(62); v.off();
assert(JSON.stringify(sent) === JSON.stringify([[0x90,60,100],[0x90,62,100],[0x80,60,0],[0x80,62,0]]), 'MidiVoice on/move/off bytes: new note before old off');
assert(M.midi.active.size === 0, 'no held notes after off');
sent.length = 0;
v.shape({ bright: 1, space: 0, shimmer: 0.5, pan: 0 }); console.log('   shape sent:', JSON.stringify(sent));
assert(sent.some(b => b[0]===0xB0 && b[1]===74 && b[2]===127) && sent.some(b => b[1]===11 && b[2]===127) && sent.some(b => b[1]===10 && b[2]===64), 'shape -> CC74/CC11/CC10');
const n0 = sent.length; v.shape({ bright: 1, space: 0, shimmer: 0.5, pan: 0 });
assert(sent.length === n0, 'unchanged dims / throttle sends nothing');
sent.length = 0; v.on(64); M.panic('test');
assert(sent[1][0] === 0x80 && sent[1][1] === 64 && sent.filter(b => (b[0]&0xF0)===0xB0 && b[1]===123).length === 16, 'panic: note-off then 16x CC123');
sent.length = 0; v.on(65); sel.listeners.change({ target: { value: 'x', blur(){} } }); console.log('   change sent:', JSON.stringify(sent.slice(0,3)), M.midi.output?.name);
assert(sent[1][0] === 0x80 && sent[1][1] === 65 && M.midi.output === other, 'changing output panics the old port first');
access.outputs.delete('x'); access.outputs.delete('iac1'); access.onstatechange({ port: { type: 'output' } });
assert(M.midi.level === 'err' && M.midi.output === null && sel.disabled, 'no outputs -> err status, select disabled');
access.outputs.set('iac1', out); access.onstatechange({ port: { type: 'output' } });
assert(M.midi.output === out, 'hot-plug: IAC re-selected');

// --- page module script: load-time errors + MultiVoice routing ---

let src = fs.readFileSync(ROOT + 'index.html', 'utf8');
src = src.slice(src.indexOf('<script type="module">') + 23, src.indexOf('</script>'));
src = src.replace(/from '\.\/(\w+)\.js'/g, `from '${ROOT}$1.js'`);
src += `\nexport const __t = { MultiVoice, Voice, hands, setOutput, OUTPUTS, start, initAudio, processResults, allOff, get tapVoice() { return tapVoice; }, get outIdx() { return outIdx; }, applyProfile, setStyle, STYLES, conductor, ALL_PROFILES, get profile() { return profile; }, get techno() { return techno; } };`;
const PAGE = path.join(os.tmpdir(), 'node-hackathon-page.mjs');
fs.writeFileSync(PAGE, src);
const els = {};
const mk = id => els[id] ??= { ...el(), id, textContent: '', width: 0, height: 0, dataset: {}, disabled: false,
  getContext: k => k === '2d' ? { setTransform(){}, clearRect(){}, beginPath(){}, arc(){}, fill(){}, stroke(){}, fillText(){}, moveTo(){}, lineTo(){}, save(){}, restore(){} } : null, play: async () => {}, querySelectorAll: () => [] };
globalThis.document = { getElementById: mk, addEventListener(){}, querySelectorAll: () => [], hidden: false };
globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
globalThis.location = { search: '?out=both', origin: 'http://x', pathname: '/' }; globalThis.history = { replaceState(){} };
globalThis.requestAnimationFrame = () => 0; globalThis.fetch = async () => ({ ok: false }); globalThis.setTimeout = (f) => 0; globalThis.clearInterval = () => {}; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => 0; globalThis.devicePixelRatio = 1;
// minimal AudioContext so Voice can be built
const node = () => ({ connect(){}, start(){}, stop(){}, playbackRate: param(), gain: param(), frequency: param(), Q: param(), detune: param(), pan: param(), type: '', buffer: null, delayTime: param(), getByteTimeDomainData(){} });
function param() { return { value: 0, setTargetAtTime(){}, cancelScheduledValues(){}, setValueAtTime(){}, linearRampToValueAtTime(){}, exponentialRampToValueAtTime(){} }; }
globalThis.AudioContext = class { constructor(){ this.currentTime = 0; this.state = 'running'; this.sampleRate = 48000; this.destination = node(); }
  resume = async () => {}; createGain = node; createOscillator = node; createBiquadFilter = node; createDynamicsCompressor = node; createAnalyser = node;
  createConvolver = node; createDelay = node; createStereoPanner = node; createWaveShaper = node; createBuffer = (c, n) => ({ getChannelData: () => new Float32Array(n) }); createBufferSource = node; decodeAudioData = async () => ({}); };
const P = await import(PAGE);
assert(P.__t.outIdx === 2, '?out=both honoured');
P.__t.initAudio();
const { MultiVoice, Voice, hands } = P.__t;
const mv = new MultiVoice(new Voice(), new M.MidiVoice(1));
hands.Right.voice = mv;
sent.length = 0; mv.on(60);
assert(sent.length === 1 && sent[0][1] === 60, 'Both: MIDI note-on sent alongside synth');
P.__t.setOutput(0);           // Synth only
assert(sent.at(-1)[0] === 0x80 && sent.at(-1)[1] === 60, 'switch to Synth: held MIDI note released');
P.__t.setOutput(1);           // MIDI only, mid-note
assert(sent.at(-1)[0] === 0x90 && sent.at(-1)[1] === 60, 'switch to MIDI: held note re-sent on MIDI');
assert(els.outBtn.textContent === 'Out: MIDI', 'Out button label updates');
sent.length = 0; hands.Right.down = true; P.__t.allOff('Esc');
assert(hands.Right.down === false && sent[0][1] === 60 && sent.filter(b => b[1] === 123).length === 16, 'Esc: hands released, note-off, CC123 x16');

// --- profiles / orchestra / techno ---
P.__t.setOutput(2);
const T = P.__t, ti = T.ALL_PROFILES.findIndex(p => p.id === 'takemitsu');
T.applyProfile(ti, true);
assert(T.profile.id === 'takemitsu' && els.profBtn.textContent === 'Mode: Takemitsu' && els.scaleBtn.textContent === 'Scale: Octatonic', 'applyProfile sets mode, scales');
const R = hands.Right.voice;
assert(R && R.constructor.name === 'HandPlayer' && R.instrument === 'flute', 'Right hand is a HandPlayer on flute');
sent.length = 0; R.on(62);
const ons = sent.filter(b => (b[0] & 0xF0) === 0x90).map(b => [(b[0] & 0xF) + 1, b[1]]);
assert(ons.some(([c, n]) => c === 6 && n === 62), 'lead note-on on flute channel 6');
assert(ons.some(([c, n]) => n === 57) && ons.some(([c, n]) => n === 52) && ons.some(([c, n]) => n === 64), 'quartal harmony 57/52/64 sent');
assert(ons.some(([c]) => c === 2) && ons.some(([c]) => c === 15), 'harmony on string_ensemble ch2 and harp ch15');
sent.length = 0; R.move(64);
assert(sent.filter(b => (b[0]&0xF0)===0x90 && b[1]===64 && (b[0]&0xF)===5).length === 1 && sent.some(b => (b[0]&0xF0)===0x80 && b[1]===62), 'move: new lead on, old off');
const g = { pinchEdge: { index: 0, middle: 1, ring: 0, pinky: 0 }, pinch: { index: false }, fistEdge: 0, fist: false, wave: 0, beat: 0, bpm: 0 };
sent.length = 0; R.gesture(g, 0.5);
assert(R.instrument === 'celesta' && R.leadMidi.ch === 16 && sent.some(b => b[0] === 0x9F && b[1] === 64), 'thumb-middle pinch: next instrument, mid-note moves to celesta ch16');
g.pinchEdge.middle = 0; g.pinchEdge.pinky = 1; R.gesture(g, 0.5);
assert(R.octave === 12 && sent.some(b => b[0] === 0x9F && b[1] === 76), 'thumb-pinky: octave up re-sent');
g.pinchEdge.pinky = 0; g.fistEdge = 1; sent.length = 0; R.gesture(g, 0.5);
assert(R.m === null && M.midi.active.size === 0, 'fist: everything off, no held notes');
T.applyProfile(T.ALL_PROFILES.findIndex(p => p.id === 'dvorak'), true);
sent.length = 0; hands.Right.voice.on(64); // E4 in C pentatonic: triadic -> C4(60), A3(57)?, stepping down scale tones
const dv = sent.filter(b => (b[0]&0xF0)===0x90).map(b => b[1]);
assert(dv.includes(64) && dv.includes(60) && dv.includes(55), `triadic harmony under E4 -> includes 60 and 55 (got ${dv})`);
const te = T.ALL_PROFILES.findIndex(p => p.id === 'techno');
T.applyProfile(te, true);
assert(T.techno && T.techno.running && hands.Left.voice.constructor.name === 'TechnoPlayer', 'techno: engine running, TechnoPlayers');
sent.length = 0; hands.Right.voice.on(45);
assert(sent.filter(b => b[0] === 0x9B).length === 4, 'techno stab: 4 notes on ch12');
hands.Left.voice.gesture({ ...g, fistEdge: 0, fist: true, wave: 0.5 }, 0.8);
assert(T.techno.drop === true && T.techno.hatDensity === 0.8, 'techno left fist: drop; height -> hat density');
T.applyProfile(0, true);
assert(hands.Right.voice.constructor.name === 'MultiVoice' && !T.techno.running, 'back to Synth: MultiVoice, techno stopped');
console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');

// --- quarter-tones (Egyptian mode) must not strand MIDI notes ---
{
  const T = P.__t; P.__t.setOutput(2);
  T.applyProfile(T.ALL_PROFILES.findIndex(p => p.id === 'egypt'), true);
  const R = hands.Right.voice; sent.length = 0;
  const before = M.midi.active.size; // techno one-shots from earlier are still 'held' because the stub clock never fires
  R.on(51.5); R.move(53); R.off();
  const on = sent.filter(b => (b[0] & 0xF0) === 0x90).length, off = sent.filter(b => (b[0] & 0xF0) === 0x80).length;
  assert(on === off && on >= 2 && M.midi.active.size === before, `quarter-tone note: ${on} note-ons, ${off} note-offs, none held`);
  assert(sent.every(b => Number.isInteger(b[1])), 'MIDI bytes are whole numbers');
  T.applyProfile(0, true);
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');
}

// --- body mode: dancers (body.js) play the same voices through processResults ---
{
  const { BodyTracker, bodyHands, stickFigure } = await import('../body.js');
  const T = P.__t, tr = new BodyTracker(), arm = t => 1.9 + 0.7 * Math.sin(t * Math.PI);
  T.applyProfile(T.ALL_PROFILES.findIndex(p => p.id === 'takemitsu'), true);
  const play = (sec, pose, t0) => { for (let i = 0; i < sec * 30; i++) { const t = t0 + i / 30; T.processResults(bodyHands(tr.update([pose(t)], Math.round(t * 1000), 16 / 9), 1280 / 720), 1280, 720); } };
  play(1, t => stickFigure({ S: 0.4, r: arm(t) }), 0);
  assert(hands.Right.down && !hands.Left.down, 'dancer sweeping the right arm: Right voice sounds, Left stays silent');
  assert(hands.Right.body?.length === 16 && hands.Right.bones?.length === 8 && hands.Left.bones?.length === 4 && hands.Right.girth > 100, 'the dancer reaches the picture: body on the Right voice, left arm and leg on the Left');
  assert(hands.Right.voice.instrument === 'flute', 'far from the camera: first instrument of the list (flute)');
  play(1, t => stickFigure({ S: 0.8, r: arm(t) }), 1);
  assert(hands.Right.voice.instrument === 'violin' && hands.Left.voice.instrument === 'clarinet', 'close to the camera: third instrument on both voices (violin, clarinet)');
  assert(hands.Right.dims.space < 0.4, `close up is drier (space ${hands.Right.dims.space.toFixed(2)})`);
  play(1.5, () => stickFigure({ S: 0.8, r: arm(2) }), 2);
  assert(!hands.Right.down, 'standing still: the note is released');
  T.processResults({ landmarks: [], handedness: [] }, 640, 480);
  T.applyProfile(0, true);
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');
}

// --- play styles, end to end: synthetic hands through processResults on a fake clock ---
{
  const T = P.__t; let clock = 1e6; performance.now = () => clock;
  // a hand in screen px (wrist at cx,cy; palm 100 px), converted to un-mirrored normalised camera coords
  const hand = (cx, cy, ext = 190) => {
    const p = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
    p[9] = { x: cx, y: cy - 100 }; p[5] = { x: cx - 30, y: cy - 95 }; p[17] = { x: cx + 30, y: cy - 90 };
    p[8] = { x: cx - 30, y: cy - ext }; p[12] = { x: cx, y: cy - ext }; p[16] = { x: cx + 20, y: cy - ext }; p[20] = { x: cx + 40, y: cy - ext + 10 };
    p[4] = { x: cx - 80, y: cy - 60 };
    return p.map(q => ({ x: 1 - q.x / 1280, y: q.y / 720 }));
  };
  const feed = (frames, right, left) => { for (let i = 0; i < frames; i++) { clock += 16.7;
    const lm = [right(i)], hd = [[{ categoryName: 'Left' }]]; if (left) { lm.push(left(i)); hd.push([{ categoryName: 'Right' }]); }
    T.processResults({ landmarks: lm, handedness: hd }, 1280, 720); } };
  const style = id => T.setStyle(T.STYLES.findIndex(s => s.id === id), true);
  const ons = ch => sent.filter(b => b[0] === (0x90 | (ch - 1))).length, offs = ch => sent.filter(b => b[0] === (0x80 | (ch - 1))).length;
  const beatY = i => 450 + 60 * Math.sin(i / 60 * 2 * Math.PI * 2);   // 120 bpm
  T.setOutput(2); T.applyProfile(T.ALL_PROFILES.findIndex(p => p.id === 'dvorak'), true);   // right lead = violin ch1, left = cello ch4

  style('open'); sent.length = 0;
  feed(10, () => hand(900, 450));
  assert(hands.Right.down && ons(1) === 1, 'open hand: an open hand starts a note without a pinch');
  feed(10, () => hand(900, 450, 100));
  assert(!hands.Right.down && offs(1) === 1, 'open hand: a fist stops it');

  style('strike'); sent.length = 0;
  feed(180, i => hand(900, beatY(i)));
  assert(ons(1) >= 4 && ons(1) <= 7, `strike: ${ons(1)} notes from 3 s of beating at 120 bpm`);
  feed(60, () => hand(900, 450));
  assert(!hands.Right.down && ons(1) === offs(1), 'strike: holding still ends the note, every note-on has its note-off');

  style('conduct'); sent.length = 0;
  feed(180, i => hand(900, beatY(i)));
  assert(ons(1) >= 4 && ons(4) === 0 && Math.abs(60000 / T.conductor.interval - 120) < 15, `conduct: ${ons(1)} melody steps, no bass yet, tempo ${(60000 / T.conductor.interval).toFixed(0)} bpm`);
  feed(180, i => hand(900, beatY(i)), () => hand(300, 400));
  assert(ons(4) >= 3, `conduct: an open left hand brings in the bass (${ons(4)} notes on the cello channel)`);
  feed(30, i => hand(900, beatY(i)), () => hand(300, 400, 100));
  assert(!hands.Left.down, 'conduct: a left fist cuts the bass off');
  feed(200, () => hand(900, 450));
  assert(!hands.Right.down && ons(1) === offs(1), 'conduct: stop beating and the music stops');
  style('pinch'); T.applyProfile(0, true);
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');
}
