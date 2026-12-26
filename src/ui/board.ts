import { countryByCode } from '../data/countries';
import { T } from '../data/tuning';
import { flagUrl } from '../render/flags';
import type { Athlete } from '../sim/athlete';
import type { Race } from '../sim/race';
import { clock, el, esc } from './hud';

const TOP = 3, AROUND = 6, MATS = 7, EVERY = 0.25; // rows and seconds between updates
interface Row { root: HTMLElement; html: string }
/** "Alex Winter" becomes "Winter A." like in a results service. */
const short = (n: string): string => { const p = n.trim().split(/\s+/); return p.length < 2 ? n : `${p.slice(1).join(' ')} ${p[0]![0]}.`; };
const flag = (a: Athlete): string => `<img src="${flagUrl(countryByCode(a.country))}" alt="${a.country}">`;

/** Live standings at the last split and the hits of everybody on the range. */
export class Board {
  readonly root = el('div', 'board'); readonly range = el('div', 'rangelist hidden');
  private head: Row; private rows: Row[] = []; private mats: Row[] = []; private t = 0; private list: Athlete[] = []; private move = 0; private moveT = 0; private rank = 0; private cp = 0;
  constructor() {
    const row = (parent: HTMLElement, cls: string): Row => { const r = el('div', cls); parent.append(r); return { root: r, html: '' }; };
    this.head = row(this.root, 'bhead num'); const grid = el('div', 'bgrid num'); this.root.append(grid); for (let i = 0; i < TOP + AROUND; i++) this.rows.push(row(grid, 'brow'));
    this.range.append(el('div', 'rtitle', 'On the range')); for (let i = 0; i < MATS; i++) this.mats.push(row(this.range, 'rrow num'));
  }
  reset(): void { this.t = 0; this.move = this.moveT = this.rank = this.cp = 0; }
  /** Show new results at once instead of at the next update. */
  refresh(): void { this.t = 0; }
  private put(r: Row, html: string, cls: string): void { if (r.html !== html) { r.html = html; r.root.innerHTML = html; } if (r.root.className !== cls) r.root.className = cls; }

  update(r: Race, dt: number, board: boolean, range: boolean): void {
    this.root.classList.toggle('hidden', !board); this.range.classList.toggle('hidden', !range); this.moveT -= dt; this.t -= dt; if (this.t > 0) return; this.t = EVERY;
    if (board) this.standings(r); if (range) this.shooters(r);
  }
  private standings(r: Race): void {
    const a = r.player!, last = a.splits.length - 1, passed = a.nextCheckpoint - 1, cp = Math.max(1, passed), L = this.list; L.length = 0;
    for (const o of r.athletes) if (!Number.isNaN(o.splits[cp]!)) L.push(o); L.sort((x, y) => x.splits[cp]! - y.splits[cp]!);
    const me = L.indexOf(a), best = L.length ? L[0]!.splits[cp]! : 0, km = (T.race.laps * r.course.length * cp) / last / 1000, gap = (o: Athlete, i: number): string => (i === 0 ? clock(o.splits[cp]!) : `+${(o.splits[cp]! - best).toFixed(1)}`);
    if (me >= 0) { if (cp !== this.cp) { this.move = this.rank ? this.rank - me - 1 : 0; this.moveT = 5; this.cp = cp; } this.rank = me + 1; }
    const misses = a.stageMisses.reduce((x, y) => x + y, 0), arrow = this.moveT > 0 && this.move ? `<em class="${this.move > 0 ? 'up' : 'down'}">${this.move > 0 ? '▲' : '▼'}${Math.abs(this.move)}</em>` : '';
    this.put(this.head, `<b class="lab">${cp === last ? 'Finish' : `Split ${km.toFixed(1)} km`}</b><b class="pos">${me >= 0 ? me + 1 : '–'}</b>${flag(a)}<i class="bib">${a.bib}</i><span class="nm">${esc(a.name)}</span>${arrow}${a.stageMisses.length ? `<i class="pen ${misses ? '' : 'zero'}" title="Misses">${misses}</i>` : ''}<b class="gap">${me >= 0 ? gap(a, me) : 'on course'}</b>`, `bhead num ${me === 0 ? 'lead' : ''}`);
    // Three leaders, then the places around the player.
    const from = Math.max(TOP, Math.min((me < 0 ? TOP : me) - 2, L.length - AROUND));
    for (let i = 0; i < TOP + AROUND; i++) { const k = i < TOP ? i : from + i - TOP, o = L[k]; this.put(this.rows[i]!, o ? `<b class="pos">${k + 1}</b>${flag(o)}<span class="nm">${esc(short(o.name))}</span><b class="t">${gap(o, k)}</b>` : `<b class="pos">${k + 1}</b>`, `brow ${o === a ? 'me' : o ? '' : 'empty'}`); }
  }
  private shooters(r: Race): void {
    let n = 0; const add = (o: Athlete): void => {
      if (n >= MATS || !['setup', 'shoot', 'pack'].includes(o.phase)) return; const s = o.shoot; let d = '', hits = 0; for (let i = 0; i < 5; i++) if (s.down[i]) hits++;
      for (let i = 0; i < 5; i++) d += `<i class="${i < hits ? 'hit' : i < s.shots ? 'miss' : ''}"></i>`;
      this.put(this.mats[n++]!, `<b class="lane">${s.lane + 1}</b>${flag(o)}<span class="nm">${esc(short(o.name))}</span><span class="d5">${d}</span>`, `rrow num ${o.isPlayer ? 'me' : ''}`);
    };
    add(r.player!); for (const o of r.athletes) if (!o.isPlayer) add(o); for (let i = n; i < MATS; i++) this.put(this.mats[i]!, '', 'rrow num hidden');
    this.range.style.opacity = n ? '1' : '0';
  }
}
