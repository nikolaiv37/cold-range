import { T } from '../data/tuning';
import type { Athlete } from './athlete';
import { clamp, lerp } from './math';

const S = T.shoot;

export function beginStage(a: Athlete, stage: number, lane: number): void {
  const st = a.shoot;
  st.stage = stage; st.standing = stage % 2 === 1; st.lane = lane;
  st.t = 0; st.aimX = S.startAim[0]; st.aimY = S.startAim[1];
  st.swayX = st.swayY = st.recoilX = st.recoilY = 0;
  st.shots = 0; st.down.fill(false); st.clicks = 0; st.bolt = 0;
  st.hold = 0; st.holdUsed = 0; st.heartKick = 0;
  st.lastShot = 0; st.lastInterval = 0; st.steady = false;
  st.queued = 0; st.cause = 'none';
  for (let i = 0; i < st.phases.length; i++) st.phases[i] = a.rng.range(0, Math.PI * 2);
}

/** Overall sway multiplier. Pure, so the HUD and tests can use it. */
export function swayScale(a: Athlete, wind: number, lastStage: boolean): number {
  const st = a.shoot;
  const p = clamp((a.pulse - S.pulseLow) / S.pulseSpan, 0, 1.1);
  let m = S.pulseBase + S.pulseGain * Math.pow(p, S.pulseCurve);
  m *= 1 + S.fatigue * (1 - a.stamina / 100);
  m *= 1 + Math.abs(wind) * S.windSway;
  m *= 1 - a.a(st.standing ? 'standing' : 'prone') * T.attr.shoot;
  m *= 1 + clamp((st.t - S.armsAfter) * S.armsRate, 0, S.armsMax);
  if (st.steady) m *= 1 - S.rhythmBonus;
  if (lastStage) m *= 1 + S.pressure * clamp(0.25 - a.a('composure') * T.attr.composure, 0, 1);
  return m;
}

const targetX = (i: number): number => (i - 2) * S.spacing;
export { targetX };

/** Heartbeat kick from 0 to 1, t seconds after the beat. It builds quickly but visibly, then fades. */
export function heartKick(t: number): number {
  return t < S.heartRise ? Math.sin((t / S.heartRise) * Math.PI * 0.5) : Math.exp(-(t - S.heartRise) * S.heartDecay);
}

/**
 * One step on the mat. Returns 0 nothing, 1 miss, 2 hit.
 * The shot is judged on the sight picture the shooter clicked on, before anything moves again.
 */
export function stepShooting(a: Athlete, dt: number, wind: number, lastStage: boolean): 0 | 1 | 2 {
  const st = a.shoot;
  let result: 0 | 1 | 2 = 0;
  if (st.bolt > 0) st.bolt = Math.max(0, st.bolt - dt);
  if (a.input.fire && st.bolt <= S.clickBuffer) st.queued = S.clickBuffer + dt;
  if (st.queued > 0) {
    st.queued -= dt;
    if (st.bolt <= 0 && st.shots < 5) { st.queued = 0; result = fire(a, wind) ? 2 : 1; }
  }
  moveSight(a, dt, wind, lastStage);
  return result;
}

