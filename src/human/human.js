// Owns the character's geometry: shapes the body, sculpts the feet, grows nails, and keeps the
// skinned meshes up to date. Materials and lights live in src/render.
import * as THREE from 'three';
import { clamp, normals } from '../util.js';
import { BODY, FACE } from '../schema.js';
import { Shape, macroWeights, pairWeight } from './shape.js';
import { Rig } from './skeleton.js';
import { FootSculptor, TOES } from './foot.js';
import { addRelief, buildNail, callusMasks, nailIndex, nailVertexCount, NailForm } from './relief.js';

export const REF = { ...macroWeights({ sex: .5, age: 25, muscle: .5, weight: .5, height: .5, proportions: .5, african: 0, asian: 0, caucasian: 1 }) };

export function targetWeights(ch) {
  const w = macroWeights(ch.body);
  for (const [groups, vals] of [[BODY, ch.body], [FACE, ch.face]]) {
    for (const g of groups) for (const c of g.controls) if (c.pos) pairWeight(w, vals[c.id], c.neg, c.pos);
  }
  const f = ch.face;
  if (f.headShape !== 'none') w[`head-${f.headShape}`] = f.headShapeAmt;
  if (f.smile) { w['expr-mouth-corner-puller'] = f.smile * .62; w['expr-mouth-elevation'] = f.smile * .12; }
  w['expr-eye-left-slit'] = w['expr-eye-right-slit'] = .16 + f.smile * .2;                 // eyes at rest are not wide open
  return w;
}

export class Human {
  constructor(assets) {
    const { human } = assets;
    this.assets = assets;
    this.shape = new Shape(assets);
    this.rig = new Rig(human);
    this.group = new THREE.Group();
    this.group.add(this.rig.root);

    const { index, dup } = human.arrays, nF = human.nFine;
    this.nFine = nF;
    this.dup = dup;
    this.nRender = nF + dup.length;
    const fineTris = new Uint32Array(index.length);
    for (let i = 0; i < index.length; i++) fineTris[i] = index[i] < nF ? index[i] : dup[index[i] - nF];
    const [tb, tl, tr] = human.partTris.map(n => n * 3);
    this.tris = { all: fineTris, body: fineTris.subarray(0, tb), L: fineTris.subarray(tb, tb + tl), R: fineTris.subarray(tb + tl, tb + tl + tr) };
    this.triStart = { body: 0, L: tb, R: tb + tl };

    this.refWeights = REF;
    this.feet = new FootSculptor(this.shape, this.rig, this.tris, REF);
    this.callus = { L: callusMasks(this.feet.side.L), R: callusMasks(this.feet.side.R) };

    this.smooth = new Float32Array(nF * 3);              // body surface before foot sculpting
    this.P = new Float32Array(nF * 3);
    this.N = new Float32Array(nF * 3);
    this.scratchN = new Float32Array(nF * 3);
    this.buildGeometry();
    this.buildNails();
    this.info = {};
  }

  /** Extend a per-fine-vertex array with the UV-seam copies. */
  seam(src, size, Type = Float32Array) {
    const out = new Type(this.nRender * size);
    out.set(src);
    this.copySeam(out, size);
    return out;
  }
  copySeam(a, size) {
    const { dup, nFine: n } = this;
    for (let i = 0; i < dup.length; i++) for (let c = 0; c < size; c++) a[(n + i) * size + c] = a[dup[i] * size + c];
  }

