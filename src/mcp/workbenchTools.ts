/**
 * SCE MCP — Studio Asset Pipeline v4 Workbench Tools & Resources
 *
 * Zero-dependency proxy layer talking to the local Workbench HTTP API
 * (`/api/workbench/*`). Exposed by the MCP server ONLY when both
 * `MCP_ENABLED` and `WORKBENCH_ENABLED` are truthy.
 */

import type { McpToolDefinition, McpToolResult } from './tools';

const SEGMENT_RE = /^[a-z0-9_-]+$/i;
const TARGET_RE = /^[a-z0-9_-]+\/[a-z0-9_-]+$/i;
const PNG_NAME_RE = /^[a-z0-9_.-]+\.png$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isTruthyEnv(value: string | undefined): boolean {
  return /^(true|1|yes|on)$/i.test((value ?? '').trim());
}

export function resolveWorkbenchUrl(options?: { workbenchUrl?: string }): string {
  const raw =
    options?.workbenchUrl ??
    process.env.WORKBENCH_URL ??
    `http://127.0.0.1:${process.env.WORKBENCH_PORT || 8769}`;
  return raw.replace(/\/+$/, '');
}

export const WORKBENCH_MCP_RESOURCES = [
  {
    uri: 'sce://workbench/catalog',
    name: 'SCE Studio Asset Workbench Catalog',
    description: 'Live Studio Asset Pipeline v4 catalog (buildings, units, materials, and QA summary).',
    mimeType: 'application/json',
  },
  {
    uri: 'sce://workbench/qa',
    name: 'SCE Studio Asset Workbench QA Report',
    description: 'Latest automated QA gate metrics and generated review sheet list (qa_report.json).',
    mimeType: 'application/json',
  },
];

export const WORKBENCH_MCP_TOOLS: ReadonlyArray<McpToolDefinition> = [
  {
    name: 'workbench_status',
    description: 'Check whether the Studio Asset Pipeline v4 Workbench API is reachable and whether a build/QA job is running.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workbench_list_assets',
    description: 'List Studio Asset Pipeline v4 buildings, units, painterly materials, and a compact QA summary.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['all', 'buildings', 'units'], description: 'Filter by category (default: all).' },
        faction: { type: 'string', description: 'Optional faction filter (e.g. romans).' },
        includeSpecs: { type: 'boolean', description: 'Include full declarative JSON specs (default: false).' },
      },
    },
  },
  {
    name: 'workbench_get_spec',
    description: 'Read the declarative JSON spec for a single building or unit asset.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['buildings', 'units'] },
        faction: { type: 'string', description: 'Faction slug (e.g. romans).' },
        id: { type: 'string', description: 'Asset id (e.g. mill, stonecutter, swordsman).' },
      },
      required: ['category', 'faction', 'id'],
    },
  },
  {
    name: 'workbench_update_spec',
    description: 'Validate and save a full `spec` or deep-merged `patch` for a building/unit asset, optionally triggering a live Blender rebuild.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['buildings', 'units'] },
        faction: { type: 'string', description: 'Faction slug (e.g. romans).' },
        id: { type: 'string', description: 'Asset id (e.g. mill, stonecutter, swordsman).' },
        spec: { type: 'object', description: 'Full replacement spec JSON object.' },
        patch: { type: 'object', description: 'Partial object deep-merged onto the existing spec (arrays/primitives replaced).' },
        rebuild: { type: 'boolean', description: 'If true, immediately force-rebuilds the updated target via Blender 4.0.' },
      },
      required: ['category', 'faction', 'id'],
    },
  },
  {
    name: 'workbench_rebuild_asset',
    description: 'Run an incremental Blender 4.0 rebuild + pack + QA pass for one target (e.g. romans/stonecutter) or all specs.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Optional target in faction/id format (e.g. romans/stonecutter).' },
        force: { type: 'boolean', description: 'Ignore SHA-256 render cache for selected target (default: true when target is set).' },
      },
    },
  },
  {
    name: 'workbench_run_qa',
    description: 'Run the automated visual QA gate (`pipeline/cli.py qa`) and return updated qa_report.json metrics.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'workbench_list_qa_images',
    description: 'List generated QA review PNG filenames (before/after sheets, turntables, 10-color grids, scale diorama).',
    inputSchema: {
      type: 'object',
      properties: {
        autoRunQa: { type: 'boolean', description: 'Run QA first if no report exists yet (default: false).' },
      },
    },
  },
  {
    name: 'workbench_get_qa_image',
    description: 'Fetch a generated QA review PNG image as an MCP image content block for visual inspection.',
    inputSchema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: 'PNG filename from workbench_list_qa_images (e.g. scale_diorama_romans.png).' },
      },
      required: ['filename'],
    },
  },
];

