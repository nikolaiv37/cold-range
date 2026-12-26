import * as THREE from 'three';
import { Rng } from '../sim/rng';

/** Paints a flat spruce branch: twigs, thousands of needles, and snow lying on top. */
function branchTexture(): THREE.CanvasTexture {
  const W = 1024, H = 512, e = document.createElement('canvas'); e.width = W; e.height = H; const c = e.getContext('2d')!, r = new Rng(31); c.lineCap = 'round';
  const needles = (x0: number, y0: number, x1: number, y1: number, len: number): void => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 1.7, a = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; for (const s of [-1, 1]) { const b = a + s * r.range(0.45, 1.05), l = len * (1 - t * 0.45) * r.range(0.7, 1.15), g = r.range(0, 1); c.strokeStyle = `rgb(${24 + g * 46},${54 + g * 58},${26 + g * 20})`; c.lineWidth = r.range(1.6, 2.9); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); c.stroke(); } }
  };
  const twigs: number[][] = []; const main = [0, H / 2, W * 0.97, H / 2]; c.strokeStyle = '#3a2c22'; c.lineWidth = 11; c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W * 0.9, H / 2); c.stroke();
  for (let i = 0; i < 15; i++) { const t = 0.05 + (i / 15) * 0.88, x = W * t, L = (H * 0.5) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.28 + t * 0.72)), 0.8) * r.range(0.85, 1.05) + 14; for (const s of [-1, 1]) { const a = s * r.range(0.78, 0.98); twigs.push([x, H / 2, x + Math.cos(a) * L, H / 2 + Math.sin(a) * L]); } }
  for (const [x0, y0, x1, y1] of twigs) { c.strokeStyle = '#33291f'; c.lineWidth = 4; c.beginPath(); c.moveTo(x0!, y0!); c.lineTo(x1!, y1!); c.stroke(); needles(x0!, y0!, x1!, y1!, 25); for (let k = 0; k < 3; k++) { const t = 0.3 + k * 0.22, x = x0! + (x1! - x0!) * t, y = y0! + (y1! - y0!) * t, a = Math.atan2(y1! - y0!, x1! - x0!) - Math.sign(y1! - y0!) * 0.6, l = 62 * (1 - t * 0.5); needles(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 18); } }
  needles(main[0]!, main[1]!, main[2]!, main[3]!, 26);
  // Snow settles along the twigs in broken lumps, so that needles still show between them.
  const lump = (x: number, y: number, s: number): void => { for (let k = 0; k < 7; k++) { const v = 222 + r.range(0, 30); c.fillStyle = `rgba(${v - 6},${v + 1},${Math.min(255, v + 10)},.93)`; c.beginPath(); c.ellipse(x + r.range(-s, s), y + r.range(-s, s) * 0.6, s * r.range(0.35, 0.85), s * r.range(0.25, 0.6), r.range(0, 3), 0, 6.3); c.fill(); } };
  for (const [x0, y0, x1, y1] of twigs) for (let t = 0.12; t < 0.96; t += 0.13) if (r.next() < 0.27) lump(x0! + (x1! - x0!) * t, y0! + (y1! - y0!) * t, r.range(7, 14) * (1.1 - t * 0.5)); for (let x = 10; x < W * 0.94; x += 21) if (r.next() < 0.55) lump(x, H / 2 + r.range(-5, 5), r.range(8, 15));
  const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** A spruce of height 1: whorls of drooping branches around a trunk. Returns foliage only. */
function foliage(seed: number): THREE.BufferGeometry {
  const r = new Rng(seed), pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], levels = 14;
  for (let k = 0; k < levels; k++) {
    const t = k / (levels - 1), y = 0.09 + Math.pow(t, 0.92) * 0.84, n = t > 0.8 ? 3 : t > 0.45 ? 4 : 5, R = (0.205 * Math.pow(1 - t, 0.82) + 0.022) * r.range(0.92, 1.08);
    for (let i = 0; i < n; i++) {
      const a = ((i + r.range(-0.22, 0.22)) / n) * 6.283 + k * 2.4, L = R * r.range(0.82, 1.15), w = L * 0.64 + 0.007, ca = Math.cos(a), sa = Math.sin(a), droop = (0.32 - t * 0.55) * L * r.range(0.8, 1.2), b = pos.length / 3, tw = r.range(-0.3, 0.3);
      // Out along the branch it sinks, and the very end turns up a little.
      for (const [q, dy] of [[0, 0.02 * L], [0.55, -0.62 * droop], [1.04, -droop * 0.86]] as const) for (const s of [-1, 1]) {
        const d = q * L, x = ca * d - sa * w * s, z = sa * d + ca * w * s, h = y + dy - (q > 0 ? 0.16 * w : 0) + s * tw * w * 0.35; pos.push(x, h, z); const l = Math.hypot(ca * 0.72, 0.75, sa * 0.72); nor.push((ca * 0.72 - sa * s * 0.3) / l, 0.75 / l, (sa * 0.72 + ca * s * 0.3) / l); uv.push(q === 1.04 ? 1 : q * 0.96, 0.5 + s * 0.5); const sh = 0.66 + 0.46 * q; col.push(sh, sh, Math.min(1, sh * 1.05));
      }
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 2, b + 3, b + 4, b + 4, b + 3, b + 5);
    }
  }
  // Two upright cards make the leader at the top.
  for (const a of [0.4, 1.97]) { const b = pos.length / 3; for (const [d, h] of [[-0.018, 0.86], [0.018, 0.86], [-0.018, 1.0], [0.018, 1.0]] as const) { pos.push(Math.cos(a) * d, h, Math.sin(a) * d); nor.push(0, 1, 0); uv.push(h > 0.9 ? 1 : 0.45, d > 0 ? 0.86 : 0.14); col.push(0.95, 0.95, 1); } idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
}

