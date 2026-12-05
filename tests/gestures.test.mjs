// node tests/gestures.test.mjs  -- synthetic hands through the gesture detector
import { newGestureState, updateGestures } from '../gestures.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
// synthetic hand: wrist at (cx,cy), middle MCP 100px above => palm = 100. fingertips `ext` px from wrist.
function hand(cx, cy, { ext = 190, pinchIndex = false } = {}) {
  const p = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
  p[9] = { x: cx, y: cy - 100 }; p[5] = { x: cx - 30, y: cy - 95 }; p[17] = { x: cx + 30, y: cy - 90 };
  p[8] = { x: cx - 30, y: cy - ext }; p[12] = { x: cx, y: cy - ext }; p[16] = { x: cx + 20, y: cy - ext }; p[20] = { x: cx + 40, y: cy - ext + 10 };
  p[4] = pinchIndex ? { x: p[8].x + 10, y: p[8].y } : { x: cx - 80, y: cy - 60 };
  return p;
}
let g = newGestureState(), t = 0;
updateGestures(g, hand(500, 400), 'Right', t);
ok(!g.pinch.index && !g.fist && g.open > 0.8, `open hand: no pinch, no fist, open=${g.open.toFixed(2)}`);
updateGestures(g, hand(500, 400, { pinchIndex: true }), 'Right', t += 16);
ok(g.pinch.index && g.pinchEdge.index === 1, 'index pinch rising edge');
updateGestures(g, hand(500, 400, { pinchIndex: true }), 'Right', t += 16);
ok(g.pinch.index && g.pinchEdge.index === 0, 'held pinch: no edge');
updateGestures(g, hand(500, 400, { ext: 100 }), 'Right', t += 16);
ok(g.fist && g.fistEdge === 1 && g.open < 0.1, 'closed fingers: fist edge');
// wave: x oscillates ±80px at 3 Hz for 1 s
g = newGestureState(); t = 0;
for (let i = 0; i < 60; i++) updateGestures(g, hand(500 + 80 * Math.sin(i / 60 * 2 * Math.PI * 3), 400), 'Right', t += 16.7);
ok(g.wave > 0.5, `3 Hz wave -> wave=${g.wave.toFixed(2)}`);
for (let i = 0; i < 60; i++) updateGestures(g, hand(500, 400), 'Right', t += 16.7);
ok(g.wave < 0.1, `still hand -> wave decays to ${g.wave.toFixed(2)}`);
// beats: down-up strokes at 120 bpm (500 ms period), 60px amplitude
g = newGestureState(); t = 0; let beats = 0;
for (let i = 0; i < 180; i++) { updateGestures(g, hand(500, 400 + 60 * Math.sin(i / 60 * 2 * Math.PI * 2)), 'Right', t += 16.7); beats += g.beat; }
ok(beats >= 4 && beats <= 7 && Math.abs(g.bpm - 120) < 12, `120 bpm conducting -> ${beats} beats, bpm=${g.bpm.toFixed(0)}`);
// facing flips when the hand mirrors
g = newGestureState(); const p = hand(500, 400); updateGestures(g, p, 'Right', 0); const f1 = g.facing;
const q = p.map(o => ({ x: 1000 - o.x, y: o.y })); updateGestures(g, q, 'Right', 16); ok(f1 !== g.facing, 'mirrored hand flips facing');
