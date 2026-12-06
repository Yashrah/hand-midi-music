// node tests/phonebody.test.mjs -- phone packets (13 MoveNet keypoints per person) through BodyTracker
import { phonePoses } from '../phonebody.js';
import { BodyTracker, bodyHands } from '../body.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));

// a standing figure centred at cx, its right wrist at height wy (fractions of the picture)
function person(cx, wy, S = 0.5) {
  const top = 0.5 - S / 2, sh = top + 0.18 * S, hip = top + 0.52 * S, w = 0.06 * S;
  const pts = [[cx, top + 0.05 * S], [cx + w, sh], [cx - w, sh], [cx + 1.6 * w, sh + 0.15 * S], [cx - 1.6 * w, (sh + wy) / 2],
    [cx + 1.7 * w, hip], [cx - 2 * w, wy], [cx + 0.7 * w, hip], [cx - 0.7 * w, hip], [cx + 0.7 * w, hip + 0.25 * S], [cx - 0.7 * w, hip + 0.25 * S],
    [cx + 0.7 * w, top + S], [cx - 0.7 * w, top + S]];
  return pts.flatMap(([x, y]) => [x, y, 0.8]);
}
ok(phonePoses(null).length === 0 && phonePoses({ p: [] }).length === 0, 'no people -> no poses');
const one = phonePoses({ p: [person(0.5, 0.3)] });
ok(one.length === 1 && one[0].length === 33 && one[0][15].visibility === 0.8 && one[0][17].visibility === 0, '13 keypoints land on the MediaPipe indices');
ok(phonePoses({ l: person(0.5, 0.3), p: [] }).length === 1, 'old single-person packet still works');

const tr = new BodyTracker({ people: 6 }); let pk, played = false, hands = 0;
for (let i = 0; i < 90; i++) {
  const t = i * 33, wy = 0.3 + 0.12 * Math.sin(i / 4);
  pk = tr.update(phonePoses({ vw: 1920, vh: 1080, p: [person(0.3, wy), person(0.7, 0.5 - (wy - 0.3)), person(0.5, 0.45, 0.3)] }), t, 16 / 9);
  played ||= pk.v.some(v => v?.g);
  hands = Math.max(hands, bodyHands(pk, 16 / 9).landmarks.length);
}
ok(pk.n === 3, `three people followed (${pk.n})`);
ok(pk.v[0] && pk.v[1], 'two of them hold the two voices');
ok(played, 'a moving raised hand plays');
ok(hands === 2, `the screen gets two hands (${hands})`);
