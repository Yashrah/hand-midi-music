// Orchestrator page: one conductor in front of a camera steers a self-playing track whose stems sit at
// compass bearings around them. role=cam is the hub (camera + pose + mix state, no view); role=solo is a
// hub that also shows a surface and plays sound; role=view is a silent surface that joins the hub over
// BroadcastChannel (same machine) and PeerJS (other machines), or replays a recorded take (?take=).

import { Orienter, figure3d, demoFigure, fuseYaw, phoneWorld } from './orient.js';
import { Orchestra, jumpPlan } from './orchestrate.js';
import { Crowd } from './crowd.js';
import { loadTrack, StemMixer, envAt } from './stems.js';
import { createRoomView } from './roomview.js';
import { createPaintView, lookFor } from './paintview.js';
import { openCamera, nextCamera } from './bodycam.js';

const MP_VER = '0.10.14', MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const POSE_MODEL = m => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/1/pose_landmarker_${m}.task`;
const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const ROLE = ['solo', 'cam', 'view'].includes(Q.get('role')) ? Q.get('role') : 'solo';
const ROOM = (Q.get('room') || 'node').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'node';
const HUB_ID = `orchestra-${ROOM}-hub`;
const SURFACE = ['ceiling', 'circle1', 'circle2'].includes(Q.get('surface')) ? Q.get('surface') : 'ceiling';
const DEMO = Q.get('demo') === '1', TAKE = Q.get('take'), OFFLINE = Q.get('offline') === '1';
const AUDIO = Q.get('audio') == null ? ROLE === 'solo' : Q.get('audio') === '1';
const HUB = ROLE !== 'view';
const clamp01 = v => Math.max(0, Math.min(1, v));
$('room').textContent = `room ${ROOM} · ${SURFACE}`;

// Camera list: `cams=a,b` matches every video input whose label contains each part (union, de-duped,
// sorted by label); `camera=`/`camera2=` are the same list of one or two parts; none = one default camera.
// 'demo' entries are synthetic figures 90 deg apart. cams[i] = { video, lm, ori, label, demo, f, off, ... }.
const CAMS_Q = Q.get('cams'), CAM2 = Q.get('camera2');
// &phone=front[,back]: the body comes from the team's phone page (node-hackathon ?role=cam&room=<room>)
// instead of a camera here. Same PeerJS ids and packets as theirs; &phoneroom= if its room code differs.
const PHONES = (Q.get('phone') || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const PHONE_ROOM = (Q.get('phoneroom') || ROOM).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'node';
let ctx, mixer, track, view, rv, orch;
let cams = [], armCam = 0, lastYaw = 0, rr = 0, crowd = null;
let t0 = 0, seq = 0, lastPub = 0, pkt = null, curView = null, frames = 0, fps = 0, fpsT = 0;
let bc, peer, conns = [], hub, lastSeq = -1, retryTimer, rec = null, hid = false;
let storedOff = null;
try { storedOff = JSON.parse(localStorage.getItem(`orch.yaw.${ROOM}`)); } catch {}
const confAt = (c, now) => c.failed || !c.f || now - c.lastInf > 400 ? 0 : c.f.conf;
window.__orch = { state: () => pkt, crowd: () => crowd && { ...crowd, lead: crowd.lead && { id: crowd.lead.id, near: crowd.lead.near } }, view: () => curView, audio: () => ({ state: ctx?.state, quad: mixer?.quad ?? false, restarts: mixer?.restarts ?? 0 }),
  cams: () => { const now = performance.now(); return cams.map(c => ({ label: c.label, seen: c.f?.seen ?? false,
    conf: confAt(c, now), raw: c.f?.raw, cyaw: c.cyaw, on: c.f?.on, lift: c.f?.lift, eL: c.f?.eL, eR: c.f?.eR,
    fps: c.fps ?? 0, age: c.lastInf ? Math.round(now - c.lastInf) : -1, failed: c.failed ?? null })); } };

// ---------- transport: BroadcastChannel for this machine, PeerJS for the rest of the room ----------
function loadPeerJS() {
  return new Promise((ok, err) => { const el = document.createElement('script');
    el.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    el.onload = ok; el.onerror = () => err(new Error('peerjs failed to load')); document.head.append(el); });
}
function peerOpts() { const p = Q.get('peer'); if (!p) return {};
  const [host, port] = p.split(':'), local = host === 'localhost' || host === '127.0.0.1';
  return { host, port: +port || (local ? 9000 : 443), path: '/', secure: !local }; }
function publish(p) {
  bc?.postMessage(p);
  for (const c of conns) if (c.open) c.send(p);
  if (rec) rec.frames.push(p);
}
function initHubNet() { initRelay(); loadPeerJS().then(() => {
  peer = new Peer(HUB_ID, peerOpts());
  peer.on('connection', c => { const drop = () => conns = conns.filter(x => x !== c);
    c.on('open', () => conns.push(c)); c.on('close', drop); c.on('error', drop); });
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  peer.on('open', connectPhones);
  peer.on('error', e => { if (e.type === 'peer-unavailable') return; // a phone not up yet: connectPhones retries
    if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
    clearTimeout(retryTimer); retryTimer = setTimeout(() => { try { peer.destroy(); } catch {} conns = []; initHubNet(); }, 3000); } });
}).catch(() => {}); }
// Each phone page is a PeerJS hub `handmusic-<room>-<name>` sending { t: 'b', s, n, vw, vh, p: [person...] }.
function connectPhones() {
  initRelay();
  for (const c of cams) if (c.phone) connectPhone(c);
}
function phoneData(c, d) {
  if (d?.t !== 'b') return;
  if (d.s !== c.sess) { c.sess = d.s; c.lastN = -1; }
  if (d.n <= c.lastN && c.lastN - d.n < 1000) return;
  c.lastN = d.n; c.msg = d;
}
// Second route for when PeerJS's public server refuses the network (429 on a shared venue address): the phone page,
// opened with &relay=1, also publishes every frame to public MQTT relays; listen there and take whichever copy comes first.
const RELAYS = Q.get('relay') === '0' ? [] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
let relayOn = false;
function initRelay() {
  if (relayOn || !RELAYS.length || !cams.some(c => c.phone)) return;
  relayOn = true;
  const sc = document.createElement('script'); sc.src = 'https://unpkg.com/mqtt@5.17.0/dist/mqtt.min.js';
  sc.onload = () => { for (const url of RELAYS) {
    const m = mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 20 });
    m.on('connect', () => m.subscribe(cams.filter(c => c.phone).map(c => `handmusic/${PHONE_ROOM}/${c.phone}/b`)));
    m.on('error', () => {});
    m.on('message', (topic, payload) => {
      let d; try { d = JSON.parse(payload.toString()); } catch { return; }
      const c = cams.find(c => c.phone === topic.split('/')[2]); if (!c) return;
      if (!c.conn?.open) c.status = 'receiving through the relay';
      phoneData(c, d);
    });
  } };
  document.head.appendChild(sc);
}
function connectPhone(c) {
  clearTimeout(c.retry);
  if (!peer || peer.destroyed) return;
  if (c.conn?.open) return;
  if (peer.disconnected) { c.retry = setTimeout(() => connectPhone(c), 1500); return; }
  try { c.conn?.close(); } catch {}
  const conn = c.conn = peer.connect(`handmusic-${PHONE_ROOM}-${c.phone}`, { serialization: 'json' });
  c.status = 'looking for phone…';
  conn.on('open', () => { c.status = 'connected'; c.lastN = -1; });
  conn.on('data', d => phoneData(c, d));
  conn.on('close', () => { if (c.conn === conn) { c.conn = null; c.status = 'phone disconnected'; c.retry = setTimeout(() => connectPhone(c), 1000); } });
  c.retry = setTimeout(() => { if (!conn.open) connectPhone(c); }, 4000);
}
function initViewNet(onPkt) { loadPeerJS().then(() => {
  peer = new Peer(peerOpts());
  peer.on('open', connectHub);
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  peer.on('error', () => retry(1500));
  const retry = ms => { clearTimeout(retryTimer); retryTimer = setTimeout(connectHub, ms); };
  function connectHub() {
    if (hub?.open) return;
    if (peer.destroyed) { initViewNet(onPkt); return; }
    if (peer.disconnected) { peer.reconnect(); retry(1500); return; }
    try { hub?.close(); } catch {}
    const c = hub = peer.connect(HUB_ID, { serialization: 'json' });
    c.on('open', () => lastSeq = -1);
    c.on('data', d => { if (d?.t === 'o') { if (d.n <= lastSeq && lastSeq - d.n < 1000) return; lastSeq = d.n; onPkt(d); } });
    c.on('close', () => { if (hub === c) { hub = null; retry(1000); } });
    retry(6000);
  }
}).catch(() => {}); }

// ---------- shared ----------
async function boot() {
  track = await loadTrack(Q.get('track') || 'builtin');
  if (!TAKE) orch = new Orchestra(track.stems);
  // the picture: a paint look matched to the track (&look=stream|watercolor|fire|ink|oil|scratch|shadow|strobe, L steps through them); &look=aurora is the first shader
  const vo = { surface: SURFACE, rot: +Q.get('rot') || 0, mirror: Q.get('mirror') === '1', res: +Q.get('res') || 1 };
  rv = Q.get('look') === 'aurora' ? createRoomView($('gl'), vo) : createPaintView($('gl'), { ...vo, look: Q.get('look') || lookFor(track) });
  if (AUDIO) {
    ctx = new AudioContext();
    mixer = new StemMixer(ctx, track, { speakers: Q.get('speakers') === '4' ? 4 : 'auto' });
    try { await ctx.resume(); } catch {}
    if (ctx.state !== 'running') $('hint').classList.remove('hidden');
  }
}
document.addEventListener('click', () => { ctx?.resume().then(() => { if (ctx.state === 'running') $('hint').classList.add('hidden'); }); });

function buildView(p, tt) {
  return { yaw: p.yaw, on: !!p.on, lift: p.lift, spread: p.spread, sel: p.sel, caught: !!p.caught, tutti: p.tutti, seen: p.seen,
    stems: track.stems.map((s, i) => ({ bearing: s.bearing, hue: s.hue, lv: p.lv?.[i] ?? 0, br: p.br?.[i] ?? 0.6, env: envAt(s, tt) })) };
}


// ---------- takes ----------
// frameAt: the packet in force at take-local time t (seconds past frames[0].T). Loops: wraps t into
// [T0, Tend] and returns the latest frame with T <= t, so takes survive uneven packet rates.
function takeRange(take) { const f = take.frames; return [f[0].T ?? 0, f[f.length - 1].T ?? 0]; }
function frameAt(take, t) {
  const [t0, t1] = takeRange(take), span = Math.max(0.001, t1 - t0);
  const lt = ((t - t0) % span + span) % span + t0;
  let i = take.frames.length - 1;
  while (i > 0 && (take.frames[i].T ?? 0) > lt) i--;
  return take.frames[i];
}
function drawTake(take, t, dt = 0.033) {
  const p = frameAt(take, t), tt = (p.tt ?? 0) % track.duration;
  pkt = { ...p, rx: performance.now() }; curView = buildView(p, tt);
  rv.draw(curView, t, dt);
  if (mixer) { mixer.setState({ lv: p.lv, br: p.br }); mixer.sync(tt); }
}

// ---------- role=view (live, take replay, or autopilot take until a hub shows up) ----------
async function startView() {
  $('start').classList.add('hidden');
  await boot();
  if (TAKE) {
    const take = await (await fetch(TAKE)).json(), t0 = performance.now();
    const draw = () => { drawTake(take, (performance.now() - t0) / 1000); requestAnimationFrame(draw); };
    requestAnimationFrame(draw);
    return;
  }
  let ap = null, lastLive = performance.now();
  fetch('takes/default.conduct.json').then(r => r.ok ? r.json() : null).then(t => { if (t?.frames?.length) ap = t; }).catch(() => {});
  bc = new BroadcastChannel('orchestra-' + ROOM);
  bc.onmessage = e => { const d = e.data; if (d?.t === 'o') { d.rx = performance.now(); pkt = d; lastLive = d.rx; } };
  initViewNet(d => { d.rx = performance.now(); pkt = d; lastLive = d.rx; });
  const t0 = performance.now();
  const draw = now => {
    if (ap && now - lastLive > 4000) drawTake(ap, (now - t0) / 1000);
    else if (pkt) {
      const tt = pkt.tt + (now - pkt.rx) / 1000;
      curView = buildView(pkt, tt);
      rv.draw(curView, tt, 0.033);
      if (mixer) { mixer.setState({ lv: pkt.lv, br: pkt.br }); mixer.sync(tt % track.duration); }
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

// ---------- role=cam / solo: the hub ----------
async function initLandmarker(which) {
  const { PoseLandmarker, FilesetResolver } = await import(`${MP_URL}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_URL}/wasm`);
  const model = ['lite', 'full', 'heavy'].includes(which) ? which : 'full';
  const make = d => PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: POSE_MODEL(model), delegate: d },
    runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { return await make('GPU'); } catch { return await make('CPU'); }
}
const LINES = [[11, 12], [11, 23], [12, 24], [23, 24], [0, 11], [0, 12], [11, 13], [13, 15], [12, 14], [14, 16]];

function hudDraw(g, W, H, f) {
  g.clearRect(0, 0, W, H);
  const CAMRGB = ['80,220,255', '255,180,80', '160,255,120', '255,120,160', '200,160,255', '255,230,120'];
  // viewfinders stacked on the right, skeleton + label tail + conf each
  let vy = 12;
  cams.forEach((c, i) => {
    const v = c.video;
    if (!v?.srcObject || v.readyState < 2) return;
    const vw = 200, vh = vw * v.videoHeight / v.videoWidth, x0 = W - vw - 12;
    g.globalAlpha = 0.8; g.drawImage(v, x0, vy, vw, vh); g.globalAlpha = 1;
    const lm = c.f?.lm;
    if (lm) { g.lineWidth = 2.5; g.strokeStyle = `rgb(${CAMRGB[i % CAMRGB.length]})`; g.beginPath();
      for (const [a, b] of LINES) { g.moveTo(x0 + lm[a].x * vw, y0 + lm[a].y * vh); g.lineTo(x0 + lm[b].x * vw, y0 + lm[b].y * vh); }
      g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x0, vy + vh - 16, vw, 16);
    g.fillStyle = '#fff'; g.font = '11px ui-monospace, monospace'; g.textAlign = 'left';
    g.fillText(`…${c.label.replace(/\s*\(.*\)$/, "").slice(-4)} · ${confAt(c, performance.now()).toFixed(2)}`, x0 + 5, vy + vh - 5);
    vy += vh + 8;
  });
  const cx = 110, cy = 110, R = 80;      // compass: bearing 0 up, clockwise
  g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.25)';
  g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
  track.stems.forEach((s, i) => {
    const a = (s.bearing - 90) * Math.PI / 180, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a), lv = pkt?.lv[i] ?? 0;
    g.fillStyle = `hsl(${s.hue} 80% ${30 + 45 * lv}%)`;
    g.beginPath(); g.arc(x, y, 5 + 13 * lv, 0, 7); g.fill();
    if (i === pkt?.sel) { g.lineWidth = 2; g.strokeStyle = pkt.caught ? '#fff' : 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(x, y, 8 + 13 * lv, 0, 7); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.7)'; g.font = '11px system-ui'; g.textAlign = 'center'; g.fillText(s.id, x, y - 10 - 13 * lv);
  });
  const nowMs = performance.now();
  cams.forEach((c, i) => { // each camera's own read, faded by its confidence
    if (!c.f?.seen) return;
    const a = (c.cyaw - 90) * Math.PI / 180;
    g.lineWidth = 2; g.strokeStyle = `rgba(${CAMRGB[i % CAMRGB.length]},${0.2 + 0.8 * confAt(c, nowMs)})`;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + (R - 14) * Math.cos(a), cy + (R - 14) * Math.sin(a)); g.stroke();
  });
  const ya = (f.yaw - 90) * Math.PI / 180;
  g.lineWidth = 2; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + R * Math.cos(ya), cy + R * Math.sin(ya)); g.stroke();
  const bar = (x, v, label) => { g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(x, 40, 10, 120);
    g.fillStyle = '#fff'; g.fillRect(x, 160 - 120 * v, 10, 120 * v); g.fillText(label, x + 5, 32); };
  bar(cx + R + 16, f.lift, 'lift'); bar(cx + R + 42, f.spread, 'sprd');
  g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,.8)'; g.font = '12px ui-monospace, monospace';
  const camLine = cams.map((c, i) => c.failed ? `cam${i + 1}✕` : c.phone && c.status !== 'connected' ? `${c.phone}: ${c.status}` : `${c.phone ?? 'cam' + (i + 1)} ${confAt(c, nowMs).toFixed(2)}`).join(' · ');
  const failed = cams.filter(c => c.failed).map(c => `failed:${c.label}`).join(' ');
  g.fillText(`${failed ? failed + ' · ' : ''}${f.seen ? 'seen' : '—'} · sel ${pkt?.sel ?? '–'} ${pkt?.caught ? 'caught' : ''} · ${camLine} · arms: cam${armCam + 1} · ${fps} fps · tt ${(pkt?.tt ?? 0).toFixed(1)}${crowd ? ` · people ${crowd.n}${crowd.energy == null ? '' : ` energy ${crowd.energy.toFixed(2)} stems ${pkt?.k}`}` : ''}${rec ? ' · REC ' + rec.frames.length : ''}`, 14, H - 16);
}

// Build the camera list. parts: label substrings or 'demo'; each part matches every video input whose
// label contains it (union, dedup by deviceId, sorted by label). A part that matches nothing or a camera
// that fails to open becomes a failed entry on the HUD; the rest still run.
async function openCams(parts) {
  let nDemo = 0;
  const entries = [];
  if (parts.every(p => p === 'demo' || p?.startsWith('phone:'))) parts.forEach(p => entries.push(p === 'demo'
    ? { label: `demo${nDemo++}`, demo: true } : { label: p, phone: p.slice(6), status: 'starting…' }));
  else {
    const perm = await navigator.mediaDevices.getUserMedia({ video: true }).catch(() => null);
    perm?.getTracks().forEach(t => t.stop());
    const vids = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const used = new Set();
    for (const part of parts) {
      if (part === 'demo') { entries.push({ label: `demo${nDemo++}`, demo: true }); continue; }
      const match = part == null ? vids.filter(d => !used.has(d.deviceId)).slice(0, 1)
        : vids.filter(d => !used.has(d.deviceId) && d.label.toLowerCase().includes(part.toLowerCase()));
      match.forEach(d => { used.add(d.deviceId); entries.push({ label: d.label, dev: d }); });
      if (!match.length) entries.push({ label: part ?? 'default', failed: `no camera "${part ?? 'default'}"` });
    }
    entries.sort((a, b) => a.label.localeCompare(b.label));
    for (const e of entries) {
      if (e.demo || e.failed) continue;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { deviceId: { exact: e.dev.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }).catch(() => null);
      if (!stream) { e.failed = 'open failed'; continue; }
      e.video = document.createElement('video');
      e.video.muted = true; e.video.playsInline = true; e.video.srcObject = stream;
      await e.video.play().catch(() => {});
    }
  }
  entries.forEach((c, i) => { c.ori = new Orienter(); c.lastInf = 0; c.infN = 0; c.infT = performance.now(); c.fps = 0;
    c.off = storedOff == null ? (c.demo ? i * 90 : 0)
      : typeof storedOff === 'object' && !Array.isArray(storedOff) ? (storedOff[c.label] ?? (c.demo ? i * 90 : 0))
      : Array.isArray(storedOff) ? (+storedOff[i] || (c.demo ? i * 90 : 0))
      : i === 0 ? +storedOff || 0 : (c.demo ? i * 90 : 0);
    if (c.phone === 'back' && !(storedOff && typeof storedOff === 'object' && c.label in storedOff)) c.off = 180; });
  return entries;
}

async function startHub() {
  $('start').classList.add('hidden');
  const msg = $('msg'); msg.textContent = 'Loading track…';
  await boot();
  t0 = performance.now();
  let parts;
  if (DEMO) parts = CAMS_Q ? CAMS_Q.split(',').map(() => 'demo') : ['demo', ...(CAM2 === 'demo' ? ['demo'] : [])];
  else if (PHONES.length) parts = PHONES.map(n => 'phone:' + n);
  else if (CAMS_Q) parts = CAMS_Q.split(',').filter(Boolean);
  else parts = [Q.get('camera') ?? (CAM2 != null ? null : undefined), CAM2].filter(v => v !== undefined); // null = default camera
  const single = !DEMO && !parts.length;
  if (!single) {
    msg.textContent = 'Requesting cameras…';
    cams = await openCams(parts.map(p => DEMO ? 'demo' : p));
  } else {
    msg.textContent = 'Requesting camera…';
    const video = $('video');
    const info = await openCamera(video, { body: true, want: null });
    cams = [{ video, label: info.label || 'cam', ori: new Orienter(), lastInf: 0, infN: 0, infT: performance.now(), fps: 0, off: 0 }];
    cams[0].off = storedOff == null ? 0 : typeof storedOff === 'object' && !Array.isArray(storedOff) ? (storedOff[cams[0].label] ?? 0) : Array.isArray(storedOff) ? +storedOff[0] || 0 : +storedOff || 0;
  }
  const nReal = cams.filter(c => !c.demo && !c.phone && !c.failed).length;
  if (nReal) {
    msg.textContent = 'Loading pose model…';
    const model = Q.get('model') || (nReal <= 2 ? 'full' : 'lite');
    for (const c of cams) if (!c.demo && !c.failed) c.lm = await initLandmarker(model);
  }
  msg.textContent = '';
  bc = new BroadcastChannel('orchestra-' + ROOM);
  initHubNet();

  // the cut (orchestrate.js jumps): the piece jumps ahead on the next bar line; the stems dip for a moment around it
  let ttOff = 0, cut = null, cuts = 0;
  const step = now => {
    if (cut && now >= cut.at) { ttOff = (ttOff + cut.shift) % track.duration; cut = null; }
    const tt = (Math.max(0, now - t0) / 1000 + ttOff) % track.duration;
    for (const c of cams) { // phones did their inference already: one Orienter update per new packet
      if (!c.phone || !c.msg || c.msg === c.used) continue;
      c.used = c.msg;
      // everyone in the packet: the nearest person conducts, the rest feed the crowd's energy
      const m = c.msg, cr = c.cr = (c.crowd ||= new Crowd()).update(m.p ?? (m.l ? [m.l] : []), m.vw, m.vh, now);
      if (cr.changed) { c.ori = new Orienter(); orch.release(); }
      const w = cr.lead ? phoneWorld(cr.lead.l, m.vw, m.vh, cr.lead.st, now, m.fov) : null;
      c.f = c.ori.update(w?.world ?? null, null, now); c.lastInf = now; c.infN++;
    }
    cams.forEach((c, i) => { if (!c.demo) return; // synthetic cameras need no inference budget
      const a = demoFigure(now / 1000);
      const p = figure3d({ ...a, yaw: (a.yaw + i * 90) % 360 }, innerWidth / innerHeight);
      c.f = c.ori.update(p.worldLandmarks, p.landmarks, now); c.lastInf = now; });
    const budget0 = performance.now();
    for (let k = 0; k < cams.length; k++) { // round-robin, <14 ms of inference per frame
      const i = (rr + k) % cams.length, c = cams[i];
      if (c.demo || !c.lm || !c.video || c.video.readyState < 2 || c.video.currentTime === c.lastVT) continue;
      const t = performance.now();
      const res = c.lm.detectForVideo(c.video, t);
      c.lastVT = c.video.currentTime; c.lastInf = t;
      c.f = c.ori.update(res.worldLandmarks?.[0], res.landmarks?.[0], t);
      c.infN++; rr = i;
      if (performance.now() - budget0 >= 14) break;
    }
    rr = (rr + 1) % Math.max(1, cams.length);
    cams.forEach(c => { if (c.f) c.cyaw = (c.f.raw - c.off + 360) % 360; });
    const fused = fuseYaw(cams.map(c => ({ yaw: c.cyaw ?? 0, conf: confAt(c, now) })));
    const seen = cams.some(c => c.f?.seen);
    const yaw = fused ? fused.yaw : lastYaw; if (fused) lastYaw = yaw;
    if (cams.length > 1) for (let i = 0; i < cams.length; i++)
      if (i !== armCam && confAt(cams[i], now) > confAt(cams[armCam], now) * 1.3) { armCam = i; break; }
    const A = cams[armCam]?.f ?? cams.find(c => c.f)?.f ?? { on: false, lift: 0, spread: 0, eL: -90, eR: -90 };
    const f = { seen, yaw, on: A.on, lift: A.lift, spread: A.spread, eL: A.eL, eR: A.eR };
    const pc = cams[armCam]?.cr ? cams[armCam] : cams.find(c => c.cr);
    crowd = pc && now - pc.lastInf < 1500 ? pc.cr : null;
    const s = orch.update(f, now, crowd && { ...crowd, beat: tt * (track.bpm || 120) / 60 });
    if (now - lastPub >= 33) {
      lastPub = now; seq++;
      pkt = { t: 'o', n: seq, T: Math.max(0, (now - t0) / 1000), tt, yaw: f.yaw, on: f.on ? 1 : 0, lift: f.lift, spread: f.spread, seen: f.seen ? 1 : 0,
        sel: s.sel, caught: s.caught ? 1 : 0, lv: [...s.out], br: [...s.bo], tutti: s.tutti,
        cl: [...s.lv], ppl: crowd?.n ?? 0, en: s.energy, k: s.k };
      publish(pkt);
    }
    if (s.jumps !== cuts) { cuts = s.jumps; if (!cut) { const j = jumpPlan(tt, track.bpm, track.duration); cut = { at: now + (j.wait < 0.15 ? j.wait + j.bar : j.wait) * 1000, shift: j.shift }; } }
    if (mixer && pkt) { mixer.setState({ lv: cut && cut.at - now < 120 ? s.out.map(() => 0) : s.out, br: s.bo }); mixer.sync(tt); }
    if (ROLE === 'solo') { curView = buildView(pkt || { lv: [], br: [] }, tt); rv.draw(curView, (now - t0) / 1000, 0.033); }
    frames++;
    if (now - fpsT > 500) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now;
      cams.forEach(c => { c.fps = Math.round(c.infN * 1000 / (now - c.infT)); c.infN = 0; c.infT = now; }); }
    if (!hid) { const c = $('hud'), g = c.getContext('2d');
      if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
      hudDraw(g, c.width, c.height, f); }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- keys ----------
const fname = () => { const d = new Date(); return `take-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.conduct.json`; };
function toggleRec() {
  if (!HUB || TAKE) return;
  if (rec) {
    const blob = new Blob([JSON.stringify({ v: 1, track: track.name, fps: 30, frames: rec.frames })], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname(); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    rec = null;
  } else rec = { frames: [] };
}
document.addEventListener('keydown', async e => {
  if (!HUB) return;
  if (e.key === 'f' || e.key === 'F') {
    const o = storedOff && typeof storedOff === 'object' && !Array.isArray(storedOff) ? { ...storedOff } : {};
    cams.forEach(c => { if (c.f?.seen && c.f.conf > 0) { o[c.label] = c.f.raw; c.off = c.f.raw; } });
    storedOff = o;
    try { localStorage.setItem(`orch.yaw.${ROOM}`, JSON.stringify(o)); } catch {}
  }
  else if (e.key === 'r' || e.key === 'R') toggleRec();
  else if (e.key === 'h' || e.key === 'H') { hid = !hid; $('hud').style.display = hid ? 'none' : 'block'; }
  else if ((e.key === 'c' || e.key === 'C') && !DEMO && cams.length === 1 && cams[0].video) nextCamera(cams[0].video, { body: true });
  else if (e.key === 'l' || e.key === 'L') rv.nextLook?.();
  else if (e.key === '0') orch?.setAll(0);
  else if (e.key === '1') orch?.setAll(1);
});
window.__orch.rec = toggleRec;

// ---------- offline render mode (?offline=1, tools/orch-render.mjs drives this) ----------
// Nothing ticks: the caller draws each take time explicitly and pulls the canvas back.
async function startOffline() {
  $('start').classList.add('hidden'); $('hud').remove(); $('hint').remove();
  await boot();
  const take = await (await fetch(TAKE)).json();
  const t0f = take.frames[0].T ?? 0, span = (take.frames[take.frames.length - 1].T ?? 0) - t0f;
  let wav = null;
  window.orchInfo = () => ({ seconds: span, frames: take.frames.length, track: track.name });
  window.orchFrame = (t, fmt = 'jpeg') => {
    const p = frameAt(take, t), tt = (p.tt ?? 0) % track.duration;
    rv.draw(buildView(p, tt), t, 1 / 30);
    const c = $('gl');
    return fmt === 'none' ? '' : fmt === 'png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.95);
  };
  window.orchAudio = async ch => { // renders, returns chunk count; chunk i via orchAudioChunk (base64)
    const octx = new OfflineAudioContext(ch, Math.ceil(span * 48000) || 1, 48000);
    const mx = new StemMixer(octx, track, { speakers: ch === 4 ? 4 : 'auto' });
    mx.schedule(take.frames);
    const buf = await octx.startRendering(), pcm = encodeWav(buf, ch);
    wav = [];
    for (let i = 0; i < pcm.length; i += 3 * 1024 * 1024) wav.push(btoa(pcm.slice(i, i + 3 * 1024 * 1024)));
    return wav.length;
  };
  window.orchAudioChunk = i => wav[i];
}
function encodeWav(buf, ch) {
  const n = buf.length, bytes = new Uint8Array(44 + n * ch * 2), d = new DataView(bytes.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); d.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true);
  d.setUint16(20, 1, true); d.setUint16(22, ch, true); d.setUint32(24, buf.sampleRate, true);
  d.setUint32(28, buf.sampleRate * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true);
  w(36, 'data'); d.setUint32(40, n * ch * 2, true);
  const chs = []; for (let c = 0; c < ch; c++) chs.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, chs[c][i])); d.setInt16(o, v < 0 ? v * 32768 : v * 32767, true); o += 2; }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return bin;
}

// ---------- go ----------
if (ROLE === 'view' && OFFLINE) startOffline();
else if (ROLE === 'view') startView();
else if (DEMO) $('go').onclick = async () => { try { await startHub(); } catch (e) { $('msg').textContent = 'Error: ' + (e.message || e); } }, $('go').click();
else $('go').onclick = async () => {
  $('go').disabled = true;
  try { await startHub(); } catch (e) { console.error(e); $('msg').textContent = 'Error: ' + (e.message || e); $('go').disabled = false; }
};
