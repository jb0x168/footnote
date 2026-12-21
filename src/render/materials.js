// All materials write three buffers: [specular and unscattered light, skin irradiance, sqrt albedo].
import * as THREE from 'three';
import { CUT } from './pipeline.js';

const NOISE = `
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return vn(p) * .5 + vn(p * 2.03 + 7.1) * .27 + vn(p * 4.1 + 3.7) * .15 + vn(p * 8.3) * .08; }
float ign2(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float ridge(float x, float w){ return exp(-x * x / (w * w)); }
float gauss(float x, float c, float w){ float d = (x - c) / w; return exp(-d * d); }
`;

const AO_FRAG = `
  float ambientOcclusion = texture2D(tAO, gl_FragCoord.xy / uRes).r;
  reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(ambientOcclusion, material.diffuseContribution);
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), ambientOcclusion, material.clearcoatRoughness);
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect *= ambientOcclusion;
  #endif
  reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), ambientOcclusion, material.roughness);
`;

/** Patch a physical material for the pipeline. `o` supplies extra uniforms and GLSL hooks. */
export function mrt(mat, shared, o = {}) {
  mat.userData.uniforms = { ...shared, ...o.uniforms };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, mat.userData.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${o.vpars || ''}`).replace('#include <fog_vertex>', `#include <fog_vertex>\n${o.vmain || ''}`);
    let f = s.fragmentShader;
    const put = (chunk, code, where = 'after') => { if (code) f = f.replace(`#include <${chunk}>`, where === 'after' ? `#include <${chunk}>\n${code}` : where === 'before' ? `${code}\n#include <${chunk}>` : code); };
    f = `layout(location = 1) out highp vec4 gIrr;\nlayout(location = 2) out highp vec4 gAlb;\n` + f;
    put('common', `uniform sampler2D tAO; uniform vec2 uRes; uniform float uFrame;\n${o.noise === false ? '' : NOISE}\n${o.pars || ''}`);
    put('map_fragment', o.color);
    put('roughnessmap_fragment', o.rough);
    put('metalnessmap_fragment', o.metal);
    put('normal_fragment_maps', o.normal);
    put('clearcoat_normal_fragment_maps', o.coatNormal);
    put('lights_physical_fragment', o.material);
    put('lights_fragment_end', o.lights);
    put('aomap_fragment', o.ao === false ? '' : AO_FRAG, 'replace');
    put('opaque_fragment', (o.scatter ? `
      vec3 sA = sqrt(max(diffuseColor.rgb * (1. - metalnessFactor), vec3(.0009)));
      float sc = ${o.scatter};
      gIrr = vec4(min(totalDiffuse / sA, vec3(64.)) * step(.02, sc), sc); gAlb = vec4(sA, 1.);
      vec3 keepDiff = totalDiffuse * step(.02, sc);
      gl_FragColor.rgb -= keepDiff;
      gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.));
    ` : 'gIrr = vec4(0.); gAlb = vec4(0.);') + (o.end || ''));
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => mat.type + (o.key || JSON.stringify([o.color, o.end, o.normal, o.rough, o.lights, o.pars]).length);
  return mat;
}

// ---- skin -------------------------------------------------------------------------------------
const SKIN_V = `
attribute vec4 aRest, aFoot, aToe, aSpot; attribute vec3 aRestN;
varying vec4 vRest, vFoot, vToe, vSpot; varying vec3 vRestN; varying vec2 vSk;`;
const SKIN_VM = 'vRest = aRest; vFoot = aFoot; vToe = aToe; vSpot = aSpot; vRestN = aRestN; vSk = uv;';

