// node tools/phone-check.mjs [base] -- a stand-in phone hub sends three people; index.html?phone=front must follow and play them
import { chromium } from 'playwright';
const BASE = process.argv[2] || 'http://localhost:8011', room = 'chk' + Math.random().toString(36).slice(2, 8);
const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m) || (!c && (process.exitCode = 1));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const phone = await browser.newPage(), view = await browser.newPage(), errs = [];
view.on('pageerror', e => errs.push(e.message));
await phone.goto(BASE + '/tests/'); await phone.addScriptTag({ url: 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js' });
await phone.evaluate(room => new Promise(done => {
  const person = (cx, wy, S = 0.5) => { const top = 0.5 - S / 2, sh = top + 0.18 * S, hip = top + 0.52 * S, w = 0.06 * S;
    return [[cx, top + 0.05 * S], [cx + w, sh], [cx - w, sh], [cx + 1.6 * w, sh + 0.15 * S], [cx - 1.6 * w, (sh + wy) / 2], [cx + 1.7 * w, hip], [cx - 2 * w, wy],
      [cx + 0.7 * w, hip], [cx - 0.7 * w, hip], [cx + 0.7 * w, hip + 0.25 * S], [cx - 0.7 * w, hip + 0.25 * S], [cx + 0.7 * w, top + S], [cx - 0.7 * w, top + S]].flatMap(([x, y]) => [x, y, 0.8]); };
  const peer = new Peer(`handmusic-${room}-front`), conns = []; let n = 0;
  peer.on('open', done); peer.on('connection', c => c.on('open', () => conns.push(c)));
  setInterval(() => { const wy = 0.3 + 0.12 * Math.sin(n / 4);
    const m = { t: 'b', n: n++, vw: 1920, vh: 1080, p: [person(0.3, wy), person(0.7, 0.6 - wy), person(0.5, 0.45, 0.3)], fps: 30, inf: 10, age: 40 };
    for (const c of conns) c.send(m); }, 33);
}), room);
await view.goto(`${BASE}/index.html?role=view&phone=front&room=${room}&profile=debussy`);
await view.click('.go[data-role="view"]');
let st; for (let i = 0; i < 40 && !(st?.n === 3 && st.played); i++) { await new Promise(r => setTimeout(r, 500));
  st = await view.evaluate(() => { const b = window.__phone?.(); return b && { ...b, played: (window.__played ||= b.playing) }; }); }
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
ok(st?.n === 3, `three people followed (${st?.n})`);
ok(st?.played, 'a note was played');
ok(st?.look === 'watercolor', `Debussy shows ${st?.look}`);
ok(st?.audio === 'running', `audio ${st?.audio}`);
await view.screenshot({ path: '/tmp/phone-check.png' });
await browser.close();
