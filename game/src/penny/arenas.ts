import * as THREE from 'three';
import { Kit, bakeStatic } from './kit';
import type { ArenaId } from './levels';
import type { Rng } from '../game/rng';
import { mulberry32, range } from '../game/rng';

// Four original, bright arenas built from primitives. Penny stands near the origin; the play area
// stretches toward -z. Each arena sets its own sky colours, fog and light.

export interface ArenaTheme { skyTop: string; skyBottom: string; fog: string; sun: string; ground: string; hemiGround: string; fogNear: number; fogFar: number }
export interface Arena { group: THREE.Group; theme: ArenaTheme; update(t: number, reduced: boolean): void; dispose(): void }

export const THEMES: Record<ArenaId, ArenaTheme> = {
  park: { skyTop: '#6fb6ff', skyBottom: '#ffe3ec', fog: '#ffe3ec', sun: '#fff3dc', ground: '#7fd36b', hemiGround: '#6aa85a', fogNear: 40, fogFar: 110 },
  candy: { skyTop: '#b49cff', skyBottom: '#ffd9e8', fog: '#ffd9e8', sun: '#fff0f6', ground: '#ffc2d6', hemiGround: '#e894b5', fogNear: 38, fogFar: 100 },
  meadow: { skyTop: '#5aa6f0', skyBottom: '#fff0d0', fog: '#fff0d0', sun: '#fff5e0', ground: '#9ad66a', hemiGround: '#7cae55', fogNear: 70, fogFar: 170 },
  bay: { skyTop: '#4fb6ff', skyBottom: '#d9f6ff', fog: '#d9f6ff', sun: '#ffffff', ground: '#f7e2b0', hemiGround: '#c7b182', fogNear: 45, fogFar: 130 },
};

