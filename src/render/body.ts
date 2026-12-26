import * as THREE from 'three';
import { lerp, smooth } from '../sim/math';
import { merge } from './geo';

/** Limb lengths in metres, shared with the pose code. */
export const THIGH = 0.45, SHIN = 0.46, UPPER = 0.29, FORE = 0.27;
/** Order of the bones in the matrix texture. Left before right. */
export const BONE = { torso: 0, pelvis: 1, head: 2, upper: 3, fore: 5, thigh: 7, shin: 9 } as const;
export const BONES = 11;
/** What a surface is made of: the shader picks colour and shine from this. */
const M = { paint: 0, suit: 1, skin: 3, hair: 4, bib: 5, lens: 6 } as const;

type V3 = [number, number, number];
/** height, half width, depth to the front, depth to the back */
type Row = [number, number, number, number];
type Area = [number, number, number, number]; // u, v, width, height in the suit texture
const AREA: Record<'torso' | 'armL' | 'armR' | 'legL' | 'legR' | 'hat' | 'plain', Area> = { torso: [0, 0, 0.5, 0.5], armL: [0.5, 0, 0.125, 0.5], armR: [0.625, 0, 0.125, 0.5], legL: [0, 0.5, 0.25, 0.5], legR: [0.25, 0.5, 0.25, 0.5], hat: [0.5, 0.5, 0.25, 0.25], plain: [0.78, 0.78, 0.2, 0.2] };
/** Second bone of a vertex, its weight, and the same point in that bone's own space. */
interface Bind { bone: number; w: number; at: V3; flip: boolean }
type Rig = (p: V3) => { bone: number; at: V3; second: Bind | null };

const TORSO: Row[] = [[-0.135, 0.05, 0.05, 0.07], [-0.1, 0.12, 0.09, 0.12], [-0.03, 0.157, 0.104, 0.14], [0.05, 0.154, 0.102, 0.127], [0.13, 0.138, 0.098, 0.1], [0.2, 0.137, 0.102, 0.096], [0.29, 0.158, 0.118, 0.108], [0.37, 0.174, 0.122, 0.12], [0.43, 0.176, 0.106, 0.116], [0.475, 0.145, 0.086, 0.104], [0.51, 0.092, 0.068, 0.088], [0.545, 0.06, 0.058, 0.07], [0.59, 0.054, 0.056, 0.062], [0.63, 0.052, 0.056, 0.06]];
const LEG: Row[] = [[-0.1, 0.03, 0.03, 0.05], [-0.06, 0.074, 0.074, 0.1], [0.02, 0.092, 0.088, 0.108], [0.12, 0.09, 0.094, 0.094], [0.22, 0.081, 0.09, 0.08], [0.33, 0.066, 0.073, 0.064], [0.405, 0.056, 0.063, 0.053], [0.45, 0.055, 0.066, 0.049], [0.5, 0.052, 0.058, 0.055], [0.58, 0.056, 0.05, 0.075], [0.66, 0.053, 0.046, 0.07], [0.76, 0.043, 0.04, 0.05], [0.85, 0.036, 0.036, 0.04], [0.92, 0.036, 0.037, 0.043]];
const ARM: Row[] = [[-0.082, 0.0005, 0.0005, 0.0005], [-0.072, 0.024, 0.027, 0.027], [-0.045, 0.043, 0.045, 0.047], [0.01, 0.057, 0.058, 0.06], [0.07, 0.056, 0.056, 0.058], [0.15, 0.048, 0.053, 0.05], [0.24, 0.04, 0.043, 0.043], [0.29, 0.039, 0.038, 0.044], [0.35, 0.043, 0.041, 0.043], [0.42, 0.037, 0.036, 0.038], [0.5, 0.029, 0.028, 0.029], [0.57, 0.026, 0.026, 0.027]];

