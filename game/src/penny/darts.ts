import * as THREE from 'three';
import { Kit } from './kit';

// Foam darts: soft orange bodies with rounded blue tips. Pooled, so firing never allocates.

export interface Dart {
  alive: boolean;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  /** One-Shot: the target this dart was meant for. */
  forTarget: number;
}

const FWD = new THREE.Vector3(0, 0, -1);

export class Darts {
  readonly group = new THREE.Group();
  readonly list: Dart[] = [];
  private k = new Kit();

  constructor(count = 28) {
    const body = this.k.cyl(0.022, 0.022, 0.16, 10);
    const tip = this.k.sphere(0.03, 12, 8);
    const fin = this.k.box(0.07, 0.006, 0.04, 0.003);
    const bodyM = this.k.mat('#ff9a3a', { roughness: 0.8 });
    const tipM = this.k.mat('#3d63c9', { roughness: 0.5 });
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(body, bodyM);
      b.rotation.x = Math.PI / 2;
      g.add(b);
      const tp = new THREE.Mesh(tip, tipM);
      tp.position.z = -0.09;
      tp.scale.z = 1.3;
      g.add(tp);
      for (const r of [0, Math.PI / 2]) {
        const f = new THREE.Mesh(fin, tipM);
        f.position.z = 0.07;
        f.rotation.z = r;
        g.add(f);
      }
      g.visible = false;
      this.group.add(g);
      this.list.push({ alive: false, mesh: g, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, forTarget: 0 });
    }
  }

  fire(from: THREE.Vector3, vel: THREE.Vector3, forTarget = 0): Dart {
    let d = this.list.find((x) => !x.alive);
    if (!d) d = this.list.reduce((a, b) => (a.life > b.life ? a : b));
    d.alive = true;
    d.pos.copy(from);
    d.prev.copy(from);
    d.vel.copy(vel);
    d.life = 0;
    d.forTarget = forTarget;
    d.mesh.visible = true;
    d.mesh.position.copy(from);
    d.mesh.quaternion.setFromUnitVectors(FWD, vel.clone().normalize());
    return d;
  }

  /** Moves live darts. The caller tests the segment prev → pos for hits. */
  step(dt: number): void {
    for (const d of this.list) {
      if (!d.alive) continue;
      d.prev.copy(d.pos);
      d.pos.addScaledVector(d.vel, dt);
      d.life += dt;
      d.mesh.position.copy(d.pos);
    }
  }

  kill(d: Dart): void { d.alive = false; d.mesh.visible = false; }
  clear(): void { for (const d of this.list) this.kill(d); }
  get liveCount(): number { return this.list.filter((d) => d.alive).length; }
  dispose(): void { this.k.dispose(); }
}

/** Distance along segment a→b (0..1) where it first touches a sphere, or -1. */
export function segmentSphere(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number): number {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
  const A = dx * dx + dy * dy + dz * dz;
  const B = 2 * (fx * dx + fy * dy + fz * dz);
  const C = fx * fx + fy * fy + fz * fz - r * r;
  if (C <= 0) return 0;
  if (A === 0) return -1;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return -1;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t >= 0 && t <= 1 ? t : -1;
}
