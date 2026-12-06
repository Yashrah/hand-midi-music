// The ceiling as a loom. The room's floor is mapped onto the ceiling (its length along the long side) and the
// cloth travels slowly along that length. Every person is a thread laid where they stand: its colour is their
// instrument, its weight how much their arms move. Their two wrists are finer threads that wind around it,
// a note ties a stitch, and every bar lays one cross-thread over the full width, in the colour of the harmony.
// Nothing fades: old cloth leaves at the far end after `memory` seconds.
// Drawn with the paint engine's woven cloth (../visuals.js), on a canvas of its own.
import { lookById, createPainter } from '../visuals.js';

const NSEG = 8, MARKS = 16, clamp01 = v => Math.max(0, Math.min(1, v));
// yarn per instrument band, low to high: strings, flute, harp, celesta
const YARN = { dark: [[1.0, 0.28, 0.12], [0.15, 0.7, 1.0], [1.0, 0.78, 0.15], [0.92, 0.9, 1.0]],
               light: [[0.12, 0.16, 0.38], [0.70, 0.24, 0.12], [0.86, 0.63, 0.16], [0.08, 0.08, 0.08]] };

export function createTapestry(canvas, { len = 8, wid = 4, ground = 'dark', memory = 90, barMs = 3000, res = 1 } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL 2 unavailable');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const painter = createPainter(gl, NSEG);
  const seg = new Float32Array(NSEG * 2 * 4), hand = new Float32Array(6), vel = new Float32Array(4), ctr = new Float32Array(4), col = new Float32Array(6);
  const rip = new Float32Array(16), seat = new Float32Array(64), seatCol = new Float32Array(48);
  const A = new Float32Array(MARKS * 4), B = new Float32Array(MARKS * 4), C = new Float32Array(MARKS * 4);
  const dark = ground !== 'light', yarn = dark ? YARN.dark : YARN.light;
  const look = { ...lookById('weave'), seats: 0, hand: 1, rip: 0, res: 0.5, grain: dark ? 0.2 : 0.5, vig: 0, gain: 1, relief: 0.35,
    bg: dark ? [0.02, 0.02, 0.035] : [0.86, 0.82, 0.73] };
  const lvl = new Map(), last = new Map();   // per person: where each of their threads ended last frame
  let stitches = [], lastBar = -1, n = 0, fresh = 0;
  const put = (type, a, w, alpha, c, soft = 0.4, rough = 0) => {
    if (n >= MARKS) return;
    A.set(a, n * 4); B.set([type, w, alpha, rough], n * 4); C.set([c[0], c[1], c[2], soft], n * 4); n++;
  };
  return {
    stitch(id, amp = 1) { stitches.push({ id, amp }); },
    // people: [{ id, present, z, y (metres), level (0..1 arm movement), band (0..3), pitch (0..1),
    //            wr: [[dx, dy] × 2] (wrists, torso lengths from the hips, y down) }]
    draw(people, t, dt, { level = 0, colA = [0.5, 0.55, 0.7], colB = [0.7, 0.5, 0.6] } = {}) {
      const d = Math.min(2, window.devicePixelRatio || 1, 3840 / Math.max(1, canvas.clientWidth)) * res, w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; last.clear(); fresh = 0; }
      const m = Math.min(w, h), ax = w / m / 2, ay = h / m / 2, scroll = 2 * ax / memory, slid = scroll * dt;
      // people weave in the half the cloth comes from, so everyone's thread has the other half to travel through
      const at = (z, y) => [(0.05 + 0.87 * clamp01(z / len)) * ax, (1 - clamp01(y / wid) * 2) * ay * 0.8];
      A.fill(0); B.fill(0); C.fill(0); n = 0;
      // each thread is drawn from where it ended last frame (the cloth has slid on since) to where it is now
      const thread = (key, x, y, wd, c, alpha) => {
        const q = last.get(key), far = q && Math.hypot(x - q[0], y - q[1]) > 0.25;
        if (q && !far) put(1, [q[0] - slid, q[1], x, y], wd, alpha, c);
        last.set(key, [x, y, t]);
      };
      const here = people.filter(p => p.present).slice(0, 10);
      here.forEach((p, i) => {
        const [x, y] = at(p.z, p.y), c = yarn[p.band % yarn.length];
        const lv = lvl.set(p.id, (lvl.get(p.id) ?? 0) + (clamp01(p.level) - (lvl.get(p.id) ?? 0)) * Math.min(1, dt * 4)).get(p.id);   // the weight swells and thins
        thread(p.id + 'b', x, y, 0.006 + 0.014 * lv, c, 1);
        if (here.length + 2 * (i + 1) <= MARKS - 2) (p.wr || [])   // as many pairs of wrists as there are marks for.forEach((q, j) => {   // the wrists wind around the body's thread as the arms move
          if (!q) return;
          const lift = clamp01(-q[1] / 2 + 0.5);
          thread(p.id + 'w' + j, x + q[0] * 0.035, y + (j ? 1 : -1) * (0.02 + 0.07 * lift) + q[0] * 0.01, 0.0025 + 0.003 * lv,
            c.map(v => dark ? v * 0.55 + 0.45 : v * 0.7), 0.5 + 0.5 * lv);
        });
      });
      for (const [k, q] of last) if (t - q[2] > 2) last.delete(k);
      for (const s of stitches.splice(0)) {   // a note: a knot beside the thread, higher notes further out
        const p = here.find(q => q.id === s.id); if (!p) continue;
        const [x, y] = at(p.z, p.y), off = (0.03 + 0.1 * clamp01(p.pitch ?? 0.5)) * (n % 2 ? 1 : -1);
        put(3, [x, y + off, 0.004 + 0.005 * s.amp, 0], 0, 1, dark ? [1, 1, 1] : [0.05, 0.05, 0.05], 0.5);
      }
      // every bar: one cross-thread over the full width at the end the cloth comes from. The wall clock times it,
      // so every screen lays it at the same moment.
      const bar = Math.floor(Date.now() / barMs);
      if (bar !== lastBar && lastBar >= 0) put(1, [ax - 0.004, -ay, ax - 0.004, ay], 0.0025 + 0.006 * level, 0.9, colA, 0.5);
      lastBar = bar;
      // the ground: fine warp threads fed in at that end all the time, in the two colours of the harmony
      seg.fill(9); const x0 = fresh++ < 30 ? -ax : ax - 0.012;   // a new cloth starts with its warp already strung
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < NSEG; i++) {
          const y = ((i * 2 + k + 0.5) / (NSEG * 2) * 2 - 1) * ay * 0.97 + 0.012 * Math.sin(t * 0.3 + i * 1.7 + k);
          seg.set([x0, y, ax, y], (k * NSEG + i) * 4);
        }
        hand.set([0.006, 1, fresh < 30 ? 8 : 1.2 + 6 * level], k * 3); ctr.set([x0, 0], k * 2);
        col.set((k ? colB : colA).map(v => v * (dark ? 0.55 : 0.8)), k * 3);
      }
      painter.render({ look: { ...look, scroll }, t, dt, w, h, seg, hand, vel, ctr, col, rip, seat, seatCol, pulse: 0, marks: { A, B, C } });
    },
  };
}
