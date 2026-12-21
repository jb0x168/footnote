// Lights, reflections and backdrop.
import * as THREE from 'three';
import { mrt } from './materials.js';

// Each setup: key/fill/rim as [azimuth, elevation, intensity, colour, softness], then softboxes for reflections
// as [azimuth, elevation, width, height, brightness, colour], then ambient dome [top, horizon, floor].
const SETUPS = {
  studio: { key: [38, 46, 2.7, 0xfff1e2, 5], fill: [-58, 18, .55, 0xdfe9ff], rim: [-152, 40, 1.9, 0xf4f6ff, 4],
    boxes: [[38, 42, 3.4, 4.2, 10, 0xfff3e6], [-62, 20, 2.2, 5, 3.2, 0xe2ebff], [-150, 34, 1.2, 5, 9, 0xffffff], [150, 30, 1.0, 5, 5, 0xffffff], [0, 86, 5, 5, 2.2, 0xffffff]], dome: [0x50545c, 0x34343a, 0x2a2622] },
  window: { key: [72, 30, 3.2, 0xf2f6ff, 9], fill: [-90, 10, .3, 0xffe8d0], rim: [-170, 30, .35, 0xffffff, 6],
    boxes: [[72, 26, 5.5, 5.5, 9, 0xeaf2ff], [-95, 10, 6, 4, .7, 0xffe6cc]], dome: [0x5a5f68, 0x4a4742, 0x352e28] },
  golden: { key: [58, 17, 3.8, 0xffb878, 2.4], fill: [-70, 25, .7, 0xa9c0ee], rim: [-128, 14, 2.8, 0xffa45c, 2],
    boxes: [[58, 15, 2.4, 2.4, 22, 0xffb070], [-128, 12, 1.4, 3, 12, 0xff9c58], [-60, 40, 7, 4, .9, 0x9fb8ea]], dome: [0x5d6f95, 0x8a6a50, 0x3a2c22] },
  dramatic: { key: [66, 52, 3.6, 0xfff0de, 3], fill: [-80, 10, .1, 0xb0c4ff], rim: [-140, 30, 3.2, 0xb9ccff, 3],
    boxes: [[66, 50, 2, 2.6, 13, 0xfff0de], [-140, 28, .8, 5, 12, 0xbccfff]], dome: [0x16181d, 0x101114, 0x0c0b0a] },
  clinical: { key: [12, 62, 1.9, 0xffffff, 12], fill: [-40, 30, 1.1, 0xf4f8ff], rim: [170, 40, .9, 0xffffff, 8],
    boxes: [[0, 80, 8, 8, 4.5, 0xffffff], [60, 20, 4, 5, 3, 0xffffff], [-60, 20, 4, 5, 3, 0xffffff]], dome: [0x9aa0a6, 0x8c9094, 0x77777a] },
};
const D2R = Math.PI / 180;
const dir = (az, el, v = new THREE.Vector3()) => v.set(Math.sin(az * D2R) * Math.cos(el * D2R), Math.sin(el * D2R), Math.cos(az * D2R) * Math.cos(el * D2R));

