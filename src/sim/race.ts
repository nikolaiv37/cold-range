import { COUNTRIES } from '../data/countries';
import { RIVALS } from '../data/rivals';
import { T, type Difficulty } from '../data/tuning';
import { Brain, PERSONALITIES, POLICIES, STYLES, type Style } from './ai';
import { ATTR_KEYS, Athlete, equalAttributes, type Attributes } from './athlete';
import { Course } from './course';
import { clamp } from './math';
import { hashSeed, Rng } from './rng';
import { beginStage, misses, moveSight, stepShooting } from './shooting';
import { stepBody, stepSkiing } from './skiing';

export type RaceEventType = 'start' | 'shot' | 'stageStart' | 'stageDone' | 'split' | 'crash' | 'overtake' | 'overtaken' | 'penalty' | 'penaltyDone' | 'finish' | 'lap';
export interface RaceEvent { type: RaceEventType; id: number; hit?: boolean; target?: number; value?: number }

export interface RaceOptions {
  seed: number;
  difficulty: Difficulty;
  /** omit for a race with AI athletes only */
  player?: { name: string; country: string; bib?: number; autoRhythm?: boolean };
  field?: number;
  /** same attributes for everyone, for balance tests */
  equal?: number;
  /** athlete index to policy or personality name, for balance tests */
  policies?: Record<number, string>;
}

export interface ResultRow { rank: number; id: number; name: string; country: string; bib: number; misses: number[]; time: number; gap: number; isPlayer: boolean; done: boolean }

export class Race {
  readonly course: Course;
  readonly athletes: Athlete[] = [];
  readonly brains: (Brain | null)[] = [];
  readonly stages = T.race.laps - 1;
  /** nearest athlete in front on the lap, or null */
  readonly ahead: (Athlete | null)[] = [];
  readonly lanes = new Int16Array(T.course.lanes).fill(-1);
  events: RaceEvent[] = [];
  recordEvents = true;
  t = 0; steps = 0; wind = 0;
  /** set to hold the wind still, for the tutorial and tests */
  fixedWind: number | null = null;
  player: Athlete | null = null;
  /** which side of the player each rival was last seen on: 1 in front, -1 behind, 0 not near */
  private readonly side = new Int8Array(T.race.field);
  private gust = 0; private windBase: number; private rng: Rng;
  private order: Athlete[] = [];
  private penaltyOrder: Athlete[] = [];

  constructor(readonly options: RaceOptions, course?: Course) {
    this.course = course ?? new Course();
    this.rng = new Rng(hashSeed(options.seed, 9001));
    this.windBase = this.rng.range(-1, 1) * T.wind.base;
    this.wind = this.windBase;
    const field = options.field ?? T.race.field;
    const pBib = options.player ? clamp((options.player.bib ?? T.race.playerBib) - 1, 0, field - 1) : -1;
    const pool = RIVALS.map((r) => r);
    for (let i = pool.length - 1; i > 0; i--) { const j = this.rng.int(i + 1); const t = pool[i]!; pool[i] = pool[j]!; pool[j] = t; }
    let ri = 0;
    for (let i = 0; i < field; i++) {
      const rng = new Rng(hashSeed(options.seed, i));
      const mine = i === pBib;
      const r = mine ? null : pool[ri++] ?? [`Reserve ${i + 1}`, COUNTRIES[i % COUNTRIES.length]!.code] as [string, string];
      const attr: Attributes = equalAttributes(options.equal ?? T.attr.base);
      if (!mine && options.equal === undefined) {
        const level = T.ai.mean[options.difficulty] + rng.gauss() * T.ai.spread * 0.6;
        for (const k of ATTR_KEYS) attr[k] = clamp(level + rng.gauss() * T.ai.spread, 20, 98);
      }
      const a = new Athlete(i, mine ? options.player!.name : r![0], mine ? options.player!.country : r![1], attr, rng, mine);
      a.startT = i * T.race.interval;
      if (!mine) a.form = 1 + rng.gauss() * T.ai.form;
      a.autoRhythm = mine ? !!options.player!.autoRhythm : false;
      this.athletes.push(a); this.ahead.push(null);
      if (mine) { this.player = a; this.brains.push(null); }
      else {
        const pol = options.policies?.[i];
        const pers = PERSONALITIES[(i + (options.seed % 5)) % PERSONALITIES.length]!;
        const style: Style = pol ? POLICIES[pol] ?? STYLES[pol as keyof typeof STYLES] : STYLES[pers];
        this.brains.push(new Brain(style, pol ?? pers, options.difficulty, a));
      }
    }
  }

