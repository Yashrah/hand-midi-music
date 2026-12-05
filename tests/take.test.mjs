// node tests/take.test.mjs  -- a take survives save / load, and remapping x keeps sizes
import { createRecorder, parseTake, remapX, O, FRAME } from '../take.js';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const z = n => new Float32Array(n);
const rec = createRecorder();
rec.start({ looks: ['orb', 'weave'], aspect: 1.6, mode: 'dvorak', look: 'weave' });
const t0 = performance.now();
for (let i = 0; i < 1300; i++) { // crosses two chunk boundaries
  const A = z(64), B = z(64), C = z(64);
  A.set([0.4, 0.1, 0.05, 0], 0); B.set([3, 0, 1, 0], 0);          // disc at x 0.4, radius 0.05
  A.set([-0.8, 0, 0.8, 0.2], 4); B.set([1, 0.01, 1, 0], 4);       // stroke from x -0.8 to 0.8
  A.set([0.2, 0, 0.3, 0.1], 8); B.set([4, 0, 1, 0], 8);           // block at x 0.2, half-width 0.3
  rec.push(t0 + i * 16, 0.016, { bg: [0.1, 0.2, 0.3], persist: 0.9, scroll: 0.07 }, 1,
    { pulse: i, seg: z(208), hand: z(6), vel: z(4), ctr: z(4), col: z(6), rip: z(16), seat: z(64), seatCol: z(48), marks: { A, B, C } });
}
const take = parseTake(rec.stop());
ok(take.frames === 1300 && take.header.frame === FRAME && take.header.mode === 'dvorak', '1300 frames and the header come back');
const f = take.at(1299);
ok(f[O.pulse] === 1299 && Math.abs(f[O.t] - 1299 * 0.016) < 1e-3 && Math.abs(f[O.bg + 1] - 0.2) < 1e-6 && Math.abs(f[O.scroll] - 0.07) < 1e-6, 'last frame holds its own values');
ok(take.at(600)[O.pulse] === 600 && take.at(599)[O.pulse] === 599, 'frames either side of a chunk boundary are intact');
const g = remapX(Float32Array.from(f), -0.8, 0.8, 1.23);   // 16:10 live picture onto the 32:13 ceiling
const k = 1.23 / 0.8, near = (a, b) => Math.abs(a - b) < 1e-5;
ok(near(g[O.mA], 0.4 * k) && near(g[O.mA + 2], 0.05), 'disc: centre moves, radius kept');
ok(near(g[O.mA + 4], -0.8 * k) && near(g[O.mA + 6], 0.8 * k) && near(g[O.mA + 5], 0), 'stroke: both ends move, y untouched');
ok(near(g[O.mA + 8], 0.2 * k) && near(g[O.mA + 10], 0.3 * k) && near(g[O.mA + 11], 0.1), 'block: centre and width scale, height kept');
const h = remapX(Float32Array.from(f), 0, 0.8, 0.5);        // right half onto a circle
ok(near(h[O.mA], 0) && near(h[O.mA + 4], -1.5), 'right-half window: x 0.4 lands in the middle of the circle');
