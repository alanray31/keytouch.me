import * as THREE from 'three';
import type { PollyAnim, PollyModel } from './polly3d';

// Piper in 3D: Polly's teammate. An original low-poly (flat-shaded) kid character in the
// same style as Polly: shoulder-length golden hair with a side part, blue-grey eyes,
// light freckles, a tiny blue stud earring and a black-and-white striped top. Built from
// primitives, so there is nothing to download. Same animation set as Polly plus a kick.

export function createPiper(): PollyModel {
  const disposables: { dispose(): void }[] = [];
  const mat = (color: string, opts: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, metalness: 0.02, ...opts });
    disposables.push(m);
    return m;
  };
  const geo = <T extends THREE.BufferGeometry>(g: T) => { disposables.push(g); return g; };

  const skin = mat('#f4cdb5');
  const cheek = mat('#f2a7a0');
  const hair = mat('#c89b5a');
  const hairHi = mat('#e2bf84');
  const stripeDark = mat('#1d1d24');
  const stripeLight = mat('#f6f4ef');
  const legging = mat('#2a2a33');
  const shoe = mat('#ffffff');
  const sole = mat('#ff7a59');
  const iris = mat('#7f9fb6', { roughness: 0.3 });
  const pupil = mat('#15181f', { roughness: 0.2 });
  const glintM = mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.7 });
  const freckle = mat('#c9876a');
  const lip = mat('#d9817b');
  const stud = mat('#4fb3ff', { emissive: '#2a8ad6', emissiveIntensity: 0.6, metalness: 0.5, roughness: 0.2 });
  const skiMat = mat('#4fb3ff', { roughness: 0.4 });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Striped top: stacked rings that alternate black and white.
  const torso = new THREE.Group();
  torso.position.y = 0.42;
  body.add(torso);
  const bands = 7;
  for (let i = 0; i < bands; i++) {
    const r0 = 0.27 - Math.abs(i - 2.5) * 0.012;
    const ring = new THREE.Mesh(geo(new THREE.CylinderGeometry(r0, r0 + 0.01, 0.075, 9)), i % 2 ? stripeLight : stripeDark);
    ring.position.y = i * 0.075;
    ring.scale.z = 0.8;
    torso.add(ring);
  }
  const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.12, 0.03, 4, 10)), stripeDark);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.52;
  torso.add(collar);

  // Head
  const head = new THREE.Group();
  head.position.y = 1.2;
  body.add(head);
  const skull = new THREE.Mesh(geo(new THREE.IcosahedronGeometry(0.3, 1)), skin);
  skull.scale.set(1, 1.05, 0.95);
  head.add(skull);
  const neck = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.08, 0.09, 0.16, 6)), skin);
  neck.position.y = -0.3;
  head.add(neck);

  for (const s of [-1, 1]) {
    const white = new THREE.Mesh(geo(new THREE.SphereGeometry(0.062, 10, 8)), stripeLight);
    white.position.set(0.11 * s, 0.03, 0.255);
    white.scale.set(1.1, 1, 0.5);
    head.add(white);
    const irisM = new THREE.Mesh(geo(new THREE.SphereGeometry(0.042, 10, 8)), iris);
    irisM.position.set(0.11 * s, 0.025, 0.282);
    irisM.scale.set(1, 1, 0.45);
    head.add(irisM);
    const p = new THREE.Mesh(geo(new THREE.SphereGeometry(0.02, 8, 6)), pupil);
    p.position.set(0.11 * s, 0.025, 0.296);
    head.add(p);
    const g = new THREE.Mesh(geo(new THREE.SphereGeometry(0.009, 5, 4)), glintM);
    g.position.set(0.12 * s, 0.04, 0.304);
    head.add(g);
    const brow = new THREE.Mesh(geo(new THREE.BoxGeometry(0.09, 0.014, 0.02)), hair);
    brow.position.set(0.11 * s, 0.11, 0.27);
    brow.rotation.z = -0.12 * s;
    head.add(brow);
    const c = new THREE.Mesh(geo(new THREE.SphereGeometry(0.045, 6, 5)), cheek);
    c.position.set(0.17 * s, -0.07, 0.225);
    c.scale.set(1, 0.6, 0.3);
    head.add(c);
    for (let k = 0; k < 3; k++) {
      const f = new THREE.Mesh(geo(new THREE.SphereGeometry(0.008, 4, 3)), freckle);
      f.position.set((0.06 + k * 0.028) * s, -0.02 - (k % 2) * 0.018, 0.282 - k * 0.006);
      head.add(f);
    }
    const ear = new THREE.Mesh(geo(new THREE.SphereGeometry(0.05, 6, 5)), skin);
    ear.position.set(0.295 * s, -0.01, 0);
    ear.scale.set(0.5, 1, 0.8);
    head.add(ear);
  }
  const earring = new THREE.Mesh(geo(new THREE.OctahedronGeometry(0.018, 0)), stud);
  earring.position.set(0.312, -0.06, 0.02);
  head.add(earring);
  const noseM = new THREE.Mesh(geo(new THREE.TetrahedronGeometry(0.03, 0)), skin);
  noseM.position.set(0, -0.03, 0.3);
  head.add(noseM);
  const smile = new THREE.Mesh(geo(new THREE.TorusGeometry(0.05, 0.012, 4, 10, Math.PI)), lip);
  smile.rotation.z = Math.PI;
  smile.position.set(0, -0.12, 0.27);
  head.add(smile);

  // Hair: a cap over the top and back, side-swept bangs and shoulder-length sides.
  const cap = new THREE.Mesh(geo(new THREE.IcosahedronGeometry(0.33, 1)), hair);
  cap.scale.set(1.02, 0.9, 1.02);
  cap.position.set(0, 0.07, -0.04);
  head.add(cap);
  const bang = new THREE.Mesh(geo(new THREE.BoxGeometry(0.42, 0.09, 0.1)), hairHi);
  bang.position.set(-0.03, 0.2, 0.22);
  bang.rotation.set(-0.35, 0, 0.18);
  head.add(bang);
  const sideGeo = geo(new THREE.BoxGeometry(0.1, 0.5, 0.26));
  const sides: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(sideGeo, s > 0 ? hair : hairHi);
    side.position.set(0.29 * s, -0.17, -0.02);
    side.rotation.z = 0.08 * s;
    head.add(side);
    sides.push(side);
  }
  const back = new THREE.Mesh(geo(new THREE.BoxGeometry(0.5, 0.5, 0.1)), hair);
  back.position.set(0, -0.15, -0.26);
  head.add(back);

  // Limbs: short striped sleeves, skin forearms, dark leggings and sneakers.
  const armGeo = geo(new THREE.CapsuleGeometry(0.06, 0.26, 2, 6));
  const sleeveGeo = geo(new THREE.CylinderGeometry(0.085, 0.08, 0.12, 7));
  const legGeo = geo(new THREE.CapsuleGeometry(0.075, 0.3, 2, 6));
  const shoeGeo = geo(new THREE.BoxGeometry(0.14, 0.08, 0.22));
  const soleGeo = geo(new THREE.BoxGeometry(0.145, 0.025, 0.23));
  const mkArm = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.86, 0);
    const sleeve = new THREE.Mesh(sleeveGeo, stripeDark); sleeve.position.y = -0.05;
    const arm = new THREE.Mesh(armGeo, skin); arm.position.y = -0.24;
    pivot.add(sleeve, arm);
    body.add(pivot);
    return pivot;
  };
  const mkLeg = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.42, 0);
    const leg = new THREE.Mesh(legGeo, legging); leg.position.y = -0.2;
    const sh = new THREE.Mesh(shoeGeo, shoe); sh.position.set(0, -0.4, 0.04);
    const so = new THREE.Mesh(soleGeo, sole); so.position.set(0, -0.445, 0.04);
    pivot.add(leg, sh, so);
    body.add(pivot);
    return pivot;
  };
  const armL = mkArm(0.33), armR = mkArm(-0.33);
  const legL = mkLeg(0.12), legR = mkLeg(-0.12);

  const skiGeo = geo(new THREE.BoxGeometry(0.11, 0.035, 0.95));
  const tipGeo = geo(new THREE.BoxGeometry(0.11, 0.035, 0.16));
  const skis: THREE.Group[] = [];
  for (const leg of [legL, legR]) {
    const sk = new THREE.Group();
    const board = new THREE.Mesh(skiGeo, skiMat); board.position.z = 0.1;
    const tip = new THREE.Mesh(tipGeo, skiMat); tip.position.set(0, 0.04, 0.6); tip.rotation.x = -0.6;
    sk.add(board, tip); sk.position.y = -0.47; sk.visible = false;
    leg.add(sk); skis.push(sk);
  }

  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });

  let t = 0, kickT = 0, squashV = 0, squashY = 1;

  return {
    root,
    setSkin() { /* Piper keeps her own look */ },
    squash(amount: number) { squashV -= amount; },
    kick() { kickT = 0.35; },
    setSkis(on: boolean) { for (const k of skis) k.visible = on; },
    update(dt: number, anim: PollyAnim, speed: number) {
      t += dt;
      const run = Math.min(1, speed / 7);
      let swing = 0, armUp = 0, bob = 0, lean = 0;
      switch (anim) {
        case 'run':
          swing = Math.sin(t * (9 + speed)) * 0.85 * run;
          bob = Math.abs(Math.sin(t * (9 + speed))) * 0.05 * run;
          lean = 0.1 * run;
          break;
        case 'jump': armUp = -2.3; swing = 0.35; lean = 0.05; break;
        case 'fall': armUp = -1.5; swing = Math.sin(t * 20) * 0.22; break;
        case 'victory': armUp = -2.8; root.rotation.y += dt * 6; bob = Math.abs(Math.sin(t * 8)) * 0.15; break;
        case 'hurt': swing = Math.sin(t * 40) * 0.4; lean = -0.3; break;
        case 'ski': swing = Math.sin(t * 3 + 1) * 0.08; bob = Math.sin(t * 6 + 1) * 0.02; lean = 0.3; armUp = -0.6; break;
        default: bob = Math.sin(t * 2.2) * 0.02; swing = Math.sin(t * 1.1) * 0.08;
      }
      legL.rotation.x = swing; legR.rotation.x = -swing;
      if (kickT > 0) { kickT = Math.max(0, kickT - dt); const k = Math.sin((1 - kickT / 0.35) * Math.PI); legR.rotation.x = -1.6 * k; legL.rotation.x = 0.25 * k; armL.rotation.x = -0.8 * k; }
      else armL.rotation.x = -swing * 0.8 + armUp * 0.5;
      armR.rotation.x = swing * 0.8 + armUp * 0.5;
      armL.rotation.z = armUp ? 0.3 : 0.12; armR.rotation.z = armUp ? -0.3 : -0.12;
      body.rotation.x = lean;
      head.rotation.z = anim === 'idle' ? Math.sin(t * 0.8 + 1) * 0.07 : 0;
      for (const sd of sides) sd.rotation.x = Math.sin(t * 6) * 0.06 * (0.3 + run);
      squashV += (1 - squashY) * 180 * dt;
      squashV *= Math.exp(-14 * dt);
      squashY += squashV * dt;
      const sy = Math.min(1.25, Math.max(0.7, squashY));
      body.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
      body.position.y = bob;
    },
    dispose() { disposables.forEach((d) => d.dispose()); },
  };
}
