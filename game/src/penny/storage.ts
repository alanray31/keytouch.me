// Penny & Pigpool records and settings, kept only in this browser's localStorage.
// Nothing is sent anywhere. Every access is guarded: storage can be missing, full or blocked.

import type { LevelId } from './levels';

export interface LevelRecord { best: number; stars: number }
export interface PennyRecords {
  levels: Partial<Record<LevelId, LevelRecord>>;
  campaignBest: number;
  campaignCleared: boolean;
}

export interface PennySettings {
  sound: boolean;
  volume: number;
  quality: 'auto' | 'high' | 'low';
  /** 'system' follows the device's reduce-motion setting. */
  motion: 'system' | 'reduced' | 'full';
  sensitivity: number;
  invertY: boolean;
  leftHanded: boolean;
}

const RECORDS_KEY = 'kt.penny.records.v1';
const SETTINGS_KEY = 'kt.penny.settings.v1';
const IDS: LevelId[] = ['six', 'rapid', 'scope', 'one'];

export const DEFAULT_SETTINGS: PennySettings = {
  sound: true, volume: 0.6, quality: 'auto', motion: 'system', sensitivity: 1, invertY: false, leftHanded: false,
};

function readJson(key: string): unknown {
  try { const raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeJson(key: string, v: unknown): void {
  try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable: kept in memory only */ }
}
const num = (v: unknown, min: number, max: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;

export function sanitizeRecords(raw: unknown): PennyRecords {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lv = (r.levels && typeof r.levels === 'object' ? r.levels : {}) as Record<string, unknown>;
  const levels: PennyRecords['levels'] = {};
  for (const id of IDS) {
    const e = lv[id] as Record<string, unknown> | undefined;
    if (e && typeof e === 'object') levels[id] = { best: Math.floor(num(e.best, 0, 1e9, 0)), stars: Math.floor(num(e.stars, 0, 3, 0)) };
  }
  return { levels, campaignBest: Math.floor(num(r.campaignBest, 0, 1e9, 0)), campaignCleared: r.campaignCleared === true };
}

export function loadRecords(): PennyRecords { return sanitizeRecords(readJson(RECORDS_KEY)); }

/** Saves a level result. Returns true when it beats the stored best. */
export function saveLevel(id: LevelId, score: number, stars: number): boolean {
  const r = loadRecords();
  const prev = r.levels[id] ?? { best: 0, stars: 0 };
  const newBest = score > prev.best;
  r.levels[id] = { best: Math.max(prev.best, Math.floor(score)), stars: Math.max(prev.stars, stars) };
  writeJson(RECORDS_KEY, r);
  return newBest;
}

export function saveCampaign(score: number, cleared: boolean): boolean {
  const r = loadRecords();
  const newBest = score > r.campaignBest;
  r.campaignBest = Math.max(r.campaignBest, Math.floor(score));
  r.campaignCleared = r.campaignCleared || cleared;
  writeJson(RECORDS_KEY, r);
  return newBest;
}

export function clearRecords(): void {
  try { window.localStorage.removeItem(RECORDS_KEY); } catch { /* ignore */ }
}

export function loadSettings(): PennySettings {
  const s = (readJson(SETTINGS_KEY) ?? {}) as Record<string, unknown>;
  return {
    sound: typeof s.sound === 'boolean' ? s.sound : DEFAULT_SETTINGS.sound,
    volume: num(s.volume, 0, 1, DEFAULT_SETTINGS.volume),
    quality: s.quality === 'high' || s.quality === 'low' ? s.quality : 'auto',
    motion: s.motion === 'reduced' || s.motion === 'full' ? s.motion : 'system',
    sensitivity: num(s.sensitivity, 0.3, 2.5, 1),
    invertY: s.invertY === true,
    leftHanded: s.leftHanded === true,
  };
}

export function saveSettings(s: PennySettings): void { writeJson(SETTINGS_KEY, s); }