/** Smooth profile through the given rows. */
function sample(rows: Row[], y: number): Row {
  let i = 0; while (i < rows.length - 2 && y > rows[i + 1]![0]) i++;
  const a = rows[Math.max(0, i - 1)]!, b = rows[i]!, c = rows[i + 1]!, d = rows[Math.min(rows.length - 1, i + 2)]!, t = Math.min(1, Math.max(0, (y - b[0]) / (c[0] - b[0])));
  const q = (k: 1 | 2 | 3): number => { const m0 = (c[k] - a[k]) / 2, m1 = (d[k] - b[k]) / 2, t2 = t * t, t3 = t2 * t; return Math.max(0.004, (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * m1); };
  return [y, q(1), q(2), q(3)];
}

class Builder {
  private pos: number[] = []; private p2: number[] = []; private bw: number[] = []; private col: number[] = []; private part: number[] = []; private uv: number[] = []; private idx: number[] = []; private flips: boolean[] = [];
  /** A closed surface from a grid of points. closed joins the last column to the first. */
  grid(rows: number, cols: number, at: (r: number, c: number) => { p: V3; uv: [number, number]; color?: string; part: number }, rig: Rig, outward = true): void {
    const base = this.pos.length / 3, k = new THREE.Color();
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const v = at(r, c), g = rig(v.p); this.pos.push(...g.at); const s = g.second; this.p2.push(...(s ? s.at : g.at)); this.bw.push(g.bone, s ? s.bone : g.bone, s ? s.w : 0); this.flips.push(!!s?.flip);
      k.set(v.color ?? '#ffffff'); this.col.push(k.r, k.g, k.b); this.part.push(v.part); this.uv.push(...v.uv);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = base + r * (cols + 1) + c, b = a + cols + 1; if (outward) this.idx.push(a, a + 1, b, b, a + 1, b + 1); else this.idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  /** Adds a ready-made shape that is fixed to one bone. */
  add(g: THREE.BufferGeometry, bone: number, color: string, part: number = M.paint): void {
    const src = g.index ? g.toNonIndexed() : g, p = src.getAttribute('position'), base = this.pos.length / 3, k = new THREE.Color(color), a = AREA.plain;
    for (let i = 0; i < p.count; i++) { const v: V3 = [p.getX(i), p.getY(i), p.getZ(i)]; this.pos.push(...v); this.p2.push(...v); this.bw.push(bone, bone, 0); this.flips.push(false); this.col.push(k.r, k.g, k.b); this.part.push(part); this.uv.push(a[0] + a[2] / 2, 1 - a[1] - a[3] / 2); this.idx.push(base + i); }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setIndex(this.idx);
    // Normals are taken from a rest pose. Points that sit together, such as a texture seam, share one normal.
    g.computeVertexNormals(); const n = g.getAttribute('normal'), seen = new Map<string, number[]>();
    for (let i = 0; i < n.count; i++) { const key = `${this.bw[i * 3]}|${this.part[i]}|${this.pos.slice(i * 3, i * 3 + 3).map((x) => Math.round(x * 5000)).join()}`; const l = seen.get(key); if (l) l.push(i); else seen.set(key, [i]); }
    for (const l of seen.values()) if (l.length > 1) { let x = 0, y = 0, z = 0; for (const i of l) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); } const q = Math.hypot(x, y, z) || 1; for (const i of l) n.setXYZ(i, x / q, y / q, z / q); }
    const n2: number[] = []; for (let i = 0; i < n.count; i++) { const f = this.flips[i] ? -1 : 1; n2.push(n.getX(i) * f, n.getY(i) * f, n.getZ(i)); }
    g.setAttribute('p2', new THREE.Float32BufferAttribute(this.p2, 3)); g.setAttribute('n2', new THREE.Float32BufferAttribute(n2, 3)); g.setAttribute('bw', new THREE.Float32BufferAttribute(this.bw, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 1)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); return g;
  }
}

const inArea = (a: Area, u: number, v: number): [number, number] => [a[0] + 0.004 + u * (a[2] - 0.008), 1 - (a[1] + 0.004 + v * (a[3] - 0.008))];
const ring = (rows: Row[], y: number, a: number, grow = 0): V3 => { const [, w, f, b] = sample(rows, y), c = Math.cos(a), s = Math.sin(a), sq = 1 - 0.07 * Math.sin(2 * a) ** 2 * -1; return [s * (w + grow) * sq, y, c * ((c > 0 ? f : b) + grow) * sq]; };