/** Sway, breathing, heartbeat and aiming. Also runs while the athlete settles on the mat. */
export function moveSight(a: Athlete, dt: number, wind: number, lastStage: boolean): void {
  const st = a.shoot, inp = a.input, pos = st.standing ? 1 : 0;
  st.t += dt;

  // Breath hold: steady at first, then worse than breathing.
  if (inp.hold) { st.holdUsed += dt; st.hold = Math.min(1, st.hold + S.holdBlend * dt); }
  else { st.holdUsed = Math.max(0, st.holdUsed - S.holdRecover * dt); st.hold = Math.max(0, st.hold - S.holdBlend * dt); }
  const over = Math.max(0, st.holdUsed - S.holdTime);
  const holdMul = lerp(1, over > 0 ? Math.min(S.holdPenaltyMax, S.holdSteady + over * S.holdPenalty) : S.holdSteady, st.hold);

  const scale = swayScale(a, wind, lastStage) * holdMul;
  st.swayScale = scale;
  const pulse01 = clamp((a.pulse - S.pulseLow) / S.pulseSpan, 0, 1);
  const holding = inp.hold && over <= 0;
  if (!holding) st.breath += lerp(S.breathHz[0], S.breathHz[1], pulse01) * Math.PI * 2 * dt;

  const t = st.t * Math.PI * 2, ph = st.phases, D = S.drift[pos], F = S.driftHz;
  const dx = Math.sin(t * F[0] + ph[0]!) * 0.6 + Math.sin(t * F[1] + ph[1]!) * 0.5 + Math.sin(t * F[2] + ph[2]!) * 0.25;
  const dy = Math.sin(t * F[0] * 1.13 + ph[3]!) * 0.5 + Math.sin(t * F[1] * 0.91 + ph[4]!) * 0.4 + Math.sin(t * F[2] * 1.07 + ph[5]!) * 0.25;
  const kick = heartKick(a.heart * (60 / a.pulse));
  st.heartKick = kick;
  const kx = (a.beats % 2 === 0 ? 1 : -1) * 0.35;
  const breathAmp = S.breath[pos] * (holding ? 1 - st.hold : 1);
  st.swayX = (dx * D + kick * S.heart[pos] * kx + Math.sin(st.breath * 0.5) * breathAmp * 0.2) * scale;
  st.swayY = (dy * D + kick * S.heart[pos] + Math.sin(st.breath) * breathAmp) * scale;

  const decay = Math.exp(-S.recoilDecay * dt);
  st.recoilX *= decay; st.recoilY *= decay;
  st.aimX = clamp(st.aimX + inp.aimX, -S.aimLimitX, S.aimLimitX);
  st.aimY = clamp(st.aimY + inp.aimY, -S.aimLimitY, S.aimLimitY);
  if (inp.clicks !== 0) st.clicks = clamp(st.clicks + inp.clicks, -S.maxClicks, S.maxClicks);
}

function fire(a: Athlete, wind: number): boolean {
  const st = a.shoot, pos = st.standing ? 1 : 0;
  const x = st.aimX + st.swayX + st.recoilX + wind * S.windDrift + st.clicks * S.click + a.rng.gauss() * S.dispersion;
  const y = st.aimY + st.swayY + st.recoilY + a.rng.gauss() * S.dispersion;
  st.impactX = x; st.impactY = y;
  let hit = false;
  for (let i = 0; i < 5; i++) {
    if (!st.down[i] && Math.hypot(x - targetX(i), y) <= S.radius[pos]) { st.down[i] = true; hit = true; break; }
  }
  st.lastHit = hit;
  explain(a, wind, hit);
  st.shots++;
  const gap = st.t - st.lastShot;
  const ok = gap >= S.rhythmMin && gap <= S.rhythmMax;
  st.steady = st.shots >= 3 && ok && Math.abs(gap - st.lastInterval) <= S.rhythmTolerance;
  st.lastInterval = gap; st.lastShot = st.t;
  st.bolt = S.bolt * (1 - a.a('shootingSpeed') * T.attr.speed);
  st.recoilY += S.recoil[pos]; st.recoilX += S.recoil[pos] * a.rng.range(-0.3, 0.3);
  return hit;
}

/** Finds the one thing that, if it had been right, would have made the shot a hit. */
function explain(a: Athlete, wind: number, hit: boolean): void {
  const st = a.shoot, pos = st.standing ? 1 : 0, r = S.radius[pos];
  if (hit) { st.cause = 'none'; st.causeX = st.causeY = 0; return; }
  // Compare with the nearest target that is still standing.
  let ti = -1;
  for (let i = 0; i < 5; i++) if (!st.down[i] && (ti < 0 || Math.abs(st.impactX - targetX(i)) < Math.abs(st.impactX - targetX(ti)))) ti = i;
  const x = st.impactX - targetX(Math.max(0, ti)), y = st.impactY;
  const windX = wind * S.windDrift + st.clicks * S.click;
  const kick = st.heartKick * S.heart[pos] * st.swayScale;
  st.causeX = x; st.causeY = y;
  if (Math.hypot(x - st.recoilX, y - st.recoilY) <= r && Math.hypot(st.recoilX, st.recoilY) > r * 0.2) st.cause = 'recoil';
  else if (Math.abs(windX) > r * 0.25 && Math.hypot(x - windX, y) <= r) st.cause = 'wind';
  else if (st.holdUsed > S.holdTime) st.cause = 'breath';
  else if (kick > r * 0.35 && Math.hypot(x, y - kick) <= r) st.cause = 'heart';
  else st.cause = 'aim';
}

export const misses = (a: Athlete): number => a.shoot.down.reduce((n, d) => n + (d ? 0 : 1), 0);
