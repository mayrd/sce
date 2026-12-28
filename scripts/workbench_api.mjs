/**
 * Studio Asset Pipeline v4 — Workbench HTTP API Middleware & Server (Node-Only)
 *
 * Exposes live endpoints both during `vite dev` and standalone inside Docker
 * (`WORKBENCH_ENABLED=true`, via `scripts/workbench-server.mjs`):
 *   GET  /api/workbench/status
 *   GET  /api/workbench/catalog
 *   GET  /api/workbench/spec/:category/:faction/:id
 *   PUT  /api/workbench/spec/:category/:faction/:id
 *   POST /api/workbench/rebuild
 *   POST /api/workbench/qa
 *   GET  /api/workbench/qa-image/:filename
 *
 * Zero impact on production Vite builds (`dist/`).
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function safeSegment(seg) {
  return typeof seg === 'string' && /^[a-z0-9_-]+$/i.test(seg);
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 512) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function listSpecs(specsDir, meshesDir, category) {
  const dir = path.join(specsDir, category);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const fac of fs.readdirSync(dir).sort()) {
    const fdir = path.join(dir, fac);
    if (!fs.statSync(fdir).isDirectory()) continue;
    for (const file of fs.readdirSync(fdir).sort()) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -5);
      const spec = JSON.parse(fs.readFileSync(path.join(fdir, file), 'utf8'));
      const glbPath = path.join(meshesDir, fac, `${id}.glb`);
      out.push({
        category,
        faction: fac,
        id,
        target: `${fac}/${id}`,
        key: `${fac}_${id}`,
        sizeClass: spec.sizeClass ?? null,
        hasCustomGlb: fs.existsSync(glbPath),
        spec,
      });
    }
  }
  return out;
}

export function createWorkbenchMiddleware(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.env.WORKBENCH_ROOT || process.cwd());
  const specsDir = path.join(rootDir, 'pipeline', 'specs');
  const matsDir = path.join(rootDir, 'art_src', 'materials');
  const meshesDir = path.join(rootDir, 'art_src', 'meshes');
  const qaDir = path.join(rootDir, 'art_cache', 'qa');
  const v4Manifest = path.join(rootDir, 'assets', 'sprites', 'v4_manifest.json');
  let rebuildInProgress = false;

  return async (req, res, next) => {
    const rawUrl = req.url || '';
    const urlPath = rawUrl.split('?')[0];
    if (!urlPath.startsWith('/api/workbench/')) {
      if (typeof next === 'function') next();
      return;
    }

    try {
      // 0. Status
      if (req.method === 'GET' && urlPath === '/api/workbench/status') {
        res.setHeader('Cache-Control', 'no-store');
        sendJson(res, 200, {
          ok: true,
          enabled: true,
          rebuilding: rebuildInProgress,
        });
        return;
      }

      // 1. Catalog
      if (req.method === 'GET' && urlPath === '/api/workbench/catalog') {
        const manifest = fs.existsSync(v4Manifest)
          ? JSON.parse(fs.readFileSync(v4Manifest, 'utf8'))
          : null;
        const qaPath = path.join(qaDir, 'qa_report.json');
        const qaReport = fs.existsSync(qaPath)
          ? JSON.parse(fs.readFileSync(qaPath, 'utf8'))
          : null;
        const materials = fs.existsSync(matsDir)
          ? fs.readdirSync(matsDir).filter((d) => !d.startsWith('_') && fs.statSync(path.join(matsDir, d)).isDirectory()).sort()
          : [];
        sendJson(res, 200, {
          buildings: listSpecs(specsDir, meshesDir, 'buildings'),
          units: listSpecs(specsDir, meshesDir, 'units'),
          materials,
          manifest,
          qaReport,
        });
        return;
      }

      // 2. Spec GET / PUT
      const specMatch = urlPath.match(/^\/api\/workbench\/spec\/([^/]+)\/([^/]+)\/([^/]+)$/);
      if (specMatch) {
        const [, category, faction, id] = specMatch;
        if (!['buildings', 'units'].includes(category) || !safeSegment(faction) || !safeSegment(id)) {
          sendJson(res, 400, { ok: false, error: 'Invalid spec path' });
          return;
        }
        const filePath = path.join(specsDir, category, faction, `${id}.json`);
        if (!fs.existsSync(filePath)) {
          sendJson(res, 404, { ok: false, error: 'Spec not found' });
          return;
        }
        if (req.method === 'GET') {
          sendJson(res, 200, JSON.parse(fs.readFileSync(filePath, 'utf8')));
          return;
        }
        if (req.method === 'PUT') {
          const raw = await readBody(req);
          const parsed = JSON.parse(raw);
          // Validate through pipeline/schema.py
          const pyCheck = 'import json, sys; from pipeline.schema import validate_spec_by_category; errs = validate_spec_by_category(sys.argv[1], json.loads(sys.argv[2]), sys.argv[3]); print(json.dumps(errs))';
          const { stdout } = await execFileAsync('python3', ['-c', pyCheck, category, JSON.stringify(parsed), `${faction}/${id}`], { cwd: rootDir });
          const errs = JSON.parse(stdout.trim() || '[]');
          if (errs.length > 0) {
            sendJson(res, 400, { ok: false, errors: errs });
            return;
          }
          fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
          sendJson(res, 200, { ok: true, spec: parsed });
          return;
        }
      }

      // 3. Rebuild endpoint (incremental single-asset Blender rebuild + repack + QA)
      if (req.method === 'POST' && urlPath === '/api/workbench/rebuild') {
        if (rebuildInProgress) {
          sendJson(res, 409, { ok: false, error: 'A workbench build or QA job is already running.' });
          return;
        }
        const raw = await readBody(req);
        const body = raw ? JSON.parse(raw) : {};
        const target = body.target;
        const args = [path.join('pipeline', 'cli.py'), 'build'];
        if (typeof target === 'string' && /^[a-z0-9_-]+\/[a-z0-9_-]+$/i.test(target)) {
          args.push(target);
        }
        if (body.force) args.push('--force');
        args.push('--qa');

        rebuildInProgress = true;
        try {
          const t0 = Date.now();
          const { stdout, stderr } = await execFileAsync('python3', args, {
            cwd: rootDir,
            timeout: 10 * 60 * 1000,
            maxBuffer: 8 * 1024 * 1024,
          });
          const qaPath = path.join(qaDir, 'qa_report.json');
          const qa = fs.existsSync(qaPath) ? JSON.parse(fs.readFileSync(qaPath, 'utf8')) : null;
          let summary = null;
          for (const line of stdout.trim().split('\n').reverse()) {
            if (line.startsWith('{"summary"')) {
              try { summary = JSON.parse(line).summary; } catch { /* ignore */ }
              break;
            }
          }
          sendJson(res, 200, {
            ok: true,
            durationMs: summary?.durationMs ?? (Date.now() - t0),
            renderedAssets: summary?.renderedAssets ?? null,
            cacheHits: summary?.cacheHits ?? null,
            cacheBust: Date.now(),
            qa,
            logs: (stdout + (stderr ? '\n' + stderr : '')).slice(-2400),
          });
        } finally {
          rebuildInProgress = false;
        }
        return;
      }

      // 4. QA report runner endpoint
      if (req.method === 'POST' && urlPath === '/api/workbench/qa') {
        if (rebuildInProgress) {
          sendJson(res, 409, { ok: false, error: 'A workbench build or QA job is already running.' });
          return;
        }
        rebuildInProgress = true;
        try {
          const { stdout, stderr } = await execFileAsync('python3', [path.join('pipeline', 'cli.py'), 'qa'], {
            cwd: rootDir,
            timeout: 2 * 60 * 1000,
            maxBuffer: 4 * 1024 * 1024,
          });
          const qaPath = path.join(qaDir, 'qa_report.json');
          const qa = fs.existsSync(qaPath) ? JSON.parse(fs.readFileSync(qaPath, 'utf8')) : null;
          sendJson(res, 200, {
            ok: true,
            qa,
            logs: (stdout + (stderr ? '\n' + stderr : '')).slice(-2400),
          });
        } finally {
          rebuildInProgress = false;
        }
        return;
      }

      // 5. QA image preview server
      const imgMatch = urlPath.match(/^\/api\/workbench\/qa-image\/([a-z0-9_.-]+\.png)$/i);
      if (req.method === 'GET' && imgMatch) {
        const imgPath = path.join(qaDir, imgMatch[1]);
        if (!fs.existsSync(imgPath)) {
          sendJson(res, 404, { ok: false, error: 'QA image not found' });
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(imgPath).pipe(res);
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Unknown workbench API route' });
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };
}

