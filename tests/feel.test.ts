import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { T } from '../src/data/tuning';
import { editTuning, scanTuning } from '../src/data/tuning-edit';
import { Replay } from '../src/render/replay';
import type { Athlete } from '../src/sim/athlete';
import { Course } from '../src/sim/course';
import { Race } from '../src/sim/race';
import { heartKick, targetX } from '../src/sim/shooting';

const course = new Course();
const solo = (seed = 1, field = 1): Race => { const r = new Race({ seed, difficulty: 'normal', field, player: { name: 'Test', country: 'BUL', bib: 1 } }, course); r.run(0.1); return r; };
const onMat = (r: Race): Athlete => { const a = r.player!; r.fixedWind = 0; r.teleport(a, 0, course.rangeEntryS - 1); while (a.phase !== 'shoot') r.step(); return a; };
/** Puts the sight on target i, off by dx and dy mm, and shoots on the picture that is showing. */
const shootAt = (r: Race, a: Athlete, i: number, dx = 0, dy = 0): void => { const st = a.shoot; while (st.bolt > 0) r.step(); st.aimX = targetX(i) + dx - st.swayX - st.recoilX; st.aimY = dy - st.swayY - st.recoilY; a.input.fire = true; r.step(); };

describe('shooting is fair', () => {
  it('judges the shot on the picture that was clicked, whatever the pulse', () => {
    let hits = 0; for (let s = 0; s < 40; s++) { const r = solo(s), a = onMat(r); for (let i = 0; i < 5; i++) { a.pulse = 190; shootAt(r, a, i, 12); if (a.shoot.lastHit) hits++; } } expect(hits / 200).toBeGreaterThan(0.985);
  });
  it('lets the sight be aimed before the first shot, without a jump', () => {
    const r = solo(), a = r.player!; r.teleport(a, 0, course.rangeEntryS - 1); while (!(a.phase === 'setup' && a.shoot.t < 0)) r.step();
    const x = a.shoot.aimX; a.input.aimX = 40; r.step(); expect(a.shoot.aimX).toBeCloseTo(x + 40, 5);
    let jump = 0; while (a.phase === 'setup' || a.shoot.t < 0.2) { const px = a.shoot.swayX, py = a.shoot.swayY; r.step(); jump = Math.max(jump, Math.hypot(a.shoot.swayX - px, a.shoot.swayY - py)); } expect(jump).toBeLessThan(9);
  });
  it('remembers a click made just before the bolt is ready, but not an early one', () => {
    for (const [early, shots] of [[0.15, 2], [0.6, 1]] as const) { const r = solo(), a = onMat(r); shootAt(r, a, 0); while (a.shoot.bolt > early) r.step(); a.input.fire = true; r.step(); r.run(0.7); expect(a.shoot.shots).toBe(shots); }
  });
  it('gives the true reason for a miss', () => {
    const wind = solo(), a = onMat(wind); wind.fixedWind = 5.4; wind.step(); shootAt(wind, a, 0, 3); expect(a.shoot.lastHit).toBe(false); expect(a.shoot.cause).toBe('wind'); expect(a.shoot.causeX).toBeGreaterThan(0);
    const aim = solo(2), b = onMat(aim); b.pulse = 100; while (b.heart * 60 / b.pulse < 0.35) aim.step(); shootAt(aim, b, 0, -60); expect(b.shoot.cause).toBe('aim'); expect(b.shoot.causeX).toBeLessThan(0);
    const rec = solo(3), c = onMat(rec); shootAt(rec, c, 0); while (c.shoot.bolt > 0) rec.step(); c.shoot.recoilY = 40; c.shoot.aimX = targetX(1) - c.shoot.swayX - c.shoot.recoilX; c.shoot.aimY = -c.shoot.swayY; c.input.fire = true; rec.step(); expect(c.shoot.cause).toBe('recoil');
  });
  it('heartbeat kicks are smooth and end before the next beat', () => { let last = 0; for (let t = 0; t < 0.3; t += 1 / 60) { const k = heartKick(t); expect(Math.abs(k - last)).toBeLessThan(0.3); last = k; } expect(heartKick(60 / 100)).toBeLessThan(0.02); });
});

describe('skiing answers at once', () => {
  it('ignores a double tap on a good beat', () => { const go = (twice: boolean): number => { const r = solo(), a = r.player!; r.teleport(a, 2, 640, 7); a.input.effort = 1; for (let i = 0; i < 600; i++) { a.input.push = a.stroke > 0.985 || (twice && a.stroke > 0.02 && a.stroke < 0.045); r.step(); } return a.rhythm; }; expect(go(true)).toBeCloseTo(go(false), 1); });
  it('reports each pass once, for the player only', () => {
    const r = solo(4, 2), [p, o] = [r.player!, r.athletes[1]!]; r.run(11); r.events.length = 0; r.teleport(p, 2, 600, 9); r.teleport(o, 2, 604, 3); o.stamina = 0; p.d = -1.5; o.d = 1.5; p.input.effort = 3; r.run(3);
    const e = r.events.filter((x) => x.type.startsWith('overta')); expect(e.map((x) => x.type)).toEqual(['overtake']); expect(e[0]).toMatchObject({ id: p.id, value: o.id });
  });
});

describe('replay', () => {
  it('shows the finish again without touching the race', () => {
    const r = solo(5, 3), a = r.player!, rep = new Replay(); rep.start(r); r.teleport(a, 2, 715, 8); while (a.phase !== 'finished') { r.step(); rep.record(r); } const line = r.t; for (let i = 0; i < 150; i++) { r.step(); rep.record(r); }
    const before = JSON.stringify([a.s, a.phase, r.t, a.finishTime, r.athletes.map((x) => x.s)]); expect(rep.open(r, line)).toBe(true); const g = rep.race!; expect(g.player!.phase).toBe('ski'); let s = g.player!.s, seen = false, secs = 0;
    while (rep.play(1 / 60) >= 0) { secs += 1 / 60; const p = g.player!; if (p.phase === 'finished') seen = true; else expect(p.s).toBeGreaterThanOrEqual(s - 1e-6); s = p.s; } expect(seen).toBe(true); expect(secs).toBeGreaterThan(4); expect(secs).toBeLessThan(10);
    expect(JSON.stringify([a.s, a.phase, r.t, a.finishTime, r.athletes.map((x) => x.s)])).toBe(before);
  });
});

describe('tuning panel', () => {
  const src = readFileSync('src/data/tuning.ts', 'utf8');
  it('finds every number with its real value', () => { const items = scanTuning(src); expect(items.length).toBeGreaterThan(180); for (const t of items) { let o: unknown = T; for (const k of t.path.split('.')) o = (o as Record<string, unknown>)[k]; expect([t.path, o]).toEqual([t.path, t.value]); } expect(items.some((t) => t.path === 'sim.dt')).toBe(false); });
  it('writes only the chosen numbers and keeps the comments', () => { const next = editTuning(src, { 'shoot.radius.1': 60, 'ski.mass': 80.5 }), a = src.split('\n'), b = next.split('\n'); expect(b.length).toBe(a.length); expect(b.filter((l, i) => l !== a[i])).toHaveLength(2); expect(next).toContain('radius: [22.5, 60], // mm'); expect(next).toContain('mass: 80.5, // kg'); });
  it('refuses unknown paths and bad values', () => { expect(() => editTuning(src, { 'ski.nothing': 1 })).toThrow(); expect(() => editTuning(src, { 'ski.mass': NaN })).toThrow(); });
});
