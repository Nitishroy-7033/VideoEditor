import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The showcase website of OneClick. It is a project of its own, with its own packages.
// Two demos (color and green screen) use the real shader of the app, so the page may read files of ../src.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { port: 5180, strictPort: true, fs: { allow: ['..'] } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
});
