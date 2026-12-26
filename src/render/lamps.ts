import * as THREE from 'three';
import type { Course, CoursePoint } from '../sim/course';
import { box, merge, paint } from './geo';

const SIZE = 860, CX = -30, CZ = 40, N = 256;
/** Shared by every lit surface: how much of the floodlight reaches a place on the ground. */
export const FLOOD = { uFlood: { value: 0 }, uFloodMap: { value: null as THREE.DataTexture | null } };

/** Floodlight masts along the course. One shadow-casting light is enough: a map says where the lamps reach. */
export class Lamps {
  readonly group = new THREE.Group();
  private glow: THREE.ShaderMaterial; private heads: THREE.MeshBasicMaterial; private halo: THREE.Points;

  constructor(course: Course, ground: (x: number, z: number) => { h: number }) {
    const p: CoursePoint = { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }, masts: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [], at: number[] = [], pools: [number, number, number, number][] = [];
    const mast = (x: number, z: number, h: number, facing: number, reach: number, wide: number): void => {
      const y = ground(x, z).h; masts.push(paint(new THREE.CylinderGeometry(0.06 + h * 0.003, 0.09 + h * 0.006, h, 7).translate(x, y + h / 2, z), '#7d8a99'), paint(box(wide, 0.09, 0.09, 0, 0, 0).rotateY(facing).translate(x, y + h - 0.1, z), '#66727f'));
      const fx = Math.sin(facing), fz = Math.cos(facing), n = Math.max(2, Math.round(wide / 0.7));
      for (let i = 0; i < n; i++) { const o = (i / (n - 1) - 0.5) * (wide - 0.4), lx = x + fz * o, lz = z - fx * o; masts.push(paint(box(0.5, 0.38, 0.2).rotateX(0.55).rotateY(facing).translate(lx, y + h, lz), '#39424e')); heads.push(new THREE.PlaneGeometry(0.42, 0.3).translate(0, 0, 0.115).rotateX(0.55).rotateY(facing).translate(lx, y + h, lz)); at.push(lx + fx * 0.3, y + h - 0.08, lz + fz * 0.3); }
      pools.push([x + fx * h * 0.55, z + fz * h * 0.55, reach, 1]);
    };
    for (let s = 66; s < 622; s += 27) { const side = Math.floor(s / 27) % 2 ? 1 : -1, d = side * (course.at(course.half, s) + 4.4); course.point(s, d, p); mast(p.x, p.z, 9.5, Math.atan2(side * p.tz, -side * p.tx), 13, 1.5); }
    // The stadium and the range get tall towers.
    for (const x of [-122, -78, -34, 18]) mast(x, 24.4, 17, Math.PI, 27, 3.6);
    for (const x of [-120, -52]) mast(x, -36, 15, x < -80 ? Math.PI / 2 : -Math.PI / 2, 25, 3.6);
    for (let x = -112; x < -54; x += 14) pools.push([x, -54, 17, 1]);
    const m = new THREE.Mesh(merge(masts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 })); m.castShadow = true;
    this.heads = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }); this.group.add(m, new THREE.Mesh(merge(heads), this.heads));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.glow = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 }, h: { value: 900 } },
      vertexShader: 'uniform float h; varying float a; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); p.xyz*=1.-.4/length(p.xyz); gl_Position=projectionMatrix*p; float s=2.7*h*projectionMatrix[1][1]*.5/-p.z; a=min(1.,s/6.)*exp(-length(p.xyz)*.0035); gl_PointSize=clamp(s,2.,260.); }',
      fragmentShader: 'uniform float k; varying float a; void main(){ vec2 q=gl_PointCoord-.5; float r=length(q)*2.; float s=pow(max(0.,1.-r),3.)*.55+exp(-r*r*60.)*1.4+.10*max(0.,1.-r)*exp(-abs(q.y)*70.); gl_FragColor=vec4(vec3(.86,.93,1.)*s*a*k,1.); }' });
    this.halo = new THREE.Points(g, this.glow); this.halo.renderOrder = 4; this.halo.frustumCulled = false; this.group.add(this.halo);
    const map = new Uint8Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = CX + ((i + 0.5) / N - 0.5) * SIZE, z = CZ + ((j + 0.5) / N - 0.5) * SIZE; let v = 0; for (const [a, b, r, w] of pools) { const d = ((x - a) * (x - a) + (z - b) * (z - b)) / (r * r); if (d < 9) v += w * Math.exp(-d * 0.9); } map[j * N + i] = 255 * (1 - Math.exp(-v * 1.5)); }
    const t = new THREE.DataTexture(map, N, N, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; FLOOD.uFloodMap.value = t;
  }
  set(k: number): void { FLOOD.uFlood.value = k >= 1 ? 1 : 0; this.glow.uniforms.k!.value = k; this.halo.visible = k > 0; if (k > 0) this.heads.color.setRGB(1.4 + 3.2 * k, 1.5 + 3.4 * k, 1.7 + 3.6 * k); else this.heads.color.set('#cfd9e6'); }
  update(height: number): void { this.glow.uniforms.h!.value = height; }
}

/** Lets a material receive the lamps: at night the main light only counts where a mast stands. */
export function flooded(m: THREE.Material): void {
  if (!(m instanceof THREE.MeshStandardMaterial) || m.userData.flood) return; m.userData.flood = true;
  const old = m.onBeforeCompile, key = m.customProgramCacheKey();
  const chunk = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=flood_;');
  m.onBeforeCompile = (s, r) => {
    old.call(m, s, r); Object.assign(s.uniforms, FLOOD);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlood; uniform sampler2D uFloodMap;')
      .replace('#include <lights_fragment_begin>', `float flood_=1.; if(uFlood>.5){ vec3 w_=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; flood_=texture2D(uFloodMap,(w_.xz-vec2(${CX}.,${CZ}.))/${SIZE}.+.5).r; }\n${chunk}\n#if defined( RE_IndirectDiffuse )\nif(uFlood>.5) irradiance+=vec3(1.0,1.06,1.18)*flood_*.95;\n#endif`);
  };
  m.customProgramCacheKey = () => `${key}|flood`;
}
