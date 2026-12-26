import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { T } from '../data/tuning';
import { Course, type CoursePoint } from '../sim/course';
import { clamp, lerp, smooth } from '../sim/math';
import type { Athlete } from '../sim/athlete';
import type { Race } from '../sim/race';
import { AoPass } from './ao';
import { Athletes } from './athletes';
import { Effects } from './effects';
import { LIGHTS, QUALITY, type Light, type Quality } from './look';
import { TARGET_Y, World } from './world';

export type CameraMode = 'chase' | 'close' | 'heli' | 'side';
export const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'heli', 'side'];
const GRADE = {
  uniforms: { tDiffuse: { value: null }, tint: { value: new THREE.Vector3(1, 1, 1) }, tight: { value: 0 }, warm: { value: 0 }, sat: { value: 1 }, blur: { value: 0 } },
  vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse; uniform vec3 tint; uniform float tight,warm,sat,blur; void main(){ vec4 c=texture2D(tDiffuse,u);
    if(blur>.001){ vec2 r=u-vec2(.5,.52); float e=smoothstep(.16,.75,length(r)); vec3 s=c.rgb; for(int i=1;i<7;i++) s+=texture2D(tDiffuse,u-r*blur*e*float(i)/6.).rgb; c.rgb=s/7.; } float l=dot(c.rgb,vec3(.3,.59,.11));
    c.rgb=mix(vec3(l),c.rgb,1.12*sat); c.rgb*=mix(vec3(1.),vec3(1.1,1.02,.9),warm); c.rgb*=mix(vec3(.95,.99,1.07),vec3(1.012,1.,.985),smoothstep(.15,.85,l)); c.rgb*=tint; vec2 q=u-.5; c.rgb*=1.-dot(q,q)*(.42+tight*1.1); gl_FragColor=c; }`,
};

export class View {
  readonly renderer: THREE.WebGLRenderer; readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(58, 1, 0.3, 3200);
  readonly world: World; readonly athletes = new Athletes(); readonly effects: Effects;
  mode: CameraMode = 'chase'; quality: Quality = 'medium'; scope = 0; shake = 0; resolution = 1; frameMs = 16.7;
  reducedShake = false; lightName: Light = 'morning'; private env: THREE.WebGLRenderTarget | null = null;
  private face = new THREE.Vector3();
  private facing(cam: THREE.Camera): THREE.Vector3 { cam.getWorldDirection(this.face); this.face.y = 0; return this.face.normalize(); }
  /** development: look at the player from [angle, distance, height, aim height, field of view] */
  inspect: [number, number, number, number, number] | null = null;
  /** 0 to 1: the world holds its breath before the fifth shot */
  hush = 0; /** 0 to 1: colour lost after a miss */ dull = 0; /** 0 to 1: warm light after clean shooting */ glow = 0;
  private lastPos = new THREE.Vector3(); private vel = new THREE.Vector3(); private kickFov = 0; private slipT = 0;
  private composer!: EffectComposer; private grade!: ShaderPass; private race: Race | null = null;
  private pos = new THREE.Vector3(0, 6, 20); private look = new THREE.Vector3(); private wantPos = new THREE.Vector3(); private wantLook = new THREE.Vector3(); private focus = new THREE.Vector3(); private eye = new THREE.Vector3(); private aimAt = new THREE.Vector3(); private hp = new THREE.Vector3();
  private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }; private q: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 };
  private time = 0; private fov = 58; private snap = true; private orbit = 0; private breath = 0; private resT = 0; private w = 0; private h = 0; private finishT = 0; private dodge = 0;

  constructor(canvas: HTMLCanvasElement, course: Course) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const r = this.renderer; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.world = new World(this.scene, course, r); this.effects = new Effects(QUALITY.medium.flakes);
    this.scene.add(this.athletes.group, this.effects.group);
    this.setLight('morning'); World.prepare(this.scene);
    this.athletes.onPush = (a, x, y, z, fx, fz, side) => { const near = Math.hypot(x - this.pos.x, z - this.pos.z) < 45; this.effects.push(a, x, y, z, fx, fz, side, course.at(course.slope, a.s) * (a.phase === 'penalty' ? 0 : 1), near); };
    this.setQuality('medium');
  }
  /** Changes time of day and weather. The sky itself then lights the scene from all sides. */
  setLight(k: Light): void {
    this.lightName = k; const L = LIGHTS[k], r = this.renderer; r.toneMappingExposure = L.exposure; this.world.setLight(L); this.effects.setLight(L); this.applyFlakes();
    const pm = new THREE.PMREMGenerator(r), es = new THREE.Scene(); es.add(this.world.skyMesh.clone()); const old = this.env; this.env = pm.fromScene(es, 0.02, 0.1, 100); this.scene.environment = this.env.texture; this.scene.environmentIntensity = L.env; old?.dispose(); pm.dispose();
    this.grade?.uniforms.tint!.value.set(...L.tint);
  }
  private applyFlakes(): void { this.effects.setFlakes(Math.round(QUALITY[this.quality].flakes * LIGHTS[this.lightName].snow[0])); }
  setRace(race: Race): void { this.race = race; this.athletes.setRace(race); this.effects.reset(); for (let l = 0; l < T.course.lanes; l++) for (let i = 0; i < 5; i++) this.world.setTarget(l, i, false); this.cut(); this.scope = 0; }
  cut(): void { this.snap = true; }
  /** a short widening of the picture, used when passing somebody */
  surge(k: number): void { if (!this.reducedShake) this.kickFov = k; }

  setQuality(q: Quality): void {
    this.quality = q; const Q = QUALITY[q]; this.world.setQuality(q); this.applyFlakes();
    this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa, depthTexture: Q.ao ? new THREE.DepthTexture(4, 4) : null });
    this.composer = new EffectComposer(this.renderer, rt); this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (Q.ao) this.composer.addPass(new AoPass(this.camera));
    if (Q.bloom) this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 2.2));
    this.composer.addPass(new OutputPass()); this.grade = new ShaderPass(GRADE); this.composer.addPass(this.grade); this.grade.uniforms.tint!.value.set(...LIGHTS[this.lightName].tint);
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
    const K = T.camera, speed = clamp((a.v - K.slow) / (K.fast - K.slow), 0, 1), climb = pen || a.phase !== 'ski' ? 0 : smooth(0.02, 0.075, p.slope); let fx = p.tx * 0.55 + q.tx * 0.45, fz = p.tz * 0.55 + q.tz * 0.45; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const low = a.tucking ? K.tuckDrop : 0; let back = lerp(K.back[0], K.back[1], speed) - climb * K.climbClose, up = lerp(K.up[0], K.up[1], speed) - low - climb * 0.35, ahead = 9, wantFov = lerp(K.fov[0], K.fov[1], speed) + climb * K.climbFov;
    // Uphill the picture sinks and lifts with every push.
    up -= climb * K.climbHeave * (0.5 + a.effort * 0.35) * Math.sin(Math.PI * a.stroke);
    if (this.mode === 'close') { back = 3.0; up = 1.75 - low; wantFov += 6; } else if (this.mode === 'heli') { back = 15; up = 12; ahead = 10; wantFov = 44; }
    if (this.mode === 'side' && a.phase !== 'finished') { this.sideCamera(race, a.phase === 'penalty' ? null : s, d, speed); return; }
    this.wantPos.set(p.x - fx * back - fz * 0.35, p.y + up - (pen ? 0 : p.slope) * back, p.z - fz * back + fx * 0.35);
    this.wantLook.set(p.x + fx * ahead, p.y + (this.mode === 'heli' ? 1 : lerp(K.lookUp[0], K.lookUp[1], speed)) + (pen ? 0 : clamp((c.at(c.y, s + ahead) - p.y), -3, 3)) * 0.9, p.z + fz * ahead);
    // A rival close behind would hide the skier: slide the camera out and up.
    let block = 0; if (a.phase !== 'penalty') for (const o of race.athletes) { if (this.mode === 'side') break; if (o === a || o.phase === 'wait' || o.phase === 'gone' || o.phase === 'penalty') continue; let gap = a.s - o.s; if (gap < -300) gap += c.length; if (gap > 0.6 && gap < back + 3 && Math.abs(o.d - a.d) < 1.6) block = 1; }
    this.dodge += (block - this.dodge) * Math.min(1, dt * 2.6); const side = a.d > 1.5 ? -1 : 1;
    this.wantPos.x += -fz * 1.5 * this.dodge * side; this.wantPos.z += fx * 1.5 * this.dodge * side; this.wantPos.y += 1.15 * this.dodge;
    if (a.phase === 'finished') { this.finishT += dt; const k = smooth(0, 1.2, this.finishT), o = Math.PI - 2.35 * smooth(0, 3, this.finishT) - this.finishT * 0.06; this.wantPos.lerp(this.eye.set(p.x + Math.cos(o) * 5.4, p.y + 1.65, p.z - Math.sin(o) * 5.4), k); this.wantLook.lerp(this.eye.set(p.x, p.y + 1.25, p.z), k); wantFov = 50; } else this.finishT = 0;
    if (a.phase === 'approach' || a.phase === 'leave') { this.wantPos.y += 0.35; }
    // Mat: move behind the shoulder, then into the sight.
    const shooting = a.phase === 'setup' || a.phase === 'shoot' || (a.phase === 'pack' && a.phaseT < 0.35);
    if (shooting || a.phase === 'pack') { const st = a.shoot.standing; this.wantPos.set(p.x + 0.9, p.y + (st ? 2.0 : 1.35), p.z + 3.9); this.wantLook.set(p.x + 0.1, p.y + (st ? 1.15 : 0.55), p.z - 6); wantFov = 48; }
    if (a.phase === 'pack' && a.shoot.standing && a.stageMisses[a.stageMisses.length - 1] === 0) { /* clean standing stage: swing round to the face */ const o = smooth(0, 1.1, a.phaseT); this.wantPos.set(p.x + 2.2 * o + 0.9 * (1 - o), p.y + 1.5, p.z + lerp(3.9, -2.2, o)); this.wantLook.set(p.x, p.y + 1.2, p.z); wantFov = 44; }
    const stiff = shooting ? 3.4 : a.phase === 'pack' || a.phase === 'leave' || a.phase === 'approach' ? 4.2 : this.mode === 'heli' ? 3 : K.follow;
    if (this.snap) { this.pos.copy(this.wantPos); this.look.copy(this.wantLook); this.fov = wantFov; this.snap = false; }
    else {
      // Keep up with the skier exactly along the track; only the swing is smoothed.
      const k = 1 - Math.exp(-stiff * dt); this.pos.x += p.tx * a.v * dt * (shooting ? 0 : 0.93); this.pos.z += p.tz * a.v * dt * (shooting ? 0 : 0.93); this.pos.lerp(this.wantPos, k); this.look.lerp(this.wantLook, 1 - Math.exp(-stiff * 1.25 * dt)); this.fov += (wantFov - this.fov) * (1 - Math.exp(-3.2 * dt));
    }
    if (this.mode === 'heli' && !shooting) return;
    const g = this.world.ground(this.pos.x, this.pos.z).h + 0.7; if (this.pos.y < g) this.pos.y = g;
  }

  /** Rides on a rail beside the track, level with the skier. */
  private sideCamera(race: Race, s: number | null, d: number, speed: number): void {
    const c = race.course, K = T.camera, p = this.p, q = this.q; const a = race.player!;
    if (s === null) c.penaltyPoint(a.penaltyP, d + K.sideOut, q); else { const out = Math.min(d + K.sideOut, c.at(c.half, s) + 2.7); c.point(s + 0.6, out, q); }
    this.wantPos.set(q.x, Math.max(q.y, p.y) + K.sideUp, q.z); this.wantLook.set(p.x + p.tx * lerp(0.6, 1.8, speed), p.y + 1.0, p.z + p.tz * lerp(0.6, 1.8, speed));
    this.pos.copy(this.wantPos); if (this.snap) { this.look.copy(this.wantLook); this.snap = false; } else this.look.lerp(this.wantLook, 0.5); this.fov = lerp(50, 58, speed);
  }
  /** Fixed camera just after the finish line, for the replay. */
  private lineCamera(race: Race): void {
    const a = race.player!, c = race.course, p = this.p, q = this.q; c.point(a.s, a.d, p); c.point(4.6, 4.9, q);
    this.pos.set(q.x, q.y + 1.05, q.z); this.look.set(p.x, p.y + 1.0, p.z); this.fov = clamp((2 * Math.atan(1.9 / Math.max(2, this.pos.distanceTo(this.look))) * 180) / Math.PI, 7, 52);
  }

  update(dt: number, alpha: number, menu: boolean, ms: number, paused = false, replay: Race | null = null): void {
    const t0 = replay ?? this.race; this.adapt(ms); this.resize(); if (!t0) return; const race = t0, a = race.player;
    this.time += dt;
    if (this.inspect && a) { const [o, l, h, t, f] = this.inspect, q = this.athletes.position(a.id, this.hp); race.course.point(a.s, a.d, this.p); const b = Math.atan2(this.p.tz, this.p.tx) + o; this.pos.set(q.x + Math.cos(b) * l, q.y + h, q.z + Math.sin(b) * l); this.look.set(q.x, q.y + t, q.z); this.fov = f; } else if (replay) this.lineCamera(race); else if (menu) this.menuCamera(dt); else this.raceCamera(race, alpha, dt);
    const wantScope = !menu && a && (a.phase === 'shoot' || (a.phase === 'setup' && a.phaseT > T.shoot.setup[a.shoot.standing ? 1 : 0] - T.shoot.sightLead - 0.25)) ? 1 : 0;
    this.scope = clamp(this.scope + Math.sign(wantScope - this.scope) * dt * 1.9, 0, 1);
    if (this.inspect) this.scope = 0;
    const cam = this.camera; cam.position.copy(this.pos); cam.up.set(0, 1, 0); let fov = this.fov; this.focus.copy(this.look).lerp(this.pos, 0.45);
    if (this.scope > 0 && a) {
      const st = a.shoot, k = smooth(0, 1, this.scope), x = this.world.laneX[Math.max(0, st.lane)]!, sh = 1;
      this.eye.set(x, st.standing ? 1.5 : 0.42, T.course.matD + 0.15);
      this.aimAt.set(x + (st.aimX + (st.swayX + st.recoilX) * sh) / 1000, TARGET_Y + (st.aimY + (st.swayY + st.recoilY) * sh) / 1000, T.course.targetD);
      cam.position.lerp(this.eye, k); this.look.y += 0; this.hp.copy(this.look).lerp(this.aimAt, k); cam.lookAt(this.hp); fov = Math.exp(lerp(Math.log(fov), Math.log(1.26), k * k)); this.focus.lerp(this.aimAt, k);
    } else {
      if (!this.reducedShake && !replay && !menu && a) {
        // Snow under fast skis shakes the camera; losing the edge shakes it hard.
        const K = T.camera, on = a.phase === 'ski' && this.mode !== 'heli', v01 = on ? clamp((a.v - K.slow * 1.6) / (K.fast - K.slow * 1.6), 0, 1) : 0; this.slipT += ((on ? clamp(a.slip, 0, 1) : 0) - this.slipT) * Math.min(1, dt * 12);
        const s = this.shake * 0.05 + v01 * v01 * K.rumble + this.slipT * K.slipShake; if (s > 0.0005) { const t = this.time; cam.position.x += (Math.sin(t * 61) + Math.sin(t * 37.3)) * 0.6 * s; cam.position.y += (Math.sin(t * 73) + Math.sin(t * 43.7)) * 0.6 * s; }
        if (this.kickFov > 0) { fov += this.kickFov; this.kickFov = Math.max(0, this.kickFov - dt * 14); }
      }
      cam.lookAt(this.look);
      if (!menu && a && !this.reducedShake && !replay && this.mode !== 'side') { const K = T.camera; cam.rotateZ(-clamp((a.phase === 'ski' ? race.course.at(race.course.k, a.s) : 0) * a.v * a.v * K.roll, -K.rollMax, K.rollMax) + (a.crashT > T.corner.crashTime - 0.9 ? Math.sin((T.corner.crashTime - a.crashT) * 9) * 0.16 : 0)); }
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    cam.fov = fov; cam.updateProjectionMatrix();
    // Slides the picture up a little, so that the skis stay clear of the standings at the bottom.
    if (!menu && !replay && !this.inspect && this.mode !== 'heli') { cam.projectionMatrix.elements[9]! -= T.camera.lift * (1 - this.scope); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); }
    cam.updateMatrixWorld();
    this.athletes.hidePlayer = this.scope > 0.5; this.world.showZone(a && this.scope > 0.5 && !a.shoot.standing ? a.shoot.lane : -1);
    this.athletes.update(race, alpha, dt, this.time, cam.position, this.facing(cam), this.scope > 0.3 ? 1 : Math.max(0.3, Math.tan((cam.fov * Math.PI) / 360) / 0.55));
    if (!paused) this.particles(race, dt, cam.position);
    this.world.wind.value += (race.wind - this.world.wind.value) * Math.min(1, dt * 4);
    this.world.update(dt, this.focus, cam.position, this.face, this.scope > 0.8, a ? this.athletes.position(a.id, this.hp) : this.focus);
    this.world.life.update(dt, race, race.wind, this.h * this.renderer.getPixelRatio(), menu || !!replay);
    // The fifth shot: the crowd stands still.
    const wantHush = !menu && !replay && a && a.phase === 'shoot' && a.shoot.shots === 4 && a.shoot.bolt < 0.5 ? 1 : 0; this.hush += (wantHush - this.hush) * Math.min(1, dt * (wantHush ? T.feel.hushIn : 9)); if (this.hush > 0.05) this.world.cheer.value = lerp(this.world.cheer.value, -0.24, this.hush);
    this.dull = Math.max(0, this.dull - dt * T.feel.missFade); this.glow = Math.max(0, this.glow - dt * T.feel.cleanFade);
    this.feelSpeed(dt, a, menu || !!replay); this.effects.setSnowVisible(this.scope < 0.5);
    this.world.lamps.update(this.h * this.renderer.getPixelRatio());
    this.effects.update(paused ? 0 : dt, cam.position, race.wind, this.h * this.renderer.getPixelRatio());
    this.grade.uniforms.tight!.value = !menu && a && a.phase !== 'wait' ? clamp((a.pulse - 150) / 45, 0, 1) * (0.5 + 0.5 * Math.exp(-a.heart * 5)) * 0.7 + this.hush * (0.75 + 0.35 * a.shoot.heartKick) : 0;
    this.renderer.info.reset(); this.composer.render(dt);
  }
  /** Streaking snow, edge blur and colour, all driven by how fast the camera really moves. */
  private feelSpeed(dt: number, a: Athlete | null, off: boolean): void {
    const K = T.camera, u = this.grade.uniforms, cam = this.camera.position; if (dt > 0) { this.vel.subVectors(cam, this.lastPos).divideScalar(dt); if (this.vel.lengthSq() > 900) this.vel.set(0, 0, 0); } this.lastPos.copy(cam);
    const on = !off && a && this.scope < 0.05 && (a.phase === 'ski' || a.phase === 'penalty'), k = on ? clamp((a.v - K.slow * 1.5) / (K.fast - K.slow * 1.5), 0, 1) : 0;
    const vy = Math.min(5, Math.max(-5, this.vel.y)); this.effects.speed(on ? this.vel.x : 0, vy, on ? this.vel.z : 0, k, K.streak, cam);
    u.blur!.value = this.reducedShake || this.mode === 'heli' || this.mode === 'side' ? 0 : k * k * K.blur * 4; u.sat!.value = 1 - this.dull * 0.75; u.warm!.value = this.glow;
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
