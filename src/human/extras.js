// Eyes, toe hair, anklets and toe rings.
import * as THREE from 'three';
import { clamp, lerp, noise3, rng, sstep } from '../util.js';
import { TOES } from './foot.js';

export function buildEyes(human, material) {
  const g = new THREE.SphereGeometry(1, 48, 40); g.rotateX(Math.PI / 2);
  const p = g.attributes.position;                        // a gentle corneal bulge
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), r = Math.hypot(p.getX(i), p.getY(i)); if (z > 0 && r < .5) p.setZ(i, z + .075 * (1 - (r / .5) ** 2) ** 1.5); }
  g.computeVertexNormals();
  const eyes = ['L', 'R'].map(s => {
    const m = new THREE.Mesh(g, material); m.name = 'eye' + s; m.frustumCulled = false; m.receiveShadow = true;
    human.rig.bone('head').add(m);
    return m;
  });
  return {
    eyes,
    update() {
      const { shape, rig } = human, h = rig.head[rig.i('head')];
      [human.assets.human.eyeL, human.assets.human.eyeR].forEach((list, k) => {
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (const v of list) for (let c = 0; c < 3; c++) { const q = shape.cage[v * 3 + c]; lo[c] = Math.min(lo[c], q); hi[c] = Math.max(hi[c], q); }
        const r = (hi[1] - lo[1]) / 2;
        eyes[k].position.set((lo[0] + hi[0]) / 2 - h.x, (lo[1] + hi[1]) / 2 - h.y, hi[2] - r * 1.04 - h.z); eyes[k].scale.setScalar(r * 1.0);
      });
    },
  };
}

// ---- growing geometry that is skinned to the foot ---------------------------------------------
class Soup {
  constructor() { this.p = []; this.n = []; this.v = []; this.i = []; }
  get count() { return this.p.length / 3; }
  add(pos, nrm, vert) { this.p.push(...pos); this.n.push(...nrm); this.v.push(vert); return this.count - 1; }
  /** Stamp a unit geometry at a frame [x axis, y axis, z axis, origin]. */
  stamp(geo, X, Y, Z, O, scale, vert) {
    const b = this.count, P = geo.attributes.position, N = geo.attributes.normal, [sx, sy, sz] = scale;
    for (let i = 0; i < P.count; i++) {
      const a = P.getX(i) * sx, c = P.getY(i) * sy, d = P.getZ(i) * sz, e = N.getX(i) / sx, f = N.getY(i) / sy, g = N.getZ(i) / sz;
      this.add([0, 1, 2].map(k => O[k] + X[k] * a + Y[k] * c + Z[k] * d), unit([0, 1, 2].map(k => X[k] * e + Y[k] * f + Z[k] * g)), vert);
    }
    for (const q of geo.index.array) this.i.push(b + q);
  }
  tube(path, radius, seg, twist = 0, phase = 0, orbit = 0) {
    const n = path.length, b = this.count;
    path.forEach((q, i) => {
      const T = unit(sub(path[(i + 1) % n].p, path[(i + n - 1) % n].p)), U = q.n, W = cross(T, U), a0 = phase + i / n * twist;
      const c = [0, 1, 2].map(k => q.p[k] + (U[k] * Math.cos(a0) + W[k] * Math.sin(a0)) * orbit);
      for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2, nn = [0, 1, 2].map(k => U[k] * Math.cos(a) + W[k] * Math.sin(a)); this.add([0, 1, 2].map(k => c[k] + nn[k] * radius), nn, q.v); }
    });
    for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = b + i * seg + j, c = b + i * seg + (j + 1) % seg, d = b + ((i + 1) % n) * seg + j, e = b + ((i + 1) % n) * seg + (j + 1) % seg; this.i.push(a, c, d, c, e, d); }
  }
  mesh(human, material, name) {
    const g = new THREE.BufferGeometry(), A = human.assets.human.arrays, n = this.count, si = new Uint8Array(n * 4), sw = new Uint16Array(n * 4);
    this.v.forEach((v, i) => { for (let c = 0; c < 4; c++) { si[i * 4 + c] = A.skinIndex[v * 4 + c]; sw[i * 4 + c] = A.skinWeight[v * 4 + c]; } });
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(this.i);
    const m = new THREE.SkinnedMesh(g, material); m.name = name; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.bind(human.rig.skeleton, new THREE.Matrix4());
    return m;
  }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

