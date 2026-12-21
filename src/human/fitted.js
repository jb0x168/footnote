// Things fitted to the body: MakeHuman hair, brows, lashes, outfits and shoes follow the cage, and
// the "basics" wardrobe is cut directly from the body's own surface, then eased and offset.
import * as THREE from 'three';
import { clamp, lerp, sstep, normals } from '../util.js';

export class Fitted {
  constructor(human) {
    this.human = human;
    this.pack = human.assets.fitted;
    this.cache = {};
  }
  get(name) {
    if (this.cache[name]) return this.cache[name];
    const it = this.pack.items[name], A = k => this.pack.arrays[`${name}.${k}`];
    const g = new THREE.BufferGeometry(), vid = A('vid'), uv = A('uv'), n = it.r;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(A('index'), 1));
    // blend the skin weights of the three cage vertices each point hangs from
    const ref = A('ref'), w = A('w'), { cageSkinIndex: ci, cageSkinWeight: cw } = this.human.assets.human.arrays;
    const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const v = vid[i], acc = new Map();
      for (let j = 0; j < 3; j++) { const r = ref[v * 3 + j], k = Math.max(0, w[v * 3 + j]); for (let c = 0; c < 4; c++) { const q = cw[r * 4 + c]; if (q) acc.set(ci[r * 4 + c], (acc.get(ci[r * 4 + c]) || 0) + q * k); } }
      const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, b) => a + b[1], 0) || 1;
      top.forEach(([b, q], c) => { si[i * 4 + c] = b; sw[i * 4 + c] = q / s; });
    }
    if (it.kind === 'hair' || it.kind === 'brow' || it.kind === 'lash') {
      // hair moves rigidly with the head unless it hangs past the neck
      const head = this.human.rig.i('head');
      if (it.kind !== 'hair') for (let i = 0; i < n; i++) { si.set([head, 0, 0, 0], i * 4); sw.set([1, 0, 0, 0], i * 4); }
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setAttribute('aLen', new THREE.BufferAttribute(new Float32Array(n), 1));
    const mesh = new THREE.SkinnedMesh(g, null);
    mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = it.kind !== 'brow' && it.kind !== 'lash'; mesh.receiveShadow = true;
    mesh.bind(this.human.rig.skeleton, new THREE.Matrix4());
    const P = new Float32Array(it.n * 3), N = new Float32Array(it.n * 3), tri = new Uint32Array(A('index').length);
    A('index').forEach((q, i) => { tri[i] = vid[q]; });
    return this.cache[name] = { name, it, mesh, vid, ref, w, off: A('off'), hide: A('hide'), P, N, tri };
  }
  /** Re-fit one item to the current cage. */
  update(f) {
    const { it, ref, w, off, P, N, tri, vid, mesh } = f, C = this.human.shape.cage;
    const sc = ['x', 'y', 'z'].map((a, i) => { const s = it.scale[a]; return s ? Math.abs(C[s[0] * 3 + i] - C[s[1] * 3 + i]) / s[2] : .1; });
    for (let v = 0; v < it.n; v++) for (let c = 0; c < 3; c++) {
      const q = v * 3;
      P[q + c] = C[ref[q] * 3 + c] * w[q] + C[ref[q + 1] * 3 + c] * w[q + 1] + C[ref[q + 2] * 3 + c] * w[q + 2] + off[q + c] * sc[c];
    }
    if (it.kind === 'shoes') {                            // match the feet's extra scale
      const R = this.human.rig;
      for (let v = 0; v < it.n; v++) {
        const q = v * 3, a = this.human.restHead[R.i(P[q] > 0 ? 'foot.L' : 'foot.R')], k = .095 * (1 - sstep(a.y + .01, a.y + .055, P[q + 1]));
        P[q] += (P[q] - a.x) * k; P[q + 1] += (P[q + 1] - a.y) * k; P[q + 2] += (P[q + 2] - a.z) * k;
      }
    }
    normals(P, tri, N, [0, it.n]);
    const g = mesh.geometry, gp = g.attributes.position.array, gn = g.attributes.normal.array, gl = g.attributes.aLen.array;
    let lo = 1e9, hi = -1e9;
    for (let i = 1; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]); }
    for (let i = 0; i < vid.length; i++) for (let c = 0; c < 3; c++) { gp[i * 3 + c] = P[vid[i] * 3 + c]; gn[i * 3 + c] = N[vid[i] * 3 + c]; if (c === 1) gl[i] = (hi - gp[i * 3 + 1]) / (hi - lo); }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.aLen.needsUpdate = true;
  }
}

