// node tests/phone.test.mjs -- the team phone page's 13 MoveNet keypoints through phoneWorld + Orienter
import { Orienter, figure3d, phoneWorld } from '../orient.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const ang = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);
const COCO = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]; // MediaPipe index for each of the phone's 13

// What the phone would send for a figure: an orthographic picture of figure3d's world, the nose placed
// ahead of the face, the nose seen only from the front. swapBack: MoveNet labelling left/right as if the
// person faced the phone even when their back is turned.
function phoneMsg(args, { swapBack = false } = {}) {
  const { worldLandmarks: w } = figure3d(args);
  const b = (args.yaw ?? 0) * Math.PI / 180, fx = -Math.sin(b), fz = -Math.cos(b);
  const sm = { x: (w[11].x + w[12].x) / 2, y: (w[11].y + w[12].y) / 2 };
  w[0] = { x: sm.x + 0.1 * fx, y: sm.y - 0.18, z: 0.1 * fz, visibility: 0.99 };
  const back = Math.cos(b) < -0.1;
  let idx = COCO.slice();
  if (swapBack && back) idx = [0, 12, 11, 14, 13, 16, 15, 24, 23, 26, 25, 28, 27];
  const l = [];
  for (const i of idx) l.push(0.5 + w[i].x * 0.4, 0.5 + w[i].y * 0.4, i === 0 ? (back ? 0.12 : 0.8) : 0.8);
  return l;
}
function run(seconds, args, opts) {
  const o = new Orienter(), st = {}; let f, worst = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30, a = typeof args === 'function' ? args(t) : args, p = phoneWorld(phoneMsg(a, opts), 1, 1, st, Math.round(t * 1000));
    f = o.update(p?.world ?? null, null, Math.round(t * 1000));
    if (t > 1 && f.seen) worst = Math.max(worst, ang(f.yaw, a.yaw ?? 0));
  }
  return { f, worst };
}

// --- 1. still, at every bearing (a fresh start each time, so no history helps). From behind, one 2D
// view cannot tell 150 from 210, so a cold start there is only checked for the right half (front/back).
for (const y of [0, 30, 60, 90, 120, 150, 180, 270, 300, 330]) {
  const { f } = run(1, { yaw: y, lElev: 0, rElev: 0, lAz: 40, rAz: 40 });
  ok(f.seen && ang(f.yaw, y) < 20, `still at ${y}: got ${f.yaw.toFixed(0)}`);
}

for (const y of [210, 240]) {
  const { f } = run(1, { yaw: y, lElev: 0, rElev: 0, lAz: 40, rAz: 40 });
  ok(f.seen && ang(f.yaw, 180) < 70 && ang(Math.abs(180 - f.yaw), Math.abs(180 - y)) < 20, `still at ${y} from behind: got ${f.yaw.toFixed(0)} (mirror allowed)`);
}

// --- 2. full turns both ways, with and without MoveNet's left/right swap from behind ---
for (const swapBack of [false, true]) for (const dir of [1, -1]) {
  const { worst } = run(14, t => ({ yaw: ((dir * t * 360 / 12) % 360 + 360) % 360, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }), { swapBack });
  ok(worst < 30, `full turn ${dir > 0 ? 'right' : 'left'}${swapBack ? ' (left/right swapped from behind)' : ''}: worst error ${worst.toFixed(0)} deg`);
}

// --- 3. arms read from the picture ---
for (const y of [0, 90, 180]) {
  ok(!run(1, { yaw: y, lElev: -85, rElev: -85 }).f.on, `yaw ${y}: hanging arms are off`);
  const h = run(1, { yaw: y, lElev: 0, rElev: 0, lAz: 0, rAz: 0 }).f;
  ok(h.on && Math.abs(h.lift - 0.4) < 0.08, `yaw ${y}: horizontal arms lift ${h.lift.toFixed(2)} ~ 0.4`);
  ok(run(1, { yaw: y, lElev: 80, rElev: 80 }).f.lift > 0.95, `yaw ${y}: overhead arms lift ~1`);
}
{
  const wide = run(1, { lElev: 0, rElev: 0, lAz: 0, rAz: 0 }).f.spread, closed = run(1, { lElev: 0, rElev: 0, lAz: 90, rAz: 90 }).f.spread;
  ok(wide > 0.6 && closed < 0.15, `spread: T-pose ${wide.toFixed(2)}, arms forward ${closed.toFixed(2)}`);
}

