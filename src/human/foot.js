// The foot sculptor.
//
// Both feet are worked on in "canonical" space: the left foot as it is, the right foot mirrored, so
// medial is always -x, lateral +x, toes +z. At load every foot vertex gets anatomical coordinates
// measured on a reference body (where along which toe, how far round it, how plantar). Those never
// change, so masks, creases and calluses stay glued to the skin however the foot is reshaped.
//
// A foot is built in stages: shape fields -> toes (each a bending spine) -> nail beds -> relief
// along the normals (knuckles, tendons, veins, calluses) -> settling on the ground.
import { clamp, lerp, sstep, bump, noise3, normals } from '../util.js';

const GROW = 0.095;
const MM = 0.001, DEG = Math.PI / 180;
export const TOES = [1, 2, 3, 4, 5];
export const PATCH = { nu: 41, nv: 41, aMin: -1.25, aMax: 1.25, bMin: -0.45, bMax: 1.2 };

// Nail bed placement in patch space, and how wide an angle (degrees) a = 1 spans round each toe.
const NAIL_ANGLE = [0, 60, 62, 60, 58, 56];
const NAIL_FROM = [0, 0.33, 0.20, 0.14, 0.08, 0.04];    // along the last phalanx, joint -> tip
const NAIL_TO = [0, 0.91, 0.88, 0.87, 0.86, 0.85];  

const VEINS = [
  [[.07, .50], [.16, .60], [.32, .665], [.50, .672], [.68, .635], [.84, .56], [.95, .45]],
  [[.07, .50], [.05, .40], [.08, .30], [.16, .22]],
  [[.95, .45], [.97, .33], [.93, .20], [.86, .10]],
  [[.32, .665], [.27, .72], [.26, .79]],
  [[.50, .672], [.47, .72], [.45, .775]],
  [[.62, .65], [.63, .70], [.62, .745]],
  [[.77, .60], [.79, .65], [.80, .70]],
  [[.32, .665], [.37, .56], [.31, .46], [.36, .36], [.45, .28]],
  [[.68, .635], [.62, .53], [.66, .44], [.55, .36], [.45, .28]],
  [[.84, .56], [.76, .49], [.66, .44]],
  [[.37, .56], [.50, .52], [.62, .53]],
  [[.16, .60], [.20, .50], [.31, .46]],
];

export class FootSculptor {
  constructor(shape, rig, tris, refWeights) {
    this.shape = shape;
    this.rig = rig;
    this.tris = tris;                                  // { L, R }: fine-vertex triangles per foot
    const cage = shape.morph(refWeights, new Float32Array(shape.base.length));
    const ref = new Float32Array(shape.nFine * 3);
    for (const s of ['L', 'R']) shape.refine(ref, shape.range[s], cage);
    shape.refine(ref, shape.range.body, cage);
    this.ref = ref;
    this.refNormal = new Float32Array(ref.length);
    normals(ref, tris.all, this.refNormal, [0, shape.nFine]);
    this.side = {};
    for (const s of ['L', 'R']) this.side[s] = this.measure(s, cage);
    this.scratch = new Float32Array(ref.length);
  }