const SKIN_PARS = `
varying vec4 vRest, vFoot, vToe, vSpot; varying vec3 vRestN; varying vec2 vSk;
uniform sampler2D tRelief, tLightA, tLightB, tDarkA, tDarkB, tOldA, tOldB;
uniform vec3 mLight, mDark, mOld;
uniform float uSex, uAge, uMel, uWarm, uBlood, uOil, uPores, uFreckle, uMole, uBlotch, uScalp, uTransl;
uniform vec3 uLip, uBlush, uShadow, uHairTone; uniform vec4 uMake; uniform float uLiner;
struct FootSkin { vec4 a, b, c, d, e, f; vec3 ink; };
uniform vec4 fA[2], fB[2], fC[2], fD[2], fE[2], fF[2]; uniform vec3 fInk[2];
uniform float uCut;
vec3 G; float H; float gCav, gRough, gCoat, gScat, gFootSide, gWet;

vec3 toneOf(float m, float warm, float blood){
  vec3 a = vec3(2.77 * pow(m, 1.66), 2.91 * pow(m, 1.42), 2.94 * pow(m, 1.09));
  vec3 c = vec3(.735, .475, .345) * exp(-a);
  c *= mix(vec3(1.03, .97, 1.08), vec3(1., 1.015, .84), warm * .5 + .5);
  return c * exp(-vec3(.03, .34, .27) * (blood - .4) * (1. - m * .5));
}
// relief tile: xy slope, z height. scale = tiles per metre, amp = metres of relief
vec3 relief(vec3 p, vec3 w, float scale, float amp){
  vec3 x = texture2D(tRelief, p.zy * scale).xyz, y = texture2D(tRelief, p.xz * scale).xyz, z = texture2D(tRelief, p.xy * scale).xyz;
  vec3 sx = (x - vec3(.5, .5, 0.)), sy = (y - vec3(.5, .5, 0.)), sz = (z - vec3(.5, .5, 0.));
  float k = amp * scale * 292.;                         // slope units -> metres per metre
  G += k * (w.x * vec3(0., -sx.y, sx.x) + w.y * vec3(sy.x, 0., -sy.y) + w.z * vec3(sz.x, -sz.y, 0.));
  return vec3(w.x * x.z + w.y * y.z + w.z * z.z);
}
vec3 bend(vec3 N, vec3 vp, vec3 q){
  // millimetres keep the products of derivatives well inside float range
  vec3 dx = dFdx(vp) * 1000., dy = dFdy(vp) * 1000., r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1);
  float hx = (dot(G, dFdx(q)) + dFdx(H)) * 1000., hy = (dot(G, dFdy(q)) + dFdy(H)) * 1000.;
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  // keep procedural relief from turning normals past grazing
  float lim = abs(det) * 1.3 / max(length(g), 1e-9); g *= min(1., lim);
  vec3 r = abs(det) * N - g; float l = length(r);
  return l > 1e-7 ? r / l : N;
}
float smin(float a, float b, float k){ float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }

// ---- tattoo patterns, in foot space (metres) ; returns ink density
float petal(vec2 p, float n, float r0, float r1, float w){ float a = atan(p.y, p.x), r = length(p); float k = abs(fract(a * n / 6.2831853) - .5) * 2.; float edge = mix(r0, r1, pow(1. - k, .8)); return ridge(r - edge, w); }
float tattoo(int kind, vec3 p, float t, float id, float dors, float aH){
  float w = .00042, d = 0.;
  if (kind == 1) { for (int i = 0; i < 3; i++) { float c = aH + .012 + float(i) * .0065; d = max(d, 1. - smoothstep(i == 1 ? .0016 : .0006, i == 1 ? .0019 : .0008, abs(p.y - c))); } }
  else if (kind == 2) {
    float s = p.z * 46., x0 = .004 + sin(s) * .009 - .10 * (p.z - .13); float a = p.x - x0; d = ridge(a, .0008);
    float c = fract(s / 3.14159 + .5) - .5, sg = sign(cos(floor(s / 3.14159 + .5) * 3.14159)); vec2 q = vec2(a * sg - .0065, c * .034); q = mat2(.8, -.6, .6, .8) * q;
    d = max(d, (1. - smoothstep(.0, .0007, length(q * vec2(1., .45)) - .0028)) * step(-.001, a * sg)); d *= smoothstep(.045, .06, p.z) * smoothstep(.185, .17, p.z) * step(.2, dors);
  } else if (kind == 3 || kind == 4) {
    vec2 q = vec2(p.x + .004, p.z - .128); float r = length(q);
    d = max(ridge(r - .003, w), max(petal(q, 8., .0045, .011, w), max(petal(q, 16., .0115, .0165, w), ridge(r - .0185, w * .8))));
    d = max(d, petal(q, 12., .0195, .0265, w * 1.2)); float a = atan(q.y, q.x); vec2 b = vec2((fract(a * 12. / 6.2831853) - .5) * r * .5236, r - .0285); d = max(d, 1. - smoothstep(.0007, .001, length(b)));
    if (kind == 4) { // trailing henna up the instep and onto the toes
      vec2 v = vec2(p.x + .004 - .012 * sin(p.z * 70.), 0.); d = max(d, ridge(v.x, .0007) * smoothstep(.105, .095, p.z) * smoothstep(.03, .05, p.z));
      vec2 c = vec2(fract(p.x * 140.) - .5, fract(p.z * 140.) - .5); d = max(d, (1. - smoothstep(.16, .22, length(c))) * smoothstep(.103, .096, p.z) * smoothstep(.06, .07, p.z) * step(.35, vn(floor(vec3(p.x, 0., p.z) * 140.))) * smoothstep(.024, .019, abs(p.x + .004)));
      if (id > .5) d = max(d, max(ridge(t - .36, .02), max(ridge(t - .42, .012), (1. - smoothstep(.2, .3, abs(fract(t * 26.) - .5))) * step(.44, t) * step(t, .6) * step(.85, dors))));
    } d *= step(.05, dors);
  } else if (kind == 5) { vec2 g = p.xz * 330.; vec2 c = fract(g) - .5; float f = smoothstep(.20, .06, p.z) * smoothstep(-.02, .06, p.z) * step(.0, dors); float rr = .42 * f * vn(vec3(floor(g) * .16, 2.)) * 1.5; d = 1. - smoothstep(rr - .08, rr + .04, length(c)); d *= step(.06, rr); }
  return clamp(d, 0., 1.);
}
`;

