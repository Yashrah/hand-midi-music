// Orchestrator room views: one WebGL shader drawn full-window for each NODE surface. 'ceiling' is the
// 32:13 LED above the conductor — each stem is an aurora radiating from the centre at its bearing.
// 'circle1' / 'circle2' are the round wall LEDs — concentric rings, one per stem, with a central pupil
// that follows the conductor's arms. All light on black. Deterministic: every moment of the picture is
// a function of (view, t, dt); nothing in here reads a clock, so frames can also be rendered offline.

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a,0.,1.); }`;
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uT, uYaw, uOn, uLift, uSpread, uCaught, uTutti, uRot, uMirror, uSelB;
uniform int uMode, uN, uSel;
uniform vec4 uStem[8];   // bearing rad, hue, level, brightness
uniform float uEnv[8];

vec3 hsl(float h, float s, float l){
  h = fract(h/360.); vec3 r = clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);
  return l + s*(r-.5)*(1.-abs(2.*l-1.));
}
float wrap(float d){ return mod(d+3.14159265,6.2831853)-3.14159265; }
float band(float x, float w){ return exp(-x*x/(2.*w*w)); }
float hash(float n){ return fract(sin(n)*43758.5453); }
float vnoise(vec2 q){
  vec2 i=floor(q), f=fract(q); f=f*f*(3.-2.*f);
  float a=hash(i.x+i.y*57.),b=hash(i.x+1.+i.y*57.),c=hash(i.x+(i.y+1.)*57.),d=hash(i.x+1.+(i.y+1.)*57.);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float fbm(vec2 q){ return vnoise(q)*.55+vnoise(q*2.13+7.3)*.3+vnoise(q*4.31+13.7)*.15; }

void main(){
  vec2 p = (gl_FragCoord.xy - .5*uRes)/uRes.y;           // y-up, units of the surface height
  p.x *= uMirror < .5 ? 1. : -1.;
  float r = length(p), al = atan(p.y, p.x);               // pixel polar, ccw from east
  vec3 col = vec3(0.);
  float R = min(uRes.x, uRes.y)*.5/uRes.y;                // inscribed circle radius, in height units

  if (uMode == 0) { // ---- ceiling: rays around the conductor ----
    // the ceiling is a long ellipse: radius is measured in a room-shaped metric (x squeezed) while
    // bearings stay true to the room. lv=1 reaches the frame edge everywhere.
    float em = mix(1., uRes.x/uRes.y, .7);
    float r = length(vec2(p.x/em, p.y));
    for (int i=0;i<8;i++){
      if (i>=uN) break;
      float b=uStem[i].x, hue=uStem[i].y, lv=uStem[i].z, br=uStem[i].w, env=uEnv[i];
      float th = 1.5707963 - (b + uRot);                  // bearing 0 points up; degrees clockwise
      float d = wrap(al-th);
      float w = (18. + 30.*br)*0.0174533;
      float shape = band(d, w);
      float reach = .06 + .8*lv;
      // flowing streaks: fbm across the petal's angle, domain-warped along the radius, drifting outward
      float warp = fbm(vec2(r*7., d*26.+float(i)*3.)) - .5;
      float streak = smoothstep(.3,.82,fbm(vec2(d*38.+warp*3., r*11.-uT*(1.5+7.*env))));
      float prof = smoothstep(.02,.09,r)*exp(-max(0.,r-reach)*3.)*smoothstep(reach+.12, reach*.3, r);
      float I = lv*(.35+.65*env)*shape*prof*(.4+.6*streak);
      // ember: the faint hearth that shows where a sleeping stem lives
      vec2 ep = .11*vec2(cos(th)*em,sin(th));
      float sel = i==uSel ? (.25+.75*uCaught) : 0.;
      float ember = exp(-dot(p-ep,p-ep)*9000.)*(.05+.10*env+.3*sel);
      col += hsl(hue,.85,.55)*(I*2.2) + hsl(hue,.6,.6)*ember;
      col += hsl(hue,.3,.75)*shape*prof*lv*env*.5;        // pale core
    }
    // the conductor: a white beam out toward their facing, and a soft arc as wide as their spread
    float ty = 1.5707963 - (uYaw + uRot), dy = wrap(al-ty);
    float blen = uOn>.5 ? .05+.33*uLift : .07;
    col += vec3(1.)*band(dy,.012)*smoothstep(blen+.02,blen*.5,r)*(.25+.75*uOn);
    float ar = .05+.26*uLift;
    col += vec3(.9)*band(r-ar,.01)*smoothstep(uSpread*1.6+.05,uSpread*1.2,abs(dy))*.16*uOn;
    if (uSel>=0){ // the selected ember answers back
      float th = 1.5707963-(uSelB+uRot); vec2 ep=.11*vec2(cos(th)*em,sin(th));
      col += vec3(1.)*exp(-dot(p-ep,p-ep)*14000.)*(.15+.5*uCaught);
    }
    float tr=(1.-uTutti)*1.15;                            // tutti shockwave
    col += vec3(1.)*band(r-tr,.02)*uTutti*.8;
  } else {          // ---- circles: iris of concentric rings ----
    if (r > R) { gl_FragColor = vec4(0.,0.,0.,1.); return; }
    float dir = uMode==1 ? 1. : -1.;
    for (int i=0;i<8;i++){
      if (i>=uN) break;
      float b=uStem[i].x, hue=uStem[i].y, lv=uStem[i].z, br=uStem[i].w, env=uEnv[i];
      int k = uMode==1 ? i : uN-1-i;
      float rk = R*(.30 + .62*(float(k)+.5)/float(uN));
      rk += (0.006+0.045*env*br)*R*sin(al*(5.+float(i)*2.) + dir*uT*(.4+2.2*env) + float(i)*9.);
      float thick = (.004+.028*lv)*R;
      float ring = band(r-rk, thick) + .35*band(r-rk, thick*3.5);
      float dSpot = wrap(al - (1.5707963 - (b - uYaw + uRot)));
      float spot = .55+.45*exp(-dSpot*dSpot/(.9*.9));
      vec3 c = hsl(hue,.8,.5+.18*env)*ring*(.18+.82*env)*(.25+2.2*lv)*spot;
      if (i==uSel) c += vec3(1.)*band(abs(r-rk)-thick,.004)*(.3+.6*uCaught);
      col += mix(c, vec3(dot(c,vec3(.33))+1.2), uTutti*.85);
    }
    // pupil: the conductor's arms, breathing at the centre
    float pr = R*(.05+.16*uLift);
    col += vec3(1.)*smoothstep(pr, pr*.55, r)*(.12+.5*uOn) + vec3(1.)*band(r-pr,.01)*.5*uOn;
    col += vec3(1.)*uTutti*.5;
    col *= smoothstep(R, R-.015, r);                      // soft edge against the black bezel
  }
  col = 1.-exp(-col*1.4);                                 // soft shoulder, no hard clipping
  gl_FragColor = vec4(col,1.);
}`;

