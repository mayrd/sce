/**
 * SCE MCP — Streamable HTTP Transport Server (zero external dependencies)
 *
 * Implements MCP Streamable HTTP (`POST /mcp`, `DELETE /mcp`, `Mcp-Session-Id`),
 * CORS preflight, optional bearer token auth (`MCP_TOKEN`), and `/healthz`.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { GameSessionManager } from './GameSessionManager';
import { SceMcpServer } from './McpProtocol';
import { isTruthyEnv, resolveWorkbenchUrl } from './workbenchTools';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

export interface McpHttpServerOptions {
  host?: string;
  port?: number;
  authToken?: string;
  relayUrl?: string;
  maxSessions?: number;
  workbenchEnabled?: boolean;
  workbenchUrl?: string;
}

export interface RunningMcpHttpServer {
  server: http.Server;
  mcpServer: SceMcpServer;
  port: number;
  close: () => Promise<void>;
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id, Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        reject(new Error('EMPTY_BODY'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorized(req: http.IncomingMessage, authToken?: string): boolean {
  if (!authToken) return true;
  const header = req.headers.authorization;
  if (!header) return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const provided = Buffer.from(match[1], 'utf8');
  const expected = Buffer.from(authToken, 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

function isInitializeRequest(payload: unknown): boolean {
  if (Array.isArray(payload)) {
    return payload.some((item) => isInitializeRequest(item));
  }
  return Boolean(
    payload &&
      typeof payload === 'object' &&
      (payload as { method?: unknown }).method === 'initialize',
  );
}

export function startMcpHttpServer(options: McpHttpServerOptions = {}): Promise<RunningMcpHttpServer> {
  const host = options.host ?? process.env.MCP_HOST ?? '0.0.0.0';
  const port = options.port ?? Number(process.env.MCP_PORT || 8768);
  const authToken = (options.authToken ?? process.env.MCP_TOKEN ?? '').trim() || undefined;
  const workbenchEnabled = options.workbenchEnabled ?? isTruthyEnv(process.env.WORKBENCH_ENABLED);
  const workbenchUrl = resolveWorkbenchUrl(options);
  const manager = new GameSessionManager({
    relayUrl: options.relayUrl,
    maxSessions: options.maxSessions,
  });
  const mcpServer = new SceMcpServer(manager, { workbenchEnabled, workbenchUrl });
  const activeSessions = new Set<string>();

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = reqUrl.pathname;

    setCorsHeaders(res);

    if (req.method === 'GET' && (pathname === '/healthz' || pathname === '/mcp/healthz')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }

    if (req.method === 'GET' && (pathname === '/' || pathname === '/mcp/info')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          service: 'sce-mcp',
          transport: 'streamable-http',
          endpoint: '/mcp',
          authRequired: Boolean(authToken),
          workbenchEnabled,
          activeMatches: manager.getActiveCount(),
          activeSessions: activeSessions.size,
        }),
      );
      return;
    }

    if (pathname !== '/mcp' && pathname !== '/mcp/') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (!isAuthorized(req, authToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized: invalid or missing bearer token.' }));
      return;
    }

    if (req.method === 'GET') {
      res.writeHead(405, {
        Allow: 'POST, DELETE, OPTIONS',
        'Content-Type': 'application/json',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed: use POST /mcp for Streamable HTTP.' }));
      return;
    }

    if (req.method === 'DELETE') {
      const sid = String(req.headers['mcp-session-id'] ?? '').trim();
      if (sid) activeSessions.delete(sid);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ closed: true }));
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST, DELETE, OPTIONS' });
      res.end();
      return;
    }

    let payload: unknown;
    try {
      payload = await readJsonBody(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'PAYLOAD_TOO_LARGE') {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload too large' } }));
        return;
      }
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } }));
      return;
    }

    const incomingSessionId = String(req.headers['mcp-session-id'] ?? '').trim();
    if (incomingSessionId && activeSessions.has(incomingSessionId)) {
      res.setHeader('Mcp-Session-Id', incomingSessionId);
    } else if (isInitializeRequest(payload)) {
      const newSessionId = crypto.randomUUID();
      activeSessions.add(newSessionId);
      res.setHeader('Mcp-Session-Id', newSessionId);
    }

    const response = await mcpServer.handlePayload(payload);
    if (response === null) {
      res.writeHead(202);
      res.end();
      return;
    }

    const accept = String(req.headers.accept ?? '');
    const prefersOnlySse = accept.includes('text/event-stream') && !accept.includes('application/json');
    const serialized = JSON.stringify(response);

    if (prefersOnlySse) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(`event: message\ndata: ${serialized}\n\n`);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(serialized);
  });

  server.requestTimeout = 15 * 60 * 1000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const addr = server.address() as AddressInfo;
      resolve({
        server,
        mcpServer,
        port: addr.port,
        close: () =>
          new Promise<void>((resClose, rejClose) => {
            mcpServer.dispose();
            server.close((err) => (err ? rejClose(err) : resClose()));
          }),
      });
    });
  });
}