const SKIN_COLOR = `
{ float vHigh = vRest.y; ${CUT} }
{
  vec3 rp = vRest.xyz, np = vec3(vRest.w, rp.yz), wN = normalize(vRestN);
  vec3 tw = pow(abs(wN), vec3(4.)); tw /= tw.x + tw.y + tw.z;
  float px = length(fwidth(np));
  G = vec3(0.); H = 0.; gWet = 0.;
  int S = vRest.w > 0. ? 0 : 1; gFootSide = float(S);
  float foot = vFoot.w, sole = vFoot.z, u = vFoot.x, v = vFoot.y, cal = vSpot.x, vein = vSpot.y, fold = vSpot.z;
  float tt = vToe.x, dors = vToe.y, lat = vToe.z, id = vToe.w; bool toe = id > .5;
  vec4 A = fA[S], B = fB[S], C = fC[S], D = fD[S], E = fE[S], F = fF[S];
  // fA solePale toePink heelPink ballPink | fB callTone callRough cracks peel | fC soleLines prints knuckleLines dry
  // fD sweat dirt dust veins | fE veinColor tan tanAmt ink | fF hair inkFade ankleHeight freckle

  // --- regional pigment
  float n1 = fbm(np * 26.), n2 = fbm(np * 95. + 4.), n3 = vn(np * 420.);
  float mel = uMel + (n1 - .5) * .10 * uBlotch;
  float edgeSole = smoothstep(.12, .75, sole + (n2 - .5) * .18);
  mel *= mix(1., mix(1., .30, A.x) , edgeSole * foot);
  float blood = uBlood + (n1 - .5) * .7 * uBlotch;

  // --- tan lines: straps keep the skin beneath them pale
  if (E.y > .5 && foot > 0.) {
    float strap = 0.; int k = int(E.y + .5); float hh = rp.y;
    if (k == 1) { float s = clamp((.80 - v) / .36, 0., 1.); float cx = mix(.29, u < .29 + .1 * s ? .02 : .98, pow(s, .9)); strap = (1. - smoothstep(.035, .055, abs(u - cx))) * step(.40, v) * step(v, .81) ; }
    if (k == 2) { strap = max(gauss(v, .665, .038), gauss(v, .43, .035)); strap = smoothstep(.35, .6, strap); strap = max(strap, smoothstep(.0085, .0065, abs(hh - F.z - .012))); }
    if (k == 3) strap = smoothstep(F.z + .014, F.z + .010, hh);
    if (k == 4) { float o = length(vec2((u - .5) / .40, (v - .50) / .24)); strap = max(smoothstep(.97, 1.03, o) * smoothstep(F.z - .018, F.z - .022, hh), 0.); }
    float sun = (1. - strap) * (1. - edgeSole) * mix(.35, 1., smoothstep(-.1, .5, wN.y + .2));
    float d = E.z * .30 * foot * smoothstep(.75, .1, uMel);
    mel += d * sun; mel -= d * .22 * strap;
  }
  vec3 tone = toneOf(clamp(mel, 0., 1.), uWarm, blood);

  // --- photographed variation on the body and face, relative to its own average
  float dk = smoothstep(.45, .85, uMel);
  vec3 la = mix(texture2D(tLightA, vSk).rgb, texture2D(tLightB, vSk).rgb, uSex) / mLight, da = mix(texture2D(tDarkA, vSk).rgb, texture2D(tDarkB, vSk).rgb, uSex) / mDark;
  if (uAge > 0.) la = mix(la, mix(texture2D(tOldA, vSk).rgb, texture2D(tOldB, vSk).rgb, uSex) / mOld, uAge * .85);
  vec3 ratio = mix(la, da, dk);
  float shin = smoothstep(.62, .20, rp.y) * step(vSk.x, .63);      // calves settle to the feet's average colour, keeping their detail
  if (shin > 0.) { vec3 ll = mix(texture2D(tLightA, vSk, 5.).rgb, texture2D(tLightB, vSk, 5.).rgb, uSex) / mLight, ld = mix(texture2D(tDarkA, vSk, 5.).rgb, texture2D(tDarkB, vSk, 5.).rgb, uSex) / mDark; if (uAge > 0.) ll = mix(ll, mix(texture2D(tOldA, vSk, 5.).rgb, texture2D(tOldB, vSk, 5.).rgb, uSex) / mOld, uAge * .85); ratio *= mix(vec3(1.), vec3(.985, .975, .97) / clamp(mix(ll, ld, dk), .45, 1.6), shin); }
  ratio = mix(vec3(dot(ratio, vec3(.3, .55, .15))), ratio, mix(.85, .62, step(.63, vSk.x)));
  // the photos carry a shaved scalp; let it be stronger, weaker or gone
  vec2 fuv = (vSk - vec2(.905, .485)) / vec2(.115, .16);
  float head = step(.63, vSk.x) * smoothstep(.70, .74, vSk.x + abs(vSk.y - .485) * .1) ;
  float scalp = smoothstep(.95, 1.25, length((vSk - vec2(.93, .484)) / vec2(.155, .165))) * step(.635, vSk.x) * step(.14, vSk.y);
  float lum = dot(ratio, vec3(.3, .55, .15));
  ratio = mix(ratio, mix(vec3(.96), ratio * .8, uScalp) , scalp * step(lum, .93));
  vec3 bodyCol = tone * mix(vec3(1.), clamp(ratio, .02, 1.7), .92);

  // --- makeup
  float lipM = smoothstep(1.0, .80, length((vSk - vec2(.9085, .4845)) / vec2(.0165, .031))) * smoothstep(1.12, 1.45, la.r / max(la.g, .02));
  bodyCol = mix(bodyCol, uLip * (.55 + .6 * lum), lipM * uMake.x);
  float chk = max(gauss(length((vSk - vec2(.885, .575)) / vec2(.03, .035)), 0., .8), gauss(length((vSk - vec2(.885, .394)) / vec2(.03, .035)), 0., .8)) * step(.8, vSk.x);
  bodyCol = mix(bodyCol, bodyCol * uBlush * 1.75, chk * uMake.z * .75);
  vec2 e1 = (vSk - vec2(.8365, .5240)), e2 = (vSk - vec2(.8365, .4465)); float eS = step(.75, vSk.x);
  float lid = max(gauss(length((e1 + vec2(.007, 0.)) / vec2(.017, .029)), 0., .85), gauss(length((e2 + vec2(.007, 0.)) / vec2(.017, .029)), 0., .85)) * eS * smoothstep(.0085, -.001, e1.x);
  bodyCol = mix(bodyCol, uShadow * (.4 + .8 * lum), smoothstep(.12, .8, lid) * uMake.w * .85);
  float ln = min(abs(length(e1 / vec2(.0085, .0235)) - .92), abs(length(e2 / vec2(.0085, .0235)) - .92)) ;
  bodyCol = mix(bodyCol, vec3(.012), (1. - smoothstep(.05, .22, ln)) * eS * uLiner * .9);

  // --- the foot, painted from anatomy
  vec3 fc = tone;
  float red = 0.;
  if (toe) {
    red += A.y * ((id < 1.5 ? .95 : .42) * smoothstep(.55, .98, tt) + .45 * dors * (gauss(tt, .5, .07) + .6 * gauss(tt, .75, .05)) + .5 * fold);
  }
  float heelZ = smoothstep(.22, .05, v);
  red += A.z * heelZ * smoothstep(.040, .012, rp.y) * (.6 + .6 * n1);
  float ball = gauss(v, .70, .075) + .55 * gauss(v, .60, .10) * smoothstep(.55, .9, u);
  red += A.w * sole * (toe ? .7 * smoothstep(.55, .85, tt) : clamp(ball, 0., 1.)) * (.6 + .7 * n1);
  red += .30 * A.w * smoothstep(.75, 1., u) * sole;
  red *= .55 + .9 * n2;
  fc *= exp(-vec3(.05, .62, .50) * red * mix(1., .45, uMel));
  // soles are thicker skin: yellower, with fine red-white mottling
  fc = mix(fc, fc * mix(vec3(1.03, 1.0, .90), vec3(1.02, .93, .90), smoothstep(.35, .65, vn(np * 230.) * .6 + n2 * .4)), edgeSole * .8);
  // darker folds on deeper skin
  fc *= 1. - .35 * smoothstep(.35, 1., uMel) * (toe ? dors * gauss(tt, .5, .08) : 0.);
  // vessels: skin over them scatters back blue
  float vn1 = vein * (.75 + .4 * n1) * E.x * (.35 + .65 * D.w);
  fc *= mix(vec3(1.), vec3(.66, .84, .95), clamp(vn1, 0., 1.) * mix(1., .5, uMel));

  // --- relief
  float fine = 1. - smoothstep(.00012, .0007, px);
  float dryN = smoothstep(.42, .75, fbm(np * 60. + 9.));
  float body = 1. - foot, bareTop = 1. - sole;
  float hA = relief(np, tw, 34., mix(.000030, .000042, foot * bareTop) * (.25 + 1.5 * uPores) * (1. - .85 * sole * foot) * (1. - .5 * smoothstep(.0003, .002, px))).x;
  float hB = foot > .02 ? relief(np + .013, tw, 78., .000013 * (.4 + uPores) * (1. - .9 * sole) * fine).x : hA;
  gCav = mix(1., .72 + .42 * hA, .6 * (.3 + uPores));
  fc *= mix(1., .90 + .17 * hA, .8); bodyCol *= mix(1., .92 + .14 * hA, uPores);

  gRough = .50; gCoat = .22; gScat = 1.;
  if (foot > .01) {
    // print ridges: contour lines of a few merged distance fields give loops, whorls and triradii
    float volar = sole * foot; vec2 q = rp.xz * 1000.;
    if (volar > .02 && C.y > 0.) {
      vec2 wq = q + (vec2(vn(vec3(q * .11, 1.)), vn(vec3(q * .11, 5.))) - .5) * 5.;
      float ph;
      if (toe) { ph = length(vec2(lat * 7., (tt - .80) * (id < 1.5 ? 42. : 30.))) + (vn(vec3(q * .3, id)) - .5) * 1.6; ph = mix(q.y, ph, smoothstep(.42, .66, tt)); }
      else {
        float b1 = length((wq - vec2(-17., 152.)) * vec2(1., .8)), b2 = length((wq - vec2(6., 158.)) * vec2(.9, 1.)) + 5., hl = length((wq - vec2(3., 18.)) * vec2(.8, .55)) + 9.;
        ph = smin(smin(b1, b2, 9.), smin(hl, 62. + .35 * abs(wq.x) + .16 * abs(wq.y - 88.), 12.), 10.);
      }
      float f = ph / .52 * 6.2831853, wd = fwidth(f), vis = (1. - smoothstep(1.2, 3.2, wd)) * volar * C.y * (1. - .7 * cal * B.y);
      float r = sin(f + 1.1 * (vn(np * 900.) - .5));
      H += r * .000034 * vis; fc *= 1. + .045 * r * vis; gCav *= 1. + .08 * r * vis;
    }
    // sole creases: long folds through the arch, transverse ones behind the toes, cross-hatching at the heel
    if (volar > .02 && C.x > 0.) {
      vec3 w = np * 1000.; float wob = (fbm(vec3(q * .035, 2.)) - .5) * 16., wob2 = (fbm(vec3(q * .06, 8.)) - .5) * 9.;
      float arch = gauss(v, .43, .17) * smoothstep(1.05, .35, u);
      float a = abs(fract((q.x + wob + .10 * q.y) / 7.5) - .5) * 7.5, b = abs(fract((q.y + wob * 1.4 + q.x * .35) / 11.) - .5) * 11.;
      float c = abs(fract((q.y - .30 * abs(q.x + 8.) + wob2) / 5.2) - .5) * 5.2;
      float kA = step(.38, vn(vec3(floor((q.x + wob + .10 * q.y) / 7.5 + .5), q.y * .035, 3.))), kB = step(.45, vn(vec3(floor((q.y + wob * 1.4 + q.x * .35) / 11. + .5), q.x * .05, 6.)));
      float toeBase = toe ? 0. : gauss(v, .775, .03);
      float come = smoothstep(.30, .72, fbm(vec3(q * .055, 11.))), wA = mix(.22, .62, vn(vec3(q * .2, 4.)));       // folds swell, thin out and vanish
      float cr = (.75 * ridge(a, wA) * arch * kA + ridge(b, wA) * clamp(arch * .8 + .35 * heelZ + .3 * ball, 0., 1.) * kB) * come + ridge(c, .28) * toeBase * .9;
      if (toe) cr = max(ridge((tt - .5) * 60. + wob2 * .1, .8), step(1.5, id) * .6 * ridge((tt - .74) * 60. + wob2 * .1, .6)) + .9 * ridge((tt - .20) * 40. + wob2 * .1, 1.2);
      cr = clamp(cr, 0., 1.4) * volar * C.x;
      H -= cr * .00036; fc *= exp(-vec3(.10, .27, .25) * cr); gCav *= 1. - .35 * cr;
      // fine creping between the big folds
      float cp = vn(vec3(q.x * .9, q.y * .28, 1.)) * vn(vec3(q.x * .35, q.y * 1.1, 4.)); H += (cp - .25) * .00012 * volar * C.x * fine;
    }
    // knuckle creases on top of each toe
    if (toe && C.z > 0.) {
      float top = smoothstep(.35, .85, dors), wv = (vn(vec3(lat * 3.2, tt * 26., id * 7.)) - .5) * .020, x = tt + wv + lat * lat * .02, k = 0.;
      for (int i = -2; i <= 2; i++) { float fi = float(i), o = .5 + fi * .030; k += ridge(x - o, .0058) * (1. - .22 * abs(fi)); if (id > 1.5) k += .7 * ridge(x - (.75 + fi * .02), .0045) * (1. - .25 * abs(fi)); }
      k *= top * C.z * (.55 + .7 * n2); H -= k * .00030; fc *= exp(-vec3(.16, .34, .32) * k * (1. + uMel)); gCav *= 1. - .3 * k;
      // stretch lines around the toe
      float st = vn(vec3(tt * (id < 1.5 ? 120. : 95.) + lat * 2., lat * 3., id)); H += (st - .5) * .00009 * top * C.z * fine;
    }
    // calluses: thick, yellow, dry and nearly opaque
    float cz = smoothstep(.18, .62, cal + (n2 - .5) * .28);
    vec3 cc = mix(vec3(.80, .66, .47), vec3(.72, .52, .27), B.x) * mix(1., .55, uMel) * (.82 + .3 * n2);
    fc = mix(fc, cc * mix(vec3(1.), fc / max(dot(fc, vec3(.3, .55, .15)), .02) * .5, .28), cz * (.52 + .40 * B.x));
    fc *= 1. - .16 * cz * (1. - cz) * 4. * (.4 + .6 * B.x);                                  // a slightly darker rim where thick meets thin
    float grit = fbm(np * 640.); H += (grit - .5) * .00034 * B.y * cz * (.35 + .65 * fine) + (vn(np * 260.) - .5) * .0003 * B.y * cz;
    fc = mix(fc, vec3(dot(fc, vec3(.36))) + .10, cz * B.y * .30 * smoothstep(.45, .7, grit));
    // heel fissures: dark, branching, along the rim
    if (B.z > 0.) {
      float ang = atan(rp.x, -(rp.z - .045)); float rimM = heelZ * smoothstep(.030, .010, rp.y) * smoothstep(.0, .003, rp.y + .002) * mix(1., .35, smoothstep(.5, 1., sole));
      float jag = (fbm(vec3(ang * 9., rp.y * 260., 3. + rp.z * 60.)) - .5) * 1.15, cell = ang * 7.5 + jag, idc = floor(cell);
      float len = vn(vec3(idc * 3.7, 1., 5.)), wdt = .040 + .075 * len * B.z, cx = abs(fract(cell) - .5);
      float crk = (1. - smoothstep(wdt * .45, wdt, cx)) * step(1. - B.z * .95, len + .12) * rimM;
      float cr2 = (1. - smoothstep(.02, .06, abs(fract(ang * 19. + jag * 3.) - .5))) * step(.55, vn(vec3(floor(ang * 19. + jag * 3.), rp.y * 90., 9.))) * rimM * B.z * .55;
      float ck = max(crk, cr2); H -= ck * .0011; fc = mix(fc, vec3(.17, .055, .035) * mix(1., .4, uMel), ck * .85);
      float lip = smoothstep(.0, .5, B.z) * rimM * (1. - ck) * smoothstep(.22, .05, cx); fc = mix(fc, vec3(.80, .72, .58) * mix(1., .5, uMel), lip * .18);
      gCav *= 1. - .6 * ck;
    }
    // peeling: thin sheets with lifted, pale edges
    if (B.w > 0.) {
      float pf = fbm(np * 150. + 20.), z = max(sole, .8 * heelZ), th = mix(.80, .40, B.w), e = pf - th, on = smoothstep(0., .02, e) * z, rim = ridge(e - .008, .012) * z;
      H -= on * .00016; fc = mix(fc, fc * vec3(1.04, .86, .84), on * .6); fc = mix(fc, vec3(.86, .80, .72) * mix(1., .55, uMel), rim * .75); 
    }
    // dryness: ash in the furrows and on the plates
    float ds = C.w * (1. - D.x); float ash = ds * (.35 + .65 * dryN) * mix(.65, 1., max(heelZ, cz));
    fc = mix(fc, vec3(dot(fc, vec3(.33))) * 1.12 + .055, ash * (.20 + .5 * smoothstep(.62, .35, hB)) * mix(.8, 1.2, uMel)); H += (vn(np * 1300.) - .5) * .00006 * ash;
    // dirt sticks to what touches the ground and gathers in creases
    float touch = sole * (toe ? smoothstep(.55, .8, tt) : clamp(max(ball * 1.15, max(heelZ * 1.1, .85 * smoothstep(.62, .95, u))), 0., 1.));
    float dm = D.y * clamp(touch * 1.15 + .25 * sole, 0., 1.) * (.45 + .8 * fbm(np * 130. + 2.)); dm = clamp(dm * 1.5 - .18 * (1. - D.y), 0., 1.) * mix(1.15, .8, hA);
    float du = D.z * smoothstep(.2, .7, n1 * .5 + n2 * .6) * (.4 + .6 * smoothstep(.1, .06, rp.y));
    fc = mix(fc, vec3(.060, .047, .036) * (.7 + .8 * n2), clamp(dm, 0., 1.) * .88); fc = mix(fc, vec3(.42, .34, .25), clamp(du, 0., 1.) * .55);
    // ink sits under the surface: soft-edged and tinted by the skin above
    if (E.w > .5) { float ink = tattoo(int(E.w + .5), rp, tt, toe ? id : 0., toe ? dors : 1. - sole * 2., F.z) * (1. - .75 * F.y) * foot; ink *= 1. - .25 * F.y * n2; fc = mix(fc, fc * (fInk[S] * 2.2 + .02), ink * .93); }
    // freckles from sun on the top of the foot come with the body's
    float dryR = clamp(ash + cz * (.35 + .5 * B.y) + dm + du, 0., 1.);
    gRough = mix(mix(.50, .60, sole), .86, dryR); gCoat = mix(.20, .0, dryR); gScat = 1. - .55 * cz - .6 * dm - .3 * ash;
    // moisture: a film, then beads
    if (D.x > 0.) {
      vec3 bp = np * 520.; vec3 bi = floor(bp); vec3 bf = fract(bp) - .5; vec3 jt = vec3(h31(bi), h31(bi + 3.), h31(bi + 7.)) - .5; float rr = .10 + .26 * h31(bi + 11.);
      float bead = (1. - smoothstep(rr * .75, rr, length(bf - jt * .45))) * step(1. - .55 * D.x * D.x, h31(bi + 19.)); H += bead * .00030 * smoothstep(.25, .9, D.x);
      gWet = clamp(D.x * 1.1 + bead, 0., 1.); gRough = mix(gRough, .30, D.x * .8); gCoat = mix(gCoat, 1., gWet); fc *= 1. - .10 * D.x;
    }
  }
  vec3 col = mix(bodyCol, fc, foot);

  // --- freckles and moles everywhere the sun reaches
  float expo = (1. - sole * foot) * smoothstep(-.6, .3, wN.y + abs(wN.z) * .6) ;
  if (uFreckle > 0.) {
    float where = smoothstep(.30, .66, fbm(np * 17. + 3.) + .22 * uFreckle), fr = 0.;
    for (int o = 0; o < 3; o++) {                                // three sizes of small, separate, soft-edged spots
      float fo = float(o), s = o == 0 ? 235. : o == 1 ? 340. : 520.; vec3 q = np * s + fo * 7.3 + (vec3(n2, n3, n1) - .5) * .35, i = floor(q), w = fract(q) - .5;
      vec3 r = vec3(h31(i + 1. + fo), h31(i + 17. + fo), h31(i + 31. + fo)); float rad = .16 + .22 * r.z, l = length(w - (r - .5) * .45);
      fr = max(fr, (1. - smoothstep(rad * .45, rad, l)) * step(h31(i + 47. + fo), (.10 + .42 * uFreckle) * where) * (.45 + .55 * r.x));
    }
    col *= exp(-vec3(.36, .72, 1.02) * fr * expo * (.45 + .75 * uFreckle) * (1. - .6 * uMel));
  }
  if (uMole > 0.) { vec3 mp = np * 27., mi = floor(mp), mf = fract(mp) - .5; vec3 mj = (vec3(h31(mi + 1.), h31(mi + 2.), h31(mi + 5.)) - .5) * .7; float mr = .018 + .035 * h31(mi + 8.), md = length(mf - mj); float mo = (1. - smoothstep(mr * .6, mr, md)) * step(1. - .16 * uMole, h31(mi + 13.)) * (1. - sole); col *= exp(-vec3(1.0, 1.7, 2.0) * mo * (1. - .5 * uMel)); H += mo * .0002; }

  gRough = mix(mix(.54, .44, uPores * .3), gRough, foot);
  float lipG = lipM * uMake.y; gRough = mix(gRough, .28, lipG * .8);
  gRough = clamp(gRough - (uOil - .35) * .28 + (.5 - hA) * .10, .18, 1.);
  gCoat = clamp(mix(.24, gCoat, foot) * (.35 + 1.9 * uOil) + lipG, 0., 1.);
  gCoat = max(gCoat, gWet);
  diffuseColor.rgb = max(col, vec3(.0025));
}`;