export function isWorkbenchEnabledInEnv(env = process.env, defaultEnabled = false) {
  const raw = env?.WORKBENCH_ENABLED;
  if (typeof raw !== 'string' || raw.trim() === '') return defaultEnabled;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return defaultEnabled;
}

export function createDisabledWorkbenchStatusMiddleware() {
  return (req, res, next) => {
    const rawUrl = req.url || '';
    const urlPath = rawUrl.split('?')[0];
    if (req.method === 'GET' && urlPath === '/api/workbench/status') {
      res.setHeader('Cache-Control', 'no-store');
      sendJson(res, 200, { ok: true, enabled: false });
      return;
    }
    if (typeof next === 'function') next();
  };
}

export function workbenchApiPlugin(options = {}) {
  return {
    name: 'sce-workbench-api',
    configureServer(server) {
      const enabled = options.enabled ?? isWorkbenchEnabledInEnv(process.env, true);
      server.middlewares.use(
        enabled ? createWorkbenchMiddleware(options) : createDisabledWorkbenchStatusMiddleware(),
      );
    },
    configurePreviewServer(server) {
      const enabled = options.enabled ?? isWorkbenchEnabledInEnv(process.env, false);
      server.middlewares.use(
        enabled ? createWorkbenchMiddleware(options) : createDisabledWorkbenchStatusMiddleware(),
      );
    },
  };
}

export async function startWorkbenchServer(options = {}) {
  const host = options.host ?? process.env.WORKBENCH_HOST ?? '127.0.0.1';
  const port = Number(options.port ?? process.env.WORKBENCH_PORT ?? 8769);
  const rootDir = path.resolve(options.rootDir || process.env.WORKBENCH_ROOT || process.cwd());
  const middleware = createWorkbenchMiddleware({ rootDir });

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '').split('?')[0];
    if (req.method === 'GET' && urlPath === '/healthz') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('ok');
      return;
    }
    void middleware(req, res, () => {
      sendJson(res, 404, { ok: false, error: 'Not found' });
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const close = () =>
    new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

  return { server, port: actualPort, rootDir, close };
}
