// conduct.html: a visitor conducts Holst's Mars. role=solo (default) is the hub: camera or demo conductor,
// the player, sound, and a view. role=view is a silent surface that follows the hub on this machine
// (BroadcastChannel). panel=all (preview: ceiling + both circles) | ceiling | circle1 | circle2.
// &demo=1 scripted conductor, &mouse=1 the mouse is the baton, &look=1..4, &bar=, &audio=0, &res=, &ceilh=1600.

import { Orienter, figure3d } from './orient.js';
import { Baton, tempoRatio, demoConductor, DEMO_LEN } from './conduct/gesture.js';
import { loadScore, Player, SECTIONS } from './conduct/player.js';
import { Stage, LOOKS } from './conduct/looks.js';

const MP_VER = '0.10.14', MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const POSE_MODEL = m => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/1/pose_landmarker_${m}.task`;
const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
const ROLE = Q.get('role') === 'view' ? 'view' : 'solo', HUB = ROLE === 'solo';
const PANEL = ['ceiling', 'circle1', 'circle2'].includes(Q.get('panel') || Q.get('surface')) ? (Q.get('panel') || Q.get('surface')) : 'all';
const DEMO = Q.get('demo') === '1', MOUSE = Q.get('mouse') === '1', AUDIO = Q.get('audio') !== '0';
const ROOM = (Q.get('room') || 'node').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'node';
const CEIL = { w: 3840, h: +Q.get('ceilh') || 1600 }, CIRC = { w: 1920, h: 1904 }, RES = +Q.get('res') || 0;
const lookQ = Q.get('look'), look0 = LOOKS.includes(lookQ) ? LOOKS.indexOf(lookQ) : Math.max(0, Math.min(3, (+lookQ || 2) - 1));
const START_BAR = Q.get('bar') != null ? Math.max(0, (+Q.get('bar') || 1) - 1) : DEMO ? 25 : 0;
const clamp01 = v => Math.max(0, Math.min(1, v)), ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const ang = (a, b) => Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);

// ---------- surfaces ----------
const stages = {};
for (const id of ['ceiling', 'circle1', 'circle2']) {
  if (PANEL !== 'all' && PANEL !== id) { $(id).parentElement.remove(); continue; }
  stages[id] = new Stage($(id), { panel: id, look: look0, sections: id === 'circle1' ? [3] : id === 'circle2' ? [0] : null });
}
if (PANEL !== 'all') document.body.classList.add('single');
if (Q.get('rot') || Q.get('mirror') === '1') $('room').style.transform = `rotate(${+Q.get('rot') || 0}deg) scaleX(${Q.get('mirror') === '1' ? -1 : 1})`;
function layout() {
  const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  const size = (id, cw, ch, native) => { const c = stages[id]?.cv; if (!c) return; c.style.width = cw + 'px'; c.style.height = ch + 'px';
    const k = RES ? RES * native.w / cw : dpr, w = Math.round(cw * k), h = Math.round(ch * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; stages[id].paperReady = false; } };
  if (PANEL === 'all') {
    const cw = Math.min(W - 20, (H * 0.5) * CEIL.w / CEIL.h), d = Math.min(H * 0.36, W * 0.3);
    size('ceiling', cw, cw * CEIL.h / CEIL.w, CEIL); size('circle1', d, d, CIRC); size('circle2', d, d, CIRC);
  } else { const n = PANEL === 'ceiling' ? CEIL : CIRC, k = Math.min(W / n.w, H / n.h); size(PANEL, n.w * k, n.h * k, n); }
}
addEventListener('resize', layout); layout();
let look = look0, S = null, lastDraw = performance.now();
const setLook = i => { look = ((i % 4) + 4) % 4; for (const s of Object.values(stages)) s.setLook(look); };
const onNote = ev => { const now = performance.now() / 1000; for (const s of Object.values(stages)) s.note(ev, now); };
const onState = s => { S = s; if (s.look !== look) setLook(s.look);
  if (stages.circle2) { stages.circle2.sections = [s.sel >= 0 ? s.sel : 0]; if ($('lab2')) $('lab2').textContent = `circle 2: the section you face (${SECTIONS[stages.circle2.sections[0]].label.toLowerCase()})`; }
  if (stages.circle1) { stages.circle1.sections = [s.sel === 3 ? 0 : 3]; if ($('lab1')) $('lab1').textContent = `circle 1: ${SECTIONS[stages.circle1.sections[0]].label.toLowerCase()}`; }   // never the same as circle 2
  for (const st of Object.values(stages)) st.state(s); };
function draw() {
  const now = performance.now(), dt = Math.min(0.1, (now - lastDraw) / 1000); lastDraw = now;
  for (const s of Object.values(stages)) s.draw(now / 1000, dt);
  requestAnimationFrame(draw);
}
const bc = 'BroadcastChannel' in self ? new BroadcastChannel(`conduct-${ROOM}`) : null;

// ---------- view: follow the hub ----------
if (!HUB) {
  $('start').classList.add('hidden');
  if (bc) bc.onmessage = e => { const d = e.data; if (d.t === 'n') onNote(d.ev); else if (d.t === 's') onState(d.s); };
  requestAnimationFrame(draw);
}

// ---------- hub ----------
let ctx, player, score, ori = new Orienter(), baton = new Baton(), yawOff = 0, hid = false, demoT0 = 0, demoLoop = 0;
let lastFG = null, lastFresh = 0, mouse = { x: 0.5, y: 0.8 }, pose = null, video = $('video'), lastVideoT = -1, lastF = performance.now(), tuttiT = null, sel = -1, world = null;
const lv = SECTIONS.map(() => 0.55);
window.__conduct = { state: () => S, player: () => player, audio: () => ({ state: ctx?.state, quad: player?.quad, channels: ctx?.destination.channelCount, max: ctx?.destination.maxChannelCount, voices: player?.voices }) };

async function startHub() {
  $('go').disabled = true;
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  score = await loadScore('conduct/mars.json');
  player = new Player(ctx, score, { speakers: Q.get('speakers') === '2' ? 2 : 'auto', silent: !AUDIO, samples: Q.get('samples') === 'fluid' ? 'fluid' : 'vsco' });
  if (!AUDIO) ctx.suspend();
  await player.loadSamples((a, b) => { $('msg').textContent = `loading instruments ${a}/${b}`; });
  player.seek(START_BAR);
  player.onNote = ev => { onNote(ev); bc?.postMessage({ t: 'n', ev }); };
  if (!DEMO && !MOUSE) await startCamera();
  $('start').classList.add('hidden');
  if (AUDIO && ctx.state !== 'running') { $('hint').classList.remove('hidden'); const wake = () => ctx.resume().then(() => $('hint').classList.add('hidden')); addEventListener('pointerdown', wake); addEventListener('keydown', wake); }
  demoT0 = performance.now();
  setInterval(() => player.tick(), 25);
  requestAnimationFrame(frame); requestAnimationFrame(draw);
}
async function startCamera() {
  $('msg').textContent = 'starting camera…';
  const { openCamera } = await import('./bodycam.js');
  await openCamera(video, { body: true, want: Q.get('camera') || 'front' });
  video.classList.remove('hidden');
  const { PoseLandmarker, FilesetResolver } = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  const make = d => PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: POSE_MODEL(Q.get('model') || 'full'), delegate: d }, runningMode: 'VIDEO', numPoses: 1 });
  try { pose = await make('GPU'); } catch { pose = await make('CPU'); }
}
function frame() {
  const now = performance.now(), dt = Math.min(0.1, (now - lastF) / 1000); lastF = now;
  let image = null, fresh = DEMO || MOUSE;
  if (DEMO && AUDIO && ctx.state !== 'running') demoT0 = now;   // the demo waits for sound
  if (DEMO) { const t = (now - demoT0) / 1000, loop = Math.floor(t / DEMO_LEN); if (loop !== demoLoop) { demoLoop = loop; player.seek(START_BAR); }
    const p = figure3d(demoConductor(t)); world = p.worldLandmarks; image = p.landmarks; }
  else if (MOUSE) { const e = 75 - 150 * mouse.y, p = figure3d({ yaw: ((mouse.x - 0.5) * 360 + 360) % 360, lElev: e, rElev: e, lAz: 35, rAz: 35 }); world = p.worldLandmarks; image = p.landmarks; }
  else if (pose && video.readyState >= 2 && video.currentTime !== lastVideoT) { lastVideoT = video.currentTime; fresh = true; const r = pose.detectForVideo(video, now); world = r.worldLandmarks?.[0] || null; image = r.landmarks?.[0] || null; }
  if (fresh) lastFresh = now; else if (now - lastFresh > 500) { world = null; fresh = true; }   // the camera stopped: nobody is conducting
  // only a new pose is a new measurement: the screen can refresh faster than the camera
  if (fresh || !lastFG) { const f0 = ori.update(world, image, now); lastFG = [f0, baton.update(world, now, f0.seen ? f0.yaw : null)]; }
  const [f, g] = lastFG, yaw = ((f.yaw - yawOff) % 360 + 360) % 360;
  const go = f.seen && g.moving;
  if (f.seen) { let best = 0, bd = 1e9; SECTIONS.forEach((s, i) => { const d = ang(yaw, s.bearing); if (d < bd) { bd = d; best = i; } });
    if (sel < 0 || (best !== sel && bd + 12 <= ang(yaw, SECTIONS[sel].bearing))) sel = best; }
  if (go && f.on && sel >= 0) lv[sel] += (clamp01(0.25 + f.lift) - lv[sel]) * ease(dt, 0.6);          // raise the arms toward a section: it comes forward
  if (f.seen && f.eL > 60 && f.eR > 60) { tuttiT ??= now; if (now - tuttiT > 700) lv.forEach((_, i) => lv[i] += (1 - lv[i]) * ease(dt, 0.5)); } else tuttiT = null;
  if (player.ended && !go && !DEMO && player.rate === 0) player.seek(0);   // the piece is over, the conductor has stopped and the sound is at rest: ready for the next one
  player.go = go;
  player.set({ ratio: tempoRatio(g, score.bpmAt(player.beat)), dyn: g.size, art: g.sharp, lv });
  const bar = player.bar, barStart = score.bars[bar], barLen = (score.bars[bar + 1] ?? score.beats) - barStart;
  const s = { beat: player.beat, bar, barStart, barLen, go: go ? 1 : 0, hold: player.holding ? 1 : 0, bpm: player.rate * 60, dyn: g.size, art: g.sharp, lv: [...lv],
    gains: player.gains || [1, 1, 1, 1], sel, yaw, hands: f.seen && g.hands ? g.hands.map(h => ({ x: h.x, y: h.y })) : null, look, seen: f.seen ? 1 : 0, beatBpm: g.bpm };
  onState(s); bc?.postMessage({ t: 's', s });
  if (!hid && PANEL === 'all') $('hud').textContent =
    `${score.composer}: ${score.title}   bar ${bar + 1}/${score.bars.length}\n` +
    `${player.holding ? 'WAITING for the conductor (holding the rhythm)' : go ? 'playing' : 'coming to rest'}\n` +
    `tempo     ${String(Math.round(s.bpm)).padStart(3)} bpm (written ${Math.round(score.bpmAt(player.beat))})${g.bpm ? `   your beat ${Math.round(g.bpm)}` : ''}\n` +
    `loudness  ${bar10(g.size)}  gesture size\n` + `attack    ${bar10(g.sharp)}  smooth .. sharp\n` +
    SECTIONS.map((x, i) => `${i === sel ? '>' : ' '} ${x.id.padEnd(9)} ${bar10(lv[i])}`).join('\n') +
    `\nlook ${look + 1} ${LOOKS[look]}   ${player.quad ? '4 speakers' : 'stereo'}   samples ${player.samples}${DEMO ? '   demo conductor' : MOUSE ? '   mouse is the baton' : ''}   keys 1-4 look, arrows bar, H hide`;
  requestAnimationFrame(frame);
}
const bar10 = v => '#'.repeat(Math.round(clamp01(v) * 10)).padEnd(10, '.');

addEventListener('pointermove', e => { mouse = { x: e.clientX / innerWidth, y: e.clientY / innerHeight }; });
addEventListener('keydown', e => {
  if (!HUB) return;
  if ('1234'.includes(e.key)) setLook(+e.key - 1);
  else if (e.key === 'ArrowRight') player?.seek(player.bar + 4);
  else if (e.key === 'ArrowLeft') player?.seek(player.bar - 4);
  else if (e.key === 'Home') player?.seek(0);
  else if (e.key === 'h' || e.key === 'H') { hid = !hid; $('hud').classList.toggle('hidden', hid); $('credit').classList.toggle('hidden', hid); document.querySelectorAll('.lab').forEach(l => l.classList.toggle('hidden', hid)); }
  else if (e.key === 'f' || e.key === 'F') yawOff = ori.yaw ?? 0;
});
if (HUB) {
  $('go').onclick = () => startHub().catch(e => { console.error(e); $('msg').textContent = 'Error: ' + (e.message || e); $('go').disabled = false; });
  if (DEMO) $('go').click();
}