/** Closed loop where a plane cuts the skin, resampled evenly and eased outwards. */
function loop(human, s, O, normal, accept, out, count, smooth = 3) {
  const P = human.P, tris = human.tris[s], N = unit(normal), X = unit(cross(Math.abs(N[1]) > .9 ? [0, 0, 1] : [0, 1, 0], N)), Y = cross(N, X), B = 120, r = new Float32Array(B), vi = new Int32Array(B).fill(-1);
  const D = v => (P[v * 3] - O[0]) * N[0] + (P[v * 3 + 1] - O[1]) * N[1] + (P[v * 3 + 2] - O[2]) * N[2];
  const c = [0, 0]; let cn = 0; const hits = [];
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]]; if (!accept(v[0])) continue;
    const d = v.map(D);
    for (let e = 0; e < 3; e++) { const a = d[e], b = d[(e + 1) % 3]; if (a * b >= 0) continue; const k = a / (a - b), A = v[e] * 3, C = v[(e + 1) % 3] * 3, q = [0, 1, 2].map(i => lerp(P[A + i], P[C + i], k) - O[i]), x = dot(q, X), y = dot(q, Y); hits.push([x, y, v[e]]); c[0] += x; c[1] += y; cn++; }
  }
  if (cn < 12) return null;
  c[0] /= cn; c[1] /= cn;
  for (const [x, y, v] of hits) { const a = Math.atan2(y - c[1], x - c[0]), b = Math.floor((a / Math.PI / 2 + 1) % 1 * B) % B, R = Math.hypot(x - c[0], y - c[1]); if (R > r[b]) { r[b] = R; vi[b] = v; } }
  for (let i = 0; i < B; i++) if (vi[i] < 0) { let j = 1; while (vi[(i + j) % B] < 0 && j < B) j++; r[i] = r[(i + j) % B]; vi[i] = vi[(i + j) % B]; }
  // a worn band is taut: bridge the hollows
  for (let it = 0; it < smooth * 4; it++) { const q = r.slice(); for (let i = 0; i < B; i++) r[i] = Math.max(q[i], (q[(i + B - 2) % B] + q[(i + 2) % B]) / 2); }
  const at = f => { const x = ((f % 1) + 1) % 1 * B, i = x | 0, e = x - i, R = lerp(r[i], r[(i + 1) % B], e) + out, a = (x + .5) / B * Math.PI * 2, u = [0, 1, 2].map(k => X[k] * Math.cos(a) + Y[k] * Math.sin(a)); return { p: [0, 1, 2].map(k => O[k] + X[k] * c[0] + Y[k] * c[1] + u[k] * R), n: u, v: vi[i] }; };
  const dense = Array.from({ length: 480 }, (_, i) => at(i / 480)), len = [0]; for (let i = 1; i <= 480; i++) len.push(len[i - 1] + Math.hypot(...sub(dense[i % 480].p, dense[i - 1].p)));
  const total = len[480], n = typeof count === 'function' ? count(total) : count, res = []; let j = 0;
  for (let i = 0; i < n; i++) { const w = i / n * total; while (len[j + 1] < w) j++; res.push(dense[j % 480]); }
  return Object.assign(res, { total, axis: N });
}

const LINK = new THREE.TorusGeometry(1, .30, 7, 14), BALL = new THREE.SphereGeometry(1, 16, 12), GEM = new THREE.OctahedronGeometry(1, 2);
GEM.setIndex([...Array(GEM.attributes.position.count).keys()]);

