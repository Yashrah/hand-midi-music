// node tests/crowd.test.mjs -- who conducts and how much everyone else moves (crowd.js), and what the
// energy does to the mix (Orchestra.update's third argument)
import { Crowd, CROWD } from '../crowd.js';
import { Orchestra } from '../orchestrate.js';
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const VW = 640, VH = 480;

// One person as the phone sends them: 13 x [x, y, score], 0..1. cx: where they stand in the picture,
// T: torso length in pixels (bigger = nearer), wob: how far the wrists and ankles are thrown (pixels).
function person(cx, T, wob = 0, score = 0.8) {
  const px = [[0, -1.4], [0.36, -1], [-0.36, -1], [0.5, -0.5], [-0.5, -0.5], [0.55, 0], [-0.55, 0],
    [0.18, 0], [-0.18, 0], [0.18, 0.9], [-0.18, 0.9], [0.18, 1.8], [-0.18, 1.8]];
  const l = [];
  px.forEach(([x, y], i) => l.push((cx + x * T + (i === 5 || i === 6 || i > 10 ? wob : 0)) / VW, (240 + y * T + (i === 5 || i === 6 ? wob : 0)) / VH, score));
  return l;
}
// frames at 30 fps; people(t, i) -> array of persons
function run(crowd, seconds, people, t0 = 0, each) {
  let r;
  for (let i = 0; i < seconds * 30; i++) { const t = t0 + i * 1000 / 30; r = crowd.update(people(t / 1000, i), VW, VH, t); each?.(r, t); }
  return r;
}
const dance = (t, amp = 20) => amp * Math.sin(t * 2 * Math.PI * 1.5);

// --- 1. one person leads at once; alone means no crowd energy ---
{
  const c = new Crowd(), r = c.update([person(320, 60)], VW, VH, 0);
  ok(r.lead?.id === 1 && r.lead.l && r.changed && r.n === 1, 'the first person seen leads from the first frame');
  const r2 = run(c, 1, () => [person(320, 60)], 33);
  ok(r2.energy === null && r2.others === 0 && !r2.changed, 'a conductor alone: energy is null (nothing gated)');
}

// --- 2. the nearest (biggest torso) leads, wherever they are in the packet's list ---
{
  const c = new Crowd();
  const r = run(c, 1, () => [person(150, 40), person(450, 70)]);
  ok(r.n === 2 && Math.abs(r.lead.near - 70) < 2, `two people: the nearer one leads (size ${r.lead.near.toFixed(0)})`);
  ok(Math.abs(r.lead.l[3] * VW - (450 + 0.36 * 70)) < 1, 'lead.l is the nearer person, not p[0]');
}

// --- 3. frontMargin: 10% bigger does not take over, 30% bigger does ---
{
  const c = new Crowd(); let changes = 0;
  run(c, 1, () => [person(150, 60), person(450, 50)]);
  const id = c.lead.id;
  run(c, 2, () => [person(150, 60), person(450, 66)], 1000, r => changes += r.changed);
  ok(c.lead.id === id && changes === 0, 'someone 10% bigger does not take over (frontMargin 0.2)');
  run(c, 2, () => [person(150, 60), person(450, 80)], 3000, r => changes += r.changed);
  ok(c.lead.id !== id && changes === 1, 'someone 33% bigger takes over, once');
}

// --- 4. a newcomer needs confirmFrames; a one-frame ghost never counts ---
{
  const c = new Crowd();
  run(c, 0.5, () => [person(150, 60)]);
  const r1 = c.update([person(150, 60), person(450, 50)], VW, VH, 600);
  const r2 = c.update([person(150, 60)], VW, VH, 633);
  ok(r1.n === 1 && r2.n === 1, 'a second person seen for one frame is not counted');
  let r; for (let i = 0; i < CROWD.confirmFrames; i++) r = c.update([person(150, 60), person(450, 50)], VW, VH, 2000 + i * 33);
  ok(r.n === 2, `seen ${CROWD.confirmFrames} frames in a row: counted`);
  const half = person(450, 90, 0, 0.8); half[7 * 3 + 2] = 0.1; half[8 * 3 + 2] = 0.1; // hips not seen
  const c2 = new Crowd(); run(c2, 0.5, () => [person(150, 60)]);
  ok(run(c2, 1, () => [person(150, 60), half], 500).n === 1, 'a newcomer without a solid torso is not counted');
}

