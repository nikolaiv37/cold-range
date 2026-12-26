import { mkdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RaceSummary } from './balance-worker';
import { hitRate, mean } from './helpers';

/** 200 races with equal attributes, plus 60 races between fixed pacing policies, spread over worker threads. */
const STYLE_RACES = 200, POLICY_RACES = 60;
const all: RaceSummary[] = [];

beforeAll(async () => {
  const out = join(process.cwd(), 'node_modules', '.cache', 'balance');
  mkdirSync(out, { recursive: true });
  await build({ configFile: false, logLevel: 'error', build: { ssr: 'tests/balance-worker.ts', outDir: out, emptyOutDir: false, rollupOptions: { output: { entryFileNames: 'worker.mjs' } } } });
  const jobs = [
    ...Array.from({ length: STYLE_RACES }, (_, i) => ({ kind: 'styles', seed: 1000 + i })),
    ...Array.from({ length: POLICY_RACES }, (_, i) => ({ kind: 'policies', seed: 4000 + i })),
  ];
  const n = Math.max(1, Math.min(6, availableParallelism() - 2));
  await Promise.all(Array.from({ length: n }, (_, w) => new Promise<void>((ok, bad) => {
    const worker = new Worker(join(out, 'worker.mjs'), { workerData: { jobs: jobs.filter((_, i) => i % n === w) } });
    worker.on('message', (m: RaceSummary) => all.push(m)); worker.on('error', bad); worker.on('exit', () => ok());
  })));
}, 300000);

const of = (kind: string, style?: string): RaceSummary['rows'] => all.filter((r) => r.kind === kind).flatMap((r) => r.rows).filter((r) => !style || r.style === style);

describe('balance over 200+ races', () => {
  it('ran every race to the end', () => {
    expect(all.length).toBe(STYLE_RACES + POLICY_RACES);
    expect(all.flatMap((r) => r.rows).every((r) => Number.isFinite(r.time))).toBe(true);
  });
  it('smart pacing beats attacking all the time', () => {
    const smart = mean(of('policies', 'smart').map((r) => r.time)), attack = mean(of('policies', 'attackAlways').map((r) => r.time)), push = mean(of('policies', 'pushAlways').map((r) => r.time));
    console.log('policy times', { smart, push, attack });
    expect(smart).toBeLessThan(attack - 15);
    expect(smart).toBeLessThan(push - 3);
  });
  it('slowing down too much before the range costs places', () => {
    const s = of('policies', 'smart'), c = of('policies', 'crawlToRange');
    console.log('crawl', { time: mean(c.map((r) => r.time)), miss: mean(c.map((r) => r.miss)), rank: mean(c.map((r) => r.rank)) }, 'smart', { miss: mean(s.map((r) => r.miss)), rank: mean(s.map((r) => r.rank)) });
    expect(mean(c.map((r) => r.miss))).toBeLessThan(mean(s.map((r) => r.miss)));
    expect(mean(c.map((r) => r.rank))).toBeGreaterThan(mean(s.map((r) => r.rank)) + 1);
  });
  it('no personality wins more than 35%', () => {
    const wins: Record<string, number> = {};
    for (const r of all) if (r.kind === 'styles') wins[r.rows[0]!.style] = (wins[r.rows[0]!.style] ?? 0) + 1 / STYLE_RACES;
    console.log('win share', wins);
    expect(Math.max(...Object.values(wins))).toBeLessThanOrEqual(0.35);
    expect(Object.keys(wins).length).toBe(5);
  });
  it('finishing times are believable and close', () => {
    const races = all.filter((r) => r.kind === 'styles').map((r) => r.rows.map((x) => x.time));
    const win = mean(races.map((t) => t[0]!)), second = mean(races.map((t) => t[1]! - t[0]!)), tenth = mean(races.map((t) => t[9]! - t[0]!)), last = mean(races.map((t) => t[29]! - t[0]!));
    console.log('times', { win, second, tenth, last, crashesPerRace: mean(of('styles').map((r) => r.crashes)) * 30, misses: mean(of('styles').map((r) => r.miss)) });
    expect(win).toBeGreaterThan(300); expect(win).toBeLessThan(360);
    expect(second).toBeLessThan(6); expect(tenth).toBeLessThan(25); expect(last).toBeLessThan(110);
  });
});

describe('pulse and shooting', () => {
  it('a calm arrival clearly shoots better than an all-out one', () => {
    for (const standing of [false, true]) {
      const calm = hitRate(115, standing, 150, 75, true), hot = hitRate(185, standing, 150, 75, true);
      console.log(standing ? 'standing' : 'prone', { calm, hot });
      expect(calm.rate).toBeGreaterThan(0.9);
      expect(calm.rate - hot.rate).toBeGreaterThan(0.1);
      expect(hot.clean).toBeGreaterThan(0); expect(hot.clean).toBeLessThan(0.45);
    }
  });
});
