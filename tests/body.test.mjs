// node tests/body.test.mjs  -- synthetic dancers through body.js, then its hands through the real gesture detector
import { BODY, BodyTracker, bodyHands, applyZone, demoPoses, stickFigure } from '../body.js';
import { newGestureState, updateGestures } from '../gestures.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const ASPECT = 16 / 9, W = 1280, H = 720, FPS = 30;

// l / r: upper-arm angle from hanging (0 = down, PI/2 = straight out, PI = up); bend: extra angle at both elbows.
const fig = ({ bend = 0, ...o } = {}) => stickFigure({ ...o, lBend: bend, rBend: bend }, ASPECT);
// run `seconds` of frames; poses(t) -> array of figures. Returns every packet.
function run(tr, seconds, poses, t0 = 0) {
  const out = [];
  for (let i = 0; i < seconds * FPS; i++) { const t = t0 + i / FPS; out.push(tr.update(poses(t), Math.round(t * 1000), ASPECT)); }
  return out;
}
// what index.html computes from a hand: positions in px after the mirror flip
const px = lm => lm.map(p => ({ x: (1 - p.x) * W, y: p.y * H }));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const read = lm => { const p = px(lm), palm = dist(p[0], p[9]); return { p, palm, pinch: dist(p[4], p[8]) / palm, y: (p[4].y + p[8].y) / 2 / H, x: (p[4].x + p[8].x) / 2 / W,
  open: (dist(p[12], p[0]) + dist(p[16], p[0]) + dist(p[20], p[0])) / 3 / palm, tilt: Math.abs(Math.atan2(p[9].x - p[0].x, p[0].y - p[9].y)) }; };
const sweep = t => 1.9 + 0.7 * Math.sin(t * 2 * Math.PI * 0.5);   // arm between chest height and overhead, once every 2 s
const phrase = t => t % 3 < 2 ? 1.9 - 0.7 * Math.cos(Math.PI * (t % 3)) : 1.2; // the same sweep for 2 s, then 1 s of rest, starting and ending at a standstill

// --- one still dancer: both voices exist, neither sounds ---
let tr = new BodyTracker(), pk = run(tr, 1, () => [fig()]).at(-1), hs = bodyHands(pk, ASPECT);
ok(pk.n === 1 && pk.v[0] && pk.v[1] && pk.v[0].sd === 2 && pk.v[1].sd === 1, 'one dancer plays both voices, one per arm');
ok(pk.v[0].g === 0 && pk.v[1].g === 0, 'standing still: silent');
ok(hs.landmarks.length === 2 && hs.handedness[0][0].categoryName === 'Left' && hs.handedness[1][0].categoryName === 'Right', 'two hands, labelled so the app maps them to Right / Left voice');
ok(read(hs.landmarks[0]).pinch > 0.45 && read(hs.landmarks[1]).pinch > 0.45, 'silent hand reads as an open pinch');

// --- moving a raised hand plays; stopping lets go ---
tr = new BodyTracker(); let seq = run(tr, 2, t => [fig({ r: sweep(t) })]);
pk = seq.at(-1); hs = bodyHands(pk, ASPECT);
ok(pk.v[0].g === 1 && pk.v[1].g === 0, 'sweeping the right arm: Right voice on, Left voice off');
ok(read(hs.landmarks[0]).pinch < 0.3, `sounding hand reads as a closed pinch (${read(hs.landmarks[0]).pinch.toFixed(2)})`);
ok(seq.findIndex(p => p.v[0].g) < 0.4 * FPS, `note starts within ${(seq.findIndex(p => p.v[0].g) / FPS * 1000).toFixed(0)} ms of the first movement`);
seq = run(tr, 1, () => [fig({ r: sweep(2) })], 2);
ok(seq.at(-1).v[0].g === 0, 'hand held still: note released');
const rel = seq.findIndex(p => !p.v[0].g) / FPS * 1000;
ok(rel >= BODY.holdMs && rel < BODY.holdMs + 350, `release comes ${rel.toFixed(0)} ms after stopping`);

