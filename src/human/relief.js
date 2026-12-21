// Skin-scale relief on the sculpted foot, and the nail plates that sit in it.
import { clamp, lerp, sstep, bump, noise3 } from '../util.js';
import { PATCH, TOES } from './foot.js';

const MM = 0.001;
export const CALLUS_SITES = ['heel', 'ball', 'outer', 'bigToe', 'tips', 'tops'];
export const NAIL_SHAPES = ['round', 'squoval', 'square', 'almond', 'coffin', 'pointed'];
const HALF = [0, .74, .70, .70, .70, .68];               // nail half width in patch units

/** Where each kind of callus forms, 0..1 per vertex. Computed once per foot. */
export function callusMasks(m) {
  const { n, u, v, h, plantar, t, dorsal, side, toeId, toe } = m;
  const c = Object.fromEntries(CALLUS_SITES.map(k => [k, new Float32Array(n)]));
  const vb1 = (toe[1][0][2] - m.z0) / m.len, vb5 = (toe[5][0][2] - m.z0) / m.len, vb3 = (toe[3][0][2] - m.z0) / m.len;
  for (let i = 0; i < n; i++) {
    const w = .8 + .35 * noise3(u[i] * 9, v[i] * 26, h[i] * 200), k = toeId[i], ti = t[i], pl = plantar[i];
    if (v[i] < .3) {
      const rim = bump(h[i] / MM, 7, 12) * sstep(.26, .12, v[i]) * (1 - .4 * pl), under = pl * bump(v[i], .09, .17) * bump(u[i], .5, .75) * 1.05;
      c.heel[i] = clamp(Math.max(rim * 1.05, under) * w);
    }
    if (k === 0 || ti < .3) {
      const a = bump(v[i], vb1 - .045, .085) * bump(u[i], .2, .27), b = bump(v[i], vb3 - .06, .075) * bump(u[i], .5, .32) * .95;
      c.ball[i] = clamp(Math.max(a, b) * pl * w * 1.15);
      c.outer[i] = clamp(bump(v[i], vb5 - .02, .10) * sstep(.58, .9, u[i]) * sstep(24, 10, h[i] / MM) * w * 1.15);
    }
    if (k === 1) {
      const pinch = bump(ti, .72, .17) * sstep(.25, .85, -side[i]) * (1 - sstep(.05, .6, dorsal[i]));
      const pad = bump(ti, .72, .13) * sstep(.55, .95, -dorsal[i]) * .6;
      c.bigToe[i] = clamp(Math.max(pinch, pad) * w * 1.15);
    }
    if (k > 1) {
      c.tips[i] = clamp(sstep(.86, 1.02, ti) * sstep(.35, -.35, dorsal[i]) * w * 1.1);
      c.tops[i] = clamp(bump(ti, .5, .085) * sstep(.72, .97, dorsal[i]) * w * 1.1);
      if (k === 5) c.tops[i] = clamp(Math.max(c.tops[i], bump(ti, .5, .12) * sstep(.5, .92, side[i]) * w));
    }
  }
  return c;
}

/** One nail plate's surface, read from the skin patch under it. */
export class NailForm {
  constructor(m, k, N) {
    this.k = k; this.N = N;
    const { nu, nv, aMin, aMax, bMin, bMax } = PATCH, pos = m.patch[k].pos;
    const at = (a, b) => {
      const x = clamp((a - aMin) / (aMax - aMin) * (nu - 1), 0, nu - 1.001), y = clamp((b - bMin) / (bMax - bMin) * (nv - 1), 0, nv - 1.001);
      const i = x | 0, j = y | 0, e = x - i, f = y - j, o = [0, 0, 0];
      for (let c = 0; c < 3; c++) o[c] = lerp(lerp(pos[(j * nu + i) * 3 + c], pos[(j * nu + i + 1) * 3 + c], e), lerp(pos[((j + 1) * nu + i) * 3 + c], pos[((j + 1) * nu + i + 1) * 3 + c], e), f);
      return o;
    };
    this.at = at;
    const aw = this.aw = HALF[k] * (1 + .22 * N.width);
    this.b0 = lerp(.26, -.04, clamp(.5 + .5 * N.bed));     // where the nail leaves the cuticle
    // cross-sections along the bed, smoothed so skin texture never prints through the nail
    const R = this.R = 13, rows = [];
    for (let i = 0; i < R; i++) {
      const b = lerp(this.b0, 1, i / (R - 1)), C = at(0, b), L = at(-aw, b), Q = at(aw, b), L2 = at(-aw * .5, b), Q2 = at(aw * .5, b);
      const mid = [0, 1, 2].map(c => (L[c] + Q[c]) / 2), T = [0, 1, 2].map(c => (Q[c] - L[c]) / 2);
      const crown = [0, 1, 2].map(c => (C[c] * .5 + (L2[c] + Q2[c]) * .25) - mid[c]);
      rows.push([...mid, ...T, ...crown.map(c => c * 1.12)]);
    }
    for (let it = 0; it < 7; it++) {
      const s = rows.map(r => r.slice());
      for (let i = 1; i < R - 1; i++) for (let c = 0; c < 9; c++) rows[i][c] = s[i][c] * .4 + (s[i - 1][c] + s[i + 1][c]) * .3;
    }
    this.rows = rows;
    let L = 0;
    for (let i = 1; i < R; i++) L += Math.hypot(...[0, 1, 2].map(c => rows[i][c] + rows[i][c + 6] - rows[i - 1][c] - rows[i - 1][c + 6]));
    this.bed = L / MM;                                     // mm
    const mid = rows[R >> 1];
    this.halfW = Math.hypot(mid[3], mid[4], mid[5]) / MM;
    this.up = unit(mid.slice(6));
    const a = rows[R - 5], z = rows[R - 1];
    this.dir = unit([0, 1, 2].map(c => z[c] + z[c + 6] * .9 - a[c] - a[c + 6] * .9));
    // plate normal at the free end: perpendicular to the growth direction
    const dn = dot(this.up, this.dir);
    this.endUp = unit(this.up.map((q, c) => q - this.dir[c] * dn));
    this.free = N.length < 0 ? 0 : N.length;
  }

