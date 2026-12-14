import * as THREE from 'three';
import { Kit } from './kit';
import type { TargetKind } from './levels';

// Arcade targets: clearly toys, never real animals.
//  - Oinkbot: a shiny wind-up robot shaped like a cartoon pig, with a visor, LED eyes, an antenna,
//    a propeller and a bullseye on its belly.
//  - Piggy balloon: a pink party balloon with a painted pig face, on a string.
//  - Practice dummy: a cardboard bullseye board with a pig face, wobbling on a spring.
// Prototypes are built once and cloned (sharing geometry and materials) for each spawn.

export interface TargetModel { group: THREE.Group; spin: THREE.Object3D | null; radius: number }

/** Hit radius in metres at size 1. */
export const TARGET_RADIUS: Record<TargetKind, number> = { bot: 0.55, balloon: 0.55, dummy: 0.62 };

export class TargetFactory {
  private k = new Kit();
  private protos = new Map<TargetKind, THREE.Group>();

  constructor() {
    this.protos.set('bot', this.bot());
    this.protos.set('balloon', this.balloon());
    this.protos.set('dummy', this.dummy());
  }

  make(kind: TargetKind, flying: boolean): TargetModel {
    const g = this.protos.get(kind)!.clone(true);
    const prop = g.getObjectByName('prop');
    if (prop) prop.visible = flying;
    const feet = g.getObjectByName('feet');
    if (feet) feet.visible = !flying;
    return { group: g, spin: prop && flying ? prop : null, radius: TARGET_RADIUS[kind] };
  }

  private bullseye(parent: THREE.Object3D, z: number, scale: number): void {
    const k = this.k;
    const rings: [number, string][] = [[0.22, '#ffffff'], [0.16, '#ff5c8a'], [0.1, '#ffffff'], [0.05, '#ffd45c']];
    rings.forEach(([r, c], i) => {
      const d = k.mesh(k.cyl(r * scale, r * scale, 0.01, 24), k.mat(c, { roughness: 0.5 }), 0, 0, z - i * 0.004, parent);
      d.rotation.x = Math.PI / 2;
    });
  }

