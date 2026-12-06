// The storm on the GPU: a 2-D layer of air seen from below, on a coarse grid (default 384 x 160), upscaled when drawn.
// Fluid solver after Jos Stam, "Stable Fluids" (SIGGRAPH 1999): semi-Lagrangian advection + Jacobi pressure projection.
// Everything else (cloud, rain, charge) is written for this project; README.md says what is physical and what is not.
export const P = {             // every constant of the model; units are grid cells and seconds unless noted
  heat: 0.75, moist: 0.6,       // a moving person: heating and moistening per second at full energy
  base: 0.06,                  // share of that which a person standing still keeps
  radius: 15,                  // size of a person's source, cells
  qv0: 0.72, qs0: 1.0,         // background vapour, saturation at rest (vapour is in units of that saturation)
  lift: 0.42,                  // how much rising air lowers the saturation point (stands in for cooling by ascent)
  tauC: 0.35, tauE: 8,          // seconds for vapour above saturation to condense, and for cloud in dry air to evaporate
  latent: 1.5,                 // warming per unit of condensed water
  buoy: 1.6, load: 0.5,        // updraft per unit of warmth; weight of cloud water and rain
  tauW: 2.5, tauT: 7, tauQ: 9, // seconds for updraft, warmth and extra vapour to relax
  strat: 0.35,                 // rising air cools against a stable background
  qcRain: 0.75, kAuto: 0.35, kAcc: 1.2, tauFall: 2.5,  // cloud water above qcRain turns to rain; rain collects cloud; fall time
  evap: 1.3,                   // cooling by rain
  kDiv: 0.22,                  // inflow under an updraft / outflow under a downdraft (1/s per unit of w)
  kCharge: 0.5, ring: 11, tauCharge: 25,  // charging rate, how far the positive charge is carried out (cells), leak time
  drag: 0.25, wind: 26, turb: 30,
  spread: 2.2,                 // cloud, warmth and updraft spread sideways faster where air rises (outflow aloft, which one layer cannot carry)
  jacobi: 22,
};
const VS = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;
const MAXP = 12;
const PHYS = HEAD + `
uniform sampler2D uVel, uThermo, uZap; uniform vec2 texel; uniform float dt, time, zap;
uniform int nP; uniform vec4 pA[${MAXP}], pB[${MAXP}];   // pA: x, y (0..1), energy, turbulence; pB: wind x, y
uniform float heat, moist, base, radius, qv0, qs0, lift, tauC, tauE, latent, buoy, load, tauW, tauT, tauQ, strat, spread,
  qcRain, kAuto, kAcc, tauFall, evap, kCharge, ring, tauCharge, drag, wind, turb;
layout(location = 0) out vec4 oVel; layout(location = 1) out vec4 oThermo;
float charging(vec2 p){ vec4 v = texture(uVel, p), h = texture(uThermo, p); return max(v.z, 0.) * h.z * smoothstep(.25, .8, h.z + h.w); }
void main(){
  vec2 back = uv - dt * texture(uVel, uv).xy * texel;
  vec4 V = texture(uVel, back), H = texture(uThermo, back);
  // a little mixing with the neighbours (numerical diffusion from the advection adds more)
  vec4 Vn = .25 * (texture(uVel, back + vec2(texel.x, 0)) + texture(uVel, back - vec2(texel.x, 0)) + texture(uVel, back + vec2(0, texel.y)) + texture(uVel, back - vec2(0, texel.y)));
  vec4 Hn = .25 * (texture(uThermo, back + vec2(texel.x, 0)) + texture(uThermo, back - vec2(texel.x, 0)) + texture(uThermo, back + vec2(0, texel.y)) + texture(uThermo, back - vec2(0, texel.y)));
  V = mix(V, Vn, min(1., 1.5 * dt)); H = mix(H, Hn, min(1., .8 * dt));
  vec4 Vr = vec4(0), Hr = vec4(0);
  for (int k = 0; k < 6; k++){ float a = float(k) * 1.0472 + .5; vec2 o = 3. * texel * vec2(cos(a), sin(a)); Vr += texture(uVel, back + o); Hr += texture(uThermo, back + o); }
  float sp = min(1., spread * (.15 + max(V.z, 0.)) * dt);
  V.z = mix(V.z, Vr.z / 6., sp); H.xzw = mix(H.xzw, Hr.xzw / 6., sp);
  vec2 vel = V.xy; float w = V.z, rho = V.w, T = H.x, qv = H.y, qc = H.z, qr = H.w;
  // people: warmth and moisture where they stand, wind and turbulence from their arms
  for (int i = 0; i < ${MAXP}; i++){ if (i >= nP) break;
    vec2 d = (uv - pA[i].xy) / texel; float e = base + (1. - base) * pA[i].z, r = radius * (.8 + .5 * pA[i].z);
    float g = exp(-dot(d, d) / (r * r));
    T += heat * e * g * dt; qv += moist * e * g * dt;
    float g2 = exp(-dot(d, d) / (4. * r * r));
    vel += wind * pB[i].xy * g2 * dt;
    vec2 q = uv / texel * .11 + float(i) * 7.3;
    float n1 = noise(q + vec2(0., time * 1.7)), e2 = .9;
    vec2 curl = vec2(noise(q + vec2(0., e2) + vec2(0., time * 1.7)) - n1, -(noise(q + vec2(e2, 0.) + vec2(0., time * 1.7)) - n1)) / e2;
    vel += turb * pA[i].w * curl * g2 * dt;
  }
  // vapour above the saturation point condenses; cloud in dry air evaporates. Rising air lowers the saturation point.
  float qs = max(.08, qs0 - lift * w);
  float c = qv > qs ? (qv - qs) * min(1., dt / tauC) : max((qv - qs) * min(1., dt / tauE), -qc);
  qv -= c; qc += c; T += latent * c;
  // cloud water above a threshold becomes rain; falling rain sweeps up more cloud, cools the air and drags it down
  float conv = min(qc, (kAuto * max(qc - qcRain, 0.) + kAcc * qc * qr) * dt);
  qc -= conv; qr += conv; qr -= qr * min(1., dt / tauFall);
  T += (-evap * qr - T / tauT - strat * w) * dt;
  qv += (qv0 - qv) * dt / tauQ;
  w += (buoy * T - load * (qc + 2. * qr) - w / tauW) * dt;
  // charge: updraft through cloud separates charge; the core keeps the negative, the positive is carried out to a ring
  float s = charging(uv), sr = 0.;
  for (int k = 0; k < 8; k++){ float a = float(k) * .7854; sr += charging(uv + ring * texel * vec2(cos(a), sin(a))); }
  rho += kCharge * (sr / 8. - s) * dt - rho * dt / tauCharge;
  rho *= 1. - zap * texture(uZap, uv).r;                    // a strike neutralises the charge along its channel
  vel *= 1. - drag * dt;
  // open edges: everything fades in a band along the border
  vec2 b = min(uv, 1. - uv) / texel; float edge = smoothstep(0., 6., min(b.x, b.y));
  float k = mix(1. - min(1., 2. * dt), 1., edge);
  oVel = vec4(vel, w * k, rho * k); oThermo = vec4(T * k, mix(qv0, qv, k), qc * k, qr * k);
}`;
const DIV = HEAD + `uniform sampler2D uVel; uniform vec2 texel; uniform float kDiv; out vec4 o;
void main(){ float l = texture(uVel, uv - vec2(texel.x, 0)).x, r = texture(uVel, uv + vec2(texel.x, 0)).x,
  b = texture(uVel, uv - vec2(0, texel.y)).y, t = texture(uVel, uv + vec2(0, texel.y)).y;
  o = vec4(.5 * (r - l + t - b) + kDiv * texture(uVel, uv).z, 0, 0, 1); }`;   // mass balance: air that rises is replaced from the sides
