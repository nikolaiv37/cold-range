import './ui/style.css';
import { GameAudio } from './audio/audio';
import { load, store, defaults, type Save } from './data/store';
import { T, type Difficulty } from './data/tuning';
import { Input } from './input/input';
import { Replay } from './render/replay';
import { LIGHTS } from './render/look';
import { CAMERA_MODES, View } from './render/view';
import { Brain, STYLES } from './sim/ai';
import { Course } from './sim/course';
import { Race } from './sim/race';
import { Hud } from './ui/hud';
import { Menus } from './ui/menus';
import { Tutorial } from './ui/tutorial';

type State = 'menu' | 'race' | 'paused' | 'results' | 'tutorial' | 'done';
const FLOW = {
  leadIn: 6, // s of waiting shown before the player starts
  snap: 1.4, // ms around one step in which a frame counts as exactly one step
  catchUp: 150, // simulation steps per frame while the table fills
};

class Game {
  save: Save = defaults(); state: State = 'menu'; race!: Race; seed = 1; tutorial: Tutorial | null = null; newBest = false; auto: Brain | null = null; timeScale = 1;
  readonly course = new Course(); readonly view: View; readonly input: Input; readonly audio = new GameAudio(); readonly hud: Hud; readonly menus: Menus;
  /** live tuning panel, development builds only */
  tuner: { toggle: () => void } | null = null;
  readonly replay = new Replay(); private ramp = 1; private freeze = 0; private watched = false; private crossT = 0; private photo = '';
  private acc = 0; private last = 0; private resume: State = 'race'; private finishT = 0; private beep = 0; private perfOn = false; private frames: number[] = []; private saveT = 0; private filled = false; private simMs = 0; private lockedOnce = false; private pausedAt = 0;

