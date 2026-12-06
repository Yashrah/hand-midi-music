// Four visual treatments of the same events. A Stage draws one room surface on a 2D canvas: 'ceiling' shows
// all four sections where their speakers are, with the conductor's hands in the middle; a circle shows the
// sections it is given. Every mark is one sounding note (note()); state() carries the conductor.
// Looks: 0 materials (strings vibrate, struck skins ripple, breath is mist), 1 light, 2 ink, 3 black-and-white geometry.

export const LOOKS = ['materials', 'light', 'ink', 'geometry'];
const TAU = Math.PI * 2;
const KIND = { timpani: 'strike', snare: 'strike', bass_drum: 'strike', cymbal: 'strike', tam_tam: 'strike', orchestral_harp: 'pluck', church_organ: 'breath' };
const kindOf = ev => KIND[ev.inst] || (ev.sec === 0 && ev.flags & 40 ? 'pluck' : ['bow', 'breath', 'brass', 'strike'][ev.sec]);
const HUE = [205, 140, 38, 4];
const INK = ['#16181d', '#1d3557', '#6b3a12', '#a3201a'];
const rnd = s => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export class Stage {
  // sections: which sections this surface shows (indices), or null for all four in the room's corners
  constructor(canvas, { panel = 'ceiling', sections = null, look = 0 } = {}) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.panel = panel; this.sections = sections; this.look = look;
    this.marks = []; this.S = { gains: [1, 1, 1, 1], hands: null, yaw: 0, sel: -1, beat: 0, bar: 0, go: 0, dyn: 0.5 };
    this.paper = document.createElement('canvas'); this.trail = []; this.n = 0; this.flash = [0, 0, 0, 0];
  }
  setLook(i) { this.look = ((i % LOOKS.length) + LOOKS.length) % LOOKS.length; this.marks.length = 0; this.paperReady = false; }
  // where a section lives on this surface: centre and radius in pixels
  region(sec) {
    const W = this.cv.width, H = this.cv.height;
    if (this.panel !== 'ceiling' || this.sections) return { x: W / 2, y: H / 2, r: Math.min(W, H) * 0.46 };
    const left = sec === 0 || sec === 3, front = sec === 0 || sec === 1;      // strings FL, woodwinds FR, brass RR, battery RL
    return { x: W * (left ? 0.2 : 0.8), y: H * (front ? 0.29 : 0.71), r: H * 0.27 };
  }
  note(ev, now) {
    if (this.sections && !this.sections.includes(ev.sec)) return;
    const R = this.region(ev.sec), id = ++this.n, u = Math.max(0, Math.min(1, (ev.midi - 28) / 70));
    const a = rnd(id) * TAU, rr = Math.sqrt(rnd(id + 0.5)) * R.r * 0.8;
    this.marks.push({ ...ev, id, u, kind: kindOf(ev), born: now, x: R.x + Math.cos(a) * rr, y: R.y + Math.sin(a) * rr, R, px: null });
    if (this.marks.length > 500) this.marks.splice(0, this.marks.length - 500);
  }
  state(s) { this.S = s; }
  // loudness a mark is drawn at: the note's own level times what the conductor made of its section
  amp(m) { return Math.min(1.6, m.level * (m.hold ? 1 : (this.S.gains?.[m.sec] ?? 1)) * 1.5); }
  draw(now, dt) {
    const g = this.g, W = this.cv.width, H = this.cv.height, tail = [1.6, 1.2, 0.2, 0][this.look];
    this.marks = this.marks.filter(m => now - m.born < m.dur + (m.kind === 'strike' || m.kind === 'pluck' ? 1.4 : 0.5) + tail);
    g.save();
    [this.materials, this.light, this.ink, this.geometry][this.look].call(this, g, W, H, now, dt);
    g.restore();
    if (this.panel !== 'ceiling' || this.sections) { // the round LEDs: nothing outside the disc
      g.save(); g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, TAU); g.fill(); g.restore();
    }
  }
  // 0..1 envelope of a mark: quick in, held for its length, then out over `rel`
  env(m, now, rel = 0.4, att = 0.04) { const a = now - m.born; return a < 0 ? 0 : a < att ? a / att : a < m.dur ? 1 : Math.max(0, 1 - (a - m.dur) / rel); }
  // the conductor's hands on the ceiling, in pixels, turned to the way they face
  hands() {
    const s = this.S; if (this.panel !== 'ceiling' || this.sections || !s.hands) return null;
    const W = this.cv.width, H = this.cv.height, k = H * 0.42, b = -(s.yaw || 0) * Math.PI / 180;
    return s.hands.map(h => { const x = h.x, y = -0.2 + h.y * 0.9; return { x: W / 2 + (x * Math.cos(b) - y * Math.sin(b)) * k, y: H / 2 + (x * Math.sin(b) + y * Math.cos(b)) * k, lift: -h.y }; });
  }

  // ---- 0: physical materials ----
  materials(g, W, H, now) {
    g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
    const px = Math.min(W, H) / 400;
    g.lineCap = 'round';
    for (const m of this.marks) {
      const a = now - m.born, A = this.amp(m), R = m.R;
      if (m.kind === 'bow' || m.kind === 'pluck') {           // a string: fixed at both ends, swinging in between
        const e = m.kind === 'pluck' ? Math.exp(-a / 0.28) : this.env(m, now, 0.5), y = R.y + (0.5 - m.u) * R.r * 1.7 + (rnd(m.id) - 0.5) * R.r * 0.25;
        const half = R.r * (0.55 + 0.4 * rnd(m.id + 2)), x0 = R.x - half, x1 = R.x + half, swing = A * e * R.r * 0.07, f = 5 + m.u * 9, modes = 1 + (m.id % 3);
        g.strokeStyle = `rgba(214,200,170,${0.1 * e + 0.05})`; g.lineWidth = px * 0.6;
        for (const sgn of [-1, 1]) { g.beginPath(); for (let i = 0; i <= 20; i++) { const s = i / 20; g.lineTo(x0 + (x1 - x0) * s, y + sgn * swing * Math.sin(Math.PI * s * modes)); } g.stroke(); }
        g.strokeStyle = `rgba(240,228,200,${Math.min(1, 0.25 + 0.8 * e * A)})`; g.lineWidth = px * (0.8 + 1.2 * A);
        g.beginPath(); const ph = Math.sin(now * f * TAU + m.id); for (let i = 0; i <= 20; i++) { const s = i / 20; g.lineTo(x0 + (x1 - x0) * s, y + swing * ph * Math.sin(Math.PI * s * modes)); } g.stroke();
        if (m.kind === 'pluck' && a < 0.12) { g.fillStyle = `rgba(255,240,210,${1 - a / 0.12})`; g.beginPath(); g.arc(x0 + (x1 - x0) * (0.2 + 0.6 * rnd(m.id + 5)), y, px * (2 + 5 * A), 0, TAU); g.fill(); }
      } else if (m.kind === 'strike') {                       // a struck skin: rings running outward
        const life = Math.max(0, 1 - a / 1.5);
        for (let k = 0; k < 4; k++) { const r = (a - k * 0.07) * R.r * 1.1; if (r <= 0) continue;
          g.strokeStyle = `rgba(206,150,96,${life * life * (0.9 - k * 0.2) * Math.min(1, A * 1.6)})`; g.lineWidth = px * (1 + 3 * A) * (1 - k * 0.2);
          g.beginPath(); g.ellipse(R.x, R.y, r, r * 0.92, 0, 0, TAU); g.stroke(); }
        if (a < 0.1) { g.fillStyle = `rgba(230,180,120,${(1 - a / 0.1) * 0.35 * Math.min(1, A * 2)})`; g.beginPath(); g.arc(R.x, R.y, R.r * 0.5, 0, TAU); g.fill(); }
      } else {                                                // breath: mist that leaves the instrument and thins
        const e = this.env(m, now, 1.4, 0.15), brass = m.kind === 'brass', drift = a * R.r * (brass ? 0.28 : 0.16);
        const ang = m.u * TAU + m.id, x = m.x + Math.cos(ang) * drift, y = m.y + Math.sin(ang) * drift, r = R.r * (0.12 + 0.2 * A) * (1 + a * 0.6);
        const gr = g.createRadialGradient(x, y, 0, x, y, r), c = brass ? '236,190,110' : '200,214,226';
        gr.addColorStop(0, `rgba(${c},${0.2 * e * Math.min(1.3, A)})`); gr.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        if (brass && a < m.dur) { g.strokeStyle = `rgba(250,206,120,${0.5 * e * Math.min(1, A)})`; g.lineWidth = px * (1 + 2 * A); g.beginPath(); g.arc(m.x, m.y, R.r * 0.05 + (a % 0.5) * R.r * 0.3, 0, TAU); g.stroke(); }
      }
    }
    const hs = this.hands();
    if (hs) { this.trail.push(hs); if (this.trail.length > 18) this.trail.shift();
      for (let k = 0; k < 2; k++) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = px * 1.2; g.beginPath(); this.trail.forEach(t => g.lineTo(t[k].x, t[k].y)); g.stroke(); } }
  }

  // ---- 1: light only ----
  light(g, W, H, now) {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    for (const m of this.marks) {
      const a = now - m.born, A = this.amp(m), e = this.env(m, now, m.kind === 'strike' || m.kind === 'pluck' ? 0.9 : 0.6, 0.02);
      const hit = Math.exp(-a / 0.09), I = Math.min(1, (0.15 + A) * (0.6 * e + 0.9 * hit)), r = m.R.r * (0.14 + 0.42 * A) * (1 + 0.5 * hit);
      const hue = HUE[m.sec] + (m.u - 0.5) * 40, gr = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, r);
      gr.addColorStop(0, `hsla(${hue},90%,${60 + 30 * hit}%,${I})`); gr.addColorStop(0.3, `hsla(${hue},95%,50%,${I * 0.4})`); gr.addColorStop(1, `hsla(${hue},95%,40%,0)`);
      g.fillStyle = gr; g.fillRect(m.x - r, m.y - r, r * 2, r * 2);
    }
    const hs = this.hands();
    if (hs) { this.trail.push(hs); if (this.trail.length > 24) this.trail.shift();
      for (let k = 0; k < 2; k++) this.trail.forEach((t, i) => { const r = H * 0.012 * (i / this.trail.length + 0.3); g.fillStyle = `rgba(255,255,255,${0.25 * i / this.trail.length})`; g.beginPath(); g.arc(t[k].x, t[k].y, r, 0, TAU); g.fill(); }); }
  }

  // ---- 2: ink and paint: each note a brush mark that bleeds, then dries ----
  ink(g, W, H, now, dt) {
    const P = this.paper, p = P.getContext('2d');
    if (!this.paperReady || P.width !== W || P.height !== H) { P.width = W; P.height = H; p.fillStyle = '#ece5d6'; p.fillRect(0, 0, W, H); this.paperReady = true; }
    p.fillStyle = `rgba(236,229,214,${Math.min(0.2, dt * 0.16)})`; p.fillRect(0, 0, W, H);   // old marks dry and pale
    const px = Math.min(W, H) / 400;
    for (const m of this.marks) {
      const a = now - m.born, A = this.amp(m);
      if (a > m.dur + 0.9) continue;
      m.px ??= { x: m.x, y: m.y, ang: m.u * TAU * 1.5 + rnd(m.id + 9) * 1.2, w: px * (m.kind === 'strike' ? 2 + 5 * A : 0.8 + 4.5 * A) };
      const q = m.px; p.fillStyle = INK[m.sec];
      if (a <= m.dur) {                                       // the stroke: the brush keeps moving while the note sounds
        const speed = m.R.r * (m.kind === 'strike' || m.kind === 'pluck' ? 0.15 : 1.5) * (0.4 + A), steps = 6;
        for (let i = 0; i < steps; i++) {
          q.ang += (rnd(m.id + a * 7 + i) - 0.5) * 0.18;
          const dx = q.x - m.R.x, dy = q.y - m.R.y; if (Math.hypot(dx, dy) > m.R.r * 1.15) q.ang = Math.atan2(-dy, -dx) + (rnd(m.id + i) - 0.5);   // stay in the section's part of the room
          q.x += Math.cos(q.ang) * speed * dt / steps; q.y += Math.sin(q.ang) * speed * dt / steps;
          p.globalAlpha = 0.4; p.beginPath(); p.arc(q.x, q.y, q.w * (0.75 + 0.5 * rnd(m.id + i + a * 31)), 0, TAU); p.fill();
        }
        if (a < 0.05 && (m.kind === 'strike' || m.kind === 'pluck')) for (let i = 0; i < 9; i++) { const an = rnd(m.id + i * 3) * TAU, d = q.w * (2 + 5 * rnd(m.id + i)); p.globalAlpha = 0.6; p.beginPath(); p.arc(q.x + Math.cos(an) * d, q.y + Math.sin(an) * d, q.w * 0.25 * rnd(m.id + i * 7), 0, TAU); p.fill(); }
      } else {                                                // the bleed: a faint halo spreading into the paper
        const b = (a - m.dur) / 0.9; p.globalAlpha = 0.018 * (1 - b); p.beginPath(); p.arc(q.x, q.y, q.w * (1.3 + 2.2 * b), 0, TAU); p.fill();
      }
      p.globalAlpha = 1;
    }
    const hs = this.hands();
    if (hs) { const last = this.trail[this.trail.length - 1]; this.trail = [hs];
      if (last) for (let k = 0; k < 2; k++) { p.strokeStyle = 'rgba(40,40,40,0.25)'; p.lineWidth = px * 0.7; p.beginPath(); p.moveTo(last[k].x, last[k].y); p.lineTo(hs[k].x, hs[k].y); p.stroke(); } }
    g.drawImage(P, 0, 0);
  }

  // ---- 3: black and white, locked to the sound: a bar exists exactly as long as its note ----
  geometry(g, W, H, now) {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const secs = this.sections || [0, 1, 2, 3], px = Math.max(1, Math.round(Math.min(W, H) / 400));
    for (const sec of secs) {
      const R = this.region(sec), x0 = R.x - R.r * 1.25, w = R.r * 2.5, y0 = R.y - R.r, h = R.r * 2;
      g.fillStyle = '#fff';
      for (const m of this.marks) {
        if (m.sec !== sec) continue;
        const a = now - m.born, A = this.amp(m), struck = m.kind === 'strike' || m.kind === 'pluck';
        if (a > (struck ? 0.07 : Math.max(m.dur, 0.05))) continue;
        if (struck) { const d = Math.round(R.r * Math.min(1, 0.25 + 0.6 * A)); g.fillRect(Math.round(R.x - d), Math.round(y0 + h * (0.85 - 0.7 * m.u) - d * 0.12), d * 2, Math.max(px, Math.round(d * 0.24))); }  // a blow: one block, gone at once
        else { const col = Math.floor(m.u * 96), bw = Math.max(px, Math.round(w / 96 * (0.3 + 1.6 * A))); g.fillRect(Math.round(x0 + col * w / 96), y0, bw, h); }
      }
      g.fillStyle = '#fff'; g.fillRect(x0, y0 + h + px * 3, w * ((this.S.beat - (this.S.barStart ?? 0)) / (this.S.barLen || 5)), px); // where the bar is
    }
    const hs = this.hands();
    if (hs) { g.fillStyle = '#fff'; for (const p of hs) { g.fillRect(Math.round(p.x), H * 0.42, px, H * 0.16); g.fillRect(W * 0.44, Math.round(p.y), W * 0.12, px); } }
  }
}
