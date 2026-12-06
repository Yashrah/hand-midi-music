// node tests/orient.test.mjs -- synthetic conductors through orient.js
import { ORIENT, Orienter, figure3d, demoFigure, fuseYaw } from '../orient.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const FPS = 30, ASPECT = 16 / 9;
const ang = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);
const run = (o, seconds, args, t0 = 0) => {
  let f;
  for (let i = 0; i < seconds * FPS; i++) { const t = t0 + i / FPS, p = typeof args === 'function' ? args(t) : args; const { landmarks, worldLandmarks } = figure3d(p, ASPECT); f = o.update(worldLandmarks, landmarks, Math.round(t * 1000)); }
  return f;
};

// --- 1. yaw recovers the figure's bearing, all the way around ---
for (const y of [0, 45, 90, 135, 180, 225, 270, 315]) {
  const o = new Orienter(), f = run(o, 1.5, { yaw: y, lElev: 0, rElev: 0, lAz: 40, rAz: 40 });
  ok(ang(f.yaw, y) < 8, `yaw ${y}: got ${f.yaw.toFixed(1)}`);
}

// --- 2. arms: hanging -> off, horizontal -> 0.4, overhead -> 1, at any yaw ---
for (const y of [0, 90, 180]) {
  let o = new Orienter(), f = run(o, 1.5, { yaw: y, lElev: -85, rElev: -85 });
  ok(f.seen && !f.on, `yaw ${y}: hanging arms are off`);
  o = new Orienter(); f = run(o, 1.5, { yaw: y, lElev: 0, rElev: 0, lAz: 40, rAz: 40 });
  ok(f.on && Math.abs(f.lift - 0.4) < 0.05, `yaw ${y}: horizontal arms lift ${f.lift.toFixed(2)} ~ 0.4`);
  o = new Orienter(); f = run(o, 1.5, { yaw: y, lElev: 80, rElev: 80 });
  ok(f.lift === 1, `yaw ${y}: overhead arms lift 1`);
}

// --- 3. spread: T-pose wide, arms forward closed ---
{
  const o = new Orienter(); let f = run(o, 1.5, { lElev: 0, rElev: 0, lAz: 0, rAz: 0 });
  ok(f.spread > 0.85, `T-pose spread ${f.spread.toFixed(2)}`);
  const p = new Orienter(); f = run(p, 1.5, { lElev: 0, rElev: 0, lAz: 90, rAz: 90 });
  ok(f.spread < 0.15, `forward arms spread ${f.spread.toFixed(2)}`);
}

// --- 4. a one-frame 180-deg flip is ignored; a sustained new yaw is reached fast ---
{
  const o = new Orienter();
  let f = run(o, 1, { yaw: 0, lElev: 0, rElev: 0, lAz: 40, rAz: 40 });
  const before = f.yaw;
  f = run(o, 1 / FPS, { yaw: 180, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }, 1);
  f = run(o, 1, { yaw: 0, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }, 1.05);
  ok(ang(f.yaw, before) < 15, `one flipped frame leaves yaw ${f.yaw.toFixed(1)} ~ ${before.toFixed(1)}`);
  let reached = -1;
  for (let i = 0; i < 0.6 * FPS; i++) {
    const t = 2.05 + i / FPS, { landmarks, worldLandmarks } = figure3d({ yaw: 90, lElev: 0, rElev: 0, lAz: 40, rAz: 40 }, ASPECT);
    f = o.update(worldLandmarks, landmarks, Math.round(t * 1000));
    if (ang(f.yaw, 90) < 15) { reached = t - 2.05; break; }
  }
  ok(reached >= 0, `sustained yaw 90 reached in ${reached < 0 ? 'never' : reached.toFixed(2) + ' s'}`);
}

// --- 5. no pose ---
{
  const o = new Orienter();
  let f = o.update(null, null, 0);
  ok(!f.seen && !f.on, 'null pose: not seen, off');
  const { landmarks, worldLandmarks } = figure3d({ lElev: -85, rElev: -85 }, ASPECT);
  worldLandmarks.forEach(p => p.visibility = 0.1);
  f = o.update(worldLandmarks, landmarks, 600);
  ok(!f.seen && !f.on, 'low-visibility pose: not seen, off');
}

// --- demo script sanity: it must visit the four stems ---
{
  const yaws = new Set();
  for (let t = 0; t < 48; t += 0.5) { const d = demoFigure(t); if (Math.abs(d.lElev) < 80) yaws.add(Math.round(d.yaw / 90)); }
  ok([0, 1, 2, 3].every(v => yaws.has(v)), 'demoFigure visits all four bearings');
}

