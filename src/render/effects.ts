import * as THREE from 'three';
import type { Athlete } from '../sim/athlete';
import type { Lighting } from './look';

const MAX = 2000, MARKS = 2600, STREAKS = 420, FLAKES = 7000;
/** Pooled particles, falling snow and ski marks. Nothing is allocated while racing. */
export class Effects {
  readonly group = new THREE.Group();
  private pos = new Float32Array(MAX * 3); private vel = new Float32Array(MAX * 3); private data = new Float32Array(MAX * 4); private life = new Float32Array(MAX); private kind = new Uint8Array(MAX);
  private head = 0; private pts: THREE.Points; private snow: THREE.Points; private marks: THREE.InstancedMesh; private mark = 0;
  private m = new THREE.Matrix4(); private snowMat: THREE.ShaderMaterial; private ptMat: THREE.ShaderMaterial;
  private streaks: THREE.LineSegments; private streakMat: THREE.ShaderMaterial;
  private slant = 0; private windX = 0; private carve = 0;

  constructor(flakes: number) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('d', new THREE.BufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    this.ptMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 900 }, lum: { value: 1 } },
      vertexShader: 'attribute vec4 d; varying float a; varying float c; uniform float h; void main(){ c=d.z; vec4 p=modelViewMatrix*vec4(position,1.); a=d.y*smoothstep(.8,mix(1.6,5.5,step(.5,d.z)),-p.z); gl_Position=projectionMatrix*p; gl_PointSize=a<=0.?0.:min(160.,d.x*h*projectionMatrix[1][1]*.5/-p.z); }',
      fragmentShader: 'uniform float lum; varying float a; varying float c; void main(){ float r=length(gl_PointCoord-.5)*2.; float s=smoothstep(1.,.1,r); gl_FragColor=vec4(mix(vec3(.93,.96,1.),vec3(1.,.93,.84),c)*lum,a*s);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.pts = new THREE.Points(g, this.ptMat); this.pts.frustumCulled = false; this.pts.renderOrder = 5;
    const sg = new THREE.BufferGeometry(), sp = new Float32Array(FLAKES * 3); for (let i = 0; i < sp.length; i++) sp[i] = Math.abs(Math.sin(i * 91.7) * 43758.5) % 1; sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setDrawRange(0, flakes);
    this.snowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, w: { value: 0 }, h: { value: 900 }, lum: { value: 1 }, big: { value: 1 } },
      vertexShader: 'uniform float t,w,h,big; uniform vec3 c; varying float a; void main(){ vec3 B=vec3(44.,22.,44.); vec3 q=position*B; q.y-=t*(1.1+position.x*.8); q.x+=w+sin(t*.9+position.z*40.)*.5; q.z+=cos(t*.7+position.x*40.)*.5; q=mod(q-c+B*.5,B)-B*.5+c; vec4 p=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*p; float z=-p.z; a=smoothstep(.6,3.,z)*(1.-smoothstep(12.,22.,z))*.75; gl_PointSize=clamp(.034*big*h*projectionMatrix[1][1]*.5/z,1.,9.); }',
      fragmentShader: 'uniform float lum; varying float a; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(1.,.985,.97)*lum,a*smoothstep(1.,.2,r)); }' });
    this.snow = new THREE.Points(sg, this.snowMat); this.snow.frustumCulled = false; this.snow.renderOrder = 6;
    const mg = new THREE.PlaneGeometry(0.17, 1, 1, 1).rotateX(-Math.PI / 2);
    this.marks = new THREE.InstancedMesh(mg, grooveMaterial(), MARKS);
    this.marks.instanceMatrix.array.fill(0); this.marks.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.marks.frustumCulled = false; this.marks.renderOrder = 1;
    // The same falling snow seen at speed: every flake becomes a short line along the camera's path.
    const lg = new THREE.BufferGeometry(), lp = new Float32Array(STREAKS * 6), le = new Float32Array(STREAKS * 2);
    for (let i = 0; i < STREAKS; i++) { for (let q = 0; q < 6; q++) lp[i * 6 + q] = Math.abs(Math.sin((i * 3 + (q % 3)) * 57.31) * 24634.6) % 1; le[i * 2 + 1] = 1; }
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('e', new THREE.BufferAttribute(le, 1));
    this.streakMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, v: { value: new THREE.Vector3() }, k: { value: 0 } },
      vertexShader: 'attribute float e; uniform float t,k; uniform vec3 c,v; varying float a; void main(){ vec3 B=vec3(26.,11.,26.); vec3 q=position*B; q.y-=t*(1.1+position.x*.8); q=mod(q-c+B*.5,B)-B*.5+c; q+=v*e; vec4 p=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*p; float z=-p.z; a=k*smoothstep(1.4,4.,z)*(1.-smoothstep(8.,13.,z))*(1.-e*.75); }',
      fragmentShader: 'varying float a; void main(){ gl_FragColor=vec4(1.,.99,.97,a); }' });
    this.streaks = new THREE.LineSegments(lg, this.streakMat); this.streaks.frustumCulled = false; this.streaks.renderOrder = 6; this.streaks.visible = false;
    this.group.add(this.marks, this.pts, this.snow, this.streaks);
  }
  reset(): void { this.marks.instanceMatrix.array.fill(0); this.marks.instanceMatrix.needsUpdate = true; this.life.fill(0); this.data.fill(0); }
  setLight(L: Lighting): void { this.ptMat.uniforms.lum!.value = this.snowMat.uniforms.lum!.value = L.dust; this.snowMat.uniforms.big!.value = L.snow[1]; this.slant = L.snow[2]; }
  setFlakes(n: number): void { this.snow.geometry.setDrawRange(0, n); }

  /** kind 0 falls like snow, 1 floats like breath */
  spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, alpha: number, life: number): void {
    const i = this.head; this.head = (i + 1) % MAX; const j = i * 3, k = i * 4;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.data[k] = size; this.data[k + 1] = alpha; this.data[k + 2] = kind; this.data[k + 3] = alpha / life; this.life[i] = life; this.kind[i] = kind;
  }
  burst(x: number, y: number, z: number, dx: number, dz: number, power: number, n: number): void {
    for (let i = 0; i < n; i++) { const r = Math.random; this.spawn(0, x + (r() - 0.5) * 0.4, y + 0.04, z + (r() - 0.5) * 0.4, dx * power * r() + (r() - 0.5) * power * 0.6, (0.4 + r()) * power * 0.55, dz * power * r() + (r() - 0.5) * power * 0.6, 0.05 + r() * 0.13, 0.55, 0.35 + r() * 0.5); }
  }
  push(a: Athlete, x: number, y: number, z: number, fx: number, fz: number, side: number, slope: number, near: boolean): void {
    if (near) this.burst(x, y, z, -fz * side - fx * 0.3, fx * side - fz * 0.3, 0.7 + a.effort * 0.35, 2 + a.effort * 2);
    // A skating mark points a little outwards from the direction of travel.
    const ang = a.technique === 'offset' ? 0.36 : 0.2, c = Math.cos(ang), s = Math.sin(ang) * side, dx = fx * c - fz * s, dz = fz * c + fx * s, len = Math.min(5, a.v * 0.62);
    this.addMark(x - dx * len * 0.35, y + slope * -len * 0.35, z - dz * len * 0.35, dx, dz, slope, len);
  }
  private addMark(x: number, y: number, z: number, dx: number, dz: number, slope: number, len: number): void {
    const e = this.m.elements, n = Math.hypot(1, slope); e[0] = -dz; e[1] = 0; e[2] = dx; e[3] = 0; e[4] = 0; e[5] = 1; e[6] = 0; e[7] = 0; e[8] = -dx * len / n; e[9] = -slope * len / n; e[10] = -dz * len / n; e[11] = 0; e[12] = x; e[13] = y + 0.045; e[14] = z; e[15] = 1;
    this.marks.setMatrixAt(this.mark, this.m); this.mark = (this.mark + 1) % MARKS; this.marks.instanceMatrix.needsUpdate = true;
  }
  /** Continuous spray and parallel tracks while gliding, sliding or braking. */
  glide(a: Athlete, dt: number, x: number, y: number, z: number, fx: number, fz: number, slope: number): void {
    const hard = a.braking ? 1.4 : a.drift > 0.15 ? 1.2 : a.crashT > T_SLIDE ? 2 : a.v > 7 ? Math.min(1.3, (a.v - 7) * 0.2) : 0; if (!hard) return;
    this.carve += dt * 60 * hard; while (this.carve > 1) { this.carve--; const s = Math.random() < 0.5 ? -1 : 1; this.burst(x - fz * s * 0.16 - fx * 0.5, y, z + fx * s * 0.16 - fz * 0.5, -fz * s * 0.5 - fx * 0.2, fx * s * 0.5 - fz * 0.2, 0.8 + hard * 0.9, 1); }
    if (Math.floor(a.s * 0.7) !== Math.floor(a.prevS * 0.7)) for (const s of [-0.15, 0.15]) this.addMark(x - fz * s, y, z + fx * s, fx, fz, slope, 1.5);
  }
  update(dt: number, cam: THREE.Vector3, wind: number, height: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i]! <= 0) continue; const j = i * 3, k = i * 4, b = this.kind[i] === 1; this.life[i]! -= dt;
      this.vel[j + 1]! += (b ? 0.12 : -4.2) * dt; const drag = Math.exp(-(b ? 1.8 : 1.4) * dt); this.vel[j]! *= drag; this.vel[j + 2]! *= drag;
      this.pos[j]! += (this.vel[j]! + wind * 0.15) * dt; this.pos[j + 1]! += this.vel[j + 1]! * dt; this.pos[j + 2]! += this.vel[j + 2]! * dt;
      this.data[k]! += (b ? 0.55 : 0.12) * dt; this.data[k + 1] = this.life[i]! <= 0 ? 0 : Math.max(0, this.data[k + 1]! - this.data[k + 3]! * dt);
    }
    this.pts.geometry.getAttribute('position').needsUpdate = true; this.pts.geometry.getAttribute('d').needsUpdate = true;
    this.windX += (wind * 0.8 + this.slant) * dt; const u = this.snowMat.uniforms; u.t!.value += dt; u.w!.value = this.windX; (u.c!.value as THREE.Vector3).copy(cam); u.h!.value = this.ptMat.uniforms.h!.value = height;
  }
  /** vx..vz is the camera's own speed in m/s, k from 0 to 1 is how strongly speed shows */
  speed(vx: number, vy: number, vz: number, k: number, shutter: number, cam: THREE.Vector3): void {
    this.streaks.visible = k > 0.02; if (!this.streaks.visible) return; const u = this.streakMat.uniforms;
    (u.v!.value as THREE.Vector3).set(vx, vy, vz).multiplyScalar(shutter); (u.c!.value as THREE.Vector3).copy(cam); u.t!.value = this.snowMat.uniforms.t!.value; u.k!.value = k * 0.5;
  }
  setSnowVisible(v: boolean): void { this.snow.visible = v; }
}
const T_SLIDE = 2.4;

/** A cut in the snow: two walls that catch or lose the sun, a cool floor and small ridges beside it. */
function grooveMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#e9eff7', roughness: 0.8, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); m.defines = { USE_UV: '' };
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGx;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGx=normalize(normalMatrix*(mat3(instanceMatrix)*vec3(1.,0.,0.)));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGx;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat gx=vUv.x*2.-1., ax=abs(gx); float fl=1.-smoothstep(.18,.42,ax); diffuseColor.rgb*=mix(vec3(1.),vec3(.70,.80,.95),fl); diffuseColor.a=(1.-smoothstep(.62,1.,ax))*smoothstep(0.,.06,vUv.y)*smoothstep(1.,.9,vUv.y)*.92;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+vGx*(sign(gx)*(-1.1*smoothstep(.12,.3,ax)*(1.-smoothstep(.36,.5,ax))+.5*smoothstep(.5,.66,ax)*(1.-smoothstep(.7,.95,ax)))));');
  };
  return m;
}
