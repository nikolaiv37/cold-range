import { COUNTRIES, countryByCode } from '../data/countries';
import { ACTIONS, ACTION_LABELS, DEFAULT_KEYS, keyName, type Save } from '../data/store';
import { flagUrl } from '../render/flags';
import { LIGHT_NAMES } from '../render/look';
import type { Race } from '../sim/race';
import { clock, el, esc, gapText, ordinal } from './hud';

export interface MenuActions { race: () => void; again: () => void; tutorial: () => void; menu: () => void; resume: () => void; restart: () => void; changed: () => void; sound: (k: 'move' | 'ok') => void; capture: (f: ((code: string) => boolean) | null) => void }

export class Menus {
  private cur: HTMLElement | null = null; private back: (() => void) | null = null; private tableT = 0;
  constructor(private parent: HTMLElement, private save: () => Save, private act: MenuActions) {}
  get open(): boolean { return this.cur !== null; }
  close(): void { this.cur?.remove(); this.cur = null; this.back = null; this.act.capture(null); }
  /** Esc inside a menu. */
  escape(): void { if (this.back) { this.act.sound('move'); this.back(); } }
  private mount(e: HTMLElement, back: (() => void) | null): void {
    this.close(); this.cur = e; this.back = back; this.parent.append(e);
    e.addEventListener('pointerover', (v) => { if ((v.target as HTMLElement).closest('button') && !(v.relatedTarget as HTMLElement | null)?.closest?.('button')) this.act.sound('move'); });
    e.addEventListener('click', (v) => { if ((v.target as HTMLElement).closest('button')) this.act.sound('ok'); });
    (e.querySelector('[data-focus]') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  private on(e: HTMLElement, map: Record<string, () => void>): void { for (const [k, f] of Object.entries(map)) e.querySelector(`[data-a="${k}"]`)!.addEventListener('click', f); }

  main(): void {
    const s = this.save(), first = !s.tutorialDone, e = el('div', 'screen menu', `<h1 class="title">Cold<br>Range<i>.</i></h1><p class="tag">Ski fast and your pulse rises. Then hold a rifle still.</p><nav>
      <button class="link main" data-a="${first ? 'tutorial' : 'race'}" data-focus>${first ? 'Learn in 60 seconds' : 'Race'}</button><button class="link" data-a="${first ? 'race' : 'tutorial'}">${first ? 'Race' : 'Tutorial'}</button><button class="link" data-a="settings">Settings</button></nav>`);
    this.on(e, { race: () => this.setup(), tutorial: this.act.tutorial, settings: () => this.settings(() => this.main()) }); this.mount(e, null);
  }
  private seg<V extends string>(e: HTMLElement, key: string, opts: [V, string][], get: () => V, set: (v: V) => void): void {
    const box = e.querySelector(`[data-seg="${key}"]`)!; opts.forEach(([v, label]) => { const b = el('button', v === get() ? 'on' : '', label); b.addEventListener('click', () => { set(v); box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); this.act.changed(); }); box.append(b); });
  }
  setup(): void {
    const s = this.save(), e = el('div', 'screen', `<div class="sheet"><h2>Sprint at Frostvale</h2>
      <div class="row"><div>Your name</div><input type="text" maxlength="20" value="${esc(s.name)}" aria-label="Your name"></div>
      <div class="row" style="border:0;padding-bottom:0"><div>Country</div><div data-k="cn" style="font-weight:700">${countryByCode(s.country).name}</div></div><div class="countries">${COUNTRIES.map((c) => `<button class="country ${c.code === s.country ? 'on' : ''}" data-c="${c.code}" title="${c.name}"><img src="${flagUrl(c)}" alt="">${c.code}</button>`).join('')}</div>
      <div class="row"><div>Rivals<small data-k="diff"></small></div><div class="seg" data-seg="d"></div></div>
      <div class="row"><div>Rhythm<small>Timing pushes yourself is faster if you are good at it.</small></div><div class="seg" data-seg="r"></div></div>
      <div class="row"><div>Conditions<small>Changes what you see, not the speed or the wind.</small></div><div class="seg" data-seg="l"></div></div>
      <div class="row"><div>Race<small>3 laps of 750 m, prone and standing. Each miss is a 75 m penalty loop.</small></div><div class="num" data-k="best" style="text-align:right;font-weight:700"></div></div>
      <div class="btns"><button class="btn main" data-a="go" data-focus>Start race</button><button class="btn" data-a="back">Back</button></div></div>`);
    const info = (): void => { const d = s.difficulty, b = s.best[d]; e.querySelector('[data-k="diff"]')!.textContent = { easy: 'Regional field. They tire and miss.', normal: 'International field. Mistakes cost places.', hard: 'The very best. You need a clean race.' }[d]; e.querySelector('[data-k="best"]')!.textContent = b ? `Best ${clock(b.time)} · ${b.rank}${ordinal(b.rank)}` : 'No best time yet'; };
    this.seg(e, 'l', LIGHT_NAMES.map((k) => [k, { morning: 'Morning', golden: 'Sunset', overcast: 'Cloudy', storm: 'Storm', night: 'Night' }[k]] as [typeof k, string]), () => s.light, (v) => { s.light = v; });
    this.seg(e, 'd', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => s.difficulty, (v) => { s.difficulty = v; info(); }); this.seg(e, 'r', [['off', 'Manual'], ['on', 'Automatic']], () => (s.autoRhythm ? 'on' : 'off'), (v) => { s.autoRhythm = v === 'on'; }); info();
    const name = e.querySelector('input')!; name.addEventListener('input', () => { s.name = name.value.trim() || 'Alex Winter'; this.act.changed(); });
    e.querySelectorAll<HTMLElement>('.country').forEach((b) => b.addEventListener('click', () => { s.country = b.dataset.c!; e.querySelectorAll('.country').forEach((x) => x.classList.toggle('on', x === b)); e.querySelector('[data-k="cn"]')!.textContent = countryByCode(s.country).name; this.act.changed(); }));
    this.on(e, { go: this.act.race, back: () => this.main() }); this.mount(e, () => this.main());
  }
  settings(back: () => void): void {
    const s = this.save(), e = el('div', 'screen', `<div class="sheet long"><h2>Settings</h2>
      <div class="row"><div>Graphics<small>High adds contact shadows and sharper light. Press F3 in a race to see the frame rate.</small></div><div class="seg" data-seg="q"></div></div>
      <div class="row"><div>Menu theme</div><div class="seg" data-seg="t"></div></div><div class="row"><div>Reduce shake and flashes</div><div class="seg" data-seg="m"></div></div>
      <div class="row"><div>Rhythm</div><div class="seg" data-seg="r"></div></div>
      <div class="row"><div>Volume</div><input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-r="volume" aria-label="Volume"></div><div class="row"><div>Aim sensitivity</div><input type="range" min="0.3" max="2.5" step="0.05" value="${s.sensitivity}" data-r="sensitivity" aria-label="Aim sensitivity"></div>
      <h3>Controls</h3><div class="keys">${ACTIONS.map((a) => `<div class="row"><div>${ACTION_LABELS[a]}</div><button class="key" data-key="${a}">${keyName(s.keys[a])}</button></div>`).join('')}</div>
      <div class="btns"><button class="btn main" data-a="back" data-focus>Done</button><button class="btn" data-a="reset">Reset controls</button></div></div>`);
    this.seg(e, 'q', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], () => s.quality, (v) => { s.quality = v; }); this.seg(e, 't', [['dark', 'Dark'], ['light', 'Light']], () => s.theme, (v) => { s.theme = v; });
    this.seg(e, 'm', [['off', 'Off'], ['on', 'On']], () => (s.reducedMotion ? 'on' : 'off'), (v) => { s.reducedMotion = v === 'on'; }); this.seg(e, 'r', [['off', 'Manual'], ['on', 'Automatic']], () => (s.autoRhythm ? 'on' : 'off'), (v) => { s.autoRhythm = v === 'on'; });
    e.querySelectorAll<HTMLInputElement>('[data-r]').forEach((r) => r.addEventListener('input', () => { s[r.dataset.r as 'volume' | 'sensitivity'] = Number(r.value); this.act.changed(); }));
    const keys = [...e.querySelectorAll<HTMLButtonElement>('[data-key]')], refresh = (): void => keys.forEach((b) => { b.textContent = keyName(s.keys[b.dataset.key as keyof typeof s.keys]); b.classList.remove('wait'); });
    keys.forEach((b) => b.addEventListener('click', () => {
      refresh(); b.textContent = 'Press a key'; b.classList.add('wait'); b.blur();
      this.act.capture((code) => { this.act.capture(null); if (code !== 'Escape' && code !== 'F3') { const me = b.dataset.key as keyof typeof s.keys, other = ACTIONS.find((x) => s.keys[x] === code); if (other) s.keys[other] = s.keys[me]; s.keys[me] = code; this.act.changed(); } refresh(); return true; });
    }));
    this.on(e, { back, reset: () => { s.keys = { ...DEFAULT_KEYS }; this.act.changed(); refresh(); } }); this.mount(e, back);
  }
  pause(tutorial: boolean): void {
    const e = el('div', 'screen', `<div class="sheet" style="width:390px"><h2>Paused</h2><div class="btns" style="flex-direction:column;margin:0"><button class="btn main" data-a="resume" data-focus>Resume<kbd>Esc</kbd></button><button class="btn" data-a="restart">${tutorial ? 'Restart tutorial' : 'Restart race'}</button><button class="btn" data-a="settings">Settings</button><button class="btn" data-a="menu">Main menu</button></div></div>`);
    this.on(e, { resume: this.act.resume, restart: this.act.restart, settings: () => this.settings(() => this.pause(tutorial)), menu: this.act.menu }); this.mount(e, this.act.resume);
  }
  tutorialDone(): void {
    const e = el('div', 'screen', '<div class="sheet" style="width:480px"><h2>You are ready</h2><p style="line-height:1.5;color:var(--dim);font-size:17px">Push on the climbs, recover on the descents, and arrive at the range calm enough to shoot. Every miss costs about 12 seconds.</p><div class="btns"><button class="btn main" data-a="race" data-focus>Race now</button><button class="btn" data-a="menu">Main menu</button></div></div>');
    this.on(e, { race: () => this.setup(), menu: this.act.menu }); this.mount(e, this.act.menu);
  }
  results(r: Race, newBest: boolean): void {
    const e = el('div', 'screen', '<div class="sheet results"><div class="left"><div class="place num" data-k="place"></div><div class="num" style="font-size:25px;font-weight:700;margin-top:8px" data-k="time"></div><div class="facts num" data-k="facts"></div><p class="advice" data-k="advice"></p><div class="btns"><button class="btn main" data-a="again" data-focus>Race again<kbd>Enter</kbd></button><button class="btn" data-a="setup">Change setup</button><button class="btn" data-a="menu">Main menu</button></div></div><div class="table num" data-k="table"></div></div>');
    this.on(e, { again: this.act.again, setup: () => this.setup(), menu: this.act.menu }); this.mount(e, this.act.menu); this.tableT = 0; this.fill(r, newBest);
  }
  private fill(r: Race, newBest: boolean): void {
    const e = this.cur!, rows = r.results(), me = rows.find((x) => x.isPlayer)!, a = r.player!, q = (k: string): HTMLElement => e.querySelector(`[data-k="${k}"]`)!;
    q('place').innerHTML = `${me.rank}<sup>${ordinal(me.rank)}</sup>`; q('time').textContent = `${clock(me.time)}${me.rank > 1 ? `  ${gapText(me.gap)}` : ''}`;
    const miss = me.misses.reduce((x, y) => x + y, 0), shots = me.misses.length * 5;
    q('facts').innerHTML = `<div>Shooting<b>${shots - miss} of ${shots} hits</b></div><div>Pulse at the mat<b>${a.stagePulse.map((p) => Math.round(p)).join(' and ')}</b></div><div>Stamina left<b>${Math.round(a.stamina)}%</b></div><div>Top speed<b>${(a.maxSpeed * 3.6).toFixed(0)} km/h</b></div>${newBest ? '<div>Personal best<b>New</b></div>' : ''}`;
    const hotStage = a.stagePulse.findIndex((p, i) => p > 158 && (a.stageMisses[i] ?? 0) > 0);
    q('advice').textContent = a.crashes > 0 ? 'The crash cost about 8 seconds. Stand up from the tuck before the hairpin.' : hotStage >= 0 ? `You came in at ${Math.round(a.stagePulse[hotStage]!)} bpm and missed ${a.stageMisses[hotStage]}. Ease off about 80 m before the range.` : a.stamina > 25 ? 'You finished with energy to spare. Push harder on the last climb.' : miss > 1 ? 'Calm enough, but the shots slipped. Watch the flags and hold your breath for each shot.' : 'Strong race. The next seconds are in rhythm and in the line through the hairpin.';
    const best = rows[0]!;
    q('table').innerHTML = `<table><thead><tr><th class="r">Pos</th><th>Athlete</th><th>Shooting</th><th class="r">Time</th></tr></thead><tbody>${rows.map((x) => `<tr class="${x.isPlayer ? 'me' : ''}${x.done ? '' : ' run'}"><td class="r">${x.done ? x.rank : '–'}</td><td><img src="${flagUrl(countryByCode(x.country))}" alt="${x.country}">${esc(x.name)}</td><td>${x.misses.join(' + ') || '–'}</td><td class="r">${!x.done ? 'on course' : x === best ? clock(x.time) : gapText(x.gap)}</td></tr>`).join('')}</tbody></table>`;
  }
  /** Keeps the table live while the last starters come home. */
  tick(r: Race, dt: number, newBest: boolean, force = false): void {
    if (!this.cur?.querySelector('.results')) return; this.tableT += dt; if (!force && this.tableT < 0.25) return; this.tableT = 0; const box = this.cur.querySelector('.table')!, top = box.scrollTop; this.fill(r, newBest); if (force) this.cur.querySelector('tr.me')?.scrollIntoView({ block: 'center' }); else box.scrollTop = top;
  }
}
