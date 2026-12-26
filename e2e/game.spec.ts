import { expect, test, type Page } from '@playwright/test';
import { installBot } from './bot';
// @ts-expect-error plain script without types
import { testModel } from '../scripts/make-test-model.mjs';

const state = (p: Page): Promise<any> => p.evaluate(() => (window as any).__game.state());
const open = async (p: Page): Promise<string[]> => { const errs: string[] = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); await p.goto('/'); await expect(p.locator('.title')).toBeVisible(); return errs; };

// Three complete races through the real menus, at 12x speed, one per difficulty.
for (const [diff, style] of [['Easy', 'metronome'], ['Normal', 'patient'], ['Hard', 'gambler']] as const)
  test(`full race on ${diff}, results, restart`, async ({ page }) => {
    const errs = await open(page); await page.getByRole('button', { name: 'Race', exact: true }).click(); await page.getByRole('button', { name: diff, exact: true }).click(); await page.getByRole('button', { name: 'Start race' }).click();
    await page.evaluate((s) => { const g = (window as any).__game; g.auto(s); g.speed(12); }, style);
    for (const [phase, lap] of [['ski', 0], ['shoot', 0], ['shoot', 1], ['ski', 2], ['finished', 3]] as const) { await page.waitForFunction(([f, l]) => { const s = (window as any).__game.state().player; return s.phase === f && s.lap === l; }, [phase, lap] as const, { timeout: 60000, polling: 50 }); await page.screenshot({ path: `shots/race-${diff}-${phase}${lap}.png` }); }
    await expect(page.locator('.results')).toBeVisible({ timeout: 20000 }); await expect(page.locator('.results tbody tr')).toHaveCount(30); await expect(page.locator('tr.run')).toHaveCount(0, { timeout: 20000 });
    const s = await state(page); console.log(diff, 'time', s.player.finish.toFixed(1), 'misses', s.player.misses.join('+'), 'rank', await page.locator('.place').textContent()); expect(s.player.finish).toBeGreaterThan(300); expect(s.player.finish).toBeLessThan(480);
    await page.screenshot({ path: `shots/race-${diff}-results.png` }); await page.keyboard.press('Enter'); await expect.poll(async () => (await state(page)).state).toBe('race'); expect((await state(page)).player.phase).toBe('wait'); expect(errs).toEqual([]);
  });

// Input tests do not need pretty pixels: a small Low-quality window keeps the frame rate up.
const light = (p: Page): Promise<void> => p.evaluate(() => { const g = (window as any).__game.raw; g.save.quality = 'low'; g.view.setQuality('low'); });

test('tutorial can be completed with keyboard and mouse', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 }); const errs = await open(page); await light(page); await page.getByRole('button', { name: 'Learn in 60 seconds' }).click(); const t0 = Date.now(); await installBot(page);
  await expect(page.getByText('You are ready')).toBeVisible({ timeout: 80000 }); console.log('tutorial seconds', ((Date.now() - t0) / 1000).toFixed(0)); await page.reload(); await expect(page.getByRole('button', { name: 'Tutorial' })).toBeVisible(); expect(errs).toEqual([]);
});

const inputRun = async (page: Page, s: number, pulse: number): Promise<string[]> => { await page.setViewportSize({ width: 960, height: 600 }); const errs = await open(page); await light(page); await page.evaluate(([s, p]) => { const g = (window as any).__game; g.start({ seed: 9 }); g.skipTo(1, s); g.setPulse(p); }, [s, pulse]); await installBot(page); return errs; };
test('real input: tuck, brake and steer through the hairpin', async ({ page }) => {
  const errs = await inputRun(page, 345, 130); await page.waitForFunction(() => (window as any).__game.state().player.s > 510, null, { timeout: 40000 }); expect((await state(page)).player.crashes).toBe(0); expect(errs).toEqual([]);
});
test('real input: aim, hold breath, wind clicks and shoot', async ({ page }) => {
  const errs = await inputRun(page, 625, 140); await page.waitForFunction(() => (window as any).__game.state().player.misses.length === 1, null, { timeout: 50000 }); const s = await state(page); console.log('bot misses', s.player.misses); expect(s.player.misses[0]).toBeLessThan(5); expect(errs).toEqual([]);
});

test('pause, settings, rebinding and saved settings', async ({ page }) => {
  const errs = await open(page); await page.getByRole('button', { name: 'Settings' }).click(); await page.locator('[data-key=effortUp]').click(); await page.keyboard.press('KeyI'); await expect(page.locator('[data-key=effortUp]')).toHaveText('I'); await page.getByRole('button', { name: 'Light' }).click(); await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/light.png' }); await page.reload(); await expect(page.locator('body')).toHaveClass(/light/);
  await page.evaluate(() => { const g = (window as any).__game; g.start({ seed: 1 }); g.skipTo(1, 20); }); await page.keyboard.press('KeyI'); await expect.poll(async () => (await state(page)).player.effort).toBe(2);
  await page.keyboard.press('Escape'); await expect(page.getByText('Paused')).toBeVisible(); const a = (await state(page)).t; await page.waitForTimeout(300); expect((await state(page)).t).toBe(a);
  await page.waitForTimeout(200); await page.keyboard.press('Escape'); await expect.poll(async () => (await state(page)).t).toBeGreaterThan(a);
  await page.keyboard.press('F3'); await expect(page.locator('.perf')).toContainText('fps'); await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Main menu' }).click(); await expect(page.locator('.title')).toBeVisible(); expect(errs).toEqual([]);
});