  private bot(): THREE.Group {
    const k = this.k;
    const shell = k.mat('#ff9fbe', { roughness: 0.28, metalness: 0.35 });
    const silver = k.mat('#d6dbe6', { roughness: 0.25, metalness: 0.7 });
    const visorM = k.mat('#1c2033', { roughness: 0.15, metalness: 0.3 });
    const led = k.mat('#7ff6ff', { emissive: '#35d9ff', emissiveIntensity: 1.2, roughness: 0.3 });
    const gold = k.mat('#ffcf4a', { roughness: 0.3, metalness: 0.6 });
    const g = new THREE.Group();
    const b = k.mesh(k.sphere(0.5, 26, 18), shell, 0, 0, 0, g);
    b.scale.set(1, 0.92, 0.95);
    // Visor band with two LED eyes
    const visor = k.mesh(k.geo(new THREE.SphereGeometry(0.505, 26, 6, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.3, Math.PI * 0.16)), visorM, 0, 0, 0, g);
    visor.scale.set(1, 0.92, 0.95);
    for (const s of [-1, 1]) {
      const e = k.mesh(k.sphere(0.055, 12, 8), led, 0.15 * s, 0.13, -0.43, g);
      e.scale.set(1, 1, 0.4);
    }
    // Metal snout with LED nostrils
    const snout = k.mesh(k.cyl(0.13, 0.15, 0.12, 18), silver, 0, -0.04, -0.48, g);
    snout.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) {
      const n = k.mesh(k.sphere(0.025, 8, 6), led, 0.05 * s, -0.04, -0.545, g);
      n.scale.z = 0.4;
    }
    // Ears, antenna, wind-up key
    for (const s of [-1, 1]) {
      const ear = k.mesh(k.cone(0.12, 0.22, 4), silver, 0.3 * s, 0.4, -0.05, g);
      ear.rotation.z = -0.5 * s;
    }
    k.mesh(k.cyl(0.012, 0.012, 0.22, 6), silver, 0.12, 0.55, 0.05, g);
    k.mesh(k.sphere(0.04, 10, 8), gold, 0.12, 0.67, 0.05, g);
    const key = new THREE.Group();
    key.position.set(0, 0.05, 0.5);
    g.add(key);
    const shaft = k.mesh(k.cyl(0.02, 0.02, 0.14, 8), gold, 0, 0, 0.06, key);
    shaft.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) {
      const loop = k.mesh(k.torus(0.05, 0.016, Math.PI * 2, 14), gold, 0.06 * s, 0, 0.14, key);
      loop.rotation.y = Math.PI / 2;
    }
    // Bullseye belly so it reads as an arcade target
    const belly = new THREE.Group();
    belly.position.set(0, -0.2, -0.38);
    belly.rotation.x = 0.55;
    g.add(belly);
    this.bullseye(belly, 0, 0.75);
    // Propeller (flying bots) or little wheels (ground bots)
    const prop = new THREE.Group();
    prop.name = 'prop';
    prop.position.set(0, 0.58, 0);
    g.add(prop);
    k.mesh(k.cyl(0.03, 0.03, 0.12, 8), silver, 0, -0.04, 0, prop);
    for (const s of [-1, 1]) {
      const blade = k.mesh(k.box(0.42, 0.018, 0.08, 0.008), gold, 0.21 * s, 0.03, 0, prop);
      blade.rotation.x = 0.25 * s;
    }
    const feet = new THREE.Group();
    feet.name = 'feet';
    g.add(feet);
    for (const [x, z] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.18], [0.2, 0.18]]) {
      const w = k.mesh(k.cyl(0.08, 0.08, 0.06, 14), visorM, x, -0.45, z, feet);
      w.rotation.z = Math.PI / 2;
    }
    return g;
  }

  private balloon(): THREE.Group {
    const k = this.k;
    const pinkB = k.mat('#ff8fb1', { roughness: 0.2, metalness: 0.05 });
    const deep = k.mat('#e96a92', { roughness: 0.3 });
    const ink = k.mat('#33202a', { roughness: 0.3 });
    const str = k.mat('#f4f4f6', { roughness: 0.9 });
    const g = new THREE.Group();
    const b = k.mesh(k.sphere(0.5, 24, 18), pinkB, 0, 0, 0, g);
    b.scale.set(1, 1.12, 0.95);
    const snout = k.mesh(k.cyl(0.13, 0.13, 0.03, 18), deep, 0, -0.06, -0.47, g);
    snout.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) {
      k.mesh(k.sphere(0.03, 8, 6), ink, 0.045 * s, -0.06, -0.49, g).scale.z = 0.4;
      k.mesh(k.sphere(0.045, 10, 8), ink, 0.17 * s, 0.13, -0.43, g).scale.z = 0.4;
      const ear = k.mesh(k.cone(0.1, 0.18, 10), pinkB, 0.27 * s, 0.48, -0.05, g);
      ear.rotation.z = -0.45 * s;
      ear.scale.z = 0.5;
    }
    k.mesh(k.cone(0.06, 0.08, 10), pinkB, 0, -0.6, 0, g).rotation.x = Math.PI;
    k.mesh(k.cyl(0.006, 0.006, 1.1, 5), str, 0, -1.18, 0, g);
    // Tiny bullseye sticker
    const st = new THREE.Group();
    st.position.set(0.22, -0.28, -0.36);
    st.rotation.set(0.5, -0.4, 0);
    g.add(st);
    this.bullseye(st, 0, 0.45);
    return g;
  }

  private dummy(): THREE.Group {
    const k = this.k;
    const card = k.mat('#e8c48e', { roughness: 0.9 });
    const pinkD = k.mat('#ffb3c7', { roughness: 0.8 });
    const ink = k.mat('#33202a', { roughness: 0.5 });
    const spring = k.mat('#c9ccd3', { roughness: 0.3, metalness: 0.7 });
    const g = new THREE.Group();
    const board = k.mesh(k.cyl(0.6, 0.6, 0.07, 32), card, 0, 0, 0, g);
    board.rotation.x = Math.PI / 2;
    this.bullseye(g, -0.04, 2.2);
    for (const s of [-1, 1]) {
      const ear = k.mesh(k.cone(0.16, 0.26, 3), pinkD, 0.42 * s, 0.5, 0, g);
      ear.rotation.z = -0.6 * s;
      ear.scale.z = 0.25;
      k.mesh(k.sphere(0.05, 10, 8), ink, 0.22 * s, 0.26, -0.065, g).scale.z = 0.3;
    }
    const nose = k.mesh(k.cyl(0.12, 0.12, 0.02, 18), pinkD, 0, -0.32, -0.06, g);
    nose.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) k.mesh(k.sphere(0.025, 8, 6), ink, 0.04 * s, -0.32, -0.075, g).scale.z = 0.4;
    // Spring post
    const post = new THREE.Group();
    post.name = 'feet';
    g.add(post);
    for (let i = 0; i < 6; i++) {
      const coil = k.mesh(k.torus(0.07, 0.015, Math.PI * 2, 12), spring, 0, -0.66 - i * 0.07, 0, post);
      coil.rotation.x = Math.PI / 2;
    }
    k.mesh(k.cyl(0.18, 0.22, 0.08, 16), ink, 0, -1.1, 0, post);
    return g;
  }

  dispose(): void { this.k.dispose(); }
}
