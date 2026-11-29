// WebGL2 renderer for the static set and the fire.
//
// Pass 1  background   albedo x (ambient + 5 flickering point lights) with normals derived from a baked
//                      height map plus per-material procedural micro-detail, filmic tone curve.
// Pass 2  back flames  domain-warped fbm flame field with tongues, blackbody-ish colour ramp, additive.
// Pass 3  burning logs albedo lit from behind + pulsing ember emission, premultiplied alpha.
// Pass 4  front flames lower, fainter tongues licking over the logs, additive.

import { G, Layout } from "@/engine/layout";
import { FireLight } from "@/engine/fireLight";
import type { BackgroundBake, LogBake } from "./textures";

const VERT = `#version 300 es
in vec2 aPos;           // unit-space quad corner
uniform vec2 uCanvas;   // device px
uniform float uScale;   // px per unit
out vec2 vUnit;
out vec2 vUV;
void main(){
  vUnit = aPos;
  vec2 px = uCanvas*0.5 + aPos*uScale;
  vUV = px / uCanvas;
  vec2 clip = vec2(px.x/uCanvas.x*2.0-1.0, 1.0 - px.y/uCanvas.y*2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const COMMON = `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p);
  vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y);
}
float fbm(vec2 p){
  float s=0.0, a=0.5;
  for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; }
  return s;
}
float fbm3(vec2 p){
  float s=0.0, a=0.5;
  for(int i=0;i<3;i++){ s+=a*vnoise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; }
  return s;
}
vec3 tonemap(vec3 c){
  c = c/(1.0+c*0.55);
  return pow(clamp(c*1.25,0.0,1.0), vec3(1.0/2.2));
}
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
`;

const BG_FRAG = `#version 300 es
precision highp float;
in vec2 vUnit; in vec2 vUV;
uniform sampler2D uAlb;
uniform sampler2D uMat;
uniform vec2 uMatSize;
uniform float uTime;
uniform vec4 uLightPos[5];   // xyz, radius
uniform vec3 uLightCol[5];
uniform vec3 uAmbient;
out vec4 frag;
${COMMON}
void main(){
  vec2 P = vUnit;
  vec3 alb = toLin(texture(uAlb, vUV).rgb);
  vec3 m = texture(uMat, vUV).rgb;
  float id = floor(texelFetch(uMat, ivec2(vUV*uMatSize), 0).g*255.0/28.0 + 0.5);
  float ao = m.b;
  float H = m.r;

  // per-material micro detail (height + albedo variation)
  float dh = 0.0; float spec = 0.0; vec3 N0 = vec3(0.0,0.0,1.0); float z = 0.0;
  if (id < 0.5) {            // plaster
    dh = fbm3(P*0.05)*0.10 + vnoise(P*0.3)*0.012;
    alb *= 0.85 + 0.3*fbm3(P*0.02);
  } else if (id < 1.5) {     // stone
    dh = fbm(P*0.1)*0.16 + vnoise(P*0.35)*0.025;
    alb *= 0.82 + 0.36*fbm3(P*0.07 + 3.0);
    spec = 0.08;
  } else if (id < 2.5) {     // stone, horizontal (hearth top)
    dh = fbm(P*vec2(0.06,0.2))*0.10 + vnoise(P*0.4)*0.02;
    alb *= 0.85 + 0.3*fbm3(P*0.06);
    N0 = normalize(vec3(0.0,-1.0,0.45)); z = mix(0.0, 100.0, clamp((P.y-296.0)/42.0,0.0,1.0)); spec = 0.25;
  } else if (id < 3.5) {     // wood (mantel face)
    dh = fbm(vec2(P.x*0.008, P.y*0.35))*0.14;
    alb *= 0.85 + 0.3*fbm3(vec2(P.x*0.004, P.y*0.12));
    z = 70.0; spec = 0.06;
  } else if (id < 4.5) {     // wood, horizontal (floor, mantel top)
    dh = fbm(vec2(P.x*0.25, P.y*0.012))*0.10;
    N0 = normalize(vec3(0.0,-1.0,0.5));
    z = P.y > 395.0 ? 100.0 + (P.y-400.0)*2.2 : 40.0; spec = 0.18;
  } else if (id < 5.5) {     // firebrick
    dh = vnoise(P*0.3)*0.04 + fbm3(P*0.1)*0.05;
    z = -140.0;
    if (abs(P.x) > ${G.back.x1.toFixed(1)}) z = mix(0.0, -140.0, clamp((${G.opening.x1.toFixed(1)}-abs(P.x))/${(G.opening.x1 - G.back.x1).toFixed(1)},0.0,1.0));
  } else if (id < 6.5) {     // ash floor in firebox
    dh = vnoise(P*0.35)*0.05;
    N0 = normalize(vec3(0.0,-1.0,0.35)); z = mix(-140.0, 0.0, clamp((P.y-262.0)/38.0,0.0,1.0));
  } else if (id < 7.5) {     // end grain
    dh = vnoise(P*0.35)*0.03; z = 40.0; spec = 0.03;
  } else {                   // iron
    spec = 0.4;
  }
  float Hd = H + dh;
  // height -> normal via screen derivatives; 1.0 height = 26 units of relief
  float dHx = dFdx(Hd) / max(abs(dFdx(P.x)), 1e-4);
  float dHy = dFdy(Hd) / (dFdy(P.y) == 0.0 ? 1e-4 : dFdy(P.y));
  vec3 N = normalize(N0 + vec3(-dHx*26.0, -dHy*26.0, 0.0));
  vec3 pos = vec3(P, z + Hd*26.0);

  vec3 light = uAmbient * (0.6 + 0.4*ao);
  // above the mantel the beam shades the wall from the fire
  float mantelShade = P.y < ${G.mantel.top.toFixed(1)} ? mix(0.55, 0.3, clamp((${G.mantel.top.toFixed(1)}-P.y)/500.0,0.0,1.0)) : 1.0;
  vec3 V = vec3(0.0,0.0,1.0);
  for (int i=0;i<5;i++){
    vec3 Lv = uLightPos[i].xyz - pos;
    float d2 = dot(Lv,Lv);
    vec3 L = Lv*inversesqrt(d2);
    float r = uLightPos[i].w;
    float att = 1.0/(1.0 + d2/(r*r));
    float wrap = clamp((dot(N,L)+0.3)/1.3, 0.0, 1.0);
    float sh = i < 4 ? mantelShade : 1.0;
    vec3 Hh = normalize(L+V);
    float s = pow(max(dot(N,Hh),0.0), 24.0)*spec;
    light += uLightCol[i] * att * sh * (wrap*ao + s);
  }
  vec3 col = alb*light;
  frag = vec4(tonemap(col), 1.0);
}`;

const FIRE_FRAG = `#version 300 es
precision highp float;
in vec2 vUnit; in vec2 vUV;
uniform float uTime;
uniform float uHeat;      // flicker * heat
uniform float uFront;     // 0 back pass, 1 front pass
uniform float uMagic; uniform vec3 uMagicCol;
uniform float uDown;      // downdraft
uniform vec3 uDye;
out vec4 frag;
${COMMON}
vec3 ramp(float d){
  vec3 c = vec3(0.0);
  c = mix(c, vec3(0.45,0.03,0.005), smoothstep(0.02,0.3,d));
  c = mix(c, vec3(1.0,0.26,0.03), smoothstep(0.22,0.55,d));
  c = mix(c, vec3(1.0,0.6,0.15), smoothstep(0.5,0.8,d));
  c = mix(c, vec3(1.0,0.92,0.7), smoothstep(0.78,1.12,d));
  return c;
}
void main(){
  float t = uTime;
  float baseY = ${(G.logs.bottom - 18).toFixed(1)};
  vec2 p = vec2(vUnit.x - ${G.logs.cx.toFixed(1)}, baseY - vUnit.y); // y = height above base (up +)

  // downdraft squashes and shoves flames sideways
  p.y *= 1.0 + uDown*0.8;
  p.x -= uDown*sin(t*3.0)*30.0*clamp(p.y/120.0,0.0,1.0);

  vec2 q = p*0.0065;
  vec2 w = vec2(fbm3(q*1.4 + vec2(0.0,-t*1.1)), fbm3(q*1.4 + vec2(5.2,-t*1.1+1.7)));
  vec2 pw = p + (w-0.5)*vec2(80.0,55.0)*(0.35 + clamp(p.y/220.0,0.0,1.6));
  float n = fbm(pw*vec2(0.013,0.0085) + vec2(0.0,-t*2.2));
  float n2 = fbm3(pw*vec2(0.03,0.02) + vec2(3.1,-t*3.4));

  float env = 0.0;
  float front = uFront;
  for (int i=0;i<9;i++){
    float fi = float(i);
    float c = fi-4.0;
    float xi = c*44.0 + sin(t*0.6+fi*1.9)*14.0 + (front>0.5 ? 18.0 : 0.0);
    float hn = vnoise(vec2(fi*3.1, t*(1.1+fi*0.07)));
    float Hi = (150.0 + 250.0*hn) * (1.0 - abs(c)/6.0) * (0.75 + 0.35*uHeat);
    Hi *= front>0.5 ? 0.42 : 1.0;
    float wi = 36.0 + 14.0*sin(fi*2.3);
    float yy = pw.y + (front>0.5 ? 40.0 : 0.0);
    float dy = yy / Hi;
    float narrow = 1.0 - clamp(dy,0.0,1.0)*0.8;
    float dx = (pw.x - xi)/(wi*narrow);
    env = max(env, exp(-dx*dx*1.5) * (1.0 - smoothstep(0.25, 1.05, dy)) * smoothstep(-0.35, 0.02, dy));
  }
  float d = env*(0.55 + n*1.05) + (n2-0.5)*0.18*env;
  d *= mix(1.0, 0.8, front);
  // wide base glow from the ember bed
  float hearthGlow = exp(-pow(p.x/230.0,2.0)) * exp(-max(p.y+10.0,0.0)/38.0) * 0.45;
  d = max(d, hearthGlow*(0.8+0.4*n));
  d *= 0.85 + 0.25*uHeat;

  vec3 col = ramp(d);
  // magic recolour (Floo dust): keep the white-hot core, swap the hue
  float lum = dot(col, vec3(0.3,0.6,0.1));
  vec3 magic = mix(uMagicCol*lum*1.8, vec3(0.9,1.0,0.95)*lum, smoothstep(0.75,1.0,d));
  col = mix(col, magic, uMagic);
  col += uDye * smoothstep(0.15,0.6,d) * (1.0-smoothstep(0.7,1.0,d)) * 0.8;

  // soft halo (fake bloom) around the flame body
  vec2 hp = vec2(p.x/300.0, (p.y-110.0)/260.0);
  float halo = exp(-dot(hp,hp)*2.2) * 0.12 * uHeat * (1.0-front);
  vec3 haloCol = mix(vec3(1.0,0.42,0.1), uMagicCol, uMagic);
  col += haloCol*halo;

  float a = mix(1.0, 0.6, front) * (front > 0.5 ? smoothstep(222.0, 196.0, vUnit.y) : 1.0);
  frag = vec4(col*a, 0.0);
}`;

const LOG_FRAG = `#version 300 es
precision highp float;
in vec2 vUnit; in vec2 vUV;
uniform sampler2D uLogA;
uniform sampler2D uLogE;
uniform float uTime;
uniform float uHeat;
uniform vec3 uFireCol;
uniform vec3 uAmbient;
out vec4 frag;
${COMMON}
void main(){
  vec4 a = texture(uLogA, vUV);           // premultiplied
  vec3 e = texture(uLogE, vUV).rgb;
  if (a.a < 0.003 && e.r < 0.01) discard;
  vec2 P = vUnit;
  float t = uTime;
  vec3 alb = toLin(a.rgb / max(a.a, 1e-3)) * (0.75 + 0.5*fbm3(P*0.12));
  // embers breathe: slow large-scale pulse + finer crawl, phase-offset by the baked seed
  float pulse = 0.45 + 0.55*fbm3(P*0.035 + vec2(e.g*7.0, -t*0.35));
  pulse *= 0.75 + 0.25*sin(t*1.7 + e.g*40.0);
  float crawl = vnoise(P*0.25 + vec2(t*0.6, e.g*13.0));
  float emi = e.r * pulse * (0.7 + 0.5*crawl) * (0.75 + 0.35*uHeat);
  vec3 ember = mix(vec3(0.55,0.03,0.0), vec3(1.0,0.38,0.06), smoothstep(0.2,0.75,emi));
  ember = mix(ember, vec3(1.0,0.75,0.4), smoothstep(0.75,1.1,emi));
  vec3 lit = alb*(uAmbient*2.0 + uFireCol*0.22*uHeat) + alb*uFireCol*e.b*2.4*uHeat;
  vec3 col = lit + ember*emi*2.2;
  vec3 outc = tonemap(col);
  float alpha = max(a.a, clamp(emi*1.5, 0.0, 1.0)*step(0.01,e.r));
  frag = vec4(outc*alpha, alpha);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error("Shader compile failed: " + log);
  }
  return s;
}
function program(gl: WebGL2RenderingContext, fs: string) {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, "aPos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Link failed: " + gl.getProgramInfoLog(p));
  const uni = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    u: (name: string) => {
      if (!uni.has(name)) uni.set(name, gl.getUniformLocation(p, name));
      return uni.get(name)!;
    },
  };
}

