import { copyFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The page inside the installer: `npm run build:setup` writes it to dist-setup/page. It is not part of the app in dist.
export default defineConfig({
  plugins: [react(), {
    name: 'setup-index',
    closeBundle() {
      const page = 'dist-setup/page';
      renameSync(`${page}/setup.html`, `${page}/index.html`);
      copyFileSync('public/logo.svg', `${page}/logo.svg`);
      // The installer speaks English, so it takes only the letters it needs along.
      for (const f of readdirSync(`${page}/assets`)) if (/\.woff2$/.test(f) && !/-latin-(wght|standard)-normal/.test(f)) rmSync(`${page}/assets/${f}`);
    },
  }],
  base: './',
  publicDir: false,
  build: { outDir: 'dist-setup/page', rollupOptions: { input: 'setup.html' } },
});