// --- two-camera fusion ---
// feed a pose through two Orienters at bearings yaw and yaw+90, fuse with offsets [0, 90]
const pair = (args, corrupt = 0) => {
  const fs = [new Orienter(), new Orienter()].map((o, i) => {
    const a = i ? { ...args, yaw: (args.yaw + 90) % 360 } : args;
    const { landmarks, worldLandmarks } = figure3d(a, ASPECT);
    let f;
    for (let k = 0; k < 20; k++) f = o.update(worldLandmarks, landmarks, k * 33);
    return f;
  });
  if (corrupt) fs[0] = { ...fs[0], raw: (fs[0].raw + corrupt) % 360 };
  const off = [0, 90];
  return fuseYaw(fs.map((f, i) => ({ yaw: (f.raw - off[i] + 360) % 360, conf: f.conf })));
};
{
  for (let yaw = 0; yaw < 360; yaw += 30) {
    const f = pair({ yaw, lElev: -45, rElev: -45 });
    ok(f && ang(f.yaw, yaw) <= 8, `fusion: fused yaw within 8 deg at ${yaw} (got ${f?.yaw?.toFixed(0)})`);
  }
  for (let yaw = 0; yaw < 360; yaw += 15) { // cam1 corrupted by 60 deg near its side-on views
    const side = Math.min(ang(yaw, 90), ang(yaw, 270)) <= 25;
    const f = pair({ yaw, lElev: -45, rElev: -45 }, side ? 60 : 0);
    ok(f && ang(f.yaw, yaw) <= 15, `fusion: corrupted cam1 keeps fused error under 15 deg at ${yaw} (got ${f ? ang(f.yaw, yaw).toFixed(1) : 'null'})`);
  }
  const seen = pair({ yaw: 0 });
  ok(ang(fuseYaw([{ yaw: 42, conf: 0.5 }, { yaw: 0, conf: 0 }]).yaw, 42) < 1, 'fusion: one camera not seen → fused equals the other');
  ok(fuseYaw([{ yaw: 10, conf: 0 }, { yaw: 20, conf: 0 }]) === null, 'fusion: neither seen → null');
  const confAt = yaw => { const o = new Orienter(); let f; for (let k = 0; k < 20; k++) { const p = figure3d({ yaw, lElev: -45, rElev: -45 }, ASPECT); f = o.update(p.worldLandmarks, p.landmarks, k * 33); } return f.conf; };
  ok(confAt(0) > 0.9, `conf: facing camera > 0.9 (got ${confAt(0).toFixed(2)})`);
  ok(confAt(90) <= 0.2, `conf: side-on <= 0.2 (got ${confAt(90).toFixed(2)})`);
  void seen;
}

// --- four-camera fusion ---
const quad = (args, corruptCam = -1, corrupt = 60) => {
  const off = [0, 90, 180, 270];
  const fs = off.map((o, i) => {
    const ori = new Orienter();
    let f;
    for (let k = 0; k < 20; k++) { const p = figure3d({ ...args, yaw: (args.yaw + o) % 360 }, ASPECT); f = ori.update(p.worldLandmarks, p.landmarks, k * 33); }
    if (i === corruptCam) f = { ...f, raw: (f.raw + corrupt) % 360 };
    return { yaw: (f.raw - o + 360) % 360, conf: f.conf };
  });
  return fuseYaw(fs);
};
{
  for (let yaw = 0; yaw < 360; yaw += 30) {
    const f = quad({ yaw, lElev: -45, rElev: -45 });
    ok(f && ang(f.yaw, yaw) <= 8, `quad fusion: within 8 deg at ${yaw} (got ${f?.yaw?.toFixed(0)})`);
  }
  for (let j = 0; j < 4; j++) for (let yaw = 0; yaw < 360; yaw += 15) {
    const view = (yaw + j * 90) % 360;
    const side = Math.min(ang(view, 90), ang(view, 270)) <= 25;
    const f = quad({ yaw, lElev: -45, rElev: -45 }, side ? j : -1);
    ok(f && ang(f.yaw, yaw) <= 15, `quad fusion: cam${j + 1} corrupted keeps error under 15 deg at ${yaw} (got ${f ? ang(f.yaw, yaw).toFixed(1) : 'null'})`);
  }
}
