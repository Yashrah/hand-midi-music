#!/usr/bin/env node
// Render a .handtake to a video file at a NODE surface's resolution.
//
//   cd tools && npm install && npx playwright install chromium     (once)
//   node tools/render.mjs take.handtake --surface ceiling --out ceiling.mp4
//   node tools/render.mjs take.handtake --surface circle --window left  --out circle1.mp4
//   node tools/render.mjs take.handtake --surface circle --window right --out circle2.mp4 --audio take.webm
//
// --surface ceiling | circle | wall | hd     --window full | left | right     --fps 30     --seconds N (stop early)
// --audio file   mux this sound in           --prores   write ProRes 422 HQ .mov instead of H.264 .mp4
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const takePath = args.find(a => !a.startsWith('--') && a.endsWith('.handtake'));
if (!takePath) { console.error('usage: node tools/render.mjs take.handtake --surface ceiling|circle|wall|hd [--window full|left|right] [--fps 30] [--out file] [--audio file] [--seconds N] [--prores]'); process.exit(1); }
const surface = flag('surface', 'ceiling'), win = flag('window', 'full'), fps = +flag('fps', 30), audio = flag('audio'), limit = +flag('seconds', 0);
const prores = args.includes('--prores');
const outPath = flag('out', `${path.basename(takePath, '.handtake')}-${surface}${win === 'full' ? '' : '-' + win}.${prores ? 'mov' : 'mp4'}`);

// serve the repo (ES modules need http)
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', e => { console.error('page error:', e.message); process.exitCode = 1; });
await page.goto(`http://127.0.0.1:${server.address().port}/render.html?surface=${surface}&window=${win}`);
await page.setInputFiles('#file', takePath);
await page.waitForFunction(() => window.takeInfo());
const info = await page.evaluate(() => window.takeInfo());
const size = await page.evaluate(() => { const c = document.getElementById('out'); return [c.width, c.height]; });
const seconds = limit ? Math.min(limit, info.seconds) : info.seconds, total = Math.floor(seconds * fps);
console.log(`${path.basename(takePath)}: ${info.mode} / ${info.look}, ${info.seconds.toFixed(1)} s → ${size[0]}×${size[1]} @ ${fps} fps, ${total} frames → ${outPath}`);

const codec = prores ? ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le'] : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
  ...(audio ? ['-i', audio, '-c:a', prores ? 'pcm_s24le' : 'aac', ...(prores ? [] : ['-b:a', '320k']), '-shortest'] : []), ...codec, outPath], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise(r => ff.on('close', r));

const t0 = Date.now();
for (let i = 0; i < total; i++) {
  const png = await page.evaluate(fps => window.stepFrame(fps) && window.framePNG(), fps);
  if (!png) break;
  if (!ff.stdin.write(Buffer.from(png, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  if (i % 30 === 0) process.stdout.write(`\r${i}/${total} frames, ${((Date.now() - t0) / 1000 / (i + 1) * (total - i - 1)).toFixed(0)} s left   `);
}
ff.stdin.end();
const code = await done;
await browser.close(); server.close();
console.log(code ? `\nffmpeg failed (${code})` : `\nwrote ${outPath} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(code || process.exitCode || 0);
