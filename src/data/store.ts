import type { Light, Quality } from '../render/look';
import type { Difficulty } from './tuning';

export const ACTIONS = ['effortUp', 'effortDown', 'left', 'right', 'push', 'tuck', 'fire', 'clickLeft', 'clickRight', 'camera'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABELS: Record<Action, string> = {
  effortUp: 'Effort up', effortDown: 'Effort down / hold to brake', left: 'Steer left', right: 'Steer right', push: 'Rhythm push / hold breath',
  tuck: 'Tuck', fire: 'Shoot (also click)', clickLeft: 'Sight click left', clickRight: 'Sight click right', camera: 'Change camera',
};
export const DEFAULT_KEYS: Record<Action, string> = { effortUp: 'KeyW', effortDown: 'KeyS', left: 'KeyA', right: 'KeyD', push: 'Space', tuck: 'ShiftLeft', fire: 'Enter', clickLeft: 'KeyQ', clickRight: 'KeyE', camera: 'KeyC' };

export interface Save {
  version: number;
  quality: Quality; light: Light; volume: number; autoRhythm: boolean; sensitivity: number; theme: 'dark' | 'light'; reducedMotion: boolean;
  keys: Record<Action, string>;
  name: string; country: string; difficulty: Difficulty; tutorialDone: boolean; races: number;
  best: Partial<Record<Difficulty, { time: number; rank: number }>>;
}
export const SAVE_VERSION = 3;
export const defaults = (): Save => ({ version: SAVE_VERSION, quality: 'medium', light: 'morning', volume: 0.8, autoRhythm: false, sensitivity: 1, theme: 'dark', reducedMotion: false, keys: { ...DEFAULT_KEYS }, name: 'Alex Winter', country: 'BUL', difficulty: 'easy', tutorialDone: false, races: 0, best: {} });

/** Step n upgrades a save from version n to n + 1. */
const MIGRATIONS: Record<number, (s: Record<string, unknown>) => void> = {
  1: (s) => { s.reducedMotion ??= false; s.races ??= 0; },
  2: (s) => { s.light ??= 'morning'; },
};
export function migrate(raw: unknown): Save {
  const base = defaults();
  if (!raw || typeof raw !== 'object') return base;
  const s = { ...(raw as Record<string, unknown>) };
  let v = typeof s.version === 'number' ? s.version : 1;
  if (v > SAVE_VERSION) return base;
  while (v < SAVE_VERSION) { MIGRATIONS[v]?.(s); v++; }
  s.version = SAVE_VERSION;
  return { ...base, ...(s as Partial<Save>), keys: { ...base.keys, ...((s.keys as Partial<Record<Action, string>>) ?? {}) } };
}

const open = (): Promise<IDBDatabase> => new Promise((ok, bad) => {
  const r = indexedDB.open('cold-range', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('save'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
});
export async function load(): Promise<Save> {
  try { const db = await open(); return await new Promise((ok) => { const q = db.transaction('save').objectStore('save').get('main'); q.onsuccess = () => ok(migrate(q.result)); q.onerror = () => ok(defaults()); }); }
  catch { return defaults(); } // private windows can refuse storage: the game still runs
}
export async function store(s: Save): Promise<void> {
  try { const db = await open(); db.transaction('save', 'readwrite').objectStore('save').put(JSON.parse(JSON.stringify(s)), 'main'); } catch { /* storage unavailable: settings last for this visit only */ }
}
export function keyName(code: string): string {
  const m: Record<string, string> = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R Shift', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ControlLeft: 'Ctrl', AltLeft: 'Option', Tab: 'Tab', Backspace: '⌫' };
  return m[code] ?? code.replace(/^Key|^Digit/, '').replace('Numpad', 'Num ');
}