test('sound graph runs and produces a signal', async ({ page }) => {
  const errs = await open(page); await page.mouse.click(900, 500);
  const peak = await page.evaluate(async () => { const g = (window as any).__game, au = g.raw.audio; g.start({ seed: 2 }); g.skipTo(1, 200); const an = au.ctx.createAnalyser(); au.master.connect(an); const b = new Float32Array(an.fftSize), out: Record<string, number> = {}; const read = async (ms: number): Promise<number> => { let m = 0; const t = performance.now(); while (performance.now() - t < ms) { await new Promise((r) => setTimeout(r, 15)); an.getFloatTimeDomainData(b); for (const v of b) m = Math.max(m, Math.abs(v)); } return m; }; out.skiing = await read(1000); au.rifle(1); out.rifle = await read(300); au.hit(); au.cheer(1); out.cheer = await read(700); return out; });
  console.log('audio peaks', peak); expect(peak.skiing).toBeGreaterThan(0.02); expect(peak.rifle).toBeGreaterThan(peak.skiing!); expect(errs).toEqual([]);
});

test('tuning panel changes the live game and exports to the file', async ({ page }) => {
  const errs = await open(page); await light(page); await page.evaluate(() => { const g = (window as any).__game; g.start({ seed: 1 }); g.skipTo(1, 20); });
  let sent = ''; await page.route('**/__tuning', async (r) => { sent = r.request().postData() ?? ''; await r.fulfill({ status: 200, body: 'ok' }); });
  await page.keyboard.press('F4'); await page.locator('.tuner input[type=search]').fill('attack'); const box = page.locator('.tune', { hasText: 'attackNoReserve' }).locator('input[type=number]'); await box.fill('400'); await box.press('Enter');
  await page.getByRole('button', { name: 'Export to tuning.ts' }).click(); await expect(page.locator('.tuner')).toContainText('1 saved'); expect(JSON.parse(sent)).toEqual({ 'ski.attackNoReserve': 400 }); expect((await state(page)).state).toBe('race');
  await page.keyboard.press('F4'); await expect(page.locator('.tuner')).toBeHidden(); expect(errs).toEqual([]);
});

test('resuming with Enter does not fire a shot, and any key skips the replay', async ({ page }) => {
  const errs = await open(page); await light(page); await page.evaluate(() => { const g = (window as any).__game; g.start({ seed: 1 }); g.skipToStage(1); }); await page.waitForFunction(() => (window as any).__game.state().player.phase === 'shoot', null, { timeout: 30000 });
  await page.keyboard.press('Escape'); await expect(page.getByText('Paused')).toBeVisible(); await page.keyboard.press('Enter'); await page.waitForTimeout(1500); let s = await state(page); expect(s.state).toBe('race'); expect(s.player.shots).toBe(0);
  await page.evaluate(() => { const g = (window as any).__game; g.start({ seed: 1 }); g.skipTo(3, 725); }); await expect(page.locator('.replay')).toBeVisible({ timeout: 20000 }); await page.waitForTimeout(500); await page.keyboard.press('KeyG'); await expect(page.locator('.results')).toBeVisible(); s = await state(page); expect(s.state).toBe('results'); expect(errs).toEqual([]);
});

// Optional imported character: used when present, harmless when missing or broken.
for (const kind of ['good', 'broken', 'unreadable'] as const) test(`imported character, ${kind} file`, async ({ page }) => {
  await page.route('**/models/models.json', (r) => r.fulfill({ json: { files: ['athlete.glb', 'skate.glb'] } })); await page.route('**/models/*.glb', (r) => r.fulfill({ contentType: 'model/gltf-binary', body: kind === 'unreadable' ? 'not a model' : testModel({ animated: r.request().url().includes('skate'), broken: kind === 'broken' }) }));
  const errs = await open(page), status = (): Promise<string> => page.evaluate(() => (window as any).__game.raw.view.athletes.models.status); await expect.poll(status).toContain(kind === 'good' ? 'clips: skate' : 'using built-in athletes:');
  await page.evaluate(() => { const g = (window as any).__game; g.start({ seed: 1 }); g.skipTo(1, 60); }); await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const w = (window as any).__game.raw, ath = w.view.athletes, M = ath.models, rig = M.rigs?.find((x: any) => x.used); if (!rig) return { drawn: 0, body: ath.bodies[0].geometry.instanceCount, worst: 0 };
    // Contact: both ankles within 2 cm of the ski binding, where the leg can reach it.
    const id = w.race.player.id, me = M.rigs.find((x: any) => x.id === id); me.group.updateMatrixWorld(true); let worst = 0; const m = ath.mats, V = me.group.position.constructor;
    for (const [k, bone] of [['footL', 9], ['footR', 10]] as const) { const p = new V(); me.bones[k].getWorldPosition(p); const i = (id * 11 + bone) * 12, l = 0.46; worst = Math.max(worst, Math.hypot(p.x - m[i + 3] - m[i + 1] * l, p.y - m[i + 7] - m[i + 5] * l, p.z - m[i + 11] - m[i + 9] * l)); }
    return { drawn: M.rigs.filter((x: any) => x.used).length, body: ath.bodies[0].geometry.instanceCount, worst };
  });
  await page.screenshot({ path: `shots/model-${kind}.png` }); if (kind === 'good') { expect(r.drawn).toBeGreaterThan(0); expect(r.worst).toBeLessThan(0.02); } else { expect(r.drawn).toBe(0); expect(r.body).toBeGreaterThan(0); } expect(errs).toEqual([]);
});
