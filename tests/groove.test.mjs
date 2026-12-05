// node tests/groove.test.mjs  -- the groove's clock and patterns against a stub audio clock
globalThis.setInterval = () => 1; globalThis.clearInterval = () => {};   // the test turns the clock by hand
const { Groove, FEEL, foldTempo } = await import('../groove.js');
const { BodyTracker, stickFigure, OUT } = await import('../body.js');
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => ({ connect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), type: '', buffer: null });
const ctx = { currentTime: 0, sampleRate: 8000, createGain: node, createOscillator: node, createBiquadFilter: node, createBufferSource: node, createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }) };

// a groove whose drums are recorded instead of played; run(bars, energy) turns the clock and returns the hits of the last bar
function rig(profile, mode = 1) {
  ctx.currentTime = 0;
  const g = new Groove(ctx, node(), node()), hits = [];
  g.drum = (kind, t, vel) => hits.push({ kind, t, vel, step: kind === 'accent' ? -1 : (g.step) % 16 });
  if (profile) g.setProfile(profile);
  g.setMode(mode);
  const run = (bars, energy, extra = {}) => {
    for (let i = 0; i < 300; i++) g.feed({ energy, ...extra });          // let the energy settle
    const start = hits.length, until = g.step + bars * 16;
    while (g.step < until) { ctx.currentTime += 0.025; g.feed({ energy, ...extra }); g.tick(); }
    return hits.slice(start);
  };
  return { g, hits, run };
}
const steps = (hs, kind) => [...new Set(hs.filter(h => h.kind === kind).map(h => h.step))].sort((a, b) => a - b).join(',');

let r = rig();
ok(r.run(2, 0).length === 0, 'nobody moving: no drums');
let h = r.run(1, 0.2);
ok(steps(h, 'low') === '0,8' && !steps(h, 'mid') && !steps(h, 'high'), `a little movement: the low drum on beats 1 and 3 only (${steps(h, 'low')})`);
h = r.run(1, 0.45);
ok(steps(h, 'low') === '0,6,8' && steps(h, 'high') === '0,2,4,6,8,10,12,14' && !steps(h, 'mid'), 'more: a syncopated low drum and the shaker in eighths');
h = r.run(1, 0.95);
ok(steps(h, 'low') === '0,6,8,14' && steps(h, 'mid') === '4,12' && steps(h, 'high').split(',').length === 16, 'dancing hard: backbeat and sixteenth-note shaker too');
h = r.run(4, 0);
ok(h.filter(x => x.step >= 0).length < 40 && r.run(1, 0).length === 0, 'when they stop, the beat thins out and is gone within a few bars');
const dts = r.hits.filter(x => x.kind === 'low').map(x => x.t), bar = 60 / 108 * 4;
ok(Math.abs((dts[1] - dts[0]) - bar / 2) < 0.002, `steps are on the grid at the mode's tempo (half a bar = ${(dts[1] - dts[0]).toFixed(3)} s)`);

r = rig({ id: 'egypt', kind: 'orchestra' }); h = r.run(1, 0.3);
ok(steps(h, 'low') === '0,8' && steps(h, 'mid') === '2,6,12', 'Egyptian mode plays maqsum: dum tek . tek dum . tek .');
r = rig({ id: 'takemitsu', kind: 'orchestra' }); h = r.run(1, 0.95);
ok(steps(h, 'low') === '0' && steps(h, 'mid') === '10,15' && !steps(h, 'high') && r.g.bpm === 66, 'Takemitsu stays sparse even at full energy: one drum a bar, two woodblocks, 66 bpm');
r = rig({ id: 'custom', kind: 'orchestra', groove: { ...FEEL.default, bpm: 90 } });
ok(r.g.bpm === 90, 'a mode can bring its own groove in profiles.js');
r = rig({ id: 'techno', kind: 'techno' });
ok(r.run(2, 1).length === 0 && /own beat/.test(r.g.status()), 'techno keeps its own drum machine: the groove stays silent');