export function buildAnklet(human, s, j, material) {
  if (j.anklet === 'none') return null;
  const m = human.feet.side[s], R = human.rig, A = R.head[R.i('foot.' + s)], y = A.y + lerp(.004, .046, j.ankletPos), S = new Soup();
  // hangs a little lower at the front and outside
  const O = [A.x, y, A.z], N = [m.sx * .05, 1, .17], ok = v => { const h = human.P[v * 3 + 1]; return Math.abs(h - y) < .035 && human.P[v * 3 + 2] < A.z + .06; };
  const L = (out, n, sm) => loop(human, s, O, N, ok, out, n, sm);
  if (j.anklet === 'chain') {
    const p = L(.0012, t => Math.round(t / .0031) & ~1); if (!p) return null;
    p.forEach((q, i) => { const T = unit(sub(p[(i + 1) % p.length].p, p[(i + p.length - 1) % p.length].p)), U = q.n, W = cross(T, U), flat = i % 2; S.stamp(LINK, T, flat ? W : U, flat ? U : W, q.p, [.0022, .0013, .0013], q.v); });
    const f = p.reduce((a, b) => (b.p[2] > a.p[2] ? b : a)); S.stamp(BALL, [1, 0, 0], [0, 1, 0], [0, 0, 1], [f.p[0], f.p[1] - .0045, f.p[2] + .0006], [.0024, .0030, .0014], f.v);
  } else if (j.anklet === 'beads') { const p = L(.0018, t => Math.round(t / .0046)); if (!p) return null; p.forEach((q, i) => { const r = i % 7 ? .00225 : .0029; S.stamp(BALL, [1, 0, 0], [0, 1, 0], [0, 0, 1], q.p, [r, r, r], q.v); }); }
  else if (j.anklet === 'cord') { const p = L(.0014, 420); if (!p) return null; for (let k = 0; k < 3; k++) S.tube(p, .00105, 8, Math.PI * 2 * Math.round(p.total / .0125), k * Math.PI * 2 / 3, .0009); }
  else { const p = L(.0009, 200); if (!p) return null; band(S, p, .0045, .0010); }
  return S.mesh(human, material, 'anklet' + s);
}
function band(S, p, h, th) {
  const n = p.length, b = S.count, prof = [[0, -1], [.75, -.92], [1, -.6], [1.12, 0], [1, .6], [.75, .92], [0, 1]], K = prof.length;
  p.forEach(q => prof.forEach(([o, y]) => { const c = [0, 1, 2].map(k => q.p[k] + q.n[k] * o * th + p.axis[k] * y * h); S.add(c, unit([0, 1, 2].map(k => q.n[k] * (.25 + o) + p.axis[k] * y * .55 * (1 - .3 * o))), q.v); }));
  for (let i = 0; i < n; i++) for (let j = 0; j < K - 1; j++) { const a = b + i * K + j, c = b + ((i + 1) % n) * K + j; S.i.push(a, c, a + 1, a + 1, c, c + 1); }
}

/** A flat band whose two edges each follow the skin, so neither sinks in where the toe tapers. */
function strap(S, a, b, th) {
  const n = a.length, at = S.count, prof = [[-.4, 0], [.62, .02], [.92, .12], [1, .3], [1.04, .5], [1, .7], [.92, .88], [.62, .98], [-.4, 1]], K = prof.length;
  a.forEach((q, i) => { const r = b[i], w = sub(r.p, q.p); prof.forEach(([o, y]) => S.add([0, 1, 2].map(k => q.p[k] + w[k] * y + lerp(q.n[k], r.n[k], y) * o * th), unit([0, 1, 2].map(k => q.n[k] * (y < .05 || y > .95 ? .25 : 1) + a.axis[k] * (y - .5) * (y < .2 || y > .8 ? 1.7 : .35))), q.v)); });
  for (let i = 0; i < n; i++) for (let j = 0; j < K - 1; j++) { const c = at + i * K + j, d = at + ((i + 1) % n) * K + j; S.i.push(c, d, c + 1, c + 1, d, d + 1); }
}

