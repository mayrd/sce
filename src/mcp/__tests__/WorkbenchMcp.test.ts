import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { startMcpHttpServer, type RunningMcpHttpServer } from '../HttpServer';
import { MCP_PROTOCOL_VERSION, SceMcpServer } from '../McpProtocol';
import { WORKBENCH_MCP_TOOLS, isTruthyEnv } from '../workbenchTools';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2m0AAAAASUVORK5CYII=',
  'base64',
);

interface MockWorkbench {
  url: string;
  lastRebuildBody: Record<string, unknown> | null;
  specs: Record<string, Record<string, unknown>>;
  close: () => Promise<void>;
}

function startMockWorkbench(): Promise<MockWorkbench> {
  const specs: Record<string, Record<string, unknown>> = {
    'buildings/romans/mill': {
      faction: 'romans',
      id: 'mill',
      sizeClass: 'medium',
      params: { wallHeight: 0.9, roofHeight: 0.35 },
      tags: ['food'],
    },
    'units/romans/swordsman': {
      faction: 'romans',
      id: 'swordsman',
      role: 'swordsman',
      proportions: { heightScale: 1.0 },
    },
  };
  let qaReport: Record<string, unknown> | null = {
    ok: true,
    errors: [],
    warnings: ['soft border'],
    shards: [{ name: 'buildings_romans_v4_0_atlas', bytes: 800000, w: 1932, h: 1988, frames: 53 }],
    artifacts: ['scale_diorama_romans.png', 'before_after_buildings.png'],
  };
  const mock: MockWorkbench = {
    url: '',
    lastRebuildBody: null,
    specs,
    close: async () => undefined,
  };

  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const urlPath = rawUrl.split('?')[0];
    const sendJson = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    const readJson = (): Promise<Record<string, unknown>> =>
      new Promise((resolve) => {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {}));
      });

    if (req.method === 'GET' && urlPath === '/api/workbench/status') {
      sendJson(200, { ok: true, enabled: true, rebuilding: false });
      return;
    }

    if (req.method === 'GET' && urlPath === '/api/workbench/catalog') {
      sendJson(200, {
        buildings: [
          {
            category: 'buildings',
            faction: 'romans',
            id: 'mill',
            target: 'romans/mill',
            key: 'romans_mill',
            sizeClass: 'medium',
            hasCustomGlb: false,
            spec: specs['buildings/romans/mill'],
          },
        ],
        units: [
          {
            category: 'units',
            faction: 'romans',
            id: 'swordsman',
            target: 'romans/swordsman',
            key: 'romans_swordsman',
            sizeClass: null,
            hasCustomGlb: false,
            spec: specs['units/romans/swordsman'],
          },
        ],
        materials: ['roman_plaster_warm', 'roman_terracotta_roof'],
        qaReport,
      });
      return;
    }

    const specMatch = urlPath.match(/^\/api\/workbench\/spec\/([^/]+)\/([^/]+)\/([^/]+)$/);
    if (specMatch) {
      const k = `${specMatch[1]}/${specMatch[2]}/${specMatch[3]}`;
      if (!specs[k]) {
        sendJson(404, { ok: false, error: 'Spec not found' });
        return;
      }
      if (req.method === 'GET') {
        sendJson(200, specs[k]);
        return;
      }
      if (req.method === 'PUT') {
        void readJson().then((body) => {
          specs[k] = body;
          sendJson(200, { ok: true, spec: body });
        });
        return;
      }
    }

    if (req.method === 'POST' && urlPath === '/api/workbench/rebuild') {
      void readJson().then((body) => {
        mock.lastRebuildBody = body;
        sendJson(200, {
          ok: true,
          durationMs: 1234,
          renderedAssets: 1,
          cacheHits: 9,
          cacheBust: 999999,
          qa: qaReport,
          logs: 'mock rebuild complete',
        });
      });
      return;
    }

    if (req.method === 'POST' && urlPath === '/api/workbench/qa') {
      qaReport = {
        ok: true,
        errors: [],
        warnings: [],
        shards: [{ name: 'buildings_romans_v4_0_atlas', bytes: 800000, w: 1932, h: 1988, frames: 53 }],
        artifacts: ['scale_diorama_romans.png'],
      };
      sendJson(200, { ok: true, qa: qaReport, logs: 'mock qa complete' });
      return;
    }

    const imgMatch = urlPath.match(/^\/api\/workbench\/qa-image\/([a-z0-9_.-]+\.png)$/i);
    if (req.method === 'GET' && imgMatch) {
      if (imgMatch[1] !== 'scale_diorama_romans.png') {
        sendJson(404, { ok: false, error: 'Not found' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(TINY_PNG);
      return;
    }

    sendJson(404, { ok: false, error: 'Unknown route' });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      mock.url = `http://127.0.0.1:${addr.port}`;
      mock.close = () => new Promise<void>((r) => server.close(() => r()));
      resolve(mock);
    });
  });
}

