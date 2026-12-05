// Turns what is being played and how the hands move into marks on the canvas. The hands themselves
// are never drawn. Each look names a painter here; a painter reads the frame and emits a few marks:
//   seg  : a stroke from one point to another      ring : a circle outline
//   disc : a filled circle                         rect : a block or band
// Coordinates: origin at the centre, y up, the short side of the screen is 1 unit.

export const MAX_MARKS = 16;
const SEG = 1, RING = 2, DISC = 3, RECT = 4;
const FAMILY = { violin: 0, string_ensemble_1: 0, viola: 0, cello: 0, contrabass: 0, flute: 1, oboe: 1, clarinet: 1, bassoon: 1,
  french_horn: 2, trumpet: 2, trombone: 2, tuba: 2, timpani: 3, orchestral_harp: 3, celesta: 3 };

const lerp = (a, b, k) => a + (b - a) * k, clamp01 = v => Math.max(0, Math.min(1, v));
const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function colorFor(L, v, h) {
  const pal = L.palette;
  let c;
  if (L.colorBy === 'family') c = pal[(FAMILY[v.inst] ?? h.index) % pal.length];
  else if (L.colorBy === 'pitch') c = pal[(((Math.round(v.note) * 7) % 12) + 12) % 12 % pal.length]; // circle of fifths: consonant notes get neighbouring colours
  else if (L.colorBy === 'hand') c = pal[h.index % pal.length];
  else { const f = clamp01(h.reg) * (pal.length - 1), i = Math.min(pal.length - 2, Math.floor(f)); c = pal[i].map((x, j) => lerp(x, pal[i + 1][j], f - i)); }
  return shade(c, 0.85 + 0.3 * hash(Math.round(v.note))); // each pitch is a slightly different dye lot
}

