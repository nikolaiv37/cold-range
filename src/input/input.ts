import type { Action, Save } from '../data/store';
import type { Athlete } from '../sim/athlete';

const INPUT = {
  arrowAim: 150, // mm/s sight speed with the arrow keys
  arrowRamp: 2.2, // 1/s how fast arrow aiming accelerates to full speed
  brakeDelay: 0.22, // s the effort-down key must be held before it brakes
  viewHeight: 1100, // mm of target area that fill the screen height in the sight
  pointer: 0.5, // sight travel compared with pointer travel at sensitivity 1
};

/** Collects key and pointer state and writes it into the athlete's controls once per simulation step. */
export class Input {
  effort = 1; enabled = false;
  private down = new Set<string>(); private edges = new Set<string>();
  private dx = 0; private dy = 0; private clicked = false; private brakeT = 0; private ramp = 0;
  /** receives any key first; return true to swallow it (used while rebinding) */
  capture: ((code: string) => boolean) | null = null;
  onKey: ((code: string) => void) | null = null;

  constructor(private canvas: HTMLElement, private save: () => Save) {
    window.addEventListener('keydown', (e) => {
      if (this.capture?.(e.code)) { e.preventDefault(); return; }
      const typing = e.target instanceof HTMLInputElement && (e.target.type === 'text' || e.target.closest('.tuner') !== null);
      if (typing || e.metaKey) return;
      if (e.code === 'F3' || e.code === 'F4') e.preventDefault();
      if (this.enabled && !['F5', 'F12'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.down.add(e.code); if (this.enabled) this.edges.add(e.code); /* a key that closed a menu must not also shoot */ this.onKey?.(e.code); }
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    window.addEventListener('mousemove', (e) => { if (this.enabled) { this.dx += e.movementX; this.dy += e.movementY; } });
    canvas.addEventListener('mousedown', (e) => { if (this.enabled && e.button === 0) this.clicked = true; });
  }
  reset(): void { this.effort = 1; this.down.clear(); this.edges.clear(); this.dx = this.dy = 0; this.clicked = false; this.brakeT = 0; }
  /** Drops half-finished input, for example after a pause. */
  flush(): void { this.edges.clear(); this.dx = this.dy = 0; this.clicked = false; this.brakeT = 0; }
  private held(a: Action): boolean { const k = this.save().keys[a]; return this.down.has(k) || (k === 'ShiftLeft' && this.down.has('ShiftRight')); }
  private hit(a: Action): boolean { return this.edges.has(this.save().keys[a]); }
  lock(on: boolean): void {
    if (on && document.pointerLockElement !== this.canvas) { try { const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => undefined); } catch { /* aiming also works without the lock */ } }
    else if (!on && document.pointerLockElement) document.exitPointerLock();
  }

  apply(a: Athlete, dt: number): void {
    const c = a.input, shooting = a.phase === 'shoot' || a.phase === 'setup' || a.phase === 'pack';
    const arrow = (k: string): number => (this.down.has(k) ? 1 : 0);
    if (this.hit('effortUp') || (!shooting && this.edges.has('ArrowUp'))) this.effort = Math.min(3, this.effort + 1);
    if (this.hit('effortDown') || (!shooting && this.edges.has('ArrowDown'))) this.effort = Math.max(0, this.effort - 1);
    const slow = this.held('effortDown') || (!shooting && this.down.has('ArrowDown')); this.brakeT = slow ? this.brakeT + dt : 0;
    c.effort = this.effort; c.brake = this.brakeT > INPUT.brakeDelay;
    const side = shooting ? 0 : arrow('ArrowRight') - arrow('ArrowLeft');
    c.steer = Math.max(-1, Math.min(1, (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0) + side));
    c.tuck = this.held('tuck'); c.push = this.hit('push'); c.hold = shooting && this.held('push');
    if (a.phase === 'shoot' || (a.phase === 'setup' && a.shoot.t < 0)) {
      const s = this.save().sensitivity, mm = (INPUT.viewHeight / window.innerHeight) * INPUT.pointer * s;
      const ax = arrow('ArrowRight') - arrow('ArrowLeft'), ay = arrow('ArrowUp') - arrow('ArrowDown');
      this.ramp = ax || ay ? Math.min(1, this.ramp + INPUT.arrowRamp * dt) : 0;
      const sp = INPUT.arrowAim * (0.25 + 0.75 * this.ramp) * s * dt;
      c.aimX += this.dx * mm + ax * sp; c.aimY += -this.dy * mm + ay * sp;
      c.fire = this.clicked || this.hit('fire'); c.clicks = (this.hit('clickRight') ? 1 : 0) - (this.hit('clickLeft') ? 1 : 0);
    }
    this.dx = this.dy = 0; this.clicked = false; this.edges.clear();
  }
}