function parseJsonResult(res: { error?: unknown; result?: unknown }): Record<string, unknown> {
  expect(res.error).toBeUndefined();
  const r = res.result as { content: Array<{ type: string; text?: string }>; isError?: boolean };
  expect(r.isError).not.toBe(true);
  return JSON.parse(r.content[0].text ?? '{}') as Record<string, unknown>;
}

describe('Studio Asset Workbench MCP Integration', () => {
  test('isTruthyEnv parses expected truthy and falsy values', () => {
    for (const v of ['true', 'TRUE', '1', 'yes', 'YES', 'on', '  On  ']) {
      expect(isTruthyEnv(v)).toBe(true);
    }
    for (const v of ['false', 'FALSE', '0', 'no', 'off', '', '   ', undefined]) {
      expect(isTruthyEnv(v)).toBe(false);
    }
  });

  test('hides and blocks workbench tools and resources when workbenchEnabled is false', async () => {
    const server = new SceMcpServer();
    let httpSrv: RunningMcpHttpServer | null = null;
    try {
      expect(server.workbenchEnabled).toBe(false);
      const toolsRes = await server.handleSingle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      const toolNames = (toolsRes?.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
      expect(toolNames.some((n) => n.startsWith('workbench_'))).toBe(false);

      const resList = await server.handleSingle({ jsonrpc: '2.0', id: 2, method: 'resources/list' });
      const uris = (resList?.result as { resources: Array<{ uri: string }> }).resources.map((r) => r.uri);
      expect(uris.some((u) => u.startsWith('sce://workbench/'))).toBe(false);

      const callRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'workbench_status', arguments: {} },
      });
      expect((callRes?.result as { isError?: boolean }).isError).toBe(true);

      const readRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 4,
        method: 'resources/read',
        params: { uri: 'sce://workbench/catalog' },
      });
      expect(readRes?.error?.code).toBe(-32602);

      httpSrv = await startMcpHttpServer({ host: '127.0.0.1', port: 0, workbenchEnabled: false });
      const info = (await (await fetch(`http://127.0.0.1:${httpSrv.port}/`)).json()) as { workbenchEnabled: boolean };
      expect(info.workbenchEnabled).toBe(false);
    } finally {
      server.dispose();
      await httpSrv?.close();
    }
  });

  test('exposes and executes all 8 workbench tools and 2 resources when enabled', async () => {
    const mock = await startMockWorkbench();
    const server = new SceMcpServer(undefined, { workbenchEnabled: true, workbenchUrl: mock.url });
    try {
      const toolsRes = await server.handleSingle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      const toolNames = (toolsRes?.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
      for (const def of WORKBENCH_MCP_TOOLS) {
        expect(toolNames).toContain(def.name);
      }

      const resList = await server.handleSingle({ jsonrpc: '2.0', id: 2, method: 'resources/list' });
      const uris = (resList?.result as { resources: Array<{ uri: string }> }).resources.map((r) => r.uri);
      expect(uris).toEqual(expect.arrayContaining(['sce://workbench/catalog', 'sce://workbench/qa']));

      const st = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'workbench_status', arguments: {} },
      }))!);
      expect(st).toMatchObject({ ok: true, enabled: true, rebuilding: false });

      const listed = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'workbench_list_assets', arguments: { category: 'buildings', faction: 'romans' } },
      }))!);
      expect((listed.buildings as Array<Record<string, unknown>>)).toHaveLength(1);
      expect((listed.buildings as Array<Record<string, unknown>>)[0].spec).toBeUndefined();
      expect((listed.units as unknown[])).toHaveLength(0);

      const listedWithSpecs = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'workbench_list_assets', arguments: { includeSpecs: true } },
      }))!);
      expect((listedWithSpecs.buildings as Array<Record<string, unknown>>)[0].spec).toBeDefined();

      const got = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'workbench_get_spec', arguments: { category: 'buildings', faction: 'romans', id: 'mill' } },
      }))!);
      expect((got.spec as { id: string }).id).toBe('mill');

      // Deep patch merge + rebuild: true (replaces array, preserves sibling keys)
      const updated = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'workbench_update_spec',
          arguments: {
            category: 'buildings',
            faction: 'romans',
            id: 'mill',
            patch: { params: { wallHeight: 1.15 }, tags: ['grain', 'wind'] },
            rebuild: true,
          },
        },
      }))!);
      expect(updated.ok).toBe(true);
      expect(mock.specs['buildings/romans/mill']).toMatchObject({
        params: { wallHeight: 1.15, roofHeight: 0.35 },
        tags: ['grain', 'wind'],
      });
      expect(mock.lastRebuildBody).toEqual({ target: 'romans/mill', force: true });

      // Reject prototype pollution keys in patch
      const protoRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'workbench_update_spec',
          arguments: {
            category: 'buildings',
            faction: 'romans',
            id: 'mill',
            patch: JSON.parse('{"__proto__":{"polluted":true}}'),
          },
        },
      });
      expect((protoRes?.result as { isError?: boolean }).isError).toBe(true);

      const rebuilt = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'workbench_rebuild_asset', arguments: { target: 'romans/mill' } },
      }))!);
      expect(rebuilt).toMatchObject({ ok: true, renderedAssets: 1, cacheHits: 9 });

      const qa = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'workbench_run_qa', arguments: {} },
      }))!);
      expect((qa.qa as { ok: boolean }).ok).toBe(true);

      const imgs = parseJsonResult((await server.handleSingle({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: { name: 'workbench_list_qa_images', arguments: {} },
      }))!);
      expect(imgs.images).toContain('scale_diorama_romans.png');

      // Valid PNG returned as MCP image content block
      const imgRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'workbench_get_qa_image', arguments: { filename: 'scale_diorama_romans.png' } },
      });
      const content = (imgRes?.result as { content: Array<{ type: string; data?: string; mimeType?: string }> }).content;
      expect(content[1]).toEqual({
        type: 'image',
        data: TINY_PNG.toString('base64'),
        mimeType: 'image/png',
      });

      // Path traversal rejected
      const badImg = await server.handleSingle({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'workbench_get_qa_image', arguments: { filename: '../secret.png' } },
      });
      expect((badImg?.result as { isError?: boolean }).isError).toBe(true);

      // Resources read
      const catRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 14,
        method: 'resources/read',
        params: { uri: 'sce://workbench/catalog' },
      });
      const catText = (catRes?.result as { contents: Array<{ text: string }> }).contents[0].text;
      expect(JSON.parse(catText).materials).toContain('roman_plaster_warm');

      const qaRes = await server.handleSingle({
        jsonrpc: '2.0',
        id: 15,
        method: 'resources/read',
        params: { uri: 'sce://workbench/qa' },
      });
      const qaText = (qaRes?.result as { contents: Array<{ text: string }> }).contents[0].text;
      expect(JSON.parse(qaText).ok).toBe(true);
    } finally {
      server.dispose();
      await mock.close();
    }
  });

  test('Streamable HTTP loopback exposes workbench tools and image blocks when enabled', async () => {
    const mock = await startMockWorkbench();
    const httpSrv = await startMcpHttpServer({
      host: '127.0.0.1',
      port: 0,
      workbenchEnabled: true,
      workbenchUrl: mock.url,
    });
    try {
      const base = `http://127.0.0.1:${httpSrv.port}`;
      const info = (await (await fetch(`${base}/`)).json()) as { workbenchEnabled: boolean };
      expect(info.workbenchEnabled).toBe(true);

      const initRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'jest', version: '1.0' } },
        }),
      });
      const sid = initRes.headers.get('mcp-session-id');
      expect(sid).toBeTruthy();

      const listRes = (await (
        await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid! },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        })
      ).json()) as { result: { tools: Array<{ name: string }> } };
      expect(listRes.result.tools.map((t) => t.name)).toContain('workbench_get_qa_image');

      const imgRes = (await (
        await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid! },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'workbench_get_qa_image', arguments: { filename: 'scale_diorama_romans.png' } },
          }),
        })
      ).json()) as { result: { content: Array<{ type: string; mimeType?: string; data?: string }> } };
      expect(imgRes.result.content[1].type).toBe('image');
      expect(imgRes.result.content[1].mimeType).toBe('image/png');
      expect(imgRes.result.content[1].data).toBe(TINY_PNG.toString('base64'));
    } finally {
      await httpSrv.close();
      await mock.close();
    }
  });
});
