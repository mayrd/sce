import { defineConfig } from 'vite';
import { workbenchApiPlugin } from './scripts/workbench_api.mjs';

export default defineConfig({
  publicDir: 'assets',
  plugins: [workbenchApiPlugin()],
  server: {
    port: 3000,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rolldownOptions: {
      input: {
        main: './index.html',
      },
    },
  },
});
