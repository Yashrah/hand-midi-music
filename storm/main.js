// The page: reads the link, feeds people into the simulation, draws one surface, sends the events out.
import { Storm, P } from './sim.js';
import { Lightning, L } from './lightning.js';
import { DemoCrowd, Tracker } from './people.js';
import { StormAudio } from './audio.js';

const Q = new URLSearchParams(location.search), num = (k, d) => (Q.has(k) && isFinite(+Q.get(k)) ? +Q.get(k) : d);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ROOM = (Q.get('room') || 'node').replace(/[^a-z0-9_-]/gi, '');
const PANEL = (Q.get('panel') || 'ceiling').toLowerCase();
const CIRCLE = PANEL.startsWith('circle') ? (PANEL === 'circle2' ? 1 : 0) : -1;
const LEADS = CIRCLE < 0;                      // the ceiling decides where lightning strikes and makes the sound; circles follow it
// room: metres along (x on the ceiling's long side) and across; front = where the phone stands (z, y)
const room = { len: num('len', 8), wid: num('wid', 4), front: (Q.get('front') || '').split(',').map(Number) };
if (room.front.length !== 2 || room.front.some(isNaN)) room.front = [0, room.wid / 2];
// &size=3840x1600 fixes the drawing size in pixels; without it the window's size is used
const SIZE = (Q.get('size') || '').split('x').map(Number).filter(v => v > 0);
const GRID = (Q.get('grid') || '384x160').split('x').map(Number);
const VIEWS = ['sky', 'window', 'own', 'radar', 'ground'];
let view = VIEWS.includes(Q.get('view')) ? Q.get('view') : CIRCLE >= 0 ? 'window' : 'sky';
// 'window' view: which way this panel looks out, in degrees (0 = along the room away from the phone, 90 = towards the side where y grows).
// The eye stands 0.3 grid heights outside the wall behind it, so the view crosses the whole sky over the room before it reaches the land outside.
const FACE = num('face', CIRCLE === 1 ? 270 : 90) * Math.PI / 180;
function eyeFor(face, aspect) {      // grid position (0..1); the drawing measures in grid heights, so the grid's own proportions are used
  const c = Math.cos(face), s = Math.sin(face), back = Math.min(aspect / 2 / Math.max(Math.abs(c), 1e-6), 0.5 / Math.max(Math.abs(s), 1e-6)) + 0.3;
  return [0.5 - c * back / aspect, 0.5 - s * back];
}
const MANUAL = Q.get('manual') === '1';        // no clock of its own: __storm.step(dt) advances it (used to record at a fixed rate)
const SKY_KM = num('km', 3);                   // the room's long side stands for this many km of sky (sets the thunder delay)
const SPK = num('spk', 4);                     // side of the speaker square, metres
const SPIN = num('spin', 0.03);                // bands per second that sweep past a point at full storm (0 = they stand still)

const wrap = document.getElementById('wrap'), cv = document.getElementById('gl'), bolts = document.getElementById('bolts'), hud = document.getElementById('hud');
const b2 = bolts.getContext('2d');
if (Q.get('flipx') === '1' || Q.get('flipy') === '1') wrap.style.transform = `scale(${Q.get('flipx') === '1' ? -1 : 1}, ${Q.get('flipy') === '1' ? -1 : 1})`;
if (Q.get('ui') === '0') document.body.classList.add('hide');
let storm;
try { storm = new Storm(cv, { nx: GRID[0] || 384, ny: GRID[1] || 160 }); }
catch (e) { const el = document.getElementById('err'); el.style.display = 'grid'; el.textContent = e.message; throw e; }
const lightning = new Lightning(storm.pw, storm.ph);

// ---- people ----
const DEMO = Q.has('demo') || !Q.has('relay');   // without a relay there is no tracker to listen to, so the stand-in crowd plays
const crowd = new DemoCrowd(clamp(parseInt(Q.get('demo')) || 2, 0, 6), Q.get('act') || 'mix', room);
const tracker = new Tracker(room);
let relayUp = 0, relayMsgs = 0;
if (!DEMO) startRelay();
async function startRelay() {
  // same public relays, library and topic as phone/ (phone/config.js net, relayTopic in phone/index.html)
  const { CONFIG } = await import('../phone/config.js');
  const q = Q.get('relay'), urls = q === '1' ? CONFIG.net.relays : q.split(',');
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = CONFIG.net.mqttLib; s.onload = ok; s.onerror = bad; document.head.append(s); });
  // one camera only: every skeleton is placed from the single phone position `front`, so a second camera would put the same person somewhere else
  const cams = (Q.get('cams') || 'front').split(',').slice(0, 1);
  for (const url of urls) {
    const c = mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 20 });
    c.on('connect', () => { relayUp++; c.subscribe(cams.map(n => `handmusic/${ROOM}/${n}/b`)); });
    c.on('close', () => { relayUp = Math.max(0, relayUp - 1); });
    c.on('message', (topic, payload) => { try { tracker.onMessage(JSON.parse(payload.toString())); relayMsgs++; } catch (e) {} });
  }
}

