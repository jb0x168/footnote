// The frame: depth prepass -> ambient occlusion -> lit pass into three buffers -> subsurface
// diffusion of the skin's irradiance -> temporal accumulation -> tone mapping.
//
// While nothing moves, frames with jittered pixels, lights, lens and sampling patterns are averaged,
// so stills converge to soft area shadows, clean edges and smooth scattering. Then drawing stops.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
quad.frustumCulled = false;
const pass = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

const VIEWPOS = `
uniform sampler2D tDepth; uniform mat4 uProjInv;
vec3 viewPos(vec2 uv){ vec4 p = uProjInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2. - 1., 1.); return p.xyz / p.w; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;

// Ground-truth ambient occlusion (Jimenez et al. 2016): two horizon slices per frame, rotated each frame.
const AO = `
varying vec2 vUv; uniform vec2 uTexel; uniform float uRadius, uScale, uFrame; ${VIEWPOS}
void main(){
  float d = texture2D(tDepth, vUv).r;
  if (d >= 1.) { gl_FragColor = vec4(1.); return; }
  vec3 P = viewPos(vUv), V = normalize(-P);
  vec3 r = viewPos(vUv + vec2(uTexel.x, 0.)) - P, l = P - viewPos(vUv - vec2(uTexel.x, 0.));
  vec3 u = viewPos(vUv + vec2(0., uTexel.y)) - P, b = P - viewPos(vUv - vec2(0., uTexel.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float n1 = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.)), n2 = ign(gl_FragCoord.yx + 11.3 + 3.27 * mod(uFrame, 64.));
  float rp = min(uScale * uRadius / -P.z, .35), vis = 0.;
  const int SL = 2, ST = 7;
  for (int s = 0; s < SL; s++) {
    float phi = 3.14159265 * (float(s) + n1) / float(SL);
    vec2 dir = vec2(cos(phi), sin(phi));
    vec3 D = vec3(dir, 0.), ortho = D - dot(D, V) * V, ax = normalize(cross(D, V)), pn = N - ax * dot(N, ax);
    float pl = length(pn), sg = sign(dot(ortho, pn)), cn = clamp(dot(pn, V) / max(pl, 1e-4), -1., 1.), g = sg * acos(cn);
    vec2 h = vec2(cos(g + 1.5707963), cos(g - 1.5707963));
    for (int i = 0; i < ST; i++) {
      float t = (float(i) + n2) / float(ST); t = t * t + .0015;
      vec2 o = dir * t * rp * vec2(uTexel.x / uTexel.y, 1.);
      vec3 a = viewPos(vUv + o) - P, c = viewPos(vUv - o) - P;
      float la = length(a), lc = length(c);
      h.x = max(h.x, mix(h.x, dot(a, V) / la, 1. - smoothstep(.55, 1., la / uRadius)));
      h.y = max(h.y, mix(h.y, dot(c, V) / lc, 1. - smoothstep(.55, 1., lc / uRadius)));
    }
    float h1 = acos(clamp(h.x, -1., 1.)), h2 = -acos(clamp(h.y, -1., 1.));
    h1 = g + min(h1 - g, 1.5707963); h2 = g + max(h2 - g, -1.5707963);
    float sn = sin(g);
    vis += pl * .25 * ((cn + 2. * h1 * sn - cos(2. * h1 - g)) + (cn + 2. * h2 * sn - cos(2. * h2 - g)));
  }
  vis = clamp(vis / float(SL), 0., 1.);
  gl_FragColor = vec4(vis, vis, vis, 1.);
}`;

const AO_BLUR = `
varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uTexel; ${VIEWPOS}
void main(){
  float z = viewPos(vUv).z, s = 0., w = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 q = vUv + vec2(float(x), float(y)) * uTexel;
    float k = exp(-abs(viewPos(q).z - z) / (-z * .004)); s += texture2D(tAO, q).r * k; w += k;
  }
  gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.);
}`;

// Normalized diffusion (Burley 2015) sampled in proportion to the red profile, which reaches furthest.
// Distances are measured in 3D through the depth buffer, so light does not leak between toes.
const SSS = `
varying vec2 vUv; uniform sampler2D tIrr; uniform vec3 uD; uniform float uPx, uFrame; uniform vec2 uTexel; ${VIEWPOS}
float burleyRadius(float x){ float u = 1. - x, g = 1. + 4. * u * (2. * u + sqrt(1. + 4. * u * u)), n = pow(g, -1. / 3.), c = 1. + g * n * n + n; return 3. * log(c / (4. * u)); }
vec3 prof(vec3 r, vec3 d){ vec3 e = exp(-r / (3. * d)); return (e * e * e + e) / (d * max(r, 1e-6)); }
void main(){
  vec4 c = texture2D(tIrr, vUv);
  if (c.a < .02) { gl_FragColor = vec4(0.); return; }
  vec3 P = viewPos(vUv); vec3 d = uD * c.a; float dm = d.r, scale = uPx / -P.z;
  if (dm * scale / uTexel.y * 3. < .7) { gl_FragColor = c; return; }
  float rot = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.)) * 6.2831853, j = ign(gl_FragCoord.yx + 7.7 + 2.399 * mod(uFrame, 64.));
  vec3 sum = c.rgb * 1e-3, w = vec3(1e-3);
  for (int i = 0; i < SAMPLES; i++) {
    float x = (float(i) + j) / float(SAMPLES) * .985, r = max(burleyRadius(x) * dm, 1e-6), a = rot + float(i) * 2.39996323;
    vec2 uv = vUv + vec2(cos(a) * uTexel.x / uTexel.y, sin(a)) * r * scale;
    vec4 s = texture2D(tIrr, uv);
    if (s.a < .02) continue;
    float dz = viewPos(uv).z - P.z;
    vec3 k = prof(vec3(sqrt(r * r + dz * dz)), d) / prof(vec3(r), vec3(dm));
    sum += s.rgb * k; w += k;
  }
  gl_FragColor = vec4(sum / w, c.a);
}`;

const COMPOSE = `
varying vec2 vUv; uniform sampler2D tColor, tSSS, tAlbedo, tPrev; uniform float uBlend; uniform vec3 uBack, uBack2; uniform vec2 uAspect;
void main(){
  vec4 c = texture2D(tColor, vUv);
  vec3 col = c.rgb + texture2D(tSSS, vUv).rgb * texture2D(tAlbedo, vUv).rgb;
  float r = length((vUv - vec2(.5, .46)) * uAspect);
  vec3 bg = mix(uBack, uBack2, smoothstep(.05, .95, r));
  col += bg * (1. - clamp(c.a, 0., 1.));
  if (any(isnan(col)) || any(isinf(col))) col = vec3(0.);      // one bad sample must not stick in the average
  gl_FragColor = vec4(uBlend >= 1. ? col : mix(texture2D(tPrev, vUv).rgb, col, uBlend), 1.);
}`;

const FINAL = `
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uAspect; uniform float uVignette, uFrame; uniform vec2 uSmooth;
#include <tonemapping_pars_fragment>
vec3 agx(vec3 c){
  const mat3 I = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859);
  const mat3 O = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405);
  const mat3 T = mat3(.6274, .0691, .0164, .3293, .9195, .088, .0433, .0113, .8956), F = mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187);
  c = I * (T * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
  // a little more contrast and colour than neutral AgX, for skin
  float l = dot(c, vec3(.2126, .7152, .0722)); c = pow(max(c, 0.), vec3(1.16)); c = l + (c - l) * 1.18; c = O * c;
  return clamp(F * pow(max(c, 0.), vec3(2.2)), 0., 1.);
}
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture2D(tMap, vUv).rgb;
  if (uSmooth.x > 0.) {                                         // edge smoothing for frames drawn without multisampling
    #define TAP(o) (texture2D(tMap, vUv + (o) * uSmooth).rgb)
    #define LUM(q) (dot(q, vec3(.3, .6, .1)) / (.35 + dot(q, vec3(.3, .6, .1))))
    float nw = LUM(TAP(vec2(-1., 1.))), ne = LUM(TAP(vec2(1., 1.))), sw = LUM(TAP(vec2(-1.))), se = LUM(TAP(vec2(1., -1.))), m = LUM(c);
    float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
    if (hi - lo > max(.03, hi * .1)) {
      vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * .03, .008)), -6., 6.);
      vec3 a = .5 * (TAP(d * -.1667) + TAP(d * .1667)), b = a * .5 + .25 * (TAP(d * -.5) + TAP(d * .5)); float lb = LUM(b); c = lb < lo || lb > hi ? a : b;
    }
  }
  c *= toneMappingExposure;
  c *= 1. - uVignette * smoothstep(.35, 1.15, length((vUv - .5) * uAspect));
  c = agx(c);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  gl_FragColor = vec4(c + (h(gl_FragCoord.xy + uFrame) - .5) / 255., 1.);
}`;

/** Dithered fade-out of the leg above `uCut` metres; needs vHigh, the height in the rest pose. */
export const CUT = `if (uCut > 0. && smoothstep(uCut - .13, uCut - .01, vHigh) > fract(fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) + uFrame * .61803399)) discard;`;

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

// multisampling and size while moving, best first
const TIERS = [[4, 1], [2, 1], [0, 1], [0, .84], [0, .7], [0, .58], [0, .46]];

export class Pipeline {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera });
    this.frame = 0; this.still = 0; this.maxStill = 64;
    this.sets = { still: null, motion: null }; this.tier = 2; this.best = 0; this.slow = 16; this.paced = 0;
    this.quality = 'high';
    this.shared = { tAO: { value: null }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uCut: { value: 0 } };
    this.scatter = new THREE.Vector3(1.0, .40, .24).multiplyScalar(.001);
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.depthMat.onBeforeCompile = s => {               // the leg dissolves above the calf in foot view, here as in the skin shader
      Object.assign(s.uniforms, { uCut: this.shared.uCut, uFrame: this.shared.uFrame });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRest; varying float vHigh;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvHigh = aRest.y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHigh; uniform float uCut, uFrame;`).replace('#include <map_fragment>', CUT);
    };
    const D = { tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() } };
    this.D = D;
    const tex = () => ({ value: new THREE.Vector2() });
    this.mAO = pass(AO, { ...D, uTexel: tex(), uRadius: { value: .1 }, uScale: { value: 1 }, uFrame: { value: 0 } });
    this.mBlur = pass(AO_BLUR, { ...D, tAO: { value: null }, uTexel: tex() });
    this.mSSS = pass(SSS, { ...D, tIrr: { value: null }, uD: { value: this.scatter }, uPx: { value: 1 }, uFrame: { value: 0 }, uTexel: tex() }, { SAMPLES: 22 });
    this.mCompose = pass(COMPOSE, { tColor: { value: null }, tSSS: { value: null }, tAlbedo: { value: null }, tPrev: { value: null }, uBlend: { value: 1 }, uBack: { value: new THREE.Color() }, uBack2: { value: new THREE.Color() }, uAspect: tex() });
    this.mFinal = pass(FINAL, { tMap: { value: null }, uAspect: tex(), uVignette: { value: .32 }, uFrame: { value: 0 }, uSmooth: tex(), toneMappingExposure: { value: 1 } });
    this.dof = 0; this.focus = new THREE.Vector3(); this.hooks = [];
    this.beforePrepass = [];                             // objects to leave out of the depth prepass
  }

  resize(w, h, dpr) {
    this.base = [Math.max(2, Math.floor(w * dpr)), Math.max(2, Math.floor(h * dpr))];
    for (const k of ['still', 'motion']) this.drop(k);
    this.mFinal.uniforms.uAspect.value.set(this.base[0] / this.base[1], 1);
    this.touch();
  }
  drop(k) { const s = this.sets[k]; if (s) { for (const t of Object.values(s.rt)) t.dispose(); this.sets[k] = null; } }

  /** Buffers for stills are full size; while things move they shrink to whatever keeps the frame rate up. */
  use(kind) {
    let s = this.sets[kind];
    if (!s) {
      const [samples, scale] = kind === 'still' ? [this.quality === 'fast' ? 0 : 4, 1] : TIERS[this.tier], [BW, BH] = this.base, W = Math.max(2, Math.floor(BW * scale)), H = Math.max(2, Math.floor(BH * scale));
      const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }, RT = (o, w = W, h = H) => new THREE.WebGLRenderTarget(w, h, o), acc = kind === 'still' ? { ...near, type: THREE.FloatType } : { type: THREE.HalfFloatType, depthBuffer: false };
      const rt = { depth: RT({ ...near, depthBuffer: true, format: THREE.RedFormat, type: THREE.UnsignedByteType }), ao: RT({ ...near, format: THREE.RedFormat }), ao2: RT({ ...near, format: THREE.RedFormat }), main: RT({ count: 3, type: THREE.HalfFloatType, samples, depthBuffer: true }), sss: RT({ ...near, type: THREE.HalfFloatType }), a: RT(acc), b: RT(acc) };
      rt.depth.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); rt.main.textures[2].type = THREE.UnsignedByteType;
      s = this.sets[kind] = { rt, W, H, samples };
    }
    this.rtDepth = s.rt.depth; this.rtAO = s.rt.ao; this.rtAO2 = s.rt.ao2; this.rtMain = s.rt.main; this.rtSSS = s.rt.sss; this.rtA = s.rt.a; this.rtB = s.rt.b; this.w = s.W; this.h = s.H;
    this.shared.uRes.value.set(s.W, s.H);
    for (const m of [this.mAO, this.mBlur, this.mSSS]) m.uniforms.uTexel.value.set(1 / s.W, 1 / s.H);
    this.mCompose.uniforms.uAspect.value.set(s.W / s.H, 1);
    this.mFinal.uniforms.uSmooth.value.set(s.samples || kind === 'still' ? 0 : 1 / s.W, 1 / s.H);
    return s;
  }

  /**
   * Told how long each moving frame took; settles on the best tier this computer can hold. If a smaller
   * picture is no faster, something else sets the pace (a 30 Hz display, a throttled tab), so go back.
   */
  pace(ms) {
    if (ms > 120 || this.capped) return;
    this.slow = this.slow * .88 + ms * .12;
    if (++this.paced < 24) return;
    const to = t => { this.tier = t; this.paced = 0; this.drop('motion'); };
    if (this.before && this.slow > this.before.ms * .9) { this.capped = true; to(this.before.tier); return; }
    if (this.slow > 21 && this.tier < TIERS.length - 1) { this.before = { ms: this.slow, tier: this.before?.tier ?? this.tier }; this.best = this.tier + 1; to(this.tier + (this.slow > 30 ? 2 : 1) > TIERS.length - 1 ? TIERS.length - 1 : this.tier + (this.slow > 30 ? 2 : 1)); }
    else { this.before = null; if (this.slow < 17.6 && this.paced > 90 && this.tier > this.best) to(this.tier - 1); }
  }

  /** Something changed: restart accumulation. */
  touch() { this.still = 0; }
  get settled() { return this.still >= this.maxStill; }

  blit(material, target) {
    quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(quad, quadCam);
  }

  render({ moving }) {
    const { renderer: r, scene, camera: cam, frame } = this;
    if (moving) this.still = 0;
    if (this.settled) return false;
    const n = this.still, set = this.use(moving ? 'motion' : 'still');
    r.autoClear = true;
    // sub-pixel and lens jitter once things are still
    const keepPos = cam.position.clone(), keepQ = cam.quaternion.clone();
    const [sx, sy] = this.shift || [0, 0], jx = moving ? 0 : halton(n + 1, 2) - .5, jy = moving ? 0 : halton(n + 1, 3) - .5;
    cam.setViewOffset(this.w, this.h, jx + sx * this.w / 2, jy - sy * this.h / 2, this.w, this.h);
    if (this.dof > 0 && n > 0) {
      const a = Math.sqrt((n % 48 + .5) / 48) * this.dof, t = n * 2.39996;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const fd = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2).negate(), dist = Math.max(.02, this.focus.clone().sub(cam.position).dot(fd));
      const aim = cam.position.clone().addScaledVector(fd, dist);
      cam.position.addScaledVector(right, Math.cos(t) * a).addScaledVector(up, Math.sin(t) * a);
      cam.up.copy(up); cam.lookAt(aim); cam.up.set(0, 1, 0);
    }
    cam.updateMatrixWorld();
    for (const f of this.hooks) f(n, frame);

    // 1. depth
    const hidden = this.beforePrepass.filter(o => o.visible);
    hidden.forEach(o => { o.visible = false; });
    scene.overrideMaterial = this.depthMat;
    const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rtDepth); r.render(scene, cam);
    r.shadowMap.autoUpdate = sh; r.shadowMap.needsUpdate = true;
    scene.overrideMaterial = null;
    hidden.forEach(o => { o.visible = true; });
    this.D.tDepth.value = this.rtDepth.depthTexture;
    this.D.uProjInv.value.copy(cam.projectionMatrixInverse);

    // 2. ambient occlusion
    const px = .5 / Math.tan(cam.fov * Math.PI / 360), dist = cam.position.distanceTo(this.focus);
    this.mAO.uniforms.uRadius.value = Math.min(.32, Math.max(.012, dist * .13));
    this.mAO.uniforms.uScale.value = px; this.mAO.uniforms.uFrame.value = n;
    this.blit(this.mAO, this.rtAO);
    let ao = this.rtAO;
    if (n < 6) { this.mBlur.uniforms.tAO.value = this.rtAO.texture; this.blit(this.mBlur, this.rtAO2); ao = this.rtAO2; }
    this.shared.tAO.value = ao.texture; this.shared.uFrame.value = n;

    // 3. lit pass
    r.setClearColor(0, 0);
    r.setRenderTarget(this.rtMain); r.render(scene, cam);
    r.shadowMap.needsUpdate = false;

    // 4. skin diffusion
    const t = this.rtMain.textures;
    this.mSSS.uniforms.tIrr.value = t[1]; this.mSSS.uniforms.uPx.value = px; this.mSSS.uniforms.uFrame.value = n;
    this.blit(this.mSSS, this.rtSSS);

    // 5. compose and accumulate
    const c = this.mCompose.uniforms;
    c.tColor.value = t[0]; c.tSSS.value = this.rtSSS.texture; c.tAlbedo.value = t[2]; c.tPrev.value = this.rtA.texture;
    c.uBlend.value = 1 / (n + 1);
    this.blit(this.mCompose, this.rtB);
    [set.rt.a, set.rt.b] = [set.rt.b, set.rt.a]; this.rtA = set.rt.a;

    // 6. display
    this.mFinal.uniforms.tMap.value = this.rtA.texture; this.mFinal.uniforms.uFrame.value = n;
    this.blit(this.mFinal, null);
    cam.clearViewOffset();
    cam.position.copy(keepPos); cam.quaternion.copy(keepQ); cam.updateMatrixWorld();
    this.frame++;
    if (!moving) this.still++;
    return true;
  }
}
