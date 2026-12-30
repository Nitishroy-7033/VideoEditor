// Measures how many pictures of 1080p the live mixer draws and encodes in a second, with 0, 1 and 3 effects of plugins, in the built desktop app.
// Run: npm run build, then node scripts/test-mixer-speed.mjs. Close other programs first: they take part of the graphics card.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { _electron } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const own = mkdtempSync(join(tmpdir(), 'video-editor-speed-'));
const assets = readdirSync(join(ROOT, 'dist/assets'));
const worker = assets.find((f) => /^mixer\.worker.*\.js$/.test(f));
if (!worker) throw new Error('Run npm run build first');
const code = readFileSync(join(ROOT, 'docs/plugins/starter/effects/tint.frag'), 'utf8');
const key = readFileSync(join(ROOT, 'electron/plugins/green-screen/key.frag'), 'utf8');
const app = await _electron.launch({ executablePath: electronPath, cwd: ROOT, env: { ...process.env, VITE_DEV_SERVER_URL: '', ELECTRON_RUN_AS_NODE: undefined }, args: ['.', `--user-data-dir=${join(own, 'data')}`] });
try {
  const page = await app.firstWindow();
  await page.waitForLoadState('load');
  const found = await page.evaluate(async ({ worker, code, key }) => {
    const base = (id) => ({ id: `t.t/${id}`, name: id, group: 'T', amount: 100, plugin: 't.t', pluginName: 'T', stamp: 1 });
    const v = (k, normal) => ({ key: k, label: k, min: 0, max: 360, normal });
    const things = { effects: [{ ...base('tint'), code, values: [v('warm', 40)] }, { ...base('key'), code: key, values: [v('hue', 135), v('reach', 60), v('edge', 25), v('spill', 70)] }] };
    const measure = (kinds) => new Promise((done) => {
      const w = new Worker(new URL(`assets/${worker}`, document.baseURI), { type: 'module' });
      w.onmessage = ({ data }) => { if (data.is === 'probed') { w.terminate(); done({ fps: data.fps, by: data.by }); } };
      w.postMessage({ do: 'plugins', plugins: [['t.t', things]] });
      w.postMessage({ do: 'probe', effects: kinds.length ? kinds.map((k, i) => ({ id: `${i}`, kind: `t.t/${k}`, amount: 80 })) : undefined });
    });
    const out = {};
    for (const [name, kinds] of [['no effect', []], ['1 effect', ['key']], ['3 effects', ['key', 'tint', 'tint']]]) {
      out[name] = [];
      for (let i = 0; i < 3; i++) out[name].push(await measure(kinds));
    }
    return out;
  }, { worker, code, key });
  for (const [name, all] of Object.entries(found)) console.log(`${name}: ${all.map((r) => r.fps).sort((a, b) => a - b)[1]} a second (${all.map((r) => r.fps).join(', ')}), drawn by the ${all[0].by}`);
} finally { await app.close(); rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
