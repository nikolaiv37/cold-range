import * as THREE from 'three';
import { COUNTRIES, type Country } from '../data/countries';

export function drawFlag(c: CanvasRenderingContext2D, f: Country['flag'], x: number, y: number, w: number, h: number): void {
  const col = f.c, R = (cx: string, a: number, b: number, d: number, e: number): void => { c.fillStyle = cx; c.fillRect(x + a * w, y + b * h, d * w, e * h); };
  if (f.k === 'h' || f.k === 'v') {
    const r = f.r ?? col.map(() => 1), t = r.reduce((p, q) => p + q, 0); let o = 0;
    col.forEach((k, i) => { const z = r[i]! / t; if (f.k === 'h') R(k, 0, o, 1, z + 0.01); else R(k, o, 0, z + 0.01, 1); o += z; });
  } else if (f.k === 'x') {
    R(col[0]!, 0, 0, 1, 1); R(col[1]!, 0.27, 0, 0.18, 1); R(col[1]!, 0, 0.37, 1, 0.26);
    if (col[2]) { R(col[2], 0.315, 0, 0.09, 1); R(col[2], 0, 0.435, 1, 0.13); }
  } else if (f.k === 's') { R(col[0]!, 0, 0, 1, 1); R(col[1]!, 0.435, 0.2, 0.13, 0.6); R(col[1]!, 0.3, 0.4, 0.4, 0.2); }
  else if (f.k === 'd') { R(col[0]!, 0, 0, 1, 1); c.fillStyle = col[1]!; c.beginPath(); c.arc(x + w / 2, y + h / 2, h * 0.3, 0, 7); c.fill(); }
  else { R(col[0]!, 0, 0, 1, 0.5); R(col[1]!, 0, 0.5, 1, 0.5); c.fillStyle = col[2]!; c.beginPath(); c.moveTo(x, y); c.lineTo(x + w / 2, y + h / 2); c.lineTo(x, y + h); c.fill(); }
}
const cache = new Map<string, string>();
/** Data URL for menus and results. */
export function flagUrl(country: Country): string {
  let u = cache.get(country.code);
  if (!u) { const e = document.createElement('canvas'); e.width = 48; e.height = 32; drawFlag(e.getContext('2d')!, country.flag, 0, 0, 48, 32); u = e.toDataURL(); cache.set(country.code, u); }
  return u;
}
/** 6 x 3 atlas of every country. */
export function flagAtlas(): THREE.CanvasTexture {
  const e = document.createElement('canvas'); e.width = 768; e.height = 256; const c = e.getContext('2d')!;
  COUNTRIES.forEach((k, i) => drawFlag(c, k.flag, (i % 6) * 128, Math.floor(i / 6) * 85.33, 128, 85.33));
  const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
