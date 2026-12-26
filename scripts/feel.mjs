// Measures how the game feels in numbers. Usage: node scripts/feel.mjs [project root to measure]
// Works on any version of the project, so an old checkout can be compared with the new one.
import { createServer } from 'vite';
import { resolve } from 'node:path';
const root = resolve(process.argv[2] ?? '.');
const vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const load = (p) => vite.ssrLoadModule(p);
const { T } = await load('/src/data/tuning.ts'), { Course } = await load('/src/sim/course.ts'), { Race } = await load('/src/sim/race.ts');
const course = new Course(), mean = (x) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length), pct = (v) => `${(v * 100).toFixed(1)}%`;
const solo = (seed, o = {}) => { const r = new Race({ seed, difficulty: 'normal', field: 1, player: { name: 'T', country: 'BUL', bib: 1, autoRhythm: false }, ...o }, course); r.run(0.1); return r; };
const out = {};
let sd = 7; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.283 * rnd());

// 1. A shot taken while the sight is drawn on the target must hit. The wind is still.
for (const standing of [false, true]) for (const pulse of [130, 175]) {
  let good = 0, bad = 0;
  for (let i = 0; i < 300; i++) {
    const r = solo(100 + i), a = r.player, st = a.shoot; r.fixedWind = 0; r.teleport(a, standing ? 1 : 0, course.rangeEntryS - 1);
    while (a.phase !== 'shoot') r.step();
    const R = T.shoot.radius[standing ? 1 : 0]; let shot = 0, armed = false;
    while (a.phase === 'shoot') {
      a.pulse = pulse; const tx = (shot - 2) * T.shoot.spacing, x = st.aimX + st.swayX + st.recoilX - tx, y = st.aimY + st.swayY + st.recoilY;
      if (armed) a.input.aimX = a.input.aimY = 0; else { a.input.aimX = -x * 0.05; a.input.aimY = -y * 0.05; }
      if (st.bolt === 0 && st.t > 1.5 && Math.hypot(x, y) < R * 0.9 && shot < 5 && rnd() < 0.2) { a.input.fire = true; shot++; r.step(); if (st.lastHit) good++; else bad++; } else r.step();
    }
  }
  out[`unfair misses, ${standing ? 'standing' : 'prone'} ${pulse} bpm`] = pct(bad / (good + bad));
}
// 2. How far the sight leaves the path the eye expects, 0.15 s ahead, compared with the target size.
for (const standing of [false, true]) {
  const err = [];
  for (let i = 0; i < 20; i++) { const r = solo(i), a = r.player, st = a.shoot; r.fixedWind = 0; r.teleport(a, standing ? 1 : 0, course.rangeEntryS - 1); while (a.phase !== 'shoot') r.step(); const h = []; for (let k = 0; k < 600; k++) { a.pulse = 170; r.step(); h.push([st.swayX, st.swayY]); if (k > 12) { const n = h.length - 1; err.push(Math.hypot(h[n][0] - (2 * h[n - 9][0] - h[n - 12][0] * 1 + (h[n - 9][0] - h[n - 12][0]) * 2 - h[n - 9][0]), h[n][1] - (h[n - 9][1] + (h[n - 9][1] - h[n - 12][1]) * 3)) / T.shoot.radius[standing ? 1 : 0]); } } }
  out[`sight surprise, ${standing ? 'standing' : 'prone'} 170 bpm (target radii)`] = mean(err).toFixed(2);
}
// 3. Seconds when the sight is on screen but does not answer the pointer, and time without control.
{ const r = solo(5), a = r.player; r.teleport(a, 0, course.rangeEntryS - 1); let dead = 0, frozen = 0; while (a.phase !== 'shoot') { a.input.aimX = 1; const x = a.shoot.aimX; r.step(); if (a.phase === 'setup') { dead++; if (a.phaseT > 2.2 && a.shoot.aimX === x) frozen++; } }
  const jump = Math.hypot(a.shoot.swayX, a.shoot.swayY); r.step(); out['sight shown but frozen (s)'] = (frozen / 60).toFixed(2); out['sight jump when shooting starts (mm)'] = Math.abs(Math.hypot(a.shoot.swayX, a.shoot.swayY) - jump).toFixed(1);
  a.phase = 'pack'; a.phaseT = 0; let pack = 0; while (a.phase === 'pack') { r.step(); pack++; } out['time on the mat without control (s)'] = ((dead - (dead / 60 > 2.2 ? 0 : 0) + pack) / 60).toFixed(2);
  const q = solo(6), b = q.player; q.teleport(b, 0, 640, 6); b.crashT = T.corner.crashTime; let n = 0; b.input.effort = 2; const v0 = 6; while ((b.crashT > 0 || b.v < v0) && n < 1200) { q.step(); n++; } out['crash until back to 6 m/s (s)'] = (n / 60).toFixed(1); }