const LOOP_BACKLIGHT = `
#if NUM_DIR_LIGHTS > 0
{
  // light arriving from behind thin parts (toes, webbing, ears) and leaking through, red first
  float th = max(vSpot.w, .0008);
  if (vRest.y > 1.38) th = mix(max(th, .05), th, smoothstep(.0725, .078, abs(vRest.w)));      // the mouth and eye hollows make cheeks look thin; only ears are
  vec3 tr = exp(-th / (vec3(.0062, .0020, .0012) * uTransl));
  vec3 acc = vec3(0.);
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_DIR_LIGHTS; i ++) {
    acc += directionalLights[ i ].color * saturate(.25 - dot(nonPerturbedNormal, directionalLights[ i ].direction) * .85);
  }
  #pragma unroll_loop_end
  float open = texture2D(tAO, gl_FragCoord.xy / uRes).r;     // little arrives through skin pressed to the floor
  reflectedLight.directDiffuse += acc * tr * material.diffuseColor * .19 * gScat * open * open;
}
#endif`;

export function skinMaterial(shared, tex, info) {
  const v4 = () => [new THREE.Vector4(), new THREE.Vector4()], C = a => new THREE.Color(...a);
  const m = new THREE.MeshPhysicalMaterial({ roughness: .5, clearcoat: .3, clearcoatRoughness: .3, ior: 1.42 });
  return mrt(m, shared, {
    key: 'skin1',
    uniforms: {
      tRelief: { value: tex.relief }, tLightA: { value: tex.light_f }, tLightB: { value: tex.light_m }, tDarkA: { value: tex.dark_f }, tDarkB: { value: tex.dark_m }, tOldA: { value: tex.old_f }, tOldB: { value: tex.old_m },
      mLight: { value: C([0, 1, 2].map(i => (info.light_f.body[i] + info.light_m.body[i]) / 2)) }, mDark: { value: C([0, 1, 2].map(i => (info.dark_f.body[i] + info.dark_m.body[i]) / 2)) }, mOld: { value: C([0, 1, 2].map(i => (info.old_f.body[i] + info.old_m.body[i]) / 2)) },
      ...Object.fromEntries(['uSex', 'uAge', 'uMel', 'uWarm', 'uBlood', 'uOil', 'uPores', 'uFreckle', 'uMole', 'uBlotch', 'uScalp', 'uLiner'].map(k => [k, { value: 0 }])), uTransl: { value: 1 },
      uLip: { value: new THREE.Color() }, uBlush: { value: new THREE.Color() }, uShadow: { value: new THREE.Color() }, uHairTone: { value: new THREE.Color() }, uMake: { value: new THREE.Vector4() },
      fA: { value: v4() }, fB: { value: v4() }, fC: { value: v4() }, fD: { value: v4() }, fE: { value: v4() }, fF: { value: v4() }, fInk: { value: [new THREE.Color(), new THREE.Color()] },
    },
    vpars: SKIN_V, vmain: SKIN_VM, pars: SKIN_PARS, color: SKIN_COLOR,
    rough: 'roughnessFactor = gRough;',
    normal: 'vec3 smoothN = normal; normal = bend(normal, -vViewPosition, vec3(vRest.w, vRest.yz));',
    coatNormal: 'clearcoatNormal = normalize(mix(smoothN, normal, .62));',
    material: 'material.clearcoat = gCoat; material.clearcoatRoughness = mix(.34, .10, gWet) + .0; material.specularColor *= gCav; material.specularColorBlended *= gCav;',
    lights: LOOP_BACKLIGHT, scatter: 'max(gScat, .1)',
  });
}

