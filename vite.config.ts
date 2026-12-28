import process from 'node:process';
import { defineConfig } from 'vite';
import { workbenchApiPlugin } from './scripts/workbench_api.mjs';

const relayTarget = `http://127.0.0.1:${process.env.RELAY_PORT || 8767}`;
const mcpTarget = `http://127.0.0.1:${process.env.MCP_PORT || 8768}`;
const singlePortProxy = {
  '/ws': { target: relayTarget, ws: true },
  '/mcp': { target: mcpTarget },
};

export default defineConfig({
  publicDir: 'assets',
  plugins: [workbenchApiPlugin()],
  server: {
    port: 3000,
    open: false,
    proxy: singlePortProxy,
  },
  preview: {
    proxy: singlePortProxy,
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