const JAC = HEAD + `uniform sampler2D uP, uDiv; uniform vec2 texel; out vec4 o;
void main(){ float l = texture(uP, uv - vec2(texel.x, 0)).x, r = texture(uP, uv + vec2(texel.x, 0)).x,
  b = texture(uP, uv - vec2(0, texel.y)).x, t = texture(uP, uv + vec2(0, texel.y)).x;
  o = vec4(.25 * (l + r + b + t - texture(uDiv, uv).x), 0, 0, 1); }`;
const GRAD = HEAD + `uniform sampler2D uP, uVel; uniform vec2 texel; out vec4 o;
void main(){ float l = texture(uP, uv - vec2(texel.x, 0)).x, r = texture(uP, uv + vec2(texel.x, 0)).x,
  b = texture(uP, uv - vec2(0, texel.y)).x, t = texture(uP, uv + vec2(0, texel.y)).x;
  vec4 v = texture(uVel, uv); o = vec4(v.xy - .5 * vec2(r - l, t - b), v.zw); }`;
// the coarse copy the CPU reads: charge, rain, wind speed, cloud water (lightning and the sound events use it)
const PROBE = HEAD + `uniform sampler2D uVel, uThermo; out vec4 o;
void main(){ vec4 v = texture(uVel, uv), h = texture(uThermo, uv); o = vec4(v.w, h.w, length(v.xy), h.z); }`;
const DRAW = HEAD + `
uniform sampler2D uVel, uThermo; uniform vec2 texel, centre, res; uniform float time, zoom, cover, aspect; uniform int mode, round_;
uniform vec4 flash[4], swirl; uniform vec2 eye; uniform float face; out vec4 o;
const vec2 SUN = vec2(.80, .60);
float fbmN(vec2 p, int n){ float s = 0., a = .5, t = 0.; for (int i = 0; i < 5; i++){ if (i >= n) break; s += a * noise(p); t += a; p = p * 2.07 + 17.1; a *= .52; } return s / t; }
float billow(vec2 x){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a * abs(2. * noise(x) - 1.); x = x * 2.1 + 9.7; a *= .5; } return 1. - s; }
// Drawing only. What is simulated is one cloud-water value per cell; real cloud has detail at every size, so the detail is added here.
float cfbm(vec2 x){ float s = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 5; i++){ s += a * noise(x); x = m * x + 3.7; a *= .5; } return s / .97; }
float wide(vec2 p){
  vec2 r = .05 * vec2(1. / aspect, 1.); float s = 0.;
  for (int i = 0; i < 8; i++){
    float a = 6.2832 * float(i) / 8., k = (i % 2 == 0) ? 1. : .5;
    vec4 h = texture(uThermo, clamp(p + r * k * vec2(cos(a), sin(a)), 0., 1.)); s += h.z + .35 * h.w;
  }
  vec4 h = texture(uThermo, clamp(p, 0., 1.));
  return (s + 2. * (h.z + .35 * h.w)) / 10.;
}
// The mature storm, drawing only: long curved bands wound round the storm's middle like a hurricane's rain bands,
// each with a sharp dark leading edge on its outer side, smooth stacked tiers just behind it (a shelf cloud's layers)
// and a lumpy underside further back. 'swirl' = the middle (grid 0..1) and how far the bands have turned.
// Returns the band's thickness (about 0..1.6); 'edge' is 1 right at a leading edge.
const float ARMS = 2., PITCH = 1.7;
float bandArm(float th, float r, vec2 pa, out float face){
  float u = ARMS * th / 6.2832 + PITCH * log(r + .12) - swirl.z;
  // no two bands the same width, and the edges scallop
  u += .40 * (cfbm(pa * 1.1 + 5.) - .5) + .11 * (cfbm(pa * 4.3 + 13.) - .5) + .03 * (cfbm(pa * 14. + 2.) - .5);
  float k = floor(u), e = 1. - fract(u);                            // e: 0 at the leading edge, 1 at the back of the band
  float along = th * 1.6; vec2 kk = vec2(k * 17.3, k * 5.1);
  float len = smoothstep(.2, .55, noise(vec2(along * 1.2, 0.) + kk) + .3 * swirl.w);        // bands are long arcs, not closed rings
  float rise = mix(.15, 1., smoothstep(0., .10, e)), fall = mix(.42, 1., smoothstep(1., .5, e));   // a lighter gap ahead of each edge
  float tiers = .5 + .5 * cos(e * 6.2832 * 4. + 3. * noise(vec2(along * 2., 3.) + kk));              // shelves stacked behind the edge
  float streak = smoothstep(.25, .75, noise(vec2(e * 19., along * 1.3) + kk)) * .6 + smoothstep(.25, .75, noise(vec2(e * 47., along * 2.7) + kk.yx)) * .4;   // fine lines along the band
  float laminar = smoothstep(.5, .1, e);                                                    // smooth near the edge, torn up behind
  float lumps = smoothstep(.3, .7, cfbm(pa * 4.5 + vec2(k * 3.1, time * .012))) * .65 + smoothstep(.3, .7, cfbm(pa * 12. - time * .02)) * .35;
  float prof = min(rise, fall) * (.45 + 1.1 * exp(-e * 2.4));
  prof *= mix(.2 + 1.6 * lumps, .55 + .35 * tiers + .6 * streak, laminar);
  face = smoothstep(0., .08, e) * smoothstep(.34, .08, e) * len;
  return prof * (.3 + .7 * len);
}
float bands(vec2 pa, out float face){
  vec2 d = pa - vec2(swirl.x * aspect, swirl.y);
  d += (vec2(cfbm(pa * .7 + 3.), cfbm(pa * .7 + 41.)) - .5) * .22;
  float r = length(d), th = atan(d.y, d.x), f1, f2;
  // atan jumps at th = ±pi; a second copy with its jump on the other side is blended in there
  float a = bandArm(th, r, pa, f1), b = bandArm(atan(-d.y, -d.x) + 3.14159, r, pa, f2), w = smoothstep(-.6, .6, cos(th));
  face = mix(f2, f1, w);
  return mix(b, a, w) * mix(.45, 1., smoothstep(.03, .16, r));    // a thinner patch at the very middle
}
// optical thickness of cloud overhead. Three looks, blended by how far the storm has come:
//   young: rounded heaps over each person;  old: those spread and merge;  banded: the rolling storm above.
float thickE(vec2 p, float storm, out float edge){
  vec2 pa = vec2(p.x * aspect, p.y), dr = vec2(time * .010, time * .004);
  vec2 w1 = vec2(cfbm(pa * 1.6 + dr), cfbm(pa * 1.6 + 19.3 - dr)) - .5;
  vec2 w2 = vec2(cfbm(pa * 6.5 + 7.1 + dr * 2.), cfbm(pa * 6.5 + 53.9)) - .5;
  float base = wide(p + (w1 * mix(.06, .15, storm) + w2 * .035) * vec2(1. / aspect, 1.));
  float n = smoothstep(.2, .8, cfbm(pa * 3.0 + w1 * 1.2 + dr));
  float puff = billow(pa * 2.4 + w2 * 1.5 + dr) * .75 + billow(pa * 7. + 5. - dr) * .25;      // rounded heaps, for young cumulus
  float f = cfbm(pa * 13. + w2 * 3. - dr * 3.);
  float young = max(0., base * 8. - 2.2 * (1. - puff)) * 1.6, old = max(0., base * 4.2 * (.3 + 1.4 * n) - .3 * (1. - n) - .15 * (1. - f));
  float cell = mix(young, old, smoothstep(.15, .6, storm));
  float bn = bands(pa, edge), roll = smoothstep(.3, .9, storm);      // how much of the banded look is in
  // The bands come in a stretch at a time, near the people's clouds first, and fill in across the whole sky; going back,
  // they break into stretches that go one by one.
  float near = max(clamp(base * 5., 0., 1.), smoothstep(.25, .8, storm));
  float piece = smoothstep(0., .3, cfbm(pa * 1.3 + w1 * .8 + 27.) - mix(.72, .0, roll));    // whole stretches of band come and go
  float banded = bn * 2.3 * piece * near * smoothstep(0., .25, roll);
  edge *= roll * near * piece;
  float d = cell * mix(1., min(1., .1 + .9 * bn), roll) + banded + pow(storm, 4.) * .22;
  return d * (.7 + .6 * f) * (.85 + .3 * cfbm(pa * 31. + w2 * 4.));
}
float thick(vec2 p, float storm){ float e; return thickE(p, storm, e); }
void main(){
  vec2 q = uv - .5; if (round_ == 1) { q.x *= res.x / res.y; if (length(q) > .5) { o = vec4(0, 0, 0, 1); return; } q.x /= aspect; }
  vec2 p = centre + q * zoom, pa = vec2(p.x * aspect, p.y);
  vec2 wob = vec2(fbm(pa * 9. + time * .03), fbm(pa * 9. + 31.7 - time * .03)) - .5;
  vec4 h = texture(uThermo, p + wob * .03 * vec2(1. / aspect, 1.)), v = texture(uVel, p);
  float inside = step(0., p.x) * step(p.x, 1.) * step(0., p.y) * step(p.y, 1.);
  float qc = h.z * inside, qr = h.w * inside;
  float fl = 0.; vec3 flc = vec3(0);
  for (int i = 0; i < 4; i++){ vec2 d = (p - flash[i].xy) * vec2(aspect, 1.); float f = flash[i].z * exp(-dot(d, d) / .05); fl += f; }
  vec3 col;
  if (mode == 0) {            // the sky from below
    // Not physical, but built like a lit volume: the coarse cloud water is eroded with noise into a density,
    // the sun's light is dimmed by the density between it and each point (bright sunward edges, shaded far sides),
    // and thick cloud lets little light through to the viewer underneath (dark bases).
    // Light from above comes through thin cloud (bright white) and is blocked by thick cloud (dark base): Beer's law on the thickness.
    float storm = cover, edge, d = thickE(p, storm, edge), d2 = thick(p + SUN * .012 * vec2(1. / aspect, 1.), storm);
    float al = 1. - exp(-d * mix(14., 7., storm)), thru = exp(-d * mix(.45, 1.25, storm));
    vec3 zen = mix(vec3(.10, .27, .62), vec3(.40, .60, .86), smoothstep(.0, .9, length(q * vec2(1., 1.6))));
    vec3 sky = mix(zen, vec3(.33, .37, .43), smoothstep(.5, 1., storm));
    vec3 lightC = mix(vec3(1.06, 1.04, 1.0), vec3(.60, .63, .68), storm);
    vec3 baseC = mix(vec3(.40, .43, .50), vec3(.045, .052, .07), smoothstep(.1, .9, storm));
    vec3 cloud = mix(baseC, lightC, thru);
    cloud *= 1. + .9 * clamp(d - d2, -.3, .45) * (1. - .2 * storm);       // side facing the sun is brighter
    cloud += edge * vec3(.05, .06, .075);                                 // the face of a leading edge catches the lighter sky ahead of it
    col = mix(sky, cloud, al);
    // rain: a pale grey curtain that hides the cloud base, with sparse drops streaking outward from straight overhead
    float veil = smoothstep(.02, .4, qr) * (.7 + .3 * fbm(pa * 3. + vec2(0., time * .3)));
    col = mix(col, mix(vec3(.50, .53, .58), vec3(.22, .245, .29), storm), veil * .8);
    float ang = atan(q.y, q.x * res.x / res.y), rad = length(q * vec2(res.x / res.y, 1.));
    vec2 rg = vec2(ang * 60., rad * 9. - time * 5.), rc = floor(rg), rf = fract(rg);
    float on = step(.82, hash(rc)), dropS = on * smoothstep(.12, 0., abs(rf.x - .2 - .6 * hash(rc + 7.))) * smoothstep(0., .3, rf.y) * smoothstep(1., .6, rf.y);
    col += dropS * veil * smoothstep(.05, .35, rad) * .06 * vec3(.75, .82, .9);
    // lightning lights the cloud from inside: strongest in thick cloud near the channel, spilling onto the rain
    col += fl * vec3(.72, .80, 1.) * (.10 + 1.6 * al * (.25 + .75 * thru) + .5 * veil);
    col = col / (1. + .25 * col);
  } else if (mode == 1) {     // radar: rain rate in colour, charge as red/blue tint, wind as streaks
    float r = clamp(qr * 2.2, 0., 1.);
    col = vec3(.01, .03, .03) + smoothstep(.02, .2, qc) * vec3(0., .12, .08);
    col = mix(col, vec3(.1, .8, .2), smoothstep(.03, .3, r)); col = mix(col, vec3(1., .9, .1), smoothstep(.3, .6, r)); col = mix(col, vec3(1., .15, .1), smoothstep(.6, .95, r));
    col += vec3(max(v.w, 0.), 0., max(-v.w, 0.)) * .5;
    vec2 gg = p / texel / 6.; col += .08 * step(.94, max(fract(gg.x), fract(gg.y)));
    float ang = atan(q.y, q.x * res.x / res.y), sweep = fract((ang / 6.2832) - time * .25);
    col += vec3(.1, .5, .2) * pow(sweep, 12.) + fl * vec3(1.);
  } else if (mode == 3) {     // a window in the wall: the land outside, with the room's storm seen from the side
    // Drawing only. The eye stands at 'eye' (grid 0..1) and looks along 'face'; lengths are in room widths.
    // The cloud base is a flat layer HC above the eye, so a ray going up at angle el meets it HC / tan(el) away; the ground is HG below.
    const float HC = .35, HG = .07, FAR = 5.;
    vec2 w = uv - .5; w.x *= res.x / res.y;
    float storm = cover, az = face + w.x * 2.0, el = (w.y + .14) * 1.05;
    vec2 dir = vec2(cos(az), sin(az)), eyeA = vec2(eye.x * aspect, eye.y);
    float ridge1 = .035 + .06 * fbmN(vec2(az * 2.2, 3.), 4), ridge2 = .012 + .035 * fbmN(vec2(az * 5. + 9., 7.), 5) + .006 * noise(vec2(az * 90., 1.));
    float dist; vec3 c; vec2 at;
    vec3 hazeC = mix(vec3(.74, .82, .92), vec3(.36, .39, .44), storm);
    if (el > ridge1) {          // sky
      dist = min(HC / tan(min(el, 1.5)), FAR * 3.); at = eyeA + dir * dist;
      vec2 pc = vec2(at.x / aspect, at.y);
      float soft = smoothstep(1.5, 5., dist);
      float d = mix(thick(pc, storm), storm * .9, soft), d2 = thick(pc + SUN * .012 * vec2(1. / aspect, 1.), storm);
      float al = 1. - exp(-d * mix(14., 7., storm)), thru = exp(-d * mix(.45, 1.25, storm));
      vec3 sky = mix(mix(vec3(.62, .76, .93), vec3(.12, .30, .66), smoothstep(0., .7, el)), vec3(.33, .37, .43), smoothstep(.5, 1., storm));
      vec3 cloud = mix(mix(vec3(.40, .43, .50), vec3(.045, .052, .07), smoothstep(.1, .9, storm)), mix(vec3(1.06, 1.04, 1.), vec3(.60, .63, .68), storm), thru);
      cloud *= 1. + .9 * clamp(d - d2, -.25, .35) * (1. - .5 * storm) * (1. - soft);
      c = mix(sky, cloud, al);
      float lit = 0.; for (int i = 0; i < 4; i++){ vec2 dd = (pc - flash[i].xy) * vec2(aspect, 1.); lit += flash[i].z * exp(-dot(dd, dd) / .05); }
      c += lit * vec3(.72, .80, 1.) * (.1 + 1.6 * al * (.25 + .75 * thru));
      c = mix(c, hazeC, 1. - exp(-dist * .16));
      dist = min(dist, FAR);
    } else if (el > ridge2) {   // far hills
      dist = 3.2; at = eyeA + dir * dist;
      c = mix(vec3(.20, .30, .30), hazeC, .62) * (1. - .35 * storm);
    } else if (el > 0.) {       // nearer wooded ridge
      dist = 1.6; at = eyeA + dir * dist;
      c = mix(vec3(.07, .15, .07), vec3(.12, .21, .09), noise(vec2(az * 60., el * 300.))) * (1. - .45 * storm);
      c = mix(c, hazeC, .22);
    } else {                    // the field in front
      dist = min(HG / tan(max(-el, .002)), 1.6); at = eyeA + dir * dist;
      vec2 pg = vec2(at.x / aspect, at.y);
      vec4 hg = texture(uThermo, clamp(pg, 0., 1.));
      float shade = 1. - .5 * smoothstep(0., .5, hg.z) - .3 * storm, wet = clamp(hg.w * 3., 0., 1.);
      float near = exp(-dist * 2.5), tuft = mix(.5, fbmN(at * 55., 4), near), patch_ = fbmN(at * 4. + 3., 3);
      c = mix(vec3(.26, .38, .12), vec3(.47, .48, .21), .6 * tuft + .4 * patch_) * shade;
      c = mix(c, vec3(.10, .12, .12) + .25 * hazeC, wet * .6);
      float lit = 0.; for (int i = 0; i < 4; i++){ vec2 dd = (pg - flash[i].xy) * vec2(aspect, 1.); lit += flash[i].z * exp(-dot(dd, dd) / .2); }
      c += lit * vec3(.5, .55, .7) * .5;
      c = mix(c, hazeC, (1. - exp(-dist * .5)) * .5);
    }
    // rain between the eye and what is seen: add up the rain along the line of sight (grey shafts hanging under the base)
    float tau = 0.;
    for (int i = 0; i < 12; i++){ vec2 s = eyeA + dir * dist * (float(i) + hash(gl_FragCoord.xy)) / 12.; vec2 sp = vec2(s.x / aspect, s.y);
      tau += texture(uThermo, clamp(sp, 0., 1.)).w * step(0., sp.x) * step(sp.x, 1.) * step(0., sp.y) * step(sp.y, 1.); }
    tau *= dist / 12.;
    float streak = .75 + .5 * fbmN(vec2(az * 45. + el * 6., el * 2.5 + time * .5), 3);
    float shaft = 1. - exp(-tau * 9. * streak);
    vec3 rainC = mix(vec3(.60, .64, .70), vec3(.27, .30, .35), storm);
    c = mix(c, rainC, shaft * .9);
    // lightning: the whole view brightens, and a strike in front of the window is drawn from the cloud base to the ground
    for (int i = 0; i < 4; i++){
      vec2 f = vec2(flash[i].x * aspect, flash[i].y) - eyeA; float df = max(length(f), .15), da = atan(f.y, f.x) - az;
      da = mod(da + 3.14159, 6.28318) - 3.14159;
      float top = atan(HC, df), bot = -atan(HG, df), sd = float(i) * 13. + floor(flash[i].x * 97.);
      float jag = (fbmN(vec2(el * 28., sd), 4) - .5) * .09 + (noise(vec2(el * 160., sd + 5.)) - .5) * .012;
      float line = smoothstep(.006, 0., abs(da + jag * smoothstep(top, top - .1, el) )) * step(bot, el) * step(el, top + .03);
      float glow = exp(-abs(da + jag) * 22.) * step(bot, el) * smoothstep(top + .15, top - .05, el);
      c += flash[i].z * (vec3(1.) * line * 4. + vec3(.55, .62, 1.) * glow * .9 + vec3(.5, .55, .7) * .22 * (.4 + shaft));
    }
    // rain on this side of the glass when it rains over the nearest part of the room (the eye itself stands outside the grid)
    vec2 nearP = clamp(eye, vec2(.2 / aspect, .2), vec2(1. - .2 / aspect, .8));
    float here = 0.; for (int i = 0; i < 4; i++){ float a = 1.5708 * float(i); here += .25 * texture(uThermo, nearP + .08 * vec2(cos(a) / aspect, sin(a))).w; }
    float wind = texture(uVel, nearP).x * .02;
    vec2 rg = vec2((w.x + w.y * clamp(wind, -.4, .4)) * 70., w.y * 5. + time * 7.), rc = floor(rg), rf = fract(rg);
    float drop = step(.7, hash(rc)) * smoothstep(.1, 0., abs(rf.x - .2 - .6 * hash(rc + 7.))) * smoothstep(0., .3, rf.y) * smoothstep(1., .5, rf.y);
    c += drop * smoothstep(.03, .3, here) * .12 * vec3(.8, .86, .95);
    col = c / (1. + .25 * c);
    if (length(w) > .5 && round_ == 1) col = vec3(0);
  } else {                    // the ground under the rain: wet, rippled where it rains, lit by the flashes
    vec2 g = pa * 60.; vec2 id = floor(g); float ph = hash(id), rr = length(fract(g) - .5);
    float ring = sin(40. * rr - time * 9. - ph * 40.) * exp(-6. * rr) * smoothstep(0., .25, qr * 2. - ph * .6);
    float wet = clamp(qr * 3., 0., 1.), shade = 1. - .6 * smoothstep(0., .6, qc);
    col = mix(vec3(.30, .26, .20), vec3(.07, .08, .10), wet) * shade * (.8 + .4 * fbm(pa * 40.));
    col += ring * .12 * vec3(.6, .7, .8) + fl * vec3(.8, .85, 1.) * (.4 + .6 * wet + ring);
  }
  o = vec4(pow(max(col, 0.), vec3(.9)), 1.);
}`;