  // -------------------------------------------------------------------------- anatomical coordinates
  measure(s, cage) {
    const { shape, rig, ref, refNormal } = this;
    const sx = s === 'L' ? 1 : -1;
    const [from, to] = shape.range[s];
    const n = to - from;
    const joint = (name, end = 'head') => {
      const p = shape.mean(rig.defs[rig.i(`${name}.${s}`)][end], cage);
      p[0] *= sx;
      return p;
    };
    const ankle = joint('foot');
    const toe = [null];
    for (const k of TOES) {
      const js = k === 1 ? [joint('toe1-1'), joint('toe1-2'), joint('toe1-2', 'tail')]
        : [joint(`toe${k}-1`), joint(`toe${k}-2`), joint(`toe${k}-3`), joint(`toe${k}-3`, 'tail')];
      toe.push(js);
    }
    let y0 = 1e9, z0 = 1e9, z1 = -1e9;
    for (let i = from; i < to; i++) {
      y0 = Math.min(y0, ref[i * 3 + 1]); z0 = Math.min(z0, ref[i * 3 + 2]); z1 = Math.max(z1, ref[i * 3 + 2]);
    }
    const len = z1 - z0;
    // medial and lateral edge of the footprint along its length
    const NB = 48, med = new Float32Array(NB).fill(1e9), lat = new Float32Array(NB).fill(-1e9);
    for (let i = from; i < to; i++) {
      if (ref[i * 3 + 1] - y0 > 0.045) continue;
      const b = Math.min(NB - 1, ((ref[i * 3 + 2] - z0) / len * NB) | 0), x = ref[i * 3] * sx;
      med[b] = Math.min(med[b], x); lat[b] = Math.max(lat[b], x);
    }
    const table = (t, v) => { const f = clamp(v * NB - .5, 0, NB - 1.001), i = f | 0; return lerp(t[i], t[i + 1], f - i); };

    const m = {
      sx, from, to, n, ankle, toe, y0, z0, len, med: v => table(med, v), lat: v => table(lat, v),
      u: new Float32Array(n), v: new Float32Array(n), h: new Float32Array(n), plantar: new Float32Array(n), up: new Float32Array(n),
      toeW: [null], t: new Float32Array(n), dorsal: new Float32Array(n), side: new Float32Array(n), toeId: new Float32Array(n),
      s: new Float32Array(n), r: new Float32Array(n), foot: new Float32Array(n),
      vein: new Float32Array(n), tendon: new Float32Array(n), web: new Float32Array(n),
    };
    for (const k of TOES) m.toeW[k] = new Float32Array(n);

    const si = shape.h.arrays.skinIndex, sw = shape.h.arrays.skinWeight;
    const boneToe = rig.defs.map(d => { const q = d.name.match(/^toe(\d)-\d\.(.)$/); return q && q[2] === s ? +q[1] : 0; });
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
      const w = sw[(from + i) * 4 + j] / 65535, k = boneToe[si[(from + i) * 4 + j]];
      if (k && w) m.toeW[k][i] += w;
    }
    // The rig's toe joints sit off-centre. Move each onto the middle of the toe's cross-section and
    // end the chain at the skin; the same offsets are applied to every body later.
    m.nudge = [null, ...TOES.map(k => {
      const f = frame(toe[k]), pts = [];
      for (let i = 0; i < n; i++) if (m.toeW[k][i] > .7) { const g = (from + i) * 3; pts.push(local(f, ref[g] * sx, ref[g + 1], ref[g + 2])); }
      const end = Math.max(...pts.map(q => q[0]));
      const mid = (a, b) => {
        let l0 = 1, l1 = -1, h0 = 1, h1 = -1;
        for (const q of pts) if (q[0] > a && q[0] < b) { l0 = Math.min(l0, q[1]); l1 = Math.max(l1, q[1]); h0 = Math.min(h0, q[2]); h1 = Math.max(h1, q[2]); }
        return [(l0 + l1) / 2, (h0 + h1) / 2];
      };
      const last = f.stops.length - 1, c = f.stops.map((q, j) => j === last ? mid(end - .011, end - .005) : j ? mid(q - .003, q + .003) : null);
      c[0] = c[1];
      return toe[k].map((p, j) => {
        const e = j === last ? end - f.stops[j] : 0, o = [0, 1, 2].map(q => f.r[q] * c[j][0] + f.n[q] * c[j][1] + f.d[q] * e);
        o.forEach((v, q) => { p[q] += v; });
        return o;
      });
    })];
    const frames = [null, ...TOES.map(k => frame(toe[k]))];
    m.frames = frames;