// ---- nails ------------------------------------------------------------------------------------
export const FINISHES = ['none', 'cream', 'gel', 'matte', 'jelly', 'shimmer', 'glitter', 'chrome', 'holo'];
export const ARTS = ['solid', 'french', 'ombre', 'moon', 'stripes', 'dots', 'checker', 'marble'];
export function nailMaterial(shared) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .4, clearcoat: 1, clearcoatRoughness: .1, ior: 1.52, side: THREE.DoubleSide });
  return mrt(m, shared, {
    key: 'nail1',
    uniforms: { nA: { value: new THREE.Vector4() }, nB: { value: new THREE.Vector4() }, nC: { value: new THREE.Vector4() }, nD: { value: new THREE.Vector4() }, nCol: { value: new THREE.Color() }, nAcc: { value: new THREE.Color() }, nSkin: { value: new THREE.Color() } },
    vpars: 'attribute vec4 aNail; varying vec4 vN; varying vec3 vP0;', vmain: 'vN = aNail; vP0 = position;',
    pars: `varying vec4 vN; varying vec3 vP0; float gM, gR, gCt, gS; vec3 gFlake;
      uniform vec4 nA, nB, nC, nD; uniform vec3 nCol, nAcc, nSkin; // nA finish art chips grow | nB pink lunula white gloss | nC ridges yellow spots cuticle | nD grime bed free seed
      vec2 cell(vec2 p, out vec2 id){ vec2 i = floor(p), f = fract(p); float d = 9.; vec2 o; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 r = g + vec2(h31(vec3(i + g, 1.)), h31(vec3(i + g, 2.))) - f; float q = dot(r, r); if (q < d) { d = q; id = i + g; o = r; } } return o; }`,
    color: `{
      float u = vN.x, y = vN.y, past = vN.z, top = vN.w; vec2 mm = vec2(u * nD.w, y * nD.y);
      float n = fbm(vec3(mm * .55, nD.w)), nf = fbm(vec3(mm * 3.1, nD.w + 4.));
      // bare nail: bed blood seen through keratin, pale lunula, opaque white where it leaves the bed
      vec3 bed = nSkin * mix(vec3(1.02, .90, .86), vec3(1.05, .70, .66), nB.x) * (1.02 + .1 * n), ker = vec3(.86, .80, .70);
      float edge = past + .5 + u * u * 1.3 + (n - .5) * .5, free = smoothstep(-.12, .12, edge);
      float lun = smoothstep(.035, -.035, length(vec2(u * .62, y + .22)) - .22 - .30 * nB.y) * step(.02, nB.y);
      vec3 c = mix(bed, mix(bed, ker, .62), lun * .8);
      c = mix(c, bed * vec3(1.02, .80, .76), smoothstep(-1.5, -.3, edge) * (1. - free) * .55);  // the pink band before the edge
      vec3 fr = mix(mix(bed, vec3(.70, .60, .48), .55), vec3(.88, .85, .78), nB.z); fr = mix(fr, vec3(.10, .075, .055) * (.6 + .8 * nf), nD.x * smoothstep(1.8, .2, edge) * (.45 + .75 * nf));
      c = mix(c, fr, free);
      c = mix(c, c * vec3(1.0, .82, .42) + vec3(.06, .035, 0.), nC.y * (.55 + .7 * n));
      vec2 sid; vec2 sr = cell(mm * .45, sid); c = mix(c, vec3(.90, .87, .82), (1. - smoothstep(.10, .30, length(sr))) * step(1. - nC.z * .5, h31(vec3(sid, 9.))) * .75);
      float rg = vn(vec3(u * nD.w * 5., y * .7, 3.)); c *= 1. - .10 * nC.x * rg;
      gM = 0.; gFlake = vec3(0.); gR = mix(.52, .20, nB.w); gCt = mix(.08, .85, nB.w); gS = .55 * (1. - .6 * free);
      int fin = int(nA.x + .5), art = int(nA.y + .5);
      if (fin > 0 && top > .6) {
        // polish: stops short of the cuticle, wears from the tip
        float start = -.02 + .045 + nA.w * .62, rim = y - start - (1. - sqrt(max(0., 1. - u * u * .8))) * .22 * (nA.w > .02 ? 1. : .5);
        float cov = smoothstep(0., .018, rim) * smoothstep(1.0, .965, abs(u));
        float wear = nA.z * (1.25 * smoothstep(-nD.y * .6 * nA.z - 1.0, nD.z + .2, past) + .35 * smoothstep(.55, 1., abs(u))) ; float chip = fbm(vec3(mm * .8, nD.w + 9.)) * .7 + nf * .35;
        cov *= smoothstep(-.03, .03, chip - wear * .95 + .02 * step(nA.z, .001));
        vec3 p = nCol; float a = 0.;
        if (art == 1) a = smoothstep(-.06, .06, past + 1.4 + nD.y * .05 - nD.z * .15 + u * u * 1.7 * (nD.w / 8.) );
        else if (art == 2) a = smoothstep(.05, 1.05, (y * nD.y) / (nD.y + nD.z));
        else if (art == 3) a = smoothstep(.02, -.02, length(vec2(u * .7, y + .28)) - .60);
        else if (art == 4) a = smoothstep(.18, .22, abs(fract(u * 1.5 + .5) - .5));
        else if (art == 5) { vec2 g = mm * .62; g.x += .5 * mod(floor(g.y), 2.); a = 1. - smoothstep(.22, .27, length(fract(g) - .5)); }
        else if (art == 6) { vec2 g = floor(mm * .55 + 20.); a = mod(g.x + g.y, 2.); }
        else if (art == 7) { float w = fbm(vec3(mm * .28 + fbm(vec3(mm * .22, 2.)) * 3., 5.)); a = smoothstep(.06, .0, abs(w - .46)) * .85 + .25 * smoothstep(.4, .7, w); }
        p = mix(p, nAcc, a);
        float cr = 1.; gR = .34; gCt = 1.;
        if (fin == 2) { gR = .16; }
        if (fin == 3) { gR = .72; gCt = 0.; }
        if (fin == 4) { cr = .72; p = mix(p, c * p * 2.2, .55); gR = .14; }
        if (fin >= 5) { vec2 id; float sc = fin == 6 ? 3.2 : 15.; vec2 r = cell(mm * sc, id); vec3 rnd = vec3(h31(vec3(id, 3.)), h31(vec3(id, 5.)), h31(vec3(id, 7.))) - .5;
          float fk = fin == 6 ? step(.18, h31(vec3(id, 11.))) * (1. - smoothstep(.30, .42, length(r))) : 1.; float away = 1. - smoothstep(.4, 1.6, fwidth(mm.x * sc));
          if (fin == 5) { gM = .55; gR = .34; gFlake = rnd * .42 * away; p = mix(p, vec3(1.), .14); }
          if (fin == 6) { gM = fk; gR = mix(.3, .22, fk); gFlake = rnd * 1.5 * fk * mix(.35, 1., away); p = mix(p * .35, mix(p, vec3(1.), .25 * h31(vec3(id, 2.))), fk); }
          if (fin == 7) { gM = 1.; gR = .07; p = mix(p, vec3(.95), .45); }
          if (fin == 8) { gM = .9; gR = .2; gFlake = rnd * .25 * away; float hu = dot(normalize(vViewPosition), normalize(vNormal)) * 3.4 + u * .7 + y * .5; vec3 rb = .5 + .5 * cos(6.2831853 * (hu + vec3(0., .33, .67))); p = mix(p, rb, .62); } }
        c = mix(c, p, cov * cr); gS = mix(gS, fin == 4 ? .25 : 0., cov);
        gM *= cov; gR = mix(mix(.52, .20, nB.w), gR, cov); gCt = mix(mix(.08, .85, nB.w), gCt, cov); gFlake *= cov;
      }
      // skin creeping onto the plate
      float cu = smoothstep(.02, -.02, y - .02 - nC.w * .10 * (.6 + .8 * n) - .05 * nC.w * u * u); c = mix(c, nSkin * vec3(1., .86, .8), cu * nC.w * .9); gM *= 1. - cu * nC.w; gR = mix(gR, .7, cu * nC.w); gCt *= 1. - cu * nC.w; gS = mix(gS, 1., cu * nC.w);
      diffuseColor.rgb = max(c, vec3(.002));
    }`,
    rough: 'roughnessFactor = gR;', metal: 'metalnessFactor = gM;',
    normal: 'vec3 nSmooth = normal; normal = normalize(normal + gFlake);', coatNormal: 'clearcoatNormal = nSmooth;',
    material: 'material.clearcoat = gCt; material.clearcoatRoughness = .06;',
    scatter: 'gS',
  });
}

