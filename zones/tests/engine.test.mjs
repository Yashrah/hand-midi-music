// node zones/tests/engine.test.mjs : the demo visitor's arc must bring the five roles in, in order, and take them out again.
import { CONFIG } from '../config.js';
import { Engine } from '../engine.js';
import { demoVisitor, LOOP } from '../demo.js';
const evs = [], eng = new Engine(CONFIG, e => evs.push(e));
for (let t = 0; t < LOOP; t += 1 / 60) { const v = demoVisitor(t, CONFIG.room); eng.update([{ id: 1, ...v }], t); eng.tick(t); }
const notes = evs.filter(e => !e.cut), first = r => notes.find(e => e.role === r)?.t, last = r => notes.filter(e => e.role === r).at(-1)?.t;
const row = r => `role ${r}: ${notes.filter(e => e.role === r).length} notes, first ${first(r)?.toFixed(1)} s, last ${last(r)?.toFixed(1)} s`;
for (const r of [1, 2, 3, 4, 5]) console.log(row(r));
for (const z of [0, 1, 2]) console.log(`zone ${z}:`, [1, 2, 3, 4, 5].map(r => notes.filter(e => e.zone === z && e.role === r).length).join(' '), [...new Set(notes.filter(e => e.zone === z).map(e => e.inst))].join(','));
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } };
ok(first(1) < first(2) && first(2) < first(3) && first(3) < first(4) && first(4) < first(5), 'roles enter in order');
ok(last(5) < last(4) && last(4) < last(3) && last(3) < last(1), 'roles leave in reverse order');
ok(last(2) < LOOP - 6, 'ringing notes stop when the visitor stands still');
const pcs = new Set(CONFIG.scale.map(s => (s + CONFIG.key) % 12)); pcs.add(7);
ok(notes.every(e => e.inst === 'melodic_tom' || pcs.has(e.midi % 12)), 'every pitch is in the scale');
for (const z of CONFIG.zones) for (const r of Object.values(z.ring)) ok(CONFIG.ranges[r[0]][0] <= r[1] && CONFIG.ranges[r[0]][1] >= r[2], 'range ' + r[0]);
ok(notes.every(e => { const r = CONFIG.ranges[e.inst]; return e.midi >= r[0] - 2 && e.midi <= r[1] + 2; }), 'every note has a sample near it');
console.log(process.exitCode ? 'FAILED' : 'ok', notes.length, 'notes');