export function buildArena(id: ArenaId): Arena {
  const k = new Kit();
  const theme = THEMES[id];
  const g = new THREE.Group();
  const rng = mulberry32(id.length * 7919 + id.charCodeAt(0));
  const movers: ((t: number) => void)[] = [];

  const ground = k.mesh(k.geo(new THREE.CircleGeometry(160, 48)), k.mat(theme.ground, { roughness: 0.95 }), 0, 0, -40, g);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  // Penny's little starting pad (a daisy, Keytouch's flower)
  const pad = k.mesh(k.cyl(2.2, 2.4, 0.12, 32), k.mat('#ffffff', { roughness: 0.6 }), 0, 0.06, 0.4, g);
  pad.receiveShadow = true;
  k.mesh(k.cyl(0.9, 0.9, 0.14, 28), k.mat('#f5b301', { roughness: 0.5 }), 0, 0.07, 0.4, g).receiveShadow = true;

  const clouds = (n: number, y: [number, number]) => {
    const cm = k.mat('#ffffff', { roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.35 });
    for (let i = 0; i < n; i++) {
      const c = new THREE.Group();
      c.position.set(range(rng, -70, 70), range(rng, y[0], y[1]), range(rng, -120, -40));
      for (let j = 0; j < 4; j++) {
        const p = k.mesh(k.sphere(range(rng, 2, 4), 12, 8), cm, j * 2.6 - 4, range(rng, -0.6, 0.8), range(rng, -1, 1), c);
        p.scale.y = 0.6;
      }
      c.userData.dynamic = true;
      g.add(c);
      const base = c.position.x, sp = range(rng, 0.3, 0.8);
      movers.push((t) => { c.position.x = base + Math.sin(t * 0.02 * sp) * 8; });
    }
  };
  const tree = (x: number, z: number, s = 1, leaf = '#3fb86b') => {
    k.mesh(k.cyl(0.18 * s, 0.25 * s, 2 * s, 10), k.mat('#9b6a43'), x, s, z, g).castShadow = true;
    const top = k.mesh(k.sphere(1.3 * s, 16, 12), k.mat(leaf, { roughness: 0.8 }), x, 2.6 * s, z, g);
    top.castShadow = true;
  };
  const daisy = (x: number, z: number, s = 1) => {
    const f = new THREE.Group();
    f.position.set(x, 0, z);
    k.mesh(k.cyl(0.02 * s, 0.02 * s, 0.4 * s, 5), k.mat('#4a9a46'), 0, 0.2 * s, 0, f);
    const head = new THREE.Group();
    head.position.y = 0.42 * s;
    head.rotation.x = -1.1;
    f.add(head);
    for (let i = 0; i < 8; i++) {
      const p = k.mesh(k.sphere(0.07 * s, 8, 6), k.mat('#ffffff'), Math.cos(i * 0.785) * 0.09 * s, Math.sin(i * 0.785) * 0.09 * s, 0, head);
      p.scale.set(1.4, 0.6, 0.3);
      p.rotation.z = i * 0.785;
    }
    k.mesh(k.sphere(0.05 * s, 8, 6), k.mat('#f5b301'), 0, 0, 0.01, head);
    g.add(f);
  };
  const hill = (x: number, z: number, r: number, h: number, c: string) => {
    const m = k.mesh(k.sphere(r, 24, 12), k.mat(c, { roughness: 0.95 }), x, 0, z, g);
    m.scale.y = h / r;
    m.receiveShadow = true;
  };

  switch (id) {
    case 'park': {
      clouds(7, [16, 28]);
      for (let i = 0; i < 14; i++) tree(range(rng, 15, 34) * (i % 2 ? 1 : -1), range(rng, -60, -10), range(rng, 0.9, 1.4), i % 3 ? '#3fb86b' : '#57c98a');
      for (let i = 0; i < 70; i++) daisy(range(rng, -18, 18), range(rng, -30, -2.5), range(rng, 0.8, 1.4));
      // Picket fences that pop-up bots hide behind
      const fenceM = k.mat('#ffffff', { roughness: 0.7 });
      for (const [fx, fz] of [[-8, -14], [6, -18], [0, -22], [-12, -24], [11, -12]]) {
        for (let i = 0; i < 6; i++) k.mesh(k.box(0.18, 1.1, 0.08, 0.04), fenceM, fx - 1.1 + i * 0.44, 0.55, fz, g).castShadow = true;
        k.mesh(k.box(2.7, 0.1, 0.06, 0.02), fenceM, fx, 0.75, fz + 0.06, g);
      }
      hill(-40, -90, 30, 10, '#6cc35a'); hill(35, -100, 34, 12, '#78cc63');
      break;
    }
    case 'candy': {
      clouds(6, [14, 24]);
      const stripes = ['#ff5c8a', '#ffffff', '#7fd8ff', '#ffd45c', '#b8ff3a'];
      for (let i = 0; i < 12; i++) {
        const x = (i % 2 ? 1 : -1) * range(rng, 9, 30), z = range(rng, -55, -8);
        k.mesh(k.cyl(0.12, 0.12, 4, 8), k.mat('#ffffff'), x, 2, z, g);
        const pop = k.mesh(k.cyl(1.4, 1.4, 0.35, 28), k.mat(stripes[i % stripes.length], { roughness: 0.25 }), x, 4.4, z, g);
        pop.rotation.x = Math.PI / 2;
        pop.userData.dynamic = true;
        const swirl = k.mesh(k.torus(0.8, 0.12, Math.PI * 2, 24), k.mat('#ffffff', { roughness: 0.25 }), x, 4.4, z - 0.18, g);
        swirl.castShadow = true;
        movers.push((t) => { pop.rotation.z = t * 0.3 * (i % 2 ? 1 : -1); });
      }
      for (let i = 0; i < 24; i++) {
        const gd = k.mesh(k.sphere(range(rng, 0.5, 1.2), 16, 10), k.mat(stripes[i % stripes.length], { roughness: 0.15 }), range(rng, -20, 20), 0, range(rng, -40, -11), g);
        gd.scale.y = 1.1;
        gd.castShadow = true;
      }
      // Wafer walls for pop-up cover
      for (const [wx, wz] of [[-7, -15], [7, -17], [0, -24]]) {
        k.mesh(k.box(3, 1.2, 0.5, 0.1), k.mat('#e8b26a', { roughness: 0.8 }), wx, 0.6, wz, g).castShadow = true;
      }
      break;
    }
    case 'meadow': {
      clouds(9, [22, 36]);
      for (let i = 0; i < 9; i++) hill(range(rng, -90, 90), range(rng, -140, -50), range(rng, 18, 34), range(rng, 6, 14), i % 2 ? '#86cf5c' : '#9bdc6c');
      for (let i = 0; i < 5; i++) {
        const m = k.mesh(k.cone(range(rng, 22, 34), range(rng, 26, 40), 6), k.mat('#a5b9e8', { roughness: 1 }), -100 + i * 50, 12, -175, g);
        m.rotation.y = i;
      }
      for (let i = 0; i < 18; i++) tree(range(rng, 24, 46) * (i % 2 ? 1 : -1), range(rng, -80, -30), range(rng, 1, 1.8), '#4cae5a');
      // Hay bales and a windmill (original design)
      for (const [hx, hz] of [[-10, -30], [8, -36], [-3, -45], [14, -50], [-16, -48]]) {
        const bale = k.mesh(k.cyl(0.8, 0.8, 1.4, 18), k.mat('#f2cf63', { roughness: 0.95 }), hx, 0.8, hz, g);
        bale.rotation.z = Math.PI / 2;
        bale.castShadow = true;
      }
      const mill = new THREE.Group();
      mill.position.set(26, 0, -70);
      g.add(mill);
      k.mesh(k.cyl(1.4, 2.4, 10, 10), k.mat('#fff4e6'), 0, 5, 0, mill);
      k.mesh(k.cone(2.2, 2.5, 10), k.mat('#ff7a59'), 0, 11.2, 0, mill);
      const blades = new THREE.Group();
      blades.position.set(0, 9.5, -2.1);
      blades.userData.dynamic = true;
      mill.add(blades);
      for (let i = 0; i < 4; i++) {
        const b = k.mesh(k.box(0.9, 6, 0.12, 0.05), k.mat('#ffffff'), 0, 3, 0, new THREE.Group());
        const arm = b.parent!;
        arm.rotation.z = i * Math.PI / 2;
        blades.add(arm);
      }
      movers.push((t) => { blades.rotation.z = t * 0.5; });
      for (let i = 0; i < 40; i++) daisy(range(rng, -14, 14), range(rng, -20, -3), range(rng, 0.8, 1.3));
      break;
    }
    case 'bay': {
      clouds(6, [16, 26]);
      const water = k.mesh(k.geo(new THREE.CircleGeometry(170, 48)), k.mat('#3fb7e8', { roughness: 0.2, metalness: 0.1 }), 0, 0.04, -95, g);
      water.rotation.x = -Math.PI / 2;
      // Sandy pier in front of Penny, posts and buoys
      const sand = k.mesh(k.box(26, 0.4, 34, 0.2), k.mat(theme.ground, { roughness: 0.95 }), 0, -0.1, -8, g);
      sand.receiveShadow = true;
      const postM = k.mat('#b07b4c', { roughness: 0.9 });
      for (let i = 0; i < 10; i++) k.mesh(k.cyl(0.25, 0.28, 2, 10), postM, (i % 2 ? 1 : -1) * 13.5, 0.6, -2 - i * 3.5, g);
      for (let i = 0; i < 10; i++) {
        const b = new THREE.Group();
        b.position.set(range(rng, -30, 30), 0.3, range(rng, -60, -28));
        k.mesh(k.sphere(0.6, 14, 10), k.mat(i % 2 ? '#ff5c5c' : '#ffffff', { roughness: 0.3 }), 0, 0, 0, b);
        b.userData.dynamic = true;
        g.add(b);
        const ph = rng() * 6;
        movers.push((t) => { b.position.y = 0.3 + Math.sin(t * 1.4 + ph) * 0.15; b.rotation.z = Math.sin(t + ph) * 0.12; });
      }
      // Striped lighthouse
      const lh = new THREE.Group();
      lh.position.set(-34, 0, -75);
      g.add(lh);
      for (let i = 0; i < 6; i++) k.mesh(k.cyl(2 - i * 0.2, 2.1 - i * 0.2, 2.4, 16), k.mat(i % 2 ? '#ffffff' : '#ff5c5c'), 0, 1.2 + i * 2.4, 0, lh);
      k.mesh(k.cyl(1.2, 1.2, 1.6, 12), k.mat('#fff6b0', { emissive: '#ffe066', emissiveIntensity: 0.6 }), 0, 15.2, 0, lh);
      k.mesh(k.cone(1.6, 1.8, 12), k.mat('#2f3f6e'), 0, 16.9, 0, lh);
      // Floating bubbles (decoration only)
      const bubbleM = k.mat('#e8fbff', { roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false });
      for (let i = 0; i < 10; i++) {
        const b = k.mesh(k.sphere(range(rng, 0.15, 0.35), 14, 10), bubbleM, range(rng, -22, 22), range(rng, 4, 9), range(rng, -45, -12), g);
        b.userData.dynamic = true;
        const y0 = b.position.y, ph = rng() * 6;
        movers.push((t) => { b.position.y = y0 + Math.sin(t * 0.6 + ph) * 0.5; });
      }
      for (const [cx, cz] of [[-6, -16], [7, -20], [-1, -24]]) {
        k.mesh(k.box(2.6, 1.1, 1, 0.08), k.mat('#c98d52', { roughness: 0.85 }), cx, 0.75, cz, g).castShadow = true;
      }
      break;
    }
  }

  bakeStatic(g, k);
  return {
    group: g,
    theme,
    update(t, reduced) { if (!reduced) for (const m of movers) m(t); },
    dispose() { k.dispose(); },
  };
}

/** Vertical sky gradient as a tiny canvas texture (no image download). */
export function skyTexture(top: string, bottom: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const ctx = c.getContext('2d')!;
  const gr = ctx.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, top);
  gr.addColorStop(0.75, bottom);
  gr.addColorStop(1, bottom);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export type { Rng };
