import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Small modelling kit shared by the characters, toys and arenas. Everything is built from
// primitives at runtime, so the game downloads no models or textures. The kit remembers every
// geometry and material it makes so a whole set can be disposed at once.

export class Kit {
  private items: { dispose(): void }[] = [];
  private mats = new Map<string, THREE.MeshStandardMaterial>();

  /** Smooth, softly glossy "CGI toy" material. Cached by its settings. */
  mat(color: string, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const key = color + JSON.stringify(opts);
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.02, ...opts });
      this.mats.set(key, m);
      this.items.push(m);
    }
    return m;
  }

  geo<T extends THREE.BufferGeometry>(g: T): T { this.items.push(g); return g; }

  sphere(r: number, w = 20, h = 14) { return this.geo(new THREE.SphereGeometry(r, w, h)); }
  box(x: number, y: number, z: number, radius = 0.02) { return this.geo(new RoundedBoxGeometry(x, y, z, 2, Math.min(radius, x / 2, y / 2, z / 2))); }
  cyl(rt: number, rb: number, h: number, seg = 16) { return this.geo(new THREE.CylinderGeometry(rt, rb, h, seg)); }
  capsule(r: number, len: number) { return this.geo(new THREE.CapsuleGeometry(r, len, 6, 12)); }
  cone(r: number, h: number, seg = 12) { return this.geo(new THREE.ConeGeometry(r, h, seg)); }
  torus(r: number, tube: number, arc = Math.PI * 2, seg = 24) { return this.geo(new THREE.TorusGeometry(r, tube, 8, seg, arc)); }

  mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
    const me = new THREE.Mesh(g, m);
    me.position.set(x, y, z);
    parent?.add(me);
    return me;
  }

  /** A capsule stretched between two points (arms, legs, posts). */
  limb(from: THREE.Vector3, to: THREE.Vector3, r: number, m: THREE.Material, parent?: THREE.Object3D): THREE.Mesh {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = Math.max(0.001, dir.length() - r * 2);
    const me = new THREE.Mesh(this.capsule(r, len), m);
    me.position.copy(from).addScaledVector(dir, 0.5);
    me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent?.add(me);
    return me;
  }

  /** Flat five-point star (for decals and sparkles). */
  star(outer: number, inner: number, depth = 0.01): THREE.BufferGeometry {
    const s = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? inner : outer;
      if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    return this.geo(depth > 0 ? new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }) : new THREE.ShapeGeometry(s));
  }

  dispose(): void {
    for (const it of this.items) it.dispose();
    this.items = [];
    this.mats.clear();
  }
}

/**
 * Merges every static mesh under `root` into one mesh per material, so scenery with hundreds of
 * little parts (daisies, fence pickets) costs a handful of draw calls. Objects marked
 * `userData.dynamic` (and their children) are left alone so they can still move.
 */
export function bakeStatic(root: THREE.Object3D, kit: Kit): void {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  const remove: THREE.Mesh[] = [];
  const visit = (o: THREE.Object3D) => {
    if (o.userData.dynamic) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material)) {
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
      g.clearGroups();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      const e = byMat.get(m.material) ?? { geos: [], cast: false, receive: false };
      e.geos.push(g);
      e.cast ||= m.castShadow;
      e.receive ||= m.receiveShadow;
      byMat.set(m.material, e);
      remove.push(m);
    }
    for (const c of [...o.children]) visit(c);
  };
  for (const c of [...root.children]) visit(c);
  for (const m of remove) m.removeFromParent();
  for (const [mat, e] of byMat) {
    const merged = mergeGeometries(e.geos, false);
    e.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(kit.geo(merged), mat);
    mesh.castShadow = e.cast;
    mesh.receiveShadow = e.receive;
    root.add(mesh);
  }
  // Drop groups left empty
  const empty: THREE.Object3D[] = [];
  root.traverse((o) => { if (o !== root && o.type === 'Group' && o.children.length === 0 && !o.userData.dynamic) empty.push(o); });
  for (const o of empty) o.removeFromParent();
}

/** Shadows on for every mesh in a group. */
export function castShadows(o: THREE.Object3D, receive = false): void {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = receive; } });
}