  /** Cross-section frame y mm from the cuticle: [mid, tangent, crown]. */
  frame(y) {
    const { rows, R } = this, f = y / this.bed * (R - 1);
    if (f <= R - 1.0001) {
      const x = Math.max(f, -1.2), i = clamp(Math.floor(x), 0, R - 2), e = x - i;
      return rows[i].map((q, c) => lerp(q, rows[i + 1][c], e));
    }
    const e = (y - this.bed) * MM, r = rows[R - 1].slice(), droop = this.N.droop * e * e * 22;
    for (let c = 0; c < 3; c++) r[c] += this.dir[c] * e - this.endUp[c] * droop;
    return r;
  }

  /** Point on the plate. u: -1..1 across, y: mm from the cuticle, up: mm above the bed. */
  point(u, y, up = 0, narrow = 1) {
    const r = this.frame(y), N = this.N, w = 1 - Math.abs(u) ** 2.3, curve = 1 + .55 * N.curve;
    const lift = up + .1 + N.lift * 3.2 * clamp(y / this.bed, 0, 2.5) ** 2 + .22 * clamp(y / this.bed);
    const o = [0, 0, 0], e = clamp((y - this.bed) / 3);
    for (let c = 0; c < 3; c++) {
      const n = lerp(this.up[c], this.endUp[c], e);
      o[c] = r[c] + r[c + 3] * u * narrow + r[c + 6] * (w * curve - (curve - 1) * .62) + n * lift * MM;
    }
    return o;
  }

  /** Where the free edge is for a given u, and how much the overhang narrows by then. */
  edge(u) {
    const a = Math.abs(u), hw = this.halfW, f = this.free, s = this.N.shape;
    const arc = 1 - Math.sqrt(Math.max(0, 1 - a * a * .98));
    const drop = { round: arc * hw * .62, squoval: a ** 7 * hw * .34, square: a ** 14 * hw * .10, almond: arc * (hw * .62 + f * .35), coffin: a ** 12 * hw * .12, pointed: arc * hw * .6 + a * f * .55 }[s];
    return this.bed + f - drop;
  }

  narrow(y) {
    if (y <= this.bed || !this.free) return 1;
    const e = clamp((y - this.bed) / Math.max(this.free, 4));
    return 1 - { round: .06, squoval: .04, square: .0, almond: .42, coffin: .40, pointed: .74 }[this.N.shape] * e ** 1.25;
  }
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };

