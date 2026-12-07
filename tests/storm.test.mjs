// storm/: the parts with no DOM (lightning growth, people → sources). Run: node tests/storm.test.mjs
import assert from 'node:assert/strict';
import { Lightning, L } from '../storm/lightning.js';
import { DemoCrowd, Tracker, energyOf } from '../storm/people.js';

let seed = 7; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const w = 96, h = 40;
function field(charges) {            // [x, y, amount]; cloud everywhere
  const p = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; p[i + 3] = 1;
    for (const [cx, cy, q] of charges) p[i] += q * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 16); }
  return p;
}
{ // no charge, no lightning
  const l = new Lightning(w, h, rng);
  for (let i = 0; i < 20; i++) assert.equal(l.update(field([]), 1 / 15), null);
}
{ // weak charge stays under the threshold
  const l = new Lightning(w, h, rng);
  for (let i = 0; i < 20; i++) assert.equal(l.update(field([[30, 20, -0.1], [60, 20, 0.1]]), 1 / 15), null);
  assert.ok(l.eMax < L.breakdown);
}
{ // two opposite regions: a channel grows from the negative side, reaches the positive one, and branches
  const l = new Lightning(w, h, rng), p = field([[30, 20, -3], [60, 20, 3]]);
  let s = null; for (let i = 0; i < 20 && !s; i++) s = l.update(p, 1 / 15);
  assert.ok(s, 'a strike');
  assert.ok(s.start.x < 0.5 && s.end.x > 0.5, 'from the negative region towards the positive one');
  assert.ok(s.cells.length > s.main.length, 'side branches besides the main path');
  for (let k = 1; k < s.cells.length; k++) { const a = s.cells[k], b = s.cells[a.parent];
    assert.ok(Math.abs(a.x - b.x) <= 1.01 / w && Math.abs(a.y - b.y) <= 1.01 / h, 'every cell touches its parent'); }
  assert.ok(s.mask.some(v => v > 200) && s.energy > 0 && s.energy <= 1);
  assert.equal(l.update(p, 1 / 15), null, 'no second strike straight away');
}
{ // people: standing gives little energy, walking and waving more; the demo crowd stays in the room
  assert.equal(energyOf(0, 0), 0); assert.ok(energyOf(1.2, 0) < energyOf(1.2, 3)); assert.equal(energyOf(5, 9), 1);
  const still = new DemoCrowd(3, 'stand'), busy = new DemoCrowd(3, 'wave');
  let a, b; for (let t = 0; t < 10; t += 1 / 30) { a = still.at(t); b = busy.at(t); }
  assert.equal(a.length, 3); assert.ok(a.every(q => q.energy < 0.05)); assert.ok(b.every(q => q.energy > 0.7 && q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1));
}
{ // tracker: a skeleton in the middle of the picture stands on the phone's axis; a torso half as long is twice as far
  const kp = (cx, torso) => { const k = new Array(39).fill(0); const set = (i, x, y) => { k[i * 3] = x; k[i * 3 + 1] = y; k[i * 3 + 2] = 0.9; };
    set(1, cx - 0.02, 0.4); set(2, cx + 0.02, 0.4); set(7, cx - 0.02, 0.4 + torso); set(8, cx + 0.02, 0.4 + torso); set(5, cx - 0.05, 0.5); set(6, cx + 0.05, 0.5); return k; };
  const room = { len: 8, wid: 4, front: [0, 2] };
  const near = Tracker.locate(kp(0.5, 0.2), 1280, 720, 106, room), far = Tracker.locate(kp(0.5, 0.1), 1280, 720, 106, room);
  assert.ok(Math.abs(near.y - 2) < 1e-6); assert.ok(Math.abs(far.z / near.z - 2) < 1e-6);
  const t = new Tracker(room);
  t.onMessage({ t: 'b', vw: 1280, vh: 720, fov: 106, p: [kp(0.5, 0.1), kp(0.3, 0.1)] }, 0);
  t.onMessage({ t: 'b', vw: 1280, vh: 720, fov: 106, p: [kp(0.5, 0.1), kp(0.3, 0.1)] }, 50);
  const out = t.at(60); assert.equal(out.length, 2); assert.ok(out.every(q => q.energy < 0.1));
  assert.equal(t.at(5000).length, 0, 'people who are no longer seen leave');
  // a steady slow walk reads as a slow walk: the person moves sideways at 0.35 m/s, seen 30 times a second
  const d = Tracker.locate(kp(0.5, 0.1), 1280, 720, 106, room).z, f = 640 / Math.tan(53 * Math.PI / 180);
  const walker = fps => { const w = new Tracker(room); for (let i = 0; i < 5 * fps; i++) w.onMessage({ t: 'b', n: i, s: 'a', vw: 1280, vh: 720, fov: 106, p: [kp(0.5 + (0.35 * i / fps - 0.8) / d * f / 1280, 0.1)] }, i * 1000 / fps); return w; };
  for (const fps of [30, 10, 5]) { const v = walker(fps).list[0].walk; assert.ok(Math.abs(v - 0.35) < 0.03, `walk speed ${v} at ${fps} fps`); }
  const w = walker(30);
  // a late copy of an older frame from a second relay is ignored
  const before = { ...w.list[0] }; w.onMessage({ t: 'b', n: 100, s: 'a', vw: 1280, vh: 720, fov: 106, p: [kp(0.2, 0.1)] }, 5001);
  assert.equal(w.list.length, 1); assert.equal(w.list[0].z, before.z); assert.equal(w.list[0].wrist, before.wrist);
  // a message with far too many skeletons is cut down
  const big = new Tracker(room); big.onMessage({ t: 'b', vw: 1280, vh: 720, fov: 106, p: Array.from({ length: 5000 }, (_, i) => kp(i / 5000, 0.1)) }, 0);
  assert.ok(big.list.length <= 12);
  for (let i = 0; i < 1000; i++) big.onMessage({ t: 'b', n: 1, s: 'x' + i, vw: 1280, vh: 720, fov: 106, p: [] }, i);
  assert.ok(big.seq.size <= 16, 'sender history stays small');
}
console.log('storm tests passed');
