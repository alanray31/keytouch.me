import * as THREE from 'three';
import { PennyAudio } from './audio';
import { type Arena, buildArena, skyTexture } from './arenas';
import { type Penny, type Pigpool, createPenny, createPigpool, faceYaw } from './characters';
import { Darts, segmentSphere } from './darts';
import { Effects } from './effects';
import { PennyInput } from './input';
import { type ArenaId, type LevelDef, type LevelId, type LevelResult, type LevelStats, LEVELS, evaluate, multiplier, popPoints } from './levels';
import { Blaster, LOADOUTS } from './loadouts';
import { type Target, Targets } from './targets';
import { mulberry32 } from '../game/rng';

// Penny & Pigpool: renderer, camera, level flow, firing and scoring. The page (main.ts) owns the
// menus and HUD; this class reports to it through callbacks.

export type PennyState = 'title' | 'countdown' | 'playing' | 'paused' | 'ended';

export interface HudData {
  score: number;
  timeLeft: number;
  pops: number;
  goal: number;
  total: number | null;
  remaining: number | null;
  ammo: number | null;
  hopper: number | null;
  reload: number | null;
  streak: number;
  mult: number;
  scoped: boolean;
  canScope: boolean;
  /** One-Shot: true when the dart for the current target is ready. */
  oneShotReady: boolean | null;
}

export interface EndData { level: LevelDef; stats: LevelStats; result: LevelResult }

export interface PennyCallbacks {
  onHud(h: HudData): void;
  onState(s: PennyState): void;
  onTip(text: string): void;
  onCountdown(n: number): void;
  onEnd(d: EndData): void;
  onPopText(x: number, y: number, text: string): void;
  onMarker(kind: 'hit' | 'miss'): void;
  onCursor(x: number, y: number, free: boolean): void;
  onContextLost(lost: boolean): void;
}

export interface PennyOptions { quality: 'auto' | 'high' | 'low'; reducedMotion: boolean; antialias: boolean }

const YAW_LIMIT = 1.15;
const PITCH_MIN = -0.32, PITCH_MAX = 0.5;
const FOV = 55, SCOPE_FOV = 16;

export class PennyGame {
  readonly renderer: THREE.WebGLRenderer;
  readonly input: PennyInput;
  readonly audio = new PennyAudio();
  state: PennyState = 'title';
  /** How far right (fraction of width) to slide the title view so the card doesn't cover the pair. */
  titleShift = 0.22;
  reducedMotion: boolean;

  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
  private sun = new THREE.DirectionalLight('#ffffff', 2.2);
  private hemi = new THREE.HemisphereLight('#ffffff', '#88aa66', 1.1);
  private sky: THREE.CanvasTexture | null = null;
  private arena: Arena | null = null;
  private arenaId: ArenaId | null = null;
  private penny: Penny;
  private pig: Pigpool;
  private darts = new Darts();
  private effects: Effects;
  private targets: Targets;
  private raycaster = new THREE.Raycaster();

  private level: LevelDef = LEVELS.six;
  private blaster = new Blaster(LOADOUTS.six);
  private rng = mulberry32(1);
  private stats: LevelStats = { pops: 0, shots: 0, hits: 0, timeLeft: 0, score: 0, escaped: 0 };
  private streak = 0;
  private missStreak = 0;
  private countdown = 0;
  private lastCount = 0;
  private endTimer = -1;
  private endData: EndData | null = null;
  private tipQueue: { at: number; text: string }[] = [];
  private playTime = 0;
  private lastTick = 0;

  // Rig
  private yaw = 0;
  private pitch = 0.0;
  private pos = new THREE.Vector3(0, 0.12, 0.4);
  private moving = 0;
  private scoped = false;
  private scopeK = 0;
  private recoil = 0;
  private cheer = 0;
  private pigPos = new THREE.Vector3(-1.1, 0.12, 1);
  private pigCheer = 0;
  private pigTalk = 0;
  private cursor: { x: number; y: number } | null = null;