/** The whole athlete as one mesh, bending smoothly at waist, neck, shoulders, elbows, hips and knees. */
export function bodyGeometry(fine: boolean): THREE.BufferGeometry {
  const B = new Builder(), tau = Math.PI * 2, seg = fine ? 26 : 10, limb = fine ? 18 : 8;
  const torso: Rig = ([x, y, z]) => {
    if (y > 0.53) return { bone: BONE.torso, at: [x, y, z], second: { bone: BONE.head, w: smooth(0.54, 0.62, y), at: [x, y - 0.53, z], flip: false } };
    return { bone: BONE.torso, at: [x, y, z], second: { bone: BONE.pelvis, w: 1 - smooth(-0.04, 0.24, y), at: [x, y, z], flip: false } };
  };
  const tR = fine ? 34 : 13;
  B.grid(tR, seg, (r, c) => { const y = lerp(-0.135, 0.63, r / tR), a = -Math.PI + (c / seg) * tau, neck = y > 0.548; return { p: ring(TORSO, y, a), uv: inArea(neck ? AREA.plain : AREA.torso, c / seg, 1 - r / tR), part: neck ? M.skin : M.suit }; }, torso);
  // Collar.
  B.grid(3, seg, (r, c) => { const y = 0.515 + r * 0.016, a = -Math.PI + (c / seg) * tau; return { p: ring(TORSO, y, a, r === 3 ? 0.002 : 0.007), uv: inArea(AREA.plain, 0.5, 0.5), part: M.paint, color: '#1a2130' }; }, torso);
  // Bib: a vest over the suit, number on both sides.
  const bR = fine ? 14 : 5, bS = fine ? 32 : 12;
  B.grid(bR, bS, (r, c) => {
    const y = lerp(0.115, 0.488, r / bR), a = -Math.PI + (c / bS) * tau, hem = smooth(0.115, 0.13, y), p = ring(TORSO, y, a, 0.009 + 0.004 * (1 - hem) + (fine ? 0.0022 * Math.sin(a * 5 + y * 40) * (1 - smooth(0.2, 0.34, y)) : 0)), back = Math.cos(a) < 0;
    return { p, uv: [Math.min(0.985, Math.max(0.015, 0.5 + (back ? -1 : 1) * p[0] * 2.9)), Math.min(0.99, Math.max(0.01, (y - 0.115) / 0.373))], part: M.bib };
  }, torso);
  for (const [i, sg] of [[0, 1], [1, -1]] as const) { // bone x points to the athlete's left
    const hip = (p: V3): V3 => [sg * 0.095 - p[0], -0.03 - p[1], p[2]], shoulder = (p: V3): V3 => [sg * 0.17 - p[0], 0.43 - p[1], p[2]];
    const leg: Rig = (p) => { const [x, y, z] = p; if (y < 0.3) return { bone: BONE.thigh + i, at: p, second: { bone: BONE.pelvis, w: 0.75 * (1 - smooth(-0.08, 0.13, y)), at: hip(p), flip: true } };
      const k = smooth(0.36, 0.54, y); return y < THIGH ? { bone: BONE.thigh + i, at: p, second: { bone: BONE.shin + i, w: k, at: [x, y - THIGH, z], flip: false } } : { bone: BONE.shin + i, at: [x, y - THIGH, z], second: { bone: BONE.thigh + i, w: 1 - k, at: p, flip: false } }; };
    const arm: Rig = (p) => { const [x, y, z] = p; if (y < 0.16) return { bone: BONE.upper + i, at: p, second: { bone: BONE.torso, w: 0.6 * (1 - smooth(-0.07, 0.07, y)), at: shoulder(p), flip: true } };
      const k = smooth(0.22, 0.36, y); return y < UPPER ? { bone: BONE.upper + i, at: p, second: { bone: BONE.fore + i, w: k, at: [x, y - UPPER, z], flip: false } } : { bone: BONE.fore + i, at: [x, y - UPPER, z], second: { bone: BONE.upper + i, w: 1 - k, at: p, flip: false } }; };
    const lR = fine ? 40 : 14, aR = fine ? 28 : 10;
    B.grid(lR, limb, (r, c) => { const y = lerp(-0.1, 0.92, r / lR), a = -Math.PI + (c / limb) * tau; return { p: ring(LEG, y, a), uv: inArea(sg > 0 ? AREA.legL : AREA.legR, 1 - c / limb, r / lR), part: M.suit }; }, leg, false);
    B.grid(aR, limb, (r, c) => { const y = lerp(-0.082, 0.57, r / aR), a = -Math.PI + (c / limb) * tau; return { p: ring(ARM, y, a), uv: inArea(sg > 0 ? AREA.armL : AREA.armR, 1 - c / limb, r / aR), part: M.suit }; }, arm, false);
    if (fine) B.grid(6, 5, (r, c) => { const y = lerp(0.13, 0.29, r / 6), a = -sg * (0.75 + (c / 5 - 0.5) * 1.35); return { p: ring(LEG, y, a, 0.0035), uv: [sg > 0 ? c / 5 : 1 - c / 5, 1 - r / 6], part: M.bib }; }, leg, sg < 0 ? false : true);
    // Boot cuff: moves with the shin.
    B.grid(fine ? 6 : 2, limb, (r, c) => { const q = r / (fine ? 6 : 2), y = lerp(0.775, 0.925, q), a = -Math.PI + (c / limb) * tau, lean = 1 + 0.12 * Math.sin(q * 9); return { p: ring(LEG, Math.min(0.92, y), a, 0.0095 * lean).map((v, k) => (k === 1 ? y : v)) as V3, uv: inArea(AREA.plain, 0.5, 0.5), part: M.paint, color: q > 0.3 && q < 0.6 && Math.cos(a) > 0.2 ? '#ff5a1f' : '#1b212b' }; }, leg, false);
    // Glove: a fist around the pole grip.
    const f = FORE, hand = BONE.fore + i, glove = '#1b212c', S = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.SphereGeometry(r, fine ? 12 : 6, fine ? 9 : 4).scale(sx, sy, sz).translate(x, y, z);
    B.add(new THREE.CylinderGeometry(0.034, 0.031, 0.06, fine ? 14 : 7).translate(0, f + 0.0, 0), hand, '#e9edf3'); B.add(S(0.043, 0.78, 1.15, 1.05, 0, f + 0.05, 0), hand, glove);
    if (fine) { for (let q = 0; q < 4; q++) { B.add(new THREE.CapsuleGeometry(0.0125, 0.024, 2, 6).rotateX(0.35).translate((q - 1.5) * 0.0195, f + 0.086, 0.022), hand, glove); B.add(new THREE.CapsuleGeometry(0.0118, 0.02, 2, 6).rotateX(Math.PI / 2).translate((q - 1.5) * 0.019, f + 0.07, 0.045), hand, '#232a37'); } B.add(new THREE.CapsuleGeometry(0.013, 0.03, 3, 8).rotateZ(sg * 0.7).translate(sg * 0.035, f + 0.045, 0.03), hand, glove); B.add(new THREE.BoxGeometry(0.036, 0.022, 0.006).translate(0, f + 0.05, -0.043), hand, '#ff5a1f'); }
  }
  head(B, fine); return B.build();
}