// --- 4. nobody seen ---
ok(phoneWorld(null) === null && phoneWorld(new Array(39).fill(0)) === null, 'no person / no scores -> null');

// --- 5. the packet the team's phone page sends today (node-hackathon origin/main poseMsg):
// { t: 'b', n, s, vw, vh, fov, l: person | null, p: [person, ...up to 6], fps, inf, age }, coordinates
// divided by the video size, fov 106 deg across the longer side (ultra-wide). A pinhole picture of
// figure3d standing X metres to the side and Z metres away, as the phone would encode it.
function teamPacket(people, { vw = 640, vh = 480, fov = 106 } = {}) {
  const f = Math.max(vw, vh) / 2 / Math.tan(fov * Math.PI / 360), r4 = v => Math.round(v * 1e4) / 1e4;
  const p = people.map(({ X = 0, Z = 3, ...args }) => {
    const { worldLandmarks: w } = figure3d(args), b = (args.yaw ?? 0) * Math.PI / 180;
    w[0] = { x: -0.1 * Math.sin(b), y: -0.68, z: -0.1 * Math.cos(b) };
    const back = Math.cos(b - Math.atan2(X, Z)) < -0.1, l = []; // the face is hidden when turned away from the line of sight
    for (const i of COCO) l.push(r4((vw / 2 + f * (X + w[i].x) / (Z + w[i].z)) / vw), r4((vh / 2 + f * (w[i].y + 0.3) / (Z + w[i].z)) / vh), i === 0 && back ? 0.12 : 0.8);
    return l;
  });
  return { t: 'b', n: 0, s: 'abcd1234', vw, vh, fov, l: p[0] || null, p, fps: 30, inf: 12, age: 40 };
}
for (const [vw, vh] of [[640, 480], [480, 640]]) for (const X of [-2, 0, 2]) for (const y of [0, 60, 90, 180, 300]) {
  const m = teamPacket([{ X, Z: 3, yaw: y, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }], { vw, vh });
  const o = new Orienter(), st = {}; let f;
  for (let i = 0; i < 30; i++) f = o.update(phoneWorld(m.p[0], m.vw, m.vh, st, i * 33, m.fov)?.world ?? null, null, i * 33);
  // seen from behind (relative to the line of sight) a cold start may land on the mirror image, as in 1.
  const beta = Math.atan2(X, 3) * 180 / Math.PI, behind = Math.cos((y - beta) * Math.PI / 180) < -0.1;
  ok(f.seen && (ang(f.yaw, y) < 20 || (behind && ang(f.yaw, 2 * beta - y) < 20)), `team packet ${vw}x${vh}, ${X} m to the side, facing ${y}: got ${f.yaw.toFixed(0)}${behind ? ' (mirror allowed)' : ''}`);
}
{
  const m = teamPacket([{ X: 2, Z: 3, yaw: 90, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }]);
  const flat = phoneWorld(m.p[0], m.vw, m.vh, {}, 0).yaw, persp = phoneWorld(m.p[0], m.vw, m.vh, {}, 0, m.fov).yaw;
  ok(ang(persp, 90) < 10 && ang(flat, 90) > 25, `2 m off-centre facing 90: ${persp.toFixed(0)} with the packet's fov, ${flat.toFixed(0)} without`);
  const none = teamPacket([]);
  ok(none.l === null && none.p.length === 0 && phoneWorld(none.p?.[0] ?? none.l, none.vw, none.vh) === null, 'empty packet (l: null, p: []) -> null');
}
