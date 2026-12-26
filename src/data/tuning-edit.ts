/** Reads and rewrites numbers inside the text of tuning.ts while keeping every comment. Used by the tuning panel and its export. */
export interface TuneItem { path: string; value: number; note: string; start: number; end: number }

const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/y;

/** Finds every plain number of the T object with its path, such as "shoot.radius.0", and the comment on its line. */
export function scanTuning(src: string): TuneItem[] {
  const out: TuneItem[] = [], stack: { name: string; index: number | null }[] = [];
  let i = src.indexOf('export const T = {'); if (i < 0) return out; i += 'export const T = '.length;
  let key = '';
  const path = (): string => [...stack.slice(1).map((s) => s.name), stack[stack.length - 1]!.index !== null ? String(stack[stack.length - 1]!.index) : key].filter((x) => x !== '').join('.');
  while (i < src.length) {
    const c = src[i]!;
    if (src.startsWith('//', i)) { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (src.startsWith('/*', i)) { i = src.indexOf('*/', i) + 2; continue; }
    if (c === '{' || c === '[') { stack.push({ name: stack.length && stack[stack.length - 1]!.index !== null ? String(stack[stack.length - 1]!.index) : key, index: c === '[' ? 0 : null }); key = ''; i++; continue; }
    if (c === '}' || c === ']') { stack.pop(); if (!stack.length) break; i++; continue; }
    if (c === ',') { const s = stack[stack.length - 1]!; if (s.index !== null) s.index++; i++; continue; }
    const id = /[A-Za-z_]\w*/y; id.lastIndex = i; const w = id.exec(src); if (w) { key = w[0]; i += key.length; continue; }
    NUMBER.lastIndex = i; const m = NUMBER.exec(src);
    if (m) {
      const end = i + m[0].length, rest = src.slice(end).match(/^\s*([,}\]\n]|\/\/)/), eol = src.indexOf('\n', end), line = src.slice(end, eol), note = line.includes('//') ? line.slice(line.indexOf('//') + 2).trim() : '';
      if (rest) out.push({ path: path(), value: Number(m[0]), note, start: i, end }); else { while (i < src.length && !/[,}\]\n]/.test(src[i]!)) i++; continue; } // a formula such as 1 / 60 is left alone
      i = end; continue;
    }
    i++;
  }
  return out;
}

export const tidy = (v: number): string => String(Number(v.toPrecision(5)));

/** Returns the text with the given numbers replaced. Unknown paths and values that are not finite are refused. */
export function editTuning(src: string, changes: Record<string, number>): string {
  const items = new Map(scanTuning(src).map((t) => [t.path, t])), edits: TuneItem[] = [];
  for (const [p, v] of Object.entries(changes)) { const t = items.get(p); if (!t || typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Cannot tune ${p}`); edits.push({ ...t, value: v }); }
  edits.sort((a, b) => b.start - a.start);
  for (const e of edits) src = src.slice(0, e.start) + tidy(e.value) + src.slice(e.end);
  return src;
}