    for (let i = 0; i < n; i++) {
      const g = (from + i) * 3, x = ref[g] * sx, y = ref[g + 1], z = ref[g + 2];
      const v = (z - z0) / len, e0 = m.med(v), e1 = m.lat(v);
      m.v[i] = v; m.u[i] = (x - e0) / Math.max(e1 - e0, 1e-3); m.h[i] = y - y0;
      const ny = refNormal[g + 1];
      m.up[i] = ny;
      m.plantar[i] = sstep(-.05, .62, -ny) * (1 - sstep(.024, .036, m.h[i]));
      m.foot[i] = 1 - sstep(ankle[1] + .001, ankle[1] + .036, y);        // the foot mesh ends .038 above the ankle
      let best = 0, bw = 0, sum = 0;
      for (const k of TOES) { const w = m.toeW[k][i]; sum += w; if (w > bw) { bw = w; best = k; } }
      if (!best) continue;
      const f = frames[best], q = local(f, x, y, z);
      m.s[i] = q[0];
      m.t[i] = f.t(q[0]);
      m.r[i] = Math.hypot(q[1], q[2]);
      const a = Math.atan2(q[1], q[2]);
      m.dorsal[i] = Math.cos(a); m.side[i] = Math.sin(a);
      m.toeId[i] = bw > .35 ? best : 0;
      m.web[i] = sstep(.15, .5, sum) * (1 - sstep(.1, .45, m.t[i]));
    }
    this.vessels(m);
    this.patches(m, s);
    this.fields(m);
    return m;
  }

  vessels(m) {
    const { ref, refNormal } = this;
    const pt = ([u, v]) => [lerp(m.med(v), m.lat(v), u), m.z0 + v * m.len];
    const segs = [];
    VEINS.forEach((line, li) => {
      // densify with a gentle meander so vessels do not look ruled
      const p = line.map(pt), fine = [];
      for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < 6; j++) {
        const t = j / 6, a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
        const q = [0, 1].map(e => .5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t * t * t));
        const w = noise3(q[0] * 90 + li * 7, q[1] * 90, li) * 2.6 * MM;
        fine.push([q[0] + w, q[1] + w * .4]);
      }
      fine.push(p[p.length - 1]);
      const rad = li < 3 ? 1.75 : 1.25;
      for (let i = 0; i < fine.length - 1; i++) segs.push([...fine[i], ...fine[i + 1], rad]);
    });
    const E = [m.ankle[0] + .001, m.ankle[2] + .034];
    const tend = TOES.map(k => [k === 1 ? E[0] - .006 : E[0] + (k - 2) * .003, E[1], m.toe[k][0][0], m.toe[k][0][2] + .004, k === 1 ? 2.7 : 2.0]);
    const dist = (x, z, [ax, az, bx, bz]) => {
      const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      return [Math.hypot(x - ax - dx * t, z - az - dz * t), t];
    };
    for (let i = 0; i < m.n; i++) {
      const g = (m.from + i) * 3, x = ref[g] * m.sx, z = ref[g + 2], ny = refNormal[g + 1];
      const dorsal = sstep(.05, .4, ny) * sstep(.012, .024, m.h[i]) * m.foot[i];
      if (dorsal <= 0) continue;
      let v = 0;
      for (const sg of segs) {
        if (Math.abs(x - sg[0]) > .02 || Math.abs(z - sg[1]) > .03) continue;
        const [d] = dist(x, z, sg);
        v = Math.max(v, Math.exp(-((d / MM / sg[4]) ** 2)));
      }
      m.vein[i] = v * dorsal * (1 - sstep(.3, .9, m.web[i]));
      let t = 0;
      for (const sg of tend) {
        const [d, q] = dist(x, z, sg);
        t = Math.max(t, Math.exp(-((d / MM / sg[4]) ** 2)) * sstep(0, .25, q) * (1 - .55 * sstep(.8, 1, q)));
      }
      m.tendon[i] = t * dorsal;
    }
  }

  /** Bind a grid over the top of each toe tip to the skin: nails are grown from it. */
  patches(m, s) {
    const { ref } = this, tri = this.tris[s], { nu, nv, aMin, aMax, bMin, bMax } = PATCH;
    m.patch = [null];
    m.nailA = new Float32Array(m.n).fill(9); m.nailB = new Float32Array(m.n).fill(9);
    for (const k of TOES) {
      const f = m.frames[k], th = NAIL_ANGLE[k] * DEG, last = f.stops[f.stops.length - 2], end = f.stops[f.stops.length - 1];
      const s0 = lerp(last, end, NAIL_FROM[k]), s1 = lerp(last, end, NAIL_TO[k]);
      const ab = (vi) => {
        const q = local(f, ref[vi * 3] * m.sx, ref[vi * 3 + 1], ref[vi * 3 + 2]);
        return [Math.atan2(q[1], q[2]) / th, (q[0] - s0) / (s1 - s0)];
      };
      const cache = new Map();
      for (let i = 0; i < m.n; i++) if (m.toeW[k][i] > .4 && m.dorsal[i] > -.6) {
        const c = ab(m.from + i);
        if (c[1] < -1.2) continue;
        cache.set(m.from + i, c);
        if (m.toeId[i] === k) { m.nailA[i] = c[0]; m.nailB[i] = c[1]; }
      }
      const idx = new Uint32Array(nu * nv * 3), w = new Float32Array(nu * nv * 3), hit = new Uint8Array(nu * nv), rad = new Float32Array(nu * nv);
      for (let t = 0; t < tri.length; t += 3) {
        const A = cache.get(tri[t]), B = cache.get(tri[t + 1]), C = cache.get(tri[t + 2]);
        if (!A || !B || !C) continue;
        const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
        if (Math.abs(det) < 1e-9) continue;
        const gx = a => (a - aMin) / (aMax - aMin) * (nu - 1), gy = b => (b - bMin) / (bMax - bMin) * (nv - 1);
        const x0 = Math.max(0, Math.ceil(gx(Math.min(A[0], B[0], C[0])))), x1 = Math.min(nu - 1, Math.floor(gx(Math.max(A[0], B[0], C[0]))));
        const y0 = Math.max(0, Math.ceil(gy(Math.min(A[1], B[1], C[1])))), y1 = Math.min(nv - 1, Math.floor(gy(Math.max(A[1], B[1], C[1]))));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const a = aMin + x / (nu - 1) * (aMax - aMin), b = bMin + y / (nv - 1) * (bMax - bMin);
          const w1 = ((a - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (b - A[1])) / det;
          const w2 = ((B[0] - A[0]) * (b - A[1]) - (a - A[0]) * (B[1] - A[1])) / det, w0 = 1 - w1 - w2;
          if (w0 < -1e-3 || w1 < -1e-3 || w2 < -1e-3) continue;
          const o = y * nu + x;
          // where the surface folds over itself, keep the outermost sheet
          let r = 0;
          [tri[t], tri[t + 1], tri[t + 2]].forEach((vi, j) => { r += [w0, w1, w2][j] * m.r[vi - m.from]; });
          if (hit[o] && r <= rad[o]) continue;
          hit[o] = 1; rad[o] = r;
          idx.set([tri[t], tri[t + 1], tri[t + 2]], o * 3); w.set([w0, w1, w2], o * 3);
        }
      }
      // rows past the end of the toe reuse the last row that landed on skin
      for (let y = 1; y < nv; y++) for (let x = 0; x < nu; x++) {
        const o = y * nu + x;
        if (!hit[o] && hit[o - nu]) { hit[o] = 2; for (let j = 0; j < 3; j++) { idx[o * 3 + j] = idx[(o - nu) * 3 + j]; w[o * 3 + j] = w[(o - nu) * 3 + j]; } }
      }
      m.patch[k] = { idx, w, hit, pos: new Float32Array(nu * nv * 3), th };
    }
  }

  /** Shape fields: each is a displacement (metres at slider = 1) computed once from the reference. */
  fields(m) {
    const { ref, refNormal } = this, F = {};
    const field = (name, fn) => {
      const idx = [], d = [];
      const o = [0, 0, 0];
      for (let i = 0; i < m.n; i++) {
        const g = (m.from + i) * 3;
        o[0] = o[1] = o[2] = 0;
        fn(o, i, ref[g] * m.sx, ref[g + 1] - m.y0, ref[g + 2], refNormal[g] * m.sx, refNormal[g + 1], refNormal[g + 2]);
        const k = m.foot[i];
        if (Math.abs(o[0]) + Math.abs(o[1]) + Math.abs(o[2]) > 1e-6 && k > 0) { idx.push(i); d.push(o[0] * k, o[1] * k, o[2] * k); }
      }
      F[name] = { idx: Uint32Array.from(idx), d: Float32Array.from(d) };
    };
    const { u, v, plantar } = m, A = m.ankle, Ah = A[1] - m.y0;
    const xc = vv => (m.med(vv) + m.lat(vv)) / 2;
    const along = (o, a, nx, ny, nz) => { o[0] += nx * a; o[1] += ny * a; o[2] += nz * a; };
    const g3 = (x, y, z, c, r) => Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (r * r));

    // the base mesh's feet are small for its height
    field('base', (o, i, x, h, z) => { o[0] = (x - A[0]) * GROW; o[1] = (h + m.y0 - A[1]) * GROW; o[2] = (z - A[2]) * GROW; });
    field('length', (o, i, x, h, z) => { o[2] = (z - A[2]) * .12; });
    field('width', (o, i, x) => { o[0] = (x - xc(v[i])) * .15; });
    field('ballWidth', (o, i, x) => { o[0] = (x - xc(v[i])) * .17 * bump(v[i], .70, .17); });
    field('midWidth', (o, i, x) => { o[0] = (x - xc(v[i])) * .18 * bump(v[i], .42, .14); });
    field('heelWidth', (o, i, x, h) => { o[0] = (x - xc(v[i])) * .2 * bump(v[i], .08, .17) * (1 - sstep(.045, .08, h)); });
    field('heelRound', (o, i, x, h, z, nx, ny, nz) => { along(o, 5.5 * MM * bump(h, .024, .022) * sstep(.13, 0, v[i]) * sstep(.2, .8, -nz), nx, ny * .3, nz); });
    field('heelPad', (o, i, x, h, z, nx, ny, nz) => { along(o, 3.2 * MM * bump(v[i], .11, .11) * (1 - sstep(.014, .036, h)), nx, ny * .6, nz); });
    field('instep', (o, i, x, h) => { o[1] = 9 * MM * bump(v[i], .46, .19) * sstep(.018, .05, h) * (1 - sstep(Ah - .005, Ah + .03, h) * .8); });
    const archMask = (i, h) => bump(v[i], .41, .15) * (1 - sstep(.45, 1.02, u[i])) * (1 - sstep(.012, .046, h));
    field('archUp', (o, i, x, h) => {
      const k = archMask(i, h);
      o[1] = 10 * MM * k; o[0] = 3.2 * MM * k * (1 - sstep(.0, .4, u[i]));
      o[1] += 2.6 * MM * bump(v[i], .46, .18) * sstep(.03, .06, h);
    });
    field('archDown', (o, i, x, h, z, nx) => {
      const k = archMask(i, h);
      o[1] = -Math.max(0, h - .0015) * k; o[0] = -4.2 * MM * bump(v[i], .38, .15) * sstep(.1, .7, -nx) * (1 - sstep(.02, .05, h));
      o[1] -= 3 * MM * bump(v[i], .44, .18) * sstep(.03, .06, h);
    });
    const M1 = m.toe[1][0], M5 = m.toe[5][0];
    field('ballPad', (o, i, x, h, z, nx, ny, nz) => {
      const a = bump(v[i], (M1[2] - m.z0) / m.len - .02, .075) * bump(u[i], .2, .28) + .7 * bump(v[i], (M5[2] - m.z0) / m.len, .08) * bump(u[i], .86, .2) + .55 * bump(v[i], .66, .07);
      along(o, 4.2 * MM * Math.min(a, 1) * plantar[i], nx, ny, nz);
    });
    const b1 = [M1[0] - .014, M1[1] - m.y0 + .001, M1[2] + .001], b5 = [M5[0] + .010, M5[1] - m.y0, M5[2] - .002];
    field('bunion', (o, i, x, h, z, nx, ny, nz) => { const k = g3(x, h, z, b1, .0185); o[0] = -8.5 * MM * k * sstep(-.3, .5, -nx); o[1] = 1.4 * MM * k; });
    field('bunionette', (o, i, x, h, z, nx) => { o[0] = 6 * MM * g3(x, h, z, b5, .0145) * sstep(-.3, .5, nx); });
    field('ankleWidth', (o, i, x, h, z) => { const k = .16 * bump(h, Ah + .006, .034) * sstep(Ah - .045, Ah - .012, h); o[0] = (x - A[0]) * k; o[2] = (z - A[2]) * k * .7; });
    const mi = [m.med(.27), Ah + .008, A[2] + .010], ma = [m.lat(.27), Ah - .006, A[2] - .005];
    let xi = 1e9, xa = -1e9;
    for (let i = 0; i < m.n; i++) { const g = (m.from + i) * 3, x = ref[g] * m.sx, h = m.h[i], z = ref[g + 2]; if (Math.abs(h - Ah) < .012 && Math.abs(z - A[2]) < .012) { xi = Math.min(xi, x); xa = Math.max(xa, x); } }
    mi[0] = xi; ma[0] = xa;
    field('malleolusIn', (o, i, x, h, z, nx, ny, nz) => { const k = Math.exp(-(((h - mi[1]) / .0145) ** 2 + ((z - mi[2]) / .0125) ** 2)) * sstep(.1, .6, -nx); along(o, 5 * MM * k, nx, ny, nz); });
    field('malleolusOut', (o, i, x, h, z, nx, ny, nz) => { const k = Math.exp(-(((h - ma[1]) / .017) ** 2 + ((z - ma[2]) / .0105) ** 2)) * sstep(.1, .6, nx); along(o, 5.5 * MM * k, nx, ny, nz); });
    field('achilles', (o, i, x, h, z, nx) => { const k = sstep(A[2] - .012, A[2] - .03, z) * bump(h, Ah + .005, .036) * Math.abs(nx); o[0] = -Math.sign(nx) * 4 * MM * k; });
    field('flesh', (o, i, x, h, z, nx, ny, nz) => { along(o, 3.2 * MM * (1 - plantar[i]) * (.55 + .45 * sstep(.2, .6, v[i])) * (1 - .4 * m.web[i]), nx, ny, nz); });
    field('curve', (o, i, x, h, z) => { const k = sstep(.28, 1.05, v[i]); o[0] = -13 * MM * k * k; });
    m.F = F;
  }

  // -------------------------------------------------------------------------- sculpting
  /**
   * Rebuild one foot. `fine` holds the subdivided body surface (world space); the foot's range is
   * overwritten with the sculpted foot. Returns joints, nail patches and ground height.
   */
  build(s, foot, fine, nrm, { settle = 1 } = {}) {
    const m = this.side[s], { n, from, sx } = m, P = this.scratch;
    const { shape: S, toes } = foot;
    for (let i = from; i < m.to; i++) { P[i * 3] = fine[i * 3] * sx; P[i * 3 + 1] = fine[i * 3 + 1]; P[i * 3 + 2] = fine[i * 3 + 2]; }

    // joints of this body, before sculpting
    const J = name => { const r = this.rig, i = r.i(`${name}.${s}`); return { h: [r.head[i].x * sx, r.head[i].y, r.head[i].z], t: [r.tail[i].x * sx, r.tail[i].y, r.tail[i].z] }; };
    const chain = [null, ...TOES.map(k => {
      const j = (k === 1 ? ['toe1-1', 'toe1-2'] : [1, 2, 3].map(q => `toe${k}-${q}`)).map(J);
      return [...j.map(q => q.h), j[j.length - 1].t].map((p, i) => p.map((v, c) => v + m.nudge[k][i][c]));
    })];
    const ankle = J('foot').h;

    // 1. shape fields
    const scale = 1;
    const apply = (name, a) => {
      if (Math.abs(a) < 1e-4) return;
      const { idx, d } = m.F[name], k = a * scale;
      for (let q = 0; q < idx.length; q++) { const o = (from + idx[q]) * 3, e = q * 3; P[o] += d[e] * k; P[o + 1] += d[e + 1] * k; P[o + 2] += d[e + 2] * k; }
    };
    apply('base', 1);
    for (const f of ['length', 'width', 'ballWidth', 'midWidth', 'heelWidth', 'heelRound', 'heelPad', 'instep', 'ballPad', 'ankleWidth', 'achilles', 'flesh', 'curve']) apply(f, S[f]);
    apply(S.arch > 0 ? 'archUp' : 'archDown', Math.abs(S.arch));
    apply('bunion', S.bunion); apply('bunionette', S.bunionette);
    apply('malleolusIn', S.malleolusIn - .1); apply('malleolusOut', S.malleolusOut - .1);
    // joints ride along with the skin around them
    const ride = p => {
      const v = (p[2] - ankle[2]), vv = clamp((p[2] - ankle[2] + (m.ankle[2] - m.z0)) / m.len, 0, 1), xm = (m.med(vv) + m.lat(vv)) / 2;
      p[0] += (p[0] - ankle[0]) * GROW; p[1] += (p[1] - ankle[1]) * GROW;
      p[2] += v * (GROW + .12 * S.length);
      p[0] += (p[0] - xm) * (.15 * S.width + .17 * S.ballWidth * bump(vv, .7, .17)) - 13 * MM * S.curve * sstep(.28, 1.05, vv) ** 2;
      return p;
    };
    for (const k of TOES) chain[k].forEach(ride);
    const lift1 = S.bunion * 2.5 * MM;
    chain[1][0][0] -= lift1;

    // 2. toes
    const spec = [null, ...TOES.map(k => this.toeSpec(k, S, toes, chain[k]))];
    const shift = [0, 0, 0, 0, 0, 0];
    const members = this.members(m);
    const before = P.slice(from * 3, m.to * 3);
    for (let pass = 0; pass < 2; pass++) {
      if (pass) P.set(before, from * 3);
      for (const k of TOES) bendToe(P, before, from, members[k], spec[k], shift[k]);
      if (pass === 0) this.space(m, P, members, spec, shift, S);
    }
    const joints = { ankle };
    for (const k of TOES) joints[k] = chain[k].map((p, j) => spec[k].at(spec[k].stops[j], 0, 0, shift[k]));

    // 3. nail beds are read from the smooth surface, before skin relief is added
    for (const k of TOES) {
      const pt = m.patch[k];
      for (let o = 0; o < pt.hit.length; o++) {
        if (!pt.hit[o]) continue;
        let x = 0, y = 0, z = 0;
        for (let j = 0; j < 3; j++) { const g = pt.idx[o * 3 + j] * 3, w = pt.w[o * 3 + j]; x += P[g] * w; y += P[g + 1] * w; z += P[g + 2] * w; }
        pt.pos[o * 3] = x; pt.pos[o * 3 + 1] = y; pt.pos[o * 3 + 2] = z;
      }
    }
    return { m, P, joints, spec };
  }

  members(m) {
    if (m.members) return m.members;
    return m.members = [null, ...TOES.map(k => {
      const idx = [], w = [];
      for (let i = 0; i < m.n; i++) if (m.toeW[k][i] > .004) { idx.push(i); w.push(m.toeW[k][i]); }
      return { idx: Uint32Array.from(idx), w: Float32Array.from(w) };
    })];
  }

  toeSpec(k, S, toes, chain) {
    const T = toes[k - 1], f = frame(chain);
    // toes pushed by a bunion or bunionette angle inwards at the ball
    let splay = T.splay * 14 * DEG;
    if (k === 1) splay += S.bunion * 24 * DEG;
    if (k === 2) splay += S.bunion * 5 * DEG;
    if (k === 5) splay -= S.bunionette * 13 * DEG;
    splay += S.fan * [0, -9, -4, 0, 5, 11][k] * DEG;
    const curl = T.curl, c = k === 1 ? { a: -10, b: 26, c: 0 } : { a: -20, b: 46, c: 26 };
    const bend = [curl * c.a * DEG - T.lift * 28 * DEG, curl * c.b * DEG, curl * c.c * DEG];
    return new Spine(f, { len: 1 + T.length, wide: 1 + T.width, tall: 1 + T.height, tip: T.tip, pad: T.pad, twist: T.twist * 35 * DEG, splay, bend, k });
  }

  /** Slide toes sideways so neighbours rest against each other with the requested gap. */
  space(m, P, members, spec, shift, S) {
    const NZ = 14, NH = 3;
    const ext = k => {
      const { idx, w } = members[k], c = new Float32Array(NZ * NH * 2);
      for (let q = 0; q < NZ * NH; q++) { c[q * 2] = 1e9; c[q * 2 + 1] = -1e9; }
      for (let q = 0; q < idx.length; q++) {
        if (w[q] < .75 || m.t[idx[q]] < .3) continue;
        const o = (m.from + idx[q]) * 3, zz = ((P[o + 2] - zlo) / dz) | 0, hh = Math.min(NH - 1, Math.max(0, ((P[o + 1] - ylo) / .008) | 0));
        if (zz < 0 || zz >= NZ) continue;
        const b = (hh * NZ + zz) * 2;
        c[b] = Math.min(c[b], P[o]); c[b + 1] = Math.max(c[b + 1], P[o]);
      }
      return c;
    };
    let zlo = 1e9, zhi = -1e9, ylo = 1e9;
    for (const k of TOES) for (const i of members[k].idx) if (m.t[i] > .3) { const o = (m.from + i) * 3; zlo = Math.min(zlo, P[o + 2]); zhi = Math.max(zhi, P[o + 2]); ylo = Math.min(ylo, P[o + 1]); }
    const dz = (zhi - zlo) / NZ + 1e-6, e = [null, ...TOES.map(ext)];
    const want = [0, 0, S.gap * 9 + .5, S.gap * 6.5 + .15, S.gap * 6.5 + .15, S.gap * 6.5 + .15];
    let acc = 0;
    const off = [0, 0, 0, 0, 0, 0];
    for (let k = 2; k <= 5; k++) {
      let gap = 1e9;
      for (let q = 0; q < NZ * NH; q++) if (e[k - 1][q * 2 + 1] > -1e8 && e[k][q * 2] < 1e8) gap = Math.min(gap, e[k][q * 2] - e[k - 1][q * 2 + 1]);
      if (gap > 1) gap = want[k] * MM;
      acc += want[k] * MM - gap;
      off[k] = clamp(acc, -.012, .02);
    }
    // share the movement out so the foot does not drift to one side
    const mean = off[3] * .6;
    for (const k of TOES) shift[k] = off[k] - mean * (k === 1 ? .55 : 1);
  }
}