/** Head: skull and jaw as one grid with soft features, then ears, nose, lips, glasses and a knitted hat. */
function head(B: Builder, fine: boolean): void {
  const cy = 0.135, rows = fine ? 30 : 9, cols = fine ? 36 : 10, tau = Math.PI * 2, bone: Rig = (p) => ({ bone: BONE.head, at: p, second: null });
  const bump = (d: number, s: number): number => Math.exp(-(d * d) / (s * s));
  const face = (a: number, t: number, grow = 0): V3 => {
    const ph = t * Math.PI, sy = -Math.cos(ph), sr = Math.sin(ph); let x = Math.sin(a) * sr * 0.077, y = sy * 0.118, z = Math.cos(a) * sr * (Math.cos(a) > 0 ? 0.092 : 0.1); const front = smooth(0.1, 0.75, Math.cos(a));
    const jaw = smooth(-0.02, -0.1, y); x *= 1 - 0.24 * jaw; z += front * (0.014 * bump(y + 0.092, 0.022) - 0.006 * bump(y + 0.068, 0.012)); if (front < 0.5) z *= 1 - 0.25 * jaw; // chin, and the hollow under the lip
    z += front * (-0.012 * (bump(x - 0.031, 0.02) + bump(x + 0.031, 0.02)) * bump(y - 0.012, 0.018) + 0.005 * bump(y - 0.036, 0.012)); // eye sockets and brow
    const cheek = 0.005 * bump(Math.abs(x) - 0.046, 0.018) * bump(y + 0.022, 0.022) * front; x += Math.sign(x) * cheek; z += cheek; z += front * 0.006 * bump(x, 0.022) * bump(y + 0.055, 0.016);
    const l = Math.hypot(x, y, z) || 1, k = 1 + grow / l; return [x * k, cy + y * k, z * k + 0.012];
  };
  B.grid(rows, cols, (r, c) => { const a = -Math.PI + (c / cols) * tau, t = 0.02 + 0.96 * (r / rows), p = face(a, t), hair = Math.cos(a) < 0.12 && p[1] > cy - 0.045 - 0.02 * Math.cos(a); return { p, uv: inArea(AREA.plain, 0.5, 0.5), part: hair ? M.hair : M.skin, color: hair ? '#ffffff' : p[1] < cy - 0.05 && Math.cos(a) > 0 ? '#f1e6e1' : Math.abs(p[0]) > 0.035 && p[1] < cy && Math.cos(a) > 0.3 ? '#ffe3da' : '#ffffff' }; }, bone);
  // Hat: a double knitted band and a close-fitting crown.
  const hr = fine ? 12 : 4, edge = (a: number): number => 0.6 + 0.045 * smooth(-0.2, 0.9, Math.cos(a)) - 0.05 * bump(Math.abs(a) - 1.6, 0.5);
  B.grid(hr, cols, (r, c) => { const a = -Math.PI + (c / cols) * tau, t = lerp(edge(a), 1, r / hr), k = r / hr, band = 0.0105 + 0.004 * (1 - smooth(0.36, 0.42, k)) + 0.012 * smooth(0.5, 1, k); return { p: face(a, Math.min(0.995, t), r === 0 ? 0.004 : band), uv: inArea(AREA.hat, c / cols, 1 - k), part: M.suit }; }, bone);
  if (!fine) { B.add(new THREE.SphereGeometry(0.093, 8, 4, 0.5, 2.15, 1.32, 0.42).translate(0, cy, 0.018), BONE.head, '#20242e', M.lens); return; }
  B.add(new THREE.SphereGeometry(0.0125, 10, 8).scale(0.95, 2.1, 1.25).rotateX(-0.42).translate(0, cy - 0.012, 0.104), BONE.head, '#ffe9e0', M.skin); B.add(new THREE.SphereGeometry(0.013, 10, 8).scale(1.25, 0.8, 1).translate(0, cy - 0.029, 0.112), BONE.head, '#ffd9cd', M.skin);
  for (const [dy, k] of [[-0.053, 0.8], [-0.061, 1]] as const) B.add(new THREE.SphereGeometry(0.021, 12, 6).scale(1, 0.2 * k, 0.42).translate(0, cy + dy, 0.0965), BONE.head, '#e9b3a6', M.skin);
  for (const s of [-1, 1]) { B.add(new THREE.SphereGeometry(0.021, 10, 8).scale(0.42, 1.45, 0.95).rotateZ(-s * 0.2).translate(s * 0.08, cy - 0.012, -0.002), BONE.head, '#ffdccf', M.skin); B.add(new THREE.BoxGeometry(0.003, 0.009, 0.085).rotateY(-s * 0.13).translate(s * 0.083, cy + 0.018, 0.048), BONE.head, '#10141c'); }
  // One-piece sports glasses that follow the brow, with room for the nose.
  const w = 1.18; B.grid(8, 26, (r, c) => { const q = (c / 26) * 2 - 1, a = q * w, low = -0.022 + 0.02 * bump(q, 0.13) - 0.004 * Math.abs(q), y = lerp(low, 0.033 - 0.006 * q * q, r / 8), z = Math.cos(a) * 0.103, x = Math.sin(a) * 0.09; return { p: [x, cy + y, z + 0.016 + 0.004 * bump(y - 0.008, 0.02)], uv: inArea(AREA.plain, 0.5, 0.5), part: M.lens, color: '#ffffff' }; }, bone);
  B.grid(1, 26, (r, c) => { const q = (c / 26) * 2 - 1, a = q * w; return { p: [Math.sin(a) * 0.0912, cy + 0.032 - 0.006 * q * q + r * 0.0055, Math.cos(a) * 0.1045 + 0.016], uv: inArea(AREA.plain, 0.5, 0.5), part: M.paint, color: '#10141c' }; }, bone);
}

