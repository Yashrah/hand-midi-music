// The public MQTT relays phone/ already uses (phone/config.js → net.relays). Two jobs here: read the body
// keypoints a phone/ camera page sends (&relay=1 on its link), and carry the room state from the sound page
// to screens on other computers.

const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const LIB = 'https://unpkg.com/mqtt@5.17.0/dist/mqtt.min.js';
const topic = (room, name, kind) => `handmusic/${room}/${name}/${kind}`;

export async function relay(room, urls, subs, onMsg) {
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = LIB; s.onload = ok; s.onerror = () => no(new Error('mqtt library did not load')); document.head.appendChild(s); });
  const clients = (urls?.length ? urls : RELAYS).map(url => {
    const c = window.mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 20 });
    c.on('connect', () => { if (subs.length) c.subscribe(subs.map(([n, k]) => topic(room, n, k))); });
    c.on('error', e => console.warn('relay', url, e?.message));
    c.on('message', (t, payload) => { try { onMsg(t.split('/')[2], JSON.parse(payload.toString())); } catch { /* not ours */ } });
    return c;
  });
  return {
    up: () => clients.filter(c => c.connected).length,
    send: (name, kind, msg) => { const body = JSON.stringify(msg); for (const c of clients) if (c.connected) c.publish(topic(room, name, kind), body, { qos: 0 }); },
  };
}

// One phone → where the visitor stands and what their hands do. Keypoints arrive as [x, y, score] × 13 in
// picture fractions: nose, shoulders, elbows, wrists, hips, knees, ankles (left then right).
// Across the room comes from where they are in the picture; depth from how tall their torso looks
// (near = that fraction of the picture height when next to the phone, far = at the opposite wall).
export class CamVisitor {
  constructor({ room = 4, near = 0.3, far = 0.1, mirror = false, flipDepth = false } = {}) {
    Object.assign(this, { room, near, far, mirror, flipDepth });
    this.v = null; this.at = 0; this.seq = -1; this.sess = null; this.prev = null; this.fps = 0; this.torsoFrac = 0;
  }
  onFrame(d, now = performance.now()) {
    if (!d || d.t !== 'b') return;
    if (d.s !== this.sess) { this.sess = d.s; this.seq = -1; }
    if (d.n <= this.seq && this.seq - d.n < 1000) return; // the copy from the other relay
    this.seq = d.n;
    const l = d.l; if (!l) return;
    const P = i => ({ x: l[i * 3] * d.vw, y: l[i * 3 + 1] * d.vh, s: l[i * 3 + 2] });
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const sh = mid(P(1), P(2)), hip = mid(P(7), P(8)), torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
    if (!(torso > 1)) return;
    const dt = Math.max(0.01, (now - this.at) / 1000), wr = [P(5), P(6)];
    const rel = wr.map(w => ({ x: w.x - hip.x, y: w.y - hip.y })); // wrist against the hips, so walking with still hands is not a gesture
    const height = w => Math.max(0, Math.min(1, ((hip.y - w.y) / torso + 0.1) / 2.2));
    const speed = rel.map((w, i) => this.prev && dt < 0.5 ? Math.hypot(w.x - this.prev[i].x, w.y - this.prev[i].y) / torso / dt : 0);
    const move = speed.map(s => Math.max(0, Math.min(1, (s - 0.4) / 2.5)));
    const lead = move[1] >= move[0] ? 1 : 0, old = this.v;
    const e = Math.max(move[lead], old ? old.e * Math.pow(0.2, dt) : 0); // quick to rise, about half a second to fall
    this.torsoFrac = torso / d.vh;
    let across = hip.x / d.vw; if (this.mirror) across = 1 - across;
    let depth = Math.max(0, Math.min(1, (this.near - this.torsoFrac) / (this.near - this.far))); if (this.flipDepth) depth = 1 - depth;
    const k = old ? 0.25 : 1, x = across * this.room, y = depth * this.room;
    this.v = { x: old ? old.x + (x - old.x) * k : x, y: old ? old.y + (y - old.y) * k : y,
      hL: height(wr[0]), hR: height(wr[1]), h: height(wr[lead]), e, phase: 'camera' };
    this.fps += ((1 / dt) - this.fps) * 0.1; this.prev = rel; this.at = now;
  }
  // the visitor while the phone sees someone; when it loses them they count as in the centre, so every corner goes back to its loop
  get(now = performance.now()) {
    if (!this.v) return null;
    if (now - this.at > 1500) return { x: this.room / 2, y: this.room / 2, hL: 0.1, hR: 0.1, h: 0.1, e: 0, phase: 'camera lost' };
    return this.v;
  }
}
