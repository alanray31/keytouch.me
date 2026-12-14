// Penny & Pigpool arcade loadouts. Every "blaster" is a fictional foam-dart toy: chunky, bright and
// rounded, with no real-world model, specification or handling. The numbers below are arcade tuning
// only (shots per second, hopper size, dart speed in game metres per second).
// Pure data and logic: no Three.js, so it can be unit tested.

export type LoadoutId = 'scope' | 'rapid' | 'six' | 'one';

export interface Loadout {
  id: LoadoutId;
  name: string;
  /** Short label for the HUD. */
  short: string;
  blurb: string;
  /** Minimum seconds between darts. */
  cooldown: number;
  /** Hold the fire button to keep popping. */
  auto: boolean;
  /** Darts per hopper. null = never needs a reload. */
  hopper: number | null;
  /** Seconds a reload takes. */
  reload: number;
  /** Dart speed in metres per second. */
  dartSpeed: number;
  /** Random aim wobble in radians (toy darts are not precise). */
  spread: number;
  /** Has a toy scope (zoom view). */
  scope: boolean;
  /** Toy colours: body, accent, tip. */
  colors: [string, string, string];
}

export const LOADOUTS: Record<LoadoutId, Loadout> = {
  scope: {
    id: 'scope', name: 'Scope Popper', short: 'Scope',
    blurb: 'A long purple foam-dart popper with a toy scope. Slow and steady: line it up, then pop.',
    cooldown: 0.9, auto: false, hopper: null, reload: 0, dartSpeed: 70, spread: 0, scope: true,
    colors: ['#8e5bd8', '#ffd45c', '#ff7a59'],
  },
  rapid: {
    id: 'rapid', name: 'AR-14 Rapid Popper', short: 'AR-14',
    blurb: 'A chunky lime-and-orange toy with a big dart hopper. Hold to pop foam darts fast.',
    cooldown: 0.11, auto: true, hopper: 30, reload: 1.4, dartSpeed: 46, spread: 0.022, scope: false,
    colors: ['#9be15d', '#ff9a3a', '#ff7a59'],
  },
  six: {
    id: 'six', name: 'Six-Shot Popper', short: 'Six-Shot',
    blurb: 'A chubby teal popper with a six-dart drum. Six pops, then spin the drum to reload.',
    cooldown: 0.28, auto: false, hopper: 6, reload: 1.1, dartSpeed: 48, spread: 0.008, scope: false,
    colors: ['#3cc6c0', '#ffeaa8', '#ff7a59'],
  },
  one: {
    id: 'one', name: 'Lucky One-Shot', short: 'One-Shot',
    blurb: 'A golden single-dart popper. Each bot gets exactly one dart, so time it well.',
    cooldown: 0.4, auto: false, hopper: null, reload: 0, dartSpeed: 60, spread: 0, scope: false,
    colors: ['#f5b301', '#ff5c8a', '#ff7a59'],
  },
};

/** Ammo, cooldown and reload for one loadout. Times are in seconds. */
export class Blaster {
  readonly loadout: Loadout;
  ammo: number;
  cooldownLeft = 0;
  reloadLeft = 0;

  constructor(loadout: Loadout) {
    this.loadout = loadout;
    this.ammo = loadout.hopper ?? Infinity;
  }

  get reloading(): boolean { return this.reloadLeft > 0; }

  canFire(): boolean { return this.cooldownLeft <= 0 && !this.reloading && this.ammo > 0; }

  /** Uses one dart if possible. Starts a reload automatically when the hopper empties. */
  fire(): boolean {
    if (!this.canFire()) return false;
    this.cooldownLeft = this.loadout.cooldown;
    if (this.loadout.hopper !== null) {
      this.ammo -= 1;
      if (this.ammo <= 0) this.startReload();
    }
    return true;
  }

  /** Starts a reload. Returns false when the hopper is full, unlimited or already reloading. */
  startReload(): boolean {
    const h = this.loadout.hopper;
    if (h === null || this.reloading || this.ammo >= h) return false;
    this.reloadLeft = this.loadout.reload;
    return true;
  }

  update(dt: number): void {
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    if (this.reloadLeft > 0) {
      this.reloadLeft = Math.max(0, this.reloadLeft - dt);
      if (this.reloadLeft === 0) this.ammo = this.loadout.hopper ?? Infinity;
    }
  }

  /** 0..1 progress of the current reload, for the HUD. */
  reloadProgress(): number {
    return this.reloading ? 1 - this.reloadLeft / this.loadout.reload : 1;
  }
}