// 4. A click a little before the bolt is ready.
{ let got = 0; for (let i = 0; i < 40; i++) { const r = solo(200 + i), a = r.player, st = a.shoot; r.teleport(a, 0, course.rangeEntryS - 1); while (a.phase !== 'shoot') r.step(); a.input.fire = true; r.step(); const early = 0.02 + (i / 40) * 0.13; while (st.bolt > early) r.step(); a.input.fire = true; r.step(); r.run(0.25); if (st.shots === 2) got++; } out['clicks accepted 0.02-0.15 s before the bolt is ready'] = pct(got / 40); }
// 5. Steering delay and rhythm for a person whose timing varies by 70 ms.
{ const r = solo(8), a = r.player; r.teleport(a, 2, 640, 7); a.input.effort = 1; r.run(0.5); let n = 0; const p = []; a.input.steer = 1; for (; n < 60; n++) { r.step(); p.push(a.vd); } out['steering reaches 90% (s)'] = ((p.findIndex((v) => v >= p[59] * 0.9) + 1) / 60).toFixed(2); }
for (const spread of [0.04, 0.07, 0.1]) { const rh = []; for (let i = 0; i < 30; i++) { const r = solo(i), a = r.player; r.teleport(a, 2, 640, 7); let next = 1 + (gauss() * spread) / 0.95, c = a.strokeCount; const s0 = a.strokeCount; a.input.effort = 1; for (let k = 0; k < 900; k++) { const ph = a.strokeCount - s0 + a.stroke; if (ph >= next) { a.input.push = true; next = Math.floor(next + 0.5) + 1 + (gauss() * spread) / 0.95; } r.step(); if (a.s > 740) a.s -= 90; if (k > 300) rh.push(a.rhythm); } } out[`rhythm kept with ${spread * 1000} ms timing spread`] = pct(mean(rh)); }
// 6. The rule of the game: pulse against accuracy, using the shared shooting code.
for (const standing of [false, true]) for (const pulse of [115, 150, 185]) { let hit = 0, clean = 0, time = 0; const N = 400; for (let i = 0; i < N; i++) { const r = new Race({ seed: 5000 + i, difficulty: 'normal', equal: 75, field: 1 }, course); r.recordEvents = false; const a = r.athletes[0]; r.teleport(a, standing ? 1 : 0, course.rangeEntryS - 1); a.stamina = standing ? 45 : 75; while (a.phase !== 'shoot') r.step(); a.pulse = pulse; while (a.phase === 'shoot') r.step(); const m = a.stageMisses.at(-1); hit += 5 - m; if (!m) clean++; time += a.stageTimes.at(-1); } out[`${standing ? 'standing' : 'prone'} at ${pulse} bpm: hits / clean / time`] = `${pct(hit / N / 5)} / ${pct(clean / N)} / ${(time / N).toFixed(1)} s`; }
console.log(JSON.stringify(out, null, 1)); await vite.close();