// ---- basics -----------------------------------------------------------------------------------
const TOPS = { bra: { ease: .0030, relax: 34, hem: 'bust', arm: 'thin', neck: [.082, .112, .10] }, tank: { ease: .0046, relax: 38, hem: 'hip', arm: 'thin', neck: [.078, .092, .055] }, tee: { ease: .0085, relax: 42, hem: 'hip', sleeve: .135, neck: [.070, .058, .024] }, long: { ease: .0070, relax: 36, hem: 'hip', sleeve: 'wrist', neck: [.070, .055, .022] } };
const BOTTOMS = { shorts: { ease: .006, relax: 9, hem: .60, flare: .016 }, bike: { ease: .0022, relax: 4, hem: .68, flare: 0 }, capri: { ease: .0024, relax: 4, hem: .40, flare: 0 }, leggings: { ease: .0024, relax: 4, hem: .155, flare: 0 } };

export class Basics {
  constructor(human) {
    this.human = human;
    const { feet, rig, assets } = human, ref = feet.ref, n = human.shape.range.body[1], si = assets.human.arrays.skinIndex, sw = assets.human.arrays.skinWeight;
    const has = re => rig.defs.map(d => re.test(d.name));
    const arm = has(/^(upperarm|lowerarm|wrist|metacarpal|finger)/), neck = has(/^(neck0[23]|head)/);
    this.n = n; this.arm = new Float32Array(n); this.neck = new Float32Array(n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { const b = si[i * 4 + c], w = sw[i * 4 + c] / 65535; if (arm[b]) this.arm[i] += w; if (neck[b]) this.neck[i] += w; }
    // landmarks on the reference body
    const cage = human.shape.morph(human.refWeights, new Float32Array(human.shape.base.length));
    const J = (b, e = 'head') => human.shape.mean(rig.defs[rig.i(b)][e], cage);
    this.J = { shoulder: J('upperarm01.L'), elbow: J('lowerarm01.L'), wrist: J('wrist.L'), neck: J('neck01'), pelvis: J('upperleg01.L'), chest: J('spine02'), ankle: J('foot.L') };
    this.floor = feet.side.L.y0;
    this.meshes = {};
  }
  cut(kind, spec) {
    const { ref } = this.human.feet, { J, n } = this, out = new Float32Array(n);
    const d = [0, 1, 2].map(c => J.wrist[c] - J.shoulder[c]), L = Math.hypot(...d); d.forEach((v, i) => { d[i] = v / L; });
    const H = J.neck[1] - this.floor;
    for (let i = 0; i < n; i++) {
      const X = ref[i * 3], x = Math.abs(X), y = ref[i * 3 + 1], z = ref[i * 3 + 2], a = this.arm[i];
      const s = (x - J.shoulder[0]) * d[0] + (y - J.shoulder[1]) * d[1] + (z - J.shoulder[2]) * d[2];
      let c;
      if (kind === 'top') {
        c = y - (spec.hem === 'bust' ? J.shoulder[1] - .205 : J.pelvis[1] + .035);
        const front = sstep(J.neck[2] - .02, J.neck[2] + .05, z), [na, nf, nb] = spec.neck, b = lerp(nb, nf, front);
        c = Math.min(c, (Math.hypot(x / na, Math.min(0, y - J.neck[1] - .012) / b) - 1) * Math.min(na, b), J.neck[1] + .065 - y);
        if (spec.arm) {
          // armholes: a strap's width in from the shoulder joint, curving out under the arm
          const edge = J.shoulder[0] - .034 - x + .052 * sstep(J.shoulder[1] - .055, J.shoulder[1] - .115, y), low = (J.shoulder[1] - .108) - y;
          c = Math.min(c, lerp(Math.max(edge, low * .8), Math.min(edge, -s), sstep(.35, .65, a)));
        } else if (a > .02) c = Math.min(c, (spec.sleeve === 'wrist' ? L - .012 : spec.sleeve) - s);
      } else {
        const waist = J.pelvis[1] + (kind === 'bottom' && spec.flare ? .085 : .105);
        c = Math.min(waist - y, y - (this.floor + H * spec.hem * (J.pelvis[1] - this.floor) / H));
        if (a > .02) c = -.05;
      }
      out[i] = clamp(c, -.1, 1);
    }
    return out;
  }
  make(kind, style, material) {
    const key = kind + style;
    if (this.meshes[key]) return this.meshes[key];
    const spec = (kind === 'top' ? TOPS : BOTTOMS)[style], cut = this.cut(kind, spec), H = this.human, tris = H.tris.body, { ref } = H.feet;
    const map = new Int32Array(this.n).fill(-1), src = [], idx = [];
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      if (a >= this.n || b >= this.n || c >= this.n || Math.max(cut[a], cut[b], cut[c]) < -.022) continue;
      for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = src.length; src.push(v); } idx.push(map[v]); }
    }
    const n = src.length, nb = Array.from({ length: n }, () => new Set());
    for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { nb[idx[t + e]].add(idx[t + (e + 1) % 3]); nb[idx[t + (e + 1) % 3]].add(idx[t + e]); }
    const start = new Uint32Array(n + 1), list = []; nb.forEach((s, i) => { list.push(...s); start[i + 1] = list.length; });
    // trim the fabric exactly along the cut: triangles that cross it are split
    const val = src.map(v => cut[v]), split = new Map(), mixes = [], tri = [];
    const edge = (a, b) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      if (!split.has(key)) { split.set(key, n + mixes.length); mixes.push(a < b ? [a, b, val[a] / (val[a] - val[b])] : [b, a, val[b] / (val[b] - val[a])]); }
      return split.get(key);
    };
    for (let t = 0; t < idx.length; t += 3) {
      const poly = [];
      for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; if (val[a] >= 0) poly.push(a); if ((val[a] >= 0) !== (val[b] >= 0)) poly.push(edge(a, b)); }
      for (let e = 2; e < poly.length; e++) tri.push(poly[0], poly[e - 1], poly[e]);
    }
    const all = n + mixes.length;
    const g = new THREE.BufferGeometry(), at = (k, a, s, norm) => { g.setAttribute(k, new THREE.BufferAttribute(a, s, norm)); return a; };
    at('position', new Float32Array(all * 3), 3); at('normal', new Float32Array(all * 3), 3);
    const si = at('skinIndex', new Uint8Array(all * 4), 4), sw = at('skinWeight', new Uint16Array(all * 4), 4, true), ac = at('aCut', new Float32Array(all * 2), 2), fab = at('aFab', new Float32Array(all * 3), 3);
    const A = H.assets.human.arrays;
    src.forEach((v, i) => {
      for (let c = 0; c < 4; c++) { si[i * 4 + c] = A.skinIndex[v * 4 + c]; sw[i * 4 + c] = A.skinWeight[v * 4 + c]; }
      ac[i * 2] = cut[v]; ac[i * 2 + 1] = ref[v * 3] + ref[v * 3 + 2]; for (let c = 0; c < 3; c++) fab[i * 3 + c] = ref[v * 3 + c];
    });
    mixes.forEach(([a, b, t], j) => {
      const o = n + j, w = new Map();                         // blend both ends' bones, keeping the strongest four
      for (const [q, k] of [[a, 1 - t], [b, t]]) for (let c = 0; c < 4; c++) if (sw[q * 4 + c]) w.set(si[q * 4 + c], (w.get(si[q * 4 + c]) || 0) + sw[q * 4 + c] * k);
      const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0);
      top.forEach(([bone, v], c) => { si[o * 4 + c] = bone; sw[o * 4 + c] = Math.round(v / sum * 65535); });
      ac[o * 2 + 1] = lerp(ac[a * 2 + 1], ac[b * 2 + 1], t); for (let c = 0; c < 3; c++) fab[o * 3 + c] = lerp(fab[a * 3 + c], fab[b * 3 + c], t);
    });
    g.setIndex(tri);
    // the bust tips are far denser than cloth: mark them so they can be spanned
    let tips = [];
    if (kind === 'top') {
      const len = src.map((v, i) => { let s = 0; for (let j = start[i]; j < start[i + 1]; j++) { const w = src[list[j]]; s += Math.hypot(ref[v * 3] - ref[w * 3], ref[v * 3 + 1] - ref[w * 3 + 1], ref[v * 3 + 2] - ref[w * 3 + 2]); } return s / Math.max(1, start[i + 1] - start[i]); });
      const mid = [...len].sort((a, b) => a - b)[n >> 1];
      for (const side of [1, -1]) {
        const c = [0, 0, 0]; let k = 0;
        src.forEach((v, i) => { const x = ref[v * 3] * side; if (x > .04 && x < .14 && ref[v * 3 + 2] > .04 && ref[v * 3 + 1] < this.J.shoulder[1] - .06 && ref[v * 3 + 1] > this.J.chest[1] && len[i] < mid * .5) { for (let q = 0; q < 3; q++) c[q] += ref[v * 3 + q]; k++; } });
        if (k) src.forEach((v, i) => { if (Math.hypot(ref[v * 3] - c[0] / k, ref[v * 3 + 1] - c[1] / k, ref[v * 3 + 2] - c[2] / k) < .036) tips.push(i); });
      }
    }
    const mesh = new THREE.SkinnedMesh(g, material);
    mesh.name = key; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.bind(H.rig.skeleton, new THREE.Matrix4());
    // skin well inside the garment is never drawn
    const hide = new Uint8Array(H.fullIndex.length / 3);
    for (let t = 0; t < tris.length; t += 3) if (Math.min(cut[tris[t]] ?? -1, cut[tris[t + 1]] ?? -1, cut[tris[t + 2]] ?? -1) > .014) hide[t / 3] = 1;
    return this.meshes[key] = { mesh, src: Uint32Array.from(src), start, list: Uint32Array.from(list), spec, cut, hide, idx: Uint32Array.from(idx), kind, mixes, tips: Uint32Array.from(tips) };
  }
  update(m) {
    const { mesh, src, start, list, spec, cut, idx, mixes, tips } = m, H = this.human, P = H.P, N = H.N, n = src.length;
    const p = mesh.geometry.attributes.position.array, q = new Float32Array(n * 3), waist = H.restHead[H.rig.i('upperleg01.L')].y + .13;
    const over = i => m.kind === 'top' && spec.hem === 'hip' ? .0075 * sstep(waist + .03, waist - .02, P[src[i] * 3 + 1]) : 0;     // tops hang outside waistbands
    for (let i = 0; i < n; i++) { const v = src[i] * 3; const e = spec.ease + over(i) + (spec.flare || 0) * sstep(.17, 0, cut[src[i]]) * (m.kind === 'bottom' && P[v + 1] < H.restHead[H.rig.i('upperleg01.L')].y + .02 ? 1 : 0); for (let c = 0; c < 3; c++) p[i * 3 + c] = P[v + c] + N[v + c] * e; }
    // relax so fabric spans hollows, but never let it sink into the skin
    for (let it = 0; it < 260 && tips.length; it++) for (const i of tips) {
      const a = start[i], b = start[i + 1]; let x = 0, y = 0, z = 0;
      for (let j = a; j < b; j++) { const o = list[j] * 3; x += p[o]; y += p[o + 1]; z += p[o + 2]; }
      p[i * 3] = x / (b - a); p[i * 3 + 1] = y / (b - a); p[i * 3 + 2] = z / (b - a);
    }
    for (let it = 0; it < spec.relax; it++) {
      q.set(p.subarray(0, n * 3));
      for (let i = 0; i < n; i++) {
        const a = start[i], b = start[i + 1], k = 1 / (b - a); let x = 0, y = 0, z = 0;
        for (let j = a; j < b; j++) { const o = list[j] * 3; x += q[o]; y += q[o + 1]; z += q[o + 2]; }
        const o = i * 3, v = src[i] * 3, f = .5;
        // near a hem only move in and out, so the cut line stays where it was drawn
        let dx = (x * k - q[o]) * f, dy = (y * k - q[o + 1]) * f, dz = (z * k - q[o + 2]) * f;
        const dn = dx * N[v] + dy * N[v + 1] + dz * N[v + 2], c = cut[src[i]], free = sstep(.004, .04, c);
        dx = lerp(N[v] * dn, dx, free); dy = lerp(N[v + 1] * dn, dy, free); dz = lerp(N[v + 2] * dn, dz, free);
        let X = q[o] + dx, Y = q[o + 1] + dy, Z = q[o + 2] + dz;
        // well inside a top the skin is not drawn, so fabric may span its bumps instead of tracing them
        const s = (X - P[v]) * N[v] + (Y - P[v + 1]) * N[v + 1] + (Z - P[v + 2]) * N[v + 2], min = lerp((spec.ease + over(i)) * .8, m.kind === 'top' && P[v + 1] > waist + .03 ? -.03 : spec.ease * .5 + over(i) * .8, sstep(.02, .05, c));
        if (s < min) { const e = min - s; X += N[v] * e; Y += N[v + 1] * e; Z += N[v + 2] * e; }
        p[o] = X; p[o + 1] = Y; p[o + 2] = Z;
      }
    }
    const nr = mesh.geometry.attributes.normal.array;
    normals(p, idx, nr, [0, n]);
    mixes.forEach(([a, b, t], j) => { const o = (n + j) * 3; for (let c = 0; c < 3; c++) { p[o + c] = lerp(p[a * 3 + c], p[b * 3 + c], t); nr[o + c] = lerp(nr[a * 3 + c], nr[b * 3 + c], t); } });
    mesh.geometry.attributes.position.needsUpdate = mesh.geometry.attributes.normal.needsUpdate = true;
  }
}
