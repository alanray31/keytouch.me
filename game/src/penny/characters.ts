import * as THREE from 'three';
import { Kit, castShadows } from './kit';
import type { Loadout } from './loadouts';

// Penny, Pigpool and the toy blasters. Original stylised characters built from primitives.
// Penny: a cheerful adventurer with long strawberry-blonde hair, light freckles, blue-grey eyes,
// a cream adventure tee and teal sneakers. Pigpool: her round pink pig buddy with a teal bandana.
// Both face -z (into the arena). Feet are at y = 0.

const UP = new THREE.Vector3(0, 1, 0);

export interface Penny {
  root: THREE.Group;
  /** World-space muzzle of the current blaster. */
  muzzle(out: THREE.Vector3): THREE.Vector3;
  setBlaster(l: Loadout): void;
  /** t: seconds, moving: 0..1, recoil: 0..1, reload: 0..1 progress (1 = not reloading), aimPitch radians, cheer: 0..1 */
  animate(t: number, s: { moving: number; recoil: number; reload: number; pitch: number; cheer: number; reduced: boolean }): void;
  dispose(): void;
}

export function createPenny(): Penny {
  const k = new Kit();
  const skin = k.mat('#f6d2bd', { roughness: 0.6 });
  const cheek = k.mat('#f3a49a', { roughness: 0.7 });
  const hair = k.mat('#cf8450', { roughness: 0.5 });
  const hairHi = k.mat('#e6ae73', { roughness: 0.45 });
  const tee = k.mat('#f1ead8', { roughness: 0.75 });
  const teeArt = k.mat('#3d63c9', { roughness: 0.6 });
  const teeStar = k.mat('#ffd45c', { roughness: 0.5 });
  const shorts = k.mat('#2f3f6e', { roughness: 0.8 });
  const shoe = k.mat('#3cc6c0', { roughness: 0.5 });
  const sole = k.mat('#ffffff', { roughness: 0.6 });
  const white = k.mat('#ffffff', { roughness: 0.25 });
  const iris = k.mat('#6f8ea6', { roughness: 0.25 });
  const pupil = k.mat('#14171d', { roughness: 0.2 });
  const glint = k.mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.8 });
  const brow = k.mat('#a8603a');
  const freckle = k.mat('#d79572');
  const lip = k.mat('#d9776f');

  const root = new THREE.Group();
  root.name = 'penny';
  const body = new THREE.Group();
  root.add(body);

  // Legs, shorts and sneakers
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0.09 * s, 0.5, 0);
    body.add(leg);
    k.limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.42, 0), 0.068, skin, leg);
    const sh = k.mesh(k.sphere(0.085, 14, 10), shoe, 0, -0.44, -0.035, leg);
    sh.scale.set(1, 0.7, 1.55);
    const so = k.mesh(k.cyl(0.09, 0.09, 0.025, 14), sole, 0, -0.485, -0.035, leg);
    so.scale.set(1, 1, 1.5);
    legs.push(leg);
  }
  const hips = k.mesh(k.cyl(0.17, 0.19, 0.2, 18), shorts, 0, 0.52, 0, body);
  hips.scale.z = 0.8;

  // Torso: cream tee with an original wave-and-star graphic on the front
  const torso = k.mesh(k.capsule(0.175, 0.2), tee, 0, 0.78, 0, body);
  torso.scale.z = 0.78;
  const wave = k.mesh(k.torus(0.08, 0.022, Math.PI, 18), teeArt, 0, 0.8, -0.135, body);
  wave.rotation.z = Math.PI;
  const wave2 = k.mesh(k.torus(0.06, 0.016, Math.PI, 16), teeArt, 0, 0.75, -0.138, body);
  wave2.rotation.z = Math.PI;
  const st = k.mesh(k.star(0.035, 0.016, 0.01), teeStar, 0.07, 0.86, -0.14, body);
  st.rotation.y = Math.PI;
  k.mesh(k.cyl(0.06, 0.07, 0.08, 12), skin, 0, 0.98, 0, body);

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.18, 0);
  body.add(head);
  const skull = k.mesh(k.sphere(0.25, 28, 20), skin, 0, 0, 0, head);
  skull.scale.set(1, 1.02, 0.96);
  for (const s of [-1, 1]) {
    const ey = k.mesh(k.sphere(0.052, 16, 12), white, 0.09 * s, 0.01, -0.207, head);
    ey.scale.set(1.05, 1.15, 0.5);
    const ir = k.mesh(k.sphere(0.036, 14, 10), iris, 0.09 * s, 0.005, -0.228, head);
    ir.scale.set(1, 1.1, 0.45);
    k.mesh(k.sphere(0.018, 10, 8), pupil, 0.09 * s, 0.005, -0.238, head);
    k.mesh(k.sphere(0.008, 6, 5), glint, 0.09 * s + 0.012, 0.02, -0.244, head);
    const br = k.mesh(k.capsule(0.009, 0.05), brow, 0.09 * s, 0.085, -0.215, head);
    br.rotation.z = Math.PI / 2 + 0.15 * s;
    const ch = k.mesh(k.sphere(0.04, 10, 8), cheek, 0.15 * s, -0.06, -0.18, head);
    ch.scale.set(1, 0.6, 0.3);
    for (let i = 0; i < 4; i++) {
      k.mesh(k.sphere(0.0065, 5, 4), freckle, s * (0.045 + (i % 2) * 0.03 + i * 0.008), -0.035 + ((i * 7) % 3) * 0.012, -0.236 + i * 0.004, head);
    }
  }
  const nose = k.mesh(k.sphere(0.022, 10, 8), skin, 0, -0.035, -0.245, head);
  nose.scale.set(1, 0.8, 0.8);
  const smile = k.mesh(k.torus(0.05, 0.011, Math.PI, 14), lip, 0, -0.085, -0.222, head);
  smile.rotation.z = Math.PI;
  smile.rotation.x = -0.2;
  for (const s of [-1, 1]) {
    const ear = k.mesh(k.sphere(0.045, 10, 8), skin, 0.245 * s, -0.01, 0, head);
    ear.scale.set(0.5, 1, 0.8);
  }

  // Hair: cap, side-swept bangs, long back and side locks (they sway)
  const cap = k.mesh(k.geo(new THREE.SphereGeometry(0.27, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62)), hair, 0, 0.02, 0.025, head);
  cap.rotation.x = 0.5;
  // Side-swept bangs: two soft sweeps across the forehead
  const bang1 = k.mesh(k.sphere(0.16, 18, 12), hair, -0.05, 0.15, -0.135, head);
  bang1.scale.set(1.25, 0.45, 0.6);
  bang1.rotation.z = 0.28;
  const bang2 = k.mesh(k.sphere(0.12, 16, 10), hairHi, 0.1, 0.17, -0.12, head);
  bang2.scale.set(1.1, 0.42, 0.55);
  bang2.rotation.z = 0.45;
  const back = new THREE.Group();
  back.position.set(0, 0.06, 0.08);
  head.add(back);
  // Long hair: a soft base with a fan of strands on top
  const base = k.mesh(k.capsule(0.19, 0.34), hair, 0, -0.38, 0.06, back);
  base.scale.set(1.15, 1, 0.5);
  for (let i = 0; i < 5; i++) {
    const len = 0.32 + (i % 2) * 0.05 + (i === 2 ? 0.06 : 0);
    const strand = k.mesh(k.capsule(0.085, len), i % 2 ? hairHi : hair, -0.14 + i * 0.07, -0.2 - len / 2, 0.13 - Math.abs(i - 2) * 0.02, back);
    strand.scale.z = 0.55;
    strand.rotation.z = (i - 2) * -0.05;
  }
  const sides: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const lock = k.mesh(k.capsule(0.075, 0.42), s < 0 ? hair : hairHi, 0.225 * s, -0.3, -0.04, head);
    lock.scale.set(0.8, 1, 0.7);
    lock.rotation.z = 0.08 * s;
    sides.push(lock);
  }

  // Arms reach forward to the blaster
  const shoulderR = new THREE.Vector3(0.2, 0.9, 0);
  const shoulderL = new THREE.Vector3(-0.2, 0.9, 0);
  const arms = new THREE.Group();
  body.add(arms);
  const gun = new THREE.Group();
  gun.position.set(0.1, 0.86, -0.32);
  body.add(gun);
  const handR = new THREE.Vector3(0.1, 0.84, -0.3);
  const handL = new THREE.Vector3(-0.02, 0.86, -0.5);
  const buildArms = () => {
    arms.clear();
    for (const [sh, hand] of [[shoulderR, handR], [shoulderL, handL]] as const) {
      const elbow = sh.clone().lerp(hand, 0.5).add(new THREE.Vector3(sh.x > 0 ? 0.08 : -0.08, -0.1, 0.02));
      k.limb(sh, sh.clone().lerp(elbow, 0.55), 0.072, tee, arms);
      k.limb(sh.clone().lerp(elbow, 0.45), elbow, 0.055, skin, arms);
      k.limb(elbow, hand, 0.05, skin, arms);
      k.mesh(k.sphere(0.055, 12, 10), skin, hand.x, hand.y, hand.z, arms);
    }
    const sl = k.mesh(k.sphere(0.085, 12, 10), tee, shoulderR.x, shoulderR.y, shoulderR.z, arms);
    sl.scale.set(1, 0.9, 1);
    k.mesh(k.sphere(0.085, 12, 10), tee, shoulderL.x, shoulderL.y, shoulderL.z, arms);
  };
  buildArms();

  let blaster: Blaster3D | null = null;
  const blasterKit = new Kit();
  const blasters = new Map<string, Blaster3D>();
  castShadows(root);

  return {
    root,
    muzzle(out) {
      if (!blaster) return root.getWorldPosition(out);
      return blaster.muzzle.getWorldPosition(out);
    },
    setBlaster(l) {
      if (blaster) gun.remove(blaster.group);
      let b = blasters.get(l.id);
      if (!b) { b = createBlaster(l, blasterKit); castShadows(b.group); blasters.set(l.id, b); }
      blaster = b;
      gun.add(b.group);
    },
    animate(t, s) {
      const breathe = s.reduced ? 0 : Math.sin(t * 2.2) * 0.008;
      body.position.y = breathe + s.cheer * Math.abs(Math.sin(t * 9)) * 0.25;
      const swing = Math.sin(t * 11) * 0.5 * s.moving;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      // Aim: tilt the arms and blaster with the camera pitch, kick back on fire, dip on reload.
      const reloadDip = s.reload < 1 ? Math.sin(s.reload * Math.PI) * 0.7 : 0;
      const pitch = THREE.MathUtils.clamp(s.pitch, -0.5, 0.6);
      gun.rotation.x = pitch - reloadDip - s.recoil * 0.25;
      gun.position.z = -0.32 + s.recoil * 0.06;
      arms.rotation.x = pitch * 0.5 - reloadDip * 0.3;
      arms.position.z = s.recoil * 0.04;
      if (blaster?.drum) blaster.drum.rotation.z = s.reload < 1 ? s.reload * Math.PI * 4 : blaster.drum.rotation.z;
      head.rotation.x = -pitch * 0.4;
      const sway = s.reduced ? 0 : Math.sin(t * 1.7) * 0.04 + s.moving * Math.sin(t * 11) * 0.05;
      back.rotation.x = 0.05 + sway + s.moving * 0.12;
      sides[0].rotation.x = sway * 0.8;
      sides[1].rotation.x = sway * 0.8;
      if (s.cheer > 0) { arms.rotation.x = -0.9 * s.cheer; gun.rotation.x = -1 * s.cheer; }
    },
    dispose() { k.dispose(); blasterKit.dispose(); },
  };
}

