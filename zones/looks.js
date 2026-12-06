// Four looks, one event stream. A panel draws nothing but the notes that are sounding: each mark appears when
// its note starts, where it was played, and fades exactly as long as the note is heard.
// Role decides the kind of mark (1 ground tone, 2 ringing note, 3 pulse, 4 line, 5 accent); zone decides material and colour.
export const LOOKS = ['materials', 'light', 'ink', 'geometry'];
const TAU = Math.PI * 2;
const rnd = (seed, i) => { const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return x - Math.floor(x); };

// how loud the note is at this age, 0..1: the picture's only source of brightness
export function amp(e, age) {
  if (age < 0) return 0;
  if (!e.sus) return age > e.ring ? 0 : Math.pow(0.5, age / e.half) * Math.min(1, (e.ring - age) / (0.3 * e.ring));
  const end = e.cutAt != null ? Math.min(e.sus, e.cutAt - e.t) : Math.max(e.att, e.sus), rel = e.cutAt != null ? 0.15 : e.rel;
  if (age < e.att && age < end) return age / e.att;
  return age < end ? 1 : Math.max(0, 1 - (age - end) / rel);
}

export class Panel {
  // kind: 'ceiling' (the room from above) | 'circle' (the visitor's body, for one zone)
  constructor(canvas, cfg, { kind, zone = null }) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.cfg = cfg; this.kind = kind; this.zone = zone; this.grounds = {};
  }
  shows(e) { return this.kind === 'ceiling' || this.zone == null || e.zone === this.zone || e.zone === 1; }
  place(e) {
    const W = this.cv.width, H = this.cv.height, R = this.cfg.room;
    if (this.kind === 'ceiling') return [(e.x + e.bx * 0.4) / R.len * W, (e.y - (e.by - 0.3) * 0.45) / R.wid * H];
    const S = H * 0.135; return [W / 2 + e.bx * S, H / 2 - (e.by - 0.2) * S];
  }
  get U() { return this.kind === 'ceiling' ? this.cv.height * 0.085 : this.cv.height * 0.055; }
  hue(z) { return this.cfg.zones[z].hue; }

  // the still ground under the marks: three materials along the ceiling, one on a circle
  ground(look) {
    const size = this.cv.width + 'x' + this.cv.height, key = look + size;
    if (this.groundSize !== size) { this.grounds = {}; this.groundSize = size; }   // a resize drops the old bitmaps
    if (this.grounds[key]) return this.grounds[key];
    const c = document.createElement('canvas'); c.width = this.cv.width; c.height = this.cv.height;
    const g = c.getContext('2d'), W = c.width, H = c.height;
    const spans = this.kind === 'ceiling' ? [0, 1, 2].map(z => [z, z * W / 3, W / 3]) : [[this.zone ?? 1, 0, W]];
    g.fillStyle = look === 'ink' ? '#ece5d6' : '#000'; g.fillRect(0, 0, W, H);
    for (const [z, x0, w] of spans) {
      g.save(); g.beginPath(); g.rect(x0, 0, w, H); g.clip();
      const h = this.hue(z), u = H / 100;
      if (look === 'materials') {
        g.fillStyle = `hsl(${h},${z === 1 ? 12 : 35}%,${z === 1 ? 7 : 6}%)`; g.fillRect(x0, 0, w, H);
        g.lineWidth = Math.max(1, u * 0.12);
        if (z === 0) for (let i = 0; i < 70; i++) {            // wood grain
          g.strokeStyle = `hsla(${h},45%,${14 + 10 * rnd(i, 1)}%,0.5)`; g.beginPath();
          const y = rnd(i, 2) * H, a = u * (1 + 4 * rnd(i, 3)), f = 1 + 3 * rnd(i, 4);
          for (let x = 0; x <= w; x += w / 60) g.lineTo(x0 + x, y + a * Math.sin(x / w * TAU * f + i));
          g.stroke();
        } else if (z === 1) for (let i = 0; i < 260; i++) {     // hammered bronze
          g.strokeStyle = `hsla(${h},25%,${22 + 14 * rnd(i, 1)}%,0.45)`; g.beginPath();
          g.arc(x0 + rnd(i, 2) * w, rnd(i, 3) * H, u * (1 + 3 * rnd(i, 4)), rnd(i, 5) * TAU, rnd(i, 5) * TAU + 2); g.stroke();
        } else for (let i = 0; i < 46; i++) {                   // strings over dark felt
          g.strokeStyle = `hsla(${h + 30},40%,${20 + 12 * rnd(i, 1)}%,0.55)`; g.beginPath();
          const x = x0 + (i + 0.5) * w / 46; g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
        }
      } else if (look === 'light') {
        const gr = g.createLinearGradient(x0, 0, x0 + w, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, `hsla(${h},90%,50%,0.07)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x0, 0, w, H);
      } else if (look === 'ink') {
        g.fillStyle = `hsla(${h},35%,60%,0.06)`; g.fillRect(x0, 0, w, H);
        for (let i = 0; i < 900; i++) {                         // paper: long fibres, soft clouds, or flecks
          const x = x0 + rnd(i, 1 + z) * w, y = rnd(i, 2 + z) * H; g.strokeStyle = g.fillStyle = `rgba(90,70,40,${0.05 + 0.08 * rnd(i, 3)})`;
          g.lineWidth = Math.max(1, u * 0.1); g.beginPath();
          if (z === 0) { g.moveTo(x, y); g.lineTo(x + u * 6 * (rnd(i, 4) - 0.5), y + u * 1.5 * (rnd(i, 5) - 0.5)); g.stroke(); }
          else if (z === 1) { if (i % 12 === 0) { g.arc(x, y, u * (4 + 8 * rnd(i, 4)), 0, TAU); g.fillStyle = 'rgba(90,90,110,0.025)'; g.fill(); } }
          else { g.arc(x, y, u * 0.25 * (0.5 + rnd(i, 4)), 0, TAU); g.fill(); }
        }
      } else {
        g.fillStyle = g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1;
        const st = u * 4;
        if (z === 0) for (let x = st / 2; x < w; x += st) g.fillRect(Math.round(x0 + x), 0, 1, H);
        else if (z === 1) for (let x = st / 2; x < w; x += st) for (let y = st / 2; y < H; y += st) g.fillRect(Math.round(x0 + x), Math.round(y), 2, 2);
        else for (let x = st / 2; x < w; x += st * 2) for (let y = st / 2; y < H; y += st * 2) g.strokeRect(Math.round(x0 + x) + 0.5, Math.round(y) + 0.5, st, st);
      }
      g.restore();
    }
    return this.grounds[key] = c;
  }

  draw(events, byId, now, look) {
    const g = this.g, W = this.cv.width, H = this.cv.height, U = this.U;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.drawImage(this.ground(look), 0, 0);
    g.save();
    if (this.kind === 'circle') { g.beginPath(); g.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, TAU); g.clip(); }
    g.globalCompositeOperation = look === 'ink' ? 'multiply' : look === 'geometry' ? 'difference' : 'lighter';
    for (const e of events) {
      if (!this.shows(e)) continue;
      const age = now - e.t, a = amp(e, age); if (a <= 0.002) continue;
      const [x, y] = this.place(e), pe = e.prev && byId.get(e.prev), from = pe ? this.place(pe) : null;
      DRAW[look](g, { e, a, age, x, y, U, W, H, from, hue: this.hue(e.zone), fam: this.cfg.family[e.inst], sz: 1.45 - (e.midi - 30) / 75, ceiling: this.kind === 'ceiling' });
    }
    g.restore();
    if (this.kind === 'circle') {   // outside the round screen stays black
      g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, TAU); g.fill();
      g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    }
  }
}

function glow(g, x, y, r, col, a) {
  if (r <= 0 || a <= 0) return;
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, col.replace('A', a)); gr.addColorStop(0.35, col.replace('A', a * 0.35)); gr.addColorStop(1, col.replace('A', 0));
  g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function blot(g, x, y, r, seed, n = 22) {
  g.beginPath();
  for (let i = 0; i <= n; i++) { const k = i % n, rr = r * (0.8 + 0.4 * rnd(seed, k)), th = k / n * TAU; i ? g.lineTo(x + rr * Math.cos(th), y + rr * Math.sin(th)) : g.moveTo(x + rr * Math.cos(th), y + rr * Math.sin(th)); }
  g.fill();
}
const ROLE_SIZE = [0, 3.2, 1, 0.42, 1, 1.9];

const DRAW = {
  // 1. physical materials: struck metal and skins ripple, strings vibrate, breath is mist
  materials(g, { e, a, age, x, y, U, from, hue, fam, sz }) {
    const k = ROLE_SIZE[e.role] * sz, soft = e.role === 1 ? 0.45 : 1;
    if (fam === 'metal' || fam === 'skin' || fam === 'wood') {
      const n = e.role === 3 ? 1 : fam === 'metal' ? 4 : 2, speed = fam === 'metal' ? 0.9 : 1.6;
      if (fam !== 'metal') { g.fillStyle = `hsla(${hue},${fam === 'wood' ? 55 : 20}%,${fam === 'wood' ? 45 : 70}%,${0.5 * a * soft})`; g.beginPath();
        if (fam === 'wood') g.roundRect(x - U * k * 1.3, y - U * k * 0.3 + Math.sin(age * 50) * a * U * 0.08, U * k * 2.6, U * k * 0.6, U * 0.1);
        else g.arc(x, y, U * k * (0.8 + 0.1 * a * Math.sin(age * 38)), 0, TAU);
        g.fill(); }
      for (let i = 0; i < n; i++) {
        const r = U * k * (0.25 + speed * Math.max(0, age - i * 0.09) * (1.2 - 0.15 * i));
        g.strokeStyle = `hsla(${hue},${fam === 'metal' ? 30 : 45}%,${fam === 'metal' ? 82 : 65}%,${a * soft * (1 - i / (n + 1))})`;
        g.lineWidth = Math.max(1, U * 0.07 * (0.4 + a)); g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
      }
      if (fam === 'metal') glow(g, x, y, U * k * 0.5, `hsla(${hue},40%,90%,A)`, a * soft);
    } else if (fam === 'string') {
      const L = U * 4.5 * k, A = U * 0.4 * a * Math.min(1.5, k), f = 5 + (e.midi % 12) * 0.6, modes = e.role === 5 ? 2 : 1;
      g.lineWidth = Math.max(1, U * 0.05);
      for (const ph of [1, -1, 0.5]) {
        g.strokeStyle = `hsla(${hue + 10},50%,78%,${(ph === 0.5 ? 0.9 : 0.4) * Math.min(1, a * 2) * soft})`; g.beginPath();
        for (let i = 0; i <= 24; i++) { const s = i / 24; g.lineTo(x + A * ph * Math.sin(Math.PI * s * modes) * Math.sin(TAU * f * age), y - L / 2 + L * s); }
        g.stroke();
      }
    } else {   // breath: mist that drifts off the mouth of the note
      const n = e.role === 3 ? 2 : 7;
      for (let i = 0; i < n; i++) {
        const th = rnd(e.id, i) * TAU, d = U * k * (0.2 + age * 0.5 * (0.4 + rnd(e.id, i + 9))), t = from ? i / (n - 1) : 0;
        const bx = (from ? from[0] + (x - from[0]) * t : x) + d * Math.cos(th), by = (from ? from[1] + (y - from[1]) * t : y) + d * Math.sin(th) * 0.6;
        glow(g, bx, by, U * k * (0.9 + age * 0.35), `hsla(${hue},25%,85%,A)`, 0.2 * a * soft);
      }
    }
    if (e.role === 5 && age < 0.3) { g.strokeStyle = `hsla(${hue},60%,90%,${1 - age / 0.3})`; g.lineWidth = U * 0.06; g.beginPath(); g.arc(x, y, U * (0.5 + age * 14), 0, TAU); g.stroke(); }
  },
  // 2. light only: every note a flare in a dark room
  light(g, { e, a, age, x, y, U, from, hue, sz }) {
    const col = `hsla(${hue + (e.midi % 12) * 1.5},95%,62%,A)`;
    if (e.role === 1) return glow(g, x, y, U * 9 * sz, col, 0.3 * a);
    if (e.role === 3) return glow(g, x, y, U * 0.5, `hsla(${hue},60%,85%,A)`, a);
    if (e.role === 4) {
      const [fx, fy] = from || [x - U * 2, y];
      for (const [w, al, l] of [[0.9, 0.12, 62], [0.35, 0.35, 70], [0.08, 0.9, 92]]) { g.strokeStyle = `hsla(${hue},95%,${l}%,${al * a})`; g.lineWidth = U * w; g.lineCap = 'round'; g.beginPath(); g.moveTo(fx, fy); g.lineTo(x, y); g.stroke(); }
      return glow(g, x, y, U * 1.6, col, 0.6 * a);
    }
    const r = U * (e.role === 5 ? 3.4 : 1.1 + 1.6 * e.vel) * sz;
    glow(g, x, y, r, col, a); glow(g, x, y, r * 0.22, 'hsla(0,0%,100%,A)', a);
    g.strokeStyle = `hsla(${hue},90%,85%,${0.7 * a})`; g.lineWidth = Math.max(1, U * 0.03);
    if (e.role === 5) { for (let i = 0; i < 12; i++) { const th = rnd(e.id, i) * TAU, L = U * (2 + 5 * rnd(e.id, i + 20)) * (0.3 + 0.7 * a); g.beginPath(); g.moveTo(x, y); g.lineTo(x + L * Math.cos(th), y + L * Math.sin(th)); g.stroke(); } }
    else { g.beginPath(); g.moveTo(x - r * 1.6 * a, y); g.lineTo(x + r * 1.6 * a, y); g.stroke(); }
  },
  // 3. ink and paint: every note a brush mark that bleeds while it rings and is gone when it is silent
  ink(g, { e, a, age, x, y, U, from, hue, sz }) {
    const bleed = 0.6 + 0.5 * (1 - Math.exp(-age * 1.6)), al = Math.pow(a, 0.6), ink = (l, o) => `hsla(${hue},${hue === 40 ? 55 : 65}%,${l}%,${o})`;
    if (e.role === 1) { g.fillStyle = ink(55, 0.28 * al); return blot(g, x, y, U * 5.5 * sz * bleed, e.id, 14); }
    if (e.role === 3) { g.strokeStyle = ink(22, 0.8 * al); g.lineWidth = U * 0.16; g.lineCap = 'round'; const th = rnd(e.id, 1) * 0.8 - 0.4 - 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + U * 0.5 * Math.cos(th), y + U * 0.5 * Math.sin(th)); return g.stroke(); }
    if (e.role === 4) {
      const [fx, fy] = from || [x - U * 1.5, y + U * 0.3], mx = (fx + x) / 2 + (rnd(e.id, 2) - 0.5) * U, my = (fy + y) / 2 - U * 0.6;
      g.lineCap = 'round';
      for (const [w, o, off] of [[0.75, 0.5, 0], [0.12, 0.5, 0.42], [0.08, 0.4, -0.38]]) { g.strokeStyle = ink(26, o * al); g.lineWidth = U * w * bleed; g.beginPath(); g.moveTo(fx, fy + U * off); g.quadraticCurveTo(mx, my + U * off, x, y + U * off); g.stroke(); }
      return;
    }
    const r = U * (e.role === 5 ? 1.7 : 0.45 + 0.75 * e.vel) * sz;
    g.fillStyle = ink(45, 0.35 * al); blot(g, x, y, r * 1.5 * bleed, e.id + 3);
    g.fillStyle = ink(22, 0.85 * al); blot(g, x, y, r * bleed * 0.85, e.id);
    if (e.role === 5) for (let i = 0; i < 16; i++) { const th = rnd(e.id, i) * TAU, d = r * (1.4 + 3.5 * rnd(e.id, i + 30)) * (1 - Math.exp(-age * 9)); g.beginPath(); g.arc(x + d * Math.cos(th), y + d * Math.sin(th), U * 0.05 + U * 0.16 * rnd(e.id, i + 50), 0, TAU); g.fill(); }
  },
  // 4. stark geometry: black and white, hard edges; zone 1 lines, zone 2 circles, zone 3 squares
  geometry(g, { e, a, age, x, y, U, W, H, sz }) {
    g.fillStyle = g.strokeStyle = '#fff'; const z = e.zone, px = Math.max(1, Math.round(U * 0.04));
    x = Math.round(x); y = Math.round(y);
    const prim = (s, fill) => {
      if (s < 1) return; g.lineWidth = px;
      if (z === 0) { fill ? g.fillRect(x - s * 0.18, y - s * 2, s * 0.36, s * 4) : g.fillRect(x, y - s * 2, px, s * 4); }
      else if (z === 1) { g.beginPath(); g.arc(x, y, s, 0, TAU); fill ? g.fill() : g.stroke(); }
      else fill ? g.fillRect(x - s, y - s, 2 * s, 2 * s) : g.strokeRect(x - s + 0.5, y - s + 0.5, 2 * s, 2 * s);
    };
    if (e.role === 1) { const n = Math.ceil(a * 9); for (let i = 1; i <= n; i++) { if (z === 0) g.fillRect(x + (i - 5) * U * 0.9, 0, px, H); else { const s = U * i * 0.75; g.lineWidth = px; g.beginPath(); z === 1 ? g.arc(x, y, s, 0, TAU) : g.rect(x - s, y - s, 2 * s, 2 * s); g.stroke(); } } return; }
    if (e.role === 2) return prim(U * (0.3 + 1.5 * a) * sz, false);
    if (e.role === 3) return a > 0.25 ? prim(U * 0.22, true) : 0;
    if (e.role === 4) { g.fillRect(0, y, W, Math.max(1, Math.round(U * 0.14 * a))); return g.fillRect(x - U * 0.4, y - U * 0.4 * a, U * 0.8, U * 0.8 * a); }
    if (age < 0.06 && !e.n) g.fillRect(0, 0, W, H);
    prim(U * 2.6 * a * sz, true);
  },
};
