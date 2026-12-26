import { keyName, type Save } from '../data/store';
import { EFFORT_NAMES, T } from '../data/tuning';
import { clamp } from '../sim/math';
import { Board } from './board';
import type { Athlete } from '../sim/athlete';
import type { Race, RaceEvent } from '../sim/race';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function clock(t: number, dec = 1): string { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(dec).padStart(dec ? 3 + dec : 2, '0')}`; }
export const gapText = (g: number): string => (g <= 0 ? 'Leader' : `+${g.toFixed(1)}`);
export const ordinal = (n: number): string => (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

/** Clumps of snow thrown on the lens: many small lumps per clump, so that no edge is a clean circle. */
function lensSnow(): string {
  const c = document.createElement('canvas'), w = (c.width = 960), h = (c.height = 600), g = c.getContext('2d')!; let s = 5; const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.28, out = 0.5 + r() * 0.75, cx = w / 2 + Math.cos(a) * w * 0.5 * out, cy = h / 2 + Math.sin(a) * h * 0.52 * out, size = 8 + r() * r() * 62, dir = Math.atan2(cy - h / 2, cx - w / 2);
    for (let k = 0; k < 60; k++) { const q = r() * 6.28, d = Math.sqrt(r()) * size, far = r() < 0.25 ? 1.7 : 1, x = cx + Math.cos(q) * d * far + Math.cos(dir) * d * 0.5, y = cy + Math.sin(q) * d * far * 0.8 + Math.sin(dir) * d * 0.5, rad = (1 - (d / size) * 0.75) * size * 0.3 * r() + 1.2; g.fillStyle = `rgba(${226 + r() * 28},${236 + r() * 18},255,${0.55 + r() * 0.45})`; g.beginPath(); for (let v = 0; v < 7; v++) { const e = (v / 7) * 6.28, m = rad * (0.7 + r() * 0.6); g.lineTo(x + Math.cos(e) * m, y + Math.sin(e) * m); } g.fill(); }
  }
  return c.toDataURL();
}

const MAP = { w: 260, h: 186, pad: 14 };

export class Hud {
  readonly root = el('div', 'hud hidden');
  private $: Record<string, HTMLElement> = {}; private cache = new Map<HTMLElement, string>();
  private map!: CanvasRenderingContext2D; private bg!: HTMLCanvasElement; private mx = (x: number): number => x; private mz = (z: number): number => z;
  private beatT = 0; private lastScore = -1; private flash = 0; private hintText = '';
  private dots: HTMLElement[] = []; private five: HTMLElement[] = []; private pips: HTMLElement[] = []; private effortEls: HTMLElement[] = [];
  private board = new Board(); /** degrees, set with the weather */ temperature = -9;
  lesson = false;

  constructor(parent: HTMLElement, private save: () => Save) {
    this.root.innerHTML = `
      <div class="scope" data-k="scope"><div class="tube" data-k="tube"></div><div class="globe"></div><div class="ring"></div><div class="flash" data-k="flash"></div></div>
      <div class="chips num"><div class="chip"><svg viewBox="0 0 20 20"><circle cx="10" cy="11.5" r="6.8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 11.5V7.6M8 2h4M10 2v2.5" stroke="currentColor" stroke-width="1.8" fill="none"/></svg><b data-k="clock"></b></div><div class="chip" data-k="lapbox"><b data-k="lap"></b></div><div class="chip" data-k="rankbox">Place <b data-k="pos"></b></div>
        <div class="chip stages" data-k="stages"><span>P ${'<i class="dot"></i>'.repeat(5)}</span><span>S ${'<i class="dot"></i>'.repeat(5)}</span></div></div>
      <div class="chips right num" data-k="sky"><div class="chip"><svg viewBox="0 0 74 20" class="warrow" data-k="warrow"><path fill="currentColor" d="M0 8h54V1l20 9-20 9v-7H0z"/></svg><b data-k="wnow"></b></div><div class="chip"><b data-k="temp"></b></div></div>
      <div class="map" data-k="mapbox"><canvas width="${MAP.w * 2}" height="${MAP.h * 2}" data-k="map"></canvas></div>
      <div class="lower"><div class="strip" data-k="strip">
        <div class="cell pulse num" data-k="pulsebox"><svg class="heart" data-k="heart" viewBox="0 0 24 24"><path fill="currentColor" d="M12 21S3 14.6 3 8.6A4.9 4.9 0 0 1 12 6a4.9 4.9 0 0 1 9 2.6C21 14.6 12 21 12 21z"/></svg><b data-k="pulse"></b><div class="bar" data-k="pbar"><i></i></div><small data-k="aim"></small></div>
        <div class="drive" data-k="drive"><div class="efforts">${EFFORT_NAMES.map((n) => `<b>${n}</b>`).join('')}</div><div class="beat" data-k="beat"><div class="zone" data-k="zone"></div><div class="m" data-k="m1"></div><div class="m" data-k="m2"></div></div>
          <div class="energy num" data-k="energy"><span>Stamina</span><div class="bar" data-k="sbar"><i></i></div><b data-k="st"></b><span>Sprint</span><div class="bar" data-k="rbar"><i></i></div><b data-k="re"></b></div></div>
        <div class="cell speed num" data-k="speedbox"><b data-k="speed"></b><em>km/h</em><small data-k="tech"></small><small class="draft" data-k="draft"></small></div>
      </div><div data-k="boardslot"></div></div>
      <div class="plate five" data-k="five">${'<i></i>'.repeat(5)}</div>
      <div class="plate windbox num" data-k="windbox"><div class="arrow"><svg viewBox="0 0 74 20" data-k="arrow"><path fill="currentColor" d="M0 8h54V1l20 9-20 9v-7H0z"/></svg><span data-k="wind"></span></div><div class="pips">${'<i></i>'.repeat(17)}</div><div style="margin-top:8px;color:var(--dim)" data-k="windtip"></div></div>
      <div class="plate holdbox" data-k="holdbox"><span data-k="holdtext"></span><div class="bar" data-k="hbar"><i></i></div><div class="keys2" data-k="holdkeys"></div></div>
      <div class="fx" data-k="fx"></div><div class="hint" data-k="hint"></div><div class="call" data-k="call"><span data-k="calltext"></span><small data-k="callsub"></small></div>
      <div class="pass" data-k="pass"></div><div class="replay hidden" data-k="replay"><b>Replay</b><span data-k="replaytext"></span></div>
      <div class="plate lesson hidden" data-k="lesson"></div><div class="plate perf hidden" data-k="perf"></div>`;
    this.root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => { this.$[e.dataset.k!] = e; });
    this.dots = [...this.root.querySelectorAll<HTMLElement>('.dot')]; this.five = [...this.$.five!.querySelectorAll('i')]; this.pips = [...this.$.windbox!.querySelectorAll<HTMLElement>('.pips i')]; this.effortEls = [...this.root.querySelectorAll<HTMLElement>('.efforts b')];
    this.$.boardslot!.replaceWith(this.board.root); this.root.append(this.board.range);
    this.map = (this.$.map as HTMLCanvasElement).getContext('2d')!; parent.append(this.root); this.root.style.setProperty('--snow', `url(${lensSnow()})`);
  }
  private text(k: string, v: string): void { const e = this.$[k]!; if (this.cache.get(e) !== v) { this.cache.set(e, v); e.textContent = v; } }
  private show(k: string, on: boolean): void { this.$[k]!.classList.toggle('hidden', !on); }
  private bar(k: string, v: number, hot: boolean): void { const e = this.$[k]!; (e.firstElementChild as HTMLElement).style.transform = `scaleX(${clamp(v, 0, 1).toFixed(3)})`; e.classList.toggle('hot', hot); }

  setRace(r: Race): void {
    const c = r.course; this.board.reset();
    this.dots.forEach((d) => (d.className = 'dot')); this.five.forEach((d) => (d.className = '')); this.lastScore = -1; this.$.call!.classList.remove('show'); this.$.calltext!.textContent = this.$.callsub!.textContent = ''; this.$.pass!.className = 'pass'; this.$.fx!.className = 'fx'; this.replay(null);
    const xs = Math.min(...c.x), xe = Math.max(...c.x), zs = Math.min(...c.z), ze = Math.max(...c.z), k = Math.min((MAP.w - MAP.pad * 2) / (xe - xs), (MAP.h - MAP.pad * 2) / (ze - zs));
    this.mx = (x) => MAP.pad + (x - xs) * k; this.mz = (z) => MAP.pad + (z - zs) * k;
    this.bg = document.createElement('canvas'); this.bg.width = MAP.w * 2; this.bg.height = MAP.h * 2; const g = this.bg.getContext('2d')!; g.scale(2, 2); g.lineCap = 'round';
    // Climbs are drawn bright, so the map also explains where the effort goes.
    for (let i = 0; i < c.n; i += 3) { g.beginPath(); g.strokeStyle = 'rgba(6,16,32,.55)'; g.lineWidth = 10; g.moveTo(this.mx(c.x[i]!), this.mz(c.z[i]!)); { const j = (i + 3) % c.n; g.lineTo(this.mx(c.x[j]!), this.mz(c.z[j]!)); g.stroke(); } }
    for (let i = 0; i < c.n; i += 3) { g.beginPath(); g.strokeStyle = c.slope[i]! > 0.03 ? '#ffffff' : c.slope[i]! < -0.035 ? '#2f6fd0' : '#6fa8ea'; g.lineWidth = 6; g.moveTo(this.mx(c.x[i]!), this.mz(c.z[i]!)); const j = (i + 3) % c.n; g.lineTo(this.mx(c.x[j]!), this.mz(c.z[j]!)); g.stroke(); }
    g.fillStyle = '#ff5a1f'; g.fillRect(this.mx(c.x[0]!) - 1.5, this.mz(c.z[0]!) - 6, 3, 12);
  }
  /** Big words in the middle. kind changes how they look and move. */
  call(text: string, sub = '', kind = ''): void { const e = this.$.call!; this.$.calltext!.textContent = text; this.$.callsub!.textContent = sub; e.className = `call ${kind}`; void e.offsetWidth; e.classList.add('show'); }
  /** Full-picture reaction: miss, clean, crash or photo. */
  react(kind: 'miss' | 'clean' | 'crash' | 'photo'): void { if (this.save().reducedMotion && kind === 'photo') return; const e = this.$.fx!; e.className = 'fx'; void e.offsetWidth; e.className = `fx ${kind}`; }
  private passed(name: string, up: boolean): void { const e = this.$.pass!; e.className = 'pass'; e.innerHTML = `<i>${up ? '▲' : '▼'}</i>${up ? 'Passed' : 'Passed by'} <b>${esc(name)}</b>`; void e.offsetWidth; e.className = `pass show ${up ? 'up' : 'down'}`; }
  replay(text: string | null): void { this.show('replay', text !== null); this.root.classList.toggle('watching', text !== null); if (text !== null) this.text('replaytext', text); }
  private missReason(a: Athlete): string {
    const s = a.shoot, side = s.causeX > 0 ? 'right' : 'left', high = s.causeY > 0 ? 'high' : 'low';
    if (s.cause === 'wind') return `Wind carried it ${side}`; if (s.cause === 'recoil') return 'Too soon: the recoil had not settled'; if (s.cause === 'heart') return 'Heartbeat kick'; if (s.cause === 'breath') return 'Breath held too long';
    return `Aimed ${Math.abs(s.causeX) > Math.abs(s.causeY) ? side : high}`;
  }
  setLesson(html: string | null, progress = 0): void { this.lesson = html !== null; this.show('lesson', html !== null); if (html !== null) { const e = this.$.lesson!; if (this.cache.get(e) !== html) { this.cache.set(e, html); e.innerHTML = `${html}<div class="bar hot"><i></i></div><span class="skip">Esc to leave</span>`; } (e.querySelector('.bar i') as HTMLElement).style.transform = `scaleX(${progress})`; } }
  perf(text: string | null): void { this.show('perf', text !== null); if (text !== null) this.text('perf', text); }

  event(e: RaceEvent, r: Race): void {
    const a = r.player!; if (e.type === 'split' || e.type === 'shot') this.board.refresh(); if (e.id !== a.id) return;
    if (e.type === 'shot') { const n = e.value! - 1, cls = e.hit ? 'hit' : 'miss'; this.five[n]!.className = cls; this.dots[a.shoot.stage * 5 + n]!.className = `dot ${cls}`; this.flash = 1; if (!e.hit) { this.call('Miss', this.missReason(a), 'small'); this.react('miss'); } }
    else if (e.type === 'start' && !this.lesson) this.call('Go!');
    else if (e.type === 'stageStart') this.five.forEach((d) => (d.className = ''));
    else if (e.type === 'stageDone') { if (e.value === 0) { this.call('Clean!', 'Five from five', 'clean'); this.react('clean'); } else this.call(`${e.value} penalty loop${e.value === 1 ? '' : 's'}`); }
    else if (e.type === 'crash') { this.call('Crash!', '', 'fall'); this.react('crash'); } else if ((e.type === 'overtake' || e.type === 'overtaken') && !this.lesson) this.passed(r.athletes[e.value!]!.name, e.type === 'overtake'); else if (e.type === 'lap' && !this.lesson) this.call(e.value === T.race.laps - 1 ? 'Final lap' : `Lap ${e.value! + 1}`);
    else if (e.type === 'finish') this.call('Finish');
  }

  update(r: Race, dt: number, scope: number, visible: boolean): void {
    this.root.classList.toggle('hidden', !visible); if (!visible) return;
    const a = r.player!, sh = a.shoot, k = this.save().keys, inSight = scope > 0.85 && (a.phase === 'shoot' || a.phase === 'setup'), st = r.standing(a), moved = a.nextCheckpoint > 1 && !Number.isNaN(st.gap), atRange = ['approach', 'setup', 'shoot', 'pack', 'leave'].includes(a.phase), onSnow = !inSight && !['finished', 'setup', 'shoot', 'pack'].includes(a.phase);
    this.text('pos', moved ? `${st.rank}/${r.athletes.length}` : '–'); this.show('rankbox', !this.lesson); this.show('lapbox', !this.lesson); this.show('sky', !inSight); this.text('temp', `${this.temperature}°`.replace('-', '−')); this.text('wnow', `${Math.abs(r.wind).toFixed(1)} m/s`); this.$.warrow!.style.transform = `scaleX(${r.wind < 0 ? -1 : 1})`;
    this.board.update(r, dt, !this.lesson && !inSight, !this.lesson && atRange); this.root.classList.toggle('insight', inSight);
    this.text('clock', a.phase === 'wait' ? `−${Math.ceil(a.startT - r.t)}` : clock(r.timeOf(a)));
    this.text('lap', `Lap ${Math.min(a.lap + 1, T.race.laps)}/${T.race.laps}`);
    this.text('pulse', String(Math.round(a.pulse))); const hot = a.pulse > 162; this.$.heart!.style.transform = `scale(${(1 + 0.3 * Math.exp(-a.heart * 6)).toFixed(3)})`;
    this.text('aim', a.pulse < 128 ? 'Steady hands' : a.pulse < 148 ? 'Slight shake' : a.pulse < 166 ? 'Shaking' : 'Shaking badly'); this.bar('pbar', (a.pulse - T.pulse.min) / (T.pulse.max - T.pulse.min), hot);
    this.text('st', `${Math.round(a.stamina)}%`); this.bar('sbar', a.stamina / 100, a.stamina < 25); this.text('re', `${Math.round(a.reserve)}%`); this.bar('rbar', a.reserve / 100, a.reserve < 15);
    this.show('drive', onSnow); this.show('energy', onSnow); this.show('stages', !this.lesson); this.show('five', inSight); this.show('windbox', inSight); this.show('holdbox', inSight); this.show('speedbox', onSnow); this.show('mapbox', !inSight);
    if (onSnow) {
      this.effortEls.forEach((e, i) => { e.className = i === a.effort ? (i === 3 ? 'on hot' : 'on') : ''; });
      const tuck = a.technique === 'tuck', period = T.ski.period[a.technique], p = a.stroke, off = p < 0.5 ? p : 1 - p;
      // Two markers meet in the middle exactly on the beat.
      const x = off * 50; this.$.m1!.style.left = `${50 - x * 2}%`; this.$.m2!.style.left = `${50 + x * 2}%`; this.$.zone!.style.width = `${((T.rhythm.window / period) * 200).toFixed(1)}%`; this.$.beat!.style.opacity = tuck || a.autoRhythm ? '.35' : '1';
      if (a.lastPushScore !== this.lastScore || a.input.push) { this.lastScore = a.lastPushScore; }
      if (a.lastPushScore >= 0) { this.beatT = 0.16; this.$.beat!.className = `beat ${a.lastPushScore > 0.3 ? 'good' : 'bad'}`; a.lastPushScore = -1; }
      this.beatT -= dt; if (this.beatT < 0) this.$.beat!.className = 'beat';
      this.text('tech', { offset: 'Offset', oneSkate: 'One-skate', twoSkate: 'Two-skate', tuck: 'Tuck' }[a.technique] + ` ${Math.round(a.rhythm * 100)}%`); this.text('draft', a.drafting > 0.3 ? 'Drafting' : ''); this.text('speed', (a.v * 3.6).toFixed(0));
    }
    // Sight view.
    this.$.scope!.style.opacity = clamp((scope - 0.55) / 0.35, 0, 1).toFixed(3);
    if (scope > 0.5) { this.$.tube!.style.transform = `translate(${(-sh.swayX * 0.12).toFixed(1)}px,${((sh.swayY + sh.recoilY) * 0.16).toFixed(1)}px)`; this.flash = Math.max(0, this.flash - dt * 9); this.$.flash!.style.opacity = (this.flash * (this.save().reducedMotion ? 0.05 : 0.22)).toFixed(3); }
    if (inSight) {
      const w = r.wind; this.text('wind', `${Math.abs(w).toFixed(1)} m/s`); this.$.arrow!.style.transform = `scaleX(${w < 0 ? -1 : 1})`; this.$.arrow!.style.opacity = Math.abs(w) < 0.3 ? '.3' : '1';
      const need = clamp(Math.round((-w * T.shoot.windDrift) / T.shoot.click), -8, 8); this.pips.forEach((e, i) => { const q = i - 8; e.className = `${q === 0 ? 'c ' : ''}${q === need ? 'need ' : ''}${q === sh.clicks ? 'on' : ''}`; });
      this.text('windtip', need === sh.clicks ? 'Sight corrected' : `${keyName(need < sh.clicks ? k.clickLeft : k.clickRight)} × ${Math.abs(need - sh.clicks)} to correct`);
      const left = 1 - sh.holdUsed / T.shoot.holdTime; this.bar('hbar', left, left < 0.3); this.text('holdtext', a.phase === 'setup' ? 'Take aim' : sh.bolt > 0 ? 'Working the bolt' : left <= 0 ? 'Out of breath: let go' : a.input.hold ? 'Holding breath' : sh.shots === 4 ? 'Last shot' : 'Ready to shoot'); this.text('holdkeys', `${keyName(k.push)} hold breath   ·   click or ${keyName(k.fire)} shoot   ·   ${keyName(k.clickLeft)} / ${keyName(k.clickRight)} wind`);
    }
    // One message at a time, most urgent first.
    let hint = '', warn = false; const L = r.course.length, toRange = r.course.rangeEntryS - a.s, safe = r.course.at(r.course.safe, a.s + 6);
    if (a.crashT > 0) hint = ''; else if (a.phase === 'ski' && a.slip > 0.12) { hint = 'Losing the edge!'; warn = true; }
    else if (a.phase === 'ski' && a.v > safe && a.s > 360 && a.s < 500) { hint = a.tucking ? 'Stand up! Sharp corner' : `Hold ${keyName(k.effortDown)} to brake`; warn = true; }
    else if (this.lesson) hint = '';
    else if (a.phase === 'ski' && a.lap < T.race.laps - 1 && toRange > 0 && toRange < 130) hint = `Range in ${Math.ceil(toRange / 10) * 10} m${a.effort > 1 ? '  ·  ease off to calm your pulse' : ''}`;
    else if (a.phase === 'penalty') hint = `Penalty loop · ${a.penaltiesLeft} left`;
    else if (a.stamina < T.energy.collapseAt && a.phase === 'ski') { hint = 'Exhausted'; warn = true; }
    else if (a.phase === 'ski' && a.lap === T.race.laps - 1 && L - a.s < 170) hint = 'Finish straight: attack!';
    if (hint !== this.hintText || warn !== this.$.hint!.classList.contains('warn')) { this.hintText = hint; this.$.hint!.textContent = hint; this.$.hint!.className = `hint${warn ? ' warn' : ''}`; }
    const g = this.map; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, MAP.w * 2, MAP.h * 2); g.drawImage(this.bg, 0, 0); g.setTransform(2, 0, 0, 2, 0, 0);
    for (const o of r.athletes) if (o !== a && o.phase !== 'wait' && o.phase !== 'gone') this.dot(r, o.s, 3.6, '#f4f8fd', '#10233f'); this.dot(r, a.s, 6, '#ff5a1f', '#fff');
  }
  private dot(r: Race, s: number, rad: number, fill: string, edge: string): void { const c = r.course, g = this.map; g.beginPath(); g.arc(this.mx(c.at(c.x, s)), this.mz(c.at(c.z, s)), rad, 0, 6.3); g.fillStyle = fill; g.fill(); g.lineWidth = 1.4; g.strokeStyle = edge; g.stroke(); }
}
