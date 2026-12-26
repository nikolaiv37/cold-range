import { T } from '../data/tuning';
import { clamp, smooth } from './math';

export interface CoursePoint {
  x: number; y: number; z: number;
  /** unit tangent in the ground plane */
  tx: number; tz: number;
  slope: number;
}

/** Plan-view control points (x east, z south). The stadium straight runs along +x at z = 0. */
const PLAN: [number, number][] = [
  [0, 0], [45, 0], [84, 8], [111, 34], [116, 70], [94, 99], [57, 103], [20, 91], [-18, 95], [-54, 114],
  [-92, 124], [-126, 128], [-142, 121], [-144, 104], [-136, 78], [-142, 50], [-146, 24], [-130, 4], [-100, 0], [-45, 0],
];
/** Elevation knots: metres along the lap, height in metres. */
const PROFILE: [number, number][] = [
  [0, 0], [62, 0], [110, 2.2], [160, 6.0], [205, 8.6], [255, 13.0], [292, 14.8], [325, 14.6], [385, 8.0], [440, 2.0],
  [474, 0.2], [520, 1.0], [565, 1.2], [612, 0], [750, 0],
];

function profileAt(s: number): number {
  let i = 0;
  while (i < PROFILE.length - 2 && s > PROFILE[i + 1]![0]) i++;
  const p1 = PROFILE[i]!, p2 = PROFILE[i + 1]!;
  const h = p2[0] - p1[0];
  const slopeAt = (j: number): number => {
    if (j <= 0 || j >= PROFILE.length - 1) return 0;
    const a = PROFILE[j - 1]!, b = PROFILE[j]!, c = PROFILE[j + 1]!;
    const l = (b[1] - a[1]) / (b[0] - a[0]), r = (c[1] - b[1]) / (c[0] - b[0]);
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r);
  };
  const t = clamp((s - p1[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * h * slopeAt(i) + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * h * slopeAt(i + 1);
}

/** A closed lap sampled once per metre, plus the penalty oval. */
export class Course {
  readonly length = T.course.length;
  readonly n = T.course.length;
  readonly x: Float64Array; readonly y: Float64Array; readonly z: Float64Array;
  readonly tx: Float64Array; readonly tz: Float64Array;
  readonly k: Float64Array; readonly slope: Float64Array; readonly safe: Float64Array; readonly half: Float64Array;
  readonly rangeEntryS = T.course.length - T.course.rangeEntry;
  readonly penaltyS = T.course.length - T.course.penaltyEntry;
  readonly penaltyR = (T.course.penaltyLength - 2 * T.course.penaltyStraight) / (2 * Math.PI);

  constructor() {
    const n = this.n;
    const mk = (): Float64Array => new Float64Array(n);
    this.x = mk(); this.y = mk(); this.z = mk(); this.tx = mk(); this.tz = mk();
    this.k = mk(); this.slope = mk(); this.safe = mk(); this.half = mk();
    const measure = (scale: number): [number, number][] => {
      const pts: [number, number][] = [];
      const m = PLAN.length, sub = 60;
      for (let i = 0; i < m; i++) {
        const a = PLAN[(i + m - 1) % m]!, b = PLAN[i]!, c = PLAN[(i + 1) % m]!, d = PLAN[(i + 2) % m]!;
        for (let j = 0; j < sub; j++) {
          const t = j / sub, t2 = t * t, t3 = t2 * t;
          const f = (q: 0 | 1): number => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3);
          pts.push([f(0) * scale, f(1) * scale]);
        }
      }
      return pts;
    };
    const total = (p: [number, number][]): number => p.reduce((acc, q, i) => { const r = p[(i + 1) % p.length]!; return acc + Math.hypot(r[0] - q[0], r[1] - q[1]); }, 0);
    const pts = measure(this.length / total(measure(1)));
    let seg = 0, acc = 0;
    const segLen = (i: number): number => { const a = pts[i % pts.length]!, b = pts[(i + 1) % pts.length]!; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
    for (let i = 0; i < n; i++) {
      while (acc + segLen(seg) < i && seg < pts.length - 1) acc += segLen(seg++);
      const t = (i - acc) / segLen(seg);
      const a = pts[seg]!, b = pts[(seg + 1) % pts.length]!;
      this.x[i] = a[0] + (b[0] - a[0]) * t;
      this.z[i] = a[1] + (b[1] - a[1]) * t;
      this.y[i] = profileAt(i);
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = this.x[b]! - this.x[a]!, dz = this.z[b]! - this.z[a]!, l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
      this.slope[i] = (this.y[b]! - this.y[a]!) / 2;
      const fromLine = i < n / 2 ? i / 1 : i - n;
      const inS = smooth(-T.course.stadiumBefore - T.course.widthBlend, -T.course.stadiumBefore, fromLine) * (1 - smooth(T.course.stadiumAfter, T.course.stadiumAfter + T.course.widthBlend, fromLine));
      this.half[i] = T.course.halfWidth + (T.course.stadiumHalfWidth - T.course.halfWidth) * inS;
    }
    const raw = mk();
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      raw[i] = (this.tx[a]! * this.tz[b]! - this.tz[a]! * this.tx[b]!) / 2;
    }
    const w = 5;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = -w; j <= w; j++) sum += raw[(i + j + n) % n]!;
      this.k[i] = sum / (2 * w + 1);
    }
    // Highest speed that still allows slowing down for every corner ahead.
    for (let i = 0; i < n; i++) this.safe[i] = Math.min(40, Math.sqrt(T.corner.grip / Math.max(1e-4, Math.abs(this.k[i]!))));
    for (let p = 0; p < 2; p++) for (let i = n - 1; i >= 0; i--) {
      const next = this.safe[(i + 1) % n]!;
      this.safe[i] = Math.min(this.safe[i]!, Math.sqrt(next * next + 2 * T.corner.safeDecel));
    }
  }

  wrap(s: number): number { const r = s % this.length; return r < 0 ? r + this.length : r; }
  at(arr: Float64Array, s: number): number {
    const w = this.wrap(s), i = Math.floor(w), t = w - i;
    return arr[i % this.n]! * (1 - t) + arr[(i + 1) % this.n]! * t;
  }

  /** World position on the lap at distance s, d metres right of the centre line. */
  point(s: number, d: number, out: CoursePoint): CoursePoint {
    const w = this.wrap(s), i = Math.floor(w) % this.n, j = (i + 1) % this.n, t = w - Math.floor(w), u = 1 - t;
    let tx = this.tx[i]! * u + this.tx[j]! * t, tz = this.tz[i]! * u + this.tz[j]! * t;
    const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    out.x = this.x[i]! * u + this.x[j]! * t - tz * d;
    out.z = this.z[i]! * u + this.z[j]! * t + tx * d;
    out.y = this.y[i]! * u + this.y[j]! * t;
    out.tx = tx; out.tz = tz;
    out.slope = this.slope[i]! * u + this.slope[j]! * t;
    return out;
  }

  /** World position on the penalty oval, p metres from its entry, d metres right of its centre line. */
  penaltyPoint(p: number, d: number, out: CoursePoint): CoursePoint {
    const L = T.course.penaltyStraight, R = this.penaltyR, arc = Math.PI * R;
    const x0 = this.x[Math.round(this.penaltyS)]!, z0 = this.z[Math.round(this.penaltyS)]! + T.course.penaltyD;
    let q = p % T.course.penaltyLength; if (q < 0) q += T.course.penaltyLength;
    let cx: number, cz: number;
    if (q < L) { cx = x0 + q; cz = z0; out.tx = 1; out.tz = 0; }
    else if (q < L + arc) { const a = (q - L) / R; cx = x0 + L + Math.sin(a) * R; cz = z0 + R - Math.cos(a) * R; out.tx = Math.cos(a); out.tz = Math.sin(a); }
    else if (q < 2 * L + arc) { cx = x0 + L - (q - L - arc); cz = z0 + 2 * R; out.tx = -1; out.tz = 0; }
    else { const a = (q - 2 * L - arc) / R; cx = x0 - Math.sin(a) * R; cz = z0 + R + Math.cos(a) * R; out.tx = -Math.cos(a); out.tz = -Math.sin(a); }
    out.x = cx - out.tz * d; out.z = cz + out.tx * d; out.y = 0; out.slope = 0;
    return out;
  }

  laneS(lane: number): number { return this.length - T.course.firstMat + lane * T.course.laneSpacing; }
}