/** Keeps needles from dissolving far away and gives soft edges with multisampling. */
function leafMaterial(map: THREE.Texture, wind: { time: THREE.IUniform; wind: THREE.IUniform } | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide, alphaTest: 0.36, envMapIntensity: 0.5 });
  m.onBeforeCompile = (s) => {
    if (wind) { s.uniforms.time = wind.time; s.uniforms.wind = wind.wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time,wind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph_=instanceMatrix[3].x*.31+instanceMatrix[3].z*.17; float r_=length(position.xz); transformed.xz+=vec2(sin(time*1.3+ph_+position.y*3.),cos(time*1.1+ph_))*(.0016+.0011*abs(wind))*(position.y*position.y+r_*2.2); transformed.y+=sin(time*2.3+ph_+r_*30.)*r_*.012*(.3+abs(wind)*.25);'); }
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{ vec2 d_=fwidth(vMapUv*1024.); diffuseColor.a*=1.+clamp(log2(max(max(d_.x,d_.y),1.)),0.,5.)*.22; }')
      // Both sides of a card are lit like the crown it belongs to.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
  };
  m.customProgramCacheKey = () => `leaf${wind !== null}`; return m;
}

export interface TreeKit { near: THREE.BufferGeometry[]; nearMat: THREE.Material; trunk: THREE.BufferGeometry; trunkMat: THREE.Material; far: THREE.BufferGeometry; farMat: THREE.Material }

/** Near trees are real branches. Far trees are pictures of the same tree on three crossed cards. */
export function treeKit(renderer: THREE.WebGLRenderer, wind: { time: THREE.IUniform; wind: THREE.IUniform }): TreeKit {
  const tex = branchTexture(), near = [foliage(3), foliage(8), foliage(21)], trunk = new THREE.CylinderGeometry(0.003, 0.0165, 0.97, 7).translate(0, 0.46, 0), trunkMat = new THREE.MeshStandardMaterial({ color: '#4a382c', roughness: 0.95 });
  // Photograph one tree without light, so that the scene can light the picture later.
  const flat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4 }), scene = new THREE.Scene(); scene.add(new THREE.Mesh(near[0]!, flat), new THREE.Mesh(trunk, new THREE.MeshBasicMaterial({ color: '#4a382c' })));
  const cam = new THREE.OrthographicCamera(-0.26, 0.26, 1.02, -0.02, 0.1, 4); cam.position.set(0, 0.12, 2); cam.lookAt(0, 0.0, 0); cam.position.y = 0.12; cam.updateMatrixWorld();
  const rt = new THREE.WebGLRenderTarget(384, 768, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, samples: 4 }), old = renderer.getClearAlpha(), tone = renderer.toneMapping, col = renderer.getClearColor(new THREE.Color()).clone();
  renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor('#5f7f78', 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.setClearColor(col, old); renderer.toneMapping = tone; rt.texture.anisotropy = 4; flat.dispose();
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], cc: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI + 0.2, ca = Math.cos(a), sa = Math.sin(a), b = pos.length / 3; for (const [s, h] of [[-1, -0.02], [1, -0.02], [-1, 1.02], [1, 1.02]] as const) { pos.push(ca * 0.26 * s, h, sa * 0.26 * s); const l = Math.hypot(0.75, 0.6); nor.push((ca * 0.75 * s) / l, 0.6 / l, (sa * 0.75 * s) / l); uv.push((s + 1) / 2, h > 0 ? 1 : 0); cc.push(0.7, 0.84, 0.68); } idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  const far = new THREE.BufferGeometry(); far.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); far.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); far.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); far.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); far.setIndex(idx);
  return { near, nearMat: leafMaterial(tex, wind), trunk, trunkMat, far, farMat: leafMaterial(rt.texture, null) };
}