// ---- toe spines -------------------------------------------------------------------------------
/** A toe's local frame: origin at the ball joint, d along, r lateral, n up. */
function frame(j) {
  const a = j[0], b = j[j.length - 1];
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
  d.forEach((q, i) => { d[i] = q / L; });
  const r = [d[2], 0, -d[0]], rl = Math.hypot(...r);
  r.forEach((q, i) => { r[i] = q / rl; });
  const n = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
  const stops = j.map(p => (p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]);
  // t: 0 at the ball joint, .5 at the first toe joint, .75 at the second, 1 at the tip
  const marks = stops.length === 3 ? [0, .5, 1] : [0, .5, .75, 1];
  const t = s => {
    if (s <= 0) return s / stops[1] * .5;
    for (let i = 1; i < stops.length; i++) if (s <= stops[i] || i === stops.length - 1) return marks[i - 1] + (s - stops[i - 1]) / (stops[i] - stops[i - 1]) * (marks[i] - marks[i - 1]);
    return 1;
  };
  return { o: a, d, r, n, stops, marks, t, L };
}
function local(f, x, y, z) {
  const a = x - f.o[0], b = y - f.o[1], c = z - f.o[2];
  return [a * f.d[0] + b * f.d[1] + c * f.d[2], a * f.r[0] + b * f.r[1] + c * f.r[2], a * f.n[0] + b * f.n[1] + c * f.n[2]];
}

