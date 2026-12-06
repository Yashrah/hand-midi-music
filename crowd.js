// Everyone the phone sees. The team's phone page sends up to 6 people per packet (13 keypoints each,
// [x, y, score] in 0..1 image coordinates). Crowd matches them from frame to frame, picks who conducts
// and measures how much everyone else moves. The rules for who leads are the team's (node-hackathon
// config.js `people`, index.html assign/track): the nearest person (longest torso in the picture) leads,
// and someone else takes over only when clearly nearer or when the leader is gone. No DOM.

export const CROWD = {
  max: 6,             // most people at once (the model finds at most 6)
  frontMargin: 0.2,   // someone must look this much bigger than the current leader to take over
  goneMs: 1500,       // someone not seen for this long has left
  liveMs: 500,        // a leader not seen for this long can be replaced at once
  confirmFrames: 3,   // a new person must be seen this many frames in a row before they count
  matchDist: 1.5,     // how far (torso lengths) someone may move between two frames and stay the same person
  candMs: 600,        // a half-confirmed newcomer is forgotten after this long
  nearLerp: 0.2,      // smoothing of the apparent size per frame
  seen: 0.3,          // keypoint score that counts as seen
  moveTau: 0.3,       // s, smoothing of one person's movement
  moveMin: 0.15,      // torso lengths per second (mean over joints) below which someone counts as still
  moveFull: 1.0,      // ...and where the energy is full
  upTau: 0.4,         // s, energy rises this fast
  downTau: 1.5,       // s, and falls this slowly
};

const SH_L = 1, SH_R = 2, HIP_L = 7, HIP_R = 8;
const clamp01 = v => Math.max(0, Math.min(1, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function sighting(l, vw, vh, seen) {
  if (!l || l.length < 39) return null;
  const k = [];
  for (let i = 0; i < 13; i++) k.push({ x: l[i * 3] * vw, y: l[i * 3 + 1] * vh, v: l[i * 3 + 2] });
  const sh = mid(k[SH_L], k[SH_R]), hip = mid(k[HIP_L], k[HIP_R]);
  return { l, k, c: mid(sh, hip), T: Math.max(dist(sh, hip), 8 * Math.max(vw, vh) / 640),
    solid: Math.min(k[SH_L].v, k[SH_R].v, k[HIP_L].v, k[HIP_R].v) >= seen };
}

export class Crowd {
  constructor(opts = {}) {
    this.o = { ...CROWD, ...opts };
    this.players = []; this.cands = []; this.lead = null; this.energy = 0; this.nextId = 1; this.lastT = null;
  }

  // people: the packet's `p` (or [l]); vw, vh: the packet's picture size. Returns
  // { lead: { id, l, st, near } | null, changed, n, others, move, energy }.
  //   lead.l   the leader's keypoints from this packet, null if they were not in it
  //   lead.st  a per-person scratch object (phoneWorld keeps its turn history there)
  //   changed  true on the frame the leader becomes someone else
  //   energy   0..1 from everyone else's movement, null when the leader is alone
  update(people, vw, vh, nowMs) {
    const o = this.o, P = this.players;
    const dt = this.lastT == null ? 0.033 : Math.min(0.5, Math.max(0.001, (nowMs - this.lastT) / 1000));
    this.lastT = nowMs;
    const seen = (people || []).slice(0, o.max).map(l => sighting(l, vw, vh, o.seen)).filter(Boolean);
    const live = P.filter(p => nowMs - p.at < o.goneMs);

    const take = (p, q) => {
      if (p.k) {
        const pdt = Math.min(0.5, Math.max(1 / 120, (nowMs - p.at) / 1000));
        let s = 0, n = 0;
        for (let i = 0; i < 13; i++) if (p.k[i].v >= o.seen && q.k[i].v >= o.seen) { s += dist(p.k[i], q.k[i]); n++; }
        const speed = n ? s / n / Math.max(p.T, q.T) / pdt : 0;
        p.move += (speed - p.move) * ease(pdt, o.moveTau);
      }
      p.near = p.near ? p.near + (q.T - p.near) * o.nearLerp : q.T;
      p.l = q.l; p.k = q.k; p.c = q.c; p.T = q.T; p.at = nowMs;
    };
    const add = q => { const p = { id: this.nextId++, st: {}, move: 0, near: 0, k: null }; take(p, q); P.push(p); live.push(p); };

    const pairs = [];
    for (const p of live) for (const q of seen) { const d = dist(p.c, q.c) / Math.max(p.T, q.T); if (d < o.matchDist) pairs.push({ p, q, d }); }
    pairs.sort((a, b) => a.d - b.d);
    const doneP = new Set(), doneQ = new Set();
    for (const { p, q } of pairs) if (!doneP.has(p) && !doneQ.has(q)) { doneP.add(p); doneQ.add(q); take(p, q); }

    let first = !live.length;
    for (const q of seen) {
      if (doneQ.has(q)) continue;
      if (first) { first = false; add(q); continue; }                         // nobody is followed: at once
      if (!q.solid || live.some(p => dist(p.c, q.c) < 0.8 * Math.max(p.T, q.T))) continue; // half of someone we have
      let cd = this.cands.find(x => dist(x.c, q.c) / q.T < o.matchDist);
      if (!cd) this.cands.push(cd = { n: 0 });
      cd.c = q.c; cd.at = nowMs; cd.n++;
      if (cd.n >= o.confirmFrames && P.length < o.max) { this.cands.splice(this.cands.indexOf(cd), 1); add(q); }
    }
    this.cands = this.cands.filter(x => nowMs - x.at <= o.candMs);
    this.players = P.filter(p => nowMs - p.at <= o.goneMs);

    const isLive = p => nowMs - p.at < o.liveMs;
    const was = this.lead;
    let lead = this.players.includes(was) ? was : null, front = lead;
    for (const p of this.players) if (isLive(p) && (!front || !isLive(front) || p.near > front.near)) front = p;
    if (front && front !== lead && (!lead || !isLive(lead) || front.near > lead.near * (1 + o.frontMargin))) lead = front;
    this.lead = lead;

    const others = this.players.filter(p => p !== lead && isLive(p));
    const move = others.length ? others.reduce((a, p) => a + p.move, 0) / others.length : 0;
    if (others.length) {
      const target = clamp01((move - o.moveMin) / (o.moveFull - o.moveMin));
      this.energy += (target - this.energy) * ease(dt, target > this.energy ? o.upTau : o.downTau);
    }
    return {
      lead: lead ? { id: lead.id, l: lead.at === nowMs ? lead.l : null, st: lead.st, near: lead.near } : null,
      changed: (lead?.id ?? null) !== (was?.id ?? null) && !!lead,
      n: this.players.length, others: others.length, move, energy: others.length ? this.energy : null,
    };
  }
}
