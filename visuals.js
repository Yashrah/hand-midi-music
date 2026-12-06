// Paint engine: a feedback buffer of "pigment" that drifts along a noise flow, is dragged by the hands,
// and slowly fades. Hands deposit pigment as soft shadows; orchestra sections deposit where they sit.
// A LOOK is plain data (below). Add one by copying an entry; 'orb' is the original shader in index.html.

export const LOOKS = [
  { id: 'orb', name: 'Orb' },
  // ---- composition looks: the hands are not drawn. `painter` (marks.js) turns notes and movement into marks. ----
  // blend 2 = opaque paint over the ground. hand / rip / seats: 0 switches off the hand shadow, ripple rings, section blobs.
  // after Anni Albers and Gunta Stölzl: the piece is woven as it is played, time along the cloth, pitch across it
  { id: 'weave', name: 'Weave', painter: 'weave', colorBy: 'family', blend: 2, bg: [0.86, 0.82, 0.73], scroll: 0.07, weave: 1,
    palette: [[0.12, 0.16, 0.38], [0.70, 0.24, 0.12], [0.86, 0.63, 0.16], [0.08, 0.08, 0.08]], // strings indigo, winds rust, brass ochre, percussion black
    persist: 1, grain: 0.5, vig: 0.2, relief: 0.2,
    flow: 0, flowScale: 1, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0, pulse: 0, gain: 1 },
  // after Kupka's "Amorpha, Fugue in Two Colours" and the Delaunays: discs, rings and the lines between them
  { id: 'fugue', name: 'Fugue', painter: 'fugue', colorBy: 'pitch', blend: 2, bg: [0.03, 0.04, 0.10], line: [0.92, 0.90, 0.82],
    palette: [[0.83, 0.13, 0.13], [0.93, 0.47, 0.10], [0.95, 0.80, 0.20], [0.16, 0.55, 0.35], [0.13, 0.30, 0.78], [0.45, 0.20, 0.62]],
    persist: 0.985, grain: 0.45, vig: 0.4, relief: 0.15,
    flow: 0.12, flowScale: 1.5, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0.012, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0, pulse: 0, gain: 1 },
  // after Rothko and Frankenthaler: held notes soak wide soft bands of colour into the ground
  { id: 'field', name: 'Field', painter: 'field', colorBy: 'pitch', blend: 2, bg: [0.17, 0.04, 0.05],
    palette: [[0.78, 0.20, 0.08], [0.93, 0.48, 0.10], [0.42, 0.08, 0.22], [0.95, 0.72, 0.30], [0.10, 0.08, 0.22], [0.62, 0.12, 0.10]],
    persist: 0.975, grain: 0.6, vig: 0.55, relief: 0,
    flow: 0.5, flowScale: 1.4, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0, pulse: 0, gain: 1 },
  // after Twombly and Klee ("a line is a dot that went for a walk"): the path of the playing hand is the drawing
  { id: 'script', name: 'Script', painter: 'script', colorBy: 'hand', blend: 2, bg: [0.91, 0.89, 0.84], poly: true, strokeW: 0.0035,
    palette: [[0.13, 0.13, 0.16], [0.45, 0.12, 0.10]],
    persist: 0.992, grain: 0.6, vig: 0.15, relief: 0,
    flow: 0, flowScale: 1, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0, pulse: 0, gain: 1 },
  // after Franz Kline: the same line, but a house-painter's brush
  { id: 'kline', name: 'Kline', painter: 'script', colorBy: 'hand', blend: 2, bg: [0.93, 0.92, 0.89], strokeW: 0.04, strokeSoft: 0.06,
    palette: [[0.04, 0.04, 0.04], [0.72, 0.08, 0.05]],
    persist: 0.985, grain: 0.5, vig: 0.2, relief: 0,
    flow: 0, flowScale: 1, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0.9, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0, pulse: 0, gain: 1 },
  // after Ryoji Ikeda and Bridget Riley: the drum machine prints itself
  { id: 'signal', name: 'Signal', painter: 'signal', blend: 2, bg: [0, 0, 0], scroll: 0.42, pulseZoom: 0,
    palette: [[0.2, 1.0, 0.9], [1.0, 0.15, 0.7], [1, 1, 1]],
    persist: 1, grain: 0.3, vig: 0.2, relief: 0,
    flow: 0, flowScale: 1, smear: 0, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0, res: 1,
    contrast: 0, scan: 0.5, pulse: 1, gain: 1 },
  // a fire that is alive: movement is fuel. Still hands leave embers; frequent movement raises the temperature (see heat in
  // index.html), which makes the flames taller, faster and whiter. blend 3 maps paint density through a black-body ramp.
  { id: 'fire', name: 'Fire', painter: 'fire', fire: true, blend: 3, bg: [0.02, 0.005, 0.0], stream: 0.3, streamDir: [0, 1],
    flow: 3.0, flowScale: 4.5, persist: 0.2, smear: 0.7, soft: 1, ghost: 0, zoom: 0, swirl: 0, deposit: 1, bristle: 0, hand: 0, rip: 0, seats: 0,
    grain: 0.5, vig: 0.5, relief: 0, contrast: 0, scan: 0, pulse: 0, gain: 1.0 },
  // ---- paint looks: the hand's shadow is the brush ----
  // blend 1 = pigment absorbs light on a paper ground; blend 0 = pigment glows on a dark ground.
  // pig: fixed pigment colours per hand (omit to use the mode's colours, which follow the notes).
  // persist: fraction of pigment left after one second. soft: how far the hand's shadow spreads.
  // ghost: a giant faint echo of the hand. smear: how hard hand motion drags the paint.
  { id: 'ink', name: 'Ink', blend: 1, bg: [0.93, 0.90, 0.84], pig: [[0.05, 0.05, 0.09], [0.04, 0.17, 0.22]],
    flow: 2.0, flowScale: 2.2, persist: 0.6, smear: 0.6, soft: 1.1, ghost: 0.3, zoom: 0, swirl: 0, deposit: 1.4,
    bristle: 0.25, grain: 0.7, vig: 0.25, relief: 0, contrast: 0, scan: 0, pulse: 0, gain: 3.0 },
  // nature looks respond to the music (see mood in index.html): bg -> bgHigh with register, stream speed and
  // flow with how much is sounding, pigment from `palette` by pitch (low -> high), rain when a hand waves.
  { id: 'stream', name: 'Stream', blend: 0, bg: [0.01, 0.05, 0.07], bgHigh: [0.10, 0.19, 0.20], nature: true, rain: true,
    palette: [[0.10, 0.45, 0.28], [0.20, 0.65, 0.55], [0.95, 0.60, 0.18], [1.0, 0.72, 0.80]], // moss, water, amber leaf, blossom
    stream: 0.22, ambient: 0.5, ambCol: [0.55, 0.80, 0.82], painter: 'drops', colorBy: 'register', hand: 0, rip: 0.3, seats: 0,
    flow: 0.8, flowScale: 2.5, persist: 0.75, smear: 0.5, soft: 1.0, ghost: 0, zoom: 0, swirl: 0, deposit: 1.6,
    bristle: 0.15, grain: 0.35, vig: 0.45, relief: 0.12, contrast: 0, scan: 0, pulse: 0, gain: 1.1 },
  { id: 'oil', name: 'Oil', blend: 0, bg: [0.07, 0.045, 0.035],
    flow: 0.35, flowScale: 3, persist: 0.9, smear: 1.0, soft: 0.9, ghost: 0, zoom: 0, swirl: 0, deposit: 2.2,
    bristle: 0.9, grain: 0.3, vig: 0.5, relief: 0.45, contrast: 0, scan: 0, pulse: 0, gain: 1.0 },
  { id: 'veil', name: 'Veil', blend: 1, bg: [0.95, 0.95, 0.96], pig: [[0.35, 0.37, 0.42], [0.50, 0.48, 0.45]],
    flow: 0.5, flowScale: 1.2, persist: 0.5, smear: 0.2, soft: 2.5, ghost: 0.8, zoom: 0, swirl: 0, deposit: 0.8,
    bristle: 0, grain: 0.25, vig: 0.15, relief: 0, contrast: 0, scan: 0, pulse: 0, gain: 1.6 },
  { id: 'watercolor', name: 'Watercolour', blend: 1, bg: [0.96, 0.94, 0.90], painter: 'drops', colorBy: 'pitch', hand: 0, rip: 0, seats: 0,
    palette: [[0.10, 0.35, 0.65], [0.15, 0.55, 0.50], [0.50, 0.25, 0.60], [0.85, 0.35, 0.45], [0.90, 0.65, 0.20], [0.25, 0.50, 0.25]],
    flow: 2.2, flowScale: 3.2, persist: 0.8, smear: 0.35, soft: 1.4, ghost: 0.3, zoom: 0, swirl: 0, deposit: 1.2,
    bristle: 0.1, grain: 0.6, vig: 0.1, relief: 0, contrast: 0, scan: 0, pulse: 0, gain: 2.0 },
  { id: 'scratch', name: 'Scratch', blend: 0, bg: [0.03, 0.01, 0.01], pig: [[1.0, 0.15, 0.05], [1.0, 0.85, 0.6]],
    flow: 2.5, flowScale: 7, persist: 0.35, smear: 1.4, soft: 0.6, ghost: 0, zoom: 0, swirl: 0, deposit: 6,
    bristle: 1.0, grain: 0.8, vig: 0.6, relief: 0.3, contrast: 0.8, scan: 0, pulse: 0, gain: 1.2 },
  { id: 'shadow', name: 'Shadow', blend: 1, bg: [0.86, 0.40, 0.18], pig: [[0.05, 0.02, 0.04], [0.22, 0.03, 0.08]],
    flow: 2.0, flowScale: 1.5, persist: 0.7, smear: 0.8, soft: 1.6, ghost: 1.0, zoom: 0, swirl: 0, deposit: 1.5,
    bristle: 0.4, grain: 0.9, vig: 0.8, relief: 0, contrast: 0, scan: 0, pulse: 0, gain: 2.4 },
  { id: 'strobe', name: 'Strobe', blend: 0, bg: [0.0, 0.0, 0.02], pig: [[0.1, 1.0, 0.75], [1.0, 0.1, 0.8]],
    flow: 0.6, flowScale: 4, persist: 0.6, smear: 0.6, soft: 0.6, ghost: 0, zoom: 0.5, swirl: 0.15, deposit: 4,
    bristle: 0.2, grain: 0.5, vig: 0.3, relief: 0, contrast: 0.75, scan: 1, pulse: 1, gain: 1.3 },
];
export const lookById = id => LOOKS.find(l => l.id === id);