// ---- eyes -------------------------------------------------------------------------------------
export function eyeMaterial(shared) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .35, clearcoat: 1, clearcoatRoughness: .03, ior: 1.376 });
  return mrt(m, shared, {
    key: 'eye1',
    uniforms: { eIris: { value: new THREE.Color() }, eRing: { value: new THREE.Color() }, eP: { value: new THREE.Vector4(.5, .4, .1, 0) }, eFwd: { value: new THREE.Vector3(0, 0, 1) } },
    vpars: 'varying vec3 vO, vOV;', vmain: 'vO = position; vOV = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz - position;',
    pars: 'varying vec3 vO, vOV; uniform vec3 eIris, eRing; uniform vec4 eP;',
    color: `{
      vec3 d = normalize(vO), V = normalize(vOV); float R = mix(.42, .54, eP.x), r = length(d.xy);
      // look through the cornea: refract to a flat iris set behind it
      vec3 nC = normalize(d * vec3(1.6, 1.6, 1.)); vec3 ref = refract(-V, nC, 1. / 1.376); vec2 q = d.xy; float inCor = smoothstep(R + .03, R - .03, r);
      float depth = max(0., d.z - sqrt(1. - R * R) + .06); q += ref.xy / max(-ref.z, .3) * depth * .8 * inCor; float ir = length(q) / R, a = atan(q.y, q.x);
      vec3 sc = vec3(.62, .59, .56); float rr = length(d.xy); float ves = pow(vn(vec3(a * 6., rr * 5., 2.) + fbm(d * 9.) * 2.5), 6.) * smoothstep(.45, .95, rr); sc = mix(sc, vec3(.72, .28, .22), clamp(ves * 2.5 * eP.z + eP.z * .22 * smoothstep(.6, .95, rr), 0., .8)); 
      float fib = fbm(vec3(cos(a) * 9., sin(a) * 9., ir * 1.6)), fi2 = vn(vec3(cos(a) * 34., sin(a) * 34., ir * 3.)); float pu = mix(.18, .52, eP.y);
      vec3 ic = mix(mix(eIris, eRing, .7), eIris, smoothstep(pu + .02, pu + .20, ir + (fib - .5) * .30)) * (.25 + .50 * fib + .32 * fi2); ic *= 1. - .82 * smoothstep(.80, 1.0, ir); ic *= .75 + .7 * smoothstep(-.9, .9, -q.y / R); ic = mix(vec3(.004), ic, smoothstep(pu - .02, pu + .025, ir));
      vec3 c = mix(sc, ic, smoothstep(1.06, .95, ir) * inCor); c *= mix(1., .5, smoothstep(.72, 1., rr));
      // the upper lid shades the globe
      c *= mix(.30, 1., smoothstep(.60, .05, d.y)) * mix(.62, 1., smoothstep(.95, .55, abs(d.x))); diffuseColor.rgb = c;
    }`,
    coatNormal: '',
  });
}

