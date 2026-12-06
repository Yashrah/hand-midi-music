// Two different pictures of the same state. Ceiling: the room from above (pools, path, loops as rings).
// Circle: one section as a figure, the visitor while they play it and its looping echo afterwards.

import { FAMILIES } from './audio.js';
import { STEPS } from './engine.js';

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`;
const TAU = Math.PI * 2;
const pitchN = (f, n) => (n - f.range[0]) / (f.range[1] - f.range[0]);

export class Ceiling {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.path = document.createElement('canvas'); this.rings = []; this.seen = [-1, -1, -1, -1]; this.last = null; this.fadeAt = 0; }
  xy(S, x, y) { const w = this.cv.width, h = this.cv.height, px = w * 0.07, py = h * 0.14; return [px + x / S.room * (w - 2 * px), py + y / S.room * (h - 2 * py)]; }
  draw(S, now) {
    const { cv, g, path } = this, w = cv.width, h = cv.height;
    if (path.width !== w || path.height !== h) { path.width = w; path.height = h; this.last = null; }
    const pg = path.getContext('2d'), [vx, vy] = this.xy(S, S.v.x, S.v.y);
    // the path: drawn once, fading over minutes, tinted by the corner it was nearest
    if (this.last && Math.hypot(vx - this.last[0], vy - this.last[1]) < w * 0.2) {
      let bi = 0; S.k.forEach((k, i) => { if (k.prox > S.k[bi].prox) bi = i; });
      const mix = Math.min(1, S.k[bi].prox * 1.3), c = FAMILIES[bi].color.map(v => Math.round(255 + (v - 255) * mix));
      pg.strokeStyle = rgba(c, 0.8); pg.lineWidth = h * 0.006; pg.lineCap = 'round';
      pg.beginPath(); pg.moveTo(...this.last); pg.lineTo(vx, vy); pg.stroke();
    }
    this.last = [vx, vy];
    if (now - this.fadeAt > 1500) { this.fadeAt = now; pg.globalCompositeOperation = 'destination-out'; pg.fillStyle = 'rgba(0,0,0,0.02)'; pg.fillRect(0, 0, w, h); pg.globalCompositeOperation = 'source-over'; }

    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#04050a'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    // the held low note: a slow ring in the middle
    const [cx, cy] = this.xy(S, S.room / 2, S.room / 2), br = 0.5 + 0.5 * Math.sin(now / 2600);
    g.strokeStyle = `rgba(150,160,190,${0.07 + 0.06 * br})`; g.lineWidth = h * 0.004;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(cx, cy, h * (0.08 + 0.06 * i + 0.02 * br), 0, TAU); g.stroke(); }
    const step = Math.floor(S.p) % STEPS;
    S.k.forEach((k, i) => {
      const f = FAMILIES[i], [x, y] = this.xy(S, i % 2 ? S.room : 0, i >= 2 ? S.room : 0);
      const sounding = k.pl * (k.n != null ? 1 : 0.35) + k.bl, beat = Math.exp(-Math.max(0, S.p - k.on) * 0.5);
      const R = h * (0.2 + 0.5 * Math.min(1, sounding) + 0.06 * beat * k.pl);
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, rgba(f.color, 0.1 + 0.75 * Math.min(1, sounding))); gr.addColorStop(0.5, rgba(f.color, 0.05 + 0.22 * Math.min(1, sounding))); gr.addColorStop(1, rgba(f.color, 0));
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
      if (k.on !== this.seen[i] && k.n != null) { this.seen[i] = k.on; this.rings.push({ i, x, y, t: now, n: pitchN(f, k.n), a: k.pl }); }
      // the phrase held in this corner: one dot per eighth note, further out = higher
      const r0 = h * 0.13, r1 = h * 0.2;
      k.loop.forEach((e, s) => {
        if (!e) return;
        const a = s / STEPS * TAU - Math.PI / 2, r = r0 + r1 * pitchN(f, e[0]), on = s === step;
        g.fillStyle = rgba(f.color, (on ? 1 : 0.5) * (0.25 + 0.75 * k.st));
        g.beginPath(); g.arc(x + r * Math.cos(a), y + r * Math.sin(a), h * (on ? 0.014 : 0.007), 0, TAU); g.fill();
      });
      if (k.st > 0 || k.live) { const a = (S.p % STEPS) / STEPS * TAU - Math.PI / 2; g.strokeStyle = rgba(f.color, 0.35); g.lineWidth = h * 0.003;
        g.beginPath(); g.moveTo(x + r0 * 0.8 * Math.cos(a), y + r0 * 0.8 * Math.sin(a)); g.lineTo(x + (r0 + r1) * Math.cos(a), y + (r0 + r1) * Math.sin(a)); g.stroke(); }
    });
    this.rings = this.rings.filter(r => now - r.t < 2500);
    for (const r of this.rings) { const u = (now - r.t) / 2500; g.strokeStyle = rgba(FAMILIES[r.i].color, (1 - u) * 0.6 * r.a); g.lineWidth = h * 0.004;
      g.beginPath(); g.arc(r.x, r.y, h * (0.05 + (0.3 + 0.5 * r.n) * u), 0, TAU); g.stroke(); }
    g.drawImage(path, 0, 0);
    const hg = g.createRadialGradient(vx, vy, 0, vx, vy, h * 0.06);
    hg.addColorStop(0, 'rgba(255,255,255,0.95)'); hg.addColorStop(0.25, 'rgba(255,255,255,0.5)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hg; g.beginPath(); g.arc(vx, vy, h * 0.06, 0, TAU); g.fill();
    g.globalCompositeOperation = 'source-over';
  }
}

// joints of a simple standing figure, unit space: x -0.5..0.5, y 0 (top) .. 1 (feet)
function figure(hL, hR, sway) {
  const sh = [[-0.13 + sway, 0.27], [0.13 + sway, 0.27]], hip = [[-0.085, 0.56], [0.085, 0.56]];
  const arm = (s, side, h) => { const a = (h - 0.42) * Math.PI * 0.95, L = 0.15;
    const el = [s[0] + side * L * Math.cos(a * 0.7) * 0.9, s[1] - L * Math.sin(a * 0.7) + 0.02];
    return [s, el, [el[0] + side * L * Math.cos(a), el[1] - L * Math.sin(a)]]; };
  return { head: [sway * 1.3, 0.13], sh, hip, armL: arm(sh[0], -1, hL), armR: arm(sh[1], 1, hR),
    legL: [hip[0], [-0.1, 0.78], [-0.11, 0.98]], legR: [hip[1], [0.1, 0.78], [0.11, 0.98]] };
}
function strokeFigure(g, F, cx, top, H, color, alpha, fill) {
  const P = p => [cx + p[0] * H, top + p[1] * H];
  g.strokeStyle = g.fillStyle = rgba(color, alpha); g.lineCap = g.lineJoin = 'round';
  const limb = (pts, wd) => { g.lineWidth = H * wd; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.stroke(); };
  if (fill) {
    g.beginPath(); [F.sh[0], F.sh[1], F.hip[1], F.hip[0]].forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.closePath();
    g.lineWidth = H * 0.075; g.stroke(); g.fill();
    limb(F.armL, 0.05); limb(F.armR, 0.05); limb(F.legL, 0.062); limb(F.legR, 0.062);
    g.beginPath(); g.arc(...P(F.head), H * 0.07, 0, TAU); g.fill();
  } else {
    limb([F.sh[0], F.sh[1], F.hip[1], F.hip[0], F.sh[0]], 0.012); limb(F.armL, 0.012); limb(F.armR, 0.012); limb(F.legL, 0.012); limb(F.legR, 0.012);
    g.lineWidth = H * 0.012; g.beginPath(); g.arc(...P(F.head), H * 0.07, 0, TAU); g.stroke();
  }
}

export class Circle {
  constructor(canvas, follows, label = true) { this.cv = canvas; this.g = canvas.getContext('2d'); this.follows = follows; this.label = label; this.cur = follows[0]; this.pose = [0.15, 0.15]; this.sparks = []; this.seen = -1; }
  draw(S, now) {
    const { cv, g } = this, w = cv.width, h = cv.height, cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2;
    // which of this circle's corners to show: the one being played, else the loudest
    let best = this.cur, bs = -1;
    for (const i of this.follows) { const k = S.k[i], sc = (k.live ? 10 : 0) + k.pl + k.bl * 0.5 + (i === this.cur ? 0.05 : 0); if (sc > bs) { bs = sc; best = i; } }
    this.cur = best;
    const k = S.k[best], f = FAMILIES[best], step = Math.floor(S.p) % STEPS, has = k.loop.some(Boolean);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
    const lvl = Math.min(1, k.pl * (k.n != null ? 1 : 0.4) + k.bl), beat = Math.exp(-Math.max(0, S.p - k.on) * 0.6);
    const bg = g.createRadialGradient(cx, cy * 1.1, 0, cx, cy, R);
    bg.addColorStop(0, rgba(f.color, 0.05 + 0.22 * lvl + 0.1 * beat * k.pl)); bg.addColorStop(1, rgba(f.color, 0.02));
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    // the phrase as a score bent round the rim: one arc per eighth note, further in = higher
    const rim = R * 0.93, band = R * 0.2;
    g.lineCap = 'butt';
    k.loop.forEach((e, s) => {
      if (!e) return;
      const a0 = s / STEPS * TAU - Math.PI / 2, r = rim - band * pitchN(f, e[0]), on = s === step;
      g.strokeStyle = rgba(f.color, (on ? 1 : 0.45) * (0.2 + 0.8 * (k.live ? 1 : k.st))); g.lineWidth = R * (on ? 0.028 : 0.014);
      g.beginPath(); g.arc(cx, cy, r, a0 + 0.01, a0 + TAU / STEPS - 0.01); g.stroke();
    });
    const pa = (S.p % STEPS) / STEPS * TAU - Math.PI / 2;
    g.strokeStyle = rgba(f.color, 0.5); g.lineWidth = R * 0.004; g.beginPath(); g.moveTo(cx + (rim - band) * Math.cos(pa), cy + (rim - band) * Math.sin(pa)); g.lineTo(cx + rim * Math.cos(pa), cy + rim * Math.sin(pa)); g.stroke();
    // the figure
    const H = R * 1.15, top = cy - H * 0.52, sway = 0.012 * Math.sin(now / 900);
    let target = [0.13, 0.13];
    if (k.live) target = [S.v.hL, S.v.hR];
    else if (has) { for (let j = 0; j < STEPS; j++) { const e = k.loop[(step - j + STEPS) % STEPS]; if (e) { target = j < 3 ? [e[3], e[4]] : [e[3] * 0.6, e[4] * 0.6]; break; } } }
    this.pose = this.pose.map((p, i) => p + (target[i] - p) * 0.12);
    const F = figure(this.pose[0], this.pose[1], sway), P = p => [cx + p[0] * H, top + p[1] * H];
    if (k.live) {
      g.shadowColor = rgba(f.color, 0.9); g.shadowBlur = R * (0.05 + 0.08 * beat);
      strokeFigure(g, F, cx, top, H, f.color, 0.55 + 0.4 * S.v.e, true); g.shadowBlur = 0;
    } else if (has) {
      // the echo: hollow outlines that drift apart, fainter as the part fades
      for (let j = 3; j >= 0; j--) { const d = j * (0.018 + 0.012 * Math.sin(now / 1300 + j));
        strokeFigure(g, figure(this.pose[0] - j * 0.03, this.pose[1] - j * 0.03, sway + (j % 2 ? d : -d)), cx, top, H * (1 + j * 0.035), f.color, (0.2 + 0.7 * k.st) * (1 - j * 0.22) * (0.5 + 0.5 * beat), false); }
    } else strokeFigure(g, F, cx, top, H, f.color, 0.05 + 0.5 * k.bl, false);
    // each note leaves the hand as a spark that rises to its place on the rim
    if (k.on !== this.seen && k.n != null) { this.seen = k.on; const hand = P(this.pose[1] >= this.pose[0] ? F.armR[2] : F.armL[2]);
      this.sparks.push({ x: hand[0], y: hand[1], t: now, a: (k.on % STEPS) / STEPS * TAU - Math.PI / 2, r: rim - band * pitchN(f, k.n), lv: k.live ? 1 : k.st }); }
    this.sparks = this.sparks.filter(s => now - s.t < 1400);
    for (const s of this.sparks) { const u = (now - s.t) / 1400, q = 1 - (1 - u) * (1 - u), x = s.x + (cx + s.r * Math.cos(s.a) - s.x) * q, y = s.y + (cy + s.r * Math.sin(s.a) - s.y) * q;
      g.fillStyle = rgba(f.color, (1 - u) * (0.3 + 0.7 * s.lv)); g.beginPath(); g.arc(x, y, R * (0.02 - 0.012 * u), 0, TAU); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    if (this.label) { g.fillStyle = rgba(f.color, 0.75); g.textAlign = 'center'; g.font = `${Math.round(R * 0.05)}px system-ui, sans-serif`;
      g.fillText(`${f.name.toUpperCase()}  ·  ${k.live ? 'you are playing' : has ? 'the phrase left here' : 'waiting'}`, cx, cy + R * 0.66); }
    g.restore();
  }
}