class Spine {
  constructor(f, o) {
    Object.assign(this, o);
    this.f = f;
    this.stops = f.stops;
    const L = f.stops[f.stops.length - 1];
    this.L = L;
    // integrate the bent centreline once; vertices look it up
    const N = this.N = 72, lo = this.lo = -.35 * L, hi = this.hi = 1.35 * L;
    this.c = new Float32Array((N + 1) * 4);
    let x = this.stretch(lo), y = 0, ps = x;
    const widths = [.0055, .0042, .0032];
    const phi = s => { let a = 0; for (let j = 0; j < f.stops.length - 1; j++) a += (o.bend[j] || 0) * sstep(f.stops[j] - widths[j], f.stops[j] + widths[j], s); return a; };
    for (let i = 0; i <= N; i++) {
      const s = lo + (hi - lo) * i / N, ss = this.stretch(s), p = phi(s);
      if (i) { const pm = phi(s - (hi - lo) / N / 2); x += (ss - ps) * Math.cos(pm); y -= (ss - ps) * Math.sin(pm); }
      ps = ss;
      this.c.set([x, y, Math.cos(p), Math.sin(p)], i * 4);
    }
    this.cs = Math.cos(o.splay); this.sn = Math.sin(o.splay);
    this.out = [0, 0, 0];
  }