  private emit(e: RaceEvent): void { if (this.recordEvents) this.events.push(e); }
  timeOf(a: Athlete): number { return Number.isNaN(a.finishTime) ? Math.max(0, this.t - a.startT) : a.finishTime; }
  get over(): boolean { for (const a of this.athletes) if (a.phase !== 'finished' && a.phase !== 'gone') return false; return true; }

  step(): void {
    const dt = T.sim.dt;
    this.t += dt; this.steps++;
    this.stepWind(dt);
    for (let i = 0; i < this.athletes.length; i++) {
      const a = this.athletes[i]!;
      a.prevS = a.s; a.prevD = a.d; a.prevP = a.penaltyP;
      if (a.phase !== 'gone') this.stepAthlete(a, this.brains[i]!, dt);
      const p = a.input; p.push = false; p.fire = false; p.clicks = 0; p.aimX = 0; p.aimY = 0;
    }
    this.traffic();
  }

  private stepWind(dt: number): void {
    const W = T.wind;
    this.gust += (-this.gust / W.tau) * dt + this.rng.gauss() * W.gust * Math.sqrt((2 * dt) / W.tau);
    this.wind = this.fixedWind ?? clamp(this.windBase + this.gust, -W.max, W.max);
  }

  private stepAthlete(a: Athlete, brain: Brain | null, dt: number): void {
    const c = this.course, C = T.course, L = c.length;
    switch (a.phase) {
      case 'wait':
        if (this.t >= a.startT) { a.phase = 'ski'; a.v = 0.5; a.prevS = a.s; this.emit({ type: 'start', id: a.id }); }
        return;
      case 'ski': {
        brain?.ski(this);
        const before = a.s;
        if (stepSkiing(a, c, dt)) this.crash(a);
        this.checkpoints(a);
        if (before < c.rangeEntryS && a.s >= c.rangeEntryS && a.lap < T.race.laps - 1 && a.stagesDone <= a.lap) this.enterRange(a);
        if (before < c.penaltyS && a.s >= c.penaltyS && a.penaltiesLeft > 0) {
          a.phase = 'penalty'; a.penaltyP = a.prevP = a.s - c.penaltyS; a.d -= C.penaltyD; a.prevD = a.d; a.crashT = 0; a.slip = 0; a.drift = 0;
          this.emit({ type: 'penalty', id: a.id, value: a.penaltiesLeft });
        }
        if (a.s >= L) this.lapLine(a);
        return;
      }
      case 'approach': {
        brain?.ski(this);
        const dist = c.laneS(a.shoot.lane) - a.s;
        a.input.tuck = false;
        const steer = a.input.steer; a.input.steer = 0; a.slip = 0;
        stepSkiing(a, c, dt);
        a.input.steer = steer;
        const cap = Math.sqrt(2 * T.shoot.approachDecel * Math.max(0, dist)) + 0.25;
        if (a.v > cap) a.v = cap;
        const goal = dist < 5 ? C.matD : C.corridorD;
        a.d += clamp(goal - a.d, -3.2 * dt, 3.2 * dt);
        if (dist <= 0.12) { a.s = c.laneS(a.shoot.lane); if (Math.abs(a.d - C.matD) < 0.1) { a.d = C.matD; a.v = 0; a.stagePulse.push(a.pulse); a.phase = 'setup'; a.phaseT = 0; this.emit({ type: 'stageStart', id: a.id, value: a.shoot.stage }); } }
        return;
      }
      case 'setup':
        a.phaseT += dt;
        stepBody(a, dt, 0, false, a.shoot.standing ? 1 : 0);
        {
          const st = a.shoot, left = this.handling(a, T.shoot.setup) - a.phaseT;
          // The sight is live before the first shot, so nobody waits in front of a frozen picture.
          if (left <= T.shoot.sightLead) {
            if (st.t === 0) { st.t = -left; brain?.enterStage(this); }
            brain?.shoot(this, dt); a.input.fire = false;
            moveSight(a, dt, this.wind, st.stage === this.stages - 1);
          }
          if (left <= 0) { a.phase = 'shoot'; a.phaseT = 0; }
        }
        return;
      case 'shoot': {
        a.phaseT += dt;
        stepBody(a, dt, 0, false, a.shoot.standing ? 1 : 0);
        brain?.shoot(this, dt);
        const st = a.shoot, r = stepShooting(a, dt, this.wind, st.stage === this.stages - 1);
        if (r > 0) {
          let target = 0, best = 1e9;
          for (let i = 0; i < 5; i++) { const e = Math.abs((i - 2) * T.shoot.spacing - st.impactX); if (e < best) { best = e; target = i; } }
          this.emit({ type: 'shot', id: a.id, hit: r === 2, target, value: st.shots });
        }
        // Let the last result land before standing up.
        if (st.shots >= 5 && st.bolt <= 0) {
          const m = misses(a);
          a.stageMisses.push(m); a.stageTimes.push(st.t); a.penaltiesLeft = m; a.penaltiesTotal += m;
          a.phase = 'pack'; a.phaseT = 0;
          this.emit({ type: 'stageDone', id: a.id, value: m });
        }
        return;
      }
      case 'pack':
        a.phaseT += dt;
        stepBody(a, dt, 0, false, a.shoot.standing ? 1 : 0);
        if (a.phaseT >= this.handling(a, T.shoot.pack)) { a.phase = 'leave'; a.phaseT = 0; a.v = T.shoot.leaveSpeed; this.lanes[a.shoot.lane] = -1; a.stagesDone++; }
        return;
      case 'leave': {
        brain?.ski(this);
        const steer = a.input.steer; a.input.steer = 0; a.slip = 0;
        const target = a.penaltiesLeft > 0 ? 3.5 : -2;
        stepSkiing(a, c, dt);
        a.input.steer = steer;
        a.d += clamp(target - a.d, -3 * dt, 3 * dt);
        if (a.d > -4.5) a.phase = 'ski';
        return;
      }
      case 'penalty': {
        brain?.ski(this);
        const before = Math.floor(a.penaltyP / C.penaltyLength);
        stepSkiing(a, c, dt);
        if (Math.floor(a.penaltyP / C.penaltyLength) > before) {
          a.penaltiesLeft--;
          this.emit({ type: 'penaltyDone', id: a.id, value: a.penaltiesLeft });
          if (a.penaltiesLeft <= 0) {
            a.phase = 'ski'; a.s = c.penaltyS + (a.penaltyP % C.penaltyLength); a.prevS = a.s; a.d += C.penaltyD; a.prevD = a.d; a.vd = 0;
          }
        }
        return;
      }
      case 'finished':
        a.phaseT += dt;
        a.v = Math.max(0, a.v - T.race.coastDecel * dt);
        a.s += a.v * dt;
        a.d += clamp(5 - a.d, -1.1 * dt, 1.1 * dt);
        a.tucking = false;
        a.stroke = (a.stroke + dt) % 1;
        stepBody(a, dt, 0, false, -1);
        if (a.phaseT > T.race.finishLinger && !a.isPlayer) a.phase = 'gone';
        return;
      case 'gone':
        return;
    }
  }

