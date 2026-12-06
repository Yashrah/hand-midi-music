// The storm on the GPU: a 2-D layer of air seen from below, on a coarse grid (default 384 x 160), upscaled when drawn.
// Fluid solver after Jos Stam, "Stable Fluids" (SIGGRAPH 1999): semi-Lagrangian advection + Jacobi pressure projection.
// Everything else (cloud, rain, charge) is written for this project; README.md says what is physical and what is not.
export const P = {             // every constant of the model; units are grid cells and seconds unless noted
  heat: 1.1, moist: 0.9,       // a moving person: heating and moistening per second at full energy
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
uniform vec4 flash[4]; out vec4 o;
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
    float detail = fbm(pa * 14. + vec2(time * .05, 0.)) ;
    float tau = max(0., qc * (.12 + 2.6 * detail * detail) + .6 * qr) * 2.6;
    float tr = exp(-tau);
    vec3 sky = mix(vec3(.20, .45, .80), vec3(.05, .07, .12), cover) * (1. - .25 * length(q));
    vec3 cloud = mix(vec3(.96, .97, 1.), mix(vec3(.42, .45, .52), vec3(.13, .14, .19), cover), smoothstep(.4, 3.6, tau));
    cloud = mix(cloud, cloud * vec3(.55, .6, .75), cover * .6);
    col = mix(sky, cloud, 1. - tr);
    col += fl * vec3(.75, .8, 1.) * (.25 + 1.2 * (1. - tr));
    // rain coming down at the viewer: short-lived drops, more of them where it rains harder
    vec2 g = pa * 150. + wob * 3.; float t = floor(time * 14.);
    float drop = step(1. - min(.35, qr * 1.1), hash(floor(g) + t * 3.1)) * smoothstep(.02, .12, qr) * smoothstep(.3, .05, length(fract(g) - .5 - .2 * (vec2(hash(floor(g) + 5.), hash(floor(g) + 9.)) - .5)));
    col += drop * vec3(.5, .6, .75) * (.35 + fl);
  } else if (mode == 1) {     // radar: rain rate in colour, charge as red/blue tint, wind as streaks
    float r = clamp(qr * 2.2, 0., 1.);
    col = vec3(.01, .03, .03) + smoothstep(.02, .2, qc) * vec3(0., .12, .08);
    col = mix(col, vec3(.1, .8, .2), smoothstep(.03, .3, r)); col = mix(col, vec3(1., .9, .1), smoothstep(.3, .6, r)); col = mix(col, vec3(1., .15, .1), smoothstep(.6, .95, r));
    col += vec3(max(v.w, 0.), 0., max(-v.w, 0.)) * .5;
    vec2 gg = p / texel / 6.; col += .08 * step(.94, max(fract(gg.x), fract(gg.y)));
    float ang = atan(q.y, q.x * res.x / res.y), sweep = fract((ang / 6.2832) - time * .25);
    col += vec3(.1, .5, .2) * pow(sweep, 12.) + fl * vec3(1.);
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
  draw(w, h, { mode = 0, round = false, centre = [.5, .5], zoom = 1, cover = 0, flashes = [] } = {}) {
    const gl = this.gl; const F = new Float32Array(16); flashes.slice(0, 4).forEach((f, i) => F.set([f.x, f.y, f.v, 0], i * 4));
    this.run(this.prog.DRAW, null, w, h, { uVel: this.a.vel, uThermo: this.a.thermo }, u => {
      gl.uniform2f(u.centre, centre[0], centre[1]); gl.uniform2f(u.res, w, h); gl.uniform1f(u.time, this.time); gl.uniform1f(u.zoom, zoom);
      gl.uniform1f(u.cover, cover); gl.uniform1f(u.aspect, this.nx / this.ny); gl.uniform1i(u.mode, mode); gl.uniform1i(u.round_, round ? 1 : 0); gl.uniform4fv(u.flash, F);
    });
  }
}