  buildGeometry() {
    const { human } = this.assets, A = human.arrays, nF = this.nFine, g = this.geometry = new THREE.BufferGeometry();
    const attr = (name, arr, size, norm = false) => { g.setAttribute(name, new THREE.BufferAttribute(arr, size, norm)); return arr; };
    this.gPos = attr('position', new Float32Array(this.nRender * 3), 3);
    this.gNrm = attr('normal', new Float32Array(this.nRender * 3), 3);
    const uv = new Float32Array(A.uv.length);
    for (let i = 0; i < uv.length; i++) uv[i] = A.uv[i] / 65535;
    attr('uv', uv, 2);
    attr('skinIndex', this.seam(A.skinIndex, 4, Uint8Array), 4);
    attr('skinWeight', this.seam(A.skinWeight, 4, Uint16Array), 4, true);

    // anatomy the shader paints with
    const rest = new Float32Array(nF * 4), foot = new Float32Array(nF * 4), toe = new Float32Array(nF * 4), spot = new Float32Array(nF * 4);
    const ref = this.feet.ref, k = human.thicknessScale / 65535 * .1;
    // Rest space is shared by body and feet so patterns run across the ankle without a seam: mirrored x
    // measured from the ankle, height from the ground, depth from the heel, then the true signed x.
    const F0 = this.feet.side.L;
    for (let i = 0; i < nF; i++) {
      const x = ref[i * 3];
      rest.set([Math.abs(x) - F0.ankle[0], ref[i * 3 + 1] - F0.y0, ref[i * 3 + 2] - F0.z0, x], i * 4);
      spot[i * 4 + 3] = A.thickness[i] * k;
    }
    for (const s of ['L', 'R']) {
      const m = this.feet.side[s];
      for (let i = 0; i < m.n; i++) {
        const o = (m.from + i) * 4;
        foot.set([m.u[i], m.v[i], m.plantar[i], m.foot[i]], o);
        toe.set([m.t[i], m.dorsal[i], m.side[i], m.toeId[i]], o);
      }
    }
    this.spot = spot;
    attr('aRest', this.seam(rest, 4), 4);
    attr('aFoot', this.seam(foot, 4), 4);
    attr('aToe', this.seam(toe, 4), 4);
    this.gSpot = attr('aSpot', this.seam(spot, 4), 4);
    const rn = new Int8Array(nF * 4);
    for (let i = 0; i < nF; i++) for (let c = 0; c < 3; c++) rn[i * 4 + c] = Math.round(this.feet.refNormal[i * 3 + c] * 127);
    attr('aRestN', this.seam(rn, 4, Int8Array), 4, true);
    this.fullIndex = new Uint32Array(A.index);
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(A.index), 1));
    const [, tl] = human.partTris.map(n => n * 3);
    this.body = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ color: 0xc89878, roughness: .5 }));
    this.body.name = 'body';
    this.body.frustumCulled = false;
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.bind(this.rig.skeleton, new THREE.Matrix4());
    this.group.add(this.body);
  }

  buildNails() {
    this.nails = {};
    const idx = nailIndex(), flipped = idx.slice();
    for (let i = 0; i < idx.length; i += 3) { flipped[i + 1] = idx[i + 2]; flipped[i + 2] = idx[i + 1]; }
    for (const s of ['L', 'R']) {
      this.nails[s] = TOES.map(k => {
        const g = new THREE.BufferGeometry(), n = nailVertexCount;
        for (const [name, size] of [['position', 3], ['normal', 3], ['aNail', 4], ['skinWeight', 4]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
        g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4), 4));
        g.setIndex(s === 'L' ? idx : flipped);
        const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ color: 0xe8c0b0, roughness: .25 }));
        mesh.name = `nail${s}${k}`;
        mesh.userData = { side: s, toe: k, nail: true };
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.bind(this.rig.skeleton, new THREE.Matrix4());
        this.group.add(mesh);
        this.weighNail(g, s, k);
        return mesh;
      });
    }
  }

  /** Nails follow the same bones as the skin at their root, so they never slide. */
  weighNail(g, s, k) {
    const m = this.feet.side[s], pt = m.patch[k], si = this.assets.human.arrays.skinIndex, sw = this.assets.human.arrays.skinWeight;
    const acc = new Map(), nu = 41;
    for (const o of [18 * nu + 20, 24 * nu + 14, 24 * nu + 26, 30 * nu + 20]) for (let j = 0; j < 3; j++) {
      const v = pt.idx[o * 3 + j];
      for (let c = 0; c < 4; c++) if (sw[v * 4 + c]) acc.set(si[v * 4 + c], (acc.get(si[v * 4 + c]) || 0) + sw[v * 4 + c] * pt.w[o * 3 + j]);
    }
    const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, b) => a + b[1], 0);
    while (top.length < 4) top.push([0, 0]);
    for (let i = 0; i < nailVertexCount; i++) top.forEach(([b, w], c) => { g.attributes.skinIndex.array[i * 4 + c] = b; g.attributes.skinWeight.array[i * 4 + c] = w / sum; });
  }

  // ------------------------------------------------------------------------------------- updates
  /** Body or face changed: everything downstream follows. */
  updateBody(ch, quick = false) {
    this.shape.morph(targetWeights(ch));
    if (quick && this.restHead) return this.quickBody();
    this.rig.fit(this.shape);
    this.restHead = this.rig.head.map(v => v.clone());
    this.restTail = this.rig.tail.map(v => v.clone());
    this.shape.refine(this.smooth, [0, this.nFine]);
    this.P.set(this.smooth);
    normals(this.P, this.tris.all, this.N, [0, this.nFine]);
    this.updateFeet(ch, ['L', 'R'], true);
  }

  /** While a body slider moves, the feet keep their last sculpted shape and ride along. */
  quickBody() {
    const { rig, P, smooth } = this, old = this.oldSmooth ??= new Float32Array(smooth.length), h0 = this.restHead, t0 = this.restTail, H = rig.head.map(v => v.clone()), T = rig.tail.map(v => v.clone());
    old.set(smooth);
    rig.fit(this.shape);
    this.restHead = rig.head.map(v => v.clone()); this.restTail = rig.tail.map(v => v.clone());
    rig.defs.forEach((d, i) => { if (/^toe/.test(d.name)) { rig.head[i].copy(H[i]).add(this.restHead[i]).sub(h0[i]); rig.tail[i].copy(T[i]).add(this.restTail[i]).sub(t0[i]); } });
    this.shape.refine(smooth, [0, this.nFine]);
    for (let i = 0; i < P.length; i++) P[i] += smooth[i] - old[i];
    for (const s of ['L', 'R']) this.nails[s].forEach((mesh, i) => {
      const k = rig.i(`toe${i + 1}-${i ? 3 : 2}.${s}`), a = mesh.geometry.attributes.position, dx = this.restHead[k].x - h0[k].x, dy = this.restHead[k].y - h0[k].y, dz = this.restHead[k].z - h0[k].z;
      for (let q = 0; q < a.array.length; q += 3) { a.array[q] += dx; a.array[q + 1] += dy; a.array[q + 2] += dz; }
      a.needsUpdate = true;
    });
    normals(P, this.tris.all, this.N, [0, this.nFine]);
    rig.bind();
    this.upload(null);
  }

  updateFeet(ch, sides = ['L', 'R'], bodyToo = false) {
    const stand = this.standing !== false;
    for (const s of sides) {
      const foot = ch.feet[s], m = this.feet.side[s], range = [m.from, m.to];
      // the sculptor reads joints of the unsculpted body
      for (const d of this.rig.defs) if (d.name.endsWith('.' + s) && /^(toe|foot)/.test(d.name)) { const i = this.rig.i(d.name); this.rig.head[i].copy(this.restHead[i]); this.rig.tail[i].copy(this.restTail[i]); }
      const b = this.feet.build(s, foot, this.smooth, this.N);
      for (let i = m.from; i < m.to; i++) { const o = i * 3; this.P[o] = b.P[o] * m.sx; this.P[o + 1] = b.P[o + 1]; this.P[o + 2] = b.P[o + 2]; }
      const forms = [null, ...TOES.map(k => new NailForm(m, k, foot.nails[k - 1]))];
      normals(this.P, this.tris[s], this.scratchN, range);
      addRelief(m, this.callus[s], foot, forms, this.P, this.scratchN, this.spot, m.sx);
      if (stand) this.settle(m);
      normals(this.P, this.tris[s], this.scratchN, range);
      this.N.set(this.scratchN.subarray(m.from * 3, m.to * 3), m.from * 3);
      this.nails[s].forEach((mesh, i) => {
        const g = mesh.geometry, pos = g.attributes.position.array;
        buildNail(forms[i + 1], pos, g.attributes.aNail.array, 0);
        if (m.sx < 0) for (let q = 0; q < pos.length; q += 3) pos[q] = -pos[q];
        if (stand) this.settleNail(m, pos);
        g.computeVertexNormals();
        g.attributes.position.needsUpdate = g.attributes.aNail.needsUpdate = g.attributes.normal.needsUpdate = true;
      });
      const R = this.rig, put = (v, p) => v.set(p[0] * m.sx, p[1], p[2]);
      for (const k of TOES) {
        const j = b.joints[k], names = k === 1 ? ['toe1-1', 'toe1-2'] : [`toe${k}-1`, `toe${k}-2`, `toe${k}-3`];
        names.forEach((q, i) => { const id = R.i(`${q}.${s}`); put(R.head[id], j[i]); put(R.tail[id], j[i + 1]); });
      }
      this.info[s] = this.measureFoot(m);
      this.forms ??= {}; this.forms[s] = forms;
      this.spines ??= {}; this.spines[s] = b.spec;
    }
    this.rig.bind();
    this.upload(bodyToo ? null : sides);
  }

  /** Weight on the foot: skin that would press through the floor spreads flat against it. */
  settle(m) {
    const P = this.P;
    let lo = 1e9;
    for (let i = m.from; i < m.to; i++) lo = Math.min(lo, P[i * 3 + 1]);
    const g = m.floor = lo + .0016, c = .0022;
    for (let i = m.from; i < m.to; i++) {
      const y = P[i * 3 + 1];
      if (y < g + c) { const t = Math.max(-1, (y - g) / c); P[i * 3 + 1] = g + c * (t + 1) * (t + 1) / 4; }
    }
  }
  settleNail(m, pos) { for (let i = 1; i < pos.length; i += 3) if (pos[i] < m.floor + .0002) pos[i] = m.floor + .0002; }

  measureFoot(m) {
    let z0 = 1e9, z1 = -1e9, y0 = 1e9, x0 = 1e9, x1 = -1e9, arch = 0;
    for (let i = 0; i < m.n; i++) {
      const o = (m.from + i) * 3, x = this.P[o], y = this.P[o + 1], z = this.P[o + 2];
      z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y);
      if (m.v[i] > .55 && m.v[i] < .8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    }
    for (let i = 0; i < m.n; i++) if (m.v[i] > .36 && m.v[i] < .48 && m.u[i] > .1 && m.u[i] < .3 && m.plantar[i] > .6) arch = Math.max(arch, this.P[(m.from + i) * 3 + 1] - y0);
    return { length: z1 - z0, width: x1 - x0, floor: y0, arch, box: [x0, x1, y0, z0, z1] };
  }

  upload(sides) {
    this.version = (this.version || 0) + 1;
    const G = this.geometry.attributes, nF = this.nFine;
    if (sides) {
      for (const s of sides) {
        const m = this.feet.side[s], a = m.from * 3, b = m.to * 3;
        this.gPos.set(this.P.subarray(a, b), a); this.gNrm.set(this.N.subarray(a, b), a); this.gSpot.set(this.spot.subarray(m.from * 4, m.to * 4), m.from * 4);
      }
    } else { this.gPos.set(this.P); this.gNrm.set(this.N); this.gSpot.set(this.spot); }
    this.copySeam(this.gPos, 3); this.copySeam(this.gNrm, 3); this.copySeam(this.gSpot, 4);
    G.position.needsUpdate = G.normal.needsUpdate = G.aSpot.needsUpdate = true;
  }

  /** Hide skin that clothes cover. `hidden` has one flag per triangle, or is null to show everything. */
  hide(hidden) {
    const full = this.fullIndex, at = this.geometry.index;
    let o = 0;
    for (let t = 0, n = full.length / 3; t < n; t++) if (!hidden || !hidden[t]) { at.array[o] = full[t * 3]; at.array[o + 1] = full[t * 3 + 1]; at.array[o + 2] = full[t * 3 + 2]; o += 3; }
    this.geometry.setDrawRange(0, o);
    at.needsUpdate = true;
  }
}