export function createRoomView(canvas, { surface = 'ceiling', rot = 0, mirror = false, res = 1 } = {}) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL unavailable');
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(['uRes', 'uT', 'uYaw', 'uOn', 'uLift', 'uSpread', 'uCaught', 'uTutti', 'uRot', 'uMirror', 'uMode', 'uN', 'uSel', 'uSelB', 'uStem', 'uEnv']
    .map(n => [n, gl.getUniformLocation(prog, n === 'uStem' ? 'uStem[0]' : n === 'uEnv' ? 'uEnv[0]' : n)]));
  const stem = new Float32Array(32), env = new Float32Array(8);
  const mode = surface === 'ceiling' ? 0 : surface === 'circle2' ? 2 : 1;
  const D2R = Math.PI / 180;

  return {
    resize() {
      const d = Math.min(2, window.devicePixelRatio || 1) * res;
      const w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    },
    draw(view, t, dt) {
      this.resize();
      const n = Math.min(8, view?.stems?.length || 0);
      stem.fill(0); env.fill(0);
      for (let i = 0; i < n; i++) { const s = view.stems[i];
        stem.set([s.bearing * D2R, s.hue, s.lv ?? 0, s.br ?? 0.6], i * 4); env[i] = s.env ?? 0; }
      gl.uniform4fv(U.uStem, stem); gl.uniform1fv(U.uEnv, env);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uT, t); gl.uniform1f(U.uYaw, (view?.yaw ?? 0) * D2R);
      gl.uniform1f(U.uOn, view?.on ? 1 : 0); gl.uniform1f(U.uLift, view?.lift ?? 0);
      gl.uniform1f(U.uSpread, view?.spread ?? 0); gl.uniform1f(U.uCaught, view?.caught ? 1 : 0);
      gl.uniform1f(U.uTutti, view?.tutti ?? 0); gl.uniform1f(U.uRot, rot * D2R);
      gl.uniform1f(U.uMirror, mirror ? 1 : 0);
      gl.uniform1i(U.uMode, mode); gl.uniform1i(U.uN, n); gl.uniform1i(U.uSel, view?.sel ?? -1);
      gl.uniform1f(U.uSelB, (view?.sel >= 0 ? view.stems[view.sel].bearing : 0) * D2R);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
