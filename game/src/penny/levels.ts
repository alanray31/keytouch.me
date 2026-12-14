// Penny & Pigpool levels, target movement, scoring and campaign rules.
// Pure data and logic (no Three.js) so the rules can be unit tested.

import type { LoadoutId } from './loadouts';

export type LevelId = 'six' | 'rapid' | 'scope' | 'one';
export type ArenaId = 'park' | 'candy' | 'meadow' | 'bay';
export type Pattern = 'strafe' | 'bob' | 'orbit' | 'popup' | 'zigzag';
export type TargetKind = 'bot' | 'balloon' | 'dummy';

export interface LevelDef {
  id: LevelId;
  /** Arcade mode name. */
  mode: string;
  /** Place name. */
  name: string;
  loadout: LoadoutId;
  arena: ArenaId;
  /** Seconds on the clock. */
  time: number;
  /** Pops needed to clear the level. */
  goal: number;
  /** Most targets in play at once. */
  maxActive: number;
  /** Fixed number of targets (One-Shot). Unset means targets keep coming until time runs out. */
  total?: number;
  /** One dart per target. */
  oneShot?: boolean;
  /** Seconds each target stays before it zooms away (One-Shot). */
  window?: number;
  /** Distance from Penny in metres. */
  distance: [number, number];
  /** Movement speed multiplier. */
  speed: number;
  patterns: Pattern[];
  kinds: TargetKind[];
  /** Chance (0..1) that a target hops aside when a dart is about to reach it. */
  dodge: number;
  /** Target size multiplier. */
  size: number;
  /** Pigpool's tips at the start. */
  tips: string[];
}

export const LEVELS: Record<LevelId, LevelDef> = {
  six: {
    id: 'six', mode: 'Six-Shot Popper', name: 'Popper Park', loadout: 'six', arena: 'park',
    time: 75, goal: 14, maxActive: 4, distance: [9, 22], speed: 0.8,
    patterns: ['strafe', 'bob', 'popup'], kinds: ['bot', 'dummy', 'balloon'], dodge: 0.1, size: 1.25,
    tips: ['Oink! I\'m Pigpool. Those are Oinkbots, wind-up toy bots. Pop them with foam darts!',
      'Six darts per drum. Press R (or the reload button) any time to top up.'],
  },
  rapid: {
    id: 'rapid', mode: 'AR-14 Rapid Popper', name: 'Candy Courtyard', loadout: 'rapid', arena: 'candy',
    time: 70, goal: 28, maxActive: 7, distance: [8, 26], speed: 1.15,
    patterns: ['strafe', 'zigzag', 'orbit', 'bob'], kinds: ['bot', 'balloon'], dodge: 0.2, size: 1,
    tips: ['Hold fire to pop darts fast. The hopper holds 30.',
      'Zigzag bots change lanes. Lead them a little!'],
  },
  scope: {
    id: 'scope', mode: 'Scope Challenge', name: 'Lookout Meadow', loadout: 'scope', arena: 'meadow',
    time: 90, goal: 9, maxActive: 4, distance: [24, 55], speed: 0.7,
    patterns: ['strafe', 'popup', 'bob', 'orbit'], kinds: ['dummy', 'bot', 'balloon'], dodge: 0.15, size: 1.25,
    tips: ['These bots are far away. Use the toy scope: right mouse, Q, or the scope button.',
      'Darts take a moment to fly, so aim where the bot is going.'],
  },
  one: {
    id: 'one', mode: 'One-Shot Challenge', name: 'Bubble Bay', loadout: 'one', arena: 'bay',
    time: 80, goal: 7, maxActive: 1, total: 10, oneShot: true, window: 5.5, distance: [12, 30], speed: 0.95,
    patterns: ['strafe', 'zigzag', 'bob', 'popup'], kinds: ['bot', 'balloon', 'dummy'], dodge: 0, size: 1.05,
    tips: ['One dart per bot. Wait for the right moment!',
      'Pop 7 of the 10 bots to clear Bubble Bay.'],
  },
};

/** The Solo Campaign plays every level in this order. */
export const CAMPAIGN: LevelId[] = ['six', 'rapid', 'scope', 'one'];
export const LEVEL_ORDER: LevelId[] = ['scope', 'rapid', 'six', 'one'];

export interface Vec3 { x: number; y: number; z: number }

export interface TargetPlan {
  pattern: Pattern;
  kind: TargetKind;
  /** Centre of the movement, metres. -z is away from Penny. */
  cx: number; cy: number; cz: number;
  /** Size of the movement in metres. */
  amp: number;
  /** Speed in radians per second (or lane changes for zigzag). */
  freq: number;
  phase: number;
}