export function createMarker() {
  const A = new Float32Array(MAX_MARKS * 4), B = new Float32Array(MAX_MARKS * 4), C = new Float32Array(MAX_MARKS * 4);
  const mem = {}; // per-hand memory between frames
  let n = 0;
  const put = (type, a, w, alpha, col, soft = 0.3, extra = 0) => {
    if (n >= MAX_MARKS || alpha <= 0) return;
    A.set(a, n * 4); B.set([type, w, Math.min(1, alpha), extra], n * 4); C.set([col[0], col[1], col[2], soft], n * 4); n++;
  };

  const painters = {
    // Albers / Stölzl: time runs along the cloth. Every sounding note is a weft band at its pitch, dyed by instrument family.
    weave(f, L) {
      const xr = f.aspect / 2 - 0.01, hw = L.scroll * f.dt * 0.6 + 3 * f.px;
      for (const h of f.hands) {
        if (!h.down) continue;
        h.voices.forEach((v, i) => {
          const y = f.rowY(v.note) + (i === 0 ? (h.y - f.rowY(v.note)) * 0.12 : 0);
          put(RECT, [xr, y, hw, i === 0 ? 0.010 + 0.022 * h.open : 0.0045], 0.0005, 1, colorFor(L, v, h));
        });
        if (h.onset) put(RECT, [xr, f.rowY(h.note), hw, 0.07], 0.0005, 0.55, colorFor(L, h.voices[0], h)); // a knot where a note starts
      }
    },
    // Kupka / Delaunay: a note is a disc, its chord is the rings around it, a melody is the line between discs.
    fugue(f, L) {
      for (const h of f.hands) {
        const m = mem[h.key] ??= {};
        if (!h.down) { m.held = 0; continue; }
        const lead = h.voices[0], col = colorFor(L, lead, h);
        if (h.onset) {
          m.r = 0.035 + 0.075 * h.open; m.held = 0;
          if (m.last) put(SEG, [m.last[0], m.last[1], h.x, h.y], 0.0018, 0.7, L.line || [1, 1, 1], 0.5);
          put(DISC, [h.x, h.y, m.r, 0], 0, 0.9, col, 0.08);
          h.voices.slice(1).forEach((v, i) => put(RING, [h.x, h.y, m.r + 0.02 * (i + 1) + 0.004 * Math.abs(lead.note - v.note), 0], 0.004, 0.85, colorFor(L, v, h)));
          m.last = [h.x, h.y];
        } else {
          m.held += f.dt;
          put(RING, [h.x, h.y, m.r + 0.01 + m.held * 0.06, 0], 0.002, 1.2 * f.dt, col); // a held note keeps widening
        }
      }
    },
    // Rothko / Frankenthaler: each held note soaks a wide soft band into the ground at its register.
    field(f, L) {
      for (const h of f.hands) {
        if (!h.down) continue;
        put(RECT, [h.x * 0.08, lerp(-0.3, 0.3, h.reg), f.aspect * 0.37, 0.09 + 0.06 * h.open], 0.07, (0.5 + 0.8 * h.speed) * f.dt, colorFor(L, h.voices[0], h), 0, 0.12);
      }
    },
    // Twombly / Klee / Kline: the path of the pinch is the line. Harmony voices run alongside it.
    script(f, L) {
      for (const h of f.hands) {
        const m = mem[h.key] ??= {};
        if (!h.down) { m.p = null; continue; }
        const p = m.p || [h.x, h.y], w = L.strokeW * (0.5 + h.open) * (1.25 - 0.75 * Math.min(1, h.speed));
        const col = colorFor(L, h.voices[0], h);
        put(SEG, [p[0], p[1], h.x, h.y], w, 0.95, col, L.strokeSoft ?? 0.4, L.bristle || 0);
        if (L.poly) h.voices.slice(1).forEach(v => {
          const dy = (v.note - h.note) * 0.007;
          put(SEG, [p[0], p[1] + dy, h.x, h.y + dy], w * 0.3, 0.4, col, 0.5);
        });
        if (h.onset) put(DISC, [h.x, h.y, w * 1.8, 0], 0, 0.9, col, 0.3);
        m.p = [h.x, h.y];
      }
    },
    // pigment dropped into moving water (Stream, Watercolour): the current does the drawing
    drops(f, L) {
      for (const h of f.hands) {
        if (!h.down) continue;
        const col = colorFor(L, h.voices[0], h);
        if (h.onset) put(DISC, [h.x, h.y, 0.02 + 0.04 * h.open, 0], 0, 0.7, col, 0.9);
        else put(DISC, [h.x, h.y, 0.012 + 0.02 * h.open, 0], 0, 1.8 * f.dt, col, 0.9);
      }
    },
    // fire: an ember bed along the bottom that grows with heat, fuel wherever a hand moves, a burst on every new note
    fire(f, L) {
      const heat = L.heat || 0, W = [1, 1, 1];
      for (let i = 0; i < 5; i++) { // flickering tongues along the ember bed
        const x = (Math.random() - 0.5) * f.aspect, r = 0.03 + 0.07 * Math.random() * (0.4 + heat);
        put(DISC, [x, -0.5 + r * 0.2, r, 0], 0, (0.12 + 1.3 * heat * heat) * f.dt * 5, W, 0.9);
      }
      for (const h of f.hands) {
        if (!h.seen) continue;
        const fuel = Math.max(0, h.speed - 0.1) * 2 + (h.down ? 0.35 : 0);
        put(DISC, [h.x, h.y, 0.02 + 0.05 * h.speed, 0], 0, fuel * f.dt * 3, W, 0.9);
        if (h.onset) put(DISC, [h.x, h.y, 0.05 + 0.05 * h.open, 0], 0, 0.75, W, 0.8);
      }
    },
    // Ikeda / Riley: the drum machine prints a barcode; the right hand draws the filter as a trace.
    signal(f, L) {
      const xr = f.aspect / 2 - 0.01, pal = L.palette;
      for (const e of f.events) {
        if (e.t === 'kick') put(RECT, [xr, 0, 0.005, 0.5], 0.0005, 1, pal[2]);
        else if (e.t === 'hat') put(RECT, [xr, 0.43, 0.0015, 0.03], 0.0005, 0.8, pal[2]);
        else if (e.t === 'clap') put(RECT, [xr, 0.3, 0.006, 0.06], 0.0005, 1, pal[1]);
        else if (e.t === 'bass') put(RECT, [xr - 0.01, f.rowY(e.note), 0.014, 0.018], 0.0005, 1, pal[1]);
        else if (e.t === 'stab') for (let i = 0; i < 4; i++) put(RECT, [xr - 0.02, f.rowY(e.note + [0, 3, 7, 10][i]), 0.024, 0.008], 0.0005, 1, pal[0]);
      }
      const hw = L.scroll * f.dt * 0.6 + 3 * f.px;
      for (const h of f.hands) if (h.seen) put(RECT, [xr, h.y, hw, 0.0025], 0.0005, 0.9, pal[h.index % 2]);
    },
  };

  return {
    A, B, C,
    // f: { dt, aspect, px, hands: [{ key, index, seen, down, onset, x, y, note, reg, open, speed, voices: [{ inst, note }] }], rowY(note), events }
    frame(f, L) {
      n = 0; A.fill(0); B.fill(0); C.fill(0);
      painters[L.painter]?.(f, L);
      return n;
    },
  };
}
