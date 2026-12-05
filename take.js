// A take is a recording of exactly what the paint engine was fed on every live frame: the marks, the hand
// positions and the look's settings. Recording is a memory copy (about 2 KB a frame), so it costs nothing
// while playing. The same take can then be re-painted offline at any resolution (render.html, tools/render.mjs).

// one frame = FRAME floats, laid out as below
export const O = { t: 0, dt: 1, pulse: 2, look: 3, bg: 4, stream: 7, flow: 8, ambient: 9, persist: 10, heat: 11, scroll: 12,
  seg: 13, hand: 221, vel: 227, ctr: 231, col: 235, rip: 241, seat: 257, seatCol: 321, mA: 369, mB: 433, mC: 497 };
export const FRAME = 561;
const CHUNK = 600; // frames per block, so we allocate once every ~10 s instead of every frame

export function createRecorder() {
  let chunks = [], n = 0, t0 = 0, meta = null;
  return {
    active: false,
    get seconds() { return this.active ? (performance.now() - t0) / 1000 : 0; },
    start(m) { chunks = []; n = 0; t0 = performance.now(); meta = m; this.active = true; },
    // L: the look as rendered this frame (with its live overrides). s: what was passed to painter.render
    push(now, dt, L, lookIdx, s) {
      if (!this.active) return;
      const i = n % CHUNK;
      if (i === 0) chunks.push(new Float32Array(FRAME * CHUNK));
      const f = chunks[chunks.length - 1].subarray(i * FRAME, (i + 1) * FRAME);
      f[O.t] = (now - t0) / 1000; f[O.dt] = dt; f[O.pulse] = s.pulse; f[O.look] = lookIdx;
      f.set(L.bg, O.bg); f[O.stream] = L.stream || 0; f[O.flow] = L.flow || 0; f[O.ambient] = L.ambient || 0;
      f[O.persist] = L.persist; f[O.heat] = L.heat || 0; f[O.scroll] = L.scroll || 0;
      f.set(s.seg, O.seg); f.set(s.hand, O.hand); f.set(s.vel, O.vel); f.set(s.ctr, O.ctr); f.set(s.col, O.col);
      f.set(s.rip, O.rip); f.set(s.seat, O.seat); f.set(s.seatCol, O.seatCol);
      if (s.marks) { f.set(s.marks.A, O.mA); f.set(s.marks.B, O.mB); f.set(s.marks.C, O.mC); }
      n++;
    },
    // -> ArrayBuffer: [uint32 header length][header JSON, padded to 4 bytes][frames]
    stop() {
      this.active = false;
      const head = new TextEncoder().encode(JSON.stringify({ v: 1, frame: FRAME, frames: n, seconds: (performance.now() - t0) / 1000, ...meta }));
      const pad = (4 - (head.length % 4)) % 4, out = new ArrayBuffer(4 + head.length + pad + n * FRAME * 4);
      new DataView(out).setUint32(0, head.length + pad, true);
      new Uint8Array(out, 4, head.length).set(head);
      new Uint8Array(out, 4 + head.length, pad).fill(32);
      const body = new Float32Array(out, 4 + head.length + pad);
      chunks.forEach((c, k) => body.set(k === chunks.length - 1 ? c.subarray(0, (n - k * CHUNK) * FRAME) : c, k * CHUNK * FRAME));
      chunks = [];
      return out;
    },
  };
}

export function parseTake(buf) {
  const len = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  if (header.frame !== FRAME) throw new Error(`take has ${header.frame} floats a frame, this build expects ${FRAME}`);
  const data = new Float32Array(buf, 4 + len);
  return { header, frames: header.frames, at: i => data.subarray(i * FRAME, (i + 1) * FRAME) };
}

// Fit a frame recorded at one aspect into another: x positions (and block widths) are mapped from the window
// [x0, x1] of the live picture onto the full width of the target; sizes of discs, rings and strokes are kept.
export function remapX(f, x0, x1, targetHalf) {
  const xc = (x0 + x1) / 2, k = targetHalf / ((x1 - x0) / 2), mx = x => (x - xc) * k;
  for (let i = O.seg; i < O.seg + 208; i += 2) f[i] = mx(f[i]);
  for (let i = O.ctr; i < O.ctr + 4; i += 2) f[i] = mx(f[i]);
  for (let i = O.vel; i < O.vel + 4; i += 2) f[i] *= k;
  for (let i = O.rip; i < O.rip + 16; i += 4) f[i] = mx(f[i]);
  for (let i = O.seat; i < O.seat + 64; i += 4) f[i] = mx(f[i]);
  for (let m = 0; m < 16; m++) {
    const a = O.mA + m * 4, type = Math.round(f[O.mB + m * 4]);
    if (!type) continue;
    f[a] = mx(f[a]);
    if (type === 1) f[a + 2] = mx(f[a + 2]);       // stroke: second endpoint
    else if (type === 4) f[a + 2] *= k;            // block: half-width
  }
  return f;
}
