import { T, type Difficulty } from '../data/tuning';
import type { Athlete } from './athlete';
import type { Race } from './race';
import { clamp } from './math';
import { swayScale, targetX } from './shooting';

/** A style changes decisions only. Physics, stamina and shooting stay the same for everyone. */
export interface Style {
  climb: number; flat: number;
  /** positive spends stamina early, negative saves it for the end */
  early: number;
  easeOff: number; easeTo: number;
  draft: number; risk: number;
  /** multiplies how centred the sight must look before shooting */
  shotCare: number; settle: number; finalKick: number;
  /** ignore the stamina plan completely */
  stubborn?: boolean;
}
export const STYLES = {
  'front-runner': { climb: 2.25, flat: 1.95, early: 4, easeOff: 55, easeTo: 1, draft: 0.2, risk: 0.98, shotCare: 1.02, settle: 0.6, finalKick: 170 },
  patient: { climb: 2.3, flat: 2, early: -1, easeOff: 75, easeTo: 1, draft: 0.8, risk: 0.96, shotCare: 0.96, settle: 0.6, finalKick: 220 },
  finisher: { climb: 2.3, flat: 2, early: -2, easeOff: 55, easeTo: 1, draft: 0.9, risk: 0.97, shotCare: 1.02, settle: 0.55, finalKick: 330 },
  gambler: { climb: 2.3, flat: 1.85, early: 3, easeOff: 35, easeTo: 2, draft: 0.4, risk: 1.01, shotCare: 1.75, settle: 0.45, finalKick: 240 },
  metronome: { climb: 2.2, flat: 2.1, early: 1, easeOff: 65, easeTo: 1, draft: 0.5, risk: 0.96, shotCare: 1, settle: 0.55, finalKick: 170 },
} satisfies Record<string, Style>;
export type Personality = keyof typeof STYLES;
export const PERSONALITIES = Object.keys(STYLES) as Personality[];

/** Test policies used by the balance suite. */
export const POLICIES: Record<string, Style> = {
  attackAlways: { climb: 3, flat: 3, early: 0, easeOff: 0, easeTo: 3, draft: 0.2, risk: 1, shotCare: 1, settle: 0.65, finalKick: 0, stubborn: true },
  pushAlways: { climb: 2, flat: 2, early: 0, easeOff: 0, easeTo: 2, draft: 0.5, risk: 0.96, shotCare: 1, settle: 0.65, finalKick: 0, stubborn: true },
  smart: { climb: 2.3, flat: 1.8, early: 0, easeOff: 70, easeTo: 1, draft: 0.7, risk: 0.96, shotCare: 1, settle: 0.65, finalKick: 220 },
  crawlToRange: { climb: 2.3, flat: 1.8, early: 0, easeOff: 330, easeTo: 0, draft: 0.7, risk: 0.96, shotCare: 1, settle: 0.65, finalKick: 220 },
};

const LAG = 16; // samples of sight history: enough for the slowest reaction at 60 Hz

export class Brain {
  private next = 0;
  private lineBias: number;
  private targetD = 0;
  private hx = new Float64Array(LAG); private hy = new Float64Array(LAG); private hi = 0;
  private armed = -1; private wait = 0; private aimed = 0; private clicksLeft = 0; private windRead = 0; private nerve = 1;
  private cornerLap = -1; private cornerRisk = 1;
  private noiseX = 0; private noiseY = 0;
  constructor(readonly style: Style, readonly personality: string, readonly difficulty: Difficulty, private a: Athlete) {
    this.lineBias = a.rng.range(-1, 1);
    a.rhythm = T.ai.rhythm[difficulty];
  }

  ski(race: Race): void {
    const a = this.a, c = race.course, inp = a.input, st = this.style;
    const s = a.s, L = c.length;
    a.rhythm += (T.ai.rhythm[this.difficulty] - a.rhythm) * 0.02;
    if (race.t >= this.next) {
      this.next = race.t + T.ai.think * a.rng.range(0.8, 1.2);
      const slope = c.at(c.slope, s + 4);
      const done = (a.lap + clamp(s / L, 0, 1)) / T.race.laps;
      let want = slope > 0.025 ? st.climb : slope < T.ski.tuckSlope ? 0 : st.flat;
      if (!st.stubborn) {
        // Compare stamina with a plan that ends the race almost empty.
        const plan = 100 - T.ai.planSpend * done - st.early * Math.sin(Math.PI * done);
        const err = a.stamina - plan;
        want += clamp(err / 7, -1.3, 0.9);
        const left = (T.race.laps - a.lap) * L - s;
        if (left < st.finalKick && a.stamina > 5) want = 3;
        if (want > 2.5 && a.reserve < 12 && left > 120) want = 2;
        const toRange = a.lap < T.race.laps - 1 ? c.rangeEntryS - s : 1e9;
        const ease = st.easeOff * (this.difficulty === 'easy' ? 0.7 : 1);
        if (a.phase === 'approach' || (toRange > -5 && toRange < ease)) want = Math.min(want, st.easeTo);
        if (a.rng.next() < T.ai.mistake[this.difficulty]) want += a.rng.next() < 0.5 ? -1 : 1;
      }
      // A fractional wish becomes a mix of the two nearest levels.
      const base = Math.floor(want);
      inp.effort = clamp(base + (a.rng.next() < want - base ? 1 : 0), 0, 3);
    }

    // Descents and corners.
    if (this.cornerLap !== a.lap) { this.cornerLap = a.lap; this.cornerRisk = 1 + a.rng.gauss() * T.ai.cornerError * (1.4 - a.attr.descending / 100); }
    const risk = st.risk * this.cornerRisk * (1 + a.a('descending') * 0.001);
    const safe = c.at(c.safe, s + 2) * risk;
    const slopeNow = c.at(c.slope, s);
    const down = a.phase === 'ski' && slopeNow < T.ski.tuckSlope && a.v > 5.5;
    inp.tuck = down && a.v < safe - 0.4;
    inp.brake = a.phase === 'ski' && a.v > safe + 0.25;

    // Line: inside of the corner ahead, then react to traffic.
    if (a.phase === 'ski') {
      const half = c.at(c.half, s) - 0.9;
      const k = c.at(c.k, s + T.ai.lookAhead);
      let d = clamp(k * 70, -1, 1) * Math.min(half, 2.6) * 0.85 + this.lineBias * 0.5;
      const front = race.ahead[a.id]!;
      if (front) {
        let gap = front.s - s; if (gap < 0) gap += L;
        if (gap < T.ai.overtakeRange && Math.abs(front.d - a.d) < 1.5) {
          const closing = a.v - front.v;
          if (front.crashT > 0 || closing > 0.25 || gap < T.ski.bodyLength + 0.4) {
            const right = half - front.d, left = half + front.d;
            const side = Math.abs(a.d - front.d) > 0.35 ? Math.sign(a.d - front.d) : right > left ? 1 : -1;
            const room = side > 0 ? right : left;
            d = front.d + (room > 1.2 ? side : -side) * 1.4;
          } else if (st.draft > 0.45 && slopeNow < 0.03) d = front.d;
        }
      }
      this.targetD = clamp(d, -half, half);
      inp.steer = clamp((this.targetD - a.d) * 1.3, -1, 1);
    } else inp.steer = clamp((this.lineBias * 0.9 - a.d) * 1.2, -1, 1);
  }

