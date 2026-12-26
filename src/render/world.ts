import * as THREE from 'three';
import { COUNTRIES } from '../data/countries';
import { T } from '../data/tuning';
import type { Course, CoursePoint } from '../sim/course';
import { clamp, lerp, smooth } from '../sim/math';
import { Rng } from '../sim/rng';
import { flagAtlas } from './flags';
import { box, fbm, merge, noise, paint } from './geo';
import { Crowd } from './crowd';
import { Life } from './life';
import { Lamps, flooded } from './lamps';
import { LIGHTS, QUALITY, type Lighting, type Quality } from './look';
import { treeKit } from './trees';

export const VENUE = 'FROSTVALE';
const SPONSORS: [string, string, string][] = [
  ['FROSTVALE', '#10233f', '#ffffff'], ['KALDEVAX', '#ff5a1f', '#ffffff'], ['NORDLYKT', '#ffffff', '#10233f'], ['PINEHOLT', '#0c6b52', '#ffffff'],
  ['ISBREKK', '#0f7fd0', '#ffffff'], ['VINTERRO', '#ffc52e', '#10233f'], ['STILLSKOG', '#e8eef6', '#c8202f'], ['COLD RANGE', '#c8202f', '#ffffff'],
];
export const TARGET_Y = 0.95;
const NOISE_GLSL = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`;

export class World {
  readonly group = new THREE.Group();
  readonly time = { value: 0 };
  readonly cheer = { value: 0 };
  readonly wind = { value: 0 };
  readonly sun: THREE.DirectionalLight;
  light: Lighting = LIGHTS.morning; readonly lamps: Lamps; private fog = new THREE.FogExp2('#ffffff', 0.001); private hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 1); private windows = new THREE.MeshBasicMaterial({ color: '#ffd792' });
  private sky_ = { sun: { value: new THREE.Vector3(0, 1, 0) }, zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, cl: { value: new THREE.Color() }, cd: { value: new THREE.Color() }, disc: { value: 1 }, cover: { value: 0 }, stars: { value: 0 }, time: this.time };
  private snow_ = { uDrift: { value: 0 }, uBlow: { value: new THREE.Vector2() }, uSpark: { value: 1 }, uBlue: { value: new THREE.Color() } };
  private mountain_ = { mLit: { value: new THREE.Color() }, mShade: { value: new THREE.Color() }, mFog: { value: new THREE.Color() }, mHaze: { value: 1 } }; private peakN = new Float32Array(0); private peakRl!: THREE.BufferAttribute;
  private cells: { x: number; z: number; near: THREE.InstancedMesh; trunk: THREE.InstancedMesh; far: THREE.InstancedMesh }[] = [];
  skyMesh!: THREE.Mesh; readonly crowd: Crowd; readonly life: Life;
  private treeNear = 110; private holes!: THREE.InstancedMesh;
  private zone!: THREE.InstancedMesh; private covers!: THREE.InstancedMesh; private coverAngle!: Float32Array; private coverGoal!: Float32Array;
  private m4 = new THREE.Matrix4(); private p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 };
  readonly laneX: number[] = [];

  constructor(scene: THREE.Scene, private course: Course, private renderer: THREE.WebGLRenderer) {
    scene.fog = this.fog; this.sun = new THREE.DirectionalLight('#ffffff', 1);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -46; sc.right = sc.top = 46; sc.near = 1; sc.far = 320;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.2;
    scene.add(this.sun, this.sun.target, this.hemi, this.group);
    for (let i = 0; i < T.course.lanes; i++) this.laneX.push(course.point(course.laneS(i), 0, this.p).x);
    this.crowd = new Crowd(course, this.laneX, this.time, this.cheer); this.sky(); this.terrain(); this.track(); this.mountains(); this.forest(); this.stadium(); this.range(); this.flags(); this.crowd.build(renderer); this.group.add(this.crowd.group);
    this.lamps = new Lamps(course, (x, z) => this.ground(x, z)); this.group.add(this.lamps.group);
    this.life = new Life([0, 1, 2, 3, 4, 5].map((i) => [-112 + i * 11 + 2.6, 5, 30])); this.group.add(this.life.group);
    this.setLight(LIGHTS.morning);
  }
  /** Materials are prepared once, when everything is in the scene. */
  static prepare(scene: THREE.Object3D): void { scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) flooded(x); }); }
  setLight(L: Lighting): void {
    this.light = L; this.fog.color.set(L.fog); this.fog.density = L.density; this.sun.color.set(L.sunColor); this.sun.intensity = L.sun;
    this.hemi.color.set(L.skyLight); this.hemi.groundColor.set(L.groundLight); this.hemi.intensity = L.hemi; this.lamps.set(L.lamps);
    const s = this.sky_, dir = s.sun.value.set(...L.sunDir).normalize(); s.zen.value.set(L.zenith); s.hor.value.set(L.horizon); s.glow.value.set(L.glow); s.cl.value.set(L.cloudLit); s.cd.value.set(L.cloudDark); s.disc.value = L.disc; s.cover.value = L.cover; s.stars.value = L.stars;
    this.snow_.uDrift.value = L.drift; this.snow_.uSpark.value = L.sparkle; this.snow_.uBlue.value.set(L.mountainShade).multiplyScalar(L.sun * 0.05);
    const m = this.mountain_; m.mLit.value.set(L.mountainLit); m.mShade.value.set(L.mountainShade); m.mFog.value.set(L.fog); m.mHaze.value = L.haze;
    // The light on the mountains is stored in their points, so it follows the sun only when the preset changes.
    const n = this.peakN, a = this.peakRl; for (let i = 0; i < a.count; i++) a.setY(i, smooth(-0.05, 0.6, n[i * 3]! * dir.x + n[i * 3 + 1]! * dir.y + n[i * 3 + 2]! * dir.z)); a.needsUpdate = true;
    this.life.setLight(L); this.windows.color.set('#ffd792').multiplyScalar(L.lamps > 0 ? 2.6 : 0.8);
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
      uniforms: this.sky_,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 sun,zen,hor,glow,cl,cd; uniform float time,disc,cover,stars; ${NOISE_GLSL}
        float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 c=mix(hor,zen,pow(smoothstep(0.,.62,y),.6));
        float s=max(dot(v,sun),0.); c=mix(c,glow,.5*pow(s,8.)*(1.-y)*(1.-cover*.6)*step(.01,disc+cover)); c+=glow*disc*(pow(s,90.)*.035+pow(s,900.)*.12+smoothstep(.99965,.9998,s));
        if(stars>.01){ vec3 q=v*170.; vec3 id=floor(q); float r=h21(id.xy+id.z*17.3); float b=step(.9965,r)*(1.-smoothstep(.1,.5,length(fract(q)-.5))); c+=vec3(.85,.92,1.)*b*stars*smoothstep(.04,.3,y)*(.3+.9*fract(r*913.));
          float w=fb(vec2(v.x*2.2+time*.012,v.z*1.3)); float band=smoothstep(.16,.0,abs(y-.26-.16*w)); float ray=.45+.55*vn(vec2(atan(v.x,v.z)*26.+time*.10,time*.05)); c+=vec3(.05,.42,.25)*band*ray*.32*stars*smoothstep(-.3,.7,-v.z); }
        // Cumulus: lumpy from noise, lit from the side of the sun, grey underneath.
        vec2 q=v.xz/(y+.16)*1.15+vec2(time*.0045,time*.002); float n=fb(q)+.10*fb(q*3.1+2.); float th=mix(.72,.18,cover); float a=smoothstep(th,th+mix(.07,.4,cover),n)*smoothstep(.015,.14,y);
        float lit=clamp(.62+(n-fb(q+normalize(sun.xz+.001)*.17)-.02)*3.4,0.,1.); float deep=smoothstep(th+.08,th+.42,n); vec3 cc=mix(cl,cd,clamp(deep*.75+(1.-lit)*.7-.18,0.,1.)); cc+=glow*pow(s,12.)*.35*(1.-deep)*min(disc,1.); cc=mix(cc,hor,.55*(1.-smoothstep(.02,.24,y)));
        c=mix(c,cc,a*.96); gl_FragColor=vec4(c,1.);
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
      Object.assign(s.uniforms, this.snow_, { uSun: this.sky_.sun });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; ${track ? 'attribute float across; attribute vec2 side; varying float vAc; varying vec2 vSide;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xyz; ${track ? 'vAc=across; vSide=side;' : ''}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform vec3 uSun,uBlue; uniform vec2 uBlow; uniform float uDrift,uSpark; ${track ? 'varying float vAc; varying vec2 vSide;' : ''} ${NOISE_GLSL}`)
        .replace('#include <normal_fragment_maps>', `
          float camD=length(vViewPosition); vec2 wp=vWp.xz; vec3 bump=vec3(0.); float groove_=0.;
          ${track ? `vec2 al=vec2(-vSide.y,vSide.x); float along=dot(wp,al); float fine=1.-smoothstep(5.,17.,camD), worn=smoothstep(.35,.7,vn(vec2(vAc*.9,along*.13))*.6+vn(wp*1.7)*.4); fine*=1.-smoothstep(.7,2.,length(vec2(dFdx(vAc),dFdy(vAc)))*125.); bump.xz+=vSide*cos(vAc*125.)*.22*fine*(1.-worn*.8);
            { vec2 q=vec2(vAc*5.,along*.35); float e=.3; float n0=vn(q); bump.xz+=vSide*(n0-vn(q+vec2(e,0.)))*.22; q=vec2(vAc*13.,along*.9+vAc*sign(vAc)*2.); n0=vn(q); bump.xz+=vSide*(n0-vn(q+vec2(e,0.)))*.2*worn*(1.-smoothstep(12.,40.,camD)); }` : ''}
          { vec2 q=wp*${track ? '2.6' : 'vec2(.35,1.25)'}; float e=.2; float n0=vn(q); bump.x+=(n0-vn(q+vec2(e,0.)))*${track ? '.12' : '.55'}; bump.z+=(n0-vn(q+vec2(0.,e)))*${track ? '.12' : '.75'}; }
          ${track ? `
          // Hundreds of skiers were here before: long skating strokes cross in a V on both sides.
          { float near_=1.-smoothstep(16.,52.,camD); for(int k=0;k<2;k++){ float sg=k==0?1.:-1.; vec2 q=vec2(vAc-sg*along*.30,along); float cell=floor(q.y/3.1), off=h21(vec2(cell,sg*7.)); for(int l=0;l<2;l++){ float fl=float(l); vec2 u=vec2(q.x*(2.1+fl*1.7)+off*9.+fl*3.7,q.y/3.1); float id=floor(u.x), r=h21(vec2(id,cell+fl*31.+sg*11.)); float x=(fract(u.x)-.5)/(2.1+fl*1.7); float g=exp(-x*x*2600.)*step(.42,r)*smoothstep(0.,.12,fract(u.y))*smoothstep(1.,.7,fract(u.y)); vec2 dir=normalize(vSide-al*sg*.30); bump.xz+=dir*sign(x)*g*.5*near_; groove_+=g*near_; } } }` : ''}
          { float f=1.-smoothstep(6.,30.,camD); vec2 q=wp*9.; float e=.25; float n0=vn(q); bump.x+=(n0-vn(q+vec2(e,0.)))*.2*f; bump.z+=(n0-vn(q+vec2(0.,e)))*.2*f; q=wp*31.; n0=vn(q); f*=f; bump.x+=(n0-vn(q+vec2(e,0.)))*.14*f; bump.z+=(n0-vn(q+vec2(0.,e)))*.14*f; }
          normal=normalize(normal+(viewMatrix*vec4(bump,0.)).xyz);`)
        .replace('#include <opaque_fragment>', `
          { float f=1.-smoothstep(12.,55.,camD); vec2 q=vWp.xz*26.; vec2 id=floor(q); float r=h21(id); vec3 V=normalize(cameraPosition-vWp);
            float tw=fract(r*37.+dot(V,vec3(13.,7.,11.))*1.4); float spot=1.-smoothstep(.1,.42,length(fract(q)-.5));
            float lit=smoothstep(.25,.75,dot(outgoingLight,vec3(.33)));
            outgoingLight+=vec3(1.,.95,.88)*step(.965,r)*smoothstep(.8,1.,tw)*spot*f*lit*2.4*uSpark;
            // Light travels a little way through snow: the turn into shade glows blue instead of going grey.
            float wrap=1.-smoothstep(0.,.55,abs(dot(normal,normalize((viewMatrix*vec4(uSun,0.)).xyz))-.12)); outgoingLight+=uBlue*wrap; outgoingLight*=1.-min(groove_,1.)*vec3(.13,.085,.03);
            // Loose snow streams over the ground with the wind.
            vec2 b=vWp.xz-uBlow*3.; float dr=smoothstep(.52,.86,vn(b*vec2(.11,.9)+vn(vWp.xz*.35)*1.3)*.7+vn(b*vec2(.5,3.1))*.3)*uDrift; outgoingLight=mix(outgoingLight,outgoingLight*1.16+vec3(.035,.045,.06),dr*(1.-smoothstep(60.,160.,camD)));
            float rim=pow(1.-max(dot(normalize(vNormal),normalize(vViewPosition)),0.),3.); outgoingLight+=uBlue*rim*.35; }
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
    const A = 300, R = 40, pos: number[] = [], col: number[] = [], idx: number[] = [];
    const n = new THREE.Vector3(), rl: number[] = [], nn: number[] = [];
    const H = (x: number, z: number): number => {
      const r = Math.hypot(x + 30, z - 40), e = smooth(390, 1700, r); let s = 0, a = 1, f = 0.00125, px = x + 900, pz = z - 300;
      for (let i = 0; i < 6; i++) { const v = 1 - Math.abs(noise(px * f, pz * f) * 2 - 1); s += a * v * v; f *= 2.17; a *= 0.45; const t = px; px = px * 0.8 - pz * 0.6 + 311; pz = t * 0.6 + pz * 0.8 + 97; }
      return 20 + e * Math.max(0, s - 0.42) * 400;
    };
    for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) {
      const t = (i / A) * Math.PI * 2, r = 385 + 2100 * Math.pow(j / R, 1.35), x = -30 + Math.cos(t) * r, z = 40 + Math.sin(t) * r, h = H(x, z), e = 9;
      pos.push(x, h, z); n.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
      nn.push(n.x, n.y, n.z); const rock = smooth(0.8, 0.62, n.y + (noise(x * 0.03, z * 0.03) - 0.5) * 0.22);
      col.push(1, 1, 1); rl.push(rock, 0, clamp(0.1 + smooth(300, 2400, r) * 0.46 + (1 - smooth(10, 170, h)) * 0.36, 0, 0.92));
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const mm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    // Cliffs, gullies and snow fields come from noise in the shader, so the distant mesh can stay small.
    mm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.mountain_);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rl; varying vec3 vRl,vMw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRl=rl; vMw=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRl,vMw; uniform vec3 mLit,mShade,mFog; uniform float mHaze; ${NOISE_GLSL}\nfloat f3(vec2 p){ return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*9.1)*.08; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          { vec2 q=vec2(vMw.x+vMw.z*.35,vMw.z-vMw.x*.35)*.017; float strata=f3(vec2(q.x*2.2+q.y,vMw.y*.05+q.y*1.5)), gully=f3(vec2(q.x*3.4-q.y*2.,vMw.y*.012));
            float rock=smoothstep(.42,.6,vRl.x*.62+(strata-.5)*.95+(gully-.5)*.55+.12); float li=clamp(vRl.y+(gully-.5)*.75+(strata-.5)*.25,0.,1.);
            vec3 sn=mix(mShade,mLit,li), rk=mix(vec3(.26,.255,.28)*mShade,vec3(.33,.30,.31)*mLit,li)*(.65+strata*.7); vec3 cc=mix(sn,rk,rock); diffuseColor.rgb=mix(cc,mFog,clamp(vRl.z*mHaze,0.,.97)); }`);
    };
    this.peakRl = new THREE.Float32BufferAttribute(rl, 3); this.peakN = new Float32Array(nn); g.setAttribute('rl', this.peakRl); this.group.add(new THREE.Mesh(g, mm));
  }

  private forest(): void {
    const rng = new Rng(77), cell = 48, map = new Map<string, number[][]>();
    for (let x = -400; x < 340; x += 6.2) for (let z = -330; z < 410; z += 6.2) {
      const px = x + rng.range(-2.8, 2.8), pz = z + rng.range(-2.8, 2.8), keep = rng.next();
      const far = Math.hypot(px + 30, pz - 40);
      if (far > 370) continue;
      const g = this.ground(px, pz);
      if (g.dist < g.half + 4.5 || this.crowd.occupied(px, pz)) continue;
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
    const win: THREE.BufferGeometry[] = [], parts: THREE.BufferGeometry[] = [], panels: THREE.BufferGeometry[] = [], signs: THREE.BufferGeometry[] = [];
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
    parts.push(...this.crowd.structure);
    for (let r = 0; r < 10; r++) add(sw, 0.55 + r * 0.55, 1.1, sx, (0.55 + r * 0.55) / 2, 31.5 + r * 1.1, r % 2 ? '#7d8ca3' : '#8b9ab0');
    add(sw, 9.4, 0.5, sx, 4.7, 42.8, '#33425b');
    add(sw + 3, 0.35, 14.2, sx, 9.5, 37, '#e9eff7'); add(sw + 3, 0.7, 0.3, sx, 9.2, 29.9, '#ff5a1f'); add(sw + 2.6, 0.12, 13.8, sx, 9.26, 37, '#29364c');
    for (let i = 0; i <= 7; i++) add(0.28, 9.2, 0.28, sx - sw / 2 + 1 + i * ((sw - 2) / 7), 4.6, 42.4, '#2a364a');
    for (let i = 0; i < 13; i++) board(sx - sw / 2 + 3.5 + i * 6.4, 0.55, 30.7, Math.PI, i, false);
    // Timing tower and team cabins.
    add(9, 5, 7, 38, 2.5, 20, '#7b4f35'); add(9.8, 0.5, 7.8, 38, 5.2, 20, '#f2f6fb'); add(7.6, 3.2, 6, 38, 7, 20, '#25324a'); add(7.7, 1.5, 6.1, 38, 7.3, 20, '#9cc7e8'); add(8.6, 0.5, 7, 38, 8.8, 20, '#f2f6fb');
    for (let i = 0; i < 6; i++) { const x = -112 + i * 11; add(8, 2.9, 5, x, 1.45, 29, ['#8a4b33', '#6d4531', '#9a5a3a'][i % 3]!); add(1.1, 2, 0.1, x - 2, 1, 26.45, '#2c1d15'); win.push(box(1.5, 0.9, 0.06, x + 1.6, 1.7, 26.43)); add(1.75, 1.15, 0.1, x + 1.6, 1.7, 26.47, '#e8eef6');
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
    // Wooden fence through the forest, foam wedges that mark the edge, and big boards on posts.
    for (const [from, to, side] of [[64, 148, 1], [70, 182, -1], [296, 392, -1], [344, 430, 1], [516, 558, -1]] as const) for (let s: number = from; s < to; s += 2.6) {
      const at = (u: number): [number, number, number] => { c.point(u, side * (c.at(c.half, u) + 2.1), p); return [p.x, p.y, p.z]; }, a = at(s), b = at(s + 2.6), len = Math.hypot(b[0] - a[0], b[2] - a[2]), yaw = Math.atan2(-(b[2] - a[2]), b[0] - a[0]), roll = Math.atan2(b[1] - a[1], len), v = 0.9 + 0.1 * ((s * 7.3) % 1);
      parts.push(paint(box(0.13, 1.35, 0.13).rotateY(yaw).translate(a[0], a[1] + 0.55, a[2]), '#6a4a2f'), paint(box(0.17, 0.07, 0.17).rotateY(yaw).translate(a[0], a[1] + 1.26, a[2]), '#f2f6fb')); for (const h of [0.42, 0.75, 1.08]) parts.push(paint(box(len + 0.1, 0.14 * v, 0.045, len / 2, 0, -0.08).rotateZ(roll).rotateY(yaw).translate(a[0], a[1] + h, a[2]), h > 1 ? '#7a5738' : '#6f4e32'));
    }
    const foam = merge([paint(new THREE.CylinderGeometry(0.17, 0.25, 0.3, 4, 1).rotateY(Math.PI / 4).scale(2.6, 1, 0.8).translate(0, 0.15, 0), '#20242c'), paint(new THREE.CylinderGeometry(0.19, 0.2, 0.06, 4, 1).rotateY(Math.PI / 4).scale(2.6, 1, 0.8).translate(0, 0.265, 0), '#ff5a1f'), paint(box(0.4, 0.02, 0.1, 0, 0.305, 0), '#eef3fa')]);
    for (let s = 68; s < 612; s += 13) for (const side of [-1, 1]) { c.point(s + (side > 0 ? 6 : 0), side * (c.at(c.half, s) + 0.5), p); parts.push(foam.clone().rotateZ(p.slope).rotateY(Math.atan2(-p.tz, p.tx)).translate(p.x, Math.max(p.y, this.ground(p.x, p.z).h) + 0.07, p.z)); }
    for (const [s, side, k0] of [[72, 1, 0], [128, 1, 3], [336, -1, 5], [372, 1, 6], [420, 1, 2], [534, 1, 1], [560, 1, 4]] as const) { const d = side * (c.at(c.half, s) + 5.2); c.point(s, d, p); const y = this.ground(p.x, p.z).h, a = Math.atan2(-p.tx * 0.75 - side * p.tz * -0.66, -p.tz * 0.75 + side * -p.tx * 0.66), r = k0 * 96 / 1024;
      sign(6.4, 1.9, 0, r, 0.49, r + 96 / 1024, p.x, y + 2.3, p.z, a); parts.push(paint(box(6.6, 2.1, 0.1, 0, 0, -0.08).rotateY(a).translate(p.x, y + 2.3, p.z), '#e9eef5')); for (const o of [-2.6, 2.6]) parts.push(paint(box(0.12, 3, 0.12, o, 0, -0.2).rotateY(a).translate(p.x, y + 1, p.z), '#5a6675')); }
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
    this.group.add(m, sg, new THREE.Mesh(merge(win), this.windows));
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
    const Q = QUALITY[q]; this.treeNear = Q.treeNear; this.crowd.share = Q.crowd; this.crowd.closeMax = Q.crowdNear;
    if (this.sun.shadow.mapSize.x !== Q.shadow) { this.sun.shadow.mapSize.set(Q.shadow, Q.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  update(dt: number, focus: THREE.Vector3, cam: THREE.Vector3, dir: THREE.Vector3, scoped: boolean, hero: THREE.Vector3): void {
    this.time.value += dt; this.cheer.value = Math.max(0, this.cheer.value - dt * 0.4);
    this.updateCovers(dt); this.crowd.update(dt, cam, dir, scoped, hero);
    this.snow_.uBlow.value.x += (this.wind.value * 0.9 + this.light.snow[2]) * dt; this.snow_.uBlow.value.y += dt * 0.12;
    const d = this.light.sunDir, l = Math.hypot(...d), step = 0.5;
    // Snap the shadow camera so that shadow edges do not swim.
    const fx = Math.round(focus.x / step) * step, fy = Math.round(focus.y / step) * step, fz = Math.round(focus.z / step) * step;
    this.sun.target.position.set(fx, fy, fz); this.sun.position.set(fx + (d[0] / l) * 150, fy + (d[1] / l) * 150, fz + (d[2] / l) * 150);
    for (const c of this.cells) { const near = !scoped && Math.hypot(c.x - cam.x, c.z - cam.z) < this.treeNear + 30; c.near.visible = c.trunk.visible = near; c.far.visible = !near; }
  }
}
