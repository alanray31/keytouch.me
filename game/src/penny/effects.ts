import * as THREE from 'three';

// Harmless pop effects: confetti and little stars that burst out and drift down.
// One InstancedMesh per shape keeps it to two draw calls however many pops are on screen.

const PALETTE = ['#ff5c8a', '#ffd45c', '#7fd8ff', '#b8ff3a', '#ffffff', '#c59bff', '#ff9a3a'];

interface Bit { alive: boolean; p: THREE.Vector3; v: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; life: number; max: number; size: number }

class Pool {
  readonly mesh: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(geo: THREE.BufferGeometry, count: number) {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.bits.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), life: 0, max: 1, size: 1 });
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, this.c.set('#ffffff'));
    }
  }

  emit(at: THREE.Vector3, n: number, speed: number, size: number, life: number): void {
    for (let i = 0; i < n; i++) {
      const idx = this.next;
      this.next = (this.next + 1) % this.bits.length;
      const b = this.bits[idx];
      b.alive = true;
      b.p.copy(at);
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + 0.1;
      b.v.set(Math.cos(a) * (1 - e * 0.5), e * 1.2, Math.sin(a) * (1 - e * 0.5)).multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      b.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.spin.set(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5);
      b.life = 0;
      b.max = life * (0.7 + Math.random() * 0.6);
      b.size = size * (0.7 + Math.random() * 0.6);
      this.mesh.setColorAt(idx, this.c.set(PALETTE[(Math.random() * PALETTE.length) | 0]));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    let any = false;
    this.bits.forEach((b, i) => {
      if (!b.alive) return;
      any = true;
      b.life += dt;
      if (b.life >= b.max) {
        b.alive = false;
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        return;
      }
      b.v.y -= 6 * dt;
      b.v.multiplyScalar(1 - 1.8 * dt);
      b.p.addScaledVector(b.v, dt);
      b.rot.x += b.spin.x * dt; b.rot.y += b.spin.y * dt; b.rot.z += b.spin.z * dt;
      const k = b.size * Math.min(1, (b.max - b.life) * 3);
      this.q.setFromEuler(b.rot);
      this.mesh.setMatrixAt(i, this.m.compose(b.p, this.q, this.s.set(k, k, k)));
    });
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.bits.forEach((b, i) => { b.alive = false; this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

function starGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.045 : 0.11;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}

export class Effects {
  readonly group = new THREE.Group();
  private confetti: Pool;
  private stars: Pool;

  constructor(lowQuality: boolean) {
    this.confetti = new Pool(new THREE.PlaneGeometry(0.09, 0.14), lowQuality ? 160 : 360);
    this.stars = new Pool(starGeo(), lowQuality ? 60 : 120);
    this.group.add(this.confetti.mesh, this.stars.mesh);
  }

  /** Confetti and stars where a target popped. Smaller and calmer with reduced motion. */
  pop(at: THREE.Vector3, reduced: boolean): void {
    this.confetti.emit(at, reduced ? 10 : 28, reduced ? 2 : 5, 1, reduced ? 0.6 : 1.3);
    this.stars.emit(at, reduced ? 3 : 8, reduced ? 1.5 : 4, 1.2, reduced ? 0.6 : 1.1);
  }

  /** A few sparkles when a dart bounces off scenery. */
  puff(at: THREE.Vector3): void { this.stars.emit(at, 3, 1.2, 0.5, 0.35); }

  update(dt: number): void { this.confetti.update(dt); this.stars.update(dt); }
  clear(): void { this.confetti.clear(); this.stars.clear(); }
  dispose(): void { this.confetti.dispose(); this.stars.dispose(); }
}