// ---- hair, brows, lashes ----------------------------------------------------------------------
export function hairMaterial(shared, map, kind) {
  const m = new THREE.MeshPhysicalMaterial({ map: null, roughness: .5, side: THREE.DoubleSide, ior: 1.55 });
  if (kind !== 'hair') { m.transparent = true; m.depthWrite = false; }
  return mrt(m, shared, {
    key: 'hair-' + kind,
    uniforms: { tH: { value: map }, hA: { value: new THREE.Color() }, hB: { value: new THREE.Color() }, hP: { value: new THREE.Vector4(.3, .5, 0, 1) } },
    vpars: 'varying vec2 vH; varying float vY; attribute float aLen;', vmain: 'vH = uv; vY = aLen;',
    pars: `varying vec2 vH; varying float vY; uniform sampler2D tH; uniform vec3 hA, hB; uniform vec4 hP; vec3 hT; float hL;
      float kk(vec3 T, vec3 L, vec3 V, float s, float e){ vec3 h = normalize(L + V); float d = dot(normalize(T), h) + s; return pow(max(0., 1. - d * d), e) * smoothstep(-1., 0., d); }`,
    color: kind === 'hair' ? `{
      vec4 t = texture2D(tH, vH); float n = fract(ign2(gl_FragCoord.xy) + uFrame * .61803399);
      if (t.a < mix(.12, .92, n)) discard; hL = t.r;
      vec3 c = mix(hA, hB, smoothstep(.15, 1., vY) * hP.x); diffuseColor.rgb = c * (.27 + .78 * hL * hL); }`
      : `{ vec4 t = texture2D(tH, vH); diffuseColor = vec4(hA, t.a * hP.w); hL = .5; if (t.a < .02) discard; }`,
    normal: kind === 'hair' ? `{ vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition); vec2 d1 = dFdx(vH), d2 = dFdy(vH); float dt = d1.x * d2.y - d2.x * d1.y; hT = normalize((-d2.x * dp1 + d1.x * dp2) * sign(dt) + normal * 1e-4); hT = normalize(hT - normal * dot(hT, normal)); }` : '',
    lights: kind === 'hair' ? `
      #if NUM_DIR_LIGHTS > 0
      { vec3 V = geometryViewDir, a1 = vec3(0.); float sh = (hL - .5) * .55; vec3 tint = sqrt(diffuseColor.rgb);
      #pragma unroll_loop_start
      for (int i = 0; i < NUM_DIR_LIGHTS; i ++) { { vec3 L = directionalLights[ i ].direction; float w = saturate(dot(geometryNormal, L) * .7 + .3); a1 += directionalLights[ i ].color * w * (.050 * kk(hT, L, V, sh - .10, 90.) + .16 * tint * kk(hT, L, V, sh + .13, 24.)); }
      }
      #pragma unroll_loop_end
      reflectedLight.directSpecular = reflectedLight.directSpecular * .06 + a1 * (.25 + 1.4 * hP.y); reflectedLight.indirectSpecular *= mix(vec3(.10), tint, .5) * (.25 + .7 * hP.y); }
      #endif` : '',
    ao: kind === 'hair',
    noise: true,
    end: kind === 'hair' ? 'gl_FragColor.a = 1.;' : 'gIrr = vec4(0., 0., 0., diffuseColor.a); gAlb = vec4(0.);',
  });
}

