import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** part 0 keeps the vertex colour, 1 takes the main instance colour, 2 the accent colour. */
export function paint(g: THREE.BufferGeometry, color: string, part = 0): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  o.deleteAttribute('uv');
  const n = o.getAttribute('position').count, c = new THREE.Color(color);
  const col = new Float32Array(n * 3), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; p[i] = part; }
  o.setAttribute('color', new THREE.BufferAttribute(col, 3));
  o.setAttribute('part', new THREE.BufferAttribute(p, 1));
  return o;
}
export const merge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('Geometry merge failed');
  return g;
};
export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Material with two instance colours, shared by athletes and spectators. */
export function partMaterial(params: THREE.MeshStandardMaterialParameters = {}, vertexExtra = '', uniforms: Record<string, THREE.IUniform> = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, ...params });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float part; attribute vec3 iA; attribute vec3 iB; ${Object.keys(uniforms).map((u) => `uniform float ${u};`).join(' ')}`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (part > 1.5) vColor.rgb *= iB - vec3(floor(iB.x * .5) * 2., 0., 0.); else if (part > 0.5) vColor.rgb *= iA;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexExtra}`);
  };
  m.customProgramCacheKey = () => `part${vertexExtra.length}`;
  return m;
}
export function instancedColors(g: THREE.BufferGeometry, n: number): { a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute } {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3), b = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
  g.setAttribute('iA', a); g.setAttribute('iB', b);
  return { a, b };
}

const hash = (x: number, y: number): number => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, y: number, oct = 4): number { let s = 0, a = 0.5; for (let i = 0; i < oct; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 9; a *= 0.5; } return s; }