// ---- events out: window event 'storm', and a BroadcastChannel so another page or module can listen ----
//   { type: 'lightning', t, x, y (room metres), u, v (0..1), energy 0..1, kind, lengthM, thunderDelayS: [per speaker] }
//   { type: 'state', t, intensity 0..1, people, regions: { cols, rows, rain: [..], wind: [..] }, speakers: [{ rain, wind }] }   10 times a second
const chan = 'BroadcastChannel' in window ? new BroadcastChannel(`storm-${ROOM}`) : null;
function emit(ev, extra) { window.dispatchEvent(new CustomEvent('storm', { detail: ev })); chan?.postMessage(extra ? { ...ev, ...extra } : ev); }
const speakers = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => ({ x: room.len / 2 + a * SPK / 2, y: room.wid / 2 + b * SPK / 2 }));  // FL, FR, RL, RR; front = the phone's wall
let audio = null;
function startAudio() { if (!LEADS || Q.get('sound') === '0') return; audio ??= new StormAudio(speakers, SKY_KM * 1000 / room.len); audio.resume(); }
addEventListener('pointerdown', startAudio); addEventListener('keydown', startAudio);

// ---- lightning ----
const live = [];           // strikes still on screen
let strikes = 0, intensity = 0, cover = 0, simT = 0;
const STAGE = { cloud: 18, rain: 12, upS: 12, downS: 18 };   // cloud and rain (grid averages) that count as a full storm; seconds to follow up and down
const swirl = [0.5, 0.5, 0];   // the banded storm: the cloud's middle (grid 0..1, followed slowly) and how far the bands have moved across (drawing only)
function addStrike(s, own) {
  s.born = simT; live.push(s); strikes++;
  if (live.length > 4) live.shift();
  storm.discharge(s.mask);
  if (!own) return;
  const x = s.start.x * room.len, y = s.start.y * room.wid;
  let len = 0; for (let k = 1; k < s.main.length; k++) { const a = s.cells[s.main[k]], b = s.cells[s.main[k - 1]]; len += Math.hypot((a.x - b.x) * room.len, (a.y - b.y) * room.wid); }
  const delays = audio ? audio.thunder(x, y, s.energy) : speakers.map(p => Math.hypot(x - p.x, y - p.y) * SKY_KM * 1000 / room.len / 343);
  emit({ type: 'lightning', t: simT, x, y, u: s.start.x, v: s.start.y, energy: s.energy, kind: s.kind, lengthM: len, thunderDelayS: delays },
    { shape: { cells: s.cells, main: s.main, mask: s.mask, start: s.start, end: s.end, energy: s.energy, seed: s.seed } });
}
if (chan && !LEADS) chan.onmessage = e => { if (e.data?.type === 'lightning' && e.data.shape) addStrike(e.data.shape, false); };

function regions(probe) {
  const cols = 4, rows = 2, rain = new Array(cols * rows).fill(0), wind = new Array(cols * rows).fill(0), { pw, ph } = storm;
  let cloud = 0, rr = 0, mx = 0, my = 0;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const i = (y * pw + x) * 4, r = (y * rows / ph | 0) * cols + (x * cols / pw | 0);
    rain[r] += probe[i + 1]; wind[r] += probe[i + 2]; cloud += probe[i + 3]; rr += probe[i + 1]; mx += probe[i + 3] * (x + .5) / pw; my += probe[i + 3] * (y + .5) / ph; }
  const n = pw * ph / (cols * rows);
  // rain: 1 ≈ the heaviest the model produces over a whole region; wind: cells per second / 12
  for (let r = 0; r < rain.length; r++) { rain[r] = clamp(rain[r] / n / 0.25); wind[r] = clamp(wind[r] / n / 12); }
  const spk = speakers.map(s => { let a = 0, b = 0, ws = 0;
    for (let r = 0; r < rain.length; r++) { const cx = ((r % cols) + 0.5) / cols * room.len, cy = ((r / cols | 0) + 0.5) / rows * room.wid, w = Math.exp(-((cx - s.x) ** 2 + (cy - s.y) ** 2) / 4); a += w * rain[r]; b += w * wind[r]; ws += w; }
    return { rain: a / ws, wind: b / ws }; });
  const recent = live.filter(s => simT - s.born < 3).length;
  return { regions: { cols, rows, rain, wind }, speakers: spk, middle: cloud > 1 ? [mx / cloud, my / cloud] : null, cloud: cloud / (pw * ph), rain: rr / (pw * ph), intensity: clamp(2.5 * cloud / (pw * ph) + 6 * rr / (pw * ph) + 0.12 * recent) };
}