// where each orchestral section sits (conductor's view, y up, units of the short screen side)
export const SEATS = {
  violin: [-0.55, -0.12], string_ensemble_1: [0, -0.28], viola: [0.2, -0.08], cello: [0.5, -0.15], contrabass: [0.72, 0.05],
  flute: [-0.15, 0.1], oboe: [0.1, 0.1], clarinet: [-0.15, 0.22], bassoon: [0.1, 0.22],
  french_horn: [-0.4, 0.3], trumpet: [0, 0.34], trombone: [0.3, 0.34], tuba: [0.52, 0.28],
  timpani: [0, 0.44], orchestral_harp: [-0.68, 0.1], celesta: [-0.6, 0.28],
};
const FAMILY_HUE = { violin: 28, string_ensemble_1: 20, viola: 35, cello: 12, contrabass: 5, flute: 150, oboe: 130, clarinet: 165,
  bassoon: 110, french_horn: 48, trumpet: 55, trombone: 40, tuba: 30, timpani: 0, orchestral_harp: 195, celesta: 210 };
export const seatHue = inst => FAMILY_HUE[inst] ?? 0;

const VERT = `#version 300 es
layout(location = 0) in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * .6 + noise(p * 2.1 + 7.3) * .3 + noise(p * 4.3 + 1.7) * .1; }`;

