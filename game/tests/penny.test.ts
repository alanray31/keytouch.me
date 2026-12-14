import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Blaster, LOADOUTS } from '../src/penny/loadouts';
import { CAMPAIGN, LEVELS, evaluate, multiplier, nextInCampaign, popPoints, targetPosition, type TargetPlan } from '../src/penny/levels';
import { sanitizeRecords } from '../src/penny/storage';
import { segmentSphere } from '../src/penny/darts';

describe('loadouts', () => {
  it('six-shot needs a reload after six darts and refills after the reload time', () => {
    const b = new Blaster(LOADOUTS.six);
    let fired = 0;
    for (let i = 0; i < 20; i++) { if (b.fire()) fired++; b.update(LOADOUTS.six.cooldown + 0.01); if (b.reloading) break; }
    expect(fired).toBe(6);
    expect(b.reloading).toBe(true);
    expect(b.fire()).toBe(false);
    b.update(LOADOUTS.six.reload + 0.01);
    expect(b.reloading).toBe(false);
    expect(b.ammo).toBe(6);
  });

  it('manual reload only when the hopper is not full, never for unlimited loadouts', () => {
    const six = new Blaster(LOADOUTS.six);
    expect(six.startReload()).toBe(false);
    six.fire();
    expect(six.startReload()).toBe(true);
    expect(new Blaster(LOADOUTS.scope).startReload()).toBe(false);
  });

  it('respects the cooldown between darts', () => {
    const b = new Blaster(LOADOUTS.scope);
    expect(b.fire()).toBe(true);
    expect(b.fire()).toBe(false);
    b.update(LOADOUTS.scope.cooldown);
    expect(b.fire()).toBe(true);
  });

  it('rapid popper empties its 30-dart hopper', () => {
    const b = new Blaster(LOADOUTS.rapid);
    let n = 0;
    while (b.fire()) { n++; b.update(LOADOUTS.rapid.cooldown); }
    expect(n).toBe(30);
  });

  it('every loadout is a toy with a fictional name and no real-world specs', () => {
    for (const l of Object.values(LOADOUTS)) {
      expect(l.blurb).not.toMatch(/\b(mm|caliber|calibre|rounds?|ammo|bullet|rifle|gun|fps|feet per second)\b/i);
      expect(l.blurb.toLowerCase()).toMatch(/foam|dart|popper|toy/);
    }
  });
});

describe('levels and scoring', () => {
  it('has the four modes and a campaign through all of them', () => {
    expect(Object.keys(LEVELS).sort()).toEqual(['one', 'rapid', 'scope', 'six']);
    expect([...CAMPAIGN].sort()).toEqual(['one', 'rapid', 'scope', 'six']);
    expect(nextInCampaign(CAMPAIGN[0])).toBe(CAMPAIGN[1]);
    expect(nextInCampaign(CAMPAIGN[CAMPAIGN.length - 1])).toBeNull();
  });

  it('one-shot level has a fixed number of targets and a reachable goal', () => {
    const L = LEVELS.one;
    expect(L.oneShot).toBe(true);
    expect(L.total).toBeGreaterThanOrEqual(L.goal);
    expect(L.maxActive).toBe(1);
  });

  it('multiplier grows every three pops and caps at 3', () => {
    expect(multiplier(0)).toBe(1);
    expect(multiplier(3)).toBe(1.5);
    expect(multiplier(100)).toBe(3);
    expect(popPoints(10, 0)).toBe(130);
    expect(popPoints(10, 3)).toBe(195);
  });

  it('pays bonuses and stars only when the goal is met', () => {
    const L = LEVELS.six;
    const fail = evaluate(L, { pops: L.goal - 1, shots: 20, hits: L.goal - 1, timeLeft: 0, score: 1000, escaped: 0 });
    expect(fail.passed).toBe(false);
    expect(fail.stars).toBe(0);
    expect(fail.total).toBe(1000);
    const pass = evaluate(L, { pops: L.goal, shots: L.goal, hits: L.goal, timeLeft: 20, score: 2000, escaped: 0 });
    expect(pass.passed).toBe(true);
    expect(pass.timeBonus).toBe(200);
    expect(pass.accuracyBonus).toBe(500);
    expect(pass.stars).toBe(2);
    expect(pass.total).toBe(2700);
  });

  it('three stars for a perfect one-shot run', () => {
    const L = LEVELS.one;
    expect(evaluate(L, { pops: 10, shots: 10, hits: 10, timeLeft: 5, score: 3000, escaped: 0 }).stars).toBe(3);
  });

  it('targets move smoothly and pop-ups hide and return', () => {
    const base: Omit<TargetPlan, 'pattern'> = { kind: 'bot', cx: 0, cy: 1, cz: -15, amp: 2, freq: 1, phase: 0 };
    for (const pattern of ['strafe', 'bob', 'orbit', 'zigzag', 'popup'] as const) {
      let prev = targetPosition({ ...base, pattern }, 0);
      for (let t = 0.02; t < 8; t += 0.02) {
        const p = targetPosition({ ...base, pattern }, t);
        expect(Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)).toBeLessThan(0.3);
        expect(p.z).toBeLessThan(-10);
        prev = p;
      }
    }
    const vis = Array.from({ length: 200 }, (_, i) => targetPosition({ ...base, pattern: 'popup' }, i * 0.04).visible);
    expect(Math.min(...vis)).toBe(0);
    expect(Math.max(...vis)).toBe(1);
  });

  it('targets always appear in front of Penny, never near Pigpool', () => {
    for (const L of Object.values(LEVELS)) expect(L.distance[0]).toBeGreaterThanOrEqual(8);
  });
});

describe('darts', () => {
  it('detects a fast dart passing through a target between frames', () => {
    const c = new THREE.Vector3(0, 1, -20);
    expect(segmentSphere(new THREE.Vector3(0, 1, -18), new THREE.Vector3(0, 1, -22), c, 0.5)).toBeGreaterThan(0);
    expect(segmentSphere(new THREE.Vector3(2, 1, -18), new THREE.Vector3(2, 1, -22), c, 0.5)).toBe(-1);
    expect(segmentSphere(new THREE.Vector3(0, 1, -10), new THREE.Vector3(0, 1, -12), c, 0.5)).toBe(-1);
  });
});

describe('storage', () => {
  it('ignores junk in saved records', () => {
    const r = sanitizeRecords({ levels: { six: { best: 'x', stars: 9 }, rapid: { best: 1200.7, stars: 2 }, evil: { best: 5 } }, campaignBest: -4 });
    expect(r.levels.six).toEqual({ best: 0, stars: 3 });
    expect(r.levels.rapid).toEqual({ best: 1200, stars: 2 });
    expect(Object.keys(r.levels)).not.toContain('evil');
    expect(r.campaignBest).toBe(0);
    expect(sanitizeRecords(null).levels).toEqual({});
  });
});