/** Displace the foot's skin along its normals, in place. P and N are world space. */
export function addRelief(m, masks, foot, forms, P, Nr, spot, sx) {
  const { n, from, t, dorsal, side, toeId, vein, tendon, plantar, web, up } = m, { shape: S, skin: K, toes } = foot;
  const bone = clamp(.35 - .5 * S.flesh, 0, 1.2);
  for (let i = 0; i < n; i++) {
    const o = (from + i) * 3, k = toeId[i], ti = t[i];
    let d = 0, cal = 0, fold = 0;
    for (const c of CALLUS_SITES) { const q = masks[c][i] * K['callus_' + c]; if (q > cal) cal = q; }
    d += tendon[i] * (S.tendons * 1.9 + bone * .35);
    d += vein[i] * K.veins * 1.0;
    d += cal * (.6 + 1.0 * K.callusBuild);
    if (k) {
      const T = toes[k - 1], j1 = bump(ti, .5, .085), j2 = k === 1 ? 0 : bump(ti, .75, .05), top = sstep(.35, .9, dorsal[i]);
      d += (j1 * .95 + j2 * .45) * top * (.25 + 1.5 * T.knuckle);
      const under = sstep(.3, .85, -dorsal[i]);
      d -= under * (bump(ti, .5, .045) * .55 + (k === 1 ? 0 : bump(ti, .74, .03) * .3));
      d -= under * bump(ti, .16, .09) * .8;
    }
    d -= web[i] * S.web * 1.4 * (1 - .4 * Math.abs(up[i]));
    // nail bed and folds
    const b = m.nailB[i], F = k && forms[k];
    if (F && b > -.6 && b < 1.6 && Math.abs(m.nailA[i]) < 1.9) {
      const a = m.nailA[i], bl = (b - F.b0) / (1 - F.b0), y = bl * F.bed, hw = F.halfW;
      const x = Math.abs(a) / F.aw * hw, rc = hw * .62;
      // signed distance to the plate outline: rounded at the cuticle, open at the tip
      const qx = x - (hw - rc), qy = -(y - rc);
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rc;
      const q = F.point(clamp(a / F.aw, -1, 1), clamp(y, 0, F.bed + 1.5)), N = foot.nails[k - 1];
      const px = P[o] * sx, py = P[o + 1], pz = P[o + 2], nx = Nr[o] * sx, ny = Nr[o + 1], nz = Nr[o + 2];
      const gap = ((q[0] - px) * nx + (q[1] - py) * ny + (q[2] - pz) * nz) / MM;
      const tip = 1 - sstep(.80, 1.02, bl), puff = .36 + .5 * N.folds;
      const inside = sstep(.35, -.75, sd), outside = (1 - inside) * Math.exp(-((Math.max(sd - .55, 0) / (1.1 + hw * .16)) ** 2)) * tip;
      const root = sstep(.35, -.1, bl);
      const wantIn = Math.min(gap, 1.6) - .34, wantOut = clamp(gap, -.4, 1.5) + puff * (1 - .45 * root) + N.thickness * .22;
      const on = inside * sstep(1.1, .93, bl);
      d = lerp(d, wantIn, on);
      d = lerp(d, wantOut, outside * .92);
      fold = Math.max(outside, on * .6);
    }
    P[o] += Nr[o] * d * MM; P[o + 1] += Nr[o + 1] * d * MM; P[o + 2] += Nr[o + 2] * d * MM;
    const e = (from + i) * 4;
    spot[e] = cal; spot[e + 1] = vein[i]; spot[e + 2] = fold;
  }
}

// ---- nail geometry ----------------------------------------------------------------------------
export const NAIL = { NU: 21, NV: 34 };
const count = NAIL.NU * NAIL.NV;
export const nailVertexCount = count * 2 + (NAIL.NU + NAIL.NV) * 4;

/** Indices for one nail: top sheet, underside and a rolled rim between them. */
export function nailIndex() {
  const { NU, NV } = NAIL, idx = [];
  for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) {
    const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
    idx.push(a, c, b, b, c, d);
    idx.push(count + a, count + b, count + c, count + b, count + d, count + c);
  }
  const ring = rim(), n = ring.length, base = count * 2;
  for (let i = 0; i < n; i++) { const a = base + i, b = base + (i + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); }
  return idx;
}
function rim() {
  const { NU, NV } = NAIL, r = [];
  for (let i = 0; i < NU; i++) r.push(i);
  for (let j = 1; j < NV; j++) r.push(j * NU + NU - 1);
  for (let i = NU - 2; i >= 0; i--) r.push((NV - 1) * NU + i);
  for (let j = NV - 2; j > 0; j--) r.push(j * NU);
  return r;
}
const RIM = rim();

/** Write one nail's vertices (canonical space) at `off`; data = (u, y/bed, mm past the bed, top). */
export function buildNail(F, pos, data, off) {
  const { NU, NV } = NAIL, N = F.N, th = .28 + N.thickness * 2.1, root = -1.4;
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = Math.sin((i / (NU - 1) * 2 - 1) * Math.PI / 2 * .96) / Math.sin(Math.PI / 2 * .96), v = j / (NV - 1);
    const end = F.edge(u), y = lerp(root, end, v), nr = F.narrow(y), o = off + j * NU + i;
    // thin at the root and rounded towards the sides, full thickness at the free edge
    const bevel = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 6)), body = lerp(.55, 1, sstep(0, F.bed * .5, y));
    const ridges = N.ridges * .16 * (noise3(u * 11 + F.k * 5, y * .04, F.k) + .5 * noise3(u * 25, y * .06, 3)) * bevel;
    const lip = 1 - .3 * sstep(end - .5, end, y);
    pos.set(F.point(u, y, th * body * lip * (.35 + .65 * bevel) + ridges, nr), o * 3);
    pos.set(F.point(u, y, -.03, nr), (o + count) * 3);
    const d = [u, y / F.bed, y - F.bed, 1];
    data.set(d, o * 4); d[3] = 0; data.set(d, (o + count) * 4);
  }
  RIM.forEach((r, i) => {
    const a = off + r, b = off + count + r, c = off + count * 2 + i, d = c + RIM.length;
    for (let q = 0; q < 3; q++) { pos[c * 3 + q] = pos[a * 3 + q]; pos[d * 3 + q] = pos[b * 3 + q]; }
    for (let q = 0; q < 4; q++) { data[c * 4 + q] = data[a * 4 + q]; data[d * 4 + q] = data[b * 4 + q]; }
    data[d * 4 + 3] = .5; data[c * 4 + 3] = .75;
  });
}
export { TOES, RIM };