  enterStage(race: Race): void {
    const a = this.a;
    this.armed = -1; this.wait = a.rng.range(0.5, 1.0); this.aimed = 0; this.hi = 0;
    this.hx.fill(1e6); this.hy.fill(1e6);
    const skill = clamp((a.shoot.standing ? a.attr.standing : a.attr.prone) / 100, 0, 1);
    this.windRead = a.rng.gauss() * T.ai.windError * (1.15 - skill);
    this.clicksLeft = Math.round((-race.wind * T.shoot.windDrift) / T.shoot.click + this.windRead);
    // Now and then nerves make an athlete rush the shot.
    const pressure = a.shoot.stage === race.stages - 1 ? 1.6 : 1;
    this.nerve = a.rng.next() < 0.16 * pressure * (1.3 - a.attr.composure / 100) ? 1.45 : 1;
  }

  shoot(race: Race, dt: number): void {
    const a = this.a, st = a.shoot, inp = a.input, A = T.ai;
    inp.fire = false; inp.clicks = 0; inp.hold = false;
    if (this.clicksLeft !== 0) { inp.clicks = this.clicksLeft; this.clicksLeft = 0; }
    let ti = 0;
    while (ti < 4 && (st.down[ti] || ti < st.shots)) ti++;
    if (st.shots >= 5) { inp.aimX = inp.aimY = 0; return; }
    ti = Math.max(ti, st.shots);

    // The athlete reacts to what the sight showed a moment ago.
    const lag = Math.round(A.aimLag / dt);
    this.hx[this.hi % LAG] = st.aimX + st.swayX + st.recoilX;
    this.hy[this.hi % LAG] = st.aimY + st.swayY + st.recoilY;
    const old = this.hi >= lag ? (this.hi - lag) % LAG : 0;
    this.hi++;
    // Reading error: a slowly wandering mistake that grows when the sight shakes.
    const pos = st.standing ? 1 : 0, keep = dt / A.eyeTau, kickN = Math.sqrt(2 * keep);
    this.noiseX += -this.noiseX * keep + a.rng.gauss() * kickN;
    this.noiseY += -this.noiseY * keep + a.rng.gauss() * kickN;
    const eye = A.eye[pos] * swayScale(a, race.wind, st.stage === race.stages - 1);
    const ex = targetX(ti) - this.hx[old]! + this.noiseX * eye, ey = -this.hy[old]! + this.noiseY * eye;
    const r = T.shoot.radius[pos];
    if (Math.abs(ex) > 1e5) { inp.aimX = inp.aimY = 0; return; }
    const lim = A.aimSpeed * dt;
    inp.aimX = clamp((ex * A.aimGain) * dt, -lim, lim);
    inp.aimY = clamp((ey * A.aimGain) * dt, -lim, lim);

    const err = Math.hypot(ex, ey);
    if (st.bolt > 0) { this.wait = this.style.settle * a.rng.range(0.7, 1.4) * (1 - a.a('shootingSpeed') * T.attr.speed); this.aimed = 0; this.armed = -1; return; }
    if (this.wait > 0) { this.wait -= dt; return; }
    this.aimed += dt;
    // Close to the shot the breath is held, exactly like the player can.
    inp.hold = err < r * 3 && st.holdUsed < T.shoot.holdTime * 0.9;
    if (this.armed >= 0) { this.armed -= dt; if (this.armed < 0) { inp.fire = true; this.aimed = 0; } return; }
    // In strong or changed wind the athlete reads the flag again.
    const need = -race.wind * T.shoot.windDrift / T.shoot.click + this.windRead;
    if (Math.abs(need - st.clicks) > 1.2) inp.clicks = Math.sign(need - st.clicks);
    const windy = Math.abs(race.wind) > A.strongWind ? 0.85 : 1;
    const enough = (A.fireAt[pos] * windy + this.aimed * A.patience) * this.style.shotCare * this.nerve;
    if (this.aimed > A.minAim && err < r * Math.min(enough, A.fireLimit)) this.armed = A.trigger;
  }
}
