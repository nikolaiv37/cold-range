import { Course } from '../src/sim/course';
import { Race, type RaceOptions } from '../src/sim/race';
const course = new Course();
export function simulate(o: RaceOptions): Race { const r = new Race(o, course); r.recordEvents = false; r.runToEnd(); return r; }
export const mean = (x: number[]): number => x.reduce((a, b) => a + b, 0) / x.length;

/** Shoots many stages at a fixed starting pulse with the shared shooting code. */
export function hitRate(pulse: number, standing: boolean, n: number, skill = 75, setup = false): { rate: number; clean: number; time: number } {
  let hits = 0, clean = 0, time = 0;
  for (let i = 0; i < n; i++) {
    const r = new Race({ seed: 5000 + i, difficulty: 'normal', equal: skill, field: 1 }, course);
    r.recordEvents = false;
    const a = r.athletes[0]!;
    r.teleport(a, standing ? 1 : 0, course.rangeEntryS - 1);
    a.stamina = standing ? 45 : 75;
    while (a.phase !== (setup ? 'setup' : 'shoot')) r.step();
    a.pulse = pulse;
    while (a.phase === 'setup' || a.phase === 'shoot') r.step();
    const m = a.stageMisses[a.stageMisses.length - 1]!;
    hits += 5 - m; if (m === 0) clean++; time += a.stageTimes[a.stageTimes.length - 1]!;
  }
  return { rate: hits / (5 * n), clean: clean / n, time: time / n };
}
