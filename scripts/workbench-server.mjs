#!/usr/bin/env node
/**
 * SCE — Studio Asset Pipeline v4 Standalone Workbench HTTP Server
 *
 * Launched inside Docker when `WORKBENCH_ENABLED=true` (behind Caddy `/api/workbench/*`).
 * Can also be run directly via: npm run workbench:server
 */

import { startWorkbenchServer } from './workbench_api.mjs';

async function main() {
  const host = process.env.WORKBENCH_HOST ?? '127.0.0.1';
  const port = Number(process.env.WORKBENCH_PORT || 8769);
  const rootDir = process.env.WORKBENCH_ROOT || process.cwd();

  const running = await startWorkbenchServer({ host, port, rootDir });
  console.log(
    `SCE Workbench API listening on http://${host}:${running.port}/api/workbench (root: ${running.rootDir})`,
  );

  const shutdown = () => {
    void running.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main().catch((err) => {
  console.error('[sce-workbench] fatal:', err);
  process.exit(1);
});