  private handling(a: Athlete, times: readonly [number, number]): number {
    return times[a.shoot.standing ? 1 : 0] * (1 - a.a('shootingSpeed') * T.attr.speed);
  }

  private crash(a: Athlete): void {
    a.crashT = T.corner.crashTime; a.crashes++; a.slip = 0; a.drift = 0; a.vd = 0; a.rhythm = 0;
    this.emit({ type: 'crash', id: a.id });
  }

  private enterRange(a: Athlete): void {
    // First free lane, starting from the far end like a real range fills up.
    let lane = -1;
    for (let i = this.lanes.length - 1; i >= 0; i--) if (this.lanes[i] === -1) { lane = i; if (i % 2 === (a.id % 2)) break; }
    if (lane < 0) lane = 0;
    this.lanes[lane] = a.id;
    a.crashT = 0;
    beginStage(a, a.stagesDone, lane);
    a.phase = 'approach';
  }

  private checkpoints(a: Athlete): void {
    const seg = this.course.length / T.race.checkpointsPerLap;
    const dist = a.lap * this.course.length + a.s;
    while (a.nextCheckpoint < a.splits.length && dist >= a.nextCheckpoint * seg) {
      const over = (dist - a.nextCheckpoint * seg) / Math.max(1, a.v);
      a.splits[a.nextCheckpoint] = this.t - a.startT - Math.min(over, T.sim.dt);
      a.nextCheckpoint++;
      this.emit({ type: 'split', id: a.id, value: a.nextCheckpoint - 1 });
    }
  }

