// Puts the character on screen: applies saved values to geometry and materials, animates, frames views.
import * as THREE from 'three';
import { clamp, lerp, sstep } from './util.js';
import { loadAssets } from './human/assets.js';
import { Human } from './human/human.js';
import { TOES } from './human/foot.js';
import { Fitted, Basics } from './human/fitted.js';
import { buildAnklet, buildEyes, buildFootHair, buildRings } from './human/extras.js';
import { ARTS, FINISHES, METALS, clothMaterial, eyeMaterial, hairMaterial, metalMaterial, nailMaterial, skinMaterial } from './render/materials.js';
import { Pipeline } from './render/pipeline.js';
import { Studio } from './render/studio.js';
import { Poser, actionPose, blankPose } from './pose.js';
import { Rigged } from './camera.js';
import { FOOT_SKIN } from './schema.js';

const TAN = FOOT_SKIN.flatMap(g => g.controls).find(c => c.id === 'tan').options.map(o => o[0]);
const INK = FOOT_SKIN.flatMap(g => g.controls).find(c => c.id === 'ink').options.map(o => o[0]);
const lin = hex => new THREE.Color(hex);

/** Same tone model as the skin shader, for swatches and nail beds. */
export function skinTone(m, warm = 0, blood = .4) {
  const a = [2.77 * m ** 1.66, 2.91 * m ** 1.42, 2.94 * m ** 1.09], b = [.735, .475, .345], w = warm * .5 + .5, k = [.03, .34, .27];
  const t = [lerp(1.03, 1, w), lerp(.97, 1.015, w), lerp(1.08, .84, w)];
  return b.map((v, i) => v * Math.exp(-a[i]) * t[i] * Math.exp(-k[i] * (blood - .4) * (1 - m * .5)));
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true; r.info.autoReset = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(26, 1, .02, 20);
    this.pipeline = new Pipeline(r, this.scene, this.camera);
    this.studio = new Studio(r, this.scene, this.pipeline);
    this.view = new Rigged(this.camera, canvas);
    this.mode = 'body'; this.side = 'R'; this.time = 0; this.idle = 1; this.quiet = 0;
    this.action = null; this.strength = .8; this.speed = 1;
    this.springs = { L: spring(), R: spring() };
    this.dirty = new Set(); this.listeners = new Set(); this.inset = { l: 0, r: 0, t: 0, b: 0 };
    this.view.onStart = () => { this.quiet = 0; };
  }

  async load(progress) {
    const assets = this.assets = await loadAssets(p => progress(p * .72, 'Loading body'));
    progress(.74, 'Loading skin');
    const L = this.texLoader = new THREE.TextureLoader(), aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tex = async (f, srgb = true, wrap = false) => { const t = await L.loadAsync(`assets/tex/${f}`); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    this.tex = tex; this.texCache = {};
    const names = ['light_f', 'light_m', 'dark_f', 'dark_m', 'old_f', 'old_m'], skins = await Promise.all(names.map(n => tex(`skin_${n}.webp`)));
    const maps = { ...Object.fromEntries(names.map((n, i) => [n, skins[i]])), relief: await tex('relief.png', false, true) };
    progress(.82, 'Building anatomy'); await tick();
    const h = this.human = new Human(assets), S = this.pipeline.shared;
    this.scene.add(h.group);
    this.skin = h.body.material = skinMaterial(S, maps, assets.tex);
    for (const s of ['L', 'R']) h.nails[s].forEach(m => { m.material = nailMaterial(S); });
    this.eyeMat = eyeMaterial(S); this.eyes = buildEyes(h, this.eyeMat);
    this.fitted = new Fitted(h); this.basics = new Basics(h);
    this.cloth = { top: clothMaterial(S, { knit: true }), bottom: clothMaterial(S, { knit: true }) };
    this.hairFoot = { L: new THREE.MeshPhysicalMaterial(), R: null };
    this.poser = new Poser(h);
    this.worn = {}; this.extra = {};
    this.stool = new THREE.Mesh(new THREE.CylinderGeometry(.19, .19, 1, 72, 1).translate(0, -.5, 0), clothMaterial(S));
    this.stool.castShadow = this.stool.receiveShadow = true; this.stool.visible = false; this.scene.add(this.stool);
    progress(.9, 'Compiling shaders'); await tick();
  }

  // -------------------------------------------------------------------------------- applying values
  setCharacter(ch) { this.ch = ch; this.poser.set(ch.scene.pose, true); this.invalidate('all'); }
  invalidate(...scopes) { for (const s of scopes) this.dirty.add(s); this.pipeline.touch(); this.quiet = 0; }

  flush() {
    const d = this.dirty; if (!d.size) return false;
    this.dirty = new Set();
    const all = d.has('all'), ch = this.ch, body = all || d.has('body') || d.has('face');
    if (body) {
      this.human.updateBody(ch, this.dragging && !all); this.eyes.update();
      if (this.dragging && !all) this.rough = true;
      for (const f of Object.values(this.worn)) if (f) this.refit(f);
    } else {
      let sides = ['L', 'R'].filter(s => d.has('foot' + s));
      // while a slider moves, only the foot on show keeps up; the other follows on release
      if (this.dragging && this.mode === 'foot' && !this.both) { if (sides.some(s => s !== this.side)) this.lag = true; sides = sides.filter(s => s === this.side); }
      if (sides.length) this.human.updateFeet(ch, sides);
    }
    if (all || body || d.has('skin') || d.has('footL') || d.has('footR') || d.has('footSkin') || d.has('nails')) this.applySkin();
    if (all || d.has('eyes')) this.applyEyes();
    if (all || d.has('hair')) this.applyHair();
    if (all || d.has('outfit') || d.has('mode')) this.applyOutfit();
    for (const s of ['L', 'R']) if (body || d.has('foot' + s) || d.has('jewel' + s)) this.applyJewelry(s);
    if (all || d.has('scene')) this.applyScene();
    if (d.has('pose')) this.poseDirty = true;
    return true;
  }

  /** A slider is being dragged: trade a little accuracy for speed until it is let go. */
  drag(on) {
    if (this.dragging === on) return; this.dragging = on;
    if (!on) { if (this.rough) this.invalidate('body'); if (this.lag) this.invalidate('foot' + (this.side === 'L' ? 'R' : 'L')); this.rough = this.lag = false; }
  }

  applySkin() {
    const { ch } = this, u = this.skin.userData.uniforms, k = ch.skin, b = ch.body;
    const set = (n, v) => { u[n].value = v; };
    set('uSex', b.sex); set('uAge', clamp((b.age - 34) / 42)); set('uMel', k.melanin); set('uWarm', k.undertone); set('uBlood', k.blood); set('uOil', k.oil); set('uPores', k.pores);
    set('uFreckle', k.freckles); set('uMole', k.moles); set('uBlotch', k.blotch); set('uScalp', ch.hair.stubble); set('uLiner', k.liner); set('uTransl', .35 + 1.3 * k.translucency);
    u.uLip.value.set(k.lip); u.uBlush.value.set(k.blush); u.uShadow.value.set(k.shadow); u.uMake.value.set(k.lipAmt * .85, k.lipGloss, k.blushAmt, k.shadowAmt);
    this.pipeline.scatter.set(1.0, .40, .24).multiplyScalar(.001 * (.2 + 1.25 * k.translucency) * lerp(1, .72, k.melanin));
    const AH = this.human.feet.side.L.ankle[1] - this.human.feet.side.L.y0, tone = skinTone(k.melanin * .9, k.undertone, k.blood);
    ['L', 'R'].forEach((s, i) => {
      const f = ch.feet[s].skin;
      u.fA.value[i].set(f.solePale, f.toePink, f.heelPink, f.ballPink); u.fB.value[i].set(f.callusTone, f.callusRough, f.cracks, f.peel); u.fC.value[i].set(f.soleLines, f.prints, f.knuckleLines, f.dry);
      u.fD.value[i].set(f.sweat, f.dirt, f.dust, f.veins); u.fE.value[i].set(f.veinColor, TAN.indexOf(f.tan), f.tanAmt, INK.indexOf(f.ink)); u.fF.value[i].set(f.hair, f.inkFade, AH, 0);
      u.fInk.value[i].set(f.inkColor);
      this.human.nails[s].forEach((m, j) => {
        const n = ch.feet[s].nails[j], v = m.material.userData.uniforms, F = this.human.forms[s][j + 1];
        v.nA.value.set(FINISHES.indexOf(n.finish), ARTS.indexOf(n.art), n.chips, n.grow); v.nB.value.set(n.pink, n.lunula, n.white, n.gloss); v.nC.value.set(n.ridges, n.yellow, n.spots, n.cuticle);
        v.nD.value.set(n.grime, F.bed, F.free, F.halfW); v.nCol.value.set(n.color); v.nAcc.value.set(n.accent); v.nSkin.value.setRGB(...tone);
      });
    });
  }

  applyEyes() {
    const e = this.ch.eyes, u = this.eyeMat.userData.uniforms;
    u.eIris.value.set(e.iris); u.eRing.value.set(e.irisRing); u.eP.value.set(e.irisSize, e.pupil, e.sclera, 0);
    this.wear('brow', e.brow, 'brow', m => m.userData.uniforms.hA.value.set(e.browColor));
    this.wear('lash', e.lash, 'lash', m => { m.userData.uniforms.hA.value.set('#080605'); });
  }
  applyHair() {
    const h = this.ch.hair;
    this.wear('hair', h.style === 'none' ? null : h.style, 'hair', m => { const u = m.userData.uniforms; u.hA.value.set(h.color); u.hB.value.set(h.tips); u.hP.value.set(h.tipAmt, h.shine * (h.style === 'afro01' ? .15 : 1), 0, 1); });
    this.skin.userData.uniforms.uHairTone.value.set(h.color);
  }

  /** Put on a fitted item in a slot, loading its texture the first time. */
  wear(slot, name, kind, tint) {
    const old = this.worn[slot];
    if (old && old.name !== name) { this.human.group.remove(old.mesh); this.worn[slot] = null; }
    if (!name) return;
    const f = this.fitted.get(name), S = this.pipeline.shared;
    if (!f.mesh.material || !f.ready) {
      const cloth = kind === 'cloth';
      f.mesh.material = f.mat ??= cloth ? clothMaterial(S) : hairMaterial(S, null, kind);
      f.mesh.visible = false;
      f.loading ??= (async () => {
        if (cloth) {
          const map = await this.tex(`cloth_${name}.webp`), nm = this.assets.tex.normals.includes(name) ? await this.tex(`cloth_${name}_n.webp`, false) : null;
          f.mat = f.mesh.material = clothMaterial(S, { map, normalMap: nm });
        } else f.mat.userData.uniforms.tH.value = await this.tex(kind === 'hair' ? `hair_${name}.webp` : `card_${name}.webp`, false);
        f.ready = true; f.mesh.visible = cloth || this.mode !== 'foot'; f.tint?.(f.mat); this.pipeline.touch(); this.quiet = 0;
      })();
    }
    f.tint = tint; tint?.(f.mat);
    if (this.worn[slot] !== f) {
      this.worn[slot] = f; this.fitted.update(f); this.human.group.add(f.mesh);
      if (kind !== 'cloth') { f.mesh.renderOrder = kind === 'hair' ? 2 : 3; if (!this.pipeline.beforePrepass.includes(f.mesh)) this.pipeline.beforePrepass.push(f.mesh); }
    }
  }
  refit(f) { f.src ? this.basics.update(f) : this.fitted.update(f); }

  applyOutfit() {
    const o = this.ch.outfit, H = this.human, foot = this.mode === 'foot';
    this.pipeline.shared.uCut.value = foot ? .36 : 0;
    if (foot) return this.stageFoot();
    const tint = c => m => m.userData.uniforms.cTint.value.set(c), hidden = new Uint8Array(H.fullIndex.length / 3);
    for (const s of ['hair', 'brow', 'lash']) if (this.worn[s]) this.worn[s].mesh.visible = this.worn[s].ready;
    for (const m of this.eyes.eyes) m.visible = true;
    const cage = this.assets.human.arrays.triCageFace, hideCage = list => { const set = new Set(list); for (let t = 0; t < cage.length; t++) if (set.has(cage[t])) hidden[t] = 1; };
    for (const kind of ['top', 'bottom']) {
      const old = this.worn[kind], style = o.set === 'basics' ? o[kind] : null, m = style && this.basics.make(kind, style, this.cloth[kind]);
      if (old && old !== m) { H.group.remove(old.mesh); this.worn[kind] = null; }
      if (m) {
        this.cloth[kind].userData.uniforms.cTint.value.set(o[kind + 'Color']);
        if (this.worn[kind] !== m) { this.worn[kind] = m; this.basics.update(m); H.group.add(m.mesh); }
        for (let t = 0; t < hidden.length; t++) if (m.hide[t]) hidden[t] = 1;
      }
    }
    if (o.set !== 'basics') { this.wear('outfit', o.set, 'cloth', tint(o.tint)); hideCage(this.worn.outfit.hide); } else this.wear('outfit', null);
    const shoes = this.mode !== 'foot' && o.shoes !== 'none' ? o.shoes : null;
    this.wear('shoes', shoes, 'cloth', tint('#ffffff'));
    if (shoes) { hideCage(this.worn.shoes.hide); for (const s of ['L', 'R']) { const a = H.triStart[s] / 3, n = H.tris[s].length / 3, m = H.feet.side[s]; for (let t = 0; t < n; t++) if (m.h[H.tris[s][t * 3] - m.from] < .075) hidden[a + t] = 1; } }
    for (const s of ['L', 'R']) { for (const m of H.nails[s]) m.visible = !shoes; const e = this.extra[s]; if (e) for (const m of Object.values(e)) if (m) m.visible = !shoes; }
    H.hide(hidden);
  }

  /** Foot view: only the lower legs, or one of them, on an empty floor. */
  stageFoot() {
    const H = this.human, one = !this.both, keep = this.side;
    for (const k of ['top', 'bottom', 'outfit', 'shoes']) if (this.worn[k]) { H.group.remove(this.worn[k].mesh); this.worn[k] = null; }
    for (const s of ['hair', 'brow', 'lash']) if (this.worn[s]) this.worn[s].mesh.visible = false;
    for (const m of this.eyes.eyes) m.visible = false;
    this.legTris ??= (() => { const { ref, side } = H.feet, T = H.tris.all, n = T.length / 3, f = new Uint8Array(n); for (let t = 0; t < n; t++) { const v = T[t * 3] * 3; f[t] = ref[v + 1] - side.L.y0 > .53 ? 0 : ref[v] > 0 ? 1 : 2; } return f; })();
    const F = this.legTris, hidden = new Uint8Array(F.length), other = one ? (keep === 'L' ? 2 : 1) : 9;
    for (let t = 0; t < F.length; t++) hidden[t] = !F[t] || F[t] === other ? 1 : 0;
    H.hide(hidden);
    for (const s of ['L', 'R']) { const on = !one || s === keep; for (const m of H.nails[s]) m.visible = on; for (const m of Object.values(this.extra[s] || {})) if (m) m.visible = on; }
  }

  applyJewelry(s) {
    const e = this.extra[s] ??= {}, f = this.ch.feet[s], j = f.jewelry, H = this.human, S = this.pipeline.shared;
    for (const m of Object.values(e)) if (m) { H.group.remove(m); m.geometry.dispose(); m.material.dispose(); }
    const metal = k => metalMaterial(S, METALS[k][0], METALS[k][1]);
    e.anklet = buildAnklet(H, s, j, ['chain', 'cuff'].includes(j.anklet) ? metal(j.ankletMetal) : metalMaterial(S, j.ankletColor, j.anklet === 'cord' ? .85 : .3, 0));
    e.rings = buildRings(H, s, j, metal(j.ringMetal));
    e.hair = buildFootHair(H, s, f.skin, metalMaterial(S, f.skin.hairColor, .55, 0));
    for (const m of Object.values(e)) if (m) { m.visible = this.mode === 'foot' ? this.both || s === this.side : !this.worn.shoes; H.group.add(m); }
  }

  applyScene() {
    const s = this.ch.scene;
    const was = this.poser.to; this.poser.set(s.pose);
    if (was !== this.poser.to && this.mode === 'body' && this.raf) {      // look at where the body is going, while it gets there
      const { mix } = this.poser; this.poser.mix = 1; this.poser.apply(this.ch.feet); this.frame(); this.poser.mix = mix; this.poser.apply(this.ch.feet);
    }
    this.studio.angle = s.lightAngle; this.studio.set(s.light); this.studio.backdrop(s.backdrop, s.exposure);
    this.dof = s.dof;
  }

  // -------------------------------------------------------------------------------- framing
  setMode(mode, side = this.side) {
    const was = this.mode, whose = this.side;
    this.mode = mode; this.side = side;
    const V = this.view;
    V.limits = mode === 'foot' ? { min: .055, max: 1.4, low: -1.5, high: 1.24 }      // short of straight down, where the leg would be in the way
      : mode === 'face' ? { min: .28, max: 2.2, low: -.6, high: 1.2 } : { min: .6, max: 6.5, low: -.12, high: 1.35 };
    V.goal.el = clamp(V.goal.el, V.limits.low, V.limits.high);
    if ((was === 'foot') !== (mode === 'foot') || (mode === 'foot' && whose !== side)) { this.invalidate('mode'); this.flush(); }
    if (was !== mode || (mode === 'foot' && whose !== side)) this.frame();
  }
  setBoth(on) { this.both = on; this.invalidate('mode'); this.frame(this.viewName); }
  setQuality(q) { this.pipeline.quality = q; this.resize(); }
  /** Turn to a side of the body or face without changing the distance. */
  face(name) { this.frame(); this.view.fly({ az: { front: 0, turn: .55, side: Math.PI / 2, back: Math.PI }[name] }); }
  height() { const P = this.human.P; if (this.heightOf !== this.human.version) { let top = -9; for (let i = 1; i < this.human.shape.range.body[1] * 3; i += 3) if (P[i] > top) top = P[i]; this.tall = top; this.heightOf = this.human.version; } return this.tall - Math.min(this.human.info.L.floor, this.human.info.R.floor); }
  /** Which way a drag on screen bends a toe, from the current camera. */
  pull(s) { const f = this.footFrame(s), up = new THREE.Vector3(0, 1, 0).applyQuaternion(f.q), side = new THREE.Vector3(1, 0, 0).applyQuaternion(f.q), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(f.q), cu = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1), cr = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0); return { curl: up.dot(cu) - .35 * fwd.dot(cu) >= 0 ? 1 : -1, splay: (side.dot(cr) >= 0 ? 1 : -1) * (s === 'L' ? 1 : -1) }; }

  footFrame(s = this.side) {
    const R = this.human.rig, w = b => new THREE.Vector3().setFromMatrixPosition(R.bone(`${b}.${s}`).matrixWorld);
    const q = new THREE.Quaternion().setFromRotationMatrix(R.bone('foot.' + s).matrixWorld), ankle = w('foot'), ball = w('toe3-1'), tip = this.toeTip(s, 2);
    return { q, ankle, ball, tip, center: ankle.clone().lerp(tip, .56).add(new THREE.Vector3(0, -.02, 0).applyQuaternion(q)) };
  }
  toeTip(s, i) {
    const R = this.human.rig, id = R.i(`toe${i + 1}-${i ? 3 : 2}.${s}`);
    return R.tail[id].clone().sub(R.head[id]).applyMatrix4(R.bones[id].matrixWorld);
  }

  /** Frame the current subject, or a named view of the foot. */
  frame(name, instant) {
    this.human.group.updateMatrixWorld(true);
    const V = this.view, fov = this.camera.fov * Math.PI / 180, free = 1 - (this.inset.l + this.inset.r) / this.canvas.clientWidth, tall = Math.max(.3, 1 - (this.inset.t + this.inset.b) / this.canvas.clientHeight), aspect = this.camera.aspect * Math.max(free, .3), fit = (w, h) => Math.max(h / 2 / Math.tan(fov / 2) / tall, w / 2 / Math.tan(fov / 2) / aspect);
    const R = this.human.rig, at = b => new THREE.Vector3().setFromMatrixPosition(R.bone(b).matrixWorld);
    if (this.mode === 'body') { const top = at('head').y + .2, lo = this.poser.to.seat ? .0 : 0; V.fly({ target: new THREE.Vector3(at('root').x, (top + lo) / 2, at('root').z + (this.poser.to.seat ? .18 : 0)), az: .42, el: .06, dist: fit(1.0, (top - lo) * 1.14) }, instant); return; }
    if (this.mode === 'face') { V.fly({ target: at('head').add(new THREE.Vector3(0, .050, .05)), az: .45, el: .04, dist: fit(.27, .37) }, instant); return; }
    const f = this.footFrame(), m = this.side === 'L' ? 1 : -1, foot = this.human.info[this.side];
    const views = { hero: [[.62 * m, .62, .85], .30], top: [[0, .90, .38], .30], sole: [[0, -1, .10], .31], front: [[0, .30, 1], .19], toes: [[.12 * m, .75, .72], .155], heel: [[0, .16, -1], .19], inner: [[-1, .14, .05], .30], outer: [[1, .16, .05], .30], nails: [[.0, .92, .42], .115], under: [[-.25 * m, -.72, .72], .22] };
    const side = name === 'inner' || name === 'outer', [d, size] = views[name] || views.hero, v = new THREE.Vector3(...d); if (side) v.x *= m;
    this.viewName = name || 'hero'; let apart = 0;
    if (this.both && !side) {                              // both feet: look down the middle, from far enough back
      const o = this.footFrame(this.side === 'L' ? 'R' : 'L'); apart = f.center.distanceTo(o.center);
      for (const k of ['ankle', 'ball', 'tip', 'center']) f[k].lerp(o[k], .5);
      f.q.slerp(o.q, .5); v.x *= .5;
    }
    v.normalize().applyQuaternion(f.q);
    const t = ['toes', 'front', 'nails', 'under'].includes(name) ? f.ball.clone().lerp(f.tip, .62) : name === 'heel' ? f.ankle.clone().add(new THREE.Vector3(0, -.03, -.01)) : f.center;
    V.fly({ target: t, az: Math.atan2(v.x, v.z), el: clamp(Math.asin(v.y), V.limits.low, V.limits.high), dist: fit(size * 1.02 + apart, size * 1.12 + apart * .2) * (foot.length / .235) }, instant);
  }
  /** Glide to one toe. */
  frameToe(i) {
    const f = this.footFrame(), v = new THREE.Vector3((this.side === 'L' ? 1 : -1) * .15, .80, .62).normalize().applyQuaternion(f.q);
    this.view.fly({ target: this.toeTip(this.side, i).add(new THREE.Vector3(0, 0, -.008).applyQuaternion(f.q)), az: Math.atan2(v.x, v.z), el: Math.asin(v.y), dist: i ? .15 : .19 });
  }

  /** Which toe is under the pointer? Distance from the view ray to each toe's axis. */
  pickToe(x, y) {
    const r = this.canvas.getBoundingClientRect(), o = this.view.offset, ndc = new THREE.Vector2((x - o.x - r.left) / r.width * 2 - 1, 1 - (y - o.y - r.top) / r.height * 2);
    const ray = new THREE.Raycaster(); this.camera.updateMatrixWorld(); ray.setFromCamera(ndc, this.camera);
    let best = null;
    for (const s of ['L', 'R']) for (let i = 0; i < 5; i++) {
      const a = new THREE.Vector3().setFromMatrixPosition(this.human.rig.bone(`toe${i + 1}-1.${s}`).matrixWorld), b = this.toeTip(s, i), p = new THREE.Vector3();
      a.lerp(b, .35);
      const d = Math.sqrt(ray.ray.distanceSqToSegment(a, b, p)), rad = i ? .0085 : .0135;
      if (d < rad) { const z = p.distanceTo(this.camera.position); if (!best || z < best.z) best = { side: s, toe: i, z }; }
    }
    return best;
  }

  // -------------------------------------------------------------------------------- frame loop
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    const cap = { fast: 1.0, high: 1.5, ultra: 2 }[this.pipeline.quality], px = { fast: 1.4e6, high: 3.2e6, ultra: 6e6 }[this.pipeline.quality];
    const dpr = Math.min(devicePixelRatio || 1, cap, Math.sqrt(px / (w * h)));
    this.renderer.setPixelRatio(1); this.renderer.setSize(Math.floor(w * dpr), Math.floor(h * dpr), false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.pipeline.resize(w, h, dpr); this.dpr = dpr; this.insetView();
  }
  /** Shift the picture so the subject sits in the middle of the area the panels leave free. */
  insetView() {
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight, i = this.inset, dx = (i.l - i.r) / 2, dy = (i.t - i.b) / 2;
    this.view.offset.set(dx, dy); this.camera.userData.shift = [-dx / W, -dy / H]; this.pipeline.shift = [-dx / W * 2, dy / H * 2]; this.pipeline.touch();
  }

  play(name) { this.action = this.action === name ? null : name; this.actBoth = this.both; this.actionTime = 0; this.quiet = 0; }

  step(dt) {
    this.time += dt; this.quiet += dt;
    let moving = this.flush();
    const cam = this.view.update(dt); moving = cam || moving;
    if (this.poser.mix < 1) { this.poser.mix = Math.min(1, this.poser.mix + dt * 1.5); moving = true; if (this.poser.mix >= 1) this.onPose?.(); }

    // toes: actions set targets, springs give them weight
    const want = { L: blankPose(), R: blankPose() };
    if (this.action) { this.actionTime += dt * this.speed; for (const s of this.actBoth ? ['L', 'R'] : [this.side]) actionPose(this.action, this.actionTime + (s === 'L' ? 0 : .07), this.strength, want[s]); }
    if (this.grab) { const g = this.grab, w = want[g.side]; w.curl[g.toe] += g.curl; w.splay[g.toe] += g.splay; for (const n of [g.toe - 1, g.toe + 1]) if (n >= 0 && n < 5) { w.curl[n] += g.curl * (g.toe && n ? .32 : .08); } }
    let toes = false;
    for (const s of ['L', 'R']) toes = this.springs[s].step(want[s], this.poser.dyn[s], dt) || toes;
    toes = toes || !!this.action || !!this.grab;

    // breathing eases out when nobody is touching anything, so the still can refine
    const wantIdle = this.ch?.scene.breathe && this.mode !== 'foot' && this.quiet < 7 ? 1 : 0;
    this.idle += (wantIdle - this.idle) * (1 - Math.exp(-dt * 1.1)); if (this.idle < .004) this.idle = 0; if (this.mode === 'foot') this.idle = 0;
    this.phase = (this.phase || 0) + dt * this.idle;
    const alive = this.idle > 0;
    if (moving || toes || alive || this.poseDirty) { this.poser.apply(this.ch.feet, Math.sin(this.phase * 1.55) * .9 * this.idle, this.phase); this.poseDirty = false; this.placeStool(); }
    moving = moving || toes || alive;
    const ground = this.human.group.position.y;
    if (ground !== this.lastGround) { this.lastGround = ground; moving = true; }

    if (moving || this.pipeline.still === 0) {
      const foot = this.mode === 'foot', f = foot ? this.footFrame() : null, focus = foot ? f.center : this.mode === 'face' ? new THREE.Vector3().setFromMatrixPosition(this.human.rig.bone('head').matrixWorld).add(new THREE.Vector3(0, .05, 0)) : new THREE.Vector3(0, .85, 0);
      const r = foot ? clamp(this.view.dist * .32, .15, .45) : this.mode === 'face' ? .32 : 1.15;
      this.studio.turn = foot ? this.lightTurn(f) : 0;
      this.studio.frameOn(focus, r); this.studio.follow(this.camera, focus);
      this.pipeline.focus.copy(this.view.target); this.pipeline.dof = (this.dof || 0) * this.view.dist * .028;
    }
    // seen from below, the calf would fill the view behind the sole: let it dissolve sooner
    if (this.mode === 'foot') this.pipeline.shared.uCut.value = lerp(.36, .19, sstep(.1, .8, -this.view.el_)) + .17 * sstep(.6, 1.0, this.view.dist) * sstep(.1, .5, this.view.el_);
    const drew = this.pipeline.render({ moving }); this.moved = moving && this.wasMoving; this.wasMoving = moving;
    for (const l of this.listeners) l(drew);
    return drew;
  }
  placeStool() {
    const on = this.poser.to.seat && this.mode !== 'foot' && this.poser.mix >= 1; this.stool.visible = !!on; if (!on) return;
    const R = this.human.rig, w = this.ch.body.weight, a = new THREE.Vector3().setFromMatrixPosition(R.bone('upperleg01.L').matrixWorld), y = a.y - .072 - .05 * w;
    this.stool.position.set(0, y, a.z - .045); this.stool.scale.set(1, y, 1); this.stool.material.userData.uniforms.cTint.value.copy(this.studio.floorMat.color).multiplyScalar(.75);
  }
  /** In foot view the lamps follow the camera part of the way round, so no angle is left in the dark. */
  lightTurn() { return this.view.az * 180 / Math.PI * .8; }

  run() {
    let last = performance.now();
    const loop = now => { const ms = now - last, dt = Math.min(.05, ms / 1000); last = now; this.step(dt); if (this.moved) this.pipeline.pace(ms); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  /** A small framed picture of the face or foot, leaving the current view as it was. */
  capture(mode, w, h, frames) {
    const V = this.view, g = V.goal, keep = { mode: this.mode, target: g.target.clone(), az: g.az, el: g.el, dist: g.dist, inset: this.inset, action: this.action, both: this.both };
    this.action = null; this.both = false; this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.insetView();
    if (this.mode !== mode) this.setMode(mode); else this.invalidate('mode');
    this.frame(undefined, true); this.step(0); this.step(0);
    const c = this.still(w, h, frames);
    this.action = keep.action; this.both = keep.both; this.inset = keep.inset; this.insetView();
    if (this.mode !== keep.mode) this.setMode(keep.mode); else this.invalidate('mode');
    V.fly(keep, true);
    return c;
  }
  /** What is on screen, without the panels' offset, at high resolution. */
  async photo() {
    cancelAnimationFrame(this.raf);
    const inset = this.inset, W = this.canvas.clientWidth, H = this.canvas.clientHeight, dpr = Math.min(3, Math.sqrt(7e6 / (W * H))), quality = this.pipeline.quality;
    this.pipeline.quality = 'fast';                      // the jittered frames already smooth every edge
    this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.insetView();
    this.renderer.setSize(Math.floor(W * dpr), Math.floor(H * dpr), false); this.pipeline.resize(W, H, dpr);
    for (let i = 0; i < this.pipeline.maxStill; i++) { this.pipeline.render({ moving: false }); if (i % 6 === 5) await new Promise(r => setTimeout(r)); }
    const blob = await new Promise(r => this.canvas.toBlob(r, 'image/png'));
    this.inset = inset; this.pipeline.quality = quality; this.resize(); this.run();
    return blob;
  }

  /** Render a refined still and return it as a canvas. */
  still(w, h, frames = 48) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    this.pipeline.touch();
    for (let i = 0; i < frames; i++) this.pipeline.render({ moving: false });
    const s = this.canvas, k = Math.max(w / s.width, h / s.height), sw = w / k, sh = h / k, cx = s.width / 2 + this.view.offset.x * this.dpr;
    c.getContext('2d').drawImage(s, clamp(cx - sw / 2, 0, s.width - sw), (s.height - sh) / 2, sw, sh, 0, 0, w, h);
    return c;
  }
}

