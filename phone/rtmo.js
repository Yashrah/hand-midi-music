// RTMO: one pass finds everyone in the picture (no cap on people, much better than MoveNet on small, far and
// overlapping bodies). Heavier, so it is for a laptop with a camera on a cable: &model=rtmo (or rtmo-t, smaller).
// Gives the same 17 points per person as MoveNet, so nothing after it changes.
// Model: OpenMMLab RTMO (Apache-2.0), https://github.com/open-mmlab/mmpose/tree/main/projects/rtmo
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const MODELS = { rtmo: ['rtmo-s.onnx', 640], 'rtmo-s': ['rtmo-s.onnx', 640], 'rtmo-t': ['rtmo-t.onnx', 416] };
const NAMES = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
  'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];

const iou = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const i = w * h; return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
};

export async function createRtmo(name = 'rtmo', { loadScript, minScore = 0.4, backend = 'auto' } = {}) {
  const [file, S] = MODELS[name] || MODELS.rtmo;
  await loadScript(ORT + 'ort.webgpu.min.js');
  const ort = window.ort;
  ort.env.wasm.wasmPaths = ORT;
  const url = new URL('./models/' + file, import.meta.url).href;
  let session, used;
  for (const ep of backend === 'auto' ? ['webgpu', 'wasm'] : [backend]) {
    try { session = await ort.InferenceSession.create(url, { executionProviders: [ep], graphOptimizationLevel: 'all' }); used = ep; break; }
    catch (e) { console.warn('rtmo on ' + ep + ': ' + (e.message || e)); }
  }
  if (!session) throw new Error('RTMO could not start');
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true }), data = new Float32Array(3 * S * S), N = S * S;
  return {
    backend: used, size: S,
    // → [{ score, keypoints: [{ x, y, score, name } × 17] }], in the source's own pixels, best first
    async estimatePoses(src) {
      const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
      if (!sw || !sh) return [];
      const r = Math.min(S / sw, S / sh), dw = Math.round(sw * r), dh = Math.round(sh * r);
      g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, S, S); g.drawImage(src, 0, 0, dw, dh);
      const px = g.getImageData(0, 0, S, S).data;
      for (let i = 0, j = 0; i < N; i++, j += 4) { data[i] = px[j + 2]; data[N + i] = px[j + 1]; data[2 * N + i] = px[j]; }   // BGR, 0..255
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, S, S]) });
      let dets, kps;
      for (const k of session.outputNames) { const t = out[k]; if (t.dims.length === 4) kps = t; else dets = t; }
      const n = dets.dims[1], D = dets.data, K = kps.data, found = [];
      for (let i = 0; i < n; i++) {
        const score = D[i * 5 + 4]; if (score < minScore) continue;
        found.push({ score, box: [D[i * 5], D[i * 5 + 1], D[i * 5 + 2], D[i * 5 + 3]], i });
      }
      found.sort((a, b) => b.score - a.score);
      const keep = [];
      for (const f of found) if (!keep.some(k => iou(k.box, f.box) > 0.5)) keep.push(f);
      return keep.map(f => ({ score: f.score, keypoints: NAMES.map((name, j) => {
        const o = (f.i * 17 + j) * 3; return { x: K[o] / r, y: K[o + 1] / r, score: K[o + 2], name };
      }) }));
    },
    dispose() { session.release?.(); },
  };
}