export class Studio {
  constructor(renderer, scene, pipeline) {
    Object.assign(this, { renderer, scene, pipeline });
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envs = {};
    const light = (cast, size) => {
      const l = new THREE.DirectionalLight(0xffffff, 1);
      l.castShadow = cast;
      if (cast) { l.shadow.mapSize.set(size, size); l.shadow.radius = 1.6; l.shadow.camera.near = .1; l.shadow.camera.far = 8; }
      scene.add(l, l.target);
      return l;
    };
    this.key = light(true, 2048); this.rim = light(true, 1024); this.fill = light(false); this.under = light(false);
    this.under.color.set(0xfff4ea); this.under.intensity = 0;
    this.focus = new THREE.Vector3(0, .8, 0); this.radius = 1.1; this.turn = 0; this.angle = 0;

    this.floorMat = mrt(new THREE.MeshPhysicalMaterial({ roughness: .62, metalness: 0, side: THREE.FrontSide, envMapIntensity: .8 }), pipeline.shared, {
      uniforms: { uFade: { value: new THREE.Vector2(.9, 2.6) } },
      pars: 'varying vec3 vWorld; uniform vec2 uFade;',
      vpars: 'varying vec3 vWorld;', vmain: 'vWorld = (modelMatrix * vec4(position, 1.)).xyz;',
      end: 'float fk = 1. - smoothstep(uFade.x, uFade.y, length(vWorld.xz)); fk = fk * fk * .92; gl_FragColor = vec4(gl_FragColor.rgb * fk, fk);',
    });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(3, 72).rotateX(-Math.PI / 2), this.floorMat);
    this.floor.receiveShadow = true;
    scene.add(this.floor);
    pipeline.hooks.push(n => this.jitter(n));
    this.set('studio');
  }

  env(name) {
    if (this.envs[name]) return this.envs[name];
    const s = SETUPS[name], sc = new THREE.Scene();
    const c = s.dome.map(h => new THREE.Color(h));
    const g = new THREE.SphereGeometry(20, 32, 24), p = g.attributes.position, col = new Float32Array(p.count * 3), t = new THREE.Color();
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 20; t.copy(c[1]).lerp(y > 0 ? c[0] : c[2], Math.min(1, Math.abs(y) * 1.6)); t.toArray(col, i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    for (const [az, el, w, h, b, hex] of s.boxes) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(b), side: THREE.DoubleSide }));
      dir(az, el, m.position).multiplyScalar(6); m.lookAt(0, 0, 0); sc.add(m);
    }
    return this.envs[name] = this.pmrem.fromScene(sc, .012, .1, 50).texture;
  }

  set(name) {
    this.setup = SETUPS[name] || SETUPS.studio;
    this.scene.environment = this.env(name);
    for (const k of ['key', 'fill', 'rim']) { this[k].intensity = this.setup[k][2]; this[k].color.set(this.setup[k][3]); }
    this.place();
  }

  backdrop(hex, exposure) {
    const c = new THREE.Color(hex), u = this.pipeline.mCompose.uniforms;
    this.floorMat.color.copy(c).multiplyScalar(.52);
    u.uBack.value.copy(c).multiplyScalar(.62); u.uBack2.value.copy(c).multiplyScalar(.16);
    this.pipeline.mFinal.uniforms.toneMappingExposure.value = 1.05 * 2 ** exposure;
  }

  /** Aim lights and shadow frusta at whatever is being looked at. */
  frameOn(focus, radius) { this.focus.copy(focus); this.radius = radius; this.place(); }

  place(n = 0) {
    const s = this.setup, turn = this.turn + this.angle, v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const k of ['key', 'fill', 'rim']) {
      const l = this[k], soft = (s[k][4] || 0) * D2R;
      dir(s[k][0] + turn, s[k][1], v);
      if (n && soft) {                                   // sample the light's disc, one point per still frame
        a.set(0, 1, 0).cross(v).normalize(); b.copy(v).cross(a);
        const q = Math.sqrt((n * .618034) % 1) * Math.tan(soft), t = n * 2.39996;
        v.addScaledVector(a, Math.cos(t) * q).addScaledVector(b, Math.sin(t) * q).normalize();
      }
      l.target.position.copy(this.focus); l.position.copy(this.focus).addScaledVector(v, 3);
      l.target.updateMatrixWorld(); l.updateMatrixWorld();
      if (l.castShadow) {
        const c = l.shadow.camera, r = this.radius;
        if (c.right !== r) { c.left = c.bottom = -r; c.right = c.top = r; c.near = .3; c.far = 6; c.updateProjectionMatrix(); }
        const texel = 2 * r / l.shadow.mapSize.x;
        l.shadow.normalBias = texel * 1.4; l.shadow.bias = -texel * .12;
      }
    }
    this.scene.environmentRotation.y = turn * D2R;
  }

  jitter(n) { this.place(n); }

  /** A soft light that comes up from under the floor when the camera goes there, to see soles by. */
  follow(cam, target) {
    const v = cam.position.clone().sub(target).normalize(), k = THREE.MathUtils.smoothstep(-v.y, .05, .45);
    this.under.intensity = 5.4 * k;
    // off to one side of the camera, so arches and creases get some shape
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    this.under.position.copy(target).addScaledVector(v, 1.5).addScaledVector(right, -1.5).addScaledVector(up, 1.1);
    this.under.target.position.copy(target); this.under.target.updateMatrixWorld();
  }
}
