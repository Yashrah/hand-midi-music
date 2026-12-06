import { chromium } from 'playwright';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const page = browser.contexts()[0].pages().find(p => p.url().includes('orchestrator')) || browser.contexts()[0].pages()[0];
const cmd = process.argv[2] || 'status';
if (cmd === 'go') await page.click('#go').catch(e => console.log('click:', e.message.slice(0, 80)));
if (cmd === 'key') await page.keyboard.press(process.argv[3]);
if (cmd === 'goto') await page.goto(process.argv[3]);
const n = +(process.argv[4] || (cmd === 'status' ? 1 : 3));
for (let i = 0; i < n; i++) {
  await page.waitForTimeout(cmd === 'status' ? 300 : 3000);
  const s = await page.evaluate(() => ({ msg: document.getElementById('msg')?.textContent, st: window.__orch?.state?.(), vids: [...document.querySelectorAll('video')].map(v => `${v.videoWidth}x${v.videoHeight} rs${v.readyState}`) }));
  const cams = await page.evaluate(() => window.__orch?.cams?.().map(c => `${(c.label||'').slice(0,11)}${c.failed ? ' FAILED' : ''} seen ${+c.seen} conf ${(c.conf??0).toFixed(2)} raw ${(c.raw??0).toFixed(0)} cyaw ${(c.cyaw??0).toFixed(0)} on ${+c.on} lift ${(c.lift??0).toFixed(2)} eL ${(c.eL??0).toFixed(0)} eR ${(c.eR??0).toFixed(0)} fps ${c.fps} age ${Math.round(c.age??0)}`) ?? []).catch(() => []);
  for (const c of cams) console.log('   ', c);
  console.log(i, JSON.stringify(s.msg), s.vids.join(' | '), s.st ? `seen ${s.st.seen} yaw ${s.st.yaw?.toFixed(0)} on ${s.st.on} lift ${s.st.lift?.toFixed(2)} spread ${s.st.spread?.toFixed(2)} sel ${s.st.sel} lv ${s.st.lv.map(v => v.toFixed(2))}` : 'no packet');
}
await page.screenshot({ path: `/tmp/camtest/live-${Date.now() % 100000}.png` }).then(() => console.log('shot ok'));
await browser.close();