  private clock = 0;
  private raf = 0;
  private last = 0;
  private running = false;
  private lost = false;
  private quality: 'high' | 'low' = 'high';
  private maxPR = 2;
  private fpsEma = 60;
  private slowFor = 0;
  private resizeObs: ResizeObserver | null = null;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(private canvas: HTMLCanvasElement, controls: HTMLElement, private cb: PennyCallbacks, opts: PennyOptions) {
    this.reducedMotion = opts.reducedMotion;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: opts.antialias, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.sun.position.set(-8, 16, 8);
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 50;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.penny = createPenny();
    this.penny.setBlaster(LOADOUTS.six);
    this.pig = createPigpool();
    this.scene.add(this.penny.root, this.pig.root);
    this.effects = new Effects(false);
    this.targets = new Targets(this.level, this.rng);
    this.scene.add(this.darts.group, this.effects.group, this.targets.group);

    this.input = new PennyInput(canvas, controls);
    this.input.onLockLost = () => { if (this.state === 'playing') this.pause(); };

    this.setQuality(opts.quality);
    this.loadArena('park');
    this.resize();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.startLoop();
  }

  // ---------- setup ----------

  setQuality(q: 'auto' | 'high' | 'low'): void {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.quality = q === 'auto' ? (coarse ? 'low' : 'high') : q;
    this.maxPR = this.quality === 'high' ? 2 : 1.5;
    this.renderer.shadowMap.enabled = this.quality === 'high';
    this.sun.castShadow = this.quality === 'high';
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
    this.resize();
  }

  configureAudio(on: boolean, volume: number): void { this.audio.configure(on, volume); }

