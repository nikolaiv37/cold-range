import { T } from '../data/tuning';
import type { Athlete, Technique } from './athlete';
import type { Course } from './course';
import { clamp, smooth } from './math';

const S = T.ski;

export function pickTechnique(slope: number, v: number, tuck: boolean): Technique {
  if (tuck) return 'tuck';
  if (slope > S.offsetSlope) return 'offset';
  if (v > S.twoSkateSpeed) return 'twoSkate';
  return 'oneSkate';
}

/** Pulse, energy and rhythm. Runs in every phase. */
export function stepBody(a: Athlete, dt: number, slope: number, working: boolean, rangePose: number): void {
  const e = a.effort, P = T.pulse;
  let target: number;
  if (rangePose >= 0) target = P.range[rangePose === 1 ? 1 : 0];
  else if (!working) target = P.target[0];
  else target = P.target[e]! + Math.max(0, slope) * P.slope + (a.tucking ? P.tuck : 0);
  target += P.fatigue * (1 - a.stamina / 100);
  const tau = target > a.pulse ? P.tauUp : P.tauDown * (1 - a.a('recovery') * T.attr.recovery);
  a.pulse = clamp(a.pulse + (target - a.pulse) * (dt / tau), P.min, P.max);
  a.heart += (a.pulse / 60) * dt;
  if (a.heart >= 1) { a.heart -= 1; a.beats++; }

  const E = T.energy;
  const lvl = working && !a.tucking ? e : 0;
  let drain = E.drain[lvl]!;
  if (drain > 0) {
    drain *= 1 + Math.max(0, slope) * E.climbDrain;
    if (lvl === 3 && a.reserve <= 0) drain += E.noReserveDrain;
    drain *= 1 - a.a('endurance') * T.attr.endurance;
  }
  a.stamina = clamp(a.stamina - drain * dt, 0, 100);
  if (lvl === 3) a.reserve = Math.max(0, a.reserve - E.reserveUse * (1 - a.a('sprint') * T.attr.sprint) * dt);
  else a.reserve = Math.min(100, a.reserve + E.reserveRefill[lvl]! * (1 + a.a('recovery') * T.attr.recovery) * dt);
}

/** Judges timed pushes. Score is kept in lastPushScore for the HUD: 1 perfect, 0 missed. */
function stepRhythm(a: Athlete, dt: number): void {
  const period = S.period[a.technique], R = T.rhythm;
  const before = a.stroke;
  a.stroke += dt / period;
  if (a.input.push && !a.autoRhythm && a.technique !== 'tuck') {
    const off = Math.min(before, 1 - before) * period;
    const score = off <= R.perfect ? 1 : off >= R.window ? 0 : 1 - (off - R.perfect) / (R.window - R.perfect) * 0.6;
    // A nervous double tap on a beat that was already hit is ignored, not punished.
    if (!(a.beatPressed && score > 0)) {
      a.rhythm += (score - a.rhythm) * R.gain;
      a.lastPushScore = score;
      a.beatPressed = true;
    }
  }
  if (a.stroke >= 1) { a.stroke -= 1; a.strokeCount++; }
  // Halfway between beats the window for the last beat is closed.
  if (before < 0.5 && a.stroke >= 0.5) {
    if (a.autoRhythm) a.rhythm += (R.assistQuality - a.rhythm) * R.gain;
    else if (!a.beatPressed && a.technique !== 'tuck') a.rhythm *= R.missDecay;
    a.beatPressed = false;
  }
}

export function availablePower(a: Athlete, slope: number): number {
  let p: number = S.power[a.effort]!;
  if (a.effort === 3 && a.reserve <= 0) p = S.attackNoReserve;
  const climb = smooth(0, S.offsetSlope, slope);
  p *= 1 + (a.a('flat') * (1 - climb) + a.a('climbing') * climb) * T.attr.power;
  p *= a.form;
  const E = T.energy;
  if (a.stamina < E.collapseAt) p *= E.collapsePower + (1 - E.collapsePower) * (a.stamina / E.collapseAt);
  return p * (1 + T.rhythm.bonus * a.rhythm);
}

