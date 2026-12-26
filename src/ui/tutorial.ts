import { keyName, type Save } from '../data/store';
import type { Input } from '../input/input';
import type { Race } from '../sim/race';

interface Step { title: string; text: string; enter?: () => void; /** 0 to 1, complete at 1 */ progress: () => number }

/** Seven short lessons on the real course with the real physics. */
export class Tutorial {
  private i = -1; private steps: Step[]; private pause = 0; private good = 0; private left = false; private right = false; private high = false; private startPulse = 0; done = false;
  constructor(private race: Race, input: Input, save: Save, private cut: () => void) {
    const a = race.player!, k = (x: keyof Save['keys']): string => `<kbd>${keyName(save.keys[x])}</kbd>`, L = race.course;
    race.fixedWind = 0;
    this.steps = [
      { title: 'Choose your effort', text: `${k('effortUp')} pushes harder, ${k('effortDown')} eases off. Go up to Push, then back to Cruise.`, enter: () => { a.autoRhythm = true; }, progress: () => { if (a.effort >= 2) this.high = true; return this.high ? (a.effort <= 1 ? 1 : 0.6) : 0; } },
      { title: 'Push on the beat', text: `Press ${k('push')} when the two white marks meet in the middle. Good timing is free speed.`, enter: () => { a.autoRhythm = false; race.teleport(a, 0, 640, 5); this.cut(); }, progress: () => this.good / 4 },
      { title: 'Pick your line', text: `Steer left with ${k('left')} and right with ${k('right')}. The inside of a corner is shorter.`, enter: () => { a.autoRhythm = true; race.teleport(a, 0, 4, 6); this.cut(); }, progress: () => { if (a.d < -1.5) this.left = true; if (a.d > 1.5) this.right = true; return (this.left ? 0.5 : 0) + (this.right ? 0.5 : 0); } },
      { title: 'Tuck, then stand up', text: `Hold ${k('tuck')} to fly down the hill. Let go before the hairpin, and hold ${k('effortDown')} to brake if you must.`, enter: () => { race.teleport(a, 0, 338, 7); this.startPulse = a.crashes; this.cut(); }, progress: () => { if (a.crashes > this.startPulse && a.crashT < 0.4 && a.s < 505) { race.teleport(a, 0, 338, 7); a.crashes = this.startPulse; this.cut(); } return a.s > 505 ? 1 : Math.max(0, (a.s - 338) / 170); } },
      { title: 'Calm your pulse', text: `A racing heart shakes the rifle. Press ${k('effortDown')} down to Recover before the range and watch your pulse fall.`, enter: () => { race.teleport(a, 0, 545, 7); a.pulse = 176; a.stagesDone = 0; input.effort = 2; this.cut(); }, progress: () => (a.phase === 'shoot' ? 1 : Math.min(0.95, Math.max(0, (a.s - 545) / 135))) },
      { title: 'Shoot', text: `Move the pointer to centre a black target in the ring. Hold ${k('push')} to steady, then click. Two shots.`, progress: () => a.shoot.shots / 2 },
      { title: 'Correct the wind', text: `The flags show wind from the left. It pushes the bullet right, so press ${k('clickLeft')} until the marks line up. Then finish the last three.`, enter: () => { race.fixedWind = 3; }, progress: () => (a.phase === 'pack' || a.phase === 'leave' ? 1 : (a.shoot.shots - 2) / 3) },
    ];
    this.next(); void L;
  }
  private next(): void { this.i++; this.pause = 0; if (this.i >= this.steps.length) { this.done = true; return; } this.steps[this.i]!.enter?.(); }
  /** Called for every push, before the HUD clears the score. */
  push(score: number): void { if (this.i === 1 && score > 0.3) this.good++; }
  update(dt: number): { html: string; progress: number } {
    const s = this.steps[Math.min(this.i, this.steps.length - 1)]!, a = this.race.player!, p = this.done ? 1 : Math.min(1, s.progress());
    // Loop around so that slow learners never run out of course.
    if (this.i < 3 && this.i !== 1 && a.s > 300) { this.race.teleport(a, 0, 4, 6); this.cut(); }
    if (this.i === 1 && a.s > 745) { this.race.teleport(a, 0, 640, 5); this.cut(); }
    if (p >= 1 && !this.done) { this.pause += dt; if (this.pause > (this.i >= 4 ? 0.3 : 0.7)) this.next(); }
    return { html: `<h4>${s.title}</h4><p>${s.text}</p>`, progress: p };
  }
}