// ---- drawing ----
let scale = num('res', 1), autoRes = !Q.has('res'), W = 0, H = 0;
function resize() {
  const w = SIZE.length === 2 ? SIZE[0] : innerWidth * devicePixelRatio, h = SIZE.length === 2 ? SIZE[1] : innerHeight * devicePixelRatio;
  W = Math.max(2, Math.round(w * scale)); H = Math.max(2, Math.round(h * scale));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const bw = Math.min(W, 1920), bh = Math.round(bw * H / W); if (bolts.width !== bw || bolts.height !== bh) { bolts.width = bw; bolts.height = bh; }
}
let cam = { centre: [0.5, 0.5], zoom: 1 };
// grid position (0..1) → position on this surface (0..1, y down)
function toScreen(u, v) {
  let qx = (u - cam.centre[0]) / cam.zoom, qy = (v - cam.centre[1]) / cam.zoom;
  if (CIRCLE >= 0) qx = qx * (storm.nx / storm.ny) / (W / H);
  return [qx + 0.5, 0.5 - qy];
}
function rnd(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0) >>> 0) / 4294967296; }
function drawBolts() {
  const w = bolts.width, h = bolts.height; b2.clearRect(0, 0, w, h);
  b2.lineCap = 'round'; b2.lineJoin = 'round'; b2.globalCompositeOperation = 'lighter';
  for (const s of live) {
    const age = simT - s.born; if (age > 0.5) continue;
    const r = rnd(s.seed), flick = age < 0.07 ? 1 : (0.35 + 0.65 * (Math.sin(age * 70) > 0 ? 1 : 0.3)) * (1 - age / 0.5);
    const jit = s.cells.map(() => [(r() - 0.5) * 0.8 / storm.pw, (r() - 0.5) * 0.8 / storm.ph]), onMain = new Set(s.main);
    const grown = Math.min(s.cells.length, Math.ceil(s.cells.length * age / 0.05) + 1);     // the channel is drawn growing for the first 50 ms
    const px = k => { const [x, y] = toScreen(s.cells[k].x + jit[k][0], s.cells[k].y + jit[k][1]); return [x * w, y * h]; };
    for (const pass of [0, 1, 2]) {
      b2.beginPath();
      for (let k = 1; k < grown; k++) { if (onMain.has(k) !== (pass >= 1)) continue; const a = px(s.cells[k].parent), b = px(k); b2.moveTo(a[0], a[1]); b2.lineTo(b[0], b[1]); }
      const lw = [1.6, 9, 2.6][pass] * (w / 1920) * (1 + s.energy) / (CIRCLE >= 0 ? Math.max(cam.zoom, 0.3) : 1) * (CIRCLE >= 0 ? 0.5 : 1);
      b2.shadowColor = 'rgba(150,170,255,1)'; b2.shadowBlur = [8, 40, 14][pass] * w / 1920;
      b2.strokeStyle = `rgba(${['175,190,255', '120,150,255', '255,255,255'][pass]},${[0.6, 0.35, 1][pass] * flick})`; b2.lineWidth = lw; b2.stroke();
    }
  }
}

// ---- keys ----
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k >= '0' && k <= '6') crowd.n = +k;
  else if (k === 'q') crowd.act = 'stand'; else if (k === 'w') crowd.act = 'walk'; else if (k === 'e') crowd.act = 'wave'; else if (k === 'r') crowd.act = 'mix';
  else if (k === 'v') view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
  else if (k === 'h') document.body.classList.toggle('hide');
});

