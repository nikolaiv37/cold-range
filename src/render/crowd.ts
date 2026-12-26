import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course, CoursePoint } from '../sim/course';
import { Rng } from '../sim/rng';
import { spectatorGeometry } from './body';
import { flagAtlas } from './flags';
import { box, instancedColors, merge, paint, partMaterial } from './geo';

const CLOSE = 13, MID = 26, FAR = 330, MAX_CLOSE = 90, MAX_MID = 900; // metres and counts for the three levels of detail
/** x, y, z, turn, kind (0 spectator, 1 official, 2 coach or camera operator), jacket, hat */
type Seat = [number, number, number, number, number, THREE.Color, THREE.Color];
type Stand = [from: number, to: number, side: number, rows: number, fill: number, bleacher: boolean];
const STANDS: Stand[] = [[8, 62, -1, 6, 0.93, true], [150, 184, 1, 2, 0.75, false], [185, 290, 1, 7, 0.95, true], [185, 290, -1, 5, 0.93, true], [300, 340, 1, 2, 0.55, false], [395, 434, -1, 2, 0.6, false], [436, 512, -1, 6, 0.95, true], [520, 556, 1, 2, 0.5, false], [562, 612, -1, 3, 0.85, false]];

/** Moods are shared by all three versions of a person. o is where the person stands. */
const MOOD = `float ph=fract(sin(dot(o.xz,vec2(12.9,78.2)))*43758.5)*6.28; float kind=floor(iB.x*.5), calm=step(.5,kind); vec2 dp=o.xz-vec2(px,pz); float close_=exp(-dot(dp,dp)/700.);
  float wv=step(30.5,o.z)*step(o.z,43.)*exp(-(o.x-waveX)*(o.x-waveX)/14.); float joy=max(0.,cheer)+close_*.9+wv*2.; float e=max(0.,.25+cheer+close_*.8)*(1.-calm); float arm=clamp(step(ph,1.5)*step(-.05,cheer)+joy*(.7+ph*.12),0.,1.)*(1.-calm);`;

export class Crowd {
  readonly group = new THREE.Group(); /** steps of the stands, to be merged with the other buildings */ readonly structure: THREE.BufferGeometry[] = [];
  readonly uniforms: Record<string, THREE.IUniform<number>>; share = 1; closeMax = 44;
  private seats: Seat[] = []; private taken = new Set<string>();
  private meshes: THREE.InstancedMesh[] = []; private base!: Float32Array; private col!: Float32Array; private wave = 60; private waveT = 6;
  private flagMesh!: THREE.InstancedMesh; private reach = CLOSE; private t = 0; private at = new THREE.Vector3(); private dir = new THREE.Vector3(); private m4 = new THREE.Matrix4(); private count = [0, 0, 0];