// ---------- Toy blasters ----------

export interface Blaster3D { group: THREE.Group; muzzle: THREE.Object3D; drum: THREE.Object3D | null }

/** Chunky, rounded, brightly coloured foam-dart toys. Points along -z. */
export function createBlaster(l: Loadout, k: Kit): Blaster3D {
  const [c1, c2, c3] = l.colors;
  const bodyM = k.mat(c1, { roughness: 0.4 });
  const accent = k.mat(c2, { roughness: 0.45 });
  const tip = k.mat(c3, { roughness: 0.6 });
  const dark = k.mat('#2b2f3a', { roughness: 0.6 });
  const lens = k.mat('#aee9ff', { roughness: 0.1, metalness: 0.1, emissive: '#3ab0d8', emissiveIntensity: 0.3 });
  const g = new THREE.Group();
  const muzzle = new THREE.Object3D();
  let drum: THREE.Object3D | null = null;
  const tube = (r: number, len: number, z: number, m: THREE.Material, y = 0) => {
    const c = k.mesh(k.cyl(r, r, len, 16), m, 0, y, z, g);
    c.rotation.x = Math.PI / 2;
    return c;
  };
  const grip = k.mesh(k.box(0.05, 0.14, 0.07, 0.02), dark, 0, -0.08, 0.06, g);
  grip.rotation.x = 0.35;

  switch (l.id) {
    case 'scope': {
      k.mesh(k.box(0.075, 0.1, 0.5, 0.035), bodyM, 0, 0, -0.08, g);
      tube(0.03, 0.42, -0.5, accent);
      tube(0.042, 0.05, -0.72, tip);
      k.mesh(k.box(0.06, 0.09, 0.18, 0.03), accent, 0, -0.01, 0.24, g);
      tube(0.038, 0.24, -0.06, bodyM, 0.1);
      tube(0.046, 0.03, -0.18, accent, 0.1);
      tube(0.046, 0.03, 0.06, accent, 0.1);
      const ln = tube(0.03, 0.005, 0.078, lens, 0.1);
      ln.rotation.x = Math.PI / 2;
      muzzle.position.set(0, 0, -0.76);
      break;
    }
    case 'rapid': {
      k.mesh(k.box(0.11, 0.13, 0.46, 0.05), bodyM, 0, 0, -0.08, g);
      tube(0.045, 0.2, -0.38, accent);
      tube(0.055, 0.05, -0.49, tip);
      const hopper = k.mesh(k.cyl(0.1, 0.1, 0.07, 20), accent, 0, -0.1, -0.12, g);
      hopper.rotation.z = Math.PI / 2;
      for (let i = 0; i < 3; i++) k.mesh(k.box(0.115, 0.02, 0.04, 0.008), accent, 0, 0.02, 0.02 - i * 0.08, g);
      const handle = k.mesh(k.torus(0.07, 0.014, Math.PI, 14), dark, 0, 0.07, -0.08, g);
      handle.rotation.y = Math.PI / 2;
      muzzle.position.set(0, 0, -0.52);
      break;
    }
    case 'six': {
      k.mesh(k.box(0.085, 0.11, 0.3, 0.04), bodyM, 0, 0, -0.02, g);
      const d = new THREE.Group();
      d.position.set(0, 0.0, -0.18);
      g.add(d);
      const dc = k.mesh(k.cyl(0.075, 0.075, 0.12, 18), accent, 0, 0, 0, d);
      dc.rotation.x = Math.PI / 2;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const h = k.mesh(k.cyl(0.016, 0.016, 0.125, 8), tip, Math.cos(a) * 0.048, Math.sin(a) * 0.048, 0, d);
        h.rotation.x = Math.PI / 2;
      }
      drum = d;
      tube(0.035, 0.14, -0.31, bodyM);
      tube(0.044, 0.04, -0.39, tip);
      muzzle.position.set(0, 0, -0.42);
      break;
    }
    case 'one': {
      k.mesh(k.box(0.07, 0.1, 0.36, 0.035), bodyM, 0, 0, -0.04, g);
      tube(0.03, 0.2, -0.3, bodyM);
      tube(0.04, 0.04, -0.41, tip);
      // The one lucky dart sits on top, ready to go.
      tube(0.018, 0.2, -0.08, k.mat('#ff9a3a'), 0.07);
      tube(0.021, 0.04, -0.2, tip, 0.07);
      const heart = k.mesh(k.sphere(0.03, 10, 8), accent, 0.04, 0.01, -0.02, g);
      heart.scale.set(0.3, 1, 1);
      muzzle.position.set(0, 0, -0.44);
      break;
    }
  }
  g.add(muzzle);
  return { group: g, muzzle, drum };
}

