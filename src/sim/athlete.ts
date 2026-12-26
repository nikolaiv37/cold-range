import { T } from '../data/tuning';
import { Rng } from './rng';

export interface Attributes {
  climbing: number; flat: number; descending: number; endurance: number; sprint: number;
  prone: number; standing: number; shootingSpeed: number; recovery: number; composure: number;
}
export const ATTR_KEYS: (keyof Attributes)[] = ['climbing', 'flat', 'descending', 'endurance', 'sprint', 'prone', 'standing', 'shootingSpeed', 'recovery', 'composure'];
export const equalAttributes = (v: number): Attributes => ({ climbing: v, flat: v, descending: v, endurance: v, sprint: v, prone: v, standing: v, shootingSpeed: v, recovery: v, composure: v });

export type Phase = 'wait' | 'ski' | 'approach' | 'setup' | 'shoot' | 'pack' | 'leave' | 'penalty' | 'finished' | 'gone';
export type Technique = 'offset' | 'oneSkate' | 'twoSkate' | 'tuck';

/** The only way to influence an athlete. Players and AI fill in the same structure. */
export interface Controls {
  effort: number; steer: number; push: boolean; tuck: boolean; brake: boolean;
  /** sight movement in mm since the last step */
  aimX: number; aimY: number;
  fire: boolean; hold: boolean; clicks: number;
}

export interface ShootState {
  stage: number; standing: boolean; lane: number;
  t: number; aimX: number; aimY: number; swayX: number; swayY: number;
  recoilX: number; recoilY: number; swayScale: number;
  shots: number; down: boolean[]; clicks: number; bolt: number;
  hold: number; holdUsed: number; breath: number; heartKick: number;
  lastShot: number; lastInterval: number; steady: boolean;
  phases: Float64Array; impactX: number; impactY: number; lastHit: boolean;
  /** seconds a remembered click still waits for the bolt */
  queued: number;
  /** what turned the last shot into a miss */
  cause: MissCause; causeX: number; causeY: number;
}
export type MissCause = 'none' | 'wind' | 'recoil' | 'heart' | 'breath' | 'aim';

export class Athlete {
  phase: Phase = 'wait';
  startT = 0; lap = 0; s = 0; d = 0; v = 0; vd = 0;
  drift = 0; slip = 0; crashT = 0;
  effort = 1; technique: Technique = 'oneSkate'; stroke = 0; strokeCount = 0; beatPressed = false; rhythm = 0.4; lastPushScore = -1;
  stamina = 100; reserve = 100; pulse: number = T.pulse.start; heart = 0; beats = 0;
  drafting = 0; tucking = false; braking = false; powder = false;
  phaseT = 0; penaltiesLeft = 0; penaltyP = 0; penaltiesTotal = 0; stagesDone = 0;
  stageMisses: number[] = []; stageTimes: number[] = []; stagePulse: number[] = [];
  splits: Float64Array; nextCheckpoint = 1; finishTime = NaN; crashes = 0; maxSpeed = 0;
  autoRhythm = false;
  /** day form: power multiplier, always 1 for the player */
  form = 1;
  readonly input: Controls = { effort: 1, steer: 0, push: false, tuck: false, brake: false, aimX: 0, aimY: 0, fire: false, hold: false, clicks: 0 };
  readonly shoot: ShootState = {
    stage: 0, standing: false, lane: -1, t: 0, aimX: 0, aimY: 0, swayX: 0, swayY: 0, recoilX: 0, recoilY: 0, swayScale: 1,
    shots: 0, down: [false, false, false, false, false], clicks: 0, bolt: 0, hold: 0, holdUsed: 0, breath: 0, heartKick: 0,
    lastShot: 0, lastInterval: 0, steady: false, phases: new Float64Array(6), impactX: 0, impactY: 0, lastHit: false, queued: 0, cause: 'none', causeX: 0, causeY: 0,
  };
  /** previous step, for render interpolation */
  prevS = 0; prevD = 0; prevP = 0;

  constructor(readonly id: number, readonly name: string, readonly country: string, readonly attr: Attributes, readonly rng: Rng, readonly isPlayer: boolean) {
    this.splits = new Float64Array(T.race.laps * T.race.checkpointsPerLap + 1).fill(NaN);
    this.splits[0] = 0;
  }
  get bib(): number { return this.id + 1; }
  /** Attribute as a signed difference from the neutral value. */
  a(k: keyof Attributes): number { return this.attr[k] - T.attr.base; }
}
