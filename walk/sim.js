// The stand-in visitor: walks the five-minute arc (corner, corner, corner, corner, centre, back to the first)
// and plays in each corner. The route runs on visitor time (the speed key scales it); the hands move in real
// time so the playing stays musical at any speed.

export const ARC_S = 300;
const WALK = 10, DWELL = 45;

export function route(room) {
  const c = room / 2, a = room * 0.11, b = room - a;
  const pts = [[a, a], [b, a], [b, b], [a, b]]; // front-left, front-right, rear-right, rear-left
  const segs = []; let t = 0, at = [c, c];
  const add = (to, dur, play) => { segs.push({ t0: t, t1: t + dur, from: at, to, play }); t += dur; at = to; };
  add([c, c], 10, false);
  for (const p of pts) { add(p, WALK, false); add(p, DWELL, true); }
  add([c, c], 8, false); add([c, c], 24, false);
  add(pts[0], 8, false); add(pts[0], ARC_S - t, true);
  return segs;
}

const ease = u => u * u * (3 - 2 * u);
export function demoVisitor(segs, simT, realT) {
  const t = simT % ARC_S, s = segs.find(g => t < g.t1) || segs[segs.length - 1];
  const u = ease(Math.min(1, (t - s.t0) / (s.t1 - s.t0)));
  let x = s.from[0] + (s.to[0] - s.from[0]) * u, y = s.from[1] + (s.to[1] - s.from[1]) * u;
  if (!s.play) return { x, y, hL: 0.12, hR: 0.12, h: 0.12, e: 0, phase: s.from === s.to ? 'standing' : 'walking' };
  x += 0.12 * Math.sin(realT * 0.4); y += 0.12 * Math.cos(realT * 0.31);
  const k = segs.indexOf(s);
  const hR = 0.5 + 0.3 * Math.sin(realT * 0.62 + k) + 0.17 * Math.sin(realT * 1.57 + 2 * k);
  const hL = 0.45 + 0.3 * Math.sin(realT * 0.5 + k + 2) + 0.1 * Math.sin(realT * 1.3);
  const e = Math.sin(realT * 0.52 + k * 1.7) > -0.72 ? 0.5 + 0.4 * Math.abs(Math.sin(realT * 0.9)) : 0.02; // phrases with breaths
  return { x, y, hL, hR, h: hR, e, phase: 'playing' };
}
