// Makes mock.html, one file that opens anywhere. Run from the project folder: node .claude/reviews/visual-phase1/design/build.mjs
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
const dir = '.claude/reviews/visual-phase1/design';
const { outputFiles } = await build({ entryPoints: [`${dir}/mock.tsx`], bundle: true, minify: true, write: false, outdir: 'out', format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.woff2': 'dataurl', '.woff': 'dataurl' }, logLevel: 'error' });
const text = (end) => outputFiles.find((f) => f.path.endsWith(end)).text;
writeFileSync(`${dir}/mock.html`, `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Phase 1 mock</title><style>${text('.css')}</style></head><body><div id="root"></div><script>${text('.js').replaceAll('</script', '<\\/script')}</script></body></html>`);
