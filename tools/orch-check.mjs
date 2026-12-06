#!/usr/bin/env node
// Headless check of orchestrator.html against the demo conductor. Needs the repo served on :8011
// (python3 -m http.server 8011) and `cd tools && npm install && npx playwright install chromium`.
// Writes screenshots and a recorded take to /tmp/orch-shots/.
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://localhost:8011/orchestrator.html';
const SHOTS = '/tmp/orch-shots';
const args = process.argv.slice(2);
fs.mkdirSync(SHOTS, { recursive: true });
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const meanPix = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => {
  const gl = document.getElementById('gl').getContext('webgl');
  const px = new Uint8Array(4 * 64 * 64);
  gl.readPixels(gl.drawingBufferWidth / 2 - 32, gl.drawingBufferHeight / 2 - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2];
  r(s / (px.length / 4 * 3));
}))));
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

// --- a. three surfaces over the demo loop ---
for (const [surface, w, h] of [['ceiling', 1920, 780], ['circle1', 960, 952], ['circle2', 960, 952]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(`${BASE}?role=solo&demo=1&surface=${surface}`);
  const sels = new Set(), lvMax = [0, 0, 0, 0];
  const shots = new Set([6, 14, 22, 30, 44]);
  const t0 = Date.now();
  while ((Date.now() - t0) / 1000 < 46) {
    const t = (Date.now() - t0) / 1000;
    for (const s of [...shots]) if (t >= s) { shots.delete(s); await page.screenshot({ path: `${SHOTS}/${surface}-${s}s.png` }); }
    const st = await page.evaluate(() => window.__orch?.state());
    if (st) { sels.add(st.sel); (st.lv || []).forEach((v, i) => lvMax[i] = Math.max(lvMax[i], v)); }
    await new Promise(r => setTimeout(r, 250));
  }
  const audio = await page.evaluate(() => window.__orch?.audio());
  ok(errs.length === 0, `${surface}: no page/console errors ${errs.slice(0, 2).join(' | ')}`);
  ok(sels.size >= 3, `${surface}: sel visited ${sels.size} values ${[...sels]}`);
  ok(lvMax.filter(v => v > 0.3).length >= 2, `${surface}: stems over 0.3: ${lvMax.map(v => v.toFixed(2))}`);
  ok(audio?.state === 'running', `${surface}: audio ${audio?.state}`);
  await page.close();
}

// --- a2. audio stays locked: <= 1 source restart over a 20 s steady-state window ---
{
  const page = await browser.newPage({ viewport: { width: 960, height: 780 } });
  await page.goto(`${BASE}?role=solo&demo=1&surface=ceiling`);
  await new Promise(r => setTimeout(r, 8000));
  const r0 = await page.evaluate(() => window.__orch?.audio()?.restarts ?? -1);
  await new Promise(r => setTimeout(r, 20000));
  const r1 = await page.evaluate(() => window.__orch?.audio()?.restarts ?? -1);
  ok(r1 - r0 <= 1, `mixer restarts over 20 s: ${r1 - r0}`);
  await page.close();
}

// --- b. cam hub + view over BroadcastChannel ---
{
  const ctx = await browser.newContext({ viewport: { width: 960, height: 952 } });
  const A = await ctx.newPage(), B = await ctx.newPage();
  const errs = [];
  for (const p of [A, B]) { p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !m.location()?.url?.includes('takes/default.conduct.json')) errs.push(m.text()); }); }
  await A.goto(`${BASE}?role=cam&demo=1`);
  await B.goto(`${BASE}?role=view&surface=circle1`);
  await new Promise(r => setTimeout(r, 4000));
  const n1 = await B.evaluate(() => window.__orch?.state()?.n ?? -1);
  await new Promise(r => setTimeout(r, 2000));
  const n2 = await B.evaluate(() => window.__orch?.state()?.n ?? -1);
  ok(n2 > n1 && n1 > 0, `view receives hub packets (${n1} -> ${n2})`);
  const mean = await meanPix(B);
  ok(mean > 2, `view is drawing (mean channel ${mean.toFixed(1)})`);
  await B.screenshot({ path: `${SHOTS}/view-circle1.png` });
  ok(errs.length === 0, `cam+view: no errors ${errs.slice(0, 2).join(' | ')}`);
  await ctx.close();
}