// ---- cloth ------------------------------------------------------------------------------------
export function clothMaterial(shared, { map = null, normalMap = null, knit = false } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ map, normalMap, roughness: .88, side: THREE.DoubleSide, sheen: knit ? .5 : .15, sheenRoughness: .55, sheenColor: new THREE.Color(.5, .5, .5) });
  if (map) m.alphaTest = .5;
  return mrt(m, shared, {
    key: 'cloth' + !!map + !!normalMap + knit,
    uniforms: { cTint: { value: new THREE.Color(1, 1, 1) } },
    vpars: knit ? 'attribute vec2 aCut; attribute vec3 aFab; varying vec2 vCut; varying vec3 vFab;' : '', vmain: knit ? 'vCut = aCut; vFab = aFab;' : '',
    pars: `uniform vec3 cTint; ${knit ? 'varying vec2 vCut; varying vec3 vFab;' : ''}`,
    color: knit ? `{
      vec3 c = cTint; vec3 q = vFab * 1000.; float e = vCut.x * 1000.;
      float hem = smoothstep(17., 16., e), st = smoothstep(.35, .15, abs(e - 15.)) + smoothstep(.35, .15, abs(e - 12.5));
      c *= 1. - .16 * smoothstep(1.4, 0., e); c *= 1. - .07 * hem; c *= 1. - .3 * st * step(.35, fract(vCut.y * 330.));
      c *= .93 + .1 * fbm(q * .12); float rib = sin(vCut.y * 5200.) * (1. - smoothstep(.3, 1.4, fwidth(vCut.y * 5200.))); c *= 1. + .05 * rib; diffuseColor.rgb = c; }`
      : 'diffuseColor.rgb *= cTint;',
    normal: knit ? `{ float e = vCut.x * 1000.; float hh = -.0006 * exp(-pow((e - 17.) / .8, 2.)) - .0010 * smoothstep(1.6, 0., e) + .00018 * (vn(vFab * 900.) - .5) + .0014 * (vn(vFab * 34.) - .5);
      vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec3 g = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2); normal = normalize(abs(det) * normal - g); }` : '',
  });
}

export function metalMaterial(shared, color, rough = .2, metal = 1) {
  return mrt(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: metal ? 3.0 : 1, clearcoat: metal ? 0 : .6, clearcoatRoughness: .15 }), shared, { key: 'metal', noise: false });
}
export const METALS = { gold: [0xffcb66, .34], rose: [0xf5a78f, .34], silver: [0xeeeef2, .30], black: [0x2c2c30, .32] };
