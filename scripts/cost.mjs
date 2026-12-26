// Lists what costs triangles at one place on the lap: node scripts/cost.mjs [metres] [quality]
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] }), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:5199/'); await p.waitForFunction(() => window.__game?.raw?.race);
for (const s of (process.argv[2] ?? '195,288,440').split(',').map(Number)) {
  console.log(s, await p.evaluate(async ([s, q]) => {
    const g = window.__game; g.raw.save.quality = q; g.raw.view.setQuality(q); g.start({ seed: 3 }); g.skipTo(1, s); await new Promise((r) => setTimeout(r, 900)); const v = g.raw.view, out = {};
    v.scene.traverseVisible((o) => { if (!o.geometry) return; const G = o.geometry, n = ((G.index?.count ?? G.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : G.isInstancedBufferGeometry ? G.instanceCount : 1); const k = `${o.type}:${Math.round((G.index?.count ?? G.attributes.position.count) / 3)}${o.castShadow ? ' +shadow' : ''}`; out[k] = (out[k] ?? 0) + n; });
    return JSON.stringify({ total: v.stats, top: Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 14) });
  }, [s, process.argv[3] ?? 'medium']));
}
await b.close();
