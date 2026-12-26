// Frame times while skiing, one case at a time. Run it with nothing else busy: node scripts/fps.mjs [port] [quality:light:metres ...]
import { chromium } from '@playwright/test';
const cases = process.argv.slice(3).length ? process.argv.slice(3) : ['medium:morning:195', 'medium:morning:30', 'medium:morning:620', 'medium:night:195', 'medium:storm:195', 'low:morning:195', 'high:morning:195'];
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] }), p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto(`http://localhost:${process.argv[2] ?? 5199}/`); await p.waitForFunction(() => window.__game?.raw?.race);
for (const k of cases) { const [q, light, s] = k.split(':'); console.log(k, await p.evaluate(async ([s, q, light]) => {
  const g = window.__game; g.raw.save.quality = q; g.raw.view.setQuality(q); g.raw.view.setLight(light); g.start({ seed: 3 }); g.skipTo(1, s); await new Promise((r) => setTimeout(r, 3000));
  const t = []; await new Promise((done) => { let last = performance.now(); const f = () => { const n = performance.now(); t.push(n - last); last = n; t.length < 240 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
  t.sort((a, b) => a - b); const v = g.raw.view.stats; return `median ${t[120].toFixed(1)} ms, 95% ${t[228].toFixed(1)} ms, resolution ${v.res.toFixed(2)}, ${v.calls} calls, ${Math.round(v.tris / 1000)}k triangles`;
}, [Number(s), q, light])); }
await b.close();
