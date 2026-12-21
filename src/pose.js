// Poses and toe actions. Everything is a set of rotations about anatomical axes in the rest stance.
import * as THREE from 'three';
import { clamp, lerp, sstep } from './util.js';

const D = Math.PI / 180, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// For the left side; the right mirrors unless given separately. Arms are directions [out, up, forward]
// for the upper arm and forearm, plus palm roll in degrees. Legs and spine are degrees:
// leg: [forward, out, turn], knee, foot: [point, roll, turn], spine: [bend, side, twist], neck likewise.
export const POSES = {
  apose: { ua: [.67, -.74, 0], fa: [.60, -.74, .30], palm: 0, leg: [0, 5, 2], knee: 0, foot: [0, 0, 0] },
  relaxed: { ua: [.20, -.97, -.10], fa: [.10, -.96, .24], palm: 12, leg: [0, 1.5, 6], knee: 0, foot: [0, 0, 0], spine: [0, 0, 0], neck: [2, 0, 0] },
  contrapposto: { ua: [.22, -.97, -.12], fa: [.06, -.95, .28], palm: 14, leg: [0, 0, 4], knee: 0, foot: [0, 0, 0], R: { leg: [10, 4, 16], knee: 19, foot: [8, -4, 4], ua: [.20, -.97, -.04], fa: [.08, -.88, .44], palm: 10 }, hip: 4.5, spine: [0, -5.5, 3], neck: [3, 3, -6] },
  hips: { ua: [.62, -.70, -.34], fa: [-.50, -.66, .52], palm: 40, wrist: 30, leg: [0, 4, 8], knee: 0, foot: [0, 0, 0], spine: [-2, 0, 0], neck: [1, 0, 0] },
  tiptoe: { ua: [.26, -.95, -.16], fa: [.20, -.97, .06], palm: 0, leg: [2, 1, 3], knee: 3, foot: [44, 0, 0], toes: -44, spine: [-3, 0, 0], neck: [-3, 0, 0] },
  seated: { ua: [.20, -.93, .28], fa: [-.10, -.42, .90], palm: 30, leg: [84, 4, 6], knee: 78, foot: [0, 0, 0], spine: [-3, 0, 0], neck: [5, 0, 0], seat: 1 },
};

export const ACTIONS = {
  wiggle: 'Wiggle', spread: 'Spread', scrunch: 'Scrunch', wave: 'Wave', point: 'Point', flex: 'Flex', bigup: 'Big toe up', tap: 'Tap', circle: 'Ankle circles', piano: 'Piano',
};

/** Target toe and ankle angles for an action at time t (seconds), scaled by strength. */
export function actionPose(name, t, amt, out) {
  const w = Math.PI * 2;
  const each = f => { for (let k = 0; k < 5; k++) f(k); };
  switch (name) {
    case 'wiggle': each(k => { out.curl[k] += amt * (Math.sin(w * t * 1.9 - k * 1.25) * .34 + Math.sin(w * t * 2.7 + k * 2.1) * .14); out.splay[k] += amt * Math.sin(w * t * 1.3 + k * 1.7) * .16; }); break;
    case 'spread': { const s = amt * ease(t, 2.6); out.spread += s; each(k => { out.curl[k] -= s * .14; }); break; }
    case 'scrunch': { const s = amt * ease(t, 2.2); each(k => { out.curl[k] += s * (k ? 1 : .8); }); out.arch += s * .4; break; }
    case 'wave': each(k => { const p = ((t * .75 - k * .11) % 1 + 1) % 1, s = Math.sin(clamp(p / .5) * Math.PI) ** 2; out.curl[k] -= amt * s * .85; }); break;
    case 'piano': each(k => { const p = ((t * 1.1 - (4 - k) * .13) % 1 + 1) % 1, s = Math.sin(clamp(p / .34) * Math.PI) ** 2; out.curl[k] += amt * (s * .7 - .25); }); break;
    case 'point': { const s = amt * ease(t, 3); out.point += s * .95; each(k => { out.curl[k] += s * .45; }); break; }
    case 'flex': { const s = amt * ease(t, 3); out.point -= s * .85; each(k => { out.curl[k] -= s * .7; }); break; }
    case 'bigup': { const s = amt * ease(t, 2.2); out.curl[0] -= s; each(k => { if (k) out.curl[k] += s * .24; }); break; }
    case 'tap': { const p = (t * 1.6) % 1, s = p < .55 ? Math.sin(p / .55 * Math.PI) : 0; out.point -= amt * s * .5; each(k => { out.curl[k] -= amt * s * .25; }); break; }
    case 'circle': out.point += amt * Math.sin(w * t * .38) * .62; out.roll += amt * Math.cos(w * t * .38) * .8; break;
  }
}
const ease = (t, period) => { const p = (t / period) % 1; return p < .3 ? sstep(0, .3, p) : p < .62 ? 1 : p < .92 ? 1 - sstep(.62, .92, p) : 0; };
export const blankPose = () => ({ curl: [0, 0, 0, 0, 0], splay: [0, 0, 0, 0, 0], spread: 0, point: 0, roll: 0, turn: 0, arch: 0 });

