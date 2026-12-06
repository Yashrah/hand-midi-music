#!/usr/bin/env node
// Render a .conduct.json take to video at a NODE surface's resolution.
//
//   node tools/orch-render.mjs take.conduct.json --surface ceiling --out ceiling.mp4
//   node tools/orch-render.mjs take.conduct.json --surface circle2 --channels 4 --out circle2-quad.mp4
//
// --surface ceiling | circle1 | circle2     --fps 30     --seconds N     --channels 2|4     --no-audio
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const takePath = args.find(a => !a.startsWith('--'));
if (!takePath) { console.error('usage: node tools/orch-render.mjs take.conduct.json --surface ceiling|circle1|circle2 [--fps 30] [--seconds N] [--out file] [--channels 2|4] [--no-audio]'); process.exit(1); }
const surface = flag('surface', 'ceiling'), fps = +flag('fps', 30), limit = +flag('seconds', 0);
const channels = +flag('channels', 2), noAudio = args.includes('--no-audio');
const outPath = flag('out', `${path.basename(takePath).replace(/\.conduct\.json$/, '').replace(/\.json$/, '')}-${surface}.mp4`);
const SIZES = { ceiling: [3840, 1560], circle1: [1920, 1904], circle2: [1920, 1904] };
if (!SIZES[surface]) { console.error('unknown surface ' + surface); process.exit(1); }
const [W, H] = SIZES[surface];

// serve the repo + the take (ES modules need http)
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (req.url.startsWith('/__take')) file = path.resolve(takePath);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on('pageerror', e => { console.error('page error:', e.message); process.exitCode = 1; });
const takeTrack = JSON.parse(fs.readFileSync(takePath, 'utf8')).track || 'builtin';
await page.goto(`${base}/orchestrator.html?role=view&surface=${surface}&offline=1&track=${takeTrack}&take=/__take`);
await page.waitForFunction(() => window.orchInfo?.());
const info = await page.evaluate(() => window.orchInfo());
const seconds = limit ? Math.min(limit, info.seconds) : info.seconds, total = Math.floor(seconds * fps);
console.log(`${path.basename(takePath)}: ${info.frames} packets, ${info.seconds.toFixed(1)} s (rendering ${seconds.toFixed(1)}) → ${W}x${H} @ ${fps} → ${outPath}`);

// audio: render the whole take's mix offline, write WAV next to the video
let wavPath = null;
if (!noAudio) {
  const chunks = await page.evaluate(ch => window.orchAudio(ch), channels);
  wavPath = outPath.replace(/\.\w+$/, '') + '.wav';
  const fd = fs.openSync(wavPath, 'w');
  for (let i = 0; i < chunks; i++) {
    const b64 = await page.evaluate(i => window.orchAudioChunk(i), i);
    fs.writeSync(fd, Buffer.from(b64, 'base64'));
  }
  fs.closeSync(fd);
  console.log(`audio: ${channels}ch WAV -> ${wavPath}`);
}

// pick the frame codec by speed
const t0 = Date.now();
const sample = async fmt => { const s = Date.now(); const d = await page.evaluate((f) => window.orchFrame(0.01, f), fmt); return { ms: Date.now() - s, kb: d.length * 3 / 4 / 1024 }; };
const pngT = await sample('png'), jpgT = await sample('jpeg');
const useJpeg = jpgT.ms < pngT.ms * 0.7;
console.log(`frame pull: png ${pngT.ms} ms/${(pngT.kb / 1024).toFixed(1)} MB, jpeg ${jpgT.ms} ms/${jpgT.kb} kB -> using ${useJpeg ? 'jpeg' : 'png'}`);

const codec = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
const ffArgs = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps),
  ...(useJpeg ? ['-c:v', 'mjpeg'] : ['-c:v', 'png']), '-i', '-',
  ...(wavPath ? ['-i', wavPath, '-c:a', 'aac', '-b:a', '320k', ...(channels === 4 ? ['-channel_layout', 'quad'] : []), '-shortest'] : []),
  ...codec, outPath];
const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise(r => ff.on('close', r));

for (let i = 0; i < total; i++) {
  const data = await page.evaluate(([t, f]) => window.orchFrame(t, f), [i / fps, useJpeg ? 'jpeg' : 'png']);
  const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (i % 30 === 0) process.stdout.write(`\r${i}/${total} frames, ${((Date.now() - t0) / 1000 / (i + 1) * (total - i - 1)).toFixed(0)} s left   `);
}
ff.stdin.end();
const code = await done;
await browser.close(); server.close();
console.log(code ? `\nffmpeg failed (${code})` : `\nwrote ${outPath} in ${((Date.now() - t0) / 1000).toFixed(0)} s (${((Date.now() - t0) / 1000 / Math.max(1, total)).toFixed(2)} s/frame)`);
process.exit(code || process.exitCode || 0);