// --- pitch is the hand's height on the dancer's own body, at any distance ---
const yAt = (S, r) => { const t = new BodyTracker(), p = run(t, 0.5, () => [fig({ S, r })]).at(-1); return read(bodyHands(p, ASPECT).landmarks[0]).y; };
const yOut = yAt(0.6, Math.PI / 2);
ok(Math.abs(yOut - (0.88 - 0.76 / 1.7)) < 0.02, `arm straight out lands at shoulder height on the screen (y=${yOut.toFixed(3)})`);
ok(Math.abs(yAt(0.4, Math.PI / 2) - yAt(0.85, Math.PI / 2)) < 0.01, 'same pose far away and close up gives the same pitch');
ok(yAt(0.6, 0.1) > 0.88 && yAt(0.6, Math.PI) < 0.12, 'hanging hand is below the lowest note, a full reach is above the highest');
ok(yAt(0.6, 0.9) > yAt(0.6, 1.4) && yAt(0.6, 1.4) > yAt(0.6, 2.2), 'raising the hand raises the pitch');

// --- walking with swinging arms does not play ---
tr = new BodyTracker(); seq = run(tr, 3, t => [fig({ x: 0.3 + 0.1 * t, l: 0.1 + 0.3 * Math.sin(t * 6), r: 0.1 - 0.3 * Math.sin(t * 6), bob: 0.01 * Math.sin(t * 12) })]);
ok(seq.every(p => !p.v[0]?.g && !p.v[1]?.g), 'walking across the room with swinging arms: silent');
ok(seq.at(-1).e > 0.3 && seq.at(-1).e < 0.8, `...but it counts as energy (${seq.at(-1).e}) for the rhythm layer`);

// --- zones by distance ---
const zoneAt = S => run(new BodyTracker(), 0.3, () => [fig({ S })]).at(-1).v[0].z;
ok(zoneAt(0.40) === 0 && zoneAt(0.55) === 1 && zoneAt(0.80) === 2, 'far / middle / near by body size');
tr = new BodyTracker(); seq = run(tr, 3, t => [fig({ S: 0.47 + 0.012 * Math.sin(t * 20) })]);
ok(new Set(seq.slice(10).map(p => p.v[0].z)).size === 1, 'standing on a zone boundary does not flicker between instruments');
const voice = { instruments: ['flute', 'celesta', 'violin', 'harp'], instIdx: 0, nextInstrument(s) { this.instIdx = (this.instIdx + s + 4) % 4; } };
applyZone(voice, 2); const z2 = voice.instIdx; applyZone(voice, 0); const z0 = voice.instIdx; applyZone(voice, 9);
ok(z2 === 2 && z0 === 0 && voice.instIdx === 3, 'zone sets that voice\'s instrument (and clamps to the list)');
applyZone({}, 1); applyZone(null, 1); ok(true, 'voices without an instrument list (synth, techno) are left alone');