export function buildRings(human, s, j, material) {
  if (!j.rings.some(Boolean)) return null;
  const m = human.feet.side[s], S = new Soup(), R = human.rig;
  TOES.forEach((k, i) => {
    if (!j.rings[i]) return;
    const a = R.head[R.i(`toe${k}-1.${s}`)], b = R.head[R.i(`toe${k}-2.${s}`)], f = k === 1 ? .70 : .88, N = unit([b.x - a.x, b.y - a.y, b.z - a.z]);
    const ring = d => loop(human, s, [0, 1, 2].map(c => lerp(a.getComponent(c), b.getComponent(c), f) + N[c] * d), N, v => { const q = v - m.from; return q >= 0 && q < m.n && m.toeId[q] === k && m.t[q] > .1 && m.t[q] < .6; }, .0002, 96, 4);
    const w = j.ringStyle === 'stone' ? .0010 : j.ringStyle === 'double' ? .0024 : .0018, th = .0011, A = ring(-w), B = ring(w), p = ring(0);
    if (!p || !A || !B) return;
    const top = p.reduce((x, y) => (y.n[1] > x.n[1] ? y : x));
    if (j.ringStyle === 'double') { const C = ring(-w * .28), D = ring(w * .28); if (C && D) { strap(S, A, C, th); strap(S, D, B, th); } return; }
    strap(S, A, B, th);
    if (j.ringStyle === 'stone') { S.stamp(BALL, p.axis, top.n, cross(p.axis, top.n), top.p.map((v, c) => v + top.n[c] * .0011), [.0025, .0012, .0025], top.v); S.stamp(GEM, p.axis, top.n, cross(p.axis, top.n), top.p.map((v, c) => v + top.n[c] * .0021), [.0019, .0014, .0019], top.v); }
  });
  return S.count ? S.mesh(human, material, 'rings' + s) : null;
}

/** Short curved hairs on the toe knuckles and the top of the foot. */
export function buildFootHair(human, s, k, material) {
  if (k.hair <= .01 && k.hairFoot <= .01) return null;
  const m = human.feet.side[s], S = new Soup(), P = human.P, N = human.N, r = rng(s === 'L' ? 11 : 23), R = human.rig;
  const grow = (i, len) => {
    const v = m.from + i, o = v * 3, n = [N[o], N[o + 1], N[o + 2]], p = [P[o], P[o + 1], P[o + 2]].map(q => q + (r() - .5) * .0011);
    // lies forwards and outwards, like real toe hair
    const lay = unit([m.sx * (.35 + (r() - .5) * 1.0), .1 + r() * .2, .8 + (r() - .5) * .7]), rad = .000034 + r() * .00002, seg = 4, b = S.count, l = len * (.55 + r() * .7), curl = .6 + r() * .9;
    const side = unit(cross(lay, n)); let q = p.map((c, a) => c - n[a] * .0002);
    for (let j = 0; j <= seg; j++) {
      const t = j / seg, d = unit([0, 1, 2].map(c => n[c] * (1.0 - t * curl) + lay[c] * (.35 + t * 1.1))), w = rad * (1 - t * .85), U = unit(cross(side, d));
      for (let e = 0; e < 3; e++) { const a = e / 3 * Math.PI * 2, nn = [0, 1, 2].map(c => side[c] * Math.cos(a) + U[c] * Math.sin(a)); S.add(q.map((c, z) => c + nn[z] * w), nn, v); }
      q = q.map((c, z) => c + d[z] * l / seg);
    }
    for (let j = 0; j < seg; j++) for (let e = 0; e < 3; e++) { const a = b + j * 3 + e, c = b + j * 3 + (e + 1) % 3; S.i.push(a, c, a + 3, c, c + 3, a + 3); }
  };
  for (let i = 0; i < m.n; i++) {
    const id = m.toeId[i], t = m.t[i];
    if (id && k.hair > .01) { const w = Math.exp(-(((t - .36) / .11) ** 2)) * sstep(.55, .95, m.dorsal[i]) * (id === 1 ? 1 : .6); if (r() < w * k.hair * (id === 1 ? .16 : .12)) grow(i, lerp(.0035, .0085, k.hair)); }
    else if (k.hairFoot > .01 && m.up[i] > .25) { const w = sstep(.30, .40, m.v[i]) * sstep(.74, .6, m.v[i]) * sstep(.05, .3, m.u[i]) * m.foot[i] * (.3 + .7 * clamp(noise3(m.u[i] * 6, m.v[i] * 14, 2) + .5)); if (r() < w * k.hairFoot * .05) grow(i, lerp(.004, .010, k.hairFoot)); }
    if (k.hairFoot > .3 && m.foot[i] < .9 && r() < (k.hairFoot - .3) * .02) grow(i, .010);
  }
  return S.count ? S.mesh(human, material, 'hair' + s) : null;
}