/** Red: accent colour. Green: white print. Blue: dark print and seams. */
function suitMask(): THREE.CanvasTexture {
  const S = 2048, e = document.createElement('canvas'); e.width = e.height = S; const c = e.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.globalCompositeOperation = 'lighter';
  const R = '#f00', G = '#0f0', B = '#00f', H = S / 2, box = (a: Area, f: () => void): void => { c.save(); c.beginPath(); c.rect(a[0] * S, a[1] * S, a[2] * S, a[3] * S); c.clip(); c.translate(a[0] * S, a[1] * S); f(); c.restore(); };
  const poly = (col: string, p: number[][]): void => { c.fillStyle = col; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x!, y!) : c.moveTo(x!, y!))); c.fill(); };
  const curve = (col: string, w: number, p: number[]): void => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0]!, p[1]!); c.bezierCurveTo(p[2]!, p[3]!, p[4]!, p[5]!, p[6]!, p[7]!); c.stroke(); };
  const text = (t: string, x: number, y: number, size: number, rot: number, col = G): void => { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = col; c.font = `italic 800 ${size}px "Avenir Next","Helvetica Neue",Arial,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 0, 0); c.restore(); };
  const seam = '#000060';
  // Torso: across is once around the body with the front in the middle, down is from collar to hip.
  box(AREA.torso, () => { for (const x of [H * 0.25, H * 0.75]) { poly(R, [[x - 74, 0], [x + 74, 0], [x + 46, H * 0.5], [x + 78, H], [x - 78, H], [x - 46, H * 0.5]]); for (const s of [-1, 1]) { curve(G, 9, [x + s * 80, 0, x + s * 52, H * 0.35, x + s * 50, H * 0.55, x + s * 86, H]); curve(seam, 4, [x + s * 92, 0, x + s * 66, H * 0.35, x + s * 62, H * 0.55, x + s * 100, H]); } }
    curve(seam, 5, [H / 2, 0, H / 2, 300, H / 2, 600, H / 2, H]); c.fillStyle = B; c.fillRect(0, H * 0.725, H, 13); text('KALDEVAX', H / 2, H * 0.79, 42, 0); text('NORDLYKT', 0, H * 0.8, 40, 0); text('NORDLYKT', H, H * 0.8, 40, 0); });
  // Limbs: the outside is at a quarter of the width on the right side and mirrored on the left. Text is never mirrored.
  for (const left of [false, true]) {
    const side = (a: Area, base: number, shapes: (w: number) => void, words: (x: (v: number) => number) => void): void => box(a, () => { const w = a[2] * S; c.save(); if (left) { c.translate(w, 0); c.scale(-1, 1); } c.scale(w / base, 1); shapes(base); c.restore(); words((v) => (left ? w - v * w : v * w)); });
    const rot = left ? Math.PI / 2 : -Math.PI / 2;
    side(left ? AREA.armL : AREA.armR, 512, (w) => { poly(R, [[0, 0], [w, 0], [w, 190], [w * 0.62, 260], [w * 0.25, 330], [0, 240]]); curve(G, 12, [0, 262, w * 0.2, 350, w * 0.5, 290, w, 212]); curve(G, 5, [0, 290, w * 0.2, 378, w * 0.5, 318, w, 240]); poly(R, [[0, 800], [w, 760], [w, 900], [0, 940]]); c.fillStyle = G; c.fillRect(0, 966, w, 9); curve(seam, 6, [w * 0.75, 0, w * 0.75, 300, w * 0.75, 600, w * 0.75, H]); }, (x) => text('ISBREKK', x(0.25), 570, 44, rot));
    side(left ? AREA.legL : AREA.legR, 1024, (w) => { const x = w * 0.25; poly(R, [[x - 120, 0], [x + 130, 0], [x + 74, 330], [x + 40, 560], [x + 88, 760], [x + 60, H], [x - 70, H], [x - 92, 740], [x - 60, 540], [x - 96, 300]]); curve(G, 15, [x + 140, 0, x + 80, 330, x + 20, 560, x + 100, 790]); curve(G, 6, [x + 172, 0, x + 112, 330, x + 48, 560, x + 134, 800]); curve(seam, 7, [x - 136, 0, x - 100, 330, x - 60, 560, x - 100, 800]); curve(seam, 7, [w * 0.75, 0, w * 0.76, 400, w * 0.74, 700, w * 0.75, H]); c.fillStyle = seam; c.fillRect(0, 905, w, 6); }, (x) => { text('VINTERRO', x(0.25), 330, 44, rot); text('FROSTVALE', x(0.245), 740, 32, rot); });
  }
  box(AREA.hat, () => { const w = S / 4; c.fillStyle = R; c.fillRect(0, 0, w, w * 0.5); c.fillStyle = G; c.fillRect(0, w * 0.5, w, 22); c.fillRect(0, w * 0.5 + 34, w, 8); text('COLD RANGE', w / 2, w * 0.81, 34, 0); text('COLD RANGE', 0, w * 0.81, 34, 0); text('COLD RANGE', w, w * 0.81, 34, 0); });
  const t = new THREE.CanvasTexture(e); t.anisotropy = 8; return t;
}

/** Height map: tension folds where the body bends, stretched cloth elsewhere, stitched seams and a knitted hat. */
function suitFolds(): THREE.CanvasTexture {
  const S = 1024, e = document.createElement('canvas'); e.width = e.height = S; const c = e.getContext('2d')!; c.fillStyle = '#808080'; c.fillRect(0, 0, S, S); let sd = 11; const r = (): number => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const folds = (a: Area, v0: number, v1: number, n: number, power: number, tilt = 0): void => {
    c.save(); c.beginPath(); c.rect(a[0] * S, a[1] * S, a[2] * S, a[3] * S); c.clip(); c.translate(a[0] * S, a[1] * S); const w = a[2] * S, h = a[3] * S; c.lineCap = 'round';
    for (let i = 0; i < n; i++) { const x = r() * w * 1.2 - w * 0.1, y = lerp(v0, v1, (r() + r()) / 2) * h, l = w * (0.1 + r() * 0.24), b = (r() - 0.5) * 22 + tilt * l, th = 2.5 + r() * 4; for (const [o, col] of [[0, 255], [th * 0.9, 0]] as const) { c.filter = `blur(${1.2 + r()}px)`; c.strokeStyle = `rgba(${col},${col},${col},${power * (0.5 + r() * 0.5)})`; c.lineWidth = th; c.beginPath(); c.moveTo(x - l / 2, y + b / 2 + o); c.quadraticCurveTo(x, y + (r() - 0.5) * 16 + o, x + l / 2, y - b / 2 + o); c.stroke(); } }
    c.filter = 'none'; c.restore();
  };
  folds(AREA.torso, 0.5, 0.95, 60, 0.4, 0.15); folds(AREA.torso, 0.02, 0.2, 26, 0.35, 0.4); folds(AREA.armL, 0.44, 0.68, 34, 0.55); folds(AREA.armR, 0.44, 0.68, 34, 0.55); folds(AREA.armL, 0.02, 0.26, 22, 0.42, 0.5); folds(AREA.armR, 0.02, 0.26, 22, 0.42, 0.5); folds(AREA.armL, 0.86, 1, 18, 0.4); folds(AREA.armR, 0.86, 1, 18, 0.4); folds(AREA.armL, 0.2, 0.9, 16, 0.2, 0.7); folds(AREA.armR, 0.2, 0.9, 16, 0.2, 0.7); folds(AREA.legL, 0.46, 0.66, 46, 0.55); folds(AREA.legR, 0.46, 0.66, 46, 0.55); folds(AREA.legL, 0.02, 0.2, 40, 0.5, 0.45); folds(AREA.legR, 0.02, 0.2, 40, 0.5, 0.45); folds(AREA.legL, 0.86, 1, 34, 0.5); folds(AREA.legR, 0.86, 1, 34, 0.5); folds(AREA.legL, 0.2, 0.9, 26, 0.2, 0.8); folds(AREA.legR, 0.2, 0.9, 26, 0.2, 0.8);
  { const a = AREA.hat, w = a[2] * S; for (let y = 0; y < w; y += 5) for (let x = 0; x < w; x += 6) { c.fillStyle = (x / 6) % 2 ? '#a2a2a2' : '#6a6a6a'; c.beginPath(); c.ellipse(a[0] * S + x + 3, a[1] * S + y + ((x / 6) % 2) * 2.5, 2.1, 2.9, 0.4, 0, 6.3); c.fill(); } }
  return new THREE.CanvasTexture(e);
}

/** One cell per start number. */
function bibTexture(): THREE.CanvasTexture {
  const e = document.createElement('canvas'), W = 256; e.width = W * 8; e.height = W * 4; const c = e.getContext('2d')!; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let i = 0; i < 32; i++) {
    const x = (i % 8) * W, y = Math.floor(i / 8) * W; c.fillStyle = '#f6f8fb'; c.fillRect(x, y, W, W); c.fillStyle = '#ff5a1f'; c.fillRect(x, y + 26, W, 40); c.fillStyle = '#fff'; c.font = 'italic 800 31px "Avenir Next",Arial,sans-serif'; c.fillText('FROSTVALE', x + W / 2, y + 47);
    c.fillStyle = '#0d1b30'; c.font = '800 148px "Avenir Next Condensed","Arial Narrow",Arial,sans-serif'; c.fillText(String(i + 1), x + W / 2, y + 140, W * 0.82); c.fillRect(x, y + 212, W, 26); c.fillStyle = '#fff'; c.font = '700 19px "Avenir Next",Arial,sans-serif'; c.fillText('COLD RANGE SPRINT', x + W / 2, y + 226);
  }
  const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const SKIN_HEAD = `
attribute vec3 p2,n2,bw; attribute float part,row,bulk; attribute vec3 iA,iB,iC,iD; uniform highp sampler2D bones;
varying vec3 vA,vB; varying float vPart,vNum; 
vec3 boneMul(float b, vec3 p, float t){ ivec2 q=ivec2(int(b+.5)*3,int(row+.5)); vec4 v=vec4(p,t); return vec3(dot(texelFetch(bones,q,0),v),dot(texelFetch(bones,q+ivec2(1,0),0),v),dot(texelFetch(bones,q+ivec2(2,0),0),v)); }`;
const POS = 'vec3 g_=vec3(bw.x<1.5||bw.x>2.5?bulk:1.,1.,bw.x<1.5||bw.x>2.5?bulk:1.); vec3 transformed=mix(boneMul(bw.x,position*g_,1.),boneMul(bw.y,p2*g_,1.),bw.z);';

/** Materials that read the bone matrices. The second one draws shadows. */
export function bodyMaterials(bones: THREE.DataTexture): { main: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const main = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, bumpMap: suitFolds(), bumpScale: 7, side: THREE.DoubleSide }), mask = { value: suitMask() }, bib = { value: bibTexture() };
  main.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { bones: { value: bones }, suitMask: mask, bibMap: bib });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${SKIN_HEAD} varying vec2 vSu;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(mix(boneMul(bw.x,normal,0.),boneMul(bw.y,n2,0.),bw.z));').replace('#include <begin_vertex>', POS)
      .replace('#include <color_vertex>', '#include <color_vertex>\nvPart=part; vA=iA; vB=iB; vNum=row; vSu=uv; if(abs(part-3.)<.5) vColor.rgb*=iC; else if(abs(part-4.)<.5) vColor.rgb*=iD;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D suitMask,bibMap; varying vec3 vA,vB; varying float vPart,vNum; varying vec2 vSu; float lens_,skin_;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        lens_=step(5.5,vPart); skin_=step(2.5,vPart)*step(vPart,3.5);
        if(abs(vPart-1.)<.5){ vec3 k=texture2D(suitMask,vSu).rgb; vec3 a=mix(vA,vB,k.r); float same=1.-smoothstep(.0,.35,distance(a,vec3(.95))); a=mix(a,mix(vec3(.93,.95,.97),vec3(.03,.05,.1),same),k.g); a=mix(a,a*.12+vec3(.006,.009,.016),k.b); diffuseColor.rgb=a; }
        else if(abs(vPart-5.)<.5){ float n=floor(vNum+.5); diffuseColor.rgb=texture2D(bibMap,vec2((mod(n,8.)+vSu.x)/8.,1.-(floor(n/8.)+1.-vSu.y)/4.)).rgb; }
        else if(lens_>.5){ float up=normalize(vViewPosition).y; diffuseColor.rgb=mix(vec3(.30,.10,.02),vec3(.015,.03,.08),smoothstep(-.3,.45,normalize(vNormal).y+.25*normalize(vNormal).x)); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=lens_>.5?.1:skin_>.5?.52:abs(vPart-5.)<.5?.78:abs(vPart-1.)<.5?.46:.6;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=lens_*.35;')
      // Thin stretch cloth catches light at grazing angles, and skin lets a little red through.
      .replace('#include <opaque_fragment>', 'float rim_=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.5); if(abs(vPart-1.)<.5) outgoingLight+=diffuseColor.rgb*rim_*.22+rim_*.012; outgoingLight+=skin_*diffuseColor.rgb*vec3(.10,.03,.015); \n#include <opaque_fragment>');
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => { s.uniforms.bones = { value: bones }; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${SKIN_HEAD}`).replace('#include <begin_vertex>', POS); };
  return { main, depth };
}