function spring() {
  const keys = ['spread', 'point', 'roll', 'turn', 'arch'], v = blankPose();
  return {
    step(target, x, dt) {
      let e = 0; const n = Math.max(1, Math.ceil(dt / .008)), h = dt / n;
      const go = (tx, x0, v0, w, z) => { for (let i = 0; i < n; i++) { v0 += (w * w * (tx - x0) - 2 * z * w * v0) * h; x0 += v0 * h; } e += Math.abs(tx - x0) + Math.abs(v0) * .05; return [x0, v0]; };
      for (let k = 0; k < 5; k++) { const w = 21 + k * 1.4; [x.curl[k], v.curl[k]] = go(target.curl[k], x.curl[k], v.curl[k], w, .62); [x.splay[k], v.splay[k]] = go(target.splay[k], x.splay[k], v.splay[k], w, .7); }
      for (const k of keys) [x[k], v[k]] = go(target[k], x[k], v[k], 13, .85);
      if (e < 2e-3) { let zero = 0; for (let k = 0; k < 5; k++) { zero += Math.abs(x.curl[k] - target.curl[k]); x.curl[k] = target.curl[k]; x.splay[k] = target.splay[k]; v.curl[k] = v.splay[k] = 0; } for (const k of keys) { zero += Math.abs(x[k] - target[k]); x[k] = target[k]; v[k] = 0; } return zero > 0; }
      return true;
    },
  };
}
const tick = () => new Promise(r => setTimeout(r, 20));
