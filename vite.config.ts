import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative paths so the same build loads from file:// (Electron) and https://localhost (Capacitor).
  base: './',
  // Other checkouts of this project may lie in .claude. A build there must not disturb this one.
  server: { port: 5173, watch: { ignored: ['**/.claude/**', '**/test-results/**'] } },
  worker: { format: 'es' },
  // desk.html is the page of the phone desk. The app gives it to phones in the network (electron/desk.cjs).
  build: { rollupOptions: { input: ['index.html', 'desk.html'] } },
  // These are loaded late. Without this list they would be found late too, and the page would restart during development.
  optimizeDeps: { include: ['@huggingface/transformers', '@mediabunny/flac-encoder', '@mediabunny/mp3-encoder', '@mediapipe/tasks-vision', 'mediabunny'] },
});