const v = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Quaternion();

export class Poser {
  constructor(human) {
    this.human = human;
    this.from = POSES.relaxed; this.to = POSES.relaxed; this.mix = 1;
    this.dyn = { L: blankPose(), R: blankPose() };
  }
  set(name, instant) { const p = POSES[name] || POSES.relaxed; if (p === this.to) return; this.from = this.current(); this.to = p; this.mix = instant ? 1 : 0; }
  current() { return this.mix >= 1 ? this.to : blend(this.from, this.to, sstep(0, 1, this.mix)); }

  /** Write the pose to the bones and stand the character on the floor. */
  apply(feet, breath = 0, spinePhase = 0) {
    const rig = this.human.rig, P = this.current();
    rig.reset();
    const [sb = 0, ss = 0, st = 0] = P.spine || [], hip = P.hip || 0;
    rig.rotate('root', Z, hip * D);
    if (P.seat) rig.rotate('root', X, -4 * D * P.seat);
    for (const [b, w] of [['spine05', .12], ['spine04', .24], ['spine03', .26], ['spine02', .22], ['spine01', .16]]) {
      rig.rotate(b, X, (sb * w + breath * (b === 'spine02' ? -.55 : b === 'spine01' ? .25 : 0)) * D);
      rig.rotate(b, Z, (ss - hip) * w * D); rig.rotate(b, Y, st * w * D);
    }
    const [nb = 0, ns = 0, nt = 0] = P.neck || [];
    for (const [b, w] of [['neck01', .3], ['neck02', .2], ['neck03', .2], ['head', .3]]) { rig.rotate(b, X, (nb + Math.sin(spinePhase * .31) * .6) * w * D); rig.rotate(b, Z, ns * w * D); rig.rotate(b, Y, (nt + Math.sin(spinePhase * .23) * 1.2) * w * D); }

    for (const s of ['L', 'R']) {
      const m = s === 'L' ? 1 : -1, p = s === 'R' && P.R ? { ...P, ...P.R } : P, n = b => `${b}.${s}`;
      rig.rotate(n('clavicle'), Z, m * (breath * .5 - 3 * (1 - p.ua[0])) * D);
      this.aim(n('upperarm01'), n('lowerarm01'), p.ua, m);
      this.aim(n('lowerarm01'), n('wrist'), p.fa, m);
      // the palm rolls about the forearm, shared between its two halves
      v.subVectors(rig.head[rig.i(n('wrist'))], rig.head[rig.i(n('lowerarm01'))]).normalize();
      rig.rotate(n('lowerarm02'), v, m * p.palm * .5 * D); rig.rotate(n('wrist'), v, m * p.palm * .5 * D);
      if (p.wrist) rig.rotate(n('wrist'), Z, -m * p.wrist * D);
      // fingers rest slightly curled
      for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) {
        const id = rig.i(n(`finger${f}-${j}`)); d.subVectors(rig.tail[id], rig.head[id]).normalize();
        up.set(0, 1, 0); if (f === 1) up.set(0, .3, 1).normalize();
        v.crossVectors(up, d).normalize(); rig.rotate(n(`finger${f}-${j}`), v, (f === 1 ? 5 : 9 + f * 2.5) * D);
      }
      const [lf, lo, lt] = p.leg;
      // legs rest slightly apart; `out` is measured from vertical
      const hp = rig.head[rig.i(n('upperleg01'))], an = rig.head[rig.i(n('foot'))], out = lo - Math.atan2((an.x - hp.x) * m, hp.y - an.y) / D;
      rig.rotate(n('upperleg01'), X, -lf * D); rig.rotate(n('upperleg01'), Y, m * lt * D); rig.rotate(n('upperleg01'), Z, m * out * D - hip * D);
      rig.rotate(n('lowerleg01'), X, p.knee * D);

      const f = feet[s].pose, e = this.dyn[s], [fp, fr, ft] = p.foot;
      // the ankle first cancels the leg's lean so a standing foot stays flat
      const flat = lf - p.knee;
      rig.rotate(n('foot'), Y, m * (ft + (f.turn + e.turn) * 22) * D);
      rig.rotate(n('foot'), Z, m * (fr - out + (f.roll + e.roll) * 20) * D);
      const pt = f.point + e.point;
      rig.rotate(n('foot'), X, (fp + flat + (pt > 0 ? pt * 42 : pt * 24)) * D);
      const toeBase = p.toes || 0;
      for (let k = 1; k <= 5; k++) {
        const one = rig.i(n(`toe${k}-1`)), last = rig.i(n(`toe${k}-${k === 1 ? 2 : 3}`));
        d.subVectors(rig.tail[last], rig.head[one]).normalize();
        v.crossVectors(Y, d).normalize();                         // curls the toe down about its own width
        const c = f.curl + e.curl[k - 1] + (k === 1 ? -f.big : 0), S = f.spread + e.spread;
        const fan = [-15, -6.5, 1.5, 9, 18][k - 1] * S + e.splay[k - 1] * 9;
        const ang = c > 0 ? [18 * c, 48 * c, 32 * c] : [46 * c, 6 * -c, 4 * -c];
        rig.rotate(n(`toe${k}-1`), Y, m * fan * D);
        rig.rotate(n(`toe${k}-1`), v, (ang[0] + toeBase) * D);
        rig.rotate(n(`toe${k}-2`), v, ang[1] * D);
        if (k > 1) rig.rotate(n(`toe${k}-3`), v, ang[2] * D);
      }
    }
    this.ground();
  }

  /** Swing a limb segment so it points along `dir` = [out, up, forward], keeping its parent's roll. */
  aim(bone, end, dir, m) {
    const rig = this.human.rig, B = rig.bone(bone);
    rig.root.updateMatrixWorld(true);
    B.parent.getWorldQuaternion(q);
    d.subVectors(rig.head[rig.i(end)], rig.head[rig.i(bone)]).normalize().applyQuaternion(q);
    v.set(dir[0] * m, dir[1], dir[2]).normalize();
    const swing = new THREE.Quaternion().setFromUnitVectors(d, v);
    B.quaternion.copy(q.clone().invert().multiply(swing).multiply(q));
  }

  /** Lowest skinned point of either foot sits on the floor. */
  ground() {
    const { rig, group, P } = this.human, h = this.human;
    group.position.set(0, 0, 0); group.updateMatrixWorld(true);
    this.pick ??= this.samples();
    let lo = 1e9;
    const si = h.assets.human.arrays.skinIndex, sw = h.assets.human.arrays.skinWeight;
    this.mats ??= rig.bones.map(() => new THREE.Matrix4());
    for (const i of this.used) this.mats[i].multiplyMatrices(rig.bones[i].matrixWorld, rig.skeleton.boneInverses[i]);
    for (const i of this.pick) {
      let y = 0; const x = P[i * 3], yy = P[i * 3 + 1], z = P[i * 3 + 2];
      for (let c = 0; c < 4; c++) { const w = sw[i * 4 + c] / 65535; if (w) { const e = this.mats[si[i * 4 + c]].elements; y += w * (e[1] * x + e[5] * yy + e[9] * z + e[13]); } }
      if (y < lo) lo = y;
    }
    group.position.y = -lo;
    group.updateMatrixWorld(true);
  }
  samples() {
    const h = this.human, out = [], used = new Set(), si = h.assets.human.arrays.skinIndex;
    for (const s of ['L', 'R']) { const m = h.feet.side[s]; for (let i = 0; i < m.n; i += 9) if (m.h[i] < .03) { out.push(m.from + i); for (let c = 0; c < 4; c++) used.add(si[(m.from + i) * 4 + c]); } }
    this.used = [...used];
    return out;
  }
}

function blend(a, b, t) {
  const num = (x = 0, y = 0) => lerp(+x, +y, t), arr = (x = [], y = [], n = 3) => Array.from({ length: n }, (_, i) => num(x[i], y[i]));
  const side = (p, s) => s === 'R' && p.R ? { ...p, ...p.R } : p;
  const part = s => { const x = side(a, s), y = side(b, s); return { ua: arr(x.ua, y.ua), fa: arr(x.fa, y.fa), palm: num(x.palm, y.palm), leg: arr(x.leg, y.leg), knee: num(x.knee, y.knee), foot: arr(x.foot, y.foot), toes: num(x.toes, y.toes), wrist: num(x.wrist, y.wrist) }; };
  return { ...part('L'), R: part('R'), hip: num(a.hip, b.hip), spine: arr(a.spine, b.spine), neck: arr(a.neck, b.neck), seat: num(a.seat, b.seat) };
}
