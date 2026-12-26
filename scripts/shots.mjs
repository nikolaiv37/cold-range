// Captures fixed moments of the game. Usage: node scripts/shots.mjs [names...]   (dev server on port 5199)
// PORT and OUT compare another version: PORT=5198 OUT=shots/before node scripts/shots.mjs climb
// MODEL=1 shows the imported-character path with a small generated test character.
import { chromium } from '@playwright/test';
import { testModel } from './make-test-model.mjs';
const g = (page, f, ...a) => page.evaluate(([f, a]) => window.__game[f](...a), [f, a]);
const skiTo = (lap, s, effort = 1, wait = 1200) => async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipTo', lap, s); await p.evaluate((e) => { window.__game.raw.input.effort = e; }, effort); await p.waitForTimeout(wait); };
const stage = (n, then) => async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipToStage', n); await g(p, 'auto', 'patient'); await then(p); };
const until = (p, phase, t = 25000) => p.waitForFunction((x) => window.__game.state().player.phase === x, phase, { timeout: t });
// Close look at the player: angle, distance, camera height, aim height, field of view.
const look = (scene, cam) => async (p) => { await scene(p); await p.evaluate((c) => { const r = window.__game.raw; r.view.inspect = c; r.hud.root.style.visibility = 'hidden'; }, cam); await p.waitForTimeout(250); };
const lit = (name, scene) => async (p) => { await scene(p); await p.evaluate((n) => window.__game.raw.view.setLight(n), name); await p.waitForTimeout(500); };
const SCENES = {
  // Eight pictures of one skating cycle, side by side on disk: m0 to m7.
  motion: async (p) => { await skiTo(1, 22, 2, 1200)(p); await p.evaluate(() => { const r = window.__game.raw; r.view.inspect = [1.35, 3.8, 1.0, 0.85, 36]; r.hud.root.style.visibility = 'hidden'; window.__game.speed(0.12); }); for (let i = 0; i < 8; i++) { await p.waitForTimeout(1500); await p.screenshot({ path: `shots/m${i}.png`, clip: { x: 420, y: 100, width: 600, height: 740 } }); } await p.evaluate(() => window.__game.speed(1)); },
  xclean: async (p) => { await SCENES.clean(p); await p.evaluate(() => { window.__game.raw.view.inspect = [0.6, 4.4, 1.7, 0.8, 42]; }); await p.waitForTimeout(150); },
  xfront: look(skiTo(1, 22, 2, 900), [0.45, 3.1, 1.25, 0.95, 40]), xback: look(skiTo(1, 22, 2, 1250), [2.7, 3.1, 1.3, 0.95, 40]), xface: look(skiTo(1, 22, 1, 1250), [0.42, 1.9, 1.5, 1.3, 30]),
  xside: look(skiTo(1, 215, 2, 1000), [1.57, 3.6, 1.1, 0.9, 40]), xtuck: look(async (p) => { await skiTo(1, 345, 1, 100)(p); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(2500); }, [0.8, 3.2, 1.0, 0.7, 40]),
  xprone: look(stage(1, async (p) => { await until(p, 'setup'); await p.waitForTimeout(1650); }), [-0.7, 3.4, 1.1, 0.35, 40]), xstand: look(stage(2, async (p) => { await until(p, 'setup'); await p.waitForTimeout(1050); }), [-0.8, 3.1, 1.4, 1.05, 40]), xcheer: look(async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipTo', 3, 738); await p.waitForTimeout(3600); }, [0.3, 3.6, 1.3, 1.25, 42]),
  golden: async (p) => lit('golden', SCENES.top)(p), overcast: async (p) => lit('overcast', SCENES.stadium)(p), storm: async (p) => lit('storm', SCENES.climb)(p), night: async (p) => lit('night', SCENES.climb)(p), nightrange: async (p) => lit('night', SCENES.stadium)(p),
  straight: async (p) => { await skiTo(1, 700, 2, 900)(p); await p.evaluate(() => { const r = window.__game.raw; r.race.player.stagesDone = 1; r.view.cut(); }); await p.waitForTimeout(300); }, fence: skiTo(1, 95, 2, 1200), stands: skiTo(3, 5, 2, 900),
  menu: async (p) => { await p.waitForTimeout(1500); },
  setup: async (p) => { await p.locator('[data-a=race]').click(); await p.waitForTimeout(500); },
  settings: async (p) => { await p.locator('[data-a=settings]').click(); await p.waitForTimeout(500); },
  start: async (p) => { await g(p, 'start', { seed: 3 }); await p.waitForTimeout(3000); },
  flat: skiTo(1, 15, 2), climb: skiTo(1, 195, 2), top: skiTo(1, 288, 1),
  tuck: async (p) => { await skiTo(1, 345, 1, 100)(p); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(4200); },
  hairpin: skiTo(1, 440, 1, 1700), stadium: skiTo(1, 612, 2, 900), close: async (p) => { await skiTo(1, 90, 2, 200)(p); await p.keyboard.press('KeyC'); await p.waitForTimeout(900); },
  heli: async (p) => { await skiTo(1, 455, 1, 200)(p); await p.keyboard.press('KeyC'); await p.keyboard.press('KeyC'); await p.waitForTimeout(900); },
  crash: async (p) => { await skiTo(1, 455, 1, 50)(p); await p.evaluate(() => { const a = window.__game.raw.race.player; a.v = 15; }); await p.waitForTimeout(2300); },
  mat: stage(1, async (p) => { await until(p, 'setup'); await p.waitForTimeout(1000); }),
  prone: stage(1, async (p) => { await until(p, 'shoot'); await p.waitForTimeout(5500); }),
  standing: stage(2, async (p) => { await until(p, 'setup'); await p.waitForTimeout(650); }),
  standsight: stage(2, async (p) => { await until(p, 'shoot'); await p.waitForTimeout(5500); }),
  penalty: async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipTo', 1, 695); await p.evaluate(() => { const a = window.__game.raw.race.player; a.stagesDone = 1; a.penaltiesLeft = 2; }); await p.waitForTimeout(4500); },
  side: async (p) => { await skiTo(1, 120, 2, 200)(p); for (let i = 0; i < 3; i++) await p.keyboard.press('KeyC'); await p.waitForTimeout(900); },
  sidedown: async (p) => { await skiTo(1, 360, 1, 200)(p); for (let i = 0; i < 3; i++) await p.keyboard.press('KeyC'); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(1800); },
  miss: stage(1, async (p) => { await p.evaluate(() => { window.__game.auto(null); }); await until(p, 'shoot'); await p.evaluate(() => { const a = window.__game.raw.race.player; a.shoot.aimX = -480; }); await p.keyboard.press('Enter'); await p.waitForTimeout(330); }),
  fifth: stage(2, async (p) => { await p.waitForFunction(() => window.__game.state().player.shots === 4, null, { timeout: 30000, polling: 20 }); await p.evaluate(() => window.__game.auto(null)); await p.waitForTimeout(1900); }),
  clean: stage(2, async (p) => { await until(p, 'shoot'); await p.waitForFunction(() => { const r = window.__game.raw.race; r.player.shoot.down.fill(true); r.player.shoot.shots = 5; r.player.shoot.bolt = 0; return true; }); await p.waitForTimeout(1300); }),
  pass: async (p) => { await skiTo(1, 100, 2, 100)(p); await p.evaluate(() => { const r = window.__game.raw.race, o = r.athletes[12]; r.teleport(o, 0, r.player.s + 4, 3); o.d = 1.6; o.stamina = 0; r.player.d = -1; r.player.v = 9; }); await p.waitForTimeout(1500); },
  replay: async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipTo', 3, 715); await p.waitForFunction(() => window.__game.raw.replay.race, null, { timeout: 20000, polling: 20 }); await p.waitForTimeout(3300); },
  tuner: async (p) => { await skiTo(1, 120, 2, 300)(p); await p.keyboard.press('F4'); await p.locator('.tuner input[type=search]').fill('sway'); await p.waitForTimeout(300); },
  tutorial: async (p) => { await g(p, 'tutorial'); await p.waitForTimeout(1500); },
  finish: async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'skipTo', 3, 725); await p.waitForTimeout(5600); },
  results: async (p) => { await g(p, 'start', { seed: 3 }); await g(p, 'auto', 'patient'); await g(p, 'simulate', 400); await p.waitForTimeout(9500); },
  low: async (p) => { await p.evaluate(() => { const s = window.__game.raw; s.save.quality = 'low'; s.view.setQuality('low'); }); await skiTo(1, 195, 2)(p); },
  high: async (p) => { await p.evaluate(() => { const s = window.__game.raw; s.save.quality = 'high'; s.view.setQuality('high'); }); await skiTo(1, 195, 2)(p); },
};
// The fixed art-review set: node scripts/shots.mjs review
const REVIEW = ['climb', 'stands', 'fence', 'tuck', 'hairpin', 'mat', 'standing', 'xface', 'golden', 'overcast', 'storm', 'night'];
if (process.argv[2] === 'review') process.argv.splice(2, 1, ...REVIEW);
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES);
const size = (process.env.SIZE ?? '1440x900').split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const queue = [...names];
// One page per worker, reused: loading the world is the slow part.
await Promise.all(Array.from({ length: Math.min(3, names.length) }, async () => {
  const p = await b.newPage({ viewport: { width: size[0], height: size[1] } }); let errs = [];
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 600)); }); p.on('pageerror', (e) => errs.push(String(e)));
  if (process.env.MODEL) { await p.route('**/models/models.json', (r) => r.fulfill({ json: { files: ['athlete.glb', 'skate.glb', 'celebrate.glb'] } })); await p.route('**/models/*.glb', (r) => r.fulfill({ contentType: 'model/gltf-binary', body: testModel({ animated: !r.request().url().includes('athlete') }) })); }
  await p.goto(`http://localhost:${process.env.PORT ?? 5199}/`); await p.waitForFunction(() => window.__game?.raw?.race, null, { timeout: 20000 });
  for (let n = queue.shift(); n; n = queue.shift()) {
    try {
      await p.evaluate(() => { const r = window.__game.raw; r.view.mode = 'chase'; r.view.inspect = null; if (r.view.lightName !== 'morning') r.view.setLight('morning'); r.hud.root.style.visibility = ''; if (r.save.quality !== 'medium') { r.save.quality = 'medium'; r.view.setQuality('medium'); } r.toMenu(); });
      await SCENES[n](p); await p.screenshot({ path: `${process.env.OUT ?? 'shots'}/${n}.png` }); await p.keyboard.up('ShiftLeft');
      const s = await g(p, 'state'); console.log(n, JSON.stringify(s.stats), s.player ? `${s.player.phase} s${s.player.s.toFixed(0)} v${s.player.v.toFixed(1)} bpm${s.player.pulse.toFixed(0)}` : '', [...new Set(errs)].slice(0, 3).join(' | ')); errs = [];
    } catch (e) { console.log(n, 'FAILED', String(e).slice(0, 300), errs.slice(0, 3).join(' | ')); errs = []; }
  }
}));
await b.close();