// --- 5. the leader leaves: someone else leads within liveMs; everyone leaves: nobody after goneMs ---
{
  const c = new Crowd(); let changedAt = null;
  run(c, 1, () => [person(150, 70), person(450, 50)]);
  const id = c.lead.id;
  run(c, 2, () => [person(450, 50)], 1000, (r, t) => { if (r.changed && changedAt == null) changedAt = t - 1000; });
  ok(c.lead.id !== id && changedAt <= CROWD.liveMs + 40, `the leader walks out: the other leads after ${Math.round(changedAt)} ms`);
  const r = run(c, 0.5, () => [person(450, 50)], 3000);
  ok(r.n === 1 && r.energy === null, `...and is forgotten after goneMs (${r.n} tracked)`);
  let last; run(c, 2, () => [], 3500, r => last = r);
  ok(last.lead === null && last.n === 0, 'empty packets: nobody leads after goneMs');
  const c3 = new Crowd(); run(c3, 1, () => [person(320, 60)]);
  const blink = c3.update([], VW, VH, 1033);
  ok(blink.lead?.id === 1 && blink.lead.l === null, 'one empty packet: same leader, no keypoints this frame');
}

// --- 6. energy: still crowd ~0, dancing crowd ~1, the leader's own movement does not count ---
{
  const c = new Crowd();
  const still = run(c, 3, () => [person(320, 80), person(120, 45), person(520, 45)]);
  ok(still.others === 2 && still.energy < 0.05, `others standing still: energy ${still.energy.toFixed(2)}`);
  const moving = run(c, 3, t => [person(320, 80), person(120, 45, dance(t)), person(520, 45, dance(t + 0.2))], 3000);
  ok(moving.energy > 0.9, `others dancing: energy ${moving.energy.toFixed(2)} (movement ${moving.move.toFixed(2)} torso/s)`);
  const calm = run(c, 6, () => [person(320, 80), person(120, 45), person(520, 45)], 6000);
  ok(calm.energy < 0.1, `they stop: energy falls back to ${calm.energy.toFixed(2)}`);
  const c2 = new Crowd();
  const own = run(c2, 3, t => [person(320, 80, dance(t, 30)), person(120, 45)]);
  ok(own.energy < 0.05, `only the conductor moves: energy ${own.energy.toFixed(2)}`);
  const c3 = new Crowd();
  const jit = run(c3, 3, (t, i) => [person(320, 80), person(120, 45, (i % 2) * 0.6)]);
  ok(jit.energy < 0.05, `keypoint jitter on a still person: energy ${jit.energy.toFixed(2)}`);
  // random wobble on every joint (1.5 px, as the pose model gives) at 30 and at 10 packets a second
  let sd = 7; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 2;
  const shaky = (cx, T) => person(cx, T).map((v, i) => i % 3 === 2 ? v : v + rnd() * 2.6 / (i % 3 ? VH : VW));
  for (const fps of [30, 10]) {
    const c4 = new Crowd(); let r, peak = 0;
    for (let i = 0; i < fps * 6; i++) { r = c4.update([shaky(320, 80), shaky(120, 45), shaky(520, 45)], VW, VH, i * 1000 / fps); peak = Math.max(peak, r.energy ?? 0); }
    ok(peak < 0.05, `wobbling joints on still people at ${fps} fps: energy stays ${peak.toFixed(2)}`);
  }
}