const paintFrag = NSEG => `#version 300 es
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uRes; uniform float uTime, uDt;
uniform vec4 uSeg[${NSEG * 2}];
uniform vec3 uHand[2];            // palm size, visibility, energy
uniform vec2 uVel[2], uCtr[2];
uniform vec3 uCol[2];
uniform vec4 uRip[4];             // x, y, age, amplitude
uniform vec4 uSeat[16];           // x, y, activity, radius
uniform vec3 uSeatCol[16];
uniform float uFlow, uFlowScale, uDecay, uSmear, uSoft, uGhost, uZoom, uSwirl, uDeposit, uBristle, uStream, uAmbient;
uniform float uHandDep, uRipDep, uSeatDep, uShift;
uniform vec2 uStreamDir;         // (0,0) = meander to the right
uniform vec4 uMA[16], uMB[16], uMC[16];   // marks: geometry, (type, width, alpha, extra), (rgb, softness)
uniform vec3 uAmbCol;
out vec4 o;
${NOISE}
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0., 1.));
}
float handH(vec2 p, int k, float soft) {
  vec3 hd = uHand[k];
  if (hd.y < 0.01) return 0.;
  float acc = 0.;
  for (int i = 0; i < ${NSEG}; i++) { vec4 s = uSeg[k * ${NSEG} + i]; acc += exp(-22. * sdSeg(p, s.xy, s.zw) / hd.x); }
  float d = -log(max(acc, 1e-9)) / 22.;
  return (1. - smoothstep(0.0, 0.25 * soft, d)) * hd.y;
}
vec2 curl(vec2 p) {
  float e = .01;
  return vec2(fbm(p + vec2(0, e)) - fbm(p - vec2(0, e)), fbm(p - vec2(e, 0)) - fbm(p + vec2(e, 0))) / (2. * e);
}
float bristle(vec2 p, vec2 vel) {
  vec2 d = normalize(vel + vec2(1e-4, 0.)), n = vec2(-d.y, d.x);
  return noise(vec2(dot(p, n) * 90., dot(p, d) * 3.));
}
float fall(float inner, float outer, float d) { return 1. - smoothstep(inner, outer + 1e-5, d); }
vec4 over(vec4 dst, vec3 col, float a) { a = clamp(a, 0., 1.); return dst * (1. - a) + vec4(col, 1.) * a; }
void main() {
  float m = min(uRes.x, uRes.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / m;
  bool useHands = uHandDep + uSmear + uStream > 0.001;
  float h0 = useHands ? handH(p, 0, uSoft) : 0., h1 = useHands ? handH(p, 1, uSoft) : 0.;
  // where did this pixel's paint come from? flow field + drag from the hands + swirl + zoom
  vec2 v = uFlow > 0.001 ? curl(p * uFlowScale + vec2(0., uTime * 0.05)) * uFlow * 0.02 : vec2(0.);
  v += (uVel[0] * h0 + uVel[1] * h1) * uSmear;
  v += vec2(-p.y, p.x) * uSwirl;
  float hm = max(h0, h1);
  if (uStream > 0.001) { // a current that meanders across the screen and parts around the hands like stones
    vec2 dir = dot(uStreamDir, uStreamDir) > 0.01 ? normalize(uStreamDir)
      : normalize(vec2(1., 0.25 * sin(p.x * 2.5 + uTime * 0.15) + 0.15 * sin(p.y * 4. - uTime * 0.1)));
    vec2 gh = vec2(dFdx(hm), dFdy(hm)) * m;
    v += dir * uStream * (1. - 0.85 * hm) + vec2(-gh.y, gh.x) * sign(dot(gh, vec2(-dir.y, dir.x))) * uStream * 0.12;
  }
  vec2 q = (p - v * uDt) * (1. - uZoom * uDt);
  vec2 uv = q * m / uRes + 0.5 + vec2(uShift, 0.) / uRes;   // uShift: whole pixels, so a scrolling cloth stays sharp
  vec4 c = uv.x > 1. || uv.x < 0. ? vec4(0.) : texture(uPrev, uv) * uDecay;
  // hands lay down pigment; more when they move or play
  for (int k = 0; k < 2; k++) {
    float h = k == 0 ? h0 : h1;
    float e = uHand[k].z;
    if (uHandDep < 0.001) continue;
    c = over(c, uCol[k], h * e * mix(1., bristle(p, uVel[k]) * 1.6, uBristle) * uDeposit * uHandDep * uDt);
    if (uGhost > 0.01 && uHand[k].y > 0.01) {
      float hg = handH((p - uCtr[k]) / 3. + uCtr[k], k, uSoft * 0.6);
      c = over(c, uCol[k], hg * e * uGhost * 0.5 * uDt);
    }
  }
  if (uAmbient > 0.001) { // thin threads of light riding the current
    vec2 w = p + curl(p * 1.3 + uTime * 0.03) * 0.03;
    float th = smoothstep(0.62, 0.9, noise(vec2(w.x * 1.6 - uTime * uStream * 1.5, w.y * 34.))) * smoothstep(0.3, 0.7, noise(w * 3. + uTime * 0.1));
    c = over(c, uAmbCol, th * uAmbient * (1. - hm) * uDt);
  }
  vec3 both = (uCol[0] + uCol[1]) * 0.5;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRip[i];
    float ring = smoothstep(0.03, 0., abs(length(p - r.xy) - r.z * 0.55)) * exp(-r.z * 2.2) * r.w;
    c = over(c, both, ring * uDeposit * 4. * uRipDep * uDt);
  }
  for (int i = 0; i < 16; i++) {
    vec4 s = uSeat[i];
    if (s.z < 0.01 || uSeatDep < 0.001) continue;
    vec2 d = p - s.xy; d += (vec2(noise(p * 9. + uTime), noise(p * 9. - uTime)) - .5) * 0.06;
    c = over(c, uSeatCol[i], exp(-dot(d, d) / (s.w * s.w)) * s.z * uDeposit * 0.35 * uDt);
  }
  for (int i = 0; i < 16; i++) {
    vec4 A = uMA[i], B = uMB[i], C = uMC[i];
    int ty = int(B.x + 0.5);
    if (ty == 0) continue;
    float a = 0.;
    if (ty == 1) {        // stroke
      float d = sdSeg(p, A.xy, A.zw), br = B.w > 0. ? noise(p * vec2(55., 55.)) * 0.5 + noise(p * 140.) * 0.5 : 0.5;
      a = fall(B.y * (1. - C.a), B.y, d + (br - 0.5) * B.y * B.w * 1.1);
      a *= 1. - B.w * 0.55 * smoothstep(0.45, 0.8, br) * smoothstep(0.2, 0.9, d / B.y);   // bristles run dry toward the edge
    } else if (ty == 2) { // ring
      a = fall(B.y * 0.4, B.y, abs(length(p - A.xy) - A.z));
    } else if (ty == 3) { // disc
      a = fall(A.z * (1. - C.a), A.z, length(p - A.xy));
    } else {              // block; B.w roughens the edge
      vec2 d = abs(p - A.xy) - A.zw;
      a = fall(-B.y, 0., max(d.x, d.y) + (fbm(p * 5. + A.xy * 3.) - 0.5) * B.w);
    }
    c = over(c, C.rgb, a * B.z);
  }
  o = c;
}`;

