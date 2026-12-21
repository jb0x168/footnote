// The cage: MakeHuman's base mesh, morphed by weighted targets, then turned into the fine mesh by
// precomputed Catmull-Clark stencils. Everything here is in metres.
const S = 0.1;                                   // MakeHuman works in decimetres

export class Shape {
  constructor({ human, targets }) {
    this.h = human;
    this.nCage = human.nCage;
    this.base = Float32Array.from(human.arrays.cage, v => v * S);
    this.cage = new Float32Array(this.base);
    this.targets = targets;
    this.nFine = human.nFine;
    const { stencilCount: c } = human.arrays;
    this.row = new Uint32Array(this.nFine + 1);
    for (let i = 0; i < this.nFine; i++) this.row[i + 1] = this.row[i] + c[i];
    this.weight = new Float32Array(human.arrays.stencilWeight.length);
    const w = human.arrays.stencilWeight;
    for (let i = 0; i < this.nFine; i++) {
      let s = 0;
      for (let j = this.row[i]; j < this.row[i + 1]; j++) s += w[j];
      for (let j = this.row[i]; j < this.row[i + 1]; j++) this.weight[j] = w[j] / s;
    }
    const [b, l, r] = human.partVerts;
    this.range = { body: [0, b], L: [b, b + l], R: [b + l, b + l + r] };
  }

  /** Rebuild the cage from a { targetName: weight } map. */
  morph(weights, out = this.cage) {
    out.set(this.base);
    const { index, delta } = this.targets.arrays;
    for (const name in weights) {
      const w = weights[name], t = this.targets.targets[name];
      if (!t || Math.abs(w) < 1e-4) continue;
      const k = w * t[2] * S;
      for (let i = t[0], e = t[0] + t[1]; i < e; i++) {
        const v = index[i] * 3, d = i * 3;
        out[v] += delta[d] * k; out[v + 1] += delta[d + 1] * k; out[v + 2] += delta[d + 2] * k;
      }
    }
    return out;
  }

  /** Evaluate fine vertices [from, to) of the subdivided surface. */
  refine(out, [from, to], cage = this.cage) {
    const { row, weight } = this, idx = this.h.arrays.stencilIndex;
    for (let i = from; i < to; i++) {
      let x = 0, y = 0, z = 0;
      for (let j = row[i], e = row[i + 1]; j < e; j++) {
        const v = idx[j] * 3, w = weight[j];
        x += cage[v] * w; y += cage[v + 1] * w; z += cage[v + 2] * w;
      }
      const o = i * 3;
      out[o] = x; out[o + 1] = y; out[o + 2] = z;
    }
    return out;
  }

  /** Mean position of a list of cage vertices (joints are defined this way). */
  mean(list, cage = this.cage) {
    let x = 0, y = 0, z = 0;
    for (const v of list) { x += cage[v * 3]; y += cage[v * 3 + 1]; z += cage[v * 3 + 2]; }
    const n = list.length;
    return [x / n, y / n, z / n];
  }
}

// ---- parameters -> target weights -------------------------------------------------------------
const tri = v => ({ min: Math.max(0, 1 - 2 * v), max: Math.max(0, 2 * v - 1), average: 1 - Math.abs(2 * v - 1) });

/** MakeHuman's macro system: sex, age, build, weight, height, proportions and ancestry blends. */
export function macroWeights(b, out = {}) {
  const add = (k, v) => { if (v) out[k] = (out[k] || 0) + v; };
  const sex = { female: 1 - b.sex, male: b.sex };
  const old = Math.min(1, Math.max(0, (b.age - 25) / 60));
  const age = { young: 1 - old, old };
  const mus = tri(b.muscle), wt = tri(b.weight), ht = tri(b.height), pr = tri(b.proportions);
  const rs = b.african + b.asian + b.caucasian || 1;
  const race = { african: b.african / rs, asian: b.asian / rs, caucasian: b.caucasian / rs };
  for (const g in sex) for (const a in age) {
    const ga = sex[g] * age[a];
    if (!ga) continue;
    for (const r in race) add(`${r}-${g}-${a}`, ga * race[r]);
    for (const m in mus) for (const w in wt) add(`universal-${g}-${a}-${m}muscle-${w}weight`, ga * mus[m] * wt[w]);
    add(`${g}-${a}-minheight`, ga * ht.min);
    add(`${g}-${a}-maxheight`, ga * ht.max);
    add(`${g}-${a}-uncommonproportions`, ga * pr.min);
    add(`${g}-${a}-idealproportions`, ga * pr.max);
  }
  return out;
}

/** Two-ended sliders: value in -1..1 picks the decrease or increase target. */
export function pairWeight(out, value, neg, pos) {
  if (!value) return;
  const list = value < 0 ? neg : pos;
  for (const n of [].concat(list || [])) out[n] = (out[n] || 0) + Math.abs(value);
}
