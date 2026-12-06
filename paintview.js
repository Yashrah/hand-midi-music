// Orchestrator picture, painted: the paint engine of visuals.js driven by the conducted stems instead of hand notes.
// Each stem lays pigment where it sits in the room (its bearing), as much as it is loud and on its own beat;
// the conductor's two arms are the brushes that drag it; a caught stem and every strong beat send a ring out.
// Same interface as roomview.js and just as deterministic: the picture is a function of (view, t, dt) only.
import { lookById, createPainter } from './visuals.js';

const NSEG = 4, D2R = Math.PI / 180;
export const ORCH_LOOKS = ['stream', 'watercolor', 'fire', 'ink', 'oil', 'scratch', 'shadow', 'strobe'];
const TRACK_LOOK = { 'mrt-orchestra': 'stream', 'mrt-grand': 'oil', 'mrt-house': 'strobe', builtin: 'watercolor' };
// a track names its look in track.json ("look": "fire"); otherwise by the table above
export const lookFor = track => (ORCH_LOOKS.includes(track?.look) ? track.look : TRACK_LOOK[track?.name]) || 'watercolor';

const clamp01 = v => Math.max(0, Math.min(1, v)), lerp = (a, b, k) => a + (b - a) * k;
const mix3 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
function hsl(h, s, l) {
  const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
// a stem's pigment: from the look's own colours when it has them, so every look keeps its character
function stemColor(L, s, i, n) {
  if (L.palette) return L.palette[i % L.palette.length];
  if (L.pig) return mix3(L.pig[0], L.pig[1], n > 1 ? i / (n - 1) : 0);
  return hsl(s.hue ?? 0, 0.8, L.blend === 1 ? 0.35 : 0.55);
}

export function createPaintView(canvas, { surface = 'ceiling', rot = 0, mirror = false, res = 1, look = 'watercolor' } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL 2 unavailable');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const painter = createPainter(gl, NSEG);
  const seg = new Float32Array(NSEG * 2 * 4), hand = new Float32Array(6), vel = new Float32Array(4), ctr = new Float32Array(4), col = new Float32Array(6);
  const rip = new Float32Array(16), seat = new Float32Array(64), seatCol = new Float32Array(48);
  const round = surface !== 'ceiling';
  let L0 = lookById(look) || lookById('watercolor'), energy = 0, rips = [], prevEnv = [], prevCaught = false, prevTip = [null, null], ph = [];

  return {
    get look() { return L0.id; },
    setLook(id) { const l = lookById(id); if (l && l.id !== 'orb') { L0 = l; painter.clear(); } return L0.id; },
    nextLook() { return this.setLook(ORCH_LOOKS[(ORCH_LOOKS.indexOf(L0.id) + 1) % ORCH_LOOKS.length]); },
    resize() {
      const d = Math.min(2, window.devicePixelRatio || 1) * res;
      const w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    },
    draw(view, t, dt) {
      this.resize();
      const w = canvas.width, h = canvas.height, m = Math.min(w, h), ax = w / m / 2, ay = h / m / 2;
      const stems = (view?.stems || []).slice(0, 5), n = stems.length;
      // bearing 0 points up, degrees clockwise; the ceiling stretches the circle of bearings to its own shape
      const at = (deg, r) => { const th = ((mirror ? -deg : deg) + rot) * D2R; return round ? [Math.sin(th) * r * 0.42, Math.cos(th) * r * 0.42] : [Math.sin(th) * r * ax * 0.9, Math.cos(th) * r * ay * 0.9]; };

      let sum = 0, pulse = 0;
      seat.fill(0); seatCol.fill(0);
      stems.forEach((s, i) => {
        const lv = clamp01(s.lv ?? 0), env = clamp01(s.env ?? 0), c = stemColor(L0, s, i, n), sel = view?.sel === i ? 1.3 : 1;
        sum += lv * (0.5 + 0.5 * env); pulse = Math.max(pulse, lv * env);
        // three small brushes per section that travel around its seat, faster as it sounds: they leave strokes, not a blob
        ph[i] = (ph[i] ?? i * 2.1) + dt * (0.25 + 1.6 * lv * (0.4 + env));
        const q = ph[i], [cx, cy] = at(s.bearing, 0.6), R = (round ? 0.2 : 0.42 * ay) * (0.5 + 0.8 * lv);
        [[1, 1.31, 0, 1, 1], [-0.73, 0.57, 2.1, 0.7, 0.75], [0.41, -1.13, 4.2, 0.6, 0.6]].forEach(([fa, fb, o, a, rad], j) => {
          const k = i * 3 + j, x = cx + R * (round ? 1 : 2.2) * Math.sin(q * fa + o), y = cy + R * Math.sin(q * fb + o * 1.3);
          seat.set([x, y, lv * (0.5 + 1.5 * env) * 3 * a * sel, (0.03 + 0.05 * lv) * rad * (L0.fire ? 2.2 : 1)], k * 4); seatCol.set(c, k * 3);
        });
        if (lv > 0.25 && env > 0.6 && (prevEnv[i] ?? 0) <= 0.6) rips.push({ p: at(s.bearing, 0.72), age: 0, amp: 0.4 + 0.6 * lv });
        prevEnv[i] = env;
      });
      if (view?.caught && !prevCaught && view.sel >= 0 && stems[view.sel]) rips.push({ p: at(stems[view.sel].bearing, 0.72), age: 0, amp: 1 });
      prevCaught = !!view?.caught;
      const target = clamp01((n ? sum / n : 0) * 1.6 + 0.3 * (view?.tutti ?? 0));
      energy += (target - energy) * Math.min(1, dt * (target > energy ? 1.5 : 0.5));

      rips = rips.filter(r => (r.age += dt) < 2.5).slice(-4);
      rip.fill(0); rips.forEach((r, i) => rip.set([r.p[0], r.p[1], r.age, r.amp], i * 4));

      // the conductor: two arms from the middle, pointing where they face, as long as they are raised, as wide as they are open
      const seen = !!view?.seen, on = !!view?.on, lift = clamp01(view?.lift ?? 0), spread = clamp01(view?.spread ?? 0);
      const selC = view?.sel >= 0 && stems[view.sel] ? stemColor(L0, stems[view.sel], view.sel, n) : null;
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1, a = ((mirror ? -(view?.yaw ?? 0) : (view?.yaw ?? 0)) + rot) * D2R + side * (0.25 + 0.9 * spread);
        const len = (0.2 + 0.6 * lift) * (round ? 0.8 : 2 * ax), sx = Math.cos(a) * side * 0.03, sy = -Math.sin(a) * side * 0.03;
        const dx = Math.sin(a) * len, dy = Math.cos(a) * len, bend = side * 0.06 * len;
        const pt = u => [sx + dx * u + Math.cos(a) * bend * Math.sin(Math.PI * u), sy + dy * u - Math.sin(a) * bend * Math.sin(Math.PI * u)];
        for (let i = 0; i < NSEG; i++) seg.set([...pt(i / NSEG), ...pt((i + 1) / NSEG)], (k * NSEG + i) * 4);
        const tip = pt(1), pv = prevTip[k];
        let vx = pv && dt > 0 ? (tip[0] - pv[0]) / dt : 0, vy = pv && dt > 0 ? (tip[1] - pv[1]) / dt : 0;
        const sp = Math.hypot(vx, vy); if (sp > 3) { vx *= 3 / sp; vy *= 3 / sp; }
        prevTip[k] = seen ? tip : null;
        vel.set([vx, vy], k * 2); ctr.set(tip, k * 2);
        hand.set([0.06 + 0.05 * lift, seen ? (on ? 1 : 0.5) : 0, on ? 0.4 + 1.6 * lift + Math.min(1.5, sp) : 0.15], k * 3);
        col.set(L0.pig ? L0.pig[k] : selC ? (k ? mix3(selC, [1, 1, 1], 0.25) : selC) : stemColor(L0, stems[k] || {}, k, n), k * 3);
      }

      // the looks bend with how much is sounding, as they do with the mood on the playing page
      let L = { ...L0, seats: 1, hand: L0.hand || 0.6, rip: Math.max(L0.rip ?? 1, 0.5) };
      if (L0.fire) L = { ...L, heat: clamp01(0.35 + 0.9 * energy), stream: L0.stream * (0.5 + 2.5 * energy), persist: lerp(0.02, 0.22, energy), flow: L0.flow * (0.6 + 0.9 * energy) };
      else if (L0.nature) L = { ...L, bg: mix3(L0.bg, L0.bgHigh, energy), stream: L0.stream * (0.3 + 1.7 * energy), flow: L0.flow * (0.5 + 1.5 * energy), ambient: L0.ambient * (0.5 + energy) };
      painter.render({ look: L, t, dt, w, h, seg, hand, vel, ctr, col, rip, seat, seatCol, pulse });
    },
  };
}