// ---- the loop ----
let last = performance.now(), frames = 0, fps = 0, fpsT0 = last, slowSince = 0, probeIn = 0, people = [], stateIn = 0, lastState = null;
function step(dt) {
  simT += dt;
  const clock = MANUAL ? simT : Date.now() / 1000;                 // demo people follow the wall clock, so every panel sees the same crowd
  people = DEMO ? crowd.at(clock) : tracker.at(performance.now(), dt);
  storm.step(dt, people);
  if ((probeIn -= dt) <= 0) {                                       // 15 times a second: read the coarse grid back, test for lightning
    probeIn = 1 / 15; const probe = storm.readProbe();
    if (LEADS) { const s = lightning.update(probe, 1 / 15); if (s) addStrike(s, true); }
    lastState = regions(probe); intensity = lastState.intensity;
    if (LEADS && (stateIn -= 1 / 15) <= 0) { stateIn = 0.1; emit({ type: 'state', t: simT, intensity, people: people.length, ...lastState }); audio?.set(lastState.speakers); }
  }
  // how far the sky has come from clear (0) through scattered cumulus to the rolling banded storm (1). Drawing only.
  // It follows the simulated cloud and rain slowly, so the sky passes through every stage on the way up and on the way back.
  const want = clamp(lastState ? lastState.cloud * STAGE.cloud + lastState.rain * STAGE.rain : 0);
  cover += (want - cover) * Math.min(1, dt / (want > cover ? STAGE.upS : STAGE.downS));
  const mid = lastState?.middle || [0.5, 0.5], kS = Math.min(1, dt / 12);
  swirl[0] += (mid[0] - swirl[0]) * kS; swirl[1] += (mid[1] - swirl[1]) * kS; swirl[2] += dt * SPIN * (0.35 + cover);
  // which part of the sky this surface shows
  const me = people[CIRCLE] || people[0];
  cam = view === 'own' && me ? { centre: [cam.centre[0] + (me.x - cam.centre[0]) * Math.min(1, dt * 3), cam.centre[1] + (me.y - cam.centre[1]) * Math.min(1, dt * 3)], zoom: CIRCLE >= 0 ? 0.55 : 0.4 }
    : { centre: [0.5, 0.5], zoom: CIRCLE >= 0 ? 1 : 1 };
  resize();
  const flashes = live.map(s => { const a = simT - s.born; return { x: s.start.x, y: s.start.y, v: a > 0.6 ? 0 : (0.4 + s.energy) * Math.exp(-a * 7) * (0.6 + 0.4 * Math.sin(a * 70)) }; });
  storm.draw(W, H, { mode: view === 'radar' ? 1 : view === 'ground' ? 2 : view === 'window' ? 3 : 0, round: CIRCLE >= 0, centre: cam.centre, zoom: cam.zoom, cover, flashes, eye: eyeFor(FACE, storm.nx / storm.ny), face: FACE, swirl });
  if (view === 'window') b2.clearRect(0, 0, bolts.width, bolts.height); else drawBolts();   // the window view draws its own strikes, seen from the side
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  step(dt);
  frames++;
  if (now - fpsT0 > 500) {
    fps = frames * 1000 / (now - fpsT0); frames = 0; fpsT0 = now;
    // too slow for 2 s: draw smaller (the simulation grid stays the same)
    if (autoRes && fps < 45 && scale > 0.4) { if (!slowSince) slowSince = now; else if (now - slowSince > 2000) { scale *= 0.75; slowSince = 0; } } else slowSince = 0;
    showHud();
  }
  requestAnimationFrame(frame);
}
function showHud() {
  {
    hud.textContent = `storm · ${PANEL} · view ${view}\n${MANUAL ? 'stepped by hand, no frame rate' : fps.toFixed(0) + ' fps'} · drawing ${W} x ${H} · grid ${storm.nx} x ${storm.ny}\n` +
      (DEMO ? `demo: ${crowd.n} people, ${crowd.act}` : `tracker: ${people.length} people · relay ${relayUp} up · ${relayMsgs} messages`) +
      `\nintensity ${intensity.toFixed(2)} · field ${lightning.eMax.toFixed(2)} / ${L.breakdown} · strikes ${strikes}\n` +
      `sound: ${!LEADS ? 'this panel is silent' : audio ? (audio.quad ? '4 speakers' : 'stereo (output has fewer than 4 channels)') : 'press a key or click to start'}\n` +
      `keys: 0-6 people · Q stand · W walk · E wave · R mix · V view · H hide`;
  }
}
window.__storm = { storm, lightning, P, L, crowd, tracker, step, showHud, state: () => ({ simT, intensity, cover, strikes, fps, people, eMax: lightning.eMax, last: lastState }) };
if (!MANUAL) requestAnimationFrame(frame);
