#!/usr/bin/env node
/**
 * SCE — Settlers Couch Edition MCP Server CLI Entrypoint
 *
 * Modes:
 * - Default / `--http`: Streamable HTTP server on MCP_HOST:MCP_PORT (default 0.0.0.0:8768)
 *   - Endpoint: POST http://<host>:8768/mcp
 *   - Health:   GET  http://<host>:8768/healthz
 *   - Optional bearer auth via MCP_TOKEN env var
 * - `--stdio`: Newline-delimited JSON-RPC over stdin/stdout for local CLI/IDE MCP clients
 */

import readline from 'node:readline';
import { startMcpHttpServer } from './HttpServer';
import { SceMcpServer } from './McpProtocol';
import { isTruthyEnv, resolveWorkbenchUrl } from './workbenchTools';

function runStdioMode(workbenchEnabled: boolean, workbenchUrl: string): void {
  const mcpServer = new SceMcpServer(undefined, { workbenchEnabled, workbenchUrl });
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  const shutdown = (): void => {
    mcpServer.dispose();
    rl.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let payload: unknown;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`,
      );
      return;
    }
    void mcpServer
      .handlePayload(payload)
      .then((res) => {
        if (res !== null) {
          process.stdout.write(`${JSON.stringify(res)}\n`);
        }
      })
      .catch((err) => {
        process.stderr.write(`[sce-mcp] error: ${err instanceof Error ? err.message : String(err)}\n`);
      });
  });

  rl.on('close', () => {
    mcpServer.dispose();
  });
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const workbenchEnabled = isTruthyEnv(process.env.WORKBENCH_ENABLED);
  const workbenchUrl = resolveWorkbenchUrl();

  if (args.has('--stdio')) {
    runStdioMode(workbenchEnabled, workbenchUrl);
    return;
  }

  const host = process.env.MCP_HOST ?? '0.0.0.0';
  const port = Number(process.env.MCP_PORT || 8768);
  const authToken = process.env.MCP_TOKEN;
  const relayUrl = process.env.RELAY_URL ?? `ws://127.0.0.1:${process.env.RELAY_PORT || 8767}`;
  const maxSessions = process.env.MCP_MAX_SESSIONS ? Number(process.env.MCP_MAX_SESSIONS) : undefined;

  const running = await startMcpHttpServer({
    host,
    port,
    authToken,
    relayUrl,
    maxSessions,
    workbenchEnabled,
    workbenchUrl,
  });
  console.log(
    `SCE MCP server listening on http://${host}:${running.port}/mcp (relay: ${relayUrl}, auth: ${authToken ? 'enabled' : 'disabled'}, workbench: ${workbenchEnabled ? `enabled (${workbenchUrl})` : 'disabled'})`,
  );

  const shutdown = (): void => {
    void running.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main().catch((err) => {
  console.error('[sce-mcp] fatal:', err);
  process.exit(1);
});
