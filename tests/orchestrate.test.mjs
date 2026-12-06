// node tests/orchestrate.test.mjs -- synthetic features through orchestrate.js at 30 Hz
import { Orchestra, CONDUCT } from '../orchestrate.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const FPS = 30, STEMS = [0, 90, 180, 270].map(b => ({ id: 's' + b, bearing: b }));
const feat = (yaw, lift, { on = lift > 0, spread = 0.5, seen = true, e = 20 } = {}) =>
  ({ seen, yaw, on, lift, spread, eL: e, eR: e });
const run = (o, seconds, f) => { // f: feature or fn(elapsed s) -> feature
  let s; const base = o._t ?? 0;
  for (let i = 0; i < seconds * FPS; i++) { const t = base + i / FPS; s = o.update(typeof f === 'function' ? f(i / FPS) : f, Math.round(t * 1000)); }
  o._t = base + seconds;
  return s;
};

// --- 1. selection hysteresis ---
{
  const o = new Orchestra(STEMS);
  let s = run(o, 0.5, feat(10, 0));
  ok(s.sel === 0, 'yaw 10 selects stem 0');
  s = run(o, 0.5, feat(50, 0));
  ok(s.sel === 0, 'yaw 50 keeps stem 0 (5 deg past midpoint)');
  s = run(o, 0.5, feat(60, 0));
  ok(s.sel === 1, 'yaw 60 switches to stem 1');
}

// --- 2. catch from below and follow ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0));
  const s = run(o, 3, t => feat(0, Math.min(0.7, t * 0.4)));
  ok(Math.abs(s.lv[0] - 0.7) < 0.03, `slow raise to 0.7: lv ${s.lv[0].toFixed(2)}`);
  ok(s.caught, 'caught');
}

// --- 3. soft takeover: reaching past the level grabs it ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0)); o.state.lv[0] = 0.8;
  let s = run(o, 2, t => feat(0, Math.min(0.4, t * 0.5)));
  ok(s.lv[0] === 0.8, `arms to 0.4 under a 0.8 stem leave it: ${s.lv[0]}`);
  s = run(o, 2, t => feat(0, 0.4 + Math.min(0.5, t * 0.6)));
  ok(Math.abs(s.lv[0] - 0.9) < 0.03, `reaching through to 0.9 takes it: ${s.lv[0].toFixed(2)}`);
}

// --- 4. latch: turning away freezes the level ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0)); o.state.lv[0] = 0.7;
  let s = run(o, 1, feat(90, 0.7));
  ok(s.sel === 1 && s.lv[0] === 0.7 && s.lv[1] === 0, `turn with arms at 0.7: ${JSON.stringify(s.lv)}`);
  run(o, 1.0, t => feat(90, 0.7 * Math.max(0, 1 - t / 0.8))); // lower to 0 (a fade, not a drop)
  s = run(o, 1.5, t => feat(90, Math.min(0.5, t * 0.8)));
  ok(Math.abs(s.lv[1] - 0.5) < 0.03 && s.lv[0] === 0.7, `stem 1 caught at 0.5, stem 0 still 0.7: ${JSON.stringify(s.lv.map(v => +v.toFixed(2)))}`);
}

// --- 5. quick drop holds, slow lower fades ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0));
  run(o, 1.5, t => feat(0, Math.min(0.7, t * 0.7)));
  run(o, 0.5, feat(0, 0.7));
  // drop in 0.3 s
  let s = run(o, 0.3, t => feat(0, 0.7 * (1 - t / 0.3)));
  s = run(o, 0.5, feat(0, 0, { on: false }));
  ok(s.lv[0] >= 0.65, `quick drop keeps level: ${s.lv[0].toFixed(2)}`);
  // catch again, then lower slowly over 2 s
  const o2 = new Orchestra(STEMS);
  run(o2, 0.5, feat(0, 0));
  run(o2, 1.5, t => feat(0, Math.min(0.7, t * 0.7)));
  s = run(o2, 2.2, t => feat(0, 0.7 * Math.max(0, 1 - t / 2)));
  ok(s.lv[0] <= 0.05, `slow lower fades to ${s.lv[0].toFixed(2)}`);
}

// --- 6. tutti ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0));
  let s = null, allOne = -1; const base = o._t;
  for (let i = 0; i < 3 * FPS; i++) {
    const t = base + i / FPS;
    s = o.update(feat(0, 1, { e: 80 }), Math.round(t * 1000));
    if (s.lv.every(v => v >= 0.999)) { allOne = i / FPS; break; }
  }
  o._t = base + 3;
  ok(s.lv.every(v => v >= 0.999), `tutti brings all levels to 1: ${JSON.stringify(s.lv.map(v => +v.toFixed(2)))}`);
  ok(allOne >= 0 && allOne <= 2.5, `...within ${allOne < 0 ? 'never' : allOne.toFixed(2) + ' s'}`);
  ok(s.tutti > 0, `tutti envelope ${s.tutti.toFixed(2)}`);
}

// --- 7. turning with hanging arms changes sel only ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0)); o.state.lv[0] = 0.6;
  const s = run(o, 1, feat(180, 0));
  ok(s.sel === 2 && s.lv[0] === 0.6 && s.lv[2] === 0, 'arms hanging: sel moves, levels latch');
}

// --- 8. brightness follows spread only while caught ---
{
  const o = new Orchestra(STEMS);
  run(o, 0.5, feat(0, 0));
  let s = run(o, 1, t => feat(0, Math.min(0.5, t * 0.8), { spread: 1 }));
  s = run(o, 1.5, feat(0, 0.5, { spread: 1 }));
  ok(s.br[0] > 0.9, `caught, full spread: br ${s.br[0].toFixed(2)}`);
  const held = s.br[0];
  run(o, 0.6, feat(90, 0.5, { spread: 0 }));  // turn away: br[0] must not move, stem 1 uncaught
  s = o.state;
  ok(Math.abs(s.br[0] - held) < 0.001 && Math.abs(s.br[1] - 0.6) < 0.01, `uncaught: br holds (${s.br[0].toFixed(2)}, ${s.br[1].toFixed(2)})`);
}
