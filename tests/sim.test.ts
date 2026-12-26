import { describe, expect, it } from 'vitest';
import { T } from '../src/data/tuning';
import { Course } from '../src/sim/course';
import { Race } from '../src/sim/race';
import { targetX } from '../src/sim/shooting';

const course = new Course();
const solo = (seed = 1): Race => new Race({ seed, difficulty: 'normal', field: 1, player: { name: 'Test', country: 'BUL', bib: 1, autoRhythm: true } }, course);
const flatOut = (r: Race, effort: number, seconds: number): void => { r.player!.input.effort = effort; r.run(seconds); };

describe('course', () => {
  it('is a closed 750 m lap with a flat stadium, a long climb and a real descent', () => {
    let len = 0;
    for (let i = 0; i < course.n; i++) { const j = (i + 1) % course.n; len += Math.hypot(course.x[j]! - course.x[i]!, course.z[j]! - course.z[i]!); }
    expect(len).toBeGreaterThan(740); expect(len).toBeLessThan(752);
    expect(Math.max(...course.slope)).toBeGreaterThan(0.07); expect(Math.min(...course.slope)).toBeLessThan(-0.08);
    expect(course.y[700]).toBe(0);
  });
  it('has a penalty loop that closes', () => {
    const a = { x: 0, y: 0, z: 0, tx: 0, tz: 0, slope: 0 }, b = { ...a };
    course.penaltyPoint(0, 0, a); course.penaltyPoint(T.course.penaltyLength - 1e-6, 0, b);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
  });
});

describe('skiing', () => {
  it('cruises at a realistic speed on flat snow', () => {
    const r = solo(), a = r.player!; r.run(0.1);
    r.teleport(a, 2, 645, 6); flatOut(r, 1, 12);
    expect(a.v).toBeGreaterThan(6.5); expect(a.v).toBeLessThan(7.6);
  });
  it('sheltering behind another skier gives more speed', () => {
    const r = new Race({ seed: 1, difficulty: 'normal', field: 2, equal: 75 }, course);
    r.run(11); const [f, b] = [r.athletes[0]!, r.athletes[1]!];
    r.teleport(f, 2, 660, 7); r.teleport(b, 2, 656, 7); r.step();
    expect(b.drafting).toBeGreaterThan(0.9); expect(f.drafting).toBe(0);
  });
  it('collapses when stamina is gone', () => {
    const v: number[] = [];
    for (const st of [80, 0]) { const r = solo(), a = r.player!; r.run(0.1); r.teleport(a, 2, 645, 6); a.stamina = st; flatOut(r, 1, 10); v.push(a.v); }
    expect(v[1]!).toBeLessThan(v[0]! * 0.85);
  });
  it('tucking blindly into the hairpin ends in a crash, standing up and braking does not', () => {
    for (const careful of [false, true]) {
      const r = solo(), a = r.player!; r.run(0.1); r.teleport(a, 2, 330, 7);
      a.input.effort = 1;
      while (a.s < 520 && r.t < 60) { a.input.tuck = careful ? a.s < 385 : true; a.input.brake = careful && a.s > 425 && a.v > 9.5; r.step(); }
      expect(a.crashes > 0).toBe(!careful);
    }
  });
  it('timed pushes raise rhythm, spamming lowers it', () => {
    const go = (spam: boolean): number => { const r = solo(), a = r.player!; a.autoRhythm = false; r.run(0.1); a.input.effort = 1; for (let i = 0; i < 900; i++) { a.input.push = spam ? i % 11 === 0 : a.stroke > 0.985; r.step(); } return a.rhythm; };
    expect(go(false)).toBeGreaterThan(0.9); expect(go(true)).toBeLessThan(0.6);
  });
});

describe('pulse', () => {
  it('rises in about 12 s and falls in about 20 s', () => {
    const r = solo(), a = r.player!; r.run(0.1); a.pulse = 110; const s0 = 640;
    r.teleport(a, 2, s0); a.pulse = 110; flatOut(r, 3, 12);
    expect(a.pulse).toBeGreaterThan(175);
    r.teleport(a, 2, 640); flatOut(r, 0, 20); expect(a.pulse).toBeLessThan(125);
  });
});