const WORKBENCH_TOOL_NAMES = new Set(WORKBENCH_MCP_TOOLS.map((t) => t.name));

export function isWorkbenchTool(name: string): boolean {
  return WORKBENCH_TOOL_NAMES.has(name);
}

function okJson(data: unknown): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

function errJson(message: string): McpToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify({ ok: false, error: message }) }],
    isError: true,
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function deepMergeSafe(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, val] of Object.entries(patch)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`Forbidden property key "${key}" in patch.`);
    }
    if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = deepMergeSafe(out[key] as Record<string, unknown>, val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function validateAssetCoords(args: Record<string, unknown>): { category: 'buildings' | 'units'; faction: string; id: string } {
  const category = String(args.category ?? '');
  const faction = String(args.faction ?? '');
  const id = String(args.id ?? '');
  if (category !== 'buildings' && category !== 'units') {
    throw new Error('category must be "buildings" or "units".');
  }
  if (!SEGMENT_RE.test(faction) || !SEGMENT_RE.test(id)) {
    throw new Error('Invalid faction or id segment.');
  }
  return { category, faction, id };
}

function summarizeQa(qa: unknown): Record<string, unknown> | null {
  if (!isPlainObject(qa)) return null;
  const errors = Array.isArray(qa.errors) ? qa.errors : [];
  const warnings = Array.isArray(qa.warnings) ? qa.warnings : [];
  const shards = Array.isArray(qa.shards) ? qa.shards : [];
  const artifacts = Array.isArray(qa.artifacts) ? qa.artifacts : [];
  return {
    ok: Boolean(qa.ok),
    errorCount: errors.length,
    warningCount: warnings.length,
    shardCount: shards.length,
    artifactCount: artifacts.length,
  };
}

async function fetchJson(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<{ status: number; data: unknown }> {
  const { timeoutMs = 30_000, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { ok: false, error: text || `HTTP ${res.status}` };
  }
  if (!res.ok) {
    const errDetail = isPlainObject(data)
      ? (data.error ?? (data.errors ? JSON.stringify(data.errors) : `HTTP ${res.status}`))
      : `HTTP ${res.status}`;
    throw new Error(`Workbench API ${res.status}: ${String(errDetail)}`);
  }
  return { status: res.status, data };
}

export async function callWorkbenchMcpTool(
  workbenchUrl: string,
  name: string,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  try {
    switch (name) {
      case 'workbench_status': {
        const { data } = await fetchJson(`${workbenchUrl}/api/workbench/status`);
        return okJson({ ...(isPlainObject(data) ? data : {}), workbenchUrl });
      }

      case 'workbench_list_assets': {
        const { data } = await fetchJson(`${workbenchUrl}/api/workbench/catalog`);
        if (!isPlainObject(data)) return errJson('Invalid catalog response.');
        const category = String(args.category ?? 'all');
        const factionFilter = typeof args.faction === 'string' && args.faction.trim()
          ? args.faction.trim().toLowerCase()
          : null;
        const includeSpecs = args.includeSpecs === true;
        const projectList = (raw: unknown): Array<Record<string, unknown>> => {
          if (!Array.isArray(raw)) return [];
          return raw
            .filter((item) => isPlainObject(item) && (!factionFilter || String(item.faction).toLowerCase() === factionFilter))
            .map((item) => {
              const entry = item as Record<string, unknown>;
              if (includeSpecs) return entry;
              const { spec: _omit, ...rest } = entry;
              return rest;
            });
        };
        return okJson({
          ok: true,
          buildings: category === 'units' ? [] : projectList(data.buildings),
          units: category === 'buildings' ? [] : projectList(data.units),
          materials: Array.isArray(data.materials) ? data.materials : [],
          qaSummary: summarizeQa(data.qaReport),
        });
      }

      case 'workbench_get_spec': {
        const { category, faction, id } = validateAssetCoords(args);
        const { data } = await fetchJson(`${workbenchUrl}/api/workbench/spec/${category}/${faction}/${id}`);
        return okJson({ ok: true, category, faction, id, spec: data });
      }

      case 'workbench_update_spec': {
        const { category, faction, id } = validateAssetCoords(args);
        const hasSpec = isPlainObject(args.spec);
        const hasPatch = isPlainObject(args.patch);
        if (!hasSpec && !hasPatch) {
          return errJson('Provide either a "spec" object or a "patch" object.');
        }
        let nextSpec: Record<string, unknown>;
        if (hasSpec) {
          nextSpec = args.spec as Record<string, unknown>;
        } else {
          const { data: current } = await fetchJson(`${workbenchUrl}/api/workbench/spec/${category}/${faction}/${id}`);
          if (!isPlainObject(current)) return errJson('Current spec is not a JSON object.');
          nextSpec = deepMergeSafe(current, args.patch as Record<string, unknown>);
        }
        const { data: saved } = await fetchJson(`${workbenchUrl}/api/workbench/spec/${category}/${faction}/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextSpec),
        });
        if (args.rebuild !== true) {
          return okJson(saved);
        }
        const target = `${faction}/${id}`;
        const { data: reb } = await fetchJson(`${workbenchUrl}/api/workbench/rebuild`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target, force: true }),
          timeoutMs: 12 * 60 * 1000,
        });
        const r = isPlainObject(reb) ? reb : {};
        return okJson({
          ok: true,
          saved,
          rebuild: {
            durationMs: r.durationMs,
            renderedAssets: r.renderedAssets,
            cacheHits: r.cacheHits,
            cacheBust: r.cacheBust,
            qaSummary: summarizeQa(r.qa),
            logs: r.logs,
          },
        });
      }

      case 'workbench_rebuild_asset': {
        const payload: Record<string, unknown> = {};
        if (typeof args.target === 'string' && args.target.trim()) {
          const t = args.target.trim();
          if (!TARGET_RE.test(t)) return errJson('Invalid target format; expected "faction/id".');
          payload.target = t;
          payload.force = args.force !== undefined ? Boolean(args.force) : true;
        } else {
          payload.force = Boolean(args.force);
        }
        const { data } = await fetchJson(`${workbenchUrl}/api/workbench/rebuild`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          timeoutMs: 12 * 60 * 1000,
        });
        const r = isPlainObject(data) ? data : {};
        const qa = isPlainObject(r.qa) ? r.qa : null;
        return okJson({
          ok: Boolean(r.ok),
          durationMs: r.durationMs ?? null,
          renderedAssets: r.renderedAssets ?? null,
          cacheHits: r.cacheHits ?? null,
          cacheBust: r.cacheBust ?? null,
          qaSummary: summarizeQa(qa),
          qaErrors: qa && Array.isArray(qa.errors) ? qa.errors : [],
          qaWarnings: qa && Array.isArray(qa.warnings) ? qa.warnings : [],
          logs: r.logs ?? '',
        });
      }

      case 'workbench_run_qa': {
        const { data } = await fetchJson(`${workbenchUrl}/api/workbench/qa`, {
          method: 'POST',
          timeoutMs: 3 * 60 * 1000,
        });
        return okJson(data);
      }

      case 'workbench_list_qa_images': {
        const { data: cat } = await fetchJson(`${workbenchUrl}/api/workbench/catalog`);
        let qa = isPlainObject(cat) ? cat.qaReport : null;
        if (!qa && args.autoRunQa === true) {
          const { data: qaRes } = await fetchJson(`${workbenchUrl}/api/workbench/qa`, {
            method: 'POST',
            timeoutMs: 3 * 60 * 1000,
          });
          qa = isPlainObject(qaRes) ? qaRes.qa : null;
        }
        const images = isPlainObject(qa) && Array.isArray(qa.artifacts) ? qa.artifacts : [];
        return okJson({ ok: true, images, qaSummary: summarizeQa(qa) });
      }

      case 'workbench_get_qa_image': {
        const filename = String(args.filename ?? '').trim();
        if (!PNG_NAME_RE.test(filename) || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
          return errJson('Invalid QA image filename; expected a plain .png filename.');
        }
        const res = await fetch(`${workbenchUrl}/api/workbench/qa-image/${filename}`, {
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          return errJson(`QA image "${filename}" not available (HTTP ${res.status}).`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ filename, mimeType: 'image/png', bytes: buf.byteLength }),
            },
            {
              type: 'image',
              data: buf.toString('base64'),
              mimeType: 'image/png',
            },
          ],
        };
      }

      default:
        return errJson(`Unknown workbench tool "${name}".`);
    }
  } catch (err) {
    return errJson(err instanceof Error ? err.message : String(err));
  }
}

export async function readWorkbenchResource(
  workbenchUrl: string,
  uri: string,
): Promise<{ uri: string; mimeType: string; text: string } | null> {
  if (uri === 'sce://workbench/catalog') {
    const { data } = await fetchJson(`${workbenchUrl}/api/workbench/catalog`);
    return { uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) };
  }
  if (uri === 'sce://workbench/qa') {
    const { data } = await fetchJson(`${workbenchUrl}/api/workbench/catalog`);
    const qa = isPlainObject(data) ? (data.qaReport ?? null) : null;
    return { uri, mimeType: 'application/json', text: JSON.stringify(qa, null, 2) };
  }
  return null;
}
