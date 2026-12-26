// Frame times while skiing: node scripts/fps.mjs [port] [quality]
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] }), p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto(`http://localhost:${process.argv[2] ?? 5199}/`); await p.waitForFunction(() => window.__game?.raw?.race);
for (const s of [30, 195, 620]) console.log(s, await p.evaluate(async ([s, q]) => {
  const g = window.__game; g.raw.save.quality = q; g.raw.view.setQuality(q); g.start({ seed: 3 }); g.skipTo(1, s); await new Promise((r) => setTimeout(r, 2500));
  const t = []; await new Promise((done) => { let last = performance.now(); const f = () => { const n = performance.now(); t.push(n - last); last = n; t.length < 300 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
  t.sort((a, b) => a - b); return `median ${t[150].toFixed(1)} ms, 95% ${t[285].toFixed(1)} ms, resolution ${g.raw.view.stats.res.toFixed(2)}`;
}, [s, process.argv[3] ?? 'medium']));
await b.close();
