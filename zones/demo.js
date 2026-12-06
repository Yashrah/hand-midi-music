// The stand-in visitor: stands, moves a little, keeps moving, opens the arms wide, makes sudden moves,
// then walks through all three zones and comes to rest. Pure function of time (seconds), loops every LOOP s.
export const LOOP = 78;
const ss = (a, b, t) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const JABS = [32.6, 33.9, 35.2, 36.4, 46.2, 48.1, 58.0, 60.1, 61.6];
const KICKS = [34.6, 47.2, 59.2];
// returns { kp: 13 x {x, y, s} in a 1 x 1 image, x, y in room metres, phase }
export function demoVisitor(time, room) {
  const t = ((time % LOOP) + LOOP) % LOOP, s = Math.sin, P = 2 * Math.PI;
  // where along the room: zone 1, walk, zone 2, walk, zone 3
  const u = 0.14 + 0.36 * ss(37, 41.5, t) + 0.36 * ss(49, 53.5, t);
  const walking = (t > 37 && t < 41.5) || (t > 49 && t < 53.5);
  const phase = t < 5 ? 'standing still' : t < 12 ? 'small movement' : t < 24 ? 'continued movement' : t < 32 ? 'smooth, wide movement' : t < 37 ? 'sudden movement'
    : walking ? 'walking on' : t < 49 ? 'zone 2: wide, then sudden' : t < 63 ? 'zone 3: wide, then sudden' : t < 66 ? 'small movement' : 'standing still';
  const small = ss(5, 6, t) * (1 - ss(11.5, 12.5, t)) + ss(62.5, 63.5, t) * (1 - ss(65.5, 66.5, t));
  const cont = ss(11.5, 12.5, t) * (1 - ss(23.5, 24.5, t)) + ss(32, 32.5, t) * (1 - ss(40.5, 41.5, t)) + ss(49, 49.5, t) * (1 - ss(53, 54, t));
  const wide = ss(23.5, 24.5, t) * (1 - ss(32, 32.5, t)) + ss(40.5, 41.5, t) * (1 - ss(48.5, 49.3, t)) + ss(53, 54, t) * (1 - ss(62.5, 63.5, t));
  let aR = 0.15 + small * (0.45 + 0.4 * s(P * 0.35 * t)) + cont * (0.55 + 0.4 * s(P * 0.45 * t)) + wide * (1.75 + 0.5 * s(P * 0.22 * t));
  let aL = 0.15 + cont * (0.45 + 0.35 * s(P * 0.37 * t + 1)) + wide * (1.75 + 0.5 * s(P * 0.22 * t + 2.2));
  for (const j of JABS) { const d = t - j; if (d > 0 && d < 0.7) { const k = d < 0.07 ? d / 0.07 : 1 - (d - 0.07) / 0.63; (JABS.indexOf(j) % 2 ? (aL += 1.1 * k) : (aR += 1.1 * k)); } }
  let kick = 0; for (const j of KICKS) { const d = t - j; if (d > 0 && d < 0.6) kick = d < 0.09 ? d / 0.09 : 1 - (d - 0.09) / 0.51; }
  const T = 0.16, cx = 0.1 + 0.8 * u + cont * 0.012 * s(P * 0.5 * t), hy = 0.62 + (walking ? 0.006 * s(P * 3.2 * t) : 0);
  const sh = { x: cx, y: hy - T };
  const arm = (side, a) => {
    const s0 = { x: cx + side * T * 0.4, y: sh.y }, L = T * 0.62;
    const el = { x: s0.x + side * L * s(a), y: s0.y + L * Math.cos(a) }, b = a + 0.25;
    return [s0, el, { x: el.x + side * L * s(b), y: el.y + L * Math.cos(b) }];
  };
  const [ls, le, lw] = arm(-1, aL), [rs, re, rw] = arm(1, aR);
  const leg = (side, ph) => {
    const h = { x: cx + side * T * 0.25, y: hy }, st = walking ? s(P * 1.6 * t + ph) : 0, k = side > 0 ? kick : 0;
    const an = { x: h.x + st * T * 0.35 + side * k * T * 0.9, y: hy + T * 1.6 - Math.max(0, st) * T * 0.12 - k * T * 0.5 };
    return [h, { x: (h.x + an.x) / 2 + side * 0.01, y: (h.y + an.y) / 2 }, an];
  };
  const [lh, lk, la] = leg(-1, 0), [rh, rk, ra] = leg(1, Math.PI);
  const kp = [{ x: cx, y: sh.y - T * 0.45 }, ls, rs, le, re, lw, rw, lh, rh, lk, rk, la, ra].map(p => ({ x: p.x, y: p.y, s: 0.9 }));
  return { kp, x: u * room.len, y: room.wid * (0.5 + 0.12 * s(P * 0.05 * t)), phase, t };
}