/** A person in winter clothes for the crowd, built with the same smooth profiles. part 1 jacket, 2 hat, 0 own colour. */
export function spectatorGeometry(paint: (g: THREE.BufferGeometry, c: string, p?: number) => THREE.BufferGeometry, simple = false): THREE.BufferGeometry {
  const tube = (rows: Row[], seg: number, n: number): THREE.BufferGeometry => { const pos: number[] = [], idx: number[] = [], y0 = rows[0]![0], y1 = rows[rows.length - 1]![0]; for (let r = 0; r <= n; r++) for (let c = 0; c <= seg; c++) pos.push(...ring(rows, lerp(y0, y1, r / n), -Math.PI + (c / seg) * Math.PI * 2)); for (let r = 0; r < n; r++) for (let c = 0; c < seg; c++) { const a = r * (seg + 1) + c, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const jacket: Row[] = [[0.76, 0.17, 0.13, 0.14], [0.8, 0.215, 0.165, 0.17], [0.9, 0.2, 0.155, 0.155], [0.98, 0.215, 0.17, 0.165], [1.08, 0.205, 0.16, 0.155], [1.18, 0.225, 0.17, 0.165], [1.3, 0.225, 0.155, 0.165], [1.4, 0.18, 0.12, 0.14], [1.46, 0.105, 0.1, 0.11], [1.52, 0.09, 0.095, 0.1]];
  const arm: Row[] = [[0, 0.03, 0.03, 0.03], [0.03, 0.075, 0.078, 0.078], [0.14, 0.07, 0.072, 0.072], [0.27, 0.06, 0.06, 0.062], [0.36, 0.062, 0.062, 0.062], [0.5, 0.05, 0.05, 0.05]], leg: Row[] = [[0.04, 0.062, 0.062, 0.066], [0.3, 0.075, 0.074, 0.08], [0.45, 0.076, 0.082, 0.076], [0.8, 0.105, 0.105, 0.115]];
  const glasses = paint(new THREE.CylinderGeometry(0.103, 0.1, 0.045, simple ? 4 : 9, 1, true, -1.05, 2.1).translate(0, 1.622, 0.022), '#141a22', 0.1);
  if (simple) return merge([
    paint(tube(jacket, 7, 5), '#ffffff', 1), paint(new THREE.SphereGeometry(0.1, 7, 5).scale(0.9, 1.15, 1).translate(0, 1.61, 0.012), '#e6b79c'), paint(new THREE.SphereGeometry(0.112, 7, 3, 0, 6.3, 0, 1.5).scale(0.95, 1.2, 1.05).translate(0, 1.635, 0.004), '#ffffff', 2), paint(new THREE.CylinderGeometry(0.1, 0.118, 0.07, 7, 1, true).translate(0, 1.5, 0.01), '#ffffff', 2), glasses,
    ...[-1, 1].map((s) => paint(tube(leg, 4, 2).translate(s * 0.1, 0, 0), '#232b3a')), paint(tube(arm, 5, 3).rotateZ(0.32).rotateX(0.35).translate(0.2, 1.33, 0), '#ffffff', 1.25), paint(tube(arm, 5, 3).rotateX(Math.PI).rotateX(-0.75).rotateZ(-0.12).translate(-0.215, 1.35, 0.01), '#ffffff', 1), paint(new THREE.SphereGeometry(0.055, 4, 3).translate(0.045, 1.8, 0.18), '#2a3140', 0.25), paint(new THREE.SphereGeometry(0.055, 4, 3).translate(-0.275, 0.97, 0.37), '#2a3140'),
  ]);
  const out: THREE.BufferGeometry[] = [glasses, paint(tube(jacket, 12, 13), '#ffffff', 1), paint(new THREE.SphereGeometry(0.098, 12, 9).scale(0.88, 1.16, 1).translate(0, 1.61, 0.012), '#e6b79c'), paint(new THREE.SphereGeometry(0.016, 6, 5).scale(0.9, 1.4, 1.3).translate(0, 1.6, 0.113), '#dba68c'), paint(new THREE.SphereGeometry(0.108, 12, 7, 0, 6.3, 0, 1.5).scale(0.94, 1.2, 1.04).translate(0, 1.635, 0.004), '#ffffff', 2), paint(new THREE.TorusGeometry(0.1, 0.017, 5, 14).rotateX(Math.PI / 2).scale(0.92, 1, 1.03).translate(0, 1.645, 0.006), '#f3f5f8'), paint(new THREE.SphereGeometry(0.032, 7, 6).translate(0, 1.775, 0), '#f3f5f8'), paint(new THREE.TorusGeometry(0.085, 0.032, 6, 12).rotateX(Math.PI / 2).translate(0, 1.5, 0.01), '#ffffff', 2)];
  for (const s of [-1, 1]) { out.push(paint(tube(leg, 8, 6).translate(s * 0.1, 0, 0), '#232b3a'), paint(new THREE.SphereGeometry(0.075, 8, 6).scale(0.85, 0.75, 1.7).translate(s * 0.1, 0.045, 0.05), '#3a2d25')); }
  const up = tube(arm, 8, 7).rotateZ(0.32).rotateX(0.35).translate(0.2, 1.33, 0), low = tube(arm, 8, 7).rotateX(Math.PI).rotateX(-0.75).rotateZ(-0.12).translate(-0.215, 1.35, 0.01); out.push(paint(up, '#ffffff', 1.25), paint(low, '#ffffff', 1), paint(new THREE.SphereGeometry(0.055, 7, 6).translate(0.045, 1.8, 0.18), '#2a3140', 0.25), paint(new THREE.SphereGeometry(0.055, 7, 6).translate(-0.275, 0.97, 0.37), '#2a3140'));
  out.push(paint(new THREE.CylinderGeometry(0.028, 0.062, 0.1, 8, 1).translate(0.045, 1.9, 0.18), '#d9a83a', 0.35)); // cowbell
  return merge(out);
}
