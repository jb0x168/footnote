// The rig. Every bone rests with an identity rotation, so a pose is written directly as rotations
// about world axes in the rest stance, and joints can move freely as the body is reshaped.
import * as THREE from 'three';

export class Rig {
  constructor(human) {
    this.defs = human.bones;
    this.byName = {};
    this.bones = human.bones.map((b, i) => {
      const bone = new THREE.Bone();
      bone.name = b.name;
      this.byName[b.name] = i;
      return bone;
    });
    human.bones.forEach((b, i) => { if (b.parent >= 0) this.bones[b.parent].add(this.bones[i]); });
    this.root = this.bones[0];
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.head = human.bones.map(() => new THREE.Vector3());
    this.tail = human.bones.map(() => new THREE.Vector3());
    this.offset = new THREE.Vector3();
  }

  i(name) { return this.byName[name]; }
  bone(name) { return this.bones[this.byName[name]]; }

  /** Take joint positions from the shaped cage. */
  fit(shape) {
    this.defs.forEach((b, i) => {
      this.head[i].fromArray(shape.mean(b.head));
      this.tail[i].fromArray(shape.mean(b.tail));
    });
  }

  /** After joints have been set (and possibly moved by the foot sculptor), rebuild the bind pose. */
  bind() {
    this.defs.forEach((b, i) => {
      const p = b.parent >= 0 ? this.head[b.parent] : null;
      this.bones[i].position.copy(this.head[i]);
      if (p) this.bones[i].position.sub(p);
      this.skeleton.boneInverses[i].makeTranslation(-this.head[i].x, -this.head[i].y, -this.head[i].z);
    });
  }

  reset() { for (const b of this.bones) b.quaternion.identity(); }

  rotate(name, axis, angle) {
    if (!angle) return;
    const b = this.bone(name);
    b.quaternion.multiply(tq.setFromAxisAngle(axis, angle));
  }
}
const tq = new THREE.Quaternion();
