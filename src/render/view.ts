import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { T } from '../data/tuning';
import { Course, type CoursePoint } from '../sim/course';
import { clamp, lerp, smooth } from '../sim/math';
import type { Race } from '../sim/race';
import { AoPass } from './ao';
import { Athletes } from './athletes';
import { Effects } from './effects';
import { LOOK, QUALITY, type Quality } from './look';
import { TARGET_Y, World } from './world';

export type CameraMode = 'chase' | 'close' | 'heli';
export const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'heli'];
const GRADE = {
  uniforms: { tDiffuse: { value: null }, tight: { value: 0 }, warm: { value: 1 } },
  vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse; uniform float tight; void main(){ vec4 c=texture2D(tDiffuse,u); float l=dot(c.rgb,vec3(.3,.59,.11));
    c.rgb=mix(vec3(l),c.rgb,1.12); c.rgb*=mix(vec3(.95,.99,1.07),vec3(1.012,1.,.985),smoothstep(.15,.85,l)); vec2 q=u-.5; c.rgb*=1.-dot(q,q)*(.42+tight*1.1); gl_FragColor=c; }`,
};

export class View {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(58, 1, 0.3, 3200);
  readonly world: World; readonly athletes = new Athletes(); readonly effects: Effects;
  mode: CameraMode = 'chase'; quality: Quality = 'medium'; scope = 0; shake = 0; resolution = 1; frameMs = 16.7;
  reducedShake = false;
  private composer!: EffectComposer; private grade!: ShaderPass; private race: Race | null = null;
  private pos = new THREE.Vector3(0, 6, 20); private look = new THREE.Vector3(); private wantPos = new THREE.Vector3(); private wantLook = new THREE.Vector3(); private focus = new THREE.Vector3(); private eye = new THREE.Vector3(); private aimAt = new THREE.Vector3(); private hp = new THREE.Vector3();
  private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }; private q: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 };
  private time = 0; private fov = 58; private snap = true; private orbit = 0; private breath = 0; private resT = 0; private w = 0; private h = 0; private finishT = 0; private dodge = 0;

  constructor(canvas: HTMLCanvasElement, course: Course) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const r = this.renderer; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = LOOK.exposure; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.world = new World(this.scene, course); this.effects = new Effects(QUALITY.medium.flakes);
    this.scene.add(this.athletes.group, this.effects.group);
    this.athletes.onPush = (a, x, y, z, fx, fz, side) => { const near = Math.hypot(x - this.pos.x, z - this.pos.z) < 45; this.effects.push(a, x, y, z, fx, fz, side, course.at(course.slope, a.s) * (a.phase === 'penalty' ? 0 : 1), near); };
    this.setQuality('medium');
  }
  setRace(race: Race): void { this.race = race; this.athletes.setRace(race); this.effects.reset(); for (let l = 0; l < T.course.lanes; l++) for (let i = 0; i < 5; i++) this.world.setTarget(l, i, false); this.cut(); this.scope = 0; }
  cut(): void { this.snap = true; }

  setQuality(q: Quality): void {
    this.quality = q; const Q = QUALITY[q]; this.world.setQuality(q); this.effects.setFlakes(Q.flakes);
    this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa, depthTexture: Q.ao ? new THREE.DepthTexture(4, 4) : null });
    this.composer = new EffectComposer(this.renderer, rt); this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (Q.ao) this.composer.addPass(new AoPass(this.camera));
    if (Q.bloom) this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 2.2));
    this.composer.addPass(new OutputPass()); this.grade = new ShaderPass(GRADE); this.composer.addPass(this.grade);
    this.w = 0; this.resolution = 1; this.resize();
  }
  private resize(): void {
    const w = window.innerWidth, h = window.innerHeight, pr = Math.min(window.devicePixelRatio, QUALITY[this.quality].dpr) * this.resolution;
    if (w === this.w && h === this.h && Math.abs(this.renderer.getPixelRatio() - pr) < 0.01) return;
    this.w = w; this.h = h; this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(pr); this.composer.setSize(w, h); this.camera.aspect = w / h;
  }
  /** Lowers resolution when frames are slow, raises it again when there is room. */
  private adapt(ms: number): void {
    if (ms > 200) return; this.frameMs += (ms - this.frameMs) * 0.05; this.resT += ms / 1000; if (this.resT < 1.5) return; this.resT = 0;
    if (this.frameMs > 19.5 && this.resolution > 0.6) this.resolution = Math.max(0.6, this.resolution - 0.1); else if (this.frameMs < 17.2 && this.resolution < 1) this.resolution = Math.min(1, this.resolution + 0.05);
  }

  /** menu: slow flight over the venue */
  private menuCamera(dt: number): void {
    this.orbit += dt * 0.035; const a = this.orbit; this.wantPos.set(24 + Math.cos(a) * 10, 5.6 + Math.sin(a * 1.7) * 1.4, 9 + Math.sin(a) * 4); this.wantLook.set(-46, 5.2, 14 + Math.sin(a * 0.8) * 5); this.fov = 52;
    this.pos.copy(this.wantPos); this.look.copy(this.wantLook);
  }
  private raceCamera(race: Race, alpha: number, dt: number): void {
    const a = race.player ?? race.athletes[0]!, c = race.course, p = this.p, q = this.q, pen = a.phase === 'penalty';
    const s = a.phase === 'wait' ? 0 : lerp(a.prevS, a.s, alpha), d = lerp(a.prevD, a.d, alpha), pp = lerp(a.prevP, a.penaltyP, alpha);
    if (pen) { c.penaltyPoint(pp, d, p); c.penaltyPoint(pp + 3.5, 0, q); } else { c.point(s, d, p); c.point(s + 7, d * 0.55, q); }
    const speed = clamp((a.v - 4) / 10, 0, 1); let fx = p.tx * 0.55 + q.tx * 0.45, fz = p.tz * 0.55 + q.tz * 0.45; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const low = a.tucking ? 0.35 : 0; let back = 5.1, up = 2.25 - low, ahead = 9, wantFov = lerp(56, 74, speed);
    if (this.mode === 'close') { back = 3.0; up = 1.75 - low; wantFov += 6; } else if (this.mode === 'heli') { back = 15; up = 12; ahead = 10; wantFov = 44; }
    this.wantPos.set(p.x - fx * back - fz * 0.35, p.y + up - (pen ? 0 : p.slope) * back, p.z - fz * back + fx * 0.35);
    this.wantLook.set(p.x + fx * ahead, p.y + 1.0 + (pen ? 0 : clamp((c.at(c.y, s + ahead) - p.y), -3, 3)) * 0.9, p.z + fz * ahead);
    // A rival close behind would hide the skier: slide the camera out and up.
    let block = 0; if (a.phase !== 'penalty') for (const o of race.athletes) { if (o === a || o.phase === 'wait' || o.phase === 'gone' || o.phase === 'penalty') continue; let gap = a.s - o.s; if (gap < -300) gap += c.length; if (gap > 0.6 && gap < back + 3 && Math.abs(o.d - a.d) < 1.6) block = 1; }
    this.dodge += (block - this.dodge) * Math.min(1, dt * 2.6); const side = a.d > 1.5 ? -1 : 1;
    this.wantPos.x += -fz * 1.5 * this.dodge * side; this.wantPos.z += fx * 1.5 * this.dodge * side; this.wantPos.y += 1.15 * this.dodge;
    if (a.phase === 'finished') { this.finishT += dt; const k = smooth(0, 1.2, this.finishT), o = Math.PI - 2.35 * smooth(0, 3, this.finishT) - this.finishT * 0.06; this.wantPos.lerp(this.eye.set(p.x + Math.cos(o) * 5.4, p.y + 1.65, p.z - Math.sin(o) * 5.4), k); this.wantLook.lerp(this.eye.set(p.x, p.y + 1.25, p.z), k); wantFov = 50; } else this.finishT = 0;
    if (a.phase === 'approach' || a.phase === 'leave') { this.wantPos.y += 0.35; }
    // Mat: move behind the shoulder, then into the sight.
    const shooting = a.phase === 'setup' || a.phase === 'shoot' || (a.phase === 'pack' && a.phaseT < 0.35);
    if (shooting || a.phase === 'pack') { const st = a.shoot.standing; this.wantPos.set(p.x + 0.9, p.y + (st ? 2.0 : 1.35), p.z + 3.9); this.wantLook.set(p.x + 0.1, p.y + (st ? 1.15 : 0.55), p.z - 6); wantFov = 48; }
    const stiff = shooting ? 3.4 : a.phase === 'pack' || a.phase === 'leave' || a.phase === 'approach' ? 4.2 : this.mode === 'heli' ? 3 : 9.5;
    if (this.snap) { this.pos.copy(this.wantPos); this.look.copy(this.wantLook); this.fov = wantFov; this.snap = false; }
    else {
      // Keep up with the skier exactly along the track; only the swing is smoothed.
      const k = 1 - Math.exp(-stiff * dt); this.pos.x += p.tx * a.v * dt * (shooting ? 0 : 0.93); this.pos.z += p.tz * a.v * dt * (shooting ? 0 : 0.93); this.pos.lerp(this.wantPos, k); this.look.lerp(this.wantLook, 1 - Math.exp(-stiff * 1.25 * dt)); this.fov += (wantFov - this.fov) * (1 - Math.exp(-3.2 * dt));
    }
    if (this.mode === 'heli' && !shooting) return;
    const g = this.world.ground(this.pos.x, this.pos.z).h + 0.7; if (this.pos.y < g) this.pos.y = g;
  }

  update(dt: number, alpha: number, menu: boolean, ms: number, paused = false): void {
    const t0 = this.race; this.adapt(ms); this.resize(); if (!t0) return; const race = t0, a = race.player;
    this.time += dt;
    if (menu) this.menuCamera(dt); else this.raceCamera(race, alpha, dt);
    const wantScope = !menu && a && (a.phase === 'shoot' || (a.phase === 'setup' && a.phaseT > (a.shoot.standing ? 1.5 : 2.2))) ? 1 : 0;
    this.scope = clamp(this.scope + Math.sign(wantScope - this.scope) * dt * 1.9, 0, 1);
    const cam = this.camera; cam.position.copy(this.pos); cam.up.set(0, 1, 0); let fov = this.fov; this.focus.copy(this.look).lerp(this.pos, 0.45);
    if (this.scope > 0 && a) {
      const st = a.shoot, k = smooth(0, 1, this.scope), x = this.world.laneX[Math.max(0, st.lane)]!, sh = 1;
      this.eye.set(x, st.standing ? 1.5 : 0.42, T.course.matD + 0.15);
      this.aimAt.set(x + (st.aimX + (st.swayX + st.recoilX) * sh) / 1000, TARGET_Y + (st.aimY + (st.swayY + st.recoilY) * sh) / 1000, T.course.targetD);
      cam.position.lerp(this.eye, k); this.look.y += 0; this.hp.copy(this.look).lerp(this.aimAt, k); cam.lookAt(this.hp); fov = Math.exp(lerp(Math.log(fov), Math.log(1.26), k * k)); this.focus.lerp(this.aimAt, k);
    } else {
      if (this.shake > 0 && !this.reducedShake) { const s = this.shake * 0.05; cam.position.x += Math.sin(this.time * 61) * s; cam.position.y += Math.sin(this.time * 73) * s; }
      cam.lookAt(this.look);
      if (!menu && a && !this.reducedShake) cam.rotateZ(-clamp((a.phase === 'ski' ? race.course.at(race.course.k, a.s) : 0) * a.v * a.v * 0.006, -0.07, 0.07));
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    this.athletes.hidePlayer = this.scope > 0.5; this.world.showZone(a && this.scope > 0.5 && !a.shoot.standing ? a.shoot.lane : -1);
    this.athletes.update(race, alpha, dt, this.time, cam.position);
    if (!paused) this.particles(race, dt, cam.position);
    this.world.wind.value += (race.wind - this.world.wind.value) * Math.min(1, dt * 4);
    this.world.update(dt, this.focus, cam.position, this.scope > 0.8); this.effects.setSnowVisible(this.scope < 0.5);
    this.effects.update(paused ? 0 : dt, cam.position, race.wind, this.h * this.renderer.getPixelRatio());
    this.grade.uniforms.tight!.value = !menu && a && a.phase !== 'wait' ? clamp((a.pulse - 150) / 45, 0, 1) * (0.5 + 0.5 * Math.exp(-a.heart * 5)) * 0.7 : 0;
    this.renderer.info.reset(); this.composer.render(dt);
  }
  private particles(race: Race, dt: number, cam: THREE.Vector3): void {
    this.breath += dt;
    for (const o of race.athletes) {
      if (o.phase === 'gone' || o.phase === 'wait') continue; const w = this.athletes.position(o.id, this.hp); if (Math.hypot(w.x - cam.x, w.z - cam.z) > 38) continue;
      const pt = o.phase === 'penalty' ? race.course.penaltyPoint(o.penaltyP, o.d, this.q) : race.course.point(o.s, o.d, this.q);
      if (o.phase === 'ski' && (o.tucking || o.braking || o.drift > 0.1 || o.crashT > 0 || pt.slope < -0.05)) this.effects.glide(o, dt, w.x, w.y, w.z, pt.tx, pt.tz, pt.slope);
      // Visible breath, faster with a higher pulse.
      const rate = lerp(0.45, 1.25, clamp((o.pulse - 80) / 110, 0, 1)), ph = (this.time * rate + o.id * 0.37) % 1;
      if (ph < 0.3 && Math.random() < dt * 26 && !(o.isPlayer && this.scope > 0.3)) { const hy = o.phase === 'shoot' && !o.shoot.standing ? 0.4 : o.tucking ? 1.0 : 1.5; this.effects.spawn(1, w.x + pt.tx * 0.42, w.y + hy, w.z + pt.tz * 0.42, pt.tx * (o.v * 0.72 + 0.6), 0.1, pt.tz * (o.v * 0.72 + 0.6), 0.09, 0.2, 0.9); }
    }
  }
  get stats(): { calls: number; tris: number; res: number } { const i = this.renderer.info.render; return { calls: i.calls, tris: i.triangles, res: this.resolution }; }
}
