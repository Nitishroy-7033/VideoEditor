import { copyFileSync, renameSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The website that shows the app: `npm run site:build` writes it to dist-site. It is not part of the app in dist.
export default defineConfig({
  plugins: [react(), {
    name: 'site-index',
    // A web server looks for index.html. Of the files in public the website needs only the logo, not the models of the app.
    closeBundle() { renameSync('dist-site/site.html', 'dist-site/index.html'); copyFileSync('public/logo.svg', 'dist-site/logo.svg'); },
  }],
  base: './',
  publicDir: false,
  build: { outDir: 'dist-site', rollupOptions: { input: 'site.html' } },
});
