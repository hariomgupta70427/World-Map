import react from '@vitejs/plugin-react';
import { readFile, writeFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';

/** Give each build its own offline cache, so an update drops the previous one. */
const stampServiceWorker = (): Plugin => ({
  name: 'stamp-sw',
  apply: 'build',
  async closeBundle() {
    const file = new URL('./dist/sw.js', import.meta.url);
    const source = await readFile(file, 'utf8');
    await writeFile(file, source.replace('__BUILD__', Date.now().toString(36)));
  },
});

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  server: { port: 5173 },
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
});