describe('shooting', () => {
  it('aiming at a target and correcting the wind hits it; ignoring strong wind misses prone', () => {
    for (const correct of [true, false]) {
      const r = solo(3), a = r.player!; r.run(0.1); r.teleport(a, 0, course.rangeEntryS - 1);
      a.input.effort = 0; while (a.phase !== 'shoot') r.step();
      const st = a.shoot; let shot = 0; r.fixedWind = 5.4; r.step();
      while (st.shots < 5) {
        a.input.aimX = targetX(shot) - st.aimX - st.swayX - st.recoilX - (correct ? 27 : 0); a.input.aimY = -st.aimY - st.swayY - st.recoilY;
        if (st.bolt === 0 && a.phase === 'shoot') { a.input.fire = st.t > 1.5; if (a.input.fire) shot++; }
        r.step();
      }
      expect(st.down.filter(Boolean).length).toBe(correct ? 5 : 0);
    }
  });
  it('misses send the athlete around the penalty loop', () => {
    const r = solo(4), a = r.player!; r.run(0.1); r.teleport(a, 0, course.rangeEntryS - 1); a.input.effort = 1;
    while (a.phase !== 'pack' && r.t < 60) { a.input.fire = a.phase === 'shoot'; r.step(); }
    expect(a.penaltiesLeft).toBeGreaterThan(2);
    const n = a.penaltiesLeft; let loops = 0, last = n;
    while (a.lap === 0 && r.t < 200) { r.step(); if (a.penaltiesLeft < last) { last = a.penaltiesLeft; loops++; } }
    expect(loops).toBe(n); expect(a.lap).toBe(1);
  });
});

describe('race', () => {
  it('is deterministic for the same seed and inputs', () => {
    const run = (seed: number): string => { const r = new Race({ seed, difficulty: 'hard' }, course); r.run(200); return r.athletes.map((a) => `${a.s}|${a.v}|${a.pulse}|${a.stageMisses}`).join(); };
    expect(run(7)).toBe(run(7)); expect(run(7)).not.toBe(run(8));
  });
  it('never lets two bodies overlap while racing', () => {
    const r = new Race({ seed: 11, difficulty: 'normal' }, course); let bad = 0, checks = 0;
    for (let i = 0; i < 60 * 420; i++) {
      r.step(); if (i % 10) continue;
      const as = r.athletes.filter((a) => a.phase === 'ski');
      for (let p = 0; p < as.length; p++) for (let q = p + 1; q < as.length; q++) {
        checks++;
        const g = Math.abs(as[p]!.s - as[q]!.s), gap = Math.min(g, course.length - g);
        if (gap < T.ski.bodyLength * 0.75 && Math.abs(as[p]!.d - as[q]!.d) < T.ski.bodyWidth * 0.75) bad++;
      }
    }
    expect(checks).toBeGreaterThan(10000); expect(bad / checks).toBeLessThan(0.0001);
  });
  it('fills results, splits and stages for all 30 athletes', () => {
    const r = new Race({ seed: 5, difficulty: 'easy' }, course); r.runToEnd();
    const rows = r.results(); expect(rows).toHaveLength(30);
    expect(rows.every((x) => x.done && x.misses.length === 2)).toBe(true);
    for (const a of r.athletes) for (let i = 1; i < a.splits.length; i++) expect(a.splits[i]!).toBeGreaterThan(a.splits[i - 1]!);
  });
  it('harder rivals are faster', () => {
    const t = (['easy', 'normal', 'hard'] as const).map((difficulty) => { const r = new Race({ seed: 21, difficulty }, course); r.runToEnd(); const x = r.results(); return x[4]!.time; });
    expect(t[0]!).toBeGreaterThan(t[1]!); expect(t[1]!).toBeGreaterThan(t[2]!);
  });
});
