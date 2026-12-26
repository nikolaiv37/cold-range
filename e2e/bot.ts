import type { Page } from '@playwright/test';
/** Plays with real DOM key and mouse events only, reading the game state like a player reads the screen. */
export const installBot = (page: Page): Promise<void> => page.evaluate(() => {
  const w = window as never as { __game: { state: () => any; raw: any }; __bot: number };
  const keys = new Set<string>(), key = (c: string, on: boolean): void => { if (keys.has(c) === on) return; if (on) keys.add(c); else keys.delete(c); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: c, bubbles: true })); };
  const tap = (c: string): void => { window.dispatchEvent(new KeyboardEvent('keydown', { code: c, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: c, bubbles: true })); };
  let wantEffort = 1, last = 0, beat = false, seen = { x: 0, y: 0 }, hist: { x: number; y: number }[] = [], tick = 0;
  const canvas = document.getElementById('view')!;
  const loop = (): void => {
    w.__bot = requestAnimationFrame(loop); const g = w.__game, r = g.raw.race, a = r?.player; if (!a || !g.raw.playing) return; tick++;
    const lesson = document.querySelector('.lesson:not(.hidden) h4')?.textContent ?? '';
    if (a.phase === 'ski' || a.phase === 'approach' || a.phase === 'leave' || a.phase === 'penalty') {
      const slope = r.course.at(r.course.slope, a.s + 4), toRange = a.lap < 2 ? 638 - a.s : 999; wantEffort = slope > 0.025 ? 2 : slope < -0.035 ? 0 : a.lap === 2 && a.s > 560 ? 3 : 1; if (toRange < 80 && toRange > -90) wantEffort = 0;
      if (lesson.startsWith('Choose')) wantEffort = a.effort < 2 && !beat ? 2 : 1; if (lesson.startsWith('Choose') && a.effort >= 2) beat = true;
      if (tick - last > 8 && a.effort !== wantEffort) { last = tick; tap(a.effort < wantEffort ? 'KeyW' : 'KeyS'); }
      const near = a.stroke > 0.95 || a.stroke < 0.03; if (near && !(w as any).__p) { (w as any).__p = true; tap('Space'); } else if (!near) (w as any).__p = false;
      key('ShiftLeft', a.phase === 'ski' && slope < -0.04 && a.s < 392); if (a.effort === 0) key('KeyS', a.phase === 'ski' && a.s > 420 && a.s < 490 && a.v > 10.2);
      let d = a.s > 430 && a.s < 500 ? 1.2 : 0; if (lesson.startsWith('Pick')) d = Math.floor(r.t / 3) % 2 ? 3 : -3; key('KeyA', a.d > d + 0.4); key('KeyD', a.d < d - 0.4);
    } else { for (const k of ['ShiftLeft', 'KeyA', 'KeyD', 'KeyS']) key(k, false); }
    if (a.phase === 'shoot') {
      const st = a.shoot, ti = Math.min(4, st.shots), need = Math.max(-8, Math.min(8, Math.round(-r.wind))); hist.push({ x: st.aimX + st.swayX + st.recoilX, y: st.aimY + st.swayY + st.recoilY }); if (hist.length > 10) hist.shift(); seen = hist[0]!;
      if (tick % 6 === 0 && st.clicks !== need) tap(st.clicks < need ? 'KeyE' : 'KeyQ');
      const mm = (1100 / innerHeight) * 0.5, ex = (ti - 2) * 265 - seen.x, ey = -seen.y; window.dispatchEvent(new MouseEvent('mousemove', { movementX: Math.round(Math.max(-14, Math.min(14, ex * 0.055 / mm))), movementY: Math.round(-Math.max(-14, Math.min(14, ey * 0.055 / mm))) }));
      key('Space', Math.hypot(ex, ey) < 60 && st.bolt < 0.2 && st.holdUsed < 2.7);
      if (st.bolt === 0 && Math.hypot(ex, ey) < (st.standing ? 24 : 9) && st.clicks === need && tick - last > 12) { last = tick; canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })); }
    } else if (keys.has('Space')) key('Space', false);
  };
  loop();
});