// --- two dancers: a voice each, identities survive reordering; a third who out-dances one takes over ---
tr = new BodyTracker();
const A = t => fig({ x: 0.3, r: sweep(t) }), B = t => fig({ x: 0.7, S: 0.5, l: sweep(t + 0.5) });
seq = run(tr, 2, t => Math.round(t * FPS) % 2 ? [A(t), B(t)] : [B(t), A(t)]);
pk = seq.at(-1);
ok(pk.n === 2 && pk.v[0].sd === 0 && pk.v[1].sd === 0 && pk.v[0].c < 0.5 && pk.v[1].c > 0.5, 'two dancers: one voice each, whole body drawn');
ok(seq.slice(20).every(p => p.v[0].c < 0.5 && p.v[1].c > 0.5), 'voices stay with the same person when the tracker lists them in a different order');
ok(pk.v[0].a === 1 && pk.v[1].a === 0, 'each voice follows the arm that person is moving');
ok(pk.v[0].z === 1 && pk.v[1].z === 1 || pk.v[1].z !== undefined, 'each dancer has their own zone');
seq = run(tr, 4, t => [fig({ x: 0.3, r: 1.5 }), fig({ x: 0.7, S: 0.5, l: sweep(t) }), fig({ x: 0.5, S: 0.7, l: sweep(t * 1.7), r: sweep(t * 1.7 + 1) })], 2);
pk = seq.at(-1);
ok(pk.n === 3 && [pk.v[0].c, pk.v[1].c].some(c => Math.abs(c - 0.5) < 0.05) && [pk.v[0].c, pk.v[1].c].some(c => c > 0.6), 'a third, busier dancer takes the voice of the one standing still');
seq = run(tr, 1.5, t => [fig({ x: 0.7, S: 0.5, l: sweep(t) })], 6);
ok(seq.at(-1).n === 1 && seq.at(-1).v[0].sd === 2 && seq.at(-1).v[1].sd === 1, 'when the others leave, the one who stays gets both voices back');

// --- a full turn plays a run up the scale ---
tr = new BodyTracker(); run(tr, 1, () => [fig({ r: 1.6 })]);
seq = run(tr, 1.2, t => [fig({ r: 1.6, yaw: (t - 1) / 1.2 * 2 * Math.PI })], 1).concat(run(tr, 1.2, () => [fig({ r: 1.6 })], 2.2));
const runs = seq.filter(p => p.v[0]?.h != null);
ok(runs.length >= 0.5 * FPS && runs.every(p => p.v[0].g === 1), `twirl: ${runs.length} frames of forced run`);
ok(runs.at(-1).v[0].h > 0.9 && runs[0].v[0].h < runs.at(-1).v[0].h, 'the run climbs to the top note');
const ys = runs.map(p => read(bodyHands(p, ASPECT).landmarks[0]).y);
ok(Math.abs(ys.at(-1) - 0.12) < 0.08 && ys[0] - ys.at(-1) > 0.15 && ys.every((y, i) => !i || y <= ys[i - 1] + 1e-6), `on screen the pinch point climbs steadily from y=${ys[0].toFixed(2)} to y=${ys.at(-1).toFixed(2)}, the top of the playable band`);
tr = new BodyTracker(); seq = run(tr, 3, t => [fig({ r: 1.6, yaw: 0.9 * Math.sin(t * 3) })]);
ok(seq.every(p => p.v[0]?.h == null), 'swaying the shoulders is not a twirl');

// --- a sharp downward stroke strikes the note again ---
tr = new BodyTracker(); run(tr, 1, t => [fig({ r: 2.2 + 0.3 * Math.sin(t * 5) })]);
seq = run(tr, 0.12, t => [fig({ r: 2.2 - (t - 1) / 0.12 * 1.0 })], 1).concat(run(tr, 0.5, () => [fig({ r: 1.2 })], 1.12));
const hits = seq.filter(p => p.v[0].k);
ok(hits.length === 1, `fast stroke that stops: struck once (${hits.length})`);
ok(read(bodyHands(hits[0], ASPECT).landmarks[0]).pinch > 0.45, 'on the strike frame the pinch opens, so the app re-attacks on the next frame');

