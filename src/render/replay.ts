import { T } from '../data/tuning';
import type { Athlete, Phase, Technique } from '../sim/athlete';
import type { Race } from '../sim/race';
import { clamp } from '../sim/math';

const PHASES: Phase[] = ['wait', 'ski', 'approach', 'setup', 'shoot', 'pack', 'leave', 'penalty', 'finished', 'gone'];
const TECH: Technique[] = ['offset', 'oneSkate', 'twoSkate', 'tuck'];
const NUM = ['s', 'd', 'v', 'penaltyP', 'stroke', 'strokeCount', 'heart', 'pulse', 'effort', 'phaseT', 'crashT', 'drift', 'lap'] as const;
const W = NUM.length + 4, STEPS = Math.ceil((T.feel.replayBefore + T.feel.replayAfter + T.feel.celebrate + 2) / T.sim.dt);

/**
 * Remembers the last seconds of a race and plays them back on stand-in athletes.
 * The real race is never touched, so watching a replay cannot change a result.
 */
export class Replay {
  private data = new Float64Array(0); private time = new Float64Array(STEPS); private head = 0; private count = 0; private n = 0;
  private ghost: Race | null = null; private at = 0; private from = 0; private to = 0; private line = 0;

  start(race: Race): void { this.n = race.athletes.length; const size = STEPS * this.n * W; if (this.data.length !== size) this.data = new Float64Array(size); this.head = this.count = 0; this.ghost = null; }
  record(race: Race): void {
    const h = this.head, D = this.data; this.time[h] = race.t;
    for (let i = 0; i < this.n; i++) {
      const a = race.athletes[i]!; let o = (h * this.n + i) * W;
      for (const k of NUM) D[o++] = a[k];
      D[o++] = PHASES.indexOf(a.phase); D[o++] = TECH.indexOf(a.technique); D[o++] = a.tucking ? 1 : 0; D[o] = a.braking ? 1 : 0;
    }
    this.head = (h + 1) % STEPS; this.count = Math.min(STEPS, this.count + 1);
  }
  /** Prepares the seconds around race time `line`. Returns false when they were not recorded. */
  open(race: Race, line: number): boolean {
    if (this.count < 30) return false;
    const oldest = this.time[(this.head - this.count + STEPS) % STEPS]!, newest = this.time[(this.head - 1 + STEPS) % STEPS]!;
    this.line = line; this.from = Math.max(oldest, line - T.feel.replayBefore); this.to = Math.min(newest, line + T.feel.replayAfter); if (this.to - this.from < 0.5) return false;
    const athletes = race.athletes.map((a) => Object.assign(Object.create(a) as Athlete, { prevS: a.s })), g = Object.create(race) as Race;
    Object.defineProperty(g, 'athletes', { value: athletes }); Object.defineProperty(g, 'player', { value: race.player ? athletes[race.player.id] : null, writable: true });
    this.ghost = g; this.at = this.from; this.seek(); return true;
  }
  stop(): void { this.ghost = null; }
  get race(): Race | null { return this.ghost; }
  /** Moves on by dt of real time, slower near the line. Returns the race seconds that passed, or -1 at the end. */
  play(dt: number): number {
    const F = T.feel, near = Math.abs(this.at - this.line) < F.replaySlowNear, d = dt * (near ? F.replaySlow : F.replayRate);
    this.at += d; if (this.at >= this.to) { this.ghost = null; return -1; } this.seek(); return d;
  }
  private seek(): void {
    // Steps are evenly spaced in time, so the slot can be computed.
    const first = (this.head - this.count + STEPS) % STEPS, f = clamp((this.at - this.time[first]!) / T.sim.dt, 0, this.count - 2), i = Math.floor(f), u = f - i;
    const p = ((first + i) % STEPS) * this.n * W, q = ((first + i + 1) % STEPS) * this.n * W, D = this.data, g = this.ghost!;
    g.t = this.at;
    for (let j = 0; j < this.n; j++) {
      const a = g.athletes[j]!, x = p + j * W, y = q + j * W;
      for (let k = 0; k < NUM.length; k++) { const m = D[x + k]!, n = D[y + k]!, wrap = NUM[k] === 's' ? Math.abs(n - m) > 50 : NUM[k] === 'stroke' || NUM[k] === 'heart' ? n < m : NUM[k] === 'strokeCount'; (a as unknown as Record<string, number>)[NUM[k]!] = wrap ? (u < 0.5 ? m : n) : m + (n - m) * u; }
      a.prevS = a.s; a.prevD = a.d; a.prevP = a.penaltyP; const o = (u < 0.5 ? x : y) + NUM.length; a.phase = PHASES[D[o]!]!; a.technique = TECH[D[o + 1]!]!; a.tucking = D[o + 2] === 1; a.braking = D[o + 3] === 1;
    }
  }
}