export class FireShaderCanvas {
  gl: WebGL2RenderingContext;
  private bg; private fire; private logs;
  private quad: WebGLBuffer;
  private tex: Record<string, WebGLTexture> = {};
  private matSize = [1, 1];
  private ready = false;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.bg = program(gl, BG_FRAG);
    this.fire = program(gl, FIRE_FRAG);
    this.logs = program(gl, LOG_FRAG);
    this.quad = gl.createBuffer()!;
    for (const k of ["alb", "mat", "logA", "logE"]) this.tex[k] = gl.createTexture()!;
  }

  private upload(name: string, src: HTMLCanvasElement, premultiply: boolean) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setTextures(bg: BackgroundBake, logs: LogBake) {
    this.upload("alb", bg.albedo, false);
    this.upload("mat", bg.material, false);
    this.upload("logA", logs.albedo, true);
    this.upload("logE", logs.emissive, false);
    this.matSize = [bg.material.width, bg.material.height];
    this.ready = true;
  }

  private drawRect(L: Layout, x0: number, y0: number, x1: number, y1: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private common(prog: { u: (n: string) => WebGLUniformLocation | null }, L: Layout, t: number) {
    const gl = this.gl;
    gl.uniform2f(prog.u("uCanvas"), L.w, L.h);
    gl.uniform1f(prog.u("uScale"), L.s);
    gl.uniform1f(prog.u("uTime"), t);
  }

  render(L: Layout, F: FireLight) {
    if (!this.ready) return;
    const gl = this.gl;
    gl.viewport(0, 0, L.w, L.h);
    gl.disable(gl.DEPTH_TEST);
    const t = F.t;
    const flame = F.color();
    const amb = [0.03, 0.034, 0.048];

    // --- background
    gl.disable(gl.BLEND);
    gl.useProgram(this.bg.p);
    this.common(this.bg, L, t);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.alb);
    gl.uniform1i(this.bg.u("uAlb"), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex.mat);
    gl.uniform1i(this.bg.u("uMat"), 1);
    gl.uniform2f(this.bg.u("uMatSize"), this.matSize[0], this.matSize[1]);
    const lp = new Float32Array(20), lc = new Float32Array(15);
    F.lights.forEach((l, i) => {
      lp.set([l.x, l.y, l.z, l.radius], i * 4);
      lc.set([l.r, l.g, l.b], i * 3);
    });
    gl.uniform4fv(this.bg.u("uLightPos"), lp);
    gl.uniform3fv(this.bg.u("uLightCol"), lc);
    gl.uniform3f(this.bg.u("uAmbient"), amb[0], amb[1], amb[2]);
    this.drawRect(L, L.left - 2, L.top - 2, L.right + 2, L.bottom + 2);

    // --- flames (additive), restricted to the opening and a halo margin
    const o = G.opening;
    const fireUniforms = (front: number) => {
      gl.useProgram(this.fire.p);
      this.common(this.fire, L, t);
      gl.uniform1f(this.fire.u("uHeat"), F.heat * F.flicker);
      gl.uniform1f(this.fire.u("uFront"), front);
      gl.uniform1f(this.fire.u("uMagic"), F.magic);
      const mc = F.magicHue < 0.5 ? [0.15, 1.0, 0.45] : [0.65, 0.3, 1.0];
      gl.uniform3f(this.fire.u("uMagicCol"), mc[0], mc[1], mc[2]);
      gl.uniform1f(this.fire.u("uDown"), F.downdraft);
      gl.uniform3f(this.fire.u("uDye"), F.dye.r, F.dye.g, F.dye.b);
    };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    fireUniforms(0);
    gl.enable(gl.SCISSOR_TEST);
    // clip flames to the firebox opening (they must not draw over the lintel)
    const sx0 = Math.floor(L.X(o.x0)), sx1 = Math.ceil(L.X(o.x1));
    const sy0 = Math.floor(L.Y(o.top)), sy1 = Math.ceil(L.Y(o.bottom + 6));
    gl.scissor(sx0, L.h - sy1, sx1 - sx0, sy1 - sy0);
    this.drawRect(L, o.x0, o.top, o.x1, o.bottom + 6);

    // --- logs (premultiplied alpha over)
    gl.disable(gl.SCISSOR_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.logs.p);
    this.common(this.logs, L, t);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.logA);
    gl.uniform1i(this.logs.u("uLogA"), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex.logE);
    gl.uniform1i(this.logs.u("uLogE"), 1);
    gl.uniform1f(this.logs.u("uHeat"), F.heat * F.flicker);
    gl.uniform3f(this.logs.u("uFireCol"), flame.r, flame.g, flame.b);
    gl.uniform3f(this.logs.u("uAmbient"), amb[0], amb[1], amb[2]);
    this.drawRect(L, -260, 150, 260, 312);

    // --- front tongues
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    fireUniforms(1);
    this.drawRect(L, o.x0, 40, o.x1, 222);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  dispose() {
    const gl = this.gl;
    Object.values(this.tex).forEach((t) => gl.deleteTexture(t));
    gl.deleteBuffer(this.quad);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