/**
 * Where a target is `t` seconds after it appears. Movement is smooth so players can lead
 * their shots. Pop-up targets rise from behind cover, wait, duck and come back.
 */
export function targetPosition(p: TargetPlan, t: number): Vec3 & { visible: number } {
  const s = p.freq * t + p.phase;
  switch (p.pattern) {
    case 'strafe':
      return { x: p.cx + Math.sin(s) * p.amp, y: p.cy + Math.sin(s * 2.1) * 0.25, z: p.cz, visible: 1 };
    case 'bob':
      return { x: p.cx + Math.sin(s * 0.5) * p.amp * 0.4, y: p.cy + 0.6 + Math.sin(s * 1.3) * 0.9, z: p.cz + Math.cos(s * 0.4) * 1.2, visible: 1 };
    case 'orbit':
      return { x: p.cx + Math.cos(s) * p.amp, y: p.cy + 0.3 + Math.sin(s * 2) * 0.3, z: p.cz + Math.sin(s) * p.amp * 0.6, visible: 1 };
    case 'zigzag': {
      // Triangle wave across the lane with a gentle depth drift.
      const tri = (2 / Math.PI) * Math.asin(Math.sin(s));
      return { x: p.cx + tri * p.amp, y: p.cy + Math.abs(Math.sin(s * 3)) * 0.35, z: p.cz + Math.sin(s * 0.5) * 1.5, visible: 1 };
    }
    case 'popup': {
      // 4 s cycle: rise 0.4 s, hold 2.4 s, duck 0.4 s, hidden 0.8 s.
      const cyc = ((t * Math.max(0.6, p.freq) + p.phase) % 4 + 4) % 4;
      let v = 0;
      if (cyc < 0.4) v = cyc / 0.4;
      else if (cyc < 2.8) v = 1;
      else if (cyc < 3.2) v = 1 - (cyc - 2.8) / 0.4;
      const ease = v * v * (3 - 2 * v);
      return { x: p.cx + Math.sin(t * 0.7 + p.phase) * 0.6, y: p.cy - 1.4 + ease * 1.4, z: p.cz, visible: ease };
    }
  }
}

// ---------- scoring ----------

/** Streak multiplier: x1, then +0.5 for every 3 pops in a row, up to x3. */
export function multiplier(streak: number): number {
  return Math.min(3, 1 + Math.floor(Math.max(0, streak) / 3) * 0.5);
}

/** Points for one pop: 100 plus 3 per metre of distance, times the streak multiplier. */
export function popPoints(distance: number, streak: number): number {
  return Math.round((100 + Math.max(0, distance) * 3) * multiplier(streak));
}

export interface LevelStats {
  pops: number;
  shots: number;
  hits: number;
  timeLeft: number;
  score: number;
  /** Targets that got away (One-Shot). */
  escaped: number;
}

export interface LevelResult {
  passed: boolean;
  stars: 0 | 1 | 2 | 3;
  accuracy: number;
  timeBonus: number;
  accuracyBonus: number;
  total: number;
}

export function accuracy(s: Pick<LevelStats, 'shots' | 'hits'>): number {
  return s.shots > 0 ? Math.min(1, s.hits / s.shots) : 0;
}

/** Final result for a level: pass/fail, bonuses and stars. Bonuses are only paid on a pass. */
export function evaluate(level: LevelDef, s: LevelStats): LevelResult {
  const acc = accuracy(s);
  const passed = s.pops >= level.goal;
  const timeBonus = passed ? Math.round(Math.max(0, s.timeLeft) * 10) : 0;
  const accuracyBonus = passed ? Math.round(acc * 500) : 0;
  let stars: 0 | 1 | 2 | 3 = 0;
  if (passed) {
    const great = level.total ? s.pops >= level.total : s.pops >= Math.ceil(level.goal * 1.25);
    stars = (1 + (acc >= 0.6 ? 1 : 0) + (great ? 1 : 0)) as 1 | 2 | 3;
  }
  return { passed, stars, accuracy: acc, timeBonus, accuracyBonus, total: s.score + timeBonus + accuracyBonus };
}

/** The level after `id` in the Solo Campaign, or null at the end. */
export function nextInCampaign(id: LevelId): LevelId | null {
  const i = CAMPAIGN.indexOf(id);
  return i >= 0 && i < CAMPAIGN.length - 1 ? CAMPAIGN[i + 1] : null;
}
