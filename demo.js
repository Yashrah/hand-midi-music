// Synthetic hands (?demo=1): two hands that drift, pinch and wave on their own. For trying looks
// and modes without a camera, as an attract loop, and for automated screenshots.
// Returns the same shape as a MediaPipe HandLandmarkerResult (normalised, un-mirrored image coords).

const FINGERS = [ // base offset from the wrist (in palm units, y up), then direction of the finger
  { base: [-0.35, 0.55], dir: [-0.75, 0.65], len: 0.8 },  // thumb
  { base: [-0.28, 0.98], dir: [-0.12, 1], len: 1.0 },     // index
  { base: [0, 1.0], dir: [0, 1], len: 1.08 },             // middle
  { base: [0.25, 0.94], dir: [0.12, 1], len: 1.0 },       // ring
  { base: [0.46, 0.8], dir: [0.26, 1], len: 0.8 },        // pinky
];

function hand(cx, cy, size, rot, pinch, curl, aspect) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (x, y) => ({ x: cx + (x * c - y * s) * size / aspect, y: cy - (x * s + y * c) * size, z: 0 });
  const pts = [at(0, 0)];
  FINGERS.forEach((f, fi) => {
    const n = Math.hypot(...f.dir), d = [f.dir[0] / n, f.dir[1] / n];
    for (let j = 0; j < 4; j++) {
      const k = j / 3 * f.len * (fi === 0 ? 1 : 1 - curl * 0.55);
      pts.push(at(f.base[0] + d[0] * k, f.base[1] + d[1] * k));
    }
  });
  if (pinch) { // bring the thumb tip and index tip together
    const a = pts[4], b = pts[8], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    pts[4] = { x: mx - 0.002, y: my, z: 0 }; pts[8] = { x: mx + 0.002, y: my, z: 0 };
  }
  return pts;
}

export function demoResult(t, aspect = 16 / 9) {
  const phr = t % 16; // a 16 s loop: play, wave, rest
  const a = hand(0.30 + 0.12 * Math.sin(t * 0.5) + (phr > 10 && phr < 13 ? 0.06 * Math.sin(t * 20) : 0), 0.5 + 0.28 * Math.sin(t * 0.83),
    0.11, 0.25 * Math.sin(t * 0.6), Math.sin(t * 1.3) > -0.2 && phr < 10, 0.2 + 0.2 * Math.sin(t * 0.9), aspect);
  const b = hand(0.70 + 0.10 * Math.cos(t * 0.37), 0.55 + 0.25 * Math.cos(t * 0.61 + 1),
    0.12, -0.2 + 0.3 * Math.sin(t * 0.4), Math.sin(t * 0.7 + 2) > 0.1, 0.3 + 0.3 * Math.sin(t * 0.5), aspect);
  return { landmarks: [a, b], handedness: [[{ categoryName: 'Right' }], [{ categoryName: 'Left' }]] };
}
