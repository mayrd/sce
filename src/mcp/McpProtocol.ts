/**
 * SCE MCP — Zero-Dependency JSON-RPC 2.0 MCP Protocol Handler
 *
 * Implements MCP Streamable HTTP / stdio protocol revision `2025-03-26`:
 * - initialize, notifications/initialized, ping
 * - tools/list, tools/call
 * - resources/list, resources/read
 * - Single & batch JSON-RPC 2.0 messages
 */

import { GameSessionManager } from './GameSessionManager';
import { buildProductionGuide } from './GameStateView';
import { MCP_TOOLS, callMcpTool } from './tools';
import {
  WORKBENCH_MCP_RESOURCES,
  WORKBENCH_MCP_TOOLS,
  callWorkbenchMcpTool,
  isWorkbenchTool,
  readWorkbenchResource,
  resolveWorkbenchUrl,
} from './workbenchTools';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export interface SceMcpServerOptions {
  workbenchEnabled?: boolean;
  workbenchUrl?: string;
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const RESOURCES = [
  {
    uri: 'sce://guide/production',
    name: 'SCE Production & Building Guide',
    description: 'Costs, inputs, outputs, and requirements for buildable Settlers Couch Edition buildings.',
    mimeType: 'application/json',
  },
  {
    uri: 'sce://matches',
    name: 'Active SCE Matches',
    description: 'Snapshot of active solo and live couch multiplayer sessions.',
    mimeType: 'application/json',
  },
];

function makeError(
  id: string | number | null,
  code: number,
  message: string,
): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export class SceMcpServer {
  public readonly manager: GameSessionManager;
  public readonly workbenchEnabled: boolean;
  public readonly workbenchUrl: string;

  constructor(manager?: GameSessionManager, options?: SceMcpServerOptions) {
    this.manager = manager ?? new GameSessionManager();
    this.workbenchEnabled = options?.workbenchEnabled === true;
    this.workbenchUrl = resolveWorkbenchUrl(options);
  }

  async handleSingle(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return makeError(null, -32600, 'Invalid JSON-RPC request object.');
    }

    const req = raw as JsonRpcRequest;
    const isNotification = req.id === undefined;
    const id = req.id ?? null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return isNotification ? null : makeError(id, -32600, 'Invalid JSON-RPC 2.0 request.');
    }

    const params = req.params && typeof req.params === 'object' ? req.params : {};

    switch (req.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
            },
            serverInfo: {
              name: 'sce-mcp',
              version: '3.0.0',
            },
          },
        };

      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;

      case 'ping':
        return isNotification ? null : { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: this.workbenchEnabled ? [...MCP_TOOLS, ...WORKBENCH_MCP_TOOLS] : MCP_TOOLS,
          },
        };

      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        if (!name) {
          return makeError(id, -32602, 'tools/call requires a string "name" parameter.');
        }
        const args =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {};
        const result =
          this.workbenchEnabled && isWorkbenchTool(name)
            ? await callWorkbenchMcpTool(this.workbenchUrl, name, args)
            : await callMcpTool(this.manager, name, args);
        return { jsonrpc: '2.0', id, result };
      }

      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: this.workbenchEnabled ? [...RESOURCES, ...WORKBENCH_MCP_RESOURCES] : RESOURCES,
          },
        };

      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        if (uri === 'sce://guide/production') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(buildProductionGuide(), null, 2),
                },
              ],
            },
          };
        }
        if (uri === 'sce://matches') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify({ matches: this.manager.listMatches() }, null, 2),
                },
              ],
            },
          };
        }
        if (this.workbenchEnabled) {
          try {
            const wbContent = await readWorkbenchResource(this.workbenchUrl, uri);
            if (wbContent !== null) {
              return {
                jsonrpc: '2.0',
                id,
                result: { contents: [wbContent] },
              };
            }
          } catch (err) {
            return makeError(id, -32603, err instanceof Error ? err.message : String(err));
          }
        }
        return makeError(id, -32602, `Unknown resource URI "${uri}".`);
      }

      default:
        return isNotification ? null : makeError(id, -32601, `Method not found: "${req.method}".`);
    }
  }

  /** Handle either a single JSON-RPC object or a batch array. Returns null when only notifications were received. */
  async handlePayload(payload: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(payload)) {
      if (payload.length === 0) return makeError(null, -32600, 'Empty JSON-RPC batch.');
      const responses: JsonRpcResponse[] = [];
      for (const item of payload) {
        const res = await this.handleSingle(item);
        if (res !== null) responses.push(res);
      }
      return responses.length > 0 ? responses : null;
    }
    return this.handleSingle(payload);
  }

  dispose(): void {
    this.manager.disposeAll();
  }
}