const COMP = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes; uniform float uTime, uBlend, uGrain, uVig, uRelief, uContrast, uScan, uPulse, uGain, uWeave, uHeat;
uniform vec3 uBg;
out vec4 o;
${NOISE}
void main() {
  float m = min(uRes.x, uRes.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / m;
  vec4 c = texture(uTex, gl_FragCoord.xy / uRes);
  float T = c.a * uGain * (0.55 + 0.9 * uHeat);                                   // fire: density -> temperature -> colour
  vec3 flame = vec3(smoothstep(0.02, 0.45, T), smoothstep(0.25, 0.9, T) * 0.9, smoothstep(0.7, 1.4, T))
             + vec3(-0.15, 0.05, 0.5) * smoothstep(1.2, 1.9, T) * uHeat;          // the hottest core goes blue-white
  vec3 col = uBlend > 2.5 ? uBg + max(flame, 0.)
           : uBlend > 1.5 ? uBg * (1. - min(c.a, 1.)) + c.rgb * uGain            // opaque paint over the ground
           : uBlend > 0.5 ? uBg * exp(-uGain * max(vec3(c.a) - c.rgb, 0.))      // pigment absorbing light on paper
           : uBg + c.rgb * uGain;                                               // glow on a dark ground
  float paper = uBlend > 2.5 ? 0. : uBlend > 1.5 ? step(0.5, uBg.r + uBg.g + uBg.b) : uBlend;        // light grounds get paper fibre
  if (uWeave > 0.) { // plain weave: threads go over and under, warp shows through the ground
    vec2 th = gl_FragCoord.xy / 3.2;
    float over_ = step(0.5, fract((floor(th.x) + floor(th.y)) * 0.5));
    float bump = mix(sin(fract(th.x) * 3.1416), sin(fract(th.y) * 3.1416), over_);
    col *= 1. - uWeave * (0.30 * (1. - bump) + 0.07 * over_);
  }
  // thick paint catches light
  vec2 gr = vec2(dFdx(c.a), dFdy(c.a)) * m;
  vec3 n = normalize(vec3(-gr * 0.25, 1.)), L = normalize(vec3(-0.5, 0.65, 0.6));
  col *= 1. + (dot(n, L) - L.z) * 1.4 * uRelief;
  col += pow(max(dot(reflect(-L, n), vec3(0., 0., 1.)), 0.), 18.) * step(0.001, length(gr)) * 0.25 * uRelief;
  col = mix(col, smoothstep(0.3, 0.7, col), uContrast);
  col *= 1. - uGrain * 0.10 * paper * fbm(gl_FragCoord.xy * 0.35);                  // paper fibre
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - 0.5) * uGrain * 0.10;          // film grain
  col *= 1. - uScan * 0.25 * (0.5 + 0.5 * sin(gl_FragCoord.y * 1.6));
  col *= 1. + uPulse * 0.6 * (uBlend > 0.5 && uBlend < 1.5 ? 0. : 1.);   // kick flashes what is already lit, the ground stays black
  col *= 1. - uVig * dot(p, p) * 1.2;
  o = vec4(clamp(col, 0., 1.), 1.);
}`;

const SCALE = 0.5; // soft paint looks run at half resolution (4x cheaper); looks with crisp marks set res: 1

export function createPainter(gl, NSEG) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = frag => {
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    const u = {};
    for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const name = gl.getActiveUniform(pr, i).name.replace(/\[0\]$/, '');
      u[name] = gl.getUniformLocation(pr, name);
    }
    return { pr, u };
  };
  const paint = program(paintFrag(NSEG)), comp = program(COMP);
  const float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  let tex = [], fbo = [], tw = 0, th = 0, cur = 0, scrollAcc = 0, wipe = true;
  const ZERO = new Float32Array(64);
  function alloc(w, h) {
    const old = wipe || !tex.length ? null : { tex, fbo, w: tw, h: th, cur };
    if (!old) { for (const t of tex) gl.deleteTexture(t); for (const f of fbo) gl.deleteFramebuffer(f); }
    wipe = false; tex = []; fbo = []; tw = w; th = h;
    for (let i = 0; i < 2; i++) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      tex.push(t); fbo.push(f);
    }
    if (old) { // keep the painting when the buffer changes size
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old.fbo[old.cur]); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo[0]);
      gl.blitFramebuffer(0, 0, old.w, old.h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      for (const t of old.tex) gl.deleteTexture(t); for (const f of old.fbo) gl.deleteFramebuffer(f);
    }
    cur = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  return {
    float,
    clear() { tw = 0; wipe = true; },
    // s: { look, t, dt, w, h, seg, hand, vel, ctr, col, rip, seat, seatCol, pulse }
    render(s) {
      const L = s.look;
      const sc = L.res || SCALE, pw = Math.max(2, Math.round(s.w * sc)), ph = Math.max(2, Math.round(s.h * sc));
      if (tw !== pw || th !== ph) alloc(pw, ph);
      const dt = Math.min(s.dt, 0.05), dst = 1 - cur;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[dst]); gl.viewport(0, 0, tw, th);
      gl.useProgram(paint.pr);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      let u = paint.u;
      gl.uniform1i(u.uPrev, 0); gl.uniform2f(u.uRes, tw, th); gl.uniform1f(u.uTime, s.t); gl.uniform1f(u.uDt, dt);
      gl.uniform4fv(u.uSeg, s.seg); gl.uniform3fv(u.uHand, s.hand); gl.uniform2fv(u.uVel, s.vel); gl.uniform2fv(u.uCtr, s.ctr);
      gl.uniform3fv(u.uCol, s.col); gl.uniform4fv(u.uRip, s.rip); gl.uniform4fv(u.uSeat, s.seat); gl.uniform3fv(u.uSeatCol, s.seatCol);
      // 8-bit buffers can't hold a slow fade, so fade a little faster there
      gl.uniform1f(u.uDecay, Math.pow(float ? L.persist : Math.min(L.persist, 0.9), dt));
      gl.uniform1f(u.uFlow, L.flow); gl.uniform1f(u.uFlowScale, L.flowScale); gl.uniform1f(u.uSmear, L.smear);
      gl.uniform1f(u.uSoft, L.soft); gl.uniform1f(u.uGhost, L.ghost); gl.uniform1f(u.uZoom, L.zoom + (L.pulseZoom ?? L.pulse) * s.pulse * 2.5);
      gl.uniform1f(u.uSwirl, L.swirl); gl.uniform1f(u.uDeposit, L.deposit); gl.uniform1f(u.uBristle, L.bristle);
      scrollAcc += (L.scroll || 0) * Math.min(tw, th) * dt;
      const shift = Math.floor(scrollAcc); scrollAcc -= shift;
      gl.uniform1f(u.uShift, shift); gl.uniform1f(u.uHandDep, L.hand ?? 1); gl.uniform1f(u.uRipDep, L.rip ?? 1); gl.uniform1f(u.uSeatDep, L.seats ?? 1);
      gl.uniform4fv(u.uMA, s.marks?.A || ZERO); gl.uniform4fv(u.uMB, s.marks?.B || ZERO); gl.uniform4fv(u.uMC, s.marks?.C || ZERO);
      gl.uniform2fv(u.uStreamDir, L.streamDir || [0, 0]);
      gl.uniform1f(u.uStream, L.stream || 0); gl.uniform1f(u.uAmbient, L.ambient || 0); gl.uniform3fv(u.uAmbCol, L.ambCol || [0, 0, 0]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = dst;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, s.w, s.h);
      gl.useProgram(comp.pr); gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
      u = comp.u;
      gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uRes, s.w, s.h); gl.uniform1f(u.uTime, s.t);
      gl.uniform1f(u.uBlend, L.blend); gl.uniform1f(u.uGrain, L.grain); gl.uniform1f(u.uVig, L.vig); gl.uniform1f(u.uRelief, L.relief);
      gl.uniform1f(u.uContrast, L.contrast); gl.uniform1f(u.uScan, L.scan); gl.uniform1f(u.uPulse, L.pulse * s.pulse);
      gl.uniform1f(u.uGain, L.gain); gl.uniform3fv(u.uBg, L.bg); gl.uniform1f(u.uWeave, L.weave || 0); gl.uniform1f(u.uHeat, L.heat || 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