  constructor() {
    const canvas = document.getElementById('view') as HTMLCanvasElement, ui = document.getElementById('ui')!;
    this.view = new View(canvas, this.course); this.input = new Input(canvas, () => this.save); this.hud = new Hud(ui, () => this.save);
    this.menus = new Menus(ui, () => this.save, { race: () => this.start(this.newSeed()), again: () => this.start(this.newSeed()), restart: () => (this.tutorial ? this.startTutorial() : this.start(this.seed)), tutorial: () => this.startTutorial(), menu: () => this.toMenu(), resume: () => this.unpause(), changed: () => this.applySettings(), sound: (k) => this.audio.ui(k), capture: (f) => { this.input.capture = f; } });
    for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => this.audio.start());
    this.input.onKey = (c) => this.key(c);
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) this.lockedOnce = true; else if (this.lockedOnce && this.playing) { this.lockedOnce = false; this.pause(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing) this.pause(); });
    canvas.addEventListener('pointerdown', () => { if (this.replay.race) this.endReplay(); if (this.playing) this.input.lock(true); });
  }
  private newSeed(): number { return (Math.random() * 1e9) | 0; }
  get playing(): boolean { return this.state === 'race' || this.state === 'tutorial'; }

  async init(): Promise<void> { this.save = await load(); this.applySettings(true); void this.view.athletes.models.load(); this.toMenu(); this.last = performance.now(); requestAnimationFrame(this.frame); }
  private applySettings(first = false): void {
    const s = this.save; document.body.classList.toggle('light', s.theme === 'light'); this.audio.setVolume(s.volume); this.view.reducedShake = s.reducedMotion;
    if (this.view.quality !== s.quality) this.view.setQuality(s.quality); if (this.view.lightName !== s.light) this.view.setLight(s.light); this.hud.temperature = LIGHTS[s.light].temperature; if (this.race?.player && this.state !== 'menu' && !this.tutorial) this.race.player.autoRhythm = s.autoRhythm;
    if (!first) { clearTimeout(this.saveT); this.saveT = window.setTimeout(() => void store(this.save), 250); }
  }
  private setRace(r: Race): void { this.race = r; this.view.setRace(r); if (r.player) this.hud.setRace(r); this.input.reset(); this.replay.start(r); this.hud.replay(null); this.freeze = 0; this.ramp = 1; this.watched = false; this.photo = ''; this.acc = 0; this.finishT = 0; this.beep = 0; this.filled = false; this.newBest = false; this.auto = null; this.hud.setLesson(null); }

  toMenu(): void {
    this.state = 'menu'; this.tutorial = null; this.input.enabled = false; this.input.lock(false); this.audio.suspend(false);
    const r = new Race({ seed: 4, difficulty: 'normal' }, this.course); r.recordEvents = false; r.run(150); this.setRace(r); this.menus.main();
  }
  start(seed: number, difficulty: Difficulty = this.save.difficulty): void {
    const s = this.save; this.seed = seed; this.tutorial = null;
    const r = new Race({ seed, difficulty, player: { name: s.name, country: s.country, autoRhythm: s.autoRhythm } }, this.course), a = r.player!;
    // Earlier starters are already racing when the player steps up.
    r.recordEvents = false; r.run(a.startT - FLOW.leadIn); r.recordEvents = true;
    this.setRace(r); this.begin('race');
  }
  startTutorial(): void {
    const s = this.save, r = new Race({ seed: 12, difficulty: 'easy', field: 1, player: { name: s.name, country: s.country, bib: 1, autoRhythm: true } }, this.course); r.run(0.1); r.events.length = 0;
    r.player!.v = 4; this.setRace(r); this.tutorial = new Tutorial(r, this.input, s, () => this.view.cut()); this.begin('tutorial');
  }
  private begin(st: State): void { this.menus.close(); this.state = st; this.input.enabled = true; this.audio.suspend(false); this.lockedOnce = false; (document.activeElement as HTMLElement | null)?.blur?.(); this.input.lock(true); }
  pause(): void { if (!this.playing) return; this.resume = this.state; this.state = 'paused'; this.input.enabled = false; this.input.lock(false); this.audio.suspend(true); this.pausedAt = performance.now(); this.menus.pause(this.tutorial !== null); }
  unpause(): void { if (this.state !== 'paused') return; this.audio.suspend(false); this.menus.close(); this.state = this.resume; this.input.flush(); this.input.enabled = true; this.ramp = 0; this.lockedOnce = false; this.input.lock(true); }

  private key(c: string): void {
    if (c === 'F4' && this.tuner) { this.lockedOnce = false; this.tuner.toggle(); return; }
    if (c === 'F3') { this.perfOn = !this.perfOn; if (!this.perfOn) this.hud.perf(null); return; }
    if (c === 'Escape') { if (this.playing) this.pause(); else if (performance.now() - this.pausedAt > 250) this.menus.escape(); return; }
    if (this.replay.race) { this.endReplay(); return; }
    if (this.playing && c === this.save.keys.camera) { const v = this.view; v.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(v.mode) + 1) % CAMERA_MODES.length]!; v.cut(); }
  }
  private endReplay(): void { this.replay.stop(); this.hud.replay(null); this.view.cut(); this.showResults(); }
  /** The closest finisher so far, if the gap is small enough to need a photograph. */
  private photoFinish(): string {
    const r = this.race, a = r.player!; let best = Infinity, who = '';
    for (const o of r.athletes) { if (o === a || Number.isNaN(o.finishTime)) continue; const g = a.finishTime - o.finishTime; if (Math.abs(g) < Math.abs(best)) { best = g; who = o.name; } }
    return Math.abs(best) < T.feel.photoGap ? `${Math.abs(best).toFixed(2)} s ${best < 0 ? 'ahead of' : 'behind'} ${who}` : '';
  }
  private showResults(): void { this.state = 'results'; this.input.enabled = false; this.input.lock(false); this.menus.results(this.race, this.newBest); }
  private finished(): void {
    const s = this.save, r = this.race, a = r.player!, d = r.options.difficulty, old = s.best[d]; s.races++;
    if (!old || a.finishTime < old.time) { this.newBest = true; s.best[d] = { time: a.finishTime, rank: r.standing(a).rank }; } void store(s);
    if (r.standing(a).rank <= 3 || a.penaltiesTotal === 0) this.view.athletes.cheer(a.id);
  }

  private events(): void {
    const r = this.race, w = this.view.world;
    for (const e of r.events) {
      const o = r.athletes[e.id]!, me = o === r.player;
      if (e.type === 'stageStart') for (let i = 0; i < 5; i++) w.setTarget(o.shoot.lane, i, false);
      else if (e.type === 'shot') { this.view.athletes.kick(e.id); if (e.hit) { for (let i = 0; i < 5; i++) w.setTarget(o.shoot.lane, i, o.shoot.down[i]!); if (me) w.cheer.value = Math.min(1.6, Math.max(0, w.cheer.value) + 0.6); } else if (me) this.view.dull = 1; if (me) this.view.world.impact(o.shoot.lane, e.value! - 1, o.shoot.impactX, o.shoot.impactY, !!e.hit); }
      else if (e.type === 'crash') { const p = this.course.point(o.s, o.d, { x: 0, y: 0, z: 0, tx: 1, tz: 0, slope: 0 }); this.view.effects.burst(p.x, p.y, p.z, p.tx, p.tz, 3.4, 70); if (me) this.view.shake = 2.2; }
      else if ((e.type === 'overtake' || e.type === 'overtaken') && me) this.view.surge(e.type === 'overtake' ? 7 : 0);
      else if (e.type === 'finish') { if (me) { w.cheer.value = 1.8; this.crossT = r.t; this.photo = this.photoFinish(); if (this.photo) this.freeze = T.feel.photoFreeze; this.finished(); } else if (r.standing(o).rank === 1) this.view.athletes.cheer(o.id); }
      else if (e.type === 'stageDone' && me && e.value === 0) { w.cheer.value = 1.8; w.crowd.startWave(); this.view.glow = 1; }
      this.audio.event(e, r); if (r.player) this.hud.event(e, r);
      if (e.type === 'finish' && me && this.photo) { this.hud.call('Photo finish', this.photo); this.hud.react('photo'); this.audio.photo(); }
    }
    r.events.length = 0;
  }
  /** One simulation step including player input. */
  step(): void {
    const r = this.race, a = r.player;
    if (a && this.playing) { if (this.auto) { this.input.apply(a, T.sim.dt); this.drive(); } else this.input.apply(a, T.sim.dt); }
    const pushed = a?.input.push; r.step(); if (a) this.replay.record(r); if (a && this.tutorial && pushed && a.lastPushScore >= 0) this.tutorial.push(a.lastPushScore);
  }
  /** Automated player for tests: uses the same controls as a human. */
  private drive(): void {
    const b = this.auto!, r = this.race, a = r.player!, i = a.input; i.push = false; i.fire = false; i.aimX = i.aimY = 0; i.clicks = 0;
    if (a.phase === 'ski' || a.phase === 'approach' || a.phase === 'leave' || a.phase === 'penalty') b.ski(r); else if (a.phase === 'setup') { i.effort = 0; if (a.shoot.t === 0) b.enterStage(r); else { b.shoot(r, T.sim.dt); i.fire = false; } } else if (a.phase === 'shoot') b.shoot(r, T.sim.dt);
    this.input.effort = Math.round(i.effort);
  }
  setAuto(style: keyof typeof STYLES | null): void { this.auto = style ? new Brain(STYLES[style], style, 'hard', this.race.player!) : null; }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame); const ms = now - this.last; this.last = now; 
    // A display that runs at 60 Hz gets exactly one step per picture. Tiny timer errors would otherwise show as stutter.
    let dt = Math.min(0.1, ms / 1000); if (Math.abs(ms - 1000 * T.sim.dt) < FLOW.snap) dt = T.sim.dt; const r = this.race, a = r.player, t0 = performance.now();
    if (this.playing || this.state === 'menu') {
      if (this.ramp < 1) this.ramp = Math.min(1, this.ramp + dt / T.feel.resume); if (this.freeze > 0) this.freeze -= dt * this.timeScale;
      this.acc += this.freeze > 0 ? 0 : dt * this.timeScale * (this.ramp < 1 ? 0.15 + 0.85 * this.ramp * this.ramp : 1); const max = T.sim.maxStepsPerFrame * Math.max(1, this.timeScale); let n = 0;
      while (this.acc >= T.sim.dt - 1e-7 && n < max) { this.step(); this.acc -= T.sim.dt; n++; } if (n >= max) this.acc = 0;
      if (this.state === 'menu' && r.over) this.toMenu();
    }
    if (this.state === 'race' && a) {
      const w = a.startT - r.t; if (a.phase === 'wait' && w <= 5 && Math.ceil(w) !== this.beep) { this.beep = Math.ceil(w); this.audio.ui('beep'); this.hud.call(String(this.beep)); }
      if (a.phase === 'finished') { this.finishT += dt * this.timeScale; if (!this.watched && this.finishT > T.feel.celebrate) { this.watched = true; if (this.replay.open(r, this.crossT)) { this.view.cut(); this.hud.replay(`${this.photo ? `${this.photo}  ·  ` : ''}Press any key to skip`); } else this.showResults(); } }
    }
    if (this.state === 'results' && a) { if (!r.over) { r.recordEvents = false; for (let i = 0; i < FLOW.catchUp && !r.over; i++) r.step(); this.menus.tick(r, dt, this.newBest); } else if (!this.filled) { this.filled = true; const b = this.save.best[r.options.difficulty]; if (this.newBest && b) { b.rank = r.results().find((x) => x.isPlayer)!.rank; void store(this.save); } this.menus.tick(r, dt, this.newBest, true); } }
    this.simMs += (performance.now() - t0 - this.simMs) * 0.05;
    if (this.tutorial && this.state === 'tutorial') { const l = this.tutorial.update(dt); this.hud.setLesson(l.html, l.progress); if (this.tutorial.done) { this.hud.setLesson(null); this.save.tutorialDone = true; void store(this.save); this.state = 'done'; this.input.enabled = false; this.input.lock(false); this.menus.tutorialDone(); } }
    this.events();
    const film = this.playing ? this.replay.race : null; let filmDt = 0; if (film) { filmDt = this.replay.play(dt * this.timeScale); if (filmDt < 0) this.endReplay(); }
    const frozen = this.state === 'paused' || this.state === 'done' || this.freeze > 0, alpha = frozen ? 1 : this.acc / T.sim.dt;
    this.view.update(frozen ? 0 : filmDt > 0 ? filmDt : dt, alpha, this.state === 'menu', ms, frozen, this.replay.race);
    this.audio.update(r, dt, this.view.scope, this.view.hush, this.state === 'menu' || this.state === 'results' || this.state === 'done');
    if (a) this.hud.update(r, dt, this.view.scope, this.playing || this.state === 'paused'); else this.hud.root.classList.add('hidden');
    if (this.perfOn) this.perf(ms);
  };
  private perf(ms: number): void {
    this.frames.push(ms); if (this.frames.length < 30) return; const avg = this.frames.reduce((x, y) => x + y, 0) / this.frames.length, worst = Math.max(...this.frames), s = this.view.stats; this.frames.length = 0; if (this.state === 'menu') return;
    this.hud.perf(`${(1000 / avg).toFixed(0)} fps   ${avg.toFixed(1)} ms   worst ${worst.toFixed(0)} ms\n${s.calls} draw calls   ${(s.tris / 1000).toFixed(0)}k triangles\nsimulation ${this.simMs.toFixed(2)} ms   resolution ${(s.res * 100).toFixed(0)}%\n${this.save.quality} quality   ${window.innerWidth}×${window.innerHeight} @${this.view.renderer.getPixelRatio().toFixed(2)}\n${this.view.athletes.models.status}`);
  }
}