  constructor(course: Course, laneX: number[], time: THREE.IUniform<number>, cheer: THREE.IUniform<number>) {
    this.uniforms = { time, cheer, waveX: { value: 60 }, px: { value: 0 }, pz: { value: 0 } };
    const rng = new Rng(5), p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }, C = (x: string): THREE.Color => new THREE.Color(x);
    const jackets = ['#c8262f', '#1f5fb8', '#f0b323', '#157a5a', '#e8ecf2', '#232936', '#e2632b', '#1a2f63', '#2aa3c7', '#a41f28', '#3c4454', '#d7dde6', '#7d1f3a', '#2b3a4e', '#4b5a44', '#6b5a48', '#8d99a8', '#20303a', '#54606e', '#31443f', '#1c2430'].map(C), hats = ['#c8262f', '#f0b323', '#e8ecf2', '#1f5fb8', '#232936', '#157a5a', '#5b2230', '#3a4658', '#b9a78c'].map(C), shade = (c: THREE.Color): THREE.Color => c.clone().multiplyScalar(rng.range(0.62, 1.04));
    // Groups of friends wear the same colours, as fans of one nation do.
    const fan = (x: number, z: number): [THREE.Color, THREE.Color] => { const g = Math.abs(Math.floor(x / 5.5) * 7 + Math.floor(z / 4.2) * 13), one = rng.next() < 0.5; return [shade(jackets[(one ? g % 13 : rng.int(1e6)) % jackets.length]!), shade(hats[(one ? g + 1 : rng.int(1e6)) % hats.length]!)]; };
    const sit = (x: number, y: number, z: number, a: number): void => { this.seats.push([x, y, z, a, 0, ...fan(x, z)]); this.taken.add(`${Math.floor(x / 3)},${Math.floor(z / 3)}`); };
    for (let r = 0; r < 10; r++) for (let x = -37.4; x < 45.4; x += 0.56) if (Math.abs(((x + 200) % 13.8) - 0.6) > 0.7 && rng.next() < 0.94) sit(x + rng.range(-0.08, 0.08), 0.55 + r * 0.55, 31.5 + r * 1.1, Math.PI + rng.range(-0.3, 0.3));
    for (const [from, to, side, rows, fill, steps] of STANDS) for (let r = 0; r < rows; r++) {
      const off = 3.1 + r * (steps ? 0.95 : 0.85), lift = steps ? 0.3 + r * 0.46 : 0.08;
      for (let s = from; s < to;) {
        const d = side * (course.at(course.half, s) + off), k = Math.max(0.4, 1 - d * course.at(course.k, s)); course.point(s, d, p);
        if (rng.next() < fill) sit(p.x, p.y + lift, p.z, Math.atan2(side * p.tz, -side * p.tx) + rng.range(-0.35, 0.35)); s += (0.56 + (steps ? 0 : rng.range(0, 0.35))) / k;
      }
      if (steps) for (let s = from; s < to; s += 2.5) { const d = side * (course.at(course.half, s + 1.25) + off), k = Math.max(0.4, 1 - d * course.at(course.k, s + 1.25)); course.point(s + 1.25, d, p); this.structure.push(paint(box(2.62 * k, lift + 1.6, 0.93, 0, (lift - 1.6) / 2, 0).rotateY(Math.atan2(-p.tz, p.tx)).translate(p.x, p.y, p.z), r % 2 ? '#8794a8' : '#98a5b7')); if (r === rows - 1) this.structure.push(paint(box(2.62 * k, 1, 0.06, 0, lift + 0.55, side * 0.55).rotateY(Math.atan2(-p.tz, p.tx)).translate(p.x, p.y, p.z), '#5b6779')); }
    }
    for (let i = this.seats.length - 1; i > 0; i--) { const j = rng.int(i + 1), t = this.seats[i]!; this.seats[i] = this.seats[j]!; this.seats[j] = t; } // lower quality thins the crowd evenly
    // People at work. They come first, so no quality level removes them.
    const staff: Seat[] = [], work = (x: number, y: number, z: number, a: number, kind: number, jacket: string, hat: string): void => { staff.push([x, y, z, a, kind, C(jacket), C(hat)]); }, gear: THREE.BufferGeometry[] = [];
    const tripod = (x: number, y: number, z: number, a: number, big: boolean): void => {
      for (let i = 0; i < 3; i++) gear.push(paint(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 4).translate(0, -0.72, 0).rotateX(0.27).rotateY((i / 3) * 6.283).translate(x, y + 1.47, z), '#2a3038'));
      gear.push(paint((big ? merge([box(0.2, 0.26, 0.5).toNonIndexed(), new THREE.CylinderGeometry(0.075, 0.09, 0.32, 10).rotateX(Math.PI / 2).translate(0, 0, 0.38).toNonIndexed()]) : new THREE.CylinderGeometry(0.045, 0.028, 0.42, 9).rotateX(Math.PI / 2)).rotateY(a).translate(x, y + 1.55, z), big ? '#20252d' : '#3d5a46'));
    };
    const suits = ['#c8202f', '#0f7fd0', '#f0b323', '#157a5a', '#10233f', '#e2632b', '#e8ecf2'];
    for (let i = 0; i < 9; i++) { const x = -112 + i * 6.3 + rng.range(-0.8, 0.8); if (x > -57) break; work(x, 0.03, 9.3, Math.PI, 2, suits[i % 7]!, suits[(i + 3) % 7]!); tripod(x + 0.05, 0, 8.72, Math.PI, false); if (i % 2) work(x + 1.1, 0.03, 9.9, Math.PI - 0.5, 1, suits[(i + 1) % 7]!, suits[(i + 4) % 7]!); }
    const hiVis = '#ffb400', navy = '#10233f'; work(laneX[0]! - 2.3, 0.03, -8.6, 1.57, 1, hiVis, navy); work(laneX[15]! + 2.3, 0.03, -8.6, -1.57, 1, hiVis, navy); work(-38, 0.03, 13.6, 2.6, 1, hiVis, navy); work(2.2, 0.03, 8.8, Math.PI, 1, hiVis, navy); work(-2.6, 0.03, -8.7, 0, 1, hiVis, navy);
    for (const [s, side] of [[84, -1], [142, -1], [334, -1], [392, 1], [470, 1], [545, -1]] as const) { course.point(s, side * (course.at(course.half, s) + 1.3), p); work(p.x, p.y + 0.05, p.z, Math.atan2(side * p.tz, -side * p.tx), 1, hiVis, navy); }
    for (const [s, side] of [[4, 1], [178, 1], [296, 1], [448, 1]] as const) { const d = side * (course.at(course.half, s) + 1.9); course.point(s, d, p); const a = Math.atan2(side * p.tz * 0.6 - p.tx * 0.8, -side * p.tx * 0.6 - p.tz * 0.8); work(p.x, p.y + 0.05, p.z, a, 2, '#232936', '#c8202f'); tripod(p.x + Math.sin(a) * 0.6, p.y + 0.05, p.z + Math.cos(a) * 0.6, a, true); }
    this.seats = [...staff, ...this.seats]; const g = new THREE.Mesh(merge(gear), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })); g.castShadow = true; this.group.add(g);
  }
  /** Trees keep away from places where people stand. */
  occupied(x: number, z: number): boolean { const i = Math.floor(x / 3), j = Math.floor(z / 3); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (this.taken.has(`${i + a},${j + b}`)) return true; return false; }

  build(renderer: THREE.WebGLRenderer): void {
    const n = this.seats.length, simple = spectatorGeometry(paint, true);
    // Arms rest until there is something to cheer. Coaches hold theirs at the scope. Bells are only shown by some.
    const mat = partMaterial({ roughness: 0.85 }, `vec3 o=instanceMatrix[3].xyz; ${MOOD} float bell=step(abs(part-.35),.04); if(abs(part-.1)<.03&&ph<2.6) transformed=vec3(0.,1.6,0.);
      if(kind<.5&&part>.9&&part<1.4){ if(ph>4.1&&position.y>1.2) vColor.rgb=mix(vColor.rgb,vec3(.82,.85,.9),.85); else if(ph>2.9&&ph<=4.1&&position.y<1.02) vColor.rgb*=.4; } if(part<.05&&color.r>.7&&fract(ph*7.)>.78) vColor.rgb*=vec3(.5,.42,.38); if(bell>.5&&(ph<1.2||ph>2.6||calm>.5)) transformed=vec3(0.,1.1,0.);
      if(fract(part)>.2){ transformed.x+=bell*sin(time*21.+ph)*.05*(.4+joy); float an=2.5*(1.-arm); if(kind>1.5) an=1.05; float ca=cos(an),sa=sin(an); vec2 q=transformed.yz-vec2(1.33,0.); transformed.yz=vec2(1.33,0.)+vec2(q.x*ca-q.y*sa,q.x*sa+q.y*ca); vec3 nn=vec3(normal.x,normal.y*ca-normal.z*sa,normal.y*sa+normal.z*ca); vNormal=normalize(normalMatrix*(mat3(instanceMatrix)*nn)); }
      transformed.y+=(abs(sin(time*(3.2+ph*.25)+ph))*.16*e+wv*.28*(1.-calm))*step(.02,position.y); transformed.x+=sin(time*2.+ph)*.05*e*position.y;`, this.uniforms);
    const make = (geo: THREE.BufferGeometry, m: THREE.Material, max: number): void => { instancedColors(geo, max); const im = new THREE.InstancedMesh(geo, m, max); im.frustumCulled = false; im.receiveShadow = true; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.meshes.push(im); this.group.add(im); };
    const fine = spectatorGeometry(paint); make(fine, mat, MAX_CLOSE); make(simple, mat, MAX_MID); make(new THREE.PlaneGeometry(1.2, 2.2).translate(0, 1.1, 0), this.pictures(renderer, fine), n);
    const rng = new Rng(9), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s3 = new THREE.Vector3(); this.base = new Float32Array(n * 16); this.col = new Float32Array(n * 6);
    this.seats.forEach((s, i) => { const k = rng.range(0.9, 1.08); this.m4.compose(v.set(s[0], s[1], s[2]), q.setFromAxisAngle(up, s[3]), s3.set(k * rng.range(0.94, 1.12), k, k)); this.m4.toArray(this.base, i * 16); s[5].toArray(this.col, i * 6); s[6].toArray(this.col, i * 6 + 3); this.col[i * 6 + 3]! += s[4] * 2; }); this.flags();
  }
  /** Every ninth fan or so waves the flag of a nation. */
  private flags(): void {
    const S = this.seats, own = S.map((_, i) => i).filter((i) => S[i]![4] === 0 && i % 8 === 0), cloth = new THREE.PlaneGeometry(0.78, 0.52, 6, 1).translate(0.41, 2.32, 0.3), pole = new THREE.BoxGeometry(0.018, 1.15, 0.018).translate(0.01, 2.02, 0.3); pole.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(48).fill(-1), 2));
    const g = mergeGeometries([cloth, pole])!, id = new THREE.InstancedBufferAttribute(new Float32Array(own.length), 1), m = new THREE.MeshStandardMaterial({ map: flagAtlas(), side: THREE.DoubleSide, roughness: 0.85 }), im = new THREE.InstancedMesh(g, m, own.length), rng = new Rng(77);
    own.forEach((i, k) => { this.m4.fromArray(this.base, i * 16); im.setMatrixAt(k, this.m4); const s = S[i]!; id.setX(k, rng.next() < 0.7 ? Math.abs(Math.floor(s[0] / 9) * 5 + Math.floor(s[2] / 7) * 3) % 18 : rng.int(18)); }); g.setAttribute('flagId', id);
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float flagId; varying float vPole; ${Object.keys(this.uniforms).map((u) => `uniform float ${u};`).join(' ')}`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPole=step(uv.x,-.5); vMapUv=(vec2(mod(flagId,6.),2.-floor(flagId/6.))+clamp(uv,.02,.98))/vec2(6.,3.);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvec3 iB=vec3(0.),o=instanceMatrix[3].xyz; ${MOOD} float cl=max(0.,uv.x); transformed.z+=sin(cl*6.-time*8.-ph)*.09*cl; transformed.y+=sin(cl*4.-time*6.+ph)*.05*cl; float sw=sin(time*(1.9+ph*.12)+ph)*(.22+.3*min(1.,joy)); vec2 pv=transformed.xy-vec2(.0,1.45); transformed.xy=vec2(.0,1.45)+vec2(pv.x*cos(sw)-pv.y*sin(sw),pv.x*sin(sw)+pv.y*cos(sw)); transformed.y+=abs(sin(time*(3.2+ph*.25)+ph))*.16*e;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPole;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.75,.72,.66),step(.5,vPole));');
    };
    im.frustumCulled = false; im.receiveShadow = true; this.flagMesh = im; this.group.add(im);
  }
  get size(): number { return this.seats.length; }

  /** Far away a person is a flat picture. Red holds the jacket, green the hat, blue skin or trousers; the shades are kept. */
  private pictures(renderer: THREE.WebGLRenderer, person: THREE.BufferGeometry): THREE.Material {
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { lift: { value: 0 } },
      vertexShader: 'attribute float part; attribute vec3 color; uniform float lift; varying vec3 c; void main(){ vec3 p=position,n=normal; if(abs(part-.35)<.04) p=vec3(0.,1.1,0.); if(fract(part)>.2){ float an=2.5*(1.-lift),ca=cos(an),sa=sin(an); p.yz=vec2(1.33,0.)+vec2((p.y-1.33)*ca-p.z*sa,(p.y-1.33)*sa+p.z*ca); n.yz=vec2(n.y*ca-n.z*sa,n.y*sa+n.z*ca); } float s=.45+.4*max(0.,n.y)+.22*max(0.,n.z)+.12*n.x; c=part>1.5?vec3(0.,s,0.):part>.9?vec3(s,0.,0.):vec3(0.,0.,color.r>.5?.5+.5*s:.45*s); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
      fragmentShader: 'varying vec3 c; void main(){ gl_FragColor=vec4(c,1.); }' });
    const scene = new THREE.Scene(), mesh = new THREE.Mesh(person, m), cam = new THREE.OrthographicCamera(-0.6, 0.6, 2.2, 0, 0.1, 6); scene.add(mesh); cam.position.set(0, 0, 3); const rt = new THREE.WebGLRenderTarget(256, 256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
    const color = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha(); renderer.setClearColor('#000000', 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.autoClear = false;
    for (let i = 0; i < 2; i++) { rt.viewport.set(i * 128, 0, 128, 256); renderer.setRenderTarget(rt); m.uniforms.lift!.value = i; renderer.render(scene, cam); }
    renderer.autoClear = true; rt.viewport.set(0, 0, 256, 256); renderer.setRenderTarget(null); renderer.setClearColor(color, alpha); m.dispose();
    const out = new THREE.MeshStandardMaterial({ roughness: 0.9, alphaTest: 0.35 }); out.defines = { USE_UV: '' };
    out.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { people: { value: rt.texture } });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 iA,iB; varying vec3 vJ,vH; varying float vF; ${Object.keys(this.uniforms).map((u) => `uniform float ${u};`).join(' ')}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 o=instanceMatrix[3].xyz; ${MOOD} float k2=dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz), hop=abs(sin(time*(3.2+ph*.25)+ph))*.16*e+wv*.28;
          vec3 to=normalize(vec3(cameraPosition.x-o.x,0.,cameraPosition.z-o.z)); vec3 off=vec3(to.z,0.,-to.x)*(position.x*(ph>3.1?-1.:1.)+sin(time*2.+ph)*.05*e*position.y)+vec3(0.,position.y+hop,0.);
          transformed=(transpose(mat3(instanceMatrix))*off)/sqrt(k2); vNormal=normalize((viewMatrix*vec4(normalize(to+vec3(0.,.55,0.)),0.)).xyz); vJ=iA; vH=iB-vec3(kind*2.,0.,0.); vF=step(.5,arm+.35*sin(time*(1.1+ph*.2)+ph*3.)*step(.05,arm));`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D people; varying vec3 vJ,vH; varying float vF;')
        .replace('#include <color_fragment>', 'vec4 t=texture2D(people,vec2((vUv.x+vF)*.5,vUv.y)); vec3 c=t.rgb/max(t.a,.05); diffuseColor.rgb=vJ*c.r+vH*c.g+(c.b>.47?vec3(.76,.46,.30)*(c.b*1.5-.45):vec3(.045,.06,.09)*c.b*3.); diffuseColor.a=t.a;')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
    };
    out.customProgramCacheKey = () => 'people'; return out;
  }

  /** clean shooting or a win sends a wave through the grandstand */
  startWave(): void { if (this.wave > 52) this.wave = -44; }
  update(dt: number, cam: THREE.Vector3, dir: THREE.Vector3, scoped: boolean, hero: THREE.Vector3): void {
    this.waveT -= dt; if (this.waveT < 0) { this.waveT = 26; this.startWave(); } if (this.wave < 60) this.wave += dt * 15; this.uniforms.waveX!.value = this.wave; this.uniforms.px!.value = hero.x; this.uniforms.pz!.value = hero.z;
    for (let i = 0; i < 3; i++) this.meshes[i]!.visible = !scoped && this.count[i]! > 0;
    this.flagMesh.visible = !scoped; this.t -= dt; if (scoped) { this.t = 0; return; } if (this.t > 0 && this.dir.dot(dir) > 0.97 && this.at.distanceToSquared(cam) < 9) return;
    this.t = 0.25; this.dir.copy(dir); this.at.copy(cam); this.sort(cam, dir);
  }
  private sort(cam: THREE.Vector3, dir: THREE.Vector3): void {
    const B = this.base, A = this.col, total = Math.floor(this.seats.length * this.share), c = this.count; c[0] = c[1] = c[2] = 0;
    for (let i = 0; i < total; i++) {
      const o = i * 16, ox = B[o + 12]! - cam.x, oz = B[o + 14]! - cam.z, d = Math.hypot(ox, oz); if (d > FAR || (d > 6 && ox * dir.x + oz * dir.z < d * 0.3)) continue;
      const l = d < this.reach && c[0]! < this.closeMax ? 0 : d < MID && c[1]! < MAX_MID ? 1 : 2, m = this.meshes[l]!, n = c[l]!++, M = m.instanceMatrix.array, a = m.geometry.getAttribute('iA').array, b = m.geometry.getAttribute('iB').array;
      for (let k = 0; k < 16; k++) M[n * 16 + k] = B[o + k]!; for (let k = 0; k < 3; k++) { a[n * 3 + k] = A[i * 6 + k]!; b[n * 3 + k] = A[i * 6 + 3 + k]!; }
    }
    // Detail goes to the nearest people first: the circle shrinks when it is full.
    this.reach = c[0]! >= this.closeMax ? Math.max(4, this.reach * 0.88) : Math.min(CLOSE, this.reach * 1.06);
    for (let i = 0; i < 3; i++) { const m = this.meshes[i]!; m.count = c[i]!; m.visible = c[i]! > 0; m.instanceMatrix.needsUpdate = m.geometry.getAttribute('iA').needsUpdate = m.geometry.getAttribute('iB').needsUpdate = true; }
  }
}