// ---------- Pigpool ----------

export interface Pigpool {
  root: THREE.Group;
  animate(t: number, s: { moving: number; cheer: number; talk: number; reduced: boolean }): void;
  dispose(): void;
}

export function createPigpool(): Pigpool {
  const k = new Kit();
  const pink = k.mat('#f7a8b8', { roughness: 0.5 });
  const pinkDeep = k.mat('#ec7f98', { roughness: 0.55 });
  const snoutM = k.mat('#f591a8', { roughness: 0.45 });
  const black = k.mat('#1b1620', { roughness: 0.15 });
  const glint = k.mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.8 });
  const bandana = k.mat('#3cc6c0', { roughness: 0.7 });
  const starM = k.mat('#ffd45c', { roughness: 0.4 });
  const hoof = k.mat('#8a5a66', { roughness: 0.6 });

  const root = new THREE.Group();
  root.name = 'pigpool';
  const body = new THREE.Group();
  root.add(body);
  const belly = k.mesh(k.sphere(0.3, 24, 18), pink, 0, 0.36, 0.02, body);
  belly.scale.set(1, 0.92, 1.18);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[-0.14, -0.16], [0.14, -0.16], [-0.14, 0.2], [0.14, 0.2]]) {
    const leg = k.mesh(k.cyl(0.055, 0.05, 0.16, 10), pink, x, 0.1, z, body);
    k.mesh(k.cyl(0.052, 0.052, 0.035, 10), hoof, 0, -0.08, 0, leg);
    legs.push(leg);
  }
  const head = new THREE.Group();
  head.position.set(0, 0.55, -0.27);
  body.add(head);
  k.mesh(k.sphere(0.22, 24, 18), pink, 0, 0, 0, head);
  const snout = k.mesh(k.cyl(0.085, 0.095, 0.09, 18), snoutM, 0, -0.04, -0.2, head);
  snout.rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) {
    const n = k.mesh(k.sphere(0.017, 8, 6), pinkDeep, 0.032 * s, -0.04, -0.246, head);
    n.scale.set(0.8, 1.3, 0.5);
    k.mesh(k.sphere(0.03, 12, 10), black, 0.085 * s, 0.06, -0.185, head);
    k.mesh(k.sphere(0.009, 6, 5), glint, 0.085 * s + 0.01, 0.073, -0.21, head);
    const ch = k.mesh(k.sphere(0.035, 10, 8), pinkDeep, 0.14 * s, -0.04, -0.15, head);
    ch.scale.set(1, 0.6, 0.4);
  }
  const ears: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const ear = k.mesh(k.cone(0.08, 0.16, 12), pink, 0.13 * s, 0.17, -0.02, head);
    ear.scale.z = 0.45;
    ear.rotation.z = -0.5 * s;
    ear.rotation.x = -0.35;
    const inner = k.mesh(k.cone(0.05, 0.1, 10), pinkDeep, 0, -0.01, -0.02, ear);
    inner.scale.z = 0.4;
    ears.push(ear);
  }
  const smile = k.mesh(k.torus(0.04, 0.008, Math.PI, 12), black, 0, -0.12, -0.17, head);
  smile.rotation.z = Math.PI;
  smile.rotation.x = -0.6;
  // Teal bandana with a little star
  const scarf = k.mesh(k.torus(0.19, 0.035, Math.PI * 2, 20), bandana, 0, 0.44, -0.16, body);
  scarf.rotation.x = Math.PI / 2 - 0.35;
  const knot = k.mesh(k.cone(0.09, 0.14, 3), bandana, 0, 0.36, -0.33, body);
  knot.rotation.x = Math.PI;
  knot.scale.z = 0.35;
  const st = k.mesh(k.star(0.03, 0.013, 0.008), starM, 0, 0.37, -0.36, body);
  st.rotation.y = Math.PI;
  // Curly tail
  const tail = k.mesh(k.torus(0.04, 0.013, Math.PI * 1.7, 16), pinkDeep, 0, 0.45, 0.37, body);
  tail.rotation.y = Math.PI / 2;
  castShadows(root);

  return {
    root,
    animate(t, s) {
      const bob = s.reduced ? 0 : Math.sin(t * 2.6) * 0.01;
      body.position.y = bob + s.cheer * Math.abs(Math.sin(t * 10)) * 0.3;
      body.rotation.y = s.cheer * Math.sin(t * 6) * 0.4;
      const step = Math.sin(t * 14) * 0.5 * s.moving;
      legs[0].rotation.x = step; legs[3].rotation.x = step;
      legs[1].rotation.x = -step; legs[2].rotation.x = -step;
      const flap = s.reduced ? 0 : Math.sin(t * 3.1) * 0.08 + s.talk * Math.sin(t * 22) * 0.15;
      ears[0].rotation.z = 0.5 + flap;
      ears[1].rotation.z = -0.5 - flap;
      tail.rotation.z = s.reduced ? 0 : Math.sin(t * 8) * 0.4;
      head.rotation.x = s.talk * Math.sin(t * 18) * 0.06;
    },
    dispose() { k.dispose(); },
  };
}

/** Points an object's -z axis toward a direction on the ground plane. */
export function faceYaw(o: THREE.Object3D, yaw: number): void {
  o.quaternion.setFromAxisAngle(UP, yaw);
}