/** Forward acceleration from the force balance. */
export function skiAcceleration(a: Athlete, slope: number): number {
  const tech = S.technique[a.technique];
  const fade = 1 - smooth(S.fadeSpeed[0], S.fadeSpeed[1], a.v);
  const prop = Math.min(S.maxForce, (availablePower(a, slope) * tech * fade) / Math.max(S.minPowerSpeed, a.v));
  const area = a.tucking ? S.tuckDragArea : S.dragArea;
  const drag = 0.5 * S.airDensity * area * (1 - a.drafting * T.draft.cut) * a.v * a.v;
  const cos = 1 / Math.sqrt(1 + slope * slope);
  let resist = S.mass * S.gravity * (slope * cos + S.friction * cos) + drag;
  if (a.braking) resist += S.brakeForce;
  if (a.powder) resist += S.powderForce;
  return (prop - resist) / S.mass;
}

/** One step of skiing on the main lap or the penalty loop. Returns true when the athlete falls. */
export function stepSkiing(a: Athlete, course: Course, dt: number): boolean {
  const pen = a.phase === 'penalty';
  const slope = pen ? 0 : course.at(course.slope, a.s);
  const half = pen ? T.course.penaltyHalfWidth : course.at(course.half, a.s);
  const k0 = pen ? 0 : course.at(course.k, a.s);
  const k = k0 / Math.max(0.3, 1 - a.d * k0);

  if (a.crashT > 0) {
    a.crashT -= dt;
    a.v = Math.max(0, a.v - T.corner.crashSlide * dt);
    a.tucking = false;
    stepBody(a, dt, slope, false, -1);
    a.s += (a.v * dt);
    if (a.crashT <= 0) { a.v = T.corner.crashExit; a.slip = 0; a.drift = 0; a.vd = 0; }
    return false;
  }

  a.effort = clamp(Math.round(a.input.effort), 0, 3);
  a.tucking = a.input.tuck && a.v > 3;
  a.braking = a.input.brake && a.v > 1.5;
  a.technique = pickTechnique(slope, a.v, a.tucking);
  stepRhythm(a, dt);
  stepBody(a, dt, slope, true, -1);

  a.powder = Math.abs(a.d) > half;
  a.v = Math.max(0.3, a.v + skiAcceleration(a, slope) * dt);

  // Cornering: the skis hold a limited sideways force.
  const C = T.corner;
  let fell = false;
  const grip = C.grip * (1 + a.a('descending') * T.attr.descend);
  if (pen) {
    a.v = Math.min(a.v, Math.sqrt(grip * course.penaltyR));
  } else {
    const excess = a.v * a.v * Math.abs(k) - grip;
    if (excess > 0) {
      a.drift += excess * C.driftGain * dt;
      a.v -= excess * C.scrub * dt;
      a.slip += (excess / grip) * C.slipRate * dt;
    } else {
      a.drift = Math.max(0, a.drift - a.drift * C.driftDecay * dt);
      a.slip = Math.max(0, a.slip - C.slipRecover * dt);
    }
    if (a.slip >= 1 || (a.drift > 0.8 && Math.abs(a.d) > half + C.crashEdge)) fell = true;
  }

  const want = a.input.steer * S.steerSpeed * clamp(a.v / 3, 0.25, 1);
  a.vd += (want - a.vd) * Math.min(1, S.steerResponse * dt);
  a.d += (a.vd - Math.sign(k) * a.drift) * dt;
  const lim = half + (pen ? 0 : 2.4);
  if (a.d > lim || a.d < -lim) { a.d = clamp(a.d, -lim, lim); a.vd = 0; }
  const ds = (a.v * dt) / Math.max(0.3, 1 - a.d * k0);
  if (pen) a.penaltyP += ds; else a.s += ds;
  if (a.v > a.maxSpeed) a.maxSpeed = a.v;
  return fell;
}
