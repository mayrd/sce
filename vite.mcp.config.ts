import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: 'src/mcp/cli.ts',
    outDir: 'dist-mcp',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      output: {
        entryFileNames: 'sce-mcp.mjs',
        format: 'esm',
      },
      external: [/^node:/],
    },
  },
  ssr: {
    noExternal: true,
  },
});