const game = new Game();
void game.init();

if (import.meta.env.DEV) {
  void import('./ui/tuner').then((m) => { const t = new m.Tuner(document.getElementById('ui')!, () => game.input.lock(false)); game.tuner = t; });
  const me = (): NonNullable<Race['player']> => game.race.player!;
  (window as unknown as { __game: unknown }).__game = {
    raw: game,
    start: (o: { seed?: number; difficulty?: Difficulty } = {}) => game.start(o.seed ?? 1, o.difficulty),
    setSeed: (seed: number) => game.start(seed), tutorial: () => game.startTutorial(),
    skipTo: (lap: number, s = 10) => { const a = me(); if (a.phase === 'wait') game.race.run(a.startT - game.race.t + 0.1); game.race.teleport(a, lap - 1, s); game.view.cut(); },
    skipToStage: (stage: number) => { const a = me(); if (a.phase === 'wait') game.race.run(a.startT - game.race.t + 0.1); game.race.teleport(a, stage - 1, game.course.rangeEntryS - 3); game.view.cut(); },
    setPulse: (v: number) => { me().pulse = v; }, setWind: (v: number | null) => { game.race.fixedWind = v; },
    simulate: (seconds: number) => { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) game.step(); game.view.cut(); }, speed: (k: number) => { game.timeScale = k; }, auto: (style: keyof typeof STYLES | null = 'patient') => game.setAuto(style),
    state: () => { const a = game.race.player, r = game.race; return { state: game.state, t: r.t, wind: r.wind, scope: game.view.scope, stats: game.view.stats, player: a && { phase: a.phase, lap: a.lap, s: a.s, d: a.d, v: a.v, pulse: a.pulse, stamina: a.stamina, effort: a.effort, crashes: a.crashes, shots: a.shoot.shots, down: a.shoot.down.slice(), aim: [a.shoot.aimX, a.shoot.aimY], sway: [a.shoot.swayX, a.shoot.swayY], misses: a.stageMisses.slice(), finish: a.finishTime, rank: r.standing(a).rank } }; },
  };
}
