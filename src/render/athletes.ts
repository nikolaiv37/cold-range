import * as THREE from 'three';
import { countryByCode } from '../data/countries';
import { T } from '../data/tuning';
import type { Athlete } from '../sim/athlete';
import type { CoursePoint } from '../sim/course';
import { clamp, lerp, smooth } from '../sim/math';
import type { Race } from '../sim/race';
import { BONE, BONES, FORE, SHIN, THIGH, UPPER, bodyGeometry, bodyMaterials } from './body';
import { box, instancedColors, merge, paint, partMaterial } from './geo';
import { Models } from './models';

// Pose vector: positions are (right, up, forward) metres in the athlete's frame.
const PEL = 0, PITCH = 3, ROLL = 4, YAW = 5, FL = 6, FR = 11, HL = 16, HR = 19, GL = 22, GR = 25, TL = 28, TR = 31, HEADP = 34, HEADY = 35, RIF = 36, SPIN = 37, KNEE = 38, N = 39;
type Pose = Float32Array;
const ANKLE = 0.11, POLE = 1.46, NEAR = 14; // NEAR: metres within which the detailed body is drawn
/** Rigid equipment. The body itself is one skinned mesh. */
const PARTS = ['boot', 'ski', 'pole', 'rifle'] as const;
type Part = (typeof PARTS)[number];
type Bone = keyof typeof BONE;
const NEARBY = [0, 2], DISTANT = [1], SHADE = [2]; // which body meshes draw an athlete: detailed, simple, shadow only
const SKINS = ['#e8b79c', '#dba585', '#f0c6ad', '#c98f6c', '#e3ae92', '#f3cfb8'], HAIR = ['#3a2618', '#6b4a2b', '#1d1511', '#a5773f', '#c9a15c', '#4d3220'];

function geometries(): Record<Part, THREE.BufferGeometry> {
  const ski: THREE.BufferGeometry[] = [];
  { const L = 1.9, shape = new THREE.BoxGeometry(0.046, 0.016, L, 2, 1, 44).translate(0, 0.012, 0.12), p = shape.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i) - 0.12, tip = smooth(0.66, 1.0, z) * 1.5, tail = smooth(-0.86, -0.95, z); p.setY(i, p.getY(i) + tip * tip * 0.11 + tail * 0.015); p.setX(i, p.getX(i) * (1 - tip * 0.55 - tail * 0.2)); }
    shape.computeVertexNormals(); ski.push(paint(shape, '#ffffff', 2), paint(box(0.047, 0.004, 0.34, 0, 0.0225, 0.62), '#f7f9fc'), paint(box(0.047, 0.004, 0.3, 0, 0.0225, -0.52), '#1a1f29'), paint(box(0.05, 0.025, 0.26, 0, 0.03, 0.06), '#1a1f29')); }
  return {
    rifle: rifleGeometry(),
    // Skate boot: stiff shell, high cuff with a buckle, sole and heel.
    boot: merge([
      paint(new THREE.CapsuleGeometry(0.043, 0.17, 6, 14).rotateX(Math.PI / 2).scale(0.94, 0.9, 1).translate(0, 0.068, 0.045), '#eef1f6'), paint(new THREE.SphereGeometry(0.044, 12, 8).scale(1, 0.95, 1.2).translate(0, 0.075, -0.055), '#20262f'),
      paint(new THREE.CylinderGeometry(0.046, 0.05, 0.05, 16).translate(0, 0.105, -0.018), '#1b212b'), paint(box(0.074, 0.014, 0.06, 0, 0.112, 0.055), '#c8ced8'), paint(box(0.07, 0.018, 0.27, 0, 0.028, 0.035), '#12161d'), paint(box(0.012, 0.03, 0.12, 0.041, 0.07, 0.03), '#ff5a1f'), paint(box(0.012, 0.03, 0.12, -0.041, 0.07, 0.03), '#ff5a1f')]),
    ski: merge(ski),
    // Pole runs from the grip at the origin to its tip along +Y.
    pole: merge([paint(new THREE.CylinderGeometry(0.0058, 0.0085, POLE, 8).translate(0, POLE / 2, 0), '#171b22'), paint(new THREE.CylinderGeometry(0.0098, 0.0104, 0.34, 8).translate(0, 0.6, 0), '#ffffff', 2), paint(new THREE.CylinderGeometry(0.0094, 0.0098, 0.05, 8).translate(0, 0.86, 0), '#ff5a1f'), paint(new THREE.CylinderGeometry(0.0165, 0.0145, 0.16, 10).translate(0, 0.02, 0), '#b98b5e'), paint(new THREE.SphereGeometry(0.018, 10, 6).scale(1, 0.6, 1).translate(0, -0.062, 0), '#171b22'), paint(new THREE.TorusGeometry(0.036, 0.0045, 5, 14).scale(0.6, 1.25, 1).translate(0, 0.02, -0.02), '#11151b'), paint(new THREE.CylinderGeometry(0.031, 0.009, 0.022, 10, 1, false, 0, Math.PI * 1.15).translate(0, POLE - 0.05, 0), '#171b22'), paint(new THREE.ConeGeometry(0.005, 0.035, 6).rotateX(Math.PI).translate(0, POLE - 0.005, 0), '#aab3c0')]),
  };
}

