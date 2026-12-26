import type { Race, RaceEvent } from '../sim/race';
import { T } from '../data/tuning';
import { clamp, lerp, smooth } from '../sim/math';

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** Every sound is synthesised. No audio files. */
export class GameAudio {
  private ctx: AudioContext | null = null; private master!: GainNode; private world!: BiquadFilterNode; private body!: GainNode; private echo!: GainNode; private noise!: AudioBuffer;
  private ski!: GainNode; private skiF!: BiquadFilterNode; private wind!: GainNode; private windF!: BiquadFilterNode; private crowd!: GainNode; private crowdF!: BiquadFilterNode;
  private volume = 0.8; private beats = -1; private strokes = -1; private breathT = 0; private inhale = false; private excite = 0; private bellT = 0; private lastSlide = false;
  private chat!: GainNode; private chatF!: BiquadFilterNode; private edge!: GainNode; private edgeF!: BiquadFilterNode; private rattle!: OscillatorNode; private muffle = 0; private duck = 0;

  start(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext()); this.master = c.createGain(); this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; this.master.connect(comp).connect(c.destination);
    this.world = c.createBiquadFilter(); this.world.type = 'lowpass'; this.world.frequency.value = 18000; this.world.connect(this.master);
    this.body = c.createGain(); this.body.connect(this.master);
    // Noise, and a decaying-noise impulse for the echo off the mountains.
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = this.noise.getChannelData(0); let pink = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; pink = pink * 0.97 + w * 0.03; d[i] = w * 0.45 + pink * 2.2; }
    const ir = c.createBuffer(2, c.sampleRate * 2.4, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const q = ir.getChannelData(ch); for (let i = 0; i < q.length; i++) { const t = i / c.sampleRate; q[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.6) * (t < 0.09 ? 0.15 : 1); } }
    const conv = c.createConvolver(); conv.buffer = ir; this.echo = c.createGain(); this.echo.gain.value = 0.5; this.echo.connect(conv).connect(this.world);
    const loop = (type: BiquadFilterType, f: number, q: number): [GainNode, BiquadFilterNode] => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.world); s.start(0, Math.random() * 2); return [g, fl]; };
    [this.ski, this.skiF] = loop('bandpass', 2400, 0.6); [this.wind, this.windF] = loop('lowpass', 420, 0.8); [this.crowd, this.crowdF] = loop('bandpass', 720, 0.9);
    [this.chat, this.chatF] = loop('bandpass', 260, 1.1); [this.edge, this.edgeF] = loop('bandpass', 3300, 3.5);
    // Skis rattle over the groomed ridges: the faster, the higher the rattle.
    const trem = c.createGain(); trem.gain.value = 0.5; this.chat.disconnect(); this.chat.connect(trem).connect(this.world); this.rattle = c.createOscillator(); this.rattle.type = 'triangle'; this.rattle.frequency.value = 14; const rg = c.createGain(); rg.gain.value = 0.5; this.rattle.connect(rg).connect(trem.gain); this.rattle.start();
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.37; lg.gain.value = 160; lfo.connect(lg).connect(this.crowdF.frequency); lfo.start();
  }
  setVolume(v: number): void { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  suspend(on: boolean): void { if (!this.ctx) return; if (on) void this.ctx.suspend(); else void this.ctx.resume(); }
  get ready(): boolean { return this.ctx !== null; }

  private burst(out: AudioNode, type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, attack: number, decay: number, delay = 0): void {
    const c = this.ctx!; const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 2, attack + decay + 0.05);
  }
  private tone(out: AudioNode, type: OscillatorType, f0: number, f1: number, gain: number, decay: number, delay = 0, attack = 0.003): void {
    const c = this.ctx!; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); o.connect(g).connect(out); o.start(t); o.stop(t + attack + decay + 0.05);
  }
  ui(kind: 'move' | 'ok' | 'beep' | 'go'): void {
    if (!this.ctx) return;
    if (kind === 'move') this.tone(this.master, 'sine', 900, 850, 0.04, 0.05); else if (kind === 'ok') { this.tone(this.master, 'sine', 620, 640, 0.07, 0.09); this.tone(this.master, 'sine', 930, 940, 0.07, 0.14, 0.06); }
    else if (kind === 'beep') this.tone(this.master, 'sine', 880, 880, 0.16, 0.13); else this.tone(this.master, 'sine', 1320, 1320, 0.22, 0.5);
  }
  rifle(gain: number, delay = 0): void {
    if (!this.ctx) return; this.burst(this.world, 'highpass', 1400, 500, 0.4, 0.95 * gain, 0.001, 0.07, delay); this.burst(this.echo, 'lowpass', 3800, 300, 0.4, 0.8 * gain, 0.001, 0.14, delay); this.tone(this.world, 'triangle', 190, 48, 0.6 * gain, 0.13, delay, 0.001);
  }
  private bolt(): void { for (const [t, f] of [[0.22, 2600], [0.33, 1900], [0.6, 2200], [0.72, 3000]] as const) this.burst(this.master, 'bandpass', f, f * 0.8, 5, 0.22, 0.001, 0.03, t); }
  hit(): void { if (!this.ctx) return; for (const [f, g, d] of [[2350, 0.15, 0.5], [3720, 0.09, 0.34], [5480, 0.05, 0.2]] as const) this.tone(this.world, 'sine', f, f * 0.995, g, d, 0.15); this.burst(this.world, 'bandpass', 1800, 1500, 4, 0.3, 0.001, 0.04, 0.15); }
  miss(): void { if (!this.ctx) return; this.tone(this.world, 'sine', 150, 70, 0.28, 0.16, 0.15); this.burst(this.world, 'lowpass', 500, 180, 0.6, 0.35, 0.002, 0.14, 0.15); }
  cheer(power: number): void {
    if (!this.ctx) return; this.excite = Math.min(1.4, this.excite + power); this.burst(this.world, 'bandpass', 800, 1150, 0.7, 0.34 * power, 0.16, 1.5 * power + 0.5, 0.18);
    for (let i = 0; i < 5 * power; i++) { const f = rnd(420, 760); this.tone(this.world, 'triangle', f, f * rnd(1.1, 1.5), 0.02 * power, rnd(0.25, 0.6), rnd(0.15, 0.8), 0.09); }
  }
  groan(): void { if (!this.ctx) return; this.burst(this.world, 'bandpass', 620, 270, 1.4, 0.3, 0.12, 0.85, 0.2); for (let i = 0; i < 4; i++) { const f = rnd(190, 290); this.tone(this.world, 'triangle', f, f * 0.7, 0.028, 0.7, 0.2 + rnd(0, 0.12), 0.1); } }
  /** A rival going past: a rush of air that crosses from one ear to the other. */
  private pass(won: boolean): void {
    const c = this.ctx!, p = c.createStereoPanner(), t = c.currentTime; p.pan.setValueAtTime(won ? 0.75 : -0.75, t); p.pan.linearRampToValueAtTime(won ? -0.6 : 0.6, t + 0.5); p.connect(this.world);
    this.burst(p, 'bandpass', won ? 600 : 1700, won ? 2100 : 480, 1.1, won ? 0.5 : 0.38, 0.16, 0.38); if (won) { this.tone(this.master, 'triangle', 392, 588, 0.07, 0.16, 0.12, 0.02); this.cheer(0.3); } else this.tone(this.master, 'triangle', 330, 220, 0.06, 0.24, 0.12, 0.02);
  }
  /** Clean shooting: rising horns over a roar and every bell in the stadium. */
  private clean(): void {
    this.cheer(1.4); [261.6, 392, 523.3, 659.3].forEach((f, i) => { this.tone(this.world, 'sawtooth', f, f * 1.002, 0.045, 0.75 - i * 0.05, 0.1 + i * 0.11, 0.03); this.tone(this.world, 'triangle', f * 2, f * 2, 0.04, 0.6, 0.1 + i * 0.11, 0.02); });
    for (let i = 0; i < 16; i++) { const f = rnd(560, 900); this.tone(this.world, 'sine', f * 2.7, f * 2.68, 0.022, 0.22, 0.3 + i * rnd(0.07, 0.11)); }
  }
  /** Photo finish: shutter clicks, then the crowd draws breath before it roars. */
  photo(): void { if (!this.ctx) return; for (const t of [0, 0.075, 0.19, 0.265, 0.38, 0.455]) this.burst(this.master, 'highpass', 2600, 1800, 0.7, 0.4, 0.001, 0.022, t); this.burst(this.world, 'bandpass', 480, 1500, 1.6, 0.3, 0.42, 0.1); }
  private crash(): void { this.muffle = T.sound.crashMuffle; this.tone(this.master, 'sine', 2900, 2880, 0.03, 1.5, 0.1, 0.05); this.burst(this.world, 'lowpass', 2600, 200, 0.5, 0.9, 0.01, 0.9); this.tone(this.world, 'sine', 120, 45, 0.5, 0.25); for (let i = 0; i < 4; i++) this.burst(this.world, 'bandpass', rnd(1500, 3000), 900, 6, 0.3, 0.001, 0.05, rnd(0.05, 0.6)); this.groan(); }

  event(e: RaceEvent, race: Race): void {
    if (!this.ctx) return; const me = race.player, mine = me !== null && e.id === me.id;
    if (e.type === 'shot') {
      if (mine) { this.rifle(1); this.bolt(); if (e.hit) { this.hit(); this.cheer(e.value === 5 ? 0.8 : 0.35); } else { this.miss(); this.groan(); this.duck = 0.5; } }
      else if (me) { const dx = Math.abs(race.course.at(race.course.x, race.athletes[e.id]!.s) - race.course.at(race.course.x, me.s)); this.rifle(clamp(0.35 - dx / 320, 0.03, 0.3), dx / 900); }
    } else if (!mine) return;
    else if (e.type === 'crash') this.crash(); else if (e.type === 'stageDone' && e.value === 0) this.clean(); else if (e.type === 'overtake' || e.type === 'overtaken') this.pass(e.type === 'overtake'); else if (e.type === 'finish') this.cheer(1.3); else if (e.type === 'start') this.ui('go');
  }

  update(race: Race | null, dt: number, scope: number, hush: number, menu: boolean): void {
    const c = this.ctx; if (!c || !race) return; const a = race.player, now = c.currentTime, set = (p: AudioParam, v: number, k = 0.06): void => { p.setTargetAtTime(v, now, k); };
    const N = T.sound; this.muffle = Math.max(0, this.muffle - dt); this.duck = Math.max(0, this.duck - dt);
    this.excite = Math.max(0, this.excite - dt * 0.45);
    if (menu || !a) { set(this.ski.gain, 0); set(this.chat.gain, 0); set(this.edge.gain, 0); set(this.wind.gain, 0.05, 0.5); set(this.crowd.gain, 0.05, 0.5); set(this.world.frequency, 16000); return; }
    const moving = a.phase === 'ski' || a.phase === 'approach' || a.phase === 'leave' || a.phase === 'penalty' || a.phase === 'finished', v = moving ? a.v : 0;
    const slide = a.braking || a.drift > 0.15 || a.crashT > 2.2; set(this.ski.gain, moving ? clamp(v / 13, 0, 1) * 0.15 + (slide ? 0.28 : 0) : 0); set(this.skiF.frequency, slide ? 1500 : 1700 + v * 190);
    set(this.wind.gain, 0.03 + Math.pow(clamp(v / 14, 0, 1), 2) * N.wind * (a.tucking ? 1.15 : 1) * (1 - hush * 0.8) + Math.abs(race.wind) * 0.009, 0.15);
    const fast = moving && a.crashT <= 0 ? smooth(6.5, 14, v) : 0, slip = a.phase === 'ski' ? clamp(a.slip * 1.4, 0, 1) : 0; set(this.chat.gain, fast * N.chatter); set(this.chatF.frequency, 190 + v * 16); set(this.rattle.frequency, 6 + v * 2.1); set(this.edge.gain, slip * N.edge, 0.03); set(this.edgeF.frequency, 2500 + slip * 1500); set(this.windF.frequency, 300 + v * 62);
    if (slide && !this.lastSlide) this.burst(this.world, 'bandpass', 2200, 1000, 0.8, 0.3, 0.02, 0.3); this.lastSlide = slide;
    // The crowd is loud in the stadium, on the climb and at the hairpin.
    const s = a.s, L = race.course.length, near = a.phase === 'penalty' ? 0.8 : s > L - 130 || s < 65 ? 1 : s > 170 && s < 300 ? 0.9 : s > 425 && s < 520 ? 0.85 : 0.22;
    const calm = (1 - scope * 0.45) * (1 - hush * 0.96); set(this.crowd.gain, (near * 0.085 + this.excite * 0.16) * calm * (this.duck > 0 ? 0.4 : 1), hush > 0.1 ? 0.18 : 0.4);
    const open = Math.exp(lerp(Math.log(18000), Math.log(N.scopeCut), scope)); set(this.world.frequency, this.muffle > 0.1 ? 320 : lerp(open, N.hushCut, hush), this.muffle > 0 ? 0.2 : 0.12);
    this.bellT -= dt; if (this.bellT < 0 && near > 0.7 && scope < 0.4) { this.bellT = rnd(0.25, 1.5); const f = rnd(560, 840); for (let i = 0; i < 3; i++) { this.tone(this.world, 'square', f, f * 0.99, 0.011, 0.13, i * 0.15); this.tone(this.world, 'sine', f * 2.7, f * 2.68, 0.012, 0.2, i * 0.15); } }
    // Skating: a carve for every push and a tick for every pole plant.
    if (a.strokeCount !== this.strokes) { this.strokes = a.strokeCount; if (moving && !a.tucking && a.crashT <= 0 && a.phase !== 'finished' && v < 11) { const p = 0.1 + a.effort * 0.045, up = a.phase === 'ski' ? smooth(0.02, 0.07, race.course.at(race.course.slope, a.s)) : 0; this.burst(this.world, 'bandpass', lerp(1300, 620, up), lerp(3400, 1500, up), 0.8, p * (1 + up * 0.7), 0.05, 0.26 + up * 0.12); if (up > 0.3) this.tone(this.world, 'sine', 95, 52, 0.14 * up, 0.12); if (a.technique === 'oneSkate' || a.strokeCount % 2 === 0) { this.burst(this.world, 'bandpass', 3200, 2300, 3, 0.2, 0.001, 0.035); this.burst(this.world, 'bandpass', 2700, 2000, 3, 0.15, 0.001, 0.035, 0.018); } } }
    if (a.phase !== 'wait' && a.beats !== this.beats) { this.beats = a.beats; const g = clamp((a.pulse - 118) / 75, 0, 1) * 0.3 + scope * N.heart + hush * N.hushHeart; if (g > 0.02) { this.tone(this.body, 'sine', 68, 42, g, 0.14, 0, 0.01); this.tone(this.body, 'sine', 58, 38, g * 0.65, 0.13, 0.17, 0.01); } }
    // Breathing follows the pulse and stops while the breath is held.
    this.breathT -= dt; if (this.breathT < 0 && !(a.input.hold && a.phase === 'shoot')) { const hard = clamp((a.pulse - 95) / 95, 0, 1); this.inhale = !this.inhale; this.breathT = lerp(1.5, 0.48, hard); const climb = a.phase === 'ski' ? smooth(0.02, 0.07, race.course.at(race.course.slope, a.s)) : 0, g = (0.03 + hard * 0.16 + scope * 0.05) * (1 + climb * 0.7); if (this.inhale) this.burst(this.body, 'bandpass', 900, 1700, 1.4, g * 0.65, this.breathT * 0.4, this.breathT * 0.4); else this.burst(this.body, 'bandpass', 1050, 480, 1.1, g, this.breathT * 0.15, this.breathT * 0.7); }
  }
}
