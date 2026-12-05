// Gesture features from 2-D MediaPipe hand landmarks (works on the view side, which only gets x/y).
// Everything is normalised by palm size so distance to the camera doesn't matter.
// Discrete gestures use hysteresis; motion gestures use a short position history.

export const TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const PINCH_ON = 0.30, PINCH_OFF = 0.45;   // tip distance / palm size
const FIST_ON = 1.15, FIST_OFF = 1.35;     // mean fingertip-to-wrist / palm
const HIST_MS = 700;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = v => Math.max(0, Math.min(1, v));

export function newGestureState() {
  return {
    pinch: { index: false, middle: false, ring: false, pinky: false },
    pinchEdge: { index: 0, middle: 0, ring: 0, pinky: 0 },
    strength: 0.5,      // how hard the last beat was struck, 0..1  // +1 just closed, -1 just opened, 0 none (this frame)
    fist: false, fistEdge: 0,
    open: 0.5,          // 0 fist .. 1 splayed
    tilt: 0,            // radians from upright
    facing: 1,          // +1 palm towards camera, -1 back of hand
    speed: 0,           // px per ms, smoothed
    wave: 0,            // 0..1 side-to-side oscillation energy
    beat: 0,            // 1 on the frame a downbeat is detected, else 0
    bpm: 0,             // tempo from the last beats
    hist: [],           // {t, x, y}
    lastBeat: 0, beats: [],
    vxSign: 0, flips: [], downPeak: 0,
  };
}

// pts: 21 landmarks in screen px. key: 'Left' | 'Right' (user's hand, after mirroring). Mutates and returns g.
export function updateGestures(g, pts, key, now) {
  const palm = dist(pts[0], pts[9]) || 1;
  // --- pinches (thumb to each fingertip) ---
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const d = dist(pts[TIP.thumb], pts[TIP[f]]) / palm, was = g.pinch[f];
    g.pinch[f] = was ? d < PINCH_OFF : d < PINCH_ON;
    g.pinchEdge[f] = g.pinch[f] === was ? 0 : g.pinch[f] ? 1 : -1;
  }
  // --- openness / fist ---
  const ext = (dist(pts[8], pts[0]) + dist(pts[12], pts[0]) + dist(pts[16], pts[0]) + dist(pts[20], pts[0])) / 4 / palm; // ~1 fist, ~1.9 open
  g.open = clamp01((ext - 1.0) / 0.9);
  const wasFist = g.fist;
  g.fist = wasFist ? ext < FIST_OFF : ext < FIST_ON;
  g.fistEdge = g.fist === wasFist ? 0 : g.fist ? 1 : -1;
  // --- orientation ---
  g.tilt = Math.abs(Math.atan2(pts[9].x - pts[0].x, pts[0].y - pts[9].y));
  // signed area of wrist, index-MCP, pinky-MCP flips when the hand turns over. Sign depends on which hand it is.
  const area = (pts[5].x - pts[0].x) * (pts[17].y - pts[0].y) - (pts[17].x - pts[0].x) * (pts[5].y - pts[0].y);
  g.facing = (area > 0) === (key === 'Right') ? 1 : -1;
  // --- motion: history of the palm centre ---
  const cx = (pts[0].x + pts[9].x) / 2, cy = (pts[0].y + pts[9].y) / 2;
  g.hist.push({ t: now, x: cx, y: cy });
  while (g.hist.length > 2 && now - g.hist[0].t > HIST_MS) g.hist.shift();
  const h = g.hist, n = h.length;
  g.beat = 0;
  if (n >= 3) {
    const a = h[n - 3], b = h[n - 2], c = h[n - 1];
    const dt = Math.max(1, c.t - a.t);
    const sp = Math.hypot(c.x - a.x, c.y - a.y) / dt / palm;      // palms per ms
    g.speed = g.speed + (clamp01(sp * 250) - g.speed) * 0.3;
    // wave: count horizontal direction flips with enough travel
    const vx = c.x - b.x, sgn = Math.abs(vx) > palm * 0.05 ? Math.sign(vx) : 0;
    if (sgn && g.vxSign && sgn !== g.vxSign) g.flips.push(now);
    if (sgn) g.vxSign = sgn;
    g.flips = g.flips.filter(t => now - t < 1000);
    const travel = Math.max(...h.map(p => p.x)) - Math.min(...h.map(p => p.x));
    const waveNow = g.flips.length >= 3 && travel > palm * 0.6 ? clamp01((g.flips.length - 2) / 4) : 0; // 3+ reversals a second = a deliberate wave
    g.wave = g.wave + (waveNow - g.wave) * (waveNow > g.wave ? 0.25 : 0.1);
    // beat: a downward stroke with real speed that turns upward (the ictus)
    const vy = (c.y - b.y) / Math.max(1, c.t - b.t) * 16.7; // px per frame at 60 fps
    if (vy > 0) g.downPeak = Math.max(g.downPeak, vy);
    if (vy < -palm * 0.01 && g.downPeak > palm * 0.06 && now - g.lastBeat > 220) {
      g.strength = clamp01((g.downPeak / palm - 0.06) / 0.30);
      g.downPeak = 0;
      g.beat = 1; g.beats.push(now); g.lastBeat = now;
      g.beats = g.beats.filter(t => now - t < 3000);
      if (g.beats.length >= 2) {
        const iv = [];
        for (let i = 1; i < g.beats.length; i++) iv.push(g.beats[i] - g.beats[i - 1]);
        g.bpm = 60000 / (iv.reduce((s, v) => s + v, 0) / iv.length);
      }
    }
  }
  return g;
}

// Relationship between the two hands, when both are present.
export function twoHands(a, b) {
  if (!a?.pts || !b?.pts) return null;
  const pa = (a.pts[0].x + a.pts[9].x) / 2, pb = (b.pts[0].x + b.pts[9].x) / 2;
  const ya = (a.pts[0].y + a.pts[9].y) / 2, yb = (b.pts[0].y + b.pts[9].y) / 2;
  const palm = (a.size + b.size) / 2 || 1;
  return { spread: Math.hypot(pa - pb, ya - yb) / palm, levelDiff: (ya - yb) / palm };
}
