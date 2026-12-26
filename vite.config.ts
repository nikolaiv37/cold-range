import { readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { editTuning } from './src/data/tuning-edit';

/** Development server only: lets the tuning panel write its values into src/data/tuning.ts. */
function tuningExport(): Plugin {
  const file = process.env.TUNING_FILE ?? fileURLToPath(new URL('./src/data/tuning.ts', import.meta.url)); let quiet = 0;
  return {
    name: 'tuning-export', apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__tuning', (req, res) => {
        const end = (code: number, text: string): void => { res.statusCode = code; res.end(text); };
        // Only this page may write, not another website open in the same browser.
        if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) { end(403, 'Refused'); return; }
        let body = ''; req.on('data', (d) => { body += d; if (body.length > 1e5) req.destroy(); });
        req.on('end', () => { void (async () => { try { const next = editTuning(await readFile(file, 'utf8'), JSON.parse(body) as Record<string, number>); quiet = Date.now(); await writeFile(file, next); end(200, 'ok'); } catch (e) { end(400, (e as Error).message); } })(); });
      });
    },
    // The panel already applied the values, so a reload would only throw away the race.
    handleHotUpdate(ctx) { if (ctx.file === file && Date.now() - quiet < 2000) return []; return undefined; },
  };
}

/** Tells the game which optional character files are in public/models, so nobody has to edit a list. */
function modelList(): Plugin {
  const dir = fileURLToPath(new URL('./public/models', import.meta.url)), list = (): string => { let f: string[] = []; try { f = readdirSync(dir).filter((x) => /\.(glb|gltf|fbx)$/i.test(x)); } catch { /* folder removed: no optional files */ } return JSON.stringify({ files: f }); };
  return {
    name: 'model-list', configureServer(s) { s.middlewares.use('/models/models.json', (_q, r) => { r.setHeader('content-type', 'application/json'); r.end(list()); }); },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'models/models.json', source: list() }); },
  };
}

export default defineConfig({ base: './', plugins: [tuningExport(), modelList()], build: { target: 'es2022', chunkSizeWarningLimit: 1200 }, test: { include: ['tests/**/*.test.ts'], testTimeout: 120000 } });
