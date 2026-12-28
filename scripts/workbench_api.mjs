/**
 * Studio Asset Pipeline v4 — Vite Dev Server Middleware (Node-Only)
 *
 * Exposes live local endpoints ONLY during `vite dev` for `?workbench=1`:
 *   GET  /api/workbench/catalog
 *   GET  /api/workbench/spec/:category/:faction/:id
 *   PUT  /api/workbench/spec/:category/:faction/:id
 *   POST /api/workbench/rebuild
 *   GET  /api/workbench/qa-image/:filename
 *
 * Zero impact on production Vite builds (`dist/`).
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT = process.cwd();
const SPECS_DIR = path.join(ROOT, 'pipeline', 'specs');
const MATS_DIR = path.join(ROOT, 'art_src', 'materials');
const MESHES_DIR = path.join(ROOT, 'art_src', 'meshes');
const QA_DIR = path.join(ROOT, 'art_cache', 'qa');
const V4_MANIFEST = path.join(ROOT, 'assets', 'sprites', 'v4_manifest.json');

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

function listSpecs(category) {
  const dir = path.join(SPECS_DIR, category);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const fac of fs.readdirSync(dir).sort()) {
    const fdir = path.join(dir, fac);
    if (!fs.statSync(fdir).isDirectory()) continue;
    for (const file of fs.readdirSync(fdir).sort()) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -5);
      const spec = JSON.parse(fs.readFileSync(path.join(fdir, file), 'utf8'));
      const glbPath = path.join(MESHES_DIR, fac, `${id}.glb`);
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

export function workbenchApiPlugin() {
  return {
    name: 'sce-workbench-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const urlPath = rawUrl.split('?')[0];
        if (!urlPath.startsWith('/api/workbench/')) {
          next();
          return;
        }

        try {
          // 1. Catalog
          if (req.method === 'GET' && urlPath === '/api/workbench/catalog') {
            const manifest = fs.existsSync(V4_MANIFEST)
              ? JSON.parse(fs.readFileSync(V4_MANIFEST, 'utf8'))
              : null;
            const qaPath = path.join(QA_DIR, 'qa_report.json');
            const qaReport = fs.existsSync(qaPath)
              ? JSON.parse(fs.readFileSync(qaPath, 'utf8'))
              : null;
            const materials = fs.existsSync(MATS_DIR)
              ? fs.readdirSync(MATS_DIR).filter((d) => !d.startsWith('_') && fs.statSync(path.join(MATS_DIR, d)).isDirectory()).sort()
              : [];
            sendJson(res, 200, {
              buildings: listSpecs('buildings'),
              units: listSpecs('units'),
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
            const filePath = path.join(SPECS_DIR, category, faction, `${id}.json`);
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
              const pyCheck = `import json, sys; from pipeline.schema import validate_spec_by_category; errs = validate_spec_by_category(sys.argv[1], json.loads(sys.argv[2]), sys.argv[3]); print(json.dumps(errs))`;
              const { stdout } = await execFileAsync('python3', ['-c', pyCheck, category, JSON.stringify(parsed), `${faction}/${id}`], { cwd: ROOT });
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
            const raw = await readBody(req);
            const body = raw ? JSON.parse(raw) : {};
            const target = body.target;
            const args = [path.join('pipeline', 'cli.py'), 'build'];
            if (typeof target === 'string' && /^[a-z0-9_-]+\/[a-z0-9_-]+$/i.test(target)) {
              args.push(target);
            }
            if (body.force) args.push('--force');
            args.push('--qa');

            const t0 = Date.now();
            const { stdout, stderr } = await execFileAsync('python3', args, {
              cwd: ROOT,
              timeout: 10 * 60 * 1000,
              maxBuffer: 8 * 1024 * 1024,
            });
            const qaPath = path.join(QA_DIR, 'qa_report.json');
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
            return;
          }

          // 4. QA image preview server
          const imgMatch = urlPath.match(/^\/api\/workbench\/qa-image\/([a-z0-9_.-]+\.png)$/i);
          if (req.method === 'GET' && imgMatch) {
            const imgPath = path.join(QA_DIR, imgMatch[1]);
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
      });
    },
  };
}