// tempo leans towards the dancers' bounce, slowly, and comes back
ok(foldTempo(58, 108).toFixed(0) === '116' && foldTempo(232, 108).toFixed(0) === '116' && foldTempo(100, 108) === 100 && foldTempo(0, 108) === 108, 'a bounce at half or double time is read at the tempo it implies');
r = rig(); r.run(8, 0.5, { bpm: 58 });
ok(r.g.bpm > 112 && r.g.bpm <= 116.01, `eight bars of a 116 bpm bounce pull 108 up to ${r.g.bpm.toFixed(1)}`);
const before = r.g.bpm; ctx.currentTime += 0.025; r.g.tick();
ok(Math.abs(r.g.bpm - before) <= 0.0501, 'tempo never jumps: at most 2 bpm a second');
r.run(12, 0.5);
ok(Math.abs(r.g.bpm - 108) < 1, `without a bounce it drifts back to the mode's tempo (${r.g.bpm.toFixed(1)})`);

// a sharp stroke is an accent at once, not on the grid
r = rig(); r.run(1, 0.3); let n0 = r.hits.length; r.g.feed({ energy: 0.3, hit: true }); r.g.feed({ energy: 0.3, hit: true });
ok(r.hits.length === n0 + 1 && r.hits.at(-1).kind === 'accent' && r.hits.at(-1).t === ctx.currentTime, 'a strike plays an accent immediately, and only one per stroke');
r = rig(); r.g.pulse = 0; r.run(1, 0.3); r.g.pulse = 0.8;
ok(r.g.takePulse() === 0.8 && r.g.takePulse() === 0, 'the picture can read each low drum once');

// rhythm lock: pitch moves only on eighth notes
const tip = OUT.indexOf('rTip') * 2 + 1, mk = (y, g = 1, hRun) => ({ v: [{ a: 1, g, j: Object.assign(Array(32).fill(0), { [tip]: y }), ...(hRun != null ? { h: hRun } : {}) }, null] });
r = rig(null, 2); r.run(1, 0.3);
const eighth = 60 / r.g.bpm / 2, seen = [];
for (let i = 0; i < 40; i++) { ctx.currentTime += eighth / 5; r.g.tick(); const b = mk(-0.02 * i); r.g.lock(b); seen.push(b.v[0].h); }
const changes = seen.filter((v, i) => i && v !== seen[i - 1]).length;
ok(changes >= 6 && changes <= 9 && new Set(seen).size < 12, `hand rising smoothly over 8 eighth notes: the pitch steps ${changes} times, not 40`);
let b = mk(-0.5, 0); r.g.lock(b); ok(b.v[0].h === undefined, 'a silent voice is not held');
b = mk(-1.2); r.g.lock(b); ok(Math.abs(b.v[0].h - 1.2 / 1.7) < 0.01, 'a new note starts at the hand, not at the last held pitch');
b = mk(-0.3, 1, 0.9); r.g.lock(b); ok(b.v[0].h === 0.9, 'a twirl\'s run plays through the lock');
r = rig(null, 1); b = mk(-0.7); r.g.lock(b); ok(b.v[0].h === undefined, 'beat without lock leaves the pitch alone');

// with the real tracker: a packet survives the trip to the screen as JSON and still locks
const tr = new BodyTracker(); let pk;
for (let i = 0; i < 45; i++) pk = tr.update([stickFigure({ r: 1.9 + 0.7 * Math.sin(i / 30 * Math.PI) })], Math.round(i / 30 * 1000));
r = rig(null, 2); r.run(1, 0.3); const wire = JSON.parse(JSON.stringify(pk)); r.g.lock(wire);
ok(wire.v[0].g === 1 && Math.abs(wire.v[0].h - -pk.v[0].j[tip] / 1.7) < 0.01 && wire.v[1].h === undefined, `real packet over the wire: the sounding voice is locked at its hand height (h=${wire.v[0].h?.toFixed(2)}), the silent one untouched`);
console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED');