/** A straight-pull biathlon rifle: cut-out wooden stock, barrel with snow cover, diopter and globe sights, spare magazines and sling. */
function rifleGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape(); ([[-0.2, 0.03], [-0.02, 0.012], [0.02, 0.0], [0.1, 0.004], [0.52, 0.0], [0.56, -0.012], [0.54, -0.034], [0.26, -0.05], [0.16, -0.05], [0.13, -0.066], [0.105, -0.14], [0.06, -0.145], [0.052, -0.09], [0.02, -0.062], [-0.06, -0.075], [-0.12, -0.12], [-0.2, -0.13]] as const).forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const hole = new THREE.Path(); ([[-0.165, -0.005], [-0.165, -0.092], [-0.125, -0.085], [-0.07, -0.045], [-0.03, -0.035], [-0.05, -0.012]] as const).forEach(([x, y], i) => (i ? hole.lineTo(x, y) : hole.moveTo(x, y))); s.holes.push(hole);
  const stock = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.007, bevelSegments: 3, curveSegments: 4 }).translate(0, 0, -0.011).rotateY(-Math.PI / 2), tube = (r: number, l: number, y: number, z: number, n = 12): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, l, n).rotateX(Math.PI / 2).translate(0, y, z);
  const parts = [paint(stock, '#9a6236'), paint(box(0.03, 0.17, 0.014, 0, -0.05, -0.213), '#15191f'), paint(box(0.028, 0.034, 0.19, 0, 0.02, 0.07), '#20252d'), paint(tube(0.0105, 0.6, 0.024, 0.45), '#191d24'), paint(tube(0.014, 0.1, 0.024, 0.8), '#2a3039'), paint(tube(0.012, 0.045, 0.062, -0.01), '#12151b'), paint(tube(0.019, 0.012, 0.062, -0.036), '#12151b'), paint(box(0.01, 0.03, 0.03, 0, 0.042, -0.005), '#20252d'), paint(tube(0.0125, 0.05, 0.062, 0.8), '#12151b'), paint(box(0.007, 0.03, 0.02, 0, 0.042, 0.8), '#20252d'), paint(box(0.02, 0.02, 0.012, -0.024, 0.025, 0.03), '#aeb6c2'), paint(new THREE.SphereGeometry(0.009, 8, 6).translate(-0.04, 0.02, 0.028), '#15191f')];
  for (let i = 0; i < 4; i++) parts.push(paint(box(0.017, 0.05, 0.03, 0, -0.066, 0.23 + i * 0.042), i ? '#ffc52e' : '#2a3039')); parts.push(paint(box(0.026, 0.016, 0.17, 0, -0.045, 0.292), '#20252d'), paint(box(0.022, 0.004, 0.34, 0, 0.012, 0.32), '#ffffff', 2));
  const sling = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.05, 0.42), new THREE.Vector3(0.02, -0.15, 0.24), new THREE.Vector3(0.02, -0.17, 0.02), new THREE.Vector3(0, -0.12, -0.17)]); parts.push(paint(new THREE.TubeGeometry(sling, 14, 0.007, 5).scale(1.6, 1, 1), '#11151b')); return merge(parts);
}

interface Slot { cur: Pose; yaw: number; turn: number; mode: string; since: number; kick: number; cheer: boolean; x: number; y: number; z: number; tipL: THREE.Vector3; tipR: THREE.Vector3; fx: number; fz: number; plant: number; side: number }

