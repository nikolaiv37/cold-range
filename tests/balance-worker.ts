import { parentPort, workerData } from 'node:worker_threads';
import { simulate } from './helpers';

export interface RaceSummary { kind: 'styles' | 'policies'; rows: { style: string; time: number; miss: number; pulseless: number; crashes: number; rank: number }[] }
const NAMES = ['smart', 'attackAlways', 'pushAlways', 'crawlToRange'];
const { jobs } = workerData as { jobs: { kind: 'styles' | 'policies'; seed: number }[] };
for (const j of jobs) {
  const policies: Record<number, string> = {};
  if (j.kind === 'policies') for (let i = 0; i < 30; i++) policies[i] = NAMES[(i + j.seed) % 4]!;
  const r = simulate({ seed: j.seed, difficulty: 'normal', equal: 75, policies });
  const rows = r.results().map((x) => {
    const a = r.athletes[x.id]!;
    return { style: r.brains[x.id]!.personality, time: x.time, miss: a.penaltiesTotal, pulseless: a.stamina, crashes: a.crashes, rank: x.rank };
  });
  parentPort!.postMessage({ kind: j.kind, rows } satisfies RaceSummary);
}