  private lapLine(a: Athlete): void {
    a.s -= this.course.length; a.prevS -= this.course.length; a.lap++;
    if (a.lap >= T.race.laps) {
      a.finishTime = a.splits[a.splits.length - 1]!;
      a.phase = 'finished'; a.phaseT = 0; a.crashT = 0;
      this.emit({ type: 'finish', id: a.id });
    } else this.emit({ type: 'lap', id: a.id, value: a.lap });
  }

  /** Drafting, collisions and "who is in front", using a list that stays almost sorted. */
  private traffic(): void {
    const L = this.course.length, o = this.order, po = this.penaltyOrder;
    o.length = 0; po.length = 0;
    for (const a of this.athletes) {
      a.drafting = 0;
      if (a.phase === 'ski' || a.phase === 'approach' || a.phase === 'leave' || a.phase === 'finished') o.push(a);
      else if (a.phase === 'penalty') po.push(a);
      this.ahead[a.id] = null;
    }
    for (let i = 1; i < o.length; i++) { const x = o[i]!; let j = i - 1; while (j >= 0 && o[j]!.s > x.s) { o[j + 1] = o[j]!; j--; } o[j + 1] = x; }
    const n = o.length;
    if (this.player) this.passes(this.player);
    for (let i = 0; i < n; i++) {
      const b = o[i]!;
      for (let q = 1; q < n; q++) {
        const f = o[(i + q) % n]!;
        let gap = f.s - b.s; if (gap < 0) gap += L;
        if (gap > T.ai.overtakeRange + 3) break;
        const dd = f.d - b.d;
        if (!this.ahead[b.id] && Math.abs(dd) < 2.2) this.ahead[b.id] = f;
        this.pair(b, f, gap, dd);
      }
    }
    for (const b of po) for (const f of po) {
      if (b === f) continue;
      let gap = (f.penaltyP - b.penaltyP) % T.course.penaltyLength; if (gap < 0) gap += T.course.penaltyLength;
      if (gap < T.ski.bodyLength && (gap > 0 || b.id > f.id) && Math.abs(f.d - b.d) < T.ski.bodyWidth) { b.v = Math.min(b.v, f.v * 0.98); this.separate(b, f, gap, f.d - b.d, true); }
    }
  }

  /** Reports when the player passes somebody on the snow, or is passed. */
  private passes(p: Athlete): void {
    const L = this.course.length, near = p.phase === 'ski';
    for (const o of this.athletes) {
      if (o === p) continue;
      let gap = o.s - p.s; if (gap > L / 2) gap -= L; else if (gap < -L / 2) gap += L;
      if (!near || o.phase !== 'ski' || Math.abs(gap) > 30) { this.side[o.id] = 0; continue; }
      if (Math.abs(gap) < T.race.passGap) continue;
      const now = gap > 0 ? 1 : -1, was = this.side[o.id]!;
      if (was !== 0 && was !== now) this.emit({ type: now < 0 ? 'overtake' : 'overtaken', id: p.id, value: o.id });
      this.side[o.id] = now;
    }
  }

