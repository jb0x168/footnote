// Orbit, pan and zoom with inertia, plus animated framing. Left drag turns, right or shift drag pans,
// the wheel zooms towards the pointer, and two fingers pan and pinch.
import * as THREE from 'three';
import { clamp } from './util.js';

export class Rigged {
  constructor(camera, el) {
    this.camera = camera; this.el = el;
    this.target = new THREE.Vector3(0, .9, 0); this.az = .35; this.el_ = .08; this.dist = 4;
    this.goal = { target: this.target.clone(), az: this.az, el: this.el_, dist: this.dist };
    this.limits = { min: .3, max: 6, low: -.2, high: 1.45 };
    this.enabled = true; this.onStart = () => {}; this.pointers = new Map(); this.offset = new THREE.Vector2();
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.move(e));
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => this.pointers.delete(e.pointerId));
    el.addEventListener('wheel', e => { e.preventDefault(); this.wheel(e); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  down(e) { if (!this.enabled) return; try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey || e.metaKey }); this.flight = null; this.onStart(); }
  /** Let go of a pointer that something else is using. */
  release(id) { this.pointers.delete(id); }
  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p || !this.enabled) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (this.pointers.size === 2) {
      const o = [...this.pointers].find(([id]) => id !== e.pointerId)[1], a = Math.hypot(p.x - o.x, p.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      this.goal.dist = clamp(this.goal.dist * a / Math.max(b, 1), this.limits.min, this.limits.max); this.pan(dx / 2, dy / 2);
    } else if (p.pan) this.pan(dx, dy);
    else { this.goal.az -= dx * .0065; this.goal.el = clamp(this.goal.el + dy * .0055, this.limits.low, this.limits.high); }
    p.x = e.clientX; p.y = e.clientY;
  }
  pan(dx, dy) {
    const k = this.goal.dist * 2 * Math.tan(this.camera.fov * Math.PI / 360) / this.el.clientHeight, m = this.camera.matrixWorld;
    this.goal.target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 0), -dx * k).addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 1), dy * k);
    this.clampTarget?.(this.goal.target);
  }
  wheel(e) {
    if (!this.enabled) return;
    this.flight = null;
    const old = this.goal.dist, f = Math.exp(clamp(e.deltaY * (e.ctrlKey ? .012 : .0016), -.35, .35));
    this.goal.dist = clamp(old * f, this.limits.min, this.limits.max);
    const r = this.el.getBoundingClientRect(), k = (old - this.goal.dist) * 2 * Math.tan(this.camera.fov * Math.PI / 360) / r.height, m = this.camera.matrixWorld;
    this.goal.target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 0), (e.clientX - r.left - r.width / 2 - this.offset.x) * k).addScaledVector(new THREE.Vector3().setFromMatrixColumn(m, 1), -(e.clientY - r.top - r.height / 2 - this.offset.y) * k);
    this.clampTarget?.(this.goal.target);
  }
  /** Glide to a view. Angles in radians. */
  fly({ target, az, el, dist }, instant) {
    const g = this.goal;
    if (target) g.target.copy(target);
    if (az !== undefined) { let d = (az - this.az) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; g.az = this.az + d; }
    if (el !== undefined) g.el = el;
    if (dist !== undefined) g.dist = dist;
    this.flight = 1;
    if (instant) { this.target.copy(g.target); this.az = g.az; this.el_ = g.el; this.dist = g.dist; this.place(); this.jumped = true; }
  }
  /** Returns true while still moving. */
  update(dt) {
    const g = this.goal, k = 1 - Math.exp(-dt * (this.flight ? 5.2 : 16));
    const e = Math.abs(g.az - this.az) + Math.abs(g.el - this.el_) + Math.abs(Math.log(g.dist / this.dist)) + g.target.distanceTo(this.target) / this.dist;
    if (this.jumped) { this.jumped = false; return true; }
    if (e < 4e-4) { if (e > 0) { this.az = g.az; this.el_ = g.el; this.dist = g.dist; this.target.copy(g.target); this.place(); return true; } this.flight = null; return false; }
    this.az += (g.az - this.az) * k; this.el_ += (g.el - this.el_) * k; this.dist *= (g.dist / this.dist) ** k; this.target.lerp(g.target, k);
    this.place();
    return true;
  }
  place() {
    const c = Math.cos(this.el_);
    this.camera.position.set(Math.sin(this.az) * c, Math.sin(this.el_), Math.cos(this.az) * c).multiplyScalar(this.dist).add(this.target);
    this.camera.near = clamp(this.dist * .08, .004, .1); this.camera.far = this.dist + 12;
    // keep the subject centred in the part of the window the panels leave free
    this.camera.up.set(0, 1, 0); this.camera.lookAt(this.target); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }
}