  stretch(s) { return s <= 0 ? s : s + (this.len - 1) * s * sstep(0, .5 * this.L, s); }

  /** Map local (along, lateral, up) to a canonical point on the reshaped toe. */
  at(s, l, h, shift = 0, out = [0, 0, 0]) {
    const t = this.f.t(s), g = clamp(s / this.L, 0, 1.2), on = sstep(-.02, .25, g);
    let w = lerp(1, this.wide, on), v = lerp(1, this.tall, on);
    const bulb = bump(t, .9, .17), neck = bump(t, .62, .13);
    // fill out the base mesh's narrow toe necks
    if (this.k === 1) w *= 1 + .07 * bump(t, .42, .2); else { w *= 1 + .13 * bump(t, .6, .2) + .05 * bulb; v *= 1 + .08 * bump(t, .55, .2) + .06 * bulb; }
    w *= 1 + this.tip * (.15 * bulb - .06 * neck); v *= 1 + this.tip * (.09 * bulb - .04 * neck);
    if (h < 0) v *= 1 + this.pad * (.34 * bump(t, .87, .16) - .08 * bump(t, .6, .1));
    l *= w; h *= v;
    if (this.twist) { const a = this.twist * sstep(0, .5, g), c = Math.cos(a), q = Math.sin(a), l0 = l; l = l * c + h * q; h = h * c - l0 * q; }
    const x = clamp((s - this.lo) / (this.hi - this.lo), 0, 1) * this.N, i = Math.min(this.N - 1, x | 0), e = x - i, c = this.c, a = i * 4;
    const cx = lerp(c[a], c[a + 4], e), cy = lerp(c[a + 1], c[a + 5], e), co = lerp(c[a + 2], c[a + 6], e), si = lerp(c[a + 3], c[a + 7], e);
    let along = cx + h * si, up = cy + h * co, lat = l + shift * sstep(-.1, .55, g);
    if (along > 0 || this.splay) {
      const k = sstep(-.004, .006, along), cs = lerp(1, this.cs, k), sn = lerp(0, this.sn, k), a0 = along;
      along = a0 * cs - lat * sn; lat = lat * cs + a0 * sn;
    }
    const { o, d, r, n } = this.f;
    out[0] = o[0] + d[0] * along + r[0] * lat + n[0] * up;
    out[1] = o[1] + d[1] * along + r[1] * lat + n[1] * up;
    out[2] = o[2] + d[2] * along + r[2] * lat + n[2] * up;
    return out;
  }
}

function bendToe(P, src, from, { idx, w }, spine, shift) {
  const f = spine.f, out = [0, 0, 0];
  for (let q = 0; q < idx.length; q++) {
    const e = idx[q] * 3, o = (from + idx[q]) * 3, x = src[e], y = src[e + 1], z = src[e + 2];
    const a = x - f.o[0], b = y - f.o[1], c = z - f.o[2];
    spine.at(a * f.d[0] + b * f.d[1] + c * f.d[2], a * f.r[0] + b * f.r[1] + c * f.r[2], a * f.n[0] + b * f.n[1] + c * f.n[2], shift, out);
    const k = w[q];
    P[o] += (out[0] - x) * k; P[o + 1] += (out[1] - y) * k; P[o + 2] += (out[2] - z) * k;
  }
}