export class Athletes {
  readonly group = new THREE.Group();
  private meshes = {} as Record<Part, THREE.InstancedMesh>;
  private slots: Slot[] = [];
  private tgt: Pose = new Float32Array(N);
  private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 };
  private R = new THREE.Vector3(); private U = new THREE.Vector3(); private F = new THREE.Vector3(); private O = new THREE.Vector3();
  private v = Array.from({ length: 24 }, () => new THREE.Vector3());
  private cx = new THREE.Vector3(); private cy = new THREE.Vector3(); private cz = new THREE.Vector3();
  private bodies: THREE.Mesh[] = []; private bones: THREE.DataTexture; private mats = new Float32Array(T.race.field * BONES * 12); private looks = new Float32Array(T.race.field * 13); private shown = new Uint8Array(T.race.field);
  hidePlayer = false;
  /** set by the renderer: called when a skating push ends, for snow spray and tracks */
  readonly models = new Models(); private counts = [0, 0, 0]; private gearAt: Int16Array;
  private gun = new THREE.Vector3(); private aim = new THREE.Vector3(); private top = new THREE.Vector3();
  private gear: Float32Array; private order: Int16Array; private packed = 0;
  onPush: ((a: Athlete, x: number, y: number, z: number, fx: number, fz: number, side: number) => void) | null = null;

  constructor(count: number = T.race.field) {
    this.group.add(this.models.group); this.gearAt = new Int16Array(count);
    this.gear = new Float32Array(count * PARTS.length * 6); this.order = new Int16Array(count).fill(-1);
    const g = geometries(), mat = partMaterial({ roughness: 0.42 });
    for (const k of PARTS) {
      const n = count * (k === 'rifle' ? 1 : 2), m = new THREE.InstancedMesh(g[k], mat, n); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = k !== 'pole';
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.array.fill(0); instancedColors(g[k], n); this.meshes[k] = m; this.group.add(m);
    }
    this.bones = new THREE.DataTexture(this.mats, BONES * 3, count, THREE.RGBAFormat, THREE.FloatType); this.bones.needsUpdate = true;
    const bm = bodyMaterials(this.bones);
    for (const [fine, shadow] of [[true, false], [false, true], [false, true]] as const) {
      const src = bodyGeometry(fine), ig = new THREE.InstancedBufferGeometry(); ig.index = src.index; for (const [k, a] of Object.entries(src.attributes)) ig.setAttribute(k, a);
      for (const [k, w] of [['row', 1], ['bulk', 1], ['iA', 3], ['iB', 3], ['iC', 3], ['iD', 3]] as const) ig.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(count * w), w).setUsage(THREE.DynamicDrawUsage));
      const m: THREE.Mesh = new THREE.Mesh(ig, bm.main); m.customDepthMaterial = bm.depth; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = shadow; if (shadow && this.bodies.length === 2) m.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); this.bodies.push(m); this.group.add(m);
    }
    for (let i = 0; i < count; i++) this.slots.push({ cur: new Float32Array(N), yaw: 0, turn: 0, mode: '', since: 0, kick: 0, cheer: false, x: 0, y: 0, z: 0, tipL: new THREE.Vector3(), tipR: new THREE.Vector3(), fx: 1, fz: 0, plant: 0, side: 1 });
  }

  setRace(race: Race): void {
    const A = new THREE.Color(), B = new THREE.Color(), C = new THREE.Color();
    for (const a of race.athletes) {
      const [p, s] = countryByCode(a.country).suit; A.set(p); B.set(s);
      for (const k of PARTS) {
        const S = k === 'ski' && B.r + B.g + B.b > 2 ? A : B, o = (a.id * PARTS.length + PARTS.indexOf(k)) * 6; // white skis would vanish on snow
        A.toArray(this.gear, o); S.toArray(this.gear, o + 3);
      }
      // Everybody looks a little different, but the same person always looks the same.
      let h = 7; for (const c of a.name) h = (h * 31 + c.charCodeAt(0)) >>> 0; const L = this.looks, o = a.id * 13; L[o] = 0.89 + ((h >> 4) % 100) / 500; // slight climbers to strong sprinters
      [A, B, C.set(SKINS[h % SKINS.length]!)].forEach((c, i) => c.toArray(L, o + 1 + i * 3)); C.set(HAIR[(h >> 8) % HAIR.length]!).toArray(L, o + 10);
      const sl = this.slots[a.id]!; sl.mode = ''; sl.turn = 0; sl.cheer = false; sl.kick = 0; this.idle(sl.cur);
    }
    this.order.fill(-1); this.mats.fill(0);
  }
  /** Takes the next free place in the equipment buffers and colours it for this athlete. */
  private pack(id: number): number {
    const at = this.packed++, G = this.gear; if (this.order[at] === id) return at; this.order[at] = id;
    for (let p = 0; p < PARTS.length; p++) {
      const m = this.meshes[PARTS[p]!], w = PARTS[p] === 'rifle' ? 1 : 2, a = m.geometry.getAttribute('iA'), b = m.geometry.getAttribute('iB'), o = (id * PARTS.length + p) * 6;
      for (let i = at * w; i < at * w + w; i++) { a.setXYZ(i, G[o]!, G[o + 1]!, G[o + 2]!); b.setXYZ(i, G[o + 3]!, G[o + 4]!, G[o + 5]!); } a.needsUpdate = b.needsUpdate = true;
    }
    return at;
  }
  /** Chooses the detailed or the simple body for everybody who is visible. */
  private sort(race: Race, cam: THREE.Vector3, zoom: number, dt: number, time: number): void {
    // The simple body also stands in for the detailed one when shadows are drawn.
    const M = this.models; if (M.ready) M.begin(); const n = this.counts; n[0] = n[1] = n[2] = 0; for (const a of race.athletes) {
      if (!this.shown[a.id]) continue; const s = this.slots[a.id]!, near = Math.hypot(s.x - cam.x, s.z - cam.z) * zoom < NEAR, o = a.id * 13, own = near && M.ready && M.draw(a, this.mats, s.mode, s.since, M.facing.set(s.fx, 0, s.fz), this.meshes.boot, this.gearAt[a.id]!, dt, time); for (const f of own ? SHADE : near ? NEARBY : DISTANT) {
      const g = this.bodies[f]!.geometry, i = n[f]!; n[f] = i + 1;
      g.getAttribute('row').setX(i, a.id); g.getAttribute('bulk').setX(i, this.looks[o]!); (['iA', 'iB', 'iC', 'iD'] as const).forEach((k, q) => g.getAttribute(k).setXYZ(i, this.looks[o + 1 + q * 3]!, this.looks[o + 2 + q * 3]!, this.looks[o + 3 + q * 3]!)); }
    }
    if (M.ready) M.end();
    this.bodies.forEach((m, f) => { const g = m.geometry as THREE.InstancedBufferGeometry; g.instanceCount = n[f]!; m.visible = n[f]! > 0; for (const k of ['row', 'bulk', 'iA', 'iB', 'iC', 'iD']) g.getAttribute(k).needsUpdate = true; }); this.bones.needsUpdate = true;
  }
  kick(id: number): void { this.slots[id]!.kick = 1; }
  cheer(id: number): void { this.slots[id]!.cheer = true; }
  position(id: number, out: THREE.Vector3): THREE.Vector3 { const s = this.slots[id]!; return out.set(s.x, s.y, s.z); }

  // ---- target poses ----
  private set(t: Pose, i: number, r: number, u: number, f: number): void { t[i] = r; t[i + 1] = u; t[i + 2] = f; }
  /** Pole held in the hand; the tip rests on the snow behind when planted. */
  private poles(t: Pose, planted: number, backDrop: number): void {
    for (const [h, g, tip, s] of [[HL, GL, TL, -1], [HR, GR, TR, 1]] as const) {
      const r = t[h]!, u = t[h + 1]!, f = t[h + 2]!;
      this.set(t, g, r, u, f);
      const uTip = lerp(backDrop, 0, planted), du = Math.min(POLE * 0.98, u - uTip), back = Math.sqrt(Math.max(0.01, POLE * POLE - du * du));
      this.set(t, tip, r + s * 0.04, u - du, f - back);
    }
  }
  private idle(t: Pose): void {
    t.fill(0); this.set(t, PEL, 0, 0.93, -0.03); t[PITCH] = 0.16; this.set(t, FL, -0.13, 0, 0.02); this.set(t, FR, 0.13, 0, -0.04);
    this.set(t, HL, -0.3, 1.08, 0.3); this.set(t, HR, 0.3, 1.08, 0.3); t[KNEE] = 0; this.poles(t, 1, 0);
    for (const i of [TL, TR]) { t[i + 1] = 0; t[i + 2] = -0.62; }
  }
  private skate(t: Pose, a: Athlete, slope: number): void {
    const st = a.stroke, g = a.strokeCount % 2 ? 1 : -1, off = a.technique === 'offset', two = a.technique === 'twoSkate';
    const eff = 0.72 + a.effort * 0.14, push = smooth(0.48, 1, st), rec = smooth(0, 0.78, st);
    const wide = (off ? 0.46 : 0.44) * eff, FG = g > 0 ? FR : FL, FO = g > 0 ? FL : FR;
    t.fill(0);
    this.set(t, FG, g * (0.1 + wide * push), 0, 0.17 - 0.52 * push);
    this.set(t, FO, -g * (0.1 + wide - wide * rec), 0.17 * Math.sin(Math.PI * rec), -0.35 + 0.5 * rec);
    const v = off ? 0.36 : two ? 0.17 : 0.24;
    t[FG + 3] = g * v; t[FO + 3] = -g * v * (0.5 + 0.5 * (1 - rec)); t[FG + 4] = -g * push * 0.35; t[FO + 4] = g * (1 - rec) * 0.3;
    // Double poling: every push for one-skate, every second push otherwise.
    const every = a.technique === 'oneSkate' ? 1 : 2, cyc = ((a.strokeCount % every) + st) / every;
    const plantLen = clamp(1.2 / Math.max(2, a.v) / (T.ski.period[a.technique] * every), 0.14, 0.45);
    const k = cyc < plantLen ? cyc / plantLen : 0, planted = cyc < plantLen ? 1 : 0, back = cyc < plantLen ? 0 : (cyc - plantLen) / (1 - plantLen);
    const reach = planted ? 1 - k : smooth(0.12, 0.95, back), crunch = planted ? Math.sin(Math.PI * Math.min(1, k * 0.9 + 0.1)) : 0;
    const lift = planted ? 0 : Math.sin(Math.PI * back) * 0.05;
    const skew = off ? g * 0.1 : 0;
    this.set(t, HL, -0.25 - 0.06 * (1 - reach), lerp(0.82, 1.27, reach) - lift + skew, lerp(-0.42, 0.46, reach) - skew);
    this.set(t, HR, 0.25 + 0.06 * (1 - reach), lerp(0.82, 1.27, reach) - lift - skew, lerp(-0.42, 0.46, reach) + skew);
    this.poles(t, planted, 0.3);
    this.set(t, PEL, g * 0.13 * Math.sin(Math.PI * clamp(st * 1.05, 0, 1)), 0.89 - 0.07 * smooth(0.3, 0.62, st) + 0.03 * push - 0.055 * crunch, -0.1 - 0.06 * crunch);
    // The hips cross over towards the ski that takes the weight next.
    t[PEL]! -= g * 0.13 * push;
    t[PITCH] = (off ? 0.62 : 0.5) + 0.2 * crunch + Math.max(0, slope) * 1.2 + a.effort * 0.02; t[ROLL] = g * 0.09 * Math.sin(Math.PI * st); t[YAW] = g * 0.12 * Math.cos(Math.PI * st);
    t[HEADP] = -0.02; this.slots[a.id]!.plant = planted;
  }
  private tuck(t: Pose, a: Athlete, lean: number): void {
    t.fill(0); const b = Math.sin(a.heart * 6.28) * 0.004;
    this.set(t, PEL, -lean * 0.12, 0.56 + b, -0.27); t[PITCH] = 1.12; t[ROLL] = lean * 0.35; this.set(t, FL, -0.14, 0, 0.0); this.set(t, FR, 0.14, 0, 0.0);
    t[FL + 4] = t[FR + 4] = lean * 0.3;
    this.set(t, HL, -0.09, 0.83, 0.46); this.set(t, HR, 0.09, 0.83, 0.46);
    for (const [h, g, tip, s] of [[HL, GL, TL, -1], [HR, GR, TR, 1]] as const) { this.set(t, g, t[h]!, t[h + 1]!, t[h + 2]!); this.set(t, tip, s * 0.3, 0.72, -0.98); }
    t[HEADP] = -0.05;
  }
  private glide(t: Pose, a: Athlete, lean: number): void {
    this.tuck(t, a, lean); const plough = a.braking ? 1 : 0;
    this.set(t, PEL, -lean * 0.12, 0.8 - 0.1 * plough, -0.12); t[PITCH] = 0.55; this.set(t, HL, -0.36, 1.0, 0.32); this.set(t, HR, 0.36, 1.0, 0.32);
    t[FL] = -0.16 - 0.16 * plough; t[FR] = 0.16 + 0.16 * plough; t[FL + 3] = 0.3 * plough; t[FR + 3] = -0.3 * plough; this.poles(t, 0, 0.45);
  }
  private prone(t: Pose): void {
    t.fill(0); this.set(t, PEL, 0.04, 0.085, -0.6); t[PITCH] = 1.24;
    this.set(t, FL, -0.42, 0.02, -1.4); this.set(t, FR, 0.5, 0.02, -1.36); t[FL + 3] = -1.25; t[FR + 3] = 1.25;
    this.set(t, HL, -0.03, 0.2, 0.36); this.set(t, HR, 0.1, 0.22, 0.12); this.groundPoles(t, 0.6); t[HEADP] = 0; t[RIF] = 1; t[KNEE] = 1;
  }
  private groundPoles(t: Pose, r: number): void { this.set(t, GL, -r, 0.05, 0.55); this.set(t, TL, -r - 0.1, 0.04, -0.9); this.set(t, GR, r, 0.05, 0.55); this.set(t, TR, r + 0.1, 0.04, -0.9); }
  private standing(t: Pose): void {
    t.fill(0); this.set(t, PEL, 0.03, 0.93, -0.02); t[PITCH] = -0.07; t[YAW] = 1.1; t[ROLL] = 0.06;
    this.set(t, FL, -0.02, 0, 0.2); this.set(t, FR, 0.04, 0, -0.22); t[FL + 3] = 1.45; t[FR + 3] = 1.5;
    this.set(t, HL, 0.03, 1.33, 0.33); this.set(t, HR, 0.08, 1.4, 0.1); this.groundPoles(t, 0.75); t[HEADY] = 0; t[RIF] = 2;
  }
  private crashed(t: Pose, a: Athlete): void {
    const left = a.crashT, up = smooth(1.3, 0.2, left);
    if (up > 0) { this.idle(t); t[PEL + 1] = lerp(0.45, 0.88, up); t[PITCH] = lerp(1.1, 0.3, up); return; }
    t.fill(0); this.set(t, PEL, 0, 0.17, 0); t[PITCH] = 1.25; t[ROLL] = 0.9; t[SPIN] = 1.6 * smooth(T.corner.crashTime, T.corner.crashTime - 1.3, left);
    this.set(t, FL, -0.5, 0.3, -0.5); this.set(t, FR, 0.35, 0.05, -0.75); t[FL + 3] = -0.9; t[FR + 3] = 0.8; t[FL + 4] = 0.7;
    this.set(t, HL, -0.55, 0.12, 0.6); this.set(t, HR, 0.6, 0.1, 0.35); this.groundPoles(t, 0.65); t[GL] = -0.55; t[GR] = 0.6;
  }
  private finish(t: Pose, a: Athlete, cheer: boolean, time: number): void {
    this.idle(t);
    if (cheer && a.phaseT > 0.25) {
      const w = Math.sin(time * 9) * 0.07; this.set(t, HL, -0.42, 1.86 + w, 0.06); this.set(t, HR, 0.42, 1.86 - w, 0.06); t[PITCH] = -0.12; t[HEADP] = -0.35;
      for (const [h, g, tip, s] of [[HL, GL, TL, -1], [HR, GR, TR, 1]] as const) { this.set(t, g, t[h]!, t[h + 1]!, t[h + 2]!); this.set(t, tip, s * 0.95, 2.75, -0.9); }
    } else if (a.phaseT > 1.4) {
      const b = Math.sin(time * 5.5) * 0.02; this.set(t, PEL, 0, 0.84, -0.2); t[PITCH] = 1.02 + b; this.set(t, HL, -0.16, 0.62, 0.14); this.set(t, HR, 0.16, 0.62, 0.14); t[HEADP] = 0.5;
      this.poles(t, 0, 0.02);
    }
  }

  // ---- drawing ----
  private world(out: THREE.Vector3, t: Pose, i: number): THREE.Vector3 {
    const r = t[i]!, u = t[i + 1]!, f = t[i + 2]!, { R, U, F, O } = this;
    return out.set(O.x + R.x * r + U.x * u + F.x * f, O.y + R.y * r + U.y * u + F.y * f, O.z + R.z * r + U.z * u + F.z * f);
  }
  /** Writes a matrix with +Y along (b - a) and +Z near the hint. */
  private place(part: Part | Bone, i: number, at: THREE.Vector3, up: THREE.Vector3, hint: THREE.Vector3): void {
    const { cx, cy, cz } = this; cy.copy(up).normalize(); cx.crossVectors(cy, hint).normalize(); cz.crossVectors(cx, cy);
    if (part in BONE) {
      // Bones are stored as three rows of four, ready for a dot product in the shader.
      const b = BONE[part as Bone], side = b > 2 ? i & 1 : 0, id = b > 2 ? i >> 1 : i, m = this.mats, q = (id * BONES + b + side) * 12;
      m[q] = cx.x; m[q + 1] = cy.x; m[q + 2] = cz.x; m[q + 3] = at.x; m[q + 4] = cx.y; m[q + 5] = cy.y; m[q + 6] = cz.y; m[q + 7] = at.y; m[q + 8] = cx.z; m[q + 9] = cy.z; m[q + 10] = cz.z; m[q + 11] = at.z; return;
    }
    const e = this.meshes[part as Part].instanceMatrix.array, o = i * 16;
    e[o] = cx.x; e[o + 1] = cx.y; e[o + 2] = cx.z; e[o + 3] = 0; e[o + 4] = cy.x; e[o + 5] = cy.y; e[o + 6] = cy.z; e[o + 7] = 0; e[o + 8] = cz.x; e[o + 9] = cz.y; e[o + 10] = cz.z; e[o + 11] = 0; e[o + 12] = at.x; e[o + 13] = at.y; e[o + 14] = at.z; e[o + 15] = 1;
  }
  private hide(id: number): void {
    this.shown[id] = 0;
  }
  private limbIK(part1: Bone, part2: Bone, i: number, a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3, front: THREE.Vector3): void {
    const d = this.v[20]!.subVectors(c, a), mid = this.v[21]!, h = this.v[22]!; let len = d.length();
    const max = (l1 + l2) * 0.999; if (len > max) len = max; if (len < 0.08) len = 0.08; d.normalize();
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    h.copy(hint).addScaledVector(d, -hint.dot(d)).normalize();
    mid.copy(a).addScaledVector(d, x).addScaledVector(h, y);
    this.place(part1, i, a, this.v[23]!.subVectors(mid, a), front);
    const end = this.v[20]!.multiplyScalar(len).add(a); this.place(part2, i, mid, this.v[23]!.subVectors(end, mid), front);
  }

  update(race: Race, alpha: number, dt: number, time: number, cam: THREE.Vector3, dir: THREE.Vector3, zoom = 1): void {
    const c = race.course, p = this.p, t = this.tgt; this.packed = 0;
    for (const a of race.athletes) {
      const s = this.slots[a.id]!;
      const early = a.phase === 'wait' && a.startT - race.t > 30;
      if (a.phase === 'gone' || early || (a.isPlayer && this.hidePlayer)) { this.hide(a.id); if (!a.isPlayer) { s.x = 1e4; continue; } }
      if (a.phase === 'penalty') c.penaltyPoint(lerp(a.prevP, a.penaltyP, alpha), lerp(a.prevD, a.d, alpha), p);
      else if (a.phase === 'wait') { const left = a.startT - race.t, k = smooth(5.5, 3.5, left), q = Math.max(0, Math.floor((left - 0.01) / T.race.interval)); c.point(lerp(-3.2 - q * 2.8, 0, k), lerp(5.2, 0, k), p); /* queue at the side, step up last */ }
      else c.point(lerp(a.prevS, a.s, alpha), lerp(a.prevD, a.d, alpha), p);
      s.x = p.x; s.y = p.y; s.z = p.z;
      const ox = p.x - cam.x, oz = p.z - cam.z, far = Math.hypot(ox, oz) > 210 || ox * dir.x + oz * dir.z < -14; if (far && !a.isPlayer) { this.hide(a.id); continue; }

      const shooting = a.phase === 'setup' || a.phase === 'shoot' || a.phase === 'pack';
      const down = a.phase === 'shoot' || (a.phase === 'setup' && a.phaseT > 1.1) || (a.phase === 'pack' && a.phaseT < 1.1);
      s.turn += clamp((shooting && (a.phase !== 'pack' || a.phaseT < 1.2) ? 1 : 0) - s.turn, -dt * 1.5, dt * 1.5);
      const lean = clamp(a.v * a.v * (a.phase === 'penalty' ? 1 / c.penaltyR : c.at(c.k, a.s)) / 9.8, -0.8, 0.8);
      let mode: string;
      if (a.crashT > 0) { mode = 'crash'; this.crashed(t, a); }
      else if (down) { mode = 'shoot'; if (a.shoot.standing) this.standing(t); else this.prone(t); }
      else if (shooting) { mode = 'ready'; this.idle(t); this.groundPoles(t, 0.75); t[RIF] = 0.5; t[PITCH] = 0.4; }
      else if (a.phase === 'finished') { mode = 'finish'; this.finish(t, a, s.cheer, time); }
      else if (a.phase === 'wait') { mode = 'wait'; this.idle(t); t[PITCH] = 0.3; }
      else if (a.tucking) { mode = 'tuck'; this.tuck(t, a, lean); }
      else if (a.braking || p.slope < -0.05 || a.v > 10.5) { mode = 'glide'; this.glide(t, a, lean); }
      else { mode = 'skate'; this.skate(t, a, p.slope); }
      if (mode !== s.mode) { s.mode = mode; s.since = 0; }
      s.since += dt;
      const rate = mode === 'crash' ? 13 : mode === 'skate' ? lerp(6, 34, smooth(0, 0.7, s.since)) : mode === 'shoot' ? 5 : 8, k = 1 - Math.exp(-rate * dt);
      const q = s.cur; for (let i = 0; i < N; i++) q[i]! += (t[i]! - q[i]!) * k;
      // Snow and tracks at the end of each push.
      const side = a.strokeCount % 2 ? 1 : -1;
      if (mode === 'skate' && side !== s.side && this.onPush) { const rx = -p.tz * -side, rz = p.tx * -side; this.onPush(a, p.x + rx * 0.35, p.y, p.z + rz * 0.35, p.tx, p.tz, -side); }
      s.side = side; s.kick = Math.max(0, s.kick - dt * 5);

      // Body frame: forward along the slope, turned towards the targets on the mat.
      const ang = -Math.PI / 2 * smooth(0, 1, s.turn) + q[SPIN]!, cs = Math.cos(ang), sn = Math.sin(ang), n = Math.hypot(1, p.slope);
      const { R, U, F, O } = this; const sl = p.slope * (1 - s.turn);
      F.set(p.tx * cs - p.tz * sn, sl * cs / n * 1, p.tz * cs + p.tx * sn).normalize(); U.set(0, 1, 0); R.crossVectors(F, U).normalize(); U.crossVectors(R, F).normalize();
      O.set(p.x, p.y + 0.035, p.z);
      if (shooting && !a.shoot.standing) O.y += 0.04 * s.turn;
      s.fx = F.x; s.fz = F.z; this.draw(a, s, q);
    }
    for (const k of PARTS) { const m = this.meshes[k]; m.count = this.packed * (k === 'rifle' ? 1 : 2); m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; } this.sort(race, cam, zoom, dt, time);
  }

  private draw(a: Athlete, s: Slot, q: Pose): void {
    if (a.isPlayer && this.hidePlayer) return;
    this.shown[a.id] = 1;
    const { R, U, F, v } = this, id = a.id, two = id * 2, at = this.pack(id), gear = at * 2; this.gearAt[id] = gear;
    const pel = this.world(v[0]!, q, PEL);
    // Torso axes from pitch, roll and yaw.
    const cp = Math.cos(q[PITCH]!), sp = Math.sin(q[PITCH]!), up = v[1]!, fr = v[2]!, rt = v[3]!;
    up.copy(U).multiplyScalar(cp).addScaledVector(F, sp).addScaledVector(R, Math.sin(q[ROLL]!)).normalize();
    fr.copy(F).multiplyScalar(cp).addScaledVector(U, -sp); fr.addScaledVector(up, -fr.dot(up)).normalize(); rt.crossVectors(fr, up);
    const cyw = Math.cos(q[YAW]!), syw = Math.sin(q[YAW]!); fr.multiplyScalar(cyw).addScaledVector(rt, syw).normalize(); rt.crossVectors(fr, up).normalize();
    this.place('torso', id, pel, up, fr); this.place('pelvis', id, pel, v[4]!.copy(up).multiplyScalar(0.45).addScaledVector(U, 0.55), fr);
    // Head keeps looking where the athlete goes.
    const neck = v[4]!.copy(pel).addScaledVector(up, 0.53), hu = v[5]!.copy(U).multiplyScalar(0.75).addScaledVector(up, 0.5).normalize();
    const hf = v[6]!.copy(F).addScaledVector(U, -Math.sin(q[HEADP]!));
    if (q[RIF]! > 1.5) hu.copy(U).addScaledVector(R, 0.12); else if (q[KNEE]! > 0.5) hu.copy(U).multiplyScalar(0.92).addScaledVector(F, 0.35);
    this.place('head', id, neck, hu, hf);
    // Rifle: on the back, or in the shoulder pointing at the targets.
    const inHand = clamp(q[RIF]!, 0, 1), { gun, aim, top } = this, stand = q[RIF]! > 1.2, held = v[8]!.copy(neck).addScaledVector(F, stand ? 0.25 : 0.24).addScaledVector(U, stand ? 0.07 : 0.09).addScaledVector(R, stand ? 0.05 : 0.055).addScaledVector(F, -0.05 * s.kick);
    // On its way between the two it swings around the right side of the body, never through it.
    const swing = Math.sin(Math.PI * inHand);
    gun.copy(pel).addScaledVector(up, 0.12).addScaledVector(fr, -0.17).addScaledVector(rt, 0.03).lerp(held, inHand).addScaledVector(rt, 0.12 * swing).addScaledVector(F, 0.16 * swing).addScaledVector(U, -0.12 * swing);
    aim.copy(up).addScaledVector(rt, 0.12).lerp(v[10]!.copy(F).addScaledVector(U, 0.05 * s.kick), inHand).normalize();
    top.copy(fr).multiplyScalar(-1).lerp(U, inHand).normalize(); v[12]!.crossVectors(aim, top).normalize(); top.crossVectors(v[12]!, aim); this.place('rifle', at, gun, top, aim);
    // While it is being taken off or put back, both hands hold it.
    const hold = smooth(0.12, 0.4, inHand) * (1 - smooth(0.75, 0.98, inHand));
    // Legs and skis.
    for (let i = 0; i < 2; i++) {
      const sgn = i ? 1 : -1, fi = i ? FR : FL, foot = this.world(v[7]!, q, fi), yaw = q[fi + 3]!, edge = q[fi + 4]!;
      const dir = v[8]!.copy(F).multiplyScalar(Math.cos(yaw)).addScaledVector(R, Math.sin(yaw)), nrm = v[9]!.copy(U).addScaledVector(R, Math.sin(edge)).normalize();
      this.place('ski', gear + i, foot, nrm, dir); this.place('boot', gear + i, v[10]!.copy(foot).addScaledVector(nrm, 0.02), nrm, dir);
      const ankle = v[11]!.copy(foot).addScaledVector(nrm, ANKLE + 0.03), hip = v[12]!.copy(pel).addScaledVector(rt, sgn * 0.095).addScaledVector(up, -0.03);
      const hint = v[13]!.copy(F).addScaledVector(R, sgn * 0.25 + Math.sin(yaw) * 0.5); if (q[KNEE]! > 0.5) hint.copy(R).multiplyScalar(sgn).addScaledVector(U, -0.3);
      this.limbIK('thigh', 'shin', two + i, hip, ankle, THIGH, SHIN, hint, v[14]!.copy(fr));
      // Arms and poles.
      const hand = this.world(v[15]!, q, i ? HR : HL).lerp(v[17]!.copy(gun).addScaledVector(aim, i ? -0.03 : 0.27).addScaledVector(top, -0.07), hold), sh = v[16]!.copy(pel).addScaledVector(up, 0.43).addScaledVector(rt, sgn * 0.17);
      const eh = v[17]!.copy(R).multiplyScalar(sgn * 0.7).addScaledVector(F, -0.5).addScaledVector(U, -0.5); if (q[RIF]! > 0.9) eh.set(0, -1, 0).addScaledVector(R, sgn * 0.45);
      this.limbIK('upper', 'fore', two + i, sh, hand, UPPER, FORE, eh, v[14]!.copy(F).addScaledVector(U, 0.3));
      const grip = this.world(v[18]!, q, i ? GR : GL), tip = this.world(v[19]!, q, i ? TR : TL); if (i) s.tipR.copy(tip); else s.tipL.copy(tip);
      this.place('pole', gear + i, grip, tip.sub(grip), v[14]!.copy(U).addScaledVector(F, 0.7));
    }
  }
}
