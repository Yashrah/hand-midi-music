// node tests/conduct.test.mjs
import assert from 'node:assert';
import { Baton, tempoRatio, demoConductor, DEMO_LEN } from '../conduct/gesture.js';
import { figure3d, Orienter } from '../orient.js';

const b = new Baton(), ori = new Orienter();
const log = [];
for (let t = 0; t < DEMO_LEN; t += 1 / 30) {
  const p = figure3d(demoConductor(t));
  const f = ori.update(p.worldLandmarks, p.landmarks, t * 1000), g = b.update(p.worldLandmarks, t * 1000, f.yaw);
  log.push({ t, ...g, yaw: f.yaw, lift: f.lift, r: tempoRatio(g, 150) });
}
const at = t => log[Math.round(t * 30)];
assert(!at(4).moving, 'waits at the start');
assert(at(8).moving, 'hesitant start is seen');
assert(!at(12.3).moving, 'the stop is seen');
assert(at(18).moving && at(50).moving, 'conducting');
assert(!at(60).moving, 'stops at the end');
assert(at(50).size > at(8).size + 0.3, `size grows: ${at(8).size} -> ${at(50).size}`);
assert(at(52).sharp > at(18).sharp + 0.3, `sharpness grows: ${at(18).sharp} -> ${at(52).sharp}`);
assert(Math.abs(at(18).bpm - 110) < 15, `beat is read: ${at(18).bpm}`);
assert(Math.abs(at(52).bpm - 144) < 15, `beat is read: ${at(52).bpm}`);
assert(at(52).r > at(8).r, 'tempo follows');
for (const t of [8, 18, 26, 35, 43, 52, 60]) console.log(t, Object.fromEntries(['moving', 'bpm', 'size', 'sharp', 'energy', 'yaw', 'lift', 'r'].map(k => [k, typeof at(t)[k] === 'number' ? +at(t)[k].toFixed(2) : at(t)[k]])));
// turning on the spot with still arms is not conducting
{ const b2 = new Baton(); let moved = false;
  for (let t = 0; t < 4; t += 1 / 30) { const p = figure3d({ yaw: t * 90, lElev: 10, rElev: 10, lAz: 35, rAz: 35 }); moved ||= b2.update(p.worldLandmarks, t * 1000).moving; }
  assert(!moved, 'a turn alone does not start the piece'); }
// the tracker swapping left and right for a few frames is not conducting
{ const b3 = new Baton(), o3 = new Orienter(); let moved = false;
  for (let i = 0; i < 120; i++) { const p = figure3d({ yaw: 0, lElev: 10, rElev: 10, lAz: 60, rAz: 60 }), w = p.worldLandmarks;
    if (i % 40 > 36) for (const [l, r] of [[11, 12], [13, 14], [15, 16], [23, 24]]) [w[l], w[r]] = [w[r], w[l]];
    const f3 = o3.update(w, p.landmarks, i * 33); moved ||= b3.update(w, i * 33, f3.yaw).moving; }
  assert(!moved, 'a left/right swap does not start the piece'); }
// a fast turn with still arms, and one misplaced wrist in one frame, are not conducting
{ const b4 = new Baton(), o4 = new Orienter(); let moved = false;
  for (let i = 0; i < 90; i++) { const t = i / 30, p = figure3d({ yaw: (Math.min(1, t) * 180) % 360, lElev: 10, rElev: 10, lAz: 35, rAz: 35 }), w = p.worldLandmarks;
    if (i === 70) w[15] = { ...w[15], x: w[15].x + 0.8, y: w[15].y - 0.5 };
    const f4 = o4.update(w, p.landmarks, t * 1000); moved ||= b4.update(w, t * 1000, f4.yaw).moving; }
  assert(!moved, 'a fast turn or a one-frame glitch does not start the piece'); }
// someone leaves and another person stands still in a different pose: not conducting
{ const b5 = new Baton(); let moved = false;
  for (let i = 0; i < 120; i++) { const away = i >= 40 && i < 60, p = figure3d({ yaw: 0, lElev: i < 40 ? 10 : -60, rElev: i < 40 ? 10 : -60, lAz: 35, rAz: 35 });
    const r = b5.update(away ? null : p.worldLandmarks, i * 33); if (i >= 60) moved ||= r.moving; }
  assert(!moved, 'a pose that comes back somewhere else does not start the piece'); }
console.log('conduct ok');
