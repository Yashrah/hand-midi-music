// Browser side of body mode: choosing a camera (rear camera of a phone, or an iPhone used as the Mac's camera),
// running MediaPipe's pose model on it, and a small viewfinder for aiming. The tracking logic itself is in body.js.
// BodyCam has the same detectForVideo() as MediaPipe's hand tracker, so the camera loop in index.html does not change.
import { BodyTracker, ZONE_NAMES, bodyStatus } from './body.js';

const POSE_MODEL = m => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${m}/float16/1/pose_landmarker_${m}.task`;
const SAVED = 'handmusic.camera';
const store = { get: () => { try { return localStorage.getItem(SAVED); } catch { return null; } }, set: v => { try { localStorage.setItem(SAVED, v); } catch {} } };
const describe = stream => { const t = stream.getVideoTracks()[0], s = t.getSettings?.() || {}; return { label: t.label, deviceId: s.deviceId, facing: s.facingMode, width: s.width, height: s.height }; };

// Open a camera into `video`. want: 'rear' | 'front' | part of a camera's name ('iphone') | null for the last one picked.
// Hands want a close, fast picture from the front camera; bodies want a wide one from the rear camera.
export async function openCamera(video, { body = false, want = null, deviceId = null } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS (or localhost).');
  const size = body ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } };
  const facing = want === 'front' ? 'user' : want === 'rear' ? 'environment' : body ? 'environment' : 'user';
  const get = which => navigator.mediaDevices.getUserMedia({ audio: false, video: { ...size, ...which } });
  for (const t of video.srcObject?.getTracks?.() || []) t.stop();
  let stream = null;
  const exact = deviceId || (want ? null : store.get());
  if (exact) stream = await get({ deviceId: { exact } }).catch(() => null);   // unplugged or forgotten: fall through to the default
  stream ??= await get({ facingMode: facing });
  if (want && want !== 'rear' && want !== 'front') {                          // camera names are only readable once permission is given
    const named = (await listCameras()).find(d => d.label.toLowerCase().includes(want.toLowerCase()));
    if (named && named.deviceId !== describe(stream).deviceId) {
      const other = await get({ deviceId: { exact: named.deviceId } }).catch(() => null);
      if (other) { stream.getTracks().forEach(t => t.stop()); stream = other; }
    }
  }
  video.srcObject = stream; await video.play();
  return describe(stream);
}
export const listCameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
// The Camera button: step to this device's next camera and remember it. Returns null when there is only one.
export async function nextCamera(video, opts = {}) {
  const cams = await listCameras(), cur = video.srcObject?.getVideoTracks?.()[0]?.getSettings?.().deviceId;
  if (cams.length < 2) return null;
  const info = await openCamera(video, { ...opts, deviceId: cams[(cams.findIndex(c => c.deviceId === cur) + 1) % cams.length].deviceId });
  if (info.deviceId) store.set(info.deviceId);
  return info;
}

const LINES = [[11, 12], [11, 23], [12, 24], [23, 24], [0, 11], [0, 12], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [24, 26]];
const LEFT = new Set(['11,13', '13,15', '23,25']);

export class BodyCam {
  // opts: BodyTracker options plus model ('lite' | 'full' | 'heavy') and big (a large viewfinder, for the phone at the wall)
  constructor({ model = 'lite', big = false, ...opts } = {}) { this.tracker = new BodyTracker(opts); this.model = model; this.big = big; this.delegate = '-'; this.packet = null; this.landmarker = null; this.cv = null; }
  async init(mpUrl) {
    const { PoseLandmarker, FilesetResolver } = await import(`${mpUrl}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${mpUrl}/wasm`);
    const make = d => PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: POSE_MODEL(this.model), delegate: d }, runningMode: 'VIDEO',
      numPoses: this.tracker.o.people, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { this.landmarker = await make('GPU'); this.delegate = 'GPU'; } catch (e) { this.landmarker = await make('CPU'); this.delegate = 'CPU'; }
  }
  // One camera frame. The result feeds the app like a hand result; the dancers travel in `body`.
  detectForVideo(video, t) { return this.fromPoses(this.landmarker.detectForVideo(video, t).landmarks, t, (video.videoWidth || 16) / (video.videoHeight || 9), video); }
  fromPoses(poses, t, aspect, video = null) {
    this.packet = this.tracker.update(poses, t, aspect);
    this.draw(video, aspect);
    return { landmarks: [], handedness: [], body: this.packet };
  }
  status() { return bodyStatus(this.packet); }

  // Viewfinder in the corner: the camera picture, each tracked person's skeleton (orange / teal arm = the voice it plays,
  // grey = no voice yet), and their zone and size, which is what you tune `zones` against. Hidden with the stats.
  draw(video, aspect) {
    if (typeof document === 'undefined' || !document.createElement) return;
    const hidden = document.getElementById('hud')?.classList?.contains?.('hidden');
    if (!this.cv) {
      this.cv = document.createElement('canvas'); this.cv.id = 'bodyView';
      this.cv.style.cssText = `position:fixed;inset:max(8px,env(safe-area-inset-top)) 10px auto auto;height:auto;width:${this.big ? 'min(94vw,560px)' : 'min(34vw,300px)'};border-radius:10px;z-index:4;pointer-events:none;background:#111;opacity:.94`;
      document.body.append(this.cv);
    }
    const cv = this.cv; cv.style.display = hidden ? 'none' : 'block';
    if (hidden) return;
    const w = 320, h = Math.round(w / aspect), g = cv.getContext('2d'), tr = this.tracker;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const rear = video?.srcObject?.getVideoTracks?.()[0]?.getSettings?.().facingMode === 'environment';   // a rear camera reads like a viewfinder; anything else like a mirror
    g.save(); if (!rear) { g.translate(w, 0); g.scale(-1, 1); }
    g.fillStyle = '#16161c'; g.fillRect(0, 0, w, h);
    if (video && video.readyState >= 2) { g.globalAlpha = 0.75; g.drawImage(video, 0, 0, w, h); g.globalAlpha = 1; }
    g.lineWidth = 3; g.lineCap = 'round';
    const latest = Math.max(0, ...tr.people.map(p => p.seen)), live = tr.people.filter(p => p.j && p.seen === latest);
    for (const p of live) {
      const slotR = tr.slots[0] === p.id, slotL = tr.slots[1] === p.id, solo = slotR && slotL;
      for (const [a, b] of LINES) {
        const A = p.j[a], B = p.j[b]; if (!A || !B) continue;
        const left = LEFT.has(`${a},${b}`), arm = a >= 11 && b <= 16 && b >= 13;
        g.strokeStyle = !slotR && !slotL ? 'rgba(200,200,210,.7)' : arm && (solo ? left : slotL) ? '#4fd1c5' : arm ? '#f6ad55' : 'rgba(255,255,255,.9)';
        g.beginPath(); g.moveTo(A.x / aspect * w, A.y * h); g.lineTo(B.x / aspect * w, B.y * h); g.stroke();
      }
    }
    g.restore();
    g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 4;
    for (const p of live) { const x = p.c.x / aspect * w; g.fillText(`${ZONE_NAMES[p.zone]} ${Math.round(p.size * 100)}%`, rear ? x : w - x, Math.min(h - 8, p.c.y * h + 0.5 * p.torso * h + 14)); }
    if (!live.length) g.fillText('No one in view: step back until your whole body shows', w / 2, h / 2);
    g.shadowBlur = 0;
  }
}