  private pair(b: Athlete, f: Athlete, gap: number, dd: number): void {
    const D = T.draft, S = T.ski, ad = Math.abs(dd);
    const tail = gap - S.bodyLength + D.min;
    if (tail >= D.min * 0.5 && tail < D.max + D.fade && ad < D.width) {
      const shelter = (tail <= D.max ? 1 : 1 - (tail - D.max) / D.fade) * (1 - ad / D.width * 0.6);
      if (shelter > b.drafting) b.drafting = shelter;
    }
    if (gap < S.bodyLength && ad < S.bodyWidth) this.separate(b, f, gap, dd, false);
  }

  private separate(b: Athlete, f: Athlete, gap: number, dd: number, pen: boolean): void {
    const S = T.ski;
    const pl = S.bodyLength - gap, pd = S.bodyWidth - Math.abs(dd);
    if (pd / S.bodyWidth < pl / S.bodyLength) {
      const side = dd !== 0 ? Math.sign(dd) : b.id < f.id ? 1 : -1;
      b.d -= side * pd * 0.5; f.d += side * pd * 0.5;
    } else {
      if (pen) b.penaltyP -= Math.min(pl, 0.1); else b.s -= Math.min(pl, 0.1);
      b.v = Math.min(b.v, Math.max(0.3, f.v));
    }
  }

  /** Rank and gap to the best time at the athlete's last split. */
  standing(a: Athlete): { rank: number; gap: number; of: number; checkpoint: number } {
    const cp = a.nextCheckpoint - 1, mine = a.splits[cp]!;
    let rank = 1, best = mine, of = 1;
    for (const o of this.athletes) {
      if (o === a) continue;
      const t = o.splits[cp]!;
      if (Number.isNaN(t)) continue;
      of++;
      if (t < mine) rank++;
      if (t < best) best = t;
    }
    return { rank, gap: mine - best, of, checkpoint: cp };
  }

  results(): ResultRow[] {
    const rows = this.athletes.map((a): ResultRow => ({ rank: 0, id: a.id, name: a.name, country: a.country, bib: a.bib, misses: a.stageMisses.slice(), time: a.finishTime, gap: 0, isPlayer: a.isPlayer, done: !Number.isNaN(a.finishTime) }));
    rows.sort((p, q) => (p.done && q.done ? p.time - q.time || p.id - q.id : p.done ? -1 : q.done ? 1 : p.id - q.id));
    const best = rows[0]?.time ?? 0;
    rows.forEach((r, i) => { r.rank = i + 1; r.gap = r.time - best; });
    return rows;
  }

  run(seconds: number): void { const n = Math.round(seconds / T.sim.dt); for (let i = 0; i < n; i++) this.step(); }
  runToEnd(maxSeconds = 1500): void { while (!this.over && this.t < maxSeconds) this.step(); }

  /** Development and tutorial helper: put an athlete anywhere on the course. */
  teleport(a: Athlete, lap: number, s: number, v = 6): void {
    if (a.shoot.lane >= 0 && this.lanes[a.shoot.lane] === a.id) this.lanes[a.shoot.lane] = -1;
    a.phase = 'ski'; a.lap = lap; a.s = a.prevS = s; a.d = a.prevD = 0; a.v = v; a.vd = 0; a.crashT = 0; a.slip = 0; a.drift = 0;
    a.penaltiesLeft = 0; a.stagesDone = lap;
    while (a.stageMisses.length < lap) a.stageMisses.push(0);
    a.stageMisses.length = lap;
    const seg = this.course.length / T.race.checkpointsPerLap;
    a.nextCheckpoint = Math.floor((lap * this.course.length + s) / seg) + 1;
  }
}
