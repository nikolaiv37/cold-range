import { T } from '../data/tuning';
import { scanTuning, tidy, type TuneItem } from '../data/tuning-edit';
import source from '../data/tuning.ts?raw';
import { el, esc } from './hud';

/** Changing these needs a new course, so a slider would only mislead. */
const FIXED = ['course', 'sim'];

/** F4 in a development build: every gameplay number as a live slider. */
export class Tuner {
  private root = el('div', 'tuner hidden'); private items: TuneItem[]; private saved = new Map<string, number>(); private rows = new Map<string, { row: HTMLElement; range: HTMLInputElement; num: HTMLInputElement }>(); private say: HTMLElement;
  constructor(parent: HTMLElement, private release: () => void) {
    this.items = scanTuning(source).filter((t) => !FIXED.includes(t.path.split('.')[0]!)); for (const t of this.items) this.saved.set(t.path, t.value);
    this.root.innerHTML = '<header><b>Tuning</b><span data-k="say"></span><input type="search" placeholder="Filter, for example sway" aria-label="Filter"></header><div class="list"></div><footer><button data-a="save">Export to tuning.ts</button><button data-a="reset">Undo changes</button></footer>';
    const list = this.root.querySelector('.list')!; this.say = this.root.querySelector('[data-k=say]')!; let group = '', box: HTMLElement | null = null;
    for (const t of this.items) {
      const g = t.path.split('.')[0]!; if (g !== group) { group = g; const d = el('details', '', `<summary>${esc(g)}</summary>`); list.append(d); box = d; }
      const span = Math.max(Math.abs(t.value) * 2, t.value === 0 ? 1 : 0), lo = t.value < 0 ? -span : 0, row = el('label', 'tune', `<span title="${esc(t.note)}"><b>${esc(t.path.slice(g.length + 1))}</b><small>${esc(t.note)}</small></span><input type="range" min="${lo}" max="${t.value < 0 ? span : span}" step="${span / 400}"><input type="number" step="any">`);
      const [range, num] = [...row.querySelectorAll('input')] as [HTMLInputElement, HTMLInputElement]; range.value = num.value = String(t.value);
      range.addEventListener('input', () => this.set(t.path, Number(range.value))); num.addEventListener('change', () => { if (num.value !== '' && Number.isFinite(Number(num.value))) this.set(t.path, Number(num.value)); else this.show(t.path); }); box!.append(row); this.rows.set(t.path, { row, range, num });
    }
    const find = this.root.querySelector<HTMLInputElement>('input[type=search]')!;
    find.addEventListener('input', () => { const q = find.value.trim().toLowerCase(); this.root.querySelectorAll('details').forEach((d) => { let n = 0; d.querySelectorAll<HTMLElement>('.tune').forEach((r) => { const on = !q || `${d.querySelector('summary')!.textContent} ${r.textContent}`.toLowerCase().includes(q); r.classList.toggle('hidden', !on); if (on) n++; }); d.classList.toggle('hidden', !n); d.open = !!q && n > 0; }); });
    this.root.querySelector('[data-a=save]')!.addEventListener('click', () => void this.save()); this.root.querySelector('[data-a=reset]')!.addEventListener('click', () => { for (const [p] of this.changes()) this.set(p, this.saved.get(p)!); });
    for (const e of ['keydown', 'keyup']) this.root.addEventListener(e, (v) => { if (!['F4', 'Escape'].includes((v as KeyboardEvent).code)) v.stopPropagation(); });
    parent.append(this.root);
  }
  toggle(): void { const on = this.root.classList.toggle('hidden'); if (!on) this.release(); }
  private slot(path: string): [Record<string, number>, string] { const k = path.split('.'), last = k.pop()!; let o = T as unknown as Record<string, unknown>; for (const x of k) o = o[x] as Record<string, unknown>; return [o as Record<string, number>, last]; }
  private get(path: string): number { const [o, k] = this.slot(path); return o[k]!; }
  private set(path: string, v: number): void { const [o, k] = this.slot(path); o[k] = Number(tidy(v)); this.show(path); this.say.textContent = ''; }
  private show(path: string): void { const v = this.get(path), r = this.rows.get(path)!; if (v > Number(r.range.max)) r.range.max = String(v * 1.5); if (v < Number(r.range.min)) r.range.min = String(v * 1.5); r.range.value = r.num.value = String(v); r.row.classList.toggle('changed', v !== this.saved.get(path)); }
  private changes(): [string, number][] { return this.items.map((t): [string, number] => [t.path, this.get(t.path)]).filter(([p, v]) => v !== this.saved.get(p)); }
  private async save(): Promise<void> {
    const c = this.changes(); if (!c.length) { this.say.textContent = 'Nothing changed yet'; return; }
    try { const r = await fetch('/__tuning', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(c)) }); if (!r.ok) throw new Error(await r.text()); for (const [p, v] of c) { this.saved.set(p, v); this.show(p); } this.say.textContent = `${c.length} saved to tuning.ts`; }
    catch (e) { this.say.textContent = `Not saved: ${(e as Error).message}`; }
  }
}
