// Lightning on the CPU, on the coarse grid the GPU hands back. No DOM, so `node tests/storm.test.mjs` covers it.
// 1. The electric potential of the charge field is relaxed a little every update (Poisson equation, Gauss-Seidel).
// 2. When the field strength somewhere passes `breakdown`, a channel grows from the nearest negative core by the
//    dielectric breakdown model (Niemeyer, Pietronero, Wiesmann, Phys. Rev. Lett. 52, 1984): each new cell is picked
//    with probability ∝ (local potential)^eta, where that potential solves Laplace's equation with the channel at 0
//    and the positive charge regions at 1. That is what makes it branch, and aim for the other charge region.
export const L = { breakdown: 1.0, eta: 2.2, sweeps: 30, growSweeps: 3, maxCells: 500, minGapS: 0.35, posShare: 0.4, reach: 12 };

export class Lightning {
  constructor(w, h, rng = Math.random) {
    this.w = w; this.h = h; this.rng = rng; this.phi = new Float32Array(w * h); this.rho = new Float32Array(w * h);
    this.psi = new Float32Array(w * h); this.fix = new Int8Array(w * h); this.cool = 0; this.eMax = 0;
  }
  // probe: Float32Array w*h*4 (charge, rain, wind, cloud). Returns a strike or null.
  update(probe, dt) {
    const { w, h, phi, rho } = this; this.cool -= dt;
    for (let i = 0; i < w * h; i++) rho[i] = probe[i * 4];
    for (let s = 0; s < L.sweeps; s++) for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++)
      phi[i] = 0.25 * (phi[i - 1] + phi[i + 1] + phi[i - w] + phi[i + w] + rho[i]);
    let eMax = 0, at = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const e = Math.hypot(phi[i + 1] - phi[i - 1], phi[i + w] - phi[i - w]) * 0.5; if (e > eMax) { eMax = e; at = i; }
    }
    this.eMax = eMax;
    if (eMax < L.breakdown || this.cool > 0) return null;
    const strike = this.grow(at, probe); if (strike) this.cool = L.minGapS + this.rng() * 0.6;
    return strike;
  }
  grow(at, probe) {
    const { w, h, rho, psi, fix, rng } = this, ax = at % w, ay = (at / w) | 0;
    let start = at, lo = Infinity, hi = 0;
    for (let y = Math.max(1, ay - L.reach); y <= Math.min(h - 2, ay + L.reach); y++) for (let x = Math.max(1, ax - L.reach); x <= Math.min(w - 2, ax + L.reach); x++) {
      const i = y * w + x; if (rho[i] < lo) { lo = rho[i]; start = i; }
    }
    for (let i = 0; i < w * h; i++) if (rho[i] > hi) hi = rho[i];
    if (!(lo < 0) || !(hi > 0)) return null;
    // Laplace problem: channel = 0, positive regions = 1, free elsewhere (edges of the grid are held at 0.2: a weak pull outward)
    let targets = 0;
    for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0, edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      if (rho[i] > L.posShare * hi) { fix[i] = 1; psi[i] = 1; targets++; } else if (edge) { fix[i] = 1; psi[i] = 0.2; } else { fix[i] = 0; psi[i] = 0.5; } }
    if (!targets) return null;
    const cells = [{ i: start, parent: -1 }], inCh = new Map([[start, 0]]); fix[start] = 2; psi[start] = 0;
    const relax = n => { for (let s = 0; s < n; s++) for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++)
      if (!fix[i]) psi[i] = 0.25 * (psi[i - 1] + psi[i + 1] + psi[i - w] + psi[i + w]); };
    relax(60);
    const NB = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
    let end = -1;
    while (cells.length < L.maxCells && end < 0) {
      relax(L.growSweeps);
      const cand = []; let sum = 0;
      for (let c = 0; c < cells.length; c++) for (const d of NB) {
        const j = cells[c].i + d, x = j % w, y = (j / w) | 0;
        if (x < 1 || y < 1 || x > w - 2 || y > h - 2 || inCh.has(j) || Math.abs(x - cells[c].i % w) > 1) continue;
        const p = Math.pow(Math.max(psi[j], 0), L.eta); if (p > 0) { cand.push(j, c, p); sum += p; }
      }
      if (!cand.length) break;
      let r = rng() * sum, k = 0; while (k < cand.length - 3 && (r -= cand[k + 2]) > 0) k += 3;
      const j = cand[k], reached = fix[j] === 1;
      inCh.set(j, cells.length); cells.push({ i: j, parent: cand[k + 1] }); fix[j] = 2; psi[j] = 0;
      if (reached) end = cells.length - 1;
    }
    if (end < 0) end = cells.length - 1;            // ran out of steps: the channel stops in the air
    const main = []; for (let c = end; c >= 0; c = cells[c].parent) main.push(c);
    main.reverse();
    // neutralise: the whole channel a little, the main path and both ends more
    const mask = new Uint8Array(w * h), paint = (i, rad, v) => { const cx = i % w, cy = (i / w) | 0;
      for (let y = Math.max(0, cy - rad); y <= Math.min(h - 1, cy + rad); y++) for (let x = Math.max(0, cx - rad); x <= Math.min(w - 1, cx + rad); x++) {
        const f = Math.max(0, 1 - Math.hypot(x - cx, y - cy) / (rad + 1)); mask[y * w + x] = Math.max(mask[y * w + x], v * f); } };
    for (const c of cells) paint(c.i, 2, 110);
    for (const c of main) paint(cells[c].i, 3, 200);
    paint(cells[0].i, 7, 245); paint(cells[end].i, 7, 245);
    let q = 0, clear = 0; for (let i = 0; i < w * h; i++) q += Math.abs(rho[i]) * mask[i] / 255;
    for (const c of main) if (probe[cells[c].i * 4 + 3] < 0.05) clear++;
    const pt = c => ({ x: (cells[c].i % w + 0.5) / w, y: (((cells[c].i / w) | 0) + 0.5) / h });
    return { cells: cells.map((c, k) => ({ ...pt(k), parent: c.parent })), main, mask, start: pt(0), end: pt(end),
      charge: q, energy: Math.min(1, q / 40), kind: clear > main.length * 0.25 ? 'between clouds' : 'inside a cloud', seed: (rng() * 1e9) | 0 };
  }
}
