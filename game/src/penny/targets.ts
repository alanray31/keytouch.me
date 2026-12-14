import * as THREE from 'three';
import { type LevelDef, type Pattern, type TargetKind, type TargetPlan, targetPosition } from './levels';
import { TargetFactory } from './targets3d';
import { type Rng, pick, range } from '../game/rng';

// Spawns, moves, dodges and pops the arcade targets for one level.

export type TargetState = 'live' | 'popping' | 'escaping';

export interface Target {
  id: number;
  plan: TargetPlan;
  group: THREE.Group;
  spin: THREE.Object3D | null;
  radius: number;
  size: number;
  age: number;
  state: TargetState;
  stateT: number;
  /** Side-step offset from dodging, metres. */
  dodge: number;
  dodgeV: number;
  dodgeCooldown: number;
  /** Seconds left before it zooms away (One-Shot), or Infinity. */
  window: number;
  /** One-Shot: the single dart for this target has been used. */
  shotUsed: boolean;
  visible: number;
  center: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Targets {
  readonly group = new THREE.Group();
  list: Target[] = [];
  spawned = 0;
  private nextId = 1;
  private spawnTimer = 0.4;
  private factory = new TargetFactory();

  constructor(private level: LevelDef, private rng: Rng) {}

  reset(level: LevelDef, rng: Rng): void {
    for (const t of this.list) this.group.remove(t.group);
    this.list = [];
    this.level = level;
    this.rng = rng;
    this.spawned = 0;
    this.spawnTimer = 0.4;
  }

  get liveCount(): number { return this.list.filter((t) => t.state === 'live').length; }

  /** Builds a movement plan inside the level's distance band, away from Penny and Pigpool. */
  plan(): TargetPlan {
    const L = this.level, r = this.rng;
    let kind: TargetKind = pick(r, L.kinds);
    let pattern: Pattern = pick(r, L.patterns);
    if (kind === 'balloon' && pattern === 'popup') pattern = 'bob';
    if (kind === 'dummy' && (pattern === 'bob' || pattern === 'orbit')) pattern = 'strafe';
    if (pattern === 'popup' && kind === 'balloon') kind = 'bot';
    const d = range(r, L.distance[0], L.distance[1]);
    const spread = Math.min(14, d * 0.42);
    const flying = kind === 'balloon' || (kind === 'bot' && (pattern === 'bob' || pattern === 'orbit'));
    const cy = kind === 'dummy' ? 1.25 * L.size : flying ? range(r, 1.8, 3.4) : 0.55 * L.size;
    return {
      kind, pattern,
      cx: range(r, -spread, spread), cy, cz: -d,
      amp: range(r, 1.4, 3.2) * Math.max(0.7, d / 20),
      freq: range(r, 0.55, 1.1) * L.speed,
      phase: range(r, 0, Math.PI * 2),
    };
  }

  spawn(plan = this.plan()): Target {
    const flying = plan.kind === 'balloon' || (plan.kind === 'bot' && (plan.pattern === 'bob' || plan.pattern === 'orbit'));
    const m = this.factory.make(plan.kind, flying);
    const size = this.level.size;
    m.group.scale.setScalar(0.001);
    this.group.add(m.group);
    const t: Target = {
      id: this.nextId++, plan, group: m.group, spin: m.spin, radius: m.radius * size, size,
      age: 0, state: 'live', stateT: 0, dodge: 0, dodgeV: 0, dodgeCooldown: 0,
      window: this.level.window ?? Infinity, shotUsed: false, visible: 1, center: new THREE.Vector3(),
    };
    this.list.push(t);
    this.spawned++;
    this.place(t);
    return t;
  }

  private place(t: Target): void {
    const p = targetPosition(t.plan, t.age);
    t.visible = p.visible;
    t.center.set(p.x + t.dodge, p.y, p.z);
    t.group.position.copy(t.center);
  }

  /** True when more targets may still appear. */
  get canSpawnMore(): boolean { return this.level.total === undefined || this.spawned < this.level.total; }

  /**
   * Advances every target. `onEscape` is called when a One-Shot target leaves unpopped,
   * `onPopped` when a popping target finishes its wobble and bursts.
   */
  update(dt: number, viewer: THREE.Vector3, reduced: boolean, spawning: boolean, onPopped: (t: Target) => void, onEscape: (t: Target) => void): void {
    if (spawning && this.canSpawnMore && this.liveCount < this.level.maxActive) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawn();
        this.spawnTimer = this.level.oneShot ? 0.9 : range(this.rng, 0.5, 1.3);
      }
    }
    for (const t of [...this.list]) {
      t.age += dt;
      t.stateT += dt;
      t.dodgeCooldown = Math.max(0, t.dodgeCooldown - dt);
      if (t.dodgeV !== 0) {
        t.dodge += t.dodgeV * dt;
        t.dodgeV *= Math.exp(-6 * dt);
        if (Math.abs(t.dodgeV) < 0.05) t.dodgeV = 0;
      }
      if (t.state === 'live') {
        this.place(t);
        const grow = Math.min(1, t.age / 0.35);
        const s = t.size * (grow * (2 - grow)) * (0.25 + 0.75 * t.visible);
        t.group.scale.setScalar(Math.max(0.001, s));
        // Face Penny
        const dx = viewer.x - t.center.x, dz = viewer.z - t.center.z;
        t.group.quaternion.setFromAxisAngle(UP, Math.atan2(-dx, -dz));
        if (!reduced) t.group.rotateZ(Math.sin(t.age * 3 + t.plan.phase) * 0.08);
        if (t.spin) t.spin.rotation.y += dt * 18;
        if (t.window !== Infinity) {
          t.window -= dt;
          if (t.window <= 0 && !t.shotUsed) this.escape(t);
        }
      } else if (t.state === 'popping') {
        const k = t.stateT / 0.28;
        const wob = reduced ? 1 : 1 + Math.sin(t.stateT * 45) * 0.18 * (1 - k);
        t.group.scale.set(t.size * wob, t.size / wob, t.size * wob);
        if (k >= 1) { this.remove(t); onPopped(t); }
      } else {
        const k = t.stateT / 0.6;
        t.group.position.y += dt * 9;
        t.group.scale.setScalar(Math.max(0.001, t.size * (1 - k)));
        if (t.spin) t.spin.rotation.y += dt * 30;
        if (k >= 1) { this.remove(t); onEscape(t); }
      }
    }
  }

  pop(t: Target): void { if (t.state === 'live') { t.state = 'popping'; t.stateT = 0; } }
  escape(t: Target): void { if (t.state === 'live') { t.state = 'escaping'; t.stateT = 0; } }

  /** Hop aside if a dart is about to reach this target. */
  tryDodge(t: Target, dartPos: THREE.Vector3, dartVel: THREE.Vector3): void {
    if (t.state !== 'live' || t.dodgeCooldown > 0 || this.level.dodge <= 0) return;
    const rel = new THREE.Vector3().subVectors(t.center, dartPos);
    const speed = dartVel.length();
    const along = rel.dot(dartVel) / speed;
    if (along <= 0 || along / speed > 0.45) return;
    const off = rel.clone().addScaledVector(dartVel, -along / speed);
    if (off.length() > t.radius * 1.6) return;
    t.dodgeCooldown = 1.8;
    if (this.rng() >= this.level.dodge) return;
    // Step away from the dart's line.
    const side = Math.abs(off.x) < 0.05 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(off.x);
    t.dodgeV = side * 7;
  }

  private remove(t: Target): void {
    this.group.remove(t.group);
    this.list = this.list.filter((x) => x !== t);
  }

  dispose(): void { this.reset(this.level, this.rng); this.factory.dispose(); }
}