// --- 7. everyone else: each person moves the section on their side of the picture; nothing gets dropped ---
{
  const c = new Crowd();
  const r = run(c, 3, t => [person(320, 80), person(80, 45, dance(t)), person(560, 45)]);
  const L = r.parts.find(q => q.x < 0.5), R = r.parts.find(q => q.x > 0.5);
  ok(r.parts.length === 2 && L.act > 0.9 && R.act < 0.05, `parts: dancer on the left ${L?.act.toFixed(2)}, still on the right ${R?.act.toFixed(2)}`);
  ok(Math.abs(L.x - 80 / VW) < 0.03 && Math.abs(R.x - 560 / VW) < 0.03, `parts carry where each stands (${L.x.toFixed(2)}, ${R.x.toFixed(2)})`);

  const stems = [0, 90, 180, 270].map(bearing => ({ bearing }));
  const f = { seen: true, yaw: 0, on: false, lift: 0, spread: 0, eL: -90, eR: -90 };
  const mix = (parts, secs = 4, bpm = 120) => { const o = new Orchestra(stems); o.setAll(0.8); let lo = [1, 1, 1, 1], hi = [0, 0, 0, 0], s;
    for (let i = 0; i < secs * 30; i++) { const t = i / 30; s = o.update(f, t * 1000, parts && { parts, energy: 0, beat: t * bpm / 60 });
      if (t > 2) s.out.forEach((v, j) => { lo[j] = Math.min(lo[j], v); hi[j] = Math.max(hi[j], v); }); }
    return { s, lo, hi }; };

  const alone = mix(null);
  ok(alone.lo.every(v => Math.abs(v - 0.8) < 1e-6) && alone.s.bo.every(v => Math.abs(v - 0.6) < 1e-6), 'conductor alone: levels and brightness are exactly what was set');
  const still = mix([{ id: 2, x: 0.1, act: 0 }, { id: 3, x: 0.9, act: 0 }]);
  ok(still.lo.every(v => Math.abs(v - 0.8) < 1e-6) && still.s.bo.every(v => Math.abs(v - 0.6) < 1e-6), 'others standing still: nothing is hushed or dropped');
  const one = mix([{ id: 2, x: 0.1, act: 1 }]);
  ok(one.s.bo[0] > 0.95 && one.s.bo.slice(1).every(v => Math.abs(v - 0.6) < 1e-6), `a dancer on the far left brightens section 0 only (${one.s.bo.map(v => v.toFixed(2))})`);
  ok(one.lo[0] < 0.4 && one.hi[0] > 0.75 && one.lo.slice(1).every(v => Math.abs(v - 0.8) < 1e-6), `...and makes it pump on the beat (${one.lo[0].toFixed(2)}..${one.hi[0].toFixed(2)}), the others steady`);
  const right = mix([{ id: 2, x: 0.95, act: 1 }]);
  ok(right.s.act[3] > 0.95 && right.s.act[0] < 0.01, 'a dancer on the far right moves the last section');
  const two = mix([{ id: 2, x: 0.3, act: 0.2 }, { id: 3, x: 0.35, act: 1 }]);
  ok(two.s.act[1] > 0.95, 'two people on one section: the livelier one counts');
  // they stop: the section settles back without a jump
  const o = new Orchestra(stems); o.setAll(0.8); let prev, jump = 0, s;
  for (let i = 0; i < 240; i++) { const t = i / 30; s = o.update(f, t * 1000, { parts: [{ id: 2, x: 0.1, act: t < 3 ? 1 : 0 }], energy: 0, beat: 0.5 });
    if (prev) jump = Math.max(jump, Math.abs(s.bo[0] - prev)); prev = s.bo[0]; }
  ok(s.act[0] < 0.05 && Math.abs(s.bo[0] - 0.6) < 0.03 && jump < 0.05, `they stop: section 0 settles back (brightness ${s.bo[0].toFixed(2)}, largest step ${jump.toFixed(3)})`);
}