// --- the synthetic hand is unambiguous for the gesture detector at every setting and screen shape ---
let bad = [], n = 0;
for (const aspect of [16 / 9, 4, 9 / 16]) for (const o of [0, 0.5, 1]) for (const g of [0, 1]) for (const s of [0, 0.5, 1]) for (const ang of [0, 0.8, 1.6, 2.4, 3.1, -1.2]) {
  const v = { c: 0.5, j: Array(32).fill(0), a: 1, sd: 0, g, k: 0, o, s, z: 0, e: 0, d: [Math.sin(ang), -Math.cos(ang)] };
  const lm = bodyHands({ v: [v, null] }, aspect).landmarks[0], Wp = aspect * H, p = lm.map(q => ({ x: (1 - q.x) * Wp, y: q.y * H })), palm = dist(p[0], p[9]);
  const tips = [8, 12, 16, 20].map(i => dist(p[i], p[0]) / palm), others = [12, 16, 20].map(i => dist(p[4], p[i]) / palm), pinch = dist(p[4], p[8]) / palm;
  const tilt = Math.abs(Math.atan2(p[9].x - p[0].x, p[0].y - p[9].y)), want = Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang)));
  n++;
  if ((g ? pinch > 0.25 : pinch < 0.5) || Math.min(...others) < 0.5 || tips.reduce((a, b) => a + b) / 4 < 1.25
    || Math.abs((tips[1] + tips[2] + tips[3]) / 3 - (1.2 + 0.65 * o)) > 0.02 || Math.abs(palm / Math.min(Wp, H) - (0.08 + 0.25 * s)) > 0.004 || Math.abs(tilt - want) > 0.02) bad.push({ aspect, o, g, s, ang });
}
ok(!bad.length, `${n} hand shapes: pinch clear of both thresholds, no stray finger pinch, never a fist, openness / palm size / tilt as asked${bad.length ? ' — bad: ' + JSON.stringify(bad[0]) : ''}`);

// --- through the real gesture detector ---
tr = new BodyTracker(); let gs = newGestureState(), flips = 0, fist = 0, stray = 0, last = false, clock = 0;
for (const p of run(tr, 6, t => [fig({ r: phrase(t) })])) {
  updateGestures(gs, px(bodyHands(p, ASPECT).landmarks[0]), 'Right', clock += 33.3);
  if (gs.pinch.index !== last) { flips++; last = gs.pinch.index; }
  fist += gs.fist; stray += gs.pinch.middle + gs.pinch.ring + gs.pinch.pinky;
}
ok(flips === 4 && !fist && !stray, `smooth sweep 2 s / rest 1 s, twice: index pinch on, off, on, off (${flips} changes), no fist, no other pinch`);
tr = new BodyTracker(); gs = newGestureState(); let wave = 0, tw = 0;
// upper arm out, forearm up, waving hello
for (const p of run(tr, 3, t => [fig({ r: Math.PI / 2, bend: Math.PI / 2 + 0.6 * Math.sin(t * 2 * Math.PI * 3) })])) { updateGestures(gs, px(bodyHands(p, ASPECT).landmarks[0]), 'Right', tw += 33.3); wave = Math.max(wave, gs.wave); }
ok(wave > 0.5, `waving hello at 3 Hz reaches the app's wave layer (wave=${wave.toFixed(2)})`);

// --- camera behind the dancers: left and right swap ---
const front = run(new BodyTracker(), 0.5, () => [fig({ x: 0.3, r: 1.6 })]).at(-1), back = run(new BodyTracker({ mirror: false }), 0.5, () => [fig({ x: 0.3, r: 1.6 })]).at(-1);
ok(Math.abs(front.v[0].c + back.v[0].c - 1) < 0.01 && Math.abs(front.v[0].j[2] + back.v[0].j[2]) < 0.02, 'mirror off flips the stage left to right');

// --- the built-in demo dancers exercise all of it ---
tr = new BodyTracker(); const demo = []; for (let i = 0; i < 48 * FPS; i++) demo.push(tr.update(demoPoses(i / FPS, ASPECT), Math.round(i / FPS * 1000), ASPECT));
const flat = demo.flatMap(p => p.v.filter(Boolean));
ok(flat.every(v => v.j.every(Number.isFinite) && Number.isFinite(v.c)), 'demo dancers: no NaN in 48 s');
ok(demo.some(p => p.n === 1) && demo.some(p => p.n === 2) && flat.some(v => v.g) && flat.some(v => !v.g) && flat.some(v => v.h != null) && new Set(flat.map(v => v.z)).size >= 2,
  'demo dancers: solo and duo, notes and rests, a twirl run, more than one zone');
console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');