export class Storm {
  constructor(canvas, { nx = 384, ny = 160, probe = [96, 40] } = {}) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This page needs WebGL2.');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This GPU cannot render to float textures (EXT_color_buffer_float).');
    this.nx = nx; this.ny = ny; this.pw = probe[0]; this.ph = probe[1]; this.time = 0; this.zapNow = 0;
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.prog = {}; for (const [k, fs] of Object.entries({ PHYS, DIV, JAC, GRAD, PROBE, DRAW })) this.prog[k] = this.program(fs);
    const tex = (w, h, f = gl.RGBA16F, filter = gl.LINEAR) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h);
      for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
      return t; };
    const fbo = (...ts) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return f; };
    const state = () => { const vel = tex(nx, ny), thermo = tex(nx, ny); return { vel, thermo, both: fbo(vel, thermo), velOnly: fbo(vel) }; };
    this.a = state(); this.b = state();
    const pr = () => { const t = tex(nx, ny, gl.R16F, gl.NEAREST); return { t, f: fbo(t) }; };
    this.p0 = pr(); this.p1 = pr(); this.div = pr();
    const pt = tex(this.pw, this.ph, gl.RGBA32F, gl.NEAREST); this.probeFbo = fbo(pt); this.probe = new Float32Array(this.pw * this.ph * 4);
    this.zapTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.zapTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.pw, this.ph, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(this.pw * this.ph));
    for (const a of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, a, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // start from clear air: background vapour, nothing else
    gl.clearColor(0, P.qv0, 0, 0);
    for (const s of [this.a, this.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, s.both); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
  }
  program(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  run(pr, target, w, h, textures, set) {
    const gl = this.gl; gl.useProgram(pr.p); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
    let i = 0; for (const [n, t] of Object.entries(textures)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pr.u[n], i++); }
    if (pr.u.texel) gl.uniform2f(pr.u.texel, 1 / this.nx, 1 / this.ny);
    set?.(pr.u);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // people: [{ x, y (0..1 across the grid), energy 0..1, turb 0..1, wx, wy }]
  step(dt, people) {
    const gl = this.gl, { nx, ny } = this; dt = Math.min(dt, 1 / 20); this.time += dt;
    const n = Math.min(people.length, MAXP), A = new Float32Array(MAXP * 4), B = new Float32Array(MAXP * 4);
    for (let i = 0; i < n; i++) { const q = people[i]; A.set([q.x, q.y, q.energy, q.turb || 0], i * 4); B.set([q.wx || 0, q.wy || 0, 0, 0], i * 4); }
    this.run(this.prog.PHYS, this.b.both, nx, ny, { uVel: this.a.vel, uThermo: this.a.thermo, uZap: this.zapTex }, u => {
      gl.uniform1f(u.dt, dt); gl.uniform1f(u.time, this.time); gl.uniform1f(u.zap, this.zapNow); gl.uniform1i(u.nP, n);
      gl.uniform4fv(u.pA, A); gl.uniform4fv(u.pB, B);
      for (const k in P) if (u[k]) gl.uniform1f(u[k], P[k]);
    });
    this.zapNow = 0;
    [this.a, this.b] = [this.b, this.a];
    this.run(this.prog.DIV, this.div.f, nx, ny, { uVel: this.a.vel }, u => gl.uniform1f(u.kDiv, P.kDiv));
    for (let i = 0; i < P.jacobi; i++) { this.run(this.prog.JAC, this.p1.f, nx, ny, { uP: this.p0.t, uDiv: this.div.t }); [this.p0, this.p1] = [this.p1, this.p0]; }
    this.run(this.prog.GRAD, this.b.velOnly, nx, ny, { uP: this.p0.t, uVel: this.a.vel });
    [this.a.vel, this.b.vel] = [this.b.vel, this.a.vel]; [this.a.velOnly, this.b.velOnly] = [this.b.velOnly, this.a.velOnly];
    for (const s of [this.a, this.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, s.both); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.vel, 0); }
  }
  // charge, rain, wind speed, cloud water on the coarse grid (pw x ph, 4 floats per cell); reads back from the GPU
  readProbe() {
    const gl = this.gl; this.run(this.prog.PROBE, this.probeFbo, this.pw, this.ph, { uVel: this.a.vel, uThermo: this.a.thermo });
    gl.readPixels(0, 0, this.pw, this.ph, gl.RGBA, gl.FLOAT, this.probe); return this.probe;
  }
  // mask: Uint8Array pw*ph, 255 = fully neutralised on the next step
  discharge(mask) {
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.zapTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.pw, this.ph, gl.RED, gl.UNSIGNED_BYTE, mask); this.zapNow = 1;
  }
  draw(w, h, { mode = 0, round = false, centre = [.5, .5], zoom = 1, cover = 0, flashes = [], eye = [.5, .5], face = 0, swirl = [.5, .5, 0] } = {}) {
    const gl = this.gl; const F = new Float32Array(16); flashes.slice(0, 4).forEach((f, i) => F.set([f.x, f.y, f.v, 0], i * 4));
    this.run(this.prog.DRAW, null, w, h, { uVel: this.a.vel, uThermo: this.a.thermo }, u => {
      gl.uniform2f(u.centre, centre[0], centre[1]); gl.uniform2f(u.res, w, h); gl.uniform1f(u.time, this.time); gl.uniform1f(u.zoom, zoom);
      gl.uniform1f(u.cover, cover); gl.uniform4f(u.swirl, swirl[0], swirl[1], swirl[2], cover); if (u.eye) gl.uniform2f(u.eye, eye[0], eye[1]); if (u.face) gl.uniform1f(u.face, face); gl.uniform1f(u.aspect, this.nx / this.ny); gl.uniform1i(u.mode, mode); gl.uniform1i(u.round_, round ? 1 : 0); gl.uniform4fv(u.flash, F);
    });
  }
}