// --- c. record a take on the hub, replay it on a view ---
{
  const page = await browser.newPage({ viewport: { width: 960, height: 952 } });
  await page.goto(`${BASE}?role=solo&demo=1&surface=ceiling`);
  await new Promise(r => setTimeout(r, 2000));
  await page.evaluate(() => window.__orch.rec());
  await new Promise(r => setTimeout(r, 5000));
  const dl = page.waitForEvent('download', { timeout: 5000 });
  await page.evaluate(() => window.__orch.rec());
  const d = await dl;
  await d.saveAs(`${SHOTS}/demo.conduct.json`);
  fs.copyFileSync(`${SHOTS}/demo.conduct.json`, new URL('../demo.conduct.json', import.meta.url).pathname);
  const frames = JSON.parse(fs.readFileSync(`${SHOTS}/demo.conduct.json`, 'utf8')).frames.length;
  ok(frames > 100, `recorded ${frames} packets`);
  await page.close();

  const v = await browser.newPage({ viewport: { width: 960, height: 952 } });
  const errs = [];
  v.on('pageerror', e => errs.push(e.message));
  v.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await v.goto(`${BASE}?role=view&surface=ceiling&take=/demo.conduct.json`);
  await new Promise(r => setTimeout(r, 3000));
  const a = await v.evaluate(() => window.__orch?.state()?.T);
  await new Promise(r => setTimeout(r, 2500));
  const b2 = await v.evaluate(() => window.__orch?.state()?.T);
  const f0 = JSON.parse(fs.readFileSync(`${SHOTS}/demo.conduct.json`, 'utf8')).frames[0].T;
  ok(a != null && b2 != null && Math.abs(b2 - a) > 0.2 && a >= f0, `take replays by T (frame T ${a?.toFixed?.(2)} -> ${b2?.toFixed?.(2)})`);
  await v.screenshot({ path: `${SHOTS}/take-replay.png` });
  ok(errs.length === 0, `take view: no errors ${errs.slice(0, 2).join(' | ')}`);
  await v.close();
  fs.rmSync(new URL('../demo.conduct.json', import.meta.url).pathname);
}

// --- d. PeerJS path across two isolated browser contexts (--net; needs internet) ---
if (args.includes('--net')) {
  const room = 'orchtest' + Math.random().toString(36).slice(2, 8);
  const A = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const B = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const C = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const pA = await A.newPage(), pB = await B.newPage(), pC = await C.newPage();
  const errs = [];
  for (const p of [pA, pB, pC]) { p.on('pageerror', e => errs.push(e.message)); }
  await pA.goto(`${BASE}?role=cam&demo=1&room=${room}`);                    // hub
  await pB.goto(`${BASE}?role=view&surface=circle1&room=${room}`);         // PeerJS view
  await pC.goto(`${BASE}?role=view&surface=circle1&room=${room}&peer=127.0.0.1:1`); // unreachable peer server -> no path at all
  let n0 = -1, n1 = -1, nC = -1;
  for (let i = 0; i < 40 && n1 <= 0; i++) {
    await new Promise(r => setTimeout(r, 500));
    n0 = await pB.evaluate(() => window.__orch?.state()?.n ?? -1).catch(() => -1);
    n1 = await pB.evaluate(() => window.__orch?.state()?.n ?? -1).catch(() => -1);
  }
  n1 = await pB.evaluate(() => window.__orch?.state()?.n ?? -1).catch(() => -1);
  nC = await pC.evaluate(() => window.__orch?.state()?.n ?? -1).catch(() => -1);
  ok(n1 > 0, `PeerJS: view receives hub packets across contexts (n=${n1})`);
  ok(nC === -1, `PeerJS: unreachable peer server means no packets (n=${nC}) -> proves BroadcastChannel did not carry them`);
  ok(errs.length === 0, `PeerJS: no page errors ${errs.slice(0, 2).join(' | ')}`);
  await Promise.all([A.close(), B.close(), C.close()]);
}
await browser.close();
console.log('done -> ' + SHOTS);
