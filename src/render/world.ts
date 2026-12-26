import * as THREE from 'three';
import { COUNTRIES } from '../data/countries';
import { T } from '../data/tuning';
import type { Course, CoursePoint } from '../sim/course';
import { clamp, lerp, smooth } from '../sim/math';
import { Rng } from '../sim/rng';
import { flagAtlas } from './flags';
import { box, fbm, instancedColors, merge, noise, paint, partMaterial } from './geo';
import { spectatorGeometry } from './body';
import { LOOK, QUALITY, type Quality } from './look';
import { treeKit } from './trees';

export const VENUE = 'FROSTVALE';
const SPONSORS: [string, string, string][] = [
  ['FROSTVALE', '#10233f', '#ffffff'], ['KALDEVAX', '#ff5a1f', '#ffffff'], ['NORDLYKT', '#ffffff', '#10233f'], ['PINEHOLT', '#0c6b52', '#ffffff'],
  ['ISBREKK', '#0f7fd0', '#ffffff'], ['VINTERRO', '#ffc52e', '#10233f'], ['STILLSKOG', '#e8eef6', '#c8202f'], ['COLD RANGE', '#c8202f', '#ffffff'],
];
export const TARGET_Y = 0.95;
const CROWD_NEAR = 44; // most spectators drawn in full detail at once
const NOISE_GLSL = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`;

export class World {
  readonly group = new THREE.Group();
  readonly time = { value: 0 };
  readonly cheer = { value: 0 };
  readonly wind = { value: 0 };
  readonly sun: THREE.DirectionalLight;
  private cells: { x: number; z: number; near: THREE.InstancedMesh; trunk: THREE.InstancedMesh; far: THREE.InstancedMesh }[] = [];
  skyMesh!: THREE.Mesh; private closeMesh!: THREE.InstancedMesh; private closeA!: THREE.InstancedBufferAttribute; private closeB!: THREE.InstancedBufferAttribute; private crowdBase!: Float32Array; private crowdCol!: Float32Array; private crowdShare = 1; private lodDir = new THREE.Vector3(); private lodAt = new THREE.Vector3(); private lodT = 0;
  private treeNear = 110; private holes!: THREE.InstancedMesh;
  private crowdMesh!: THREE.InstancedMesh; private crowdTotal = 0;
  private zone!: THREE.InstancedMesh; private covers!: THREE.InstancedMesh; private coverAngle!: Float32Array; private coverGoal!: Float32Array;
  private m4 = new THREE.Matrix4(); private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 };
  readonly laneX: number[] = [];

  constructor(scene: THREE.Scene, private course: Course, private renderer: THREE.WebGLRenderer) {
    scene.fog = new THREE.FogExp2(LOOK.fog, LOOK.fogDensity);
    this.sun = new THREE.DirectionalLight(LOOK.sunColor, LOOK.sunIntensity);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -46; sc.right = sc.top = 46; sc.near = 1; sc.far = 320;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.2;
    scene.add(this.sun, this.sun.target, new THREE.HemisphereLight(LOOK.skyLight, LOOK.groundLight, LOOK.hemiIntensity), this.group);
    for (let i = 0; i < T.course.lanes; i++) this.laneX.push(course.point(course.laneS(i), 0, this.p).x);
    this.sky(); this.terrain(); this.track(); this.mountains(); this.forest(); this.stadium(); this.range(); this.crowd(); this.flags();
  }

  private boxDist(x: number, z: number): number {
    return Math.hypot(Math.max(-122 - x, 0, x - 46), Math.max(-64 - z, 0, z - 40));
  }
  /** Ground height and distance to the nearest piece of track. */
  ground(x: number, z: number): { h: number; dist: number; half: number } {
    const c = this.course; let sw = 0, sh = 0, best = 1e9, bi = 0;
    for (let i = 0; i < c.n; i += 3) {
      const dx = c.x[i]! - x, dz = c.z[i]! - z, d2 = dx * dx + dz * dz;
      const w = 1 / ((d2 + 6) * (d2 + 6)); sw += w; sh += w * c.y[i]!;
      if (d2 < best) { best = d2; bi = i; }
    }
    // Exact distance to the nearest segment.
    let dist = Math.sqrt(best);
    const j = bi, px = x - c.x[j]!, pz = z - c.z[j]!;
    const along = clamp(px * c.tx[j]! + pz * c.tz[j]!, -2, 2);
    dist = Math.hypot(px - c.tx[j]! * along, pz - c.tz[j]! * along);
    const near = c.y[j]! + c.slope[j]! * along;
    const half = c.half[j]!;
    const bd = this.boxDist(x, z), flat = 1 - smooth(0, 26, bd);
    let h = lerp(near, sh / sw, smooth(half + 2, half + 16, dist));
    const away = smooth(10, 120, Math.min(dist, bd + 8));
    h += away * ((fbm(x * 0.011 + 5, z * 0.011) - 0.42) * 34 + smooth(120, 420, Math.hypot(x + 30, z - 40)) * 26);
    h += smooth(half + 1, half + 6, dist) * (noise(x * 0.09, z * 0.09) - 0.5) * 0.28 * (1 - flat);
    h = lerp(h, 0, flat);
    h -= 0.8 * (1 - smooth(half + 5.2, half + 9.5, dist)) * (1 - flat);
    // Earth bank behind the targets.
    h += 5 * smooth(-62, -68, z) * (1 - smooth(-76, -92, z)) * smooth(-126, -112, x) * (1 - smooth(-46, -32, x));
    return { h, dist, half };
  }

  private sky(): void {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sun: { value: new THREE.Vector3(...LOOK.sunDir).normalize() }, zen: { value: new THREE.Color(LOOK.zenith) }, hor: { value: new THREE.Color(LOOK.horizon) }, glow: { value: new THREE.Color(LOOK.glow) }, time: this.time },
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 sun,zen,hor,glow; uniform float time; ${NOISE_GLSL}
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 c=mix(hor,zen,pow(smoothstep(0.,.75,y),.62));
        float s=max(dot(v,sun),0.); c=mix(c,glow,.55*pow(s,6.)*(1.-y)); c+=glow*(pow(s,60.)*.35+smoothstep(.99965,.9998,s)*9.);
        vec2 q=v.xz/(y+.18)*1.6+time*.004; float n=vn(q*vec2(1.,2.4))*.5+vn(q*vec2(2.3,5.))*.3+vn(q*vec2(5.,11.))*.2;
        c=mix(c,vec3(1.,.97,.94),smoothstep(.5,.85,n)*.5*smoothstep(.02,.25,y)); gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    const s = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), m); s.frustumCulled = false; s.renderOrder = -10; this.group.add(s); this.skyMesh = s;
  }

  /** Snow shared by terrain and track: drifts, sparkle, blue shade and groomed grooves. */
  private snow(track: boolean): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: track ? '#e9eff7' : '#eef3fa', roughness: 0.78, vertexColors: true });
    m.onBeforeCompile = (s) => {
      s.uniforms.uSun = { value: new THREE.Vector3(...LOOK.sunDir).normalize() };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; ${track ? 'attribute float across; attribute vec2 side; varying float vAc; varying vec2 vSide;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xyz; ${track ? 'vAc=across; vSide=side;' : ''}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform vec3 uSun; ${track ? 'varying float vAc; varying vec2 vSide;' : ''} ${NOISE_GLSL}`)
        .replace('#include <normal_fragment_maps>', `
          float camD=length(vViewPosition); vec2 wp=vWp.xz; vec3 bump=vec3(0.);
          ${track ? `vec2 al=vec2(-vSide.y,vSide.x); float along=dot(wp,al); float fine=1.-smoothstep(5.,17.,camD), worn=smoothstep(.35,.7,vn(vec2(vAc*.9,along*.13))*.6+vn(wp*1.7)*.4); fine*=1.-smoothstep(.7,2.,length(vec2(dFdx(vAc),dFdy(vAc)))*125.); bump.xz+=vSide*cos(vAc*125.)*.22*fine*(1.-worn*.8);
            { vec2 q=vec2(vAc*5.,along*.35); float e=.3; float n0=vn(q); bump.xz+=vSide*(n0-vn(q+vec2(e,0.)))*.22; q=vec2(vAc*13.,along*.9+vAc*sign(vAc)*2.); n0=vn(q); bump.xz+=vSide*(n0-vn(q+vec2(e,0.)))*.2*worn*(1.-smoothstep(12.,40.,camD)); }` : ''}
          { vec2 q=wp*${track ? '2.6' : '.9'}; float e=.2; float n0=vn(q); bump.x+=(n0-vn(q+vec2(e,0.)))*${track ? '.12' : '.8'}; bump.z+=(n0-vn(q+vec2(0.,e)))*${track ? '.12' : '.8'}; }
          { float f=1.-smoothstep(6.,30.,camD); vec2 q=wp*9.; float e=.25; float n0=vn(q); bump.x+=(n0-vn(q+vec2(e,0.)))*.16*f; bump.z+=(n0-vn(q+vec2(0.,e)))*.16*f; }
          normal=normalize(normal+(viewMatrix*vec4(bump,0.)).xyz);`)
        .replace('#include <opaque_fragment>', `
          { float f=1.-smoothstep(12.,55.,camD); vec2 q=vWp.xz*26.; vec2 id=floor(q); float r=h21(id); vec3 V=normalize(cameraPosition-vWp);
            float tw=fract(r*37.+dot(V,vec3(13.,7.,11.))*1.4); float spot=1.-smoothstep(.1,.42,length(fract(q)-.5));
            float lit=smoothstep(.25,.75,dot(outgoingLight,vec3(.33)));
            outgoingLight+=vec3(1.,.95,.88)*step(.972,r)*smoothstep(.8,1.,tw)*spot*f*lit*1.8;
            float rim=pow(1.-max(dot(normalize(vNormal),normalize(vViewPosition)),0.),3.); outgoingLight+=vec3(.10,.17,.30)*rim*.35; }
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `snow${track}`;
    return m;
  }

  private terrain(): void {
    const size = 860, seg = 215, cx = -30, cz = 40;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).translate(cx, 0, cz);
    const p = g.getAttribute('position'), col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const r = this.ground(p.getX(i), p.getZ(i)); p.setY(i, r.h);
      const v = 0.94 + 0.06 * noise(p.getX(i) * 0.05, p.getZ(i) * 0.05); col[i * 3] = v * 0.985; col[i * 3 + 1] = v * 0.995; col[i * 3 + 2] = v;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    // Cut into tiles that share their points, so that ground behind the camera is not drawn.
    const all = g.index!.array, tiles = 5, step = seg / tiles, mat = this.snow(false);
    for (let tz = 0; tz < tiles; tz++) for (let tx = 0; tx < tiles; tx++) {
      const idx: number[] = [], box = new THREE.Box3(), v = new THREE.Vector3(); for (let z = tz * step; z < (tz + 1) * step; z++) for (let x = tx * step; x < (tx + 1) * step; x++) for (let k = 0; k < 6; k++) { const i = all[(z * seg + x) * 6 + k]!; idx.push(i); box.expandByPoint(v.fromBufferAttribute(p, i)); }
      const part = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) part.setAttribute(k, a); part.setIndex(idx); part.boundingBox = box; part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(part, mat); m.receiveShadow = true; this.group.add(m);
    }
  }

  private ribbon(n: number, closed: boolean, at: (i: number) => { p: CoursePoint; half: number; bank: number }): THREE.BufferGeometry {
    const cols = [-1.0, -0.72, -0.42, -0.14, 0.14, 0.42, 0.72, 1.0], rows = closed ? n + 1 : n, W = cols.length + 6;
    const pos: number[] = [], ac: number[] = [], side: number[] = [], color: number[] = [], idx: number[] = [];
    for (let i = 0; i < rows; i++) {
      const { p, half, bank } = at(i % n), rx = -p.tz, rz = p.tx;
      const put = (d: number, y: number, shade: number): void => { pos.push(p.x + rx * d, p.y + y, p.z + rz * d); ac.push(d); side.push(rx, rz); color.push(shade * 0.98, shade * 0.99, shade); };
      const wob = (noise(i * 0.06, 3) - 0.5) * 0.3, wob2 = (noise(i * 0.06, 9) - 0.5) * 0.3;
      // The shoulder runs out until it meets the real ground, so the coarse terrain never cuts through it.
      const reach = bank > 0.5 ? 10 : 3.6, join = (d: number): number => (bank < 0.02 ? 0 : lerp(0, this.ground(p.x + rx * d, p.z + rz * d).h - p.y - 0.1, bank));
      const jl = join(-half - reach), jr = join(half + reach);
      put(-half - reach, jl, 1); put(-half - reach * 0.45 + wob, 0.03 + jl * 0.3 + bank * 0.12, 1); put(-half - 0.75 + wob, 0.03 + bank * (0.34 + wob * 0.3), 1);
      for (const q of cols) put(q * half, 0.03, 0.93 + 0.05 * Math.abs(q));
      put(half + 0.75 + wob2, 0.03 + bank * (0.34 + wob2 * 0.3), 1); put(half + reach * 0.45 + wob2, 0.03 + jr * 0.3 + bank * 0.12, 1); put(half + reach, jr, 1);
    }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j, b = a + W; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('across', new THREE.Float32BufferAttribute(ac, 1));
    g.setAttribute('side', new THREE.Float32BufferAttribute(side, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.setIndex(idx); g.computeVertexNormals();
    if (g.getAttribute('normal').getY(5) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
    return g;
  }

  private track(): void {
    const c = this.course, mat = this.snow(true);
    const main = this.ribbon(c.n, true, (i) => { c.point(i, 0, this.p); const half = c.half[i]!; return { p: this.p, half, bank: 1 - smooth(T.course.halfWidth + 0.3, T.course.stadiumHalfWidth - 0.5, half) }; });
    const n = 80, pen = this.ribbon(n, true, (i) => { c.penaltyPoint((i / n) * T.course.penaltyLength, 0, this.p); this.p.y = 0.012; return { p: this.p, half: T.course.penaltyHalfWidth, bank: 0 }; });
    for (const g of [main, pen]) { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m); }
  }

  private mountains(): void {
    // Light and haze are baked into the colours, so distant ranges cost one cheap draw call.
    const A = 300, R = 40, pos: number[] = [], col: number[] = [], idx: number[] = [], sun = new THREE.Vector3(...LOOK.sunDir).normalize();
    const haze = new THREE.Color(LOOK.fog), n = new THREE.Vector3(), rl: number[] = [];
    const H = (x: number, z: number): number => {
      const r = Math.hypot(x + 30, z - 40), e = smooth(390, 1700, r); let s = 0, a = 1, f = 0.00125, px = x + 900, pz = z - 300;
      for (let i = 0; i < 6; i++) { const v = 1 - Math.abs(noise(px * f, pz * f) * 2 - 1); s += a * v * v; f *= 2.17; a *= 0.45; const t = px; px = px * 0.8 - pz * 0.6 + 311; pz = t * 0.6 + pz * 0.8 + 97; }
      return 20 + e * Math.max(0, s - 0.42) * 400;
    };
    for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
      const t = (i / A) * Math.PI * 2, r = 385 + 2100 * Math.pow(j / R, 1.35), x = -30 + Math.cos(t) * r, z = 40 + Math.sin(t) * r, h = H(x, z), e = 9;
      pos.push(x, h, z); n.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
      const light = smooth(-0.05, 0.6, n.dot(sun)), rock = smooth(0.8, 0.62, n.y + (noise(x * 0.03, z * 0.03) - 0.5) * 0.22);
      col.push(1, 1, 1); rl.push(rock, light, clamp(0.1 + smooth(300, 2400, r) * 0.46 + (1 - smooth(10, 170, h)) * 0.36, 0, 0.92));
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const mm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    // Cliffs, gullies and snow fields come from noise in the shader, so the distant mesh can stay small.
    mm.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rl; varying vec3 vRl,vMw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRl=rl; vMw=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRl,vMw; ${NOISE_GLSL}\nfloat f3(vec2 p){ return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*9.1)*.08; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          { vec2 q=vec2(vMw.x+vMw.z*.35,vMw.z-vMw.x*.35)*.017; float strata=f3(vec2(q.x*2.2+q.y,vMw.y*.05+q.y*1.5)), gully=f3(vec2(q.x*3.4-q.y*2.,vMw.y*.012));
            float rock=smoothstep(.42,.6,vRl.x*.62+(strata-.5)*.95+(gully-.5)*.55+.12); float li=clamp(vRl.y+(gully-.5)*.75+(strata-.5)*.25,0.,1.);
            vec3 sn=mix(vec3(.21,.37,.71),vec3(1.,.90,.77),li), rk=mix(vec3(.055,.095,.20),vec3(.34,.28,.26),li)*(.65+strata*.7); vec3 cc=mix(sn,rk,rock); diffuseColor.rgb=mix(cc,vec3(${haze.r.toFixed(4)},${haze.g.toFixed(4)},${haze.b.toFixed(4)}),vRl.z); }`);
    };
    g.setAttribute('rl', new THREE.Float32BufferAttribute(rl, 3)); this.group.add(new THREE.Mesh(g, mm));
  }

  private forest(): void {
    const rng = new Rng(77), cell = 48, map = new Map<string, number[][]>();
    for (let x = -400; x < 340; x += 6.2) for (let z = -330; z < 410; z += 6.2) {
      const px = x + rng.range(-2.8, 2.8), pz = z + rng.range(-2.8, 2.8), keep = rng.next();
      const far = Math.hypot(px + 30, pz - 40);
      if (far > 370) continue;
      const g = this.ground(px, pz);
      if (g.dist < g.half + 4.5) continue;
      if (px > -124 && px < 52 && pz > -80 && pz < 45) continue;
      const density = 0.24 + 0.66 * smooth(0.36, 0.56, fbm(px * 0.017, pz * 0.017 + 40)) + (g.dist < 26 ? 0.12 : 0);
      if (keep > density * (far > 230 ? 0.55 : 0.92)) continue;
      const k = `${Math.floor(px / cell)},${Math.floor(pz / cell)}`;
      const h = rng.range(7, 16) * (g.dist < 14 ? 0.72 : 1);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push([px, g.h - 0.25, pz, h, rng.range(0, 6.28), rng.range(0.85, 1.2), rng.range(0.78, 1.08)]);
    }
    const kit = treeKit(this.renderer, { time: this.time, wind: this.wind }); let which = 0;
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    for (const list of map.values()) {
      const n = list.length, a = new THREE.InstancedMesh(kit.near[which++ % 3]!, kit.nearMat, n), w = new THREE.InstancedMesh(kit.trunk, kit.trunkMat, n), b = new THREE.InstancedMesh(kit.far, kit.farMat, n);
      let mx = 0, mz = 0;
      list.forEach((t, i) => {
        mx += t[0]!; mz += t[2]!;
        this.m4.compose(v.set(t[0]!, t[1]!, t[2]!), q.setFromAxisAngle(up, t[4]!), s.set(t[3]! * t[5]!, t[3]!, t[3]! * t[5]!));
        for (const m of [a, w, b]) m.setMatrixAt(i, this.m4); c.setRGB(t[6]!, t[6]!, t[6]! * 1.02); a.setColorAt(i, c); b.setColorAt(i, c);
      });
      a.castShadow = w.castShadow = true; a.receiveShadow = w.receiveShadow = true; a.visible = w.visible = false; for (const m of [a, w, b]) m.computeBoundingSphere();
      this.group.add(a, w, b); this.cells.push({ x: mx / n, z: mz / n, near: a, trunk: w, far: b });
    }
  }

  private bannerTexture(): THREE.CanvasTexture {
    const e = document.createElement('canvas'); e.width = 1024; e.height = 1024; const c = e.getContext('2d')!;
    SPONSORS.forEach(([t, bg, fg], i) => {
      const y = i * 96; c.fillStyle = bg; c.fillRect(0, y, 1024, 96); c.fillStyle = fg; c.font = 'italic 800 66px "Avenir Next", "Helvetica Neue", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(t, 256, y + 50, 400); c.fillText(t, 768, y + 50, 400); c.fillRect(508, y + 30, 8, 36);
    });
    c.fillStyle = '#10233f'; c.fillRect(0, 768, 1024, 128); c.fillStyle = '#fff'; c.font = '800 84px "Avenir Next", Arial, sans-serif'; c.fillText(`${VENUE}   ·   FINISH`, 512, 834);
    for (let i = 0; i < 16; i++) { c.fillStyle = '#f7f9fc'; c.fillRect(i * 64, 896, 64, 128); c.fillStyle = '#10233f'; c.font = '800 58px Arial'; c.fillText(String(i + 1), i * 64 + 32, 962); }
    const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  private stadium(): void {
    const parts: THREE.BufferGeometry[] = [], panels: THREE.BufferGeometry[] = [], signs: THREE.BufferGeometry[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, col: string): void => { parts.push(paint(box(w, h, d, x, y, z), col)); };
    const sign = (w: number, h: number, u0: number, v0: number, u1: number, v1: number, x: number, y: number, z: number, ry: number): void => {
      const g = new THREE.PlaneGeometry(w, h), uv = g.getAttribute('uv');
      for (let i = 0; i < 4; i++) uv.setXY(i, lerp(u0, u1, uv.getX(i)), 1 - lerp(v1, v0, uv.getY(i)));
      signs.push(g.rotateY(ry).translate(x, y, z));
    };
    const board = (x: number, y: number, z: number, ry: number, k: number, half: boolean): void => {
      const r = k % SPONSORS.length; sign(half ? 3 : 6, 0.86, half ? 0 : 0, r * 96 / 1024, half ? 0.49 : 1, (r + 1) * 96 / 1024, x, y + 0.5, z, ry);
    };
    // Grandstand with roof.
    const sx = 4, sw = 84;
    for (let r = 0; r < 7; r++) add(sw, 0.55 + r * 0.55, 1.1, sx, (0.55 + r * 0.55) / 2, 31.5 + r * 1.1, r % 2 ? '#7d8ca3' : '#8b9ab0');
    add(sw, 9.4, 0.5, sx, 4.7, 39.6, '#33425b');
    add(sw + 3, 0.35, 11, sx, 9.5, 35.4, '#e9eff7'); add(sw + 3, 0.7, 0.3, sx, 9.2, 29.9, '#ff5a1f'); add(sw + 2.6, 0.12, 10.6, sx, 9.26, 35.4, '#29364c');
    for (let i = 0; i <= 7; i++) add(0.28, 9.2, 0.28, sx - sw / 2 + 1 + i * ((sw - 2) / 7), 4.6, 39, '#2a364a');
    for (let i = 0; i < 13; i++) board(sx - sw / 2 + 3.5 + i * 6.4, 0.55, 30.7, Math.PI, i, false);
    // Timing tower and team cabins.
    add(9, 5, 7, 38, 2.5, 20, '#7b4f35'); add(9.8, 0.5, 7.8, 38, 5.2, 20, '#f2f6fb'); add(7.6, 3.2, 6, 38, 7, 20, '#25324a'); add(7.7, 1.5, 6.1, 38, 7.3, 20, '#9cc7e8'); add(8.6, 0.5, 7, 38, 8.8, 20, '#f2f6fb');
    for (let i = 0; i < 6; i++) { const x = -112 + i * 11; add(8, 2.9, 5, x, 1.45, 29, ['#8a4b33', '#6d4531', '#9a5a3a'][i % 3]!); add(1.1, 2, 0.1, x - 2, 1, 26.45, '#2c1d15'); add(1.6, 1, 0.1, x + 1.6, 1.7, 26.45, '#ffd792');
      for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(8.8, 0.36, 3.5).rotateX(s * 0.5).translate(x, 3.5, 29 + s * 1.5), '#f4f8fd')); add(0.6, 1.4, 0.6, x + 2.6, 4.3, 30, '#54433b'); }
    // Finish arch.
    for (const z of [-9.4, 9.4]) { add(0.9, 6.4, 0.9, 0, 3.2, z, '#10233f'); add(1.3, 0.5, 1.3, 0, 0.2, z, '#ff5a1f'); }
    add(0.9, 1.9, 19.7, 0, 6.6, 0, '#10233f'); add(1, 0.18, 19.9, 0, 5.6, 0, '#ff5a1f');
    sign(18, 1.7, 0, 768 / 1024, 1, 896 / 1024, -0.47, 6.6, 0, -Math.PI / 2); sign(18, 1.7, 0, 768 / 1024, 1, 896 / 1024, 0.47, 6.6, 0, Math.PI / 2);
    add(0.22, 0.02, 14.8, 0, 0.05, 0, '#d4262e'); add(0.1, 0.02, 14.8, -112 + 0, 0.05, 0, '#2a72c9');
    // Course fences with boards, leaving gaps at the range and the penalty loop.
    const p = this.p, c = this.course;
    let k = 0;
    for (const [from, to, sides] of [[8, 60, [-1, 1]], [150, 292, [1]], [185, 290, [-1]], [436, 512, [-1]], [560, 612, [-1]], [612, 632, [-1, 1]]] as [number, number, number[]][])
      for (const side of sides) for (let s: number = from; s < to; s += 6.1 / Math.max(0.5, 1 - side * (c.at(c.half, s + 3) + 1.7) * c.at(c.k, s + 3))) {
        const d = side * (c.at(c.half, s + 3) + 1.7); c.point(s + 3, d, p);
        const a = Math.atan2(-p.tz, p.tx) + (side > 0 ? Math.PI : 0), tilt = p.slope; k++;
        const g0 = signs.length; board(0, 0, 0, 0, k, false); const g = signs[g0]!; g.rotateZ(side > 0 ? -tilt : tilt).rotateY(a).translate(p.x, p.y + 0.12, p.z);
        const back = box(6, 0.9, 0.08, 0, 0.5, -0.06).rotateZ(side > 0 ? -tilt : tilt).rotateY(a).translate(p.x, p.y + 0.12, p.z); parts.push(paint(back, '#c7d2e2'));
      }
    // Safety net at the hairpin.
    for (let s = 446; s < 506; s += 2.2) { c.point(s, -(c.at(c.half, s) + 2.6), p); parts.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 5).translate(p.x, p.y + 1, p.z), '#ff5a1f')); c.point(s + 1.1, -(c.at(c.half, s) + 2.6), p); const a = Math.atan2(-p.tz, p.tx); for (let r = 0; r < 4; r++) parts.push(paint(box(2.3, 0.06, 0.03).rotateY(a).translate(p.x, p.y + 1.1 + r * 0.26, p.z), '#ff7a45')); }
    // Range: mats, target houses, lane numbers.
    const z0 = T.course.targetD;
    for (let i = 0; i < T.course.lanes; i++) {
      const x = this.laneX[i]!;
      add(1.5, 0.05, 2.5, x, 0.055, T.course.matD + 0.2, i % 2 ? '#2f8a70' : '#3a7466');
      panels.push(paint(box(1.72, 0.44, 0.16, x, TARGET_Y, z0 - 0.12), '#b9c6d6')); add(1.8, 0.05, 0.3, x, TARGET_Y + 0.25, z0 - 0.06, '#262d38'); add(1.8, 0.05, 0.3, x, TARGET_Y - 0.25, z0 - 0.06, '#262d38');
      for (const s of [-0.7, 0.7]) add(0.07, 0.75, 0.07, x + s, 0.36, z0 - 0.12, '#262d38');
      for (const [z, y, w] of [[z0 - 0.2, 1.72, 0.8], [T.course.matD - 1.6, 0.42, 0.5]] as [number, number, number][]) sign(w * 0.7, w * 0.8, i / 16, 896 / 1024, (i + 1) / 16, 1, x + (w < 0.6 ? 1.1 : 0), y, z, 0);
      for (const s of [-0.25, 0.25]) add(0.03, 0.5, 0.03, x + s, 1.35, z0 - 0.24, '#8593a8'); add(0.05, 0.3, 0.05, x + 1.1, 0.14, T.course.matD - 1.64, '#262d38');
    }
    this.group.add(new THREE.Mesh(merge(panels), new THREE.MeshBasicMaterial({ vertexColors: true })));
    const m = new THREE.Mesh(merge(parts), this.builtMaterial()); m.castShadow = true; m.receiveShadow = true;
    const sg = new THREE.Mesh(merge(signs), new THREE.MeshStandardMaterial({ map: this.bannerTexture(), roughness: 0.6, side: THREE.FrontSide })); sg.receiveShadow = true;
    this.group.add(m, sg);
  }

  /** Wooden walls get planks and grain, roofs get lumpy snow, everything else gets slight wear. */
  private builtMaterial(): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBw,vBn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBw=position; vBn=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBw,vBn; ${NOISE_GLSL}`).replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 k=diffuseColor.rgb; float u=abs(vBn.x)>.5?vBw.z:vBw.x; float wood=step(k.b*1.55,k.r)*step(k.r,.45)*step(abs(vBn.y),.5), snow=step(.8,min(k.r,min(k.g,k.b)))*step(.3,vBn.y);
          float row=vBw.y/.19, id=floor(row), f=fract(row); float grain=vn(vec2(u*1.1+id*17.,vBw.y*46.))*.6+vn(vec2(u*7.+id*5.,vBw.y*90.))*.4; float gap=smoothstep(0.,.09,f)*smoothstep(1.,.93,f);
          k=mix(k,k*(.62+.5*grain+.22*h21(vec2(id,floor(u/3.1))))*(.35+.65*gap),wood);
          k=mix(k*(.93+.1*vn(vec2(u*2.,vBw.y*3.))),k*(.94+.08*vn(vBw.xz*2.)),snow); diffuseColor.rgb=k; }`);
    };
    return m;
  }

  /** Painted steel plate with frame, rivets, lead splashes and shaded holes. */
  private plateTexture(): THREE.CanvasTexture {
    const e = document.createElement('canvas'), W = (e.width = 2048), H = (e.height = 512), c = e.getContext('2d')!, r = new Rng(4), k = W / 1.72; const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#dfe4ea'); bg.addColorStop(1, '#c3cad4'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${r.next() < 0.5 ? '90,100,115' : '255,255,255'},${r.range(0.02, 0.09)})`; c.fillRect(r.range(0, W), r.range(0, H), r.range(8, 240), r.range(1, 3)); }
    for (let i = 0; i < 5; i++) { const x = W / 2 + (i - 2) * (T.shoot.spacing / 1000) * k, y = H / 2, R = (T.shoot.discRadius / 1000) * k; const g = c.createRadialGradient(x, y, R, x, y, R * 1.45); g.addColorStop(0, 'rgba(25,32,44,.75)'); g.addColorStop(0.18, 'rgba(60,70,86,.34)'); g.addColorStop(1, 'rgba(60,70,86,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, R * 1.45, 0, 6.3); c.fill(); c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, R * 1.045, 0.3, 2.8); c.stroke();
      // Old hits: grey lead splashes, most of them close to the hole.
      for (let q = 0; q < 34; q++) { const a = r.range(0, 6.28), d = R * (1.06 + Math.abs(r.gauss()) * 0.55), px = x + Math.cos(a) * d, py = y + Math.sin(a) * d, z = r.range(3, 10); c.fillStyle = `rgba(74,82,96,${r.range(0.25, 0.7)})`; c.beginPath(); for (let v = 0; v < 9; v++) { const b = (v / 9) * 6.28, m = z * r.range(0.45, 1.25); c.lineTo(px + Math.cos(b) * m, py + Math.sin(b) * m); } c.fill(); c.fillStyle = 'rgba(235,240,246,.7)'; c.beginPath(); c.arc(px, py, z * 0.3, 0, 6.3); c.fill(); } }
    c.strokeStyle = '#8b96a6'; c.lineWidth = 10; c.strokeRect(5, 5, W - 10, H - 10); for (let i = 0; i < 14; i++) for (const y of [26, H - 26]) { const x = 30 + (i / 13) * (W - 60); c.fillStyle = '#7d8898'; c.beginPath(); c.arc(x, y, 9, 0, 6.3); c.fill(); c.fillStyle = '#eef2f7'; c.beginPath(); c.arc(x - 2, y - 3, 4, 0, 6.3); c.fill(); }
    const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  private range(): void {
    const plates = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.72, 0.44), new THREE.MeshStandardMaterial({ map: this.plateTexture(), roughness: 0.5, metalness: 0.1 }), T.course.lanes); for (let l = 0; l < T.course.lanes; l++) plates.setMatrixAt(l, this.m4.makeTranslation(this.laneX[l]!, TARGET_Y, T.course.targetD - 0.036)); plates.frustumCulled = false; plates.receiveShadow = true; this.group.add(plates);
    const n = T.course.lanes * 5, disc = new THREE.CircleGeometry(T.shoot.discRadius / 1000, 28), plate = new THREE.CircleGeometry(0.066, 28).translate(0, 0.066, 0);
    const d = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: '#030405', fog: false }), n);
    this.covers = new THREE.InstancedMesh(plate, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }), n);
    this.coverAngle = new Float32Array(n).fill(1); this.coverGoal = new Float32Array(n).fill(1);
    for (let l = 0; l < T.course.lanes; l++) for (let i = 0; i < 5; i++) { this.m4.makeTranslation(this.laneX[l]! + (i - 2) * T.shoot.spacing / 1000, TARGET_Y, T.course.targetD - 0.03); d.setMatrixAt(l * 5 + i, this.m4); }
    this.zone = new THREE.InstancedMesh(new THREE.RingGeometry(0.0212, 0.0228, 40), new THREE.MeshBasicMaterial({ color: '#8d9bb0' }), 5); this.zone.visible = false; this.zone.frustumCulled = false; this.group.add(this.zone);
    const hole = merge([paint(new THREE.RingGeometry(0.0055, 0.0125, 14), '#ff5a1f'), paint(new THREE.CircleGeometry(0.0055, 12), '#05070a')]);
    this.holes = new THREE.InstancedMesh(hole, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 5); this.holes.frustumCulled = false; for (let i = 0; i < 5; i++) this.holes.setMatrixAt(i, this.m4.makeScale(0, 0, 0)); this.group.add(this.holes);
    d.frustumCulled = this.covers.frustumCulled = false; this.group.add(d, this.covers); this.updateCovers(1, true);
  }
  /** Bullet mark on the target plate, so that a miss shows where it went. x and y are mm from the middle target. */
  impact(lane: number, shot: number, x: number, y: number, hit: boolean): void {
    if (shot === 0) for (let i = 0; i < 5; i++) this.holes.setMatrixAt(i, this.m4.makeScale(0, 0, 0));
    if (!hit) this.holes.setMatrixAt(shot, this.m4.makeTranslation(this.laneX[lane]! + clamp(x, -840, 840) / 1000, TARGET_Y + clamp(y, -205, 205) / 1000, T.course.targetD + 0.012));
    this.holes.instanceMatrix.needsUpdate = true;
  }
  /** Thin ring that shows the smaller prone hit area on the player's lane. */
  showZone(lane: number): void {
    this.zone.visible = lane >= 0; if (lane < 0) return;
    for (let i = 0; i < 5; i++) { this.m4.makeTranslation(this.laneX[lane]! + (i - 2) * T.shoot.spacing / 1000, TARGET_Y, T.course.targetD - 0.02); this.zone.setMatrixAt(i, this.m4); }
    this.zone.instanceMatrix.needsUpdate = true;
  }
  setTarget(lane: number, i: number, down: boolean): void { this.coverGoal[lane * 5 + i] = down ? 0 : 1; }
  private updateCovers(dt: number, force = false): void {
    let dirty = force;
    for (let i = 0; i < this.coverAngle.length; i++) {
      const g = this.coverGoal[i]!, a = this.coverAngle[i]!;
      if (!force && a === g) continue;
      dirty = true;
      const v = a + clamp(g - a, -dt * 11, dt * 11); this.coverAngle[i] = v;
      const l = Math.floor(i / 5);
      this.m4.makeRotationX(v * 1.75).setPosition(this.laneX[l]! + ((i % 5) - 2) * T.shoot.spacing / 1000, TARGET_Y - 0.066, T.course.targetD + 0.01);
      this.covers.setMatrixAt(i, this.m4);
    }
    if (dirty) this.covers.instanceMatrix.needsUpdate = true;
  }

  private crowd(): void {
    const g = merge([
      paint(new THREE.CapsuleGeometry(0.21, 0.42, 1, 6).scale(1, 1, 0.75).translate(0, 1.12, 0), '#ffffff', 1),
      paint(new THREE.CylinderGeometry(0.17, 0.13, 0.8, 5, 1, true).translate(0, 0.42, 0), '#28303d'),
      paint(new THREE.SphereGeometry(0.125, 6, 4).translate(0, 1.6, 0.02), '#e2b596'),
      paint(new THREE.SphereGeometry(0.142, 6, 3, 0, 6.3, 0, 1.6).translate(0, 1.64, 0), '#ffffff', 2),
      paint(new THREE.CylinderGeometry(0.065, 0.05, 0.52, 4, 1).rotateZ(0.5).translate(0.32, 1.32, 0.05), '#ffffff', 1.25),
      paint(new THREE.CylinderGeometry(0.065, 0.05, 0.52, 4, 1).rotateZ(-0.35).translate(-0.27, 1.02, 0.08), '#ffffff', 1),
    ]);
    const spots: number[][] = [], rng = new Rng(5), c = this.course, p = this.p;
    for (let r = 0; r < 7; r++) for (let x = -37; x < 45; x += 0.72) if (rng.next() < 0.8) spots.push([x + rng.range(-0.12, 0.12), 0.55 + r * 0.55, 31.5 + r * 1.1, Math.PI + rng.range(-0.3, 0.3)]);
    for (const [from, to, side, rows, prob] of [[10, 62, -1, 2, 0.6], [185, 290, 1, 3, 0.75], [185, 290, -1, 2, 0.65], [436, 512, -1, 3, 0.8], [562, 612, -1, 2, 0.6]] as [number, number, number, number, number][])
      for (let s = from; s < to; s += 0.8) for (let r = 0; r < rows; r++) if (rng.next() < prob) {
        const d = side * (c.at(c.half, s) + 3.2 + r * 0.95 + rng.range(-0.2, 0.2)); c.point(s, d, p);
        spots.push([p.x, p.y + 0.1, p.z, Math.atan2(side * p.tz, -side * p.tx) + rng.range(-0.4, 0.4)]);
      }
    // Shuffle so that lower quality thins the crowd evenly.
    for (let i = spots.length - 1; i > 0; i--) { const j = rng.int(i + 1), t = spots[i]!; spots[i] = spots[j]!; spots[j] = t; }
    const n = spots.length, { a, b } = instancedColors(g, n), jackets = ['#c8262f', '#1f5fb8', '#f0b323', '#157a5a', '#e8ecf2', '#2b3140', '#e2632b', '#6c3f94', '#2aa3c7'].map((x) => new THREE.Color(x));
    const mat = partMaterial({ roughness: 0.85 }, 'float ph=fract(sin(dot(instanceMatrix[3].xz,vec2(12.9,78.2)))*43758.5)*6.28; float e=.25+cheer; /* two in three keep an arm down until there is something to cheer */ if(fract(part)>.2&&ph>2.1){ float an=2.5*(1.-min(1.,cheer*1.4)),ca=cos(an),sa=sin(an); vec2 q=transformed.yz-vec2(1.33,0.); transformed.yz=vec2(1.33,0.)+vec2(q.x*ca-q.y*sa,q.x*sa+q.y*ca); vec3 nn=vec3(normal.x,normal.y*ca-normal.z*sa,normal.y*sa+normal.z*ca); vNormal=normalize(normalMatrix*(mat3(instanceMatrix)*nn)); } transformed.y+=abs(sin(time*(3.2+ph*.25)+ph))*.16*e*step(.02,position.y); transformed.x+=sin(time*2.+ph)*.05*e*position.y;', { time: this.time, cheer: this.cheer });
    this.crowdMesh = new THREE.InstancedMesh(g, mat, n); this.crowdTotal = n;
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s3 = new THREE.Vector3();
    spots.forEach((s, i) => { const k = rng.range(0.92, 1.08); this.m4.compose(v.set(s[0]!, s[1]!, s[2]!), q.setFromAxisAngle(up, s[3]!), s3.set(k, k, k)); this.crowdMesh.setMatrixAt(i, this.m4); const j = jackets[rng.int(9)]!, h = jackets[rng.int(9)]!; a.setXYZ(i, j.r, j.g, j.b); b.setXYZ(i, h.r, h.g, h.b); });
    this.crowdMesh.frustumCulled = false; this.crowdMesh.receiveShadow = true; this.group.add(this.crowdMesh);
    const near = spectatorGeometry(paint), nb = instancedColors(near, CROWD_NEAR); this.closeMesh = new THREE.InstancedMesh(near, mat, CROWD_NEAR); this.closeMesh.frustumCulled = false; this.closeMesh.receiveShadow = true; this.closeMesh.count = 0; this.group.add(this.closeMesh); this.closeA = nb.a; this.closeB = nb.b; this.crowdBase = (this.crowdMesh.instanceMatrix.array as Float32Array).slice(); this.crowdCol = new Float32Array(n * 6); for (let i = 0; i < n; i++) this.crowdCol.set([a.getX(i), a.getY(i), a.getZ(i), b.getX(i), b.getY(i), b.getZ(i)], i * 6);
  }
  /** Four times a second: the nearest people become detailed, far away sections are left out. */
  private crowdLod(cam: THREE.Vector3, dir: THREE.Vector3): void {
    const B = this.crowdBase, M = this.crowdMesh.instanceMatrix.array as Float32Array, a = this.crowdMesh.geometry.getAttribute('iA'), b = this.crowdMesh.geometry.getAttribute('iB'), A = this.crowdCol, total = Math.floor(this.crowdTotal * this.crowdShare); let n = 0, m = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 16, c = i * 6, ox = B[o + 12]! - cam.x, oz = B[o + 14]! - cam.z, d = Math.hypot(ox, oz); if (d > 170 || (d > 6 && ox * dir.x + oz * dir.z < d * 0.3)) continue;
      if (d < 20 && n < CROWD_NEAR) { this.closeMesh.setMatrixAt(n, this.m4.fromArray(B, o)); this.closeA.setXYZ(n, A[c]!, A[c + 1]!, A[c + 2]!); this.closeB.setXYZ(n, A[c + 3]!, A[c + 4]!, A[c + 5]!); n++; }
      else { for (let k = 0; k < 16; k++) M[m * 16 + k] = B[o + k]!; a.setXYZ(m, A[c]!, A[c + 1]!, A[c + 2]!); b.setXYZ(m, A[c + 3]!, A[c + 4]!, A[c + 5]!); m++; }
    }
    this.crowdMesh.count = m; this.closeMesh.count = n; this.closeMesh.visible = n > 0; this.crowdMesh.visible = m > 0; for (const x of [this.closeMesh.instanceMatrix, this.crowdMesh.instanceMatrix, this.closeA, this.closeB, a, b]) x.needsUpdate = true;
  }

  private flags(): void {
    const g = new THREE.PlaneGeometry(1, 0.667, 10, 3).translate(0.5, 0, 0), poles: THREE.BufferGeometry[] = [], spots: [number, number, number, number, number][] = [];
    COUNTRIES.forEach((_, i) => { const x = -108 + i * 4; spots.push([x, 7.2, 26 - 0, 2.1, i]); poles.push(paint(new THREE.CylinderGeometry(0.05, 0.06, 8, 6).translate(x, 4, 26), '#dfe6ef')); });
    // Red wind flags along the range tell the shooter what the bullet will feel.
    for (const z of [-20, -34, -48]) for (const l of [0, 4, 8, 12, 15]) { const x = this.laneX[l]! + 1.3; spots.push([x, 1.36, z, 0.55, -1]); poles.push(paint(new THREE.CylinderGeometry(0.018, 0.018, 1.6, 5).translate(x, 0.8, z), '#e8edf4')); }
    const rng = new Rng(8), c = this.course;
    for (let i = 0; i < 46; i++) { const s = i < 24 ? rng.range(190, 288) : rng.range(440, 510), side = i < 24 && i % 2 ? 1 : -1; c.point(s, side * (c.at(c.half, s) + rng.range(3.4, 5.4)), this.p); const y = this.p.y + 2.4; spots.push([this.p.x, y, this.p.z, 0.8, rng.int(COUNTRIES.length)]); poles.push(paint(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 4).translate(this.p.x, y - 0.25, this.p.z), '#caa67a')); }
    const m = new THREE.MeshStandardMaterial({ map: flagAtlas(), side: THREE.DoubleSide, roughness: 0.8 }), uv = new THREE.InstancedBufferAttribute(new Float32Array(spots.length), 1);
    g.setAttribute('cell', uv);
    m.onBeforeCompile = (s) => {
      s.uniforms.time = this.time; s.uniforms.wind = this.wind;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float cell; uniform float time,wind; varying float vCell;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vCell=cell; float ph=instanceMatrix[3].x*.7+instanceMatrix[3].z; float a=abs(wind); float dir=wind<0.?-1.:1.; float lift=clamp(a/3.2,.08,1.);
          transformed.x=position.x*lift*dir; transformed.y-=position.x*(1.-lift)*.8; transformed.z+=sin(position.x*5.-time*(3.+a*1.6)+ph)*.13*position.x*(.4+lift);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCell;')
        .replace('#include <map_fragment>', 'if(vCell<-.5) diffuseColor.rgb=vec3(.95,.12,.05); else { vec2 q=vec2((mod(vCell,6.)+vMapUv.x*.98+.01)/6.,1.-(floor(vCell/6.)+(1.-vMapUv.y)*.98+.01)/3.); diffuseColor*=texture2D(map,q); }');
    };
    const im = new THREE.InstancedMesh(g, m, spots.length);
    spots.forEach((s, i) => { this.m4.makeScale(s[3], s[3], s[3]).setPosition(s[0], s[1], s[2]); im.setMatrixAt(i, this.m4); uv.setX(i, s[4]); });
    im.frustumCulled = false; im.castShadow = true;
    const pm = new THREE.Mesh(merge(poles), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); pm.castShadow = true; this.group.add(im, pm);
  }

  setQuality(q: Quality): void {
    const Q = QUALITY[q]; this.treeNear = Q.treeNear; this.crowdShare = Q.crowd; this.lodT = 0;
    if (this.sun.shadow.mapSize.x !== Q.shadow) { this.sun.shadow.mapSize.set(Q.shadow, Q.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  update(dt: number, focus: THREE.Vector3, cam: THREE.Vector3, dir: THREE.Vector3, scoped: boolean): void {
    this.time.value += dt; this.cheer.value = Math.max(0, this.cheer.value - dt * 0.4);
    this.updateCovers(dt); this.lodT -= dt; if (scoped) { this.crowdMesh.visible = this.closeMesh.visible = false; this.lodT = 0; } else if (this.lodT <= 0 || this.lodDir.dot(dir) < 0.97 || this.lodAt.distanceToSquared(cam) > 16) { this.lodT = 0.25; this.lodDir.copy(dir); this.lodAt.copy(cam); this.crowdLod(cam, dir); }
    const d = LOOK.sunDir, l = Math.hypot(...d), step = 0.5;
    // Snap the shadow camera so that shadow edges do not swim.
    const fx = Math.round(focus.x / step) * step, fy = Math.round(focus.y / step) * step, fz = Math.round(focus.z / step) * step;
    this.sun.target.position.set(fx, fy, fz); this.sun.position.set(fx + (d[0] / l) * 150, fy + (d[1] / l) * 150, fz + (d[2] / l) * 150);
    for (const c of this.cells) { const near = !scoped && Math.hypot(c.x - cam.x, c.z - cam.z) < this.treeNear + 30; c.near.visible = c.trunk.visible = near; c.far.visible = !near; }
  }
}