  private loadArena(id: ArenaId): void {
    if (this.arenaId === id) return;
    if (this.arena) { this.scene.remove(this.arena.group); this.arena.dispose(); }
    this.arena = buildArena(id);
    this.arenaId = id;
    this.scene.add(this.arena.group);
    const th = this.arena.theme;
    this.sky?.dispose();
    this.sky = skyTexture(th.skyTop, th.skyBottom);
    this.scene.background = this.sky;
    this.scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
    this.sun.color.set(th.sun);
    this.hemi.color.set(th.skyTop).lerp(new THREE.Color('#ffffff'), 0.6);
    this.hemi.groundColor.set(th.hemiGround);
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPR));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the arena framed in tall portrait screens by widening the view a little.
    this.camera.updateProjectionMatrix();
  }

  // ---------- level flow ----------

  startLevel(id: LevelId, seed = (Math.random() * 2 ** 32) >>> 0): void {
    this.audio.unlock();
    this.level = LEVELS[id];
    this.rng = mulberry32(seed);
    this.loadArena(this.level.arena);
    this.blaster = new Blaster(LOADOUTS[this.level.loadout]);
    this.penny.setBlaster(LOADOUTS[this.level.loadout]);
    this.targets.reset(this.level, this.rng);
    this.darts.clear();
    this.effects.clear();
    this.stats = { pops: 0, shots: 0, hits: 0, timeLeft: this.level.time, score: 0, escaped: 0 };
    this.streak = 0;
    this.missStreak = 0;
    this.yaw = 0; this.pitch = 0.0;
    this.pos.set(0, 0.12, 0.4);
    this.pigPos.set(-1.1, 0.12, 1);
    this.scoped = false; this.scopeK = 0;
    this.cheer = 0; this.pigCheer = 0;
    this.endTimer = -1; this.endData = null;
    this.playTime = 0;
    this.lastTick = 0;
    this.cursor = null;
    this.penny.root.visible = true;
    this.tipQueue = this.level.tips.map((text, i) => ({ at: i === 0 ? -3 : 5 + i * 6, text }));
    this.countdown = this.reducedMotion ? 2 : 3;
    this.lastCount = 0;
    this.camera.clearViewOffset();
    this.input.reset();
    this.input.active = true;
    this.input.enableLock();
    this.setState('countdown');
  }

  pause(): void {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    this.pausedFrom = this.state;
    this.input.active = false;
    this.input.exitLock();
    this.input.reset();
    this.audio.suspend();
    this.setState('paused');
  }
  private pausedFrom: PennyState = 'playing';

  resume(): void {
    if (this.state !== 'paused') return;
    this.audio.resume();
    this.input.reset();
    this.input.active = true;
    this.last = performance.now();
    this.setState(this.pausedFrom);
  }

  /** Back to the title view (Penny and Pigpool waving in the park). */
  toTitle(): void {
    this.input.active = false;
    this.input.exitLock();
    this.targets.reset(this.level, this.rng);
    this.darts.clear();
    this.effects.clear();
    this.loadArena('park');
    this.penny.setBlaster(LOADOUTS.six);
    this.penny.root.visible = true;
    this.scoped = false; this.scopeK = 0;
    this.setState('title');
  }

  private setState(s: PennyState): void {
    this.state = s;
    this.cb.onState(s);
  }

  private finish(): void {
    if (this.state !== 'playing') return;
    this.stats.timeLeft = Math.max(0, this.stats.timeLeft);
    const result = evaluate(this.level, this.stats);
    this.endData = { level: this.level, stats: { ...this.stats }, result };
    this.input.active = false;
    this.input.exitLock();
    this.scoped = false;
    this.cheer = result.passed ? 1 : 0;
    this.pigCheer = result.passed ? 1 : 0;
    this.audio.play(result.passed ? 'win' : 'lose');
    if (result.passed) this.audio.play('oink');
    this.endTimer = 1.4;
    this.setState('ended');
  }

  // ---------- loop ----------

  private startLoop(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** One frame: simulate then draw. Exposed for tests. */
  frame(dt: number): void {
    if (this.lost) return;
    this.fpsEma += ((dt > 0 ? 1 / dt : 60) - this.fpsEma) * 0.05;
    this.adapt(dt);
    if (this.state !== 'paused') this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private adapt(dt: number): void {
    if (this.fpsEma < 38 && this.state === 'playing') this.slowFor += dt; else this.slowFor = 0;
    if (this.slowFor > 3 && this.maxPR > 1) {
      this.maxPR = Math.max(1, this.maxPR - 0.5);
      if (this.maxPR <= 1.5 && this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = false; this.sun.castShadow = false; }
      this.slowFor = 0;
      this.resize();
    }
  }

  private update(dt: number): void {
    this.clock += dt;
    const t = this.clock;
    this.arena?.update(t, this.reducedMotion);

    if (this.state === 'title') { this.updateTitle(t); return; }

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount) {
        this.lastCount = n;
        this.cb.onCountdown(Math.max(0, n));
        if (n > 0) this.audio.play('tick');
      }
      this.runTips(-this.countdown);
      this.readInput(dt, false);
      if (this.countdown <= 0) { this.cb.onCountdown(0); this.setState('playing'); }
    } else if (this.state === 'playing') {
      this.playTime += dt;
      this.stats.timeLeft -= dt;
      const sec = Math.ceil(this.stats.timeLeft);
      if (sec <= 5 && sec > 0 && sec !== this.lastTick) { this.lastTick = sec; this.audio.play('tick'); }
      this.runTips(this.playTime);
      this.readInput(dt, true);
      this.blaster.update(dt);
      if (this.stats.timeLeft <= 0) { this.stats.timeLeft = 0; this.finish(); }
    } else if (this.state === 'ended') {
      if (this.endTimer > 0) {
        this.endTimer -= dt;
        if (this.endTimer <= 0 && this.endData) this.cb.onEnd(this.endData);
      }
    }

    // Darts and targets keep moving during the countdown-free states
    const spawning = this.state === 'playing';
    this.stepDarts(dt);
    this.targets.update(dt, this.pos, this.reducedMotion, spawning,
      (tg) => { this.effects.pop(tg.center, this.reducedMotion); },
      (tg) => this.onEscaped(tg));
    this.effects.update(dt);
    if (this.state === 'playing' && this.level.oneShot && !this.targets.canSpawnMore && this.targets.list.length === 0 && this.darts.liveCount === 0) this.finish();

    this.updateRig(dt, t);
    this.emitHud();
  }

  private runTips(time: number): void {
    while (this.tipQueue.length && time >= this.tipQueue[0].at) {
      const tip = this.tipQueue.shift()!;
      this.say(tip.text);
    }
  }

  private say(text: string): void {
    this.cb.onTip(text);
    this.pigTalk = 2.4;
  }

  // ---------- input, aiming and firing ----------

  private readInput(dt: number, canFire: boolean): void {
    const f = this.input.read(dt);
    const zoom = this.scoped ? SCOPE_FOV / FOV : 1;
    this.yaw = THREE.MathUtils.clamp(this.yaw + f.dYaw * zoom, -YAW_LIMIT, YAW_LIMIT);
    this.pitch = THREE.MathUtils.clamp(this.pitch + f.dPitch * zoom, PITCH_MIN, PITCH_MAX);
    this.cursor = f.cursor;
    // Free cursor (no pointer lock): gently turn when the cursor is near the screen edge.
    if (f.cursor && !this.scoped) {
      const ex = Math.abs(f.cursor.x) > 0.7 ? (Math.abs(f.cursor.x) - 0.7) / 0.3 : 0;
      this.yaw = THREE.MathUtils.clamp(this.yaw - Math.sign(f.cursor.x) * ex * 1.2 * dt, -YAW_LIMIT, YAW_LIMIT);
    }
    if (f.pausePressed) { this.pause(); return; }
    // Move (relative to where Penny faces), only a little: she holds her spot like an arcade booth.
    let mx = f.moveX, mz = f.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const sp = (this.scoped ? 1.2 : 3.4) * dt;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x + (mx * c + mz * s) * sp, -5, 5);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z + (-mx * s + mz * c) * sp, -2, 2.4);
    this.moving += (Math.min(1, len) - this.moving) * Math.min(1, dt * 10);

    if (f.scopePressed && this.blaster.loadout.scope) { this.scoped = !this.scoped; this.audio.play('click'); }
    if (f.reloadPressed && this.blaster.startReload()) this.audio.play('reload');
    if (!canFire) return;
    const wants = this.blaster.loadout.auto ? f.fireHeld : f.firePressed;
    if (wants) this.tryFire(f.firePressed);
  }

  private aimRay(): THREE.Ray {
    const ndc = this.cursor ?? { x: 0, y: 0 };
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    return this.raycaster.ray;
  }

  private tryFire(edge: boolean): void {
    const L = this.level;
    let oneShotTarget: Target | undefined;
    if (L.oneShot) {
      oneShotTarget = this.targets.list.find((t) => t.state === 'live' && !t.shotUsed);
      if (!oneShotTarget) { if (edge) this.audio.play('empty'); return; }
    }
    if (this.blaster.reloading) { if (edge) this.audio.play('empty'); return; }
    if (!this.blaster.fire()) return;
    const wasReload = this.blaster.reloading;
    this.stats.shots++;
    const ray = this.aimRay();
    // Find what the crosshair is on
    let best = 160;
    let aimed: Target | null = null;
    for (const tg of this.targets.list) {
      if (tg.state !== 'live' || tg.visible < 0.3) continue;
      const sph = new THREE.Sphere(tg.center, tg.radius * (this.input.touchMode ? 1.6 : 1));
      const p = ray.intersectSphere(sph, this.tmp);
      if (p) { const d = p.distanceTo(ray.origin); if (d < best) { best = d; aimed = tg; } }
    }
    const aimPoint = new THREE.Vector3();
    if (aimed && this.input.touchMode) aimPoint.copy(aimed.center); // gentle touch aim assist
    else if (aimed) ray.at(best, aimPoint);
    else {
      // Ground or far away
      const tg = ray.direction.y < -0.01 ? -ray.origin.y / ray.direction.y : 160;
      ray.at(Math.min(160, Math.max(6, tg)), aimPoint);
    }
    const muzzle = this.penny.muzzle(new THREE.Vector3());
    if (this.scoped) muzzle.copy(this.camera.position).addScaledVector(ray.direction, 0.6).add(new THREE.Vector3(0, -0.12, 0));
    const dir = aimPoint.sub(muzzle).normalize();
    const spread = this.blaster.loadout.spread;
    if (spread > 0) {
      dir.x += (this.rng() - 0.5) * spread * 2;
      dir.y += (this.rng() - 0.5) * spread * 2;
      dir.normalize();
    }
    this.darts.fire(muzzle, dir.multiplyScalar(this.blaster.loadout.dartSpeed), oneShotTarget?.id ?? 0);
    if (oneShotTarget) oneShotTarget.shotUsed = true;
    this.recoil = 1;
    this.audio.play('fire');
    if (wasReload) { this.audio.play('reload'); if (this.stats.shots <= 8) this.say('Out of darts! Spinning up a fresh drum…'); }
  }

  private stepDarts(dt: number): void {
    // Sub-step fast darts so they never skip through a target.
    const steps = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.darts.step(h);
      for (const d of this.darts.list) {
        if (!d.alive) continue;
        let hit: Target | null = null, hitT = 2;
        for (const tg of this.targets.list) {
          if (tg.state !== 'live' || tg.visible < 0.3) continue;
          if (i === 0) this.targets.tryDodge(tg, d.pos, d.vel);
          const k = segmentSphere(d.prev, d.pos, tg.center, tg.radius);
          if (k >= 0 && k < hitT) { hitT = k; hit = tg; }
        }
        if (hit) { this.onHit(hit, d.forTarget); this.darts.kill(d); continue; }
        const out = d.pos.y < 0.02 || d.life > 3.2 || d.pos.length() > 170;
        if (out) {
          if (d.pos.y < 0.4) this.effects.puff(d.pos);
          this.onMiss(d.forTarget);
          this.darts.kill(d);
        }
      }
    }
  }

  private onHit(tg: Target, forTarget: number): void {
    this.targets.pop(tg);
    this.stats.hits++;
    this.stats.pops++;
    const dist = tg.center.distanceTo(this.pos);
    const pts = popPoints(dist, this.streak);
    this.streak++;
    this.missStreak = 0;
    this.stats.score += pts;
    this.audio.play('pop');
    this.cb.onMarker('hit');
    const s = this.toScreen(tg.center);
    if (s) this.cb.onPopText(s.x, s.y, `+${pts}`);
    if (this.streak > 0 && this.streak % 5 === 0) {
      this.pigCheer = 1.2;
      this.audio.play('oink');
      this.say(['Oink-credible!', 'Pop-tastic, Penny!', 'That\'s a hog-wild streak!', 'You\'re on fire… the safe, sparkly kind!'][(this.streak / 5 - 1) % 4]);
    } else if (this.rng() < 0.25) this.pigCheer = 0.6;
    if (this.level.oneShot && forTarget && forTarget !== tg.id) {
      // Popped a different bot than intended: that one still counts, the intended one escapes.
      const other = this.targets.list.find((t) => t.id === forTarget);
      if (other) this.targets.escape(other);
    }
    if (!this.level.oneShot && this.stats.pops >= this.level.goal) this.finish();
  }

  private onMiss(forTarget: number): void {
    this.streak = 0;
    this.missStreak++;
    this.cb.onMarker('miss');
    this.audio.play('miss');
    if (this.level.oneShot && forTarget) {
      const tg = this.targets.list.find((t) => t.id === forTarget);
      if (tg) this.targets.escape(tg);
    }
    if (this.missStreak === 4) this.say(this.level.loadout === 'scope' ? 'Try the scope, and aim a bit ahead of moving bots.' : 'Lead the bot a little: aim where it\'s going!');
  }

  private onEscaped(_tg: Target): void {
    if (this.level.oneShot) {
      this.stats.escaped++;
      this.audio.play('escape');
    }
  }

  private toScreen(p: THREE.Vector3): { x: number; y: number } | null {
    const v = this.tmp.copy(p).project(this.camera);
    if (v.z > 1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width, y: (-v.y * 0.5 + 0.5) * r.height };
  }

  // ---------- camera and characters ----------

  private updateTitle(t: number): void {
    // Penny and Pigpool face the camera on the title screen.
    const orbit = this.reducedMotion ? 0.25 : 0.25 + Math.sin(t * 0.15) * 0.35;
    this.pos.set(0, 0.12, 0.4);
    faceYaw(this.penny.root, 0);
    this.penny.root.position.copy(this.pos);
    this.penny.animate(t, { moving: 0, recoil: 0, reload: 1, pitch: 0.05, cheer: 0, reduced: this.reducedMotion });
    this.pig.root.position.set(-1.0, 0.12, -0.1);
    faceYaw(this.pig.root, -0.5);
    this.pig.animate(t, { moving: 0, cheer: 0, talk: 0, reduced: this.reducedMotion });
    // Look at the pair, then slide the picture so they sit beside the title card (wide screens)
    // or above it (tall screens).
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const wide = w > h;
    const r = wide ? 4.6 : 6.4;
    this.camera.position.set(Math.sin(Math.PI + orbit) * r - 0.4, 1.45, Math.cos(Math.PI + orbit) * r + 0.2);
    if (this.camera.fov !== FOV) this.camera.fov = FOV;
    if (wide) this.camera.setViewOffset(w, h, -Math.round(w * this.titleShift), 0, w, h);
    else this.camera.setViewOffset(w, h, 0, Math.round(h * 0.2), w, h);
    this.camera.lookAt(-0.5, 0.75, 0.2);
    this.sun.target.position.set(0, 0, 0);
    this.sun.position.set(-6, 14, -10);
  }

  private updateRig(dt: number, t: number): void {
    const target = this.scoped ? 1 : 0;
    this.scopeK += (target - this.scopeK) * Math.min(1, dt * (this.reducedMotion ? 30 : 12));
    this.recoil = Math.max(0, this.recoil - dt * 7);
    if (this.state !== 'ended') { this.cheer = Math.max(0, this.cheer - dt); }
    this.pigCheer = Math.max(0, this.pigCheer - dt * 0.8);
    this.pigTalk = Math.max(0, this.pigTalk - dt);

    // Penny
    this.penny.root.position.copy(this.pos);
    faceYaw(this.penny.root, this.yaw);
    this.penny.root.visible = this.scopeK < 0.6;
    this.penny.animate(t, {
      moving: this.moving, recoil: this.recoil, reload: this.blaster.reloadProgress(), pitch: this.pitch,
      cheer: this.state === 'ended' ? this.cheer : 0, reduced: this.reducedMotion,
    });

    // Pigpool trots after Penny, behind her left shoulder (never in the line of fire).
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    // Local offset (-1.2, 0, -0.4): at her left side, behind the blaster's muzzle, so no dart passes him.
    const px = this.camera.aspect < 0.9 ? -0.85 : -1.2;
    const want = this.tmp2.set(this.pos.x + (px * c - 0.4 * s), this.pos.y, this.pos.z + (-px * s - 0.4 * c));
    const before = this.pigPos.clone();
    this.pigPos.lerp(want, Math.min(1, dt * 4));
    const pigSpeed = before.distanceTo(this.pigPos) / Math.max(dt, 1e-4);
    this.pig.root.position.copy(this.pigPos);
    faceYaw(this.pig.root, this.yaw + 0.25);
    this.pig.animate(t, { moving: Math.min(1, pigSpeed / 2), cheer: Math.min(1, this.pigCheer), talk: this.pigTalk > 0 ? 1 : 0, reduced: this.reducedMotion });

    // Over-the-shoulder camera, easing into the toy scope view.
    const pivot = this.tmp.set(this.pos.x, this.pos.y + 1.45, this.pos.z);
    const tall = this.camera.aspect < 0.9;
    const off = new THREE.Vector3(tall ? 0.55 : 1.1, tall ? 0.75 : 0.55, tall ? 4.4 : 3.7).lerp(new THREE.Vector3(0.1, -0.5, -0.25), this.scopeK);
    const e = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    off.applyEuler(e);
    this.camera.position.copy(pivot).add(off);
    this.camera.quaternion.setFromEuler(e);
    if (this.state === 'ended' && this.cheer > 0 && !this.reducedMotion) {
      // A small celebratory pull-back
      this.camera.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion), 0.6);
    }
    const baseFov = tall ? 64 : FOV;
    const fov = baseFov + (SCOPE_FOV - baseFov) * this.scopeK;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.sun.target.position.set(this.pos.x, 0, this.pos.z - 4);
    this.sun.position.set(this.pos.x - 8, 16, this.pos.z + 6);

    if (this.cursor) {
      const r = this.canvas.getBoundingClientRect();
      this.cb.onCursor((this.cursor.x * 0.5 + 0.5) * r.width, (-this.cursor.y * 0.5 + 0.5) * r.height, true);
    } else this.cb.onCursor(0, 0, false);
  }

  private emitHud(): void {
    if (this.state === 'title') return;
    const h = this.blaster.loadout.hopper;
    const L = this.level;
    const resolved = this.stats.pops + this.stats.escaped;
    this.cb.onHud({
      score: this.stats.score,
      timeLeft: Math.max(0, this.stats.timeLeft),
      pops: this.stats.pops,
      goal: L.goal,
      total: L.total ?? null,
      remaining: L.total ? L.total - resolved : null,
      ammo: h === null ? null : this.blaster.reloading ? 0 : this.blaster.ammo,
      hopper: h,
      reload: this.blaster.reloading ? this.blaster.reloadProgress() : null,
      streak: this.streak,
      mult: multiplier(this.streak),
      scoped: this.scopeK > 0.5,
      canScope: this.blaster.loadout.scope,
      oneShotReady: L.oneShot ? this.targets.list.some((t) => t.state === 'live' && !t.shotUsed) : null,
    });
  }

  // ---------- lifecycle ----------

  private onVisibility = () => { if (document.hidden) this.pause(); };
  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    this.pause();
    this.cb.onContextLost(true);
  };
  private onRestored = () => {
    this.lost = false;
    this.setQuality(this.quality);
    this.cb.onContextLost(false);
  };

  /** Test hook: aim straight at a live target (with lead for its motion). */
  aimAt(index = 0): boolean {
    const tg = this.targets.list.filter((t) => t.state === 'live')[index];
    if (!tg) return false;
    const pivot = new THREE.Vector3(this.pos.x, this.pos.y + 1.45, this.pos.z);
    const d = tg.center.clone().sub(pivot);
    this.yaw = THREE.MathUtils.clamp(Math.atan2(-d.x, -d.z), -YAW_LIMIT, YAW_LIMIT);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), PITCH_MIN, PITCH_MAX);
    return true;
  }

  debug(): Record<string, unknown> {
    const info = this.renderer.info;
    return {
      state: this.state, level: this.level.id, stats: { ...this.stats }, streak: this.streak,
      targets: this.targets.list.map((t) => ({ id: t.id, kind: t.plan.kind, pattern: t.plan.pattern, state: t.state, x: +t.center.x.toFixed(2), y: +t.center.y.toFixed(2), z: +t.center.z.toFixed(2) })),
      darts: this.darts.liveCount, ammo: this.blaster.ammo, reloading: this.blaster.reloading,
      yaw: this.yaw, pitch: this.pitch, scoped: this.scoped,
      pigpool: { x: this.pigPos.x, z: this.pigPos.z }, penny: { x: this.pos.x, z: this.pos.z },
      fps: Math.round(this.fpsEma), calls: info.render.calls, triangles: info.render.triangles, quality: this.quality,
    };
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.resizeObs?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.input.dispose();
    this.targets.dispose();
    this.darts.dispose();
    this.effects.dispose();
    this.penny.dispose();
    this.pig.dispose();
    this.arena?.dispose();
    this.sky?.dispose();
    this.renderer.dispose();
  }
}

