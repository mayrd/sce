# MCP Server — Settlers Couch Edition (SCE)

SCE includes a zero-dependency **Model Context Protocol (MCP)** server (`src/mcp/`, bundled to `dist-mcp/sce-mcp.mjs`) implementing JSON-RPC 2.0 protocol revision **`2025-03-26`** (`serverInfo: { name: "sce-mcp", version: "3.0.0" }`).

AI agents can run **solo headless matches** (skirmish vs AI or Portal Campaign Chapters I–II) or join **live 2–4 player Couch Multiplayer rooms** over `scripts/mp-relay.mjs` using Node 22's built-in `WebSocket` global. Every gameplay action flows through the exact same pure simulation core (`GameLoop` + [CommandExecutor.ts](../src/game/CommandExecutor.ts)) used by the browser client.

By default the server exposes **38 gameplay tools** and **2 resources**. When `WORKBENCH_ENABLED=true` is also set, it adds **8 Studio Asset Workbench tools** and **2 workbench resources** (**46 tools** / **4 resources** total).

---

## 1. Module Architecture (`src/mcp/`)

| Module | Responsibility |
| :--- | :--- |
| [cli.ts](../src/mcp/cli.ts) | CLI entrypoint supporting Streamable HTTP (`--http`, default) and local `--stdio` modes; forwards `WORKBENCH_ENABLED` / `WORKBENCH_URL`. |
| [HttpServer.ts](../src/mcp/HttpServer.ts) | Zero-dep Node `http` server implementing Streamable HTTP (`POST /mcp`, `DELETE /mcp`, `Mcp-Session-Id`, CORS, `GET /` incl. `workbenchEnabled`, `GET /healthz`, optional bearer auth, SSE reply mode, `1 MB` JSON body cap, `15m` request timeout for live Blender rebuilds). |
| [McpProtocol.ts](../src/mcp/McpProtocol.ts) | JSON-RPC 2.0 handler (`initialize`, `notifications/*`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, single & batch payloads). |
| [tools.ts](../src/mcp/tools.ts) | Definitions and dispatcher for all **38 gameplay MCP tools** (`McpContentBlock` supports `text` and `image` blocks). |
| [workbenchTools.ts](../src/mcp/workbenchTools.ts) | Zero-dep proxy layer exposing **8 `workbench_*` tools** and **2 `sce://workbench/*` resources** ONLY when both `MCP_ENABLED` and `WORKBENCH_ENABLED` are truthy. |
| [GameSessionManager.ts](../src/mcp/GameSessionManager.ts) | Lifecycle manager for solo matches (`advance_ticks`) and live Couch MP sessions (`LockstepCoordinator` + `mp-relay.mjs`). |
| [GameStateView.ts](../src/mcp/GameStateView.ts) | Fog-of-War-aware, token-efficient snapshots, ASCII map overview, ranked build-spot finder, production guide, and human-readable building/resource name resolvers. |

Unit and integration tests live in `src/mcp/__tests__/McpServer.test.ts`, `src/mcp/__tests__/CouchMpBridge.test.ts` (live loopback against `mp-relay.mjs`), and `src/mcp/__tests__/WorkbenchMcp.test.ts`.

---

## 2. Build & Run

### Build the Standalone Bundle

```bash
npm run build:mcp   # vite build --config vite.mcp.config.ts -> dist-mcp/sce-mcp.mjs (Node 22 ESM)
```

### Local Streamable HTTP Mode

```bash
npm run mcp:http    # Listens on http://0.0.0.0:8768/mcp
```

- `POST /mcp` (trailing slash `/mcp/` also accepted) — JSON-RPC 2.0 endpoint (returns `application/json`, or `text/event-stream` when `Accept` requests only `text/event-stream`). Notifications return `202`.
- `DELETE /mcp` — closes the session identified by `Mcp-Session-Id`.
- `GET /` (or `/mcp/info`) — JSON service metadata (`service`, `transport`, `endpoint`, `authRequired`, `workbenchEnabled`, `activeMatches`, `activeSessions`).
- `GET /healthz` (or `/mcp/healthz`) — returns `200 ok`.
- `GET /mcp` — returns `405 Method Not Allowed`.

### Local stdio Mode (CLI / IDE MCP Clients)

```bash
npm run mcp:stdio   # Newline-delimited JSON-RPC over stdin/stdout
```

### Docker / Docker Compose (Single-Port `:80`, Opt-In)

In production containers (`Dockerfile` / `docker-compose.yml` / `scripts/docker-entrypoint.sh`), all services share **one exposed port (`:80`, mapped to `SCE_PORT`, default `8766`)**. Both `sce-mcp.mjs` and `workbench-server.mjs` bind strictly to `127.0.0.1` loopback and are **disabled by default** (`MCP_ENABLED=false`, `WORKBENCH_ENABLED=false`). Enable them with:

```bash
# Gameplay MCP only:
MCP_ENABLED=true MCP_TOKEN=your-secret docker compose up -d

# Gameplay MCP + Studio Asset Workbench MCP tools:
MCP_ENABLED=true WORKBENCH_ENABLED=true MCP_TOKEN=your-secret docker compose up -d
```

When enabled in Docker, MCP is reverse-proxied through Caddy on single port `:80` (`flush_interval -1`, `15m` upstream timeout for live Blender rebuilds):
- **Streamable HTTP endpoint:** `http://localhost:8766/mcp` (trailing slash `/mcp/` also accepted)
- **Health check:** `GET http://localhost:8766/mcp/healthz`
- **Service metadata:** `GET http://localhost:8766/mcp/info`

---

## 3. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MCP_ENABLED` | `false` | Set to `true` (`1`, `yes`, `on`) to start `sce-mcp.mjs` inside Docker. |
| `MCP_HOST` | `127.0.0.1` (Docker) / `0.0.0.0` (CLI) | Bind address for the Streamable HTTP server (loopback-only inside Docker behind Caddy `/mcp`). |
| `MCP_PORT` | `8768` | Internal listen port behind Caddy `/mcp` in Docker (not published directly) and default CLI port. |
| `MCP_TOKEN` | *(empty)* | Optional bearer token requiring `Authorization: Bearer <token>` on `/mcp` (timing-safe comparison). |
| `RELAY_URL` | `ws://127.0.0.1:${RELAY_PORT \|\| 8767}` | Internal Couch Multiplayer WebSocket relay URL (`scripts/mp-relay.mjs`). |
| `MCP_MAX_SESSIONS` | `16` | Maximum concurrent matches (`1..128`; oldest session evicted when full). |
| `WORKBENCH_ENABLED` | `false` | When truthy alongside `MCP_ENABLED`, starts `workbench-server.mjs` in Docker and enables the 8 Workbench MCP tools & 2 resources. |
| `WORKBENCH_PORT` | `8769` | Internal listen port for `workbench-server.mjs` behind Caddy `/api/workbench/*` (not published directly). |
| `WORKBENCH_URL` | `http://127.0.0.1:${WORKBENCH_PORT \|\| 8769}` | Override base URL used by `src/mcp/workbenchTools.ts` to reach the Workbench HTTP API. |

---

## 4. Client Configuration Examples

### Streamable HTTP Client

Use `http://localhost:8766/mcp` against the single-port Docker container (or `http://localhost:8768/mcp` when running `npm run mcp:http` locally):

```json
{
  "mcpServers": {
    "sce": {
      "url": "http://localhost:8766/mcp",
      "headers": {
        "Authorization": "Bearer your-secret"
      }
    }
  }
}
```

### Local stdio Client

```json
{
  "mcpServers": {
    "sce": {
      "command": "node",
      "args": ["dist-mcp/sce-mcp.mjs", "--stdio"]
    }
  }
}
```

### Quick HTTP Smoke Check

```bash
curl -sS -X POST http://localhost:8766/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

---

## 5. MCP Resources (2 Default + 2 Opt-In Workbench)

| URI | MIME Type | Description |
| :--- | :--- | :--- |
| `sce://guide/production` | `application/json` | Costs, inputs, outputs, settler requirements, and garrison limits for buildable SCE buildings. |
| `sce://matches` | `application/json` | Snapshot of active solo and live couch multiplayer sessions. |

### Workbench MCP Resources (2, opt-in when `WORKBENCH_ENABLED=true`)

| URI | MIME Type | Description |
| :--- | :--- | :--- |
| `sce://workbench/catalog` | `application/json` | Live Studio Asset Pipeline v4 catalog (buildings, units, materials, and QA summary). |
| `sce://workbench/qa` | `application/json` | Latest automated QA gate metrics and generated review sheet list (`qa_report.json`). |

---

## 6. Gameplay Tool Catalog (38 Tools)

Most gameplay tools accept an optional `gameId` (defaulting to the most recently created/used match).

### Lifecycle & Time (4)

| Tool | Description |
| :--- | :--- |
| `new_match` | Start a solo headless skirmish vs AI (`1..3` opponents) or campaign mission (`c1_beginning` / `c2_neighbor_gate`). Supports `nation`, `mapSize` (`48..96`, default `72`), `seed`, `campaignMissionId`, `opponents`. |
| `list_matches` | List all active solo and live couch multiplayer sessions. |
| `end_match` | Close an active match and disconnect from the relay if multiplayer. |
| `advance_ticks` | Advance a solo match by `ticks` (`1..1000`, default `25`; `2.5` ticks = `1s` game time). Stops early on new alert or victory/defeat by default. |

### Live Couch Multiplayer (5)

| Tool | Description |
| :--- | :--- |
| `create_couch_room` | Create a live 2–4 player room on `mp-relay.mjs` and return its 4-character `roomCode`. |
| `join_couch_room` | Join an existing live couch room by `roomCode` and `nation`. |
| `start_couch_match` | Start a live couch room match (when acting as host player 1). |
| `send_chat` | Send a chat message (max `240` chars) to other players in the room. |
| `send_map_ping` | Send an ally map ping at `(x, y)` with optional `intent` (`look` / `attack` / `defend` / `goods`) and `label`. |

### Observation (7)

| Tool | Description |
| :--- | :--- |
| `get_game_summary` | Compact snapshot: tick, outcome, stockpiles, population, building counts, stalled buildings, alerts, and player standings. |
| `list_buildings` | List buildings with position, HP, progress, status, garrison, and buffers (respects Fog of War for enemies; default limit `150`, max `300`, reports `truncated`). |
| `get_goods_distribution` | Inspect current goods distribution priorities (`1..5`) and target stock caps (`0` = unlimited) with current stock levels. |
| `list_units` | List units and counts by kind (respects Fog of War for enemies). |
| `find_build_spots` | Find and rank valid `(x, y)` placement tiles inside your territory for a building type. |
| `get_map_overview` | Fog-of-War-aware ASCII map (downsampled whole map or `1:1` slice around `centerX`/`centerY`) plus landmarks. |
| `get_production_guide` | Reference guide of buildable buildings with costs, inputs, outputs, settler requirement, and garrison cap. |

### Economy & Building Actions (8)

| Tool | Description |
| :--- | :--- |
| `place_building` | Place a building site at `(x, y)` by readable name (e.g. `Woodcutter`, `Sawmill`, `GuardTower`) or numeric ID. |
| `place_decoration` | Place a faction monument (`small` / `medium` / `grand`) at `(x, y)`. |
| `toggle_pause_building` | Pause or resume a building or in-progress construction site. |
| `demolish_building` | Demolish an owned building (refunds 50% Planks & Stone, releases workers/garrison). |
| `set_work_area` | Relocate the outdoor work-area flag of a Woodcutter, Forester, Stonecutter, Farm, etc. |
| `set_storage_filter` | Allow or block one resource (or `all`) inside a Castle, StorageYard, or Storehouse. |
| `set_goods_priority` | Set distribution priority (`1..5`) for a resource → building rule and/or target stock cap (`0..200`, `0` = unlimited). |
| `gift_resource` | Gift resources to an allied player seat. |

### Units, Specialists & Military (14)

| Tool | Description |
| :--- | :--- |
| `recruit_unit` | Recruit a `swordsman` / `archer` (`bowman` alias) at a completed Castle, or convert a free settler into a `geologist` or missing HQ `scout`. |
| `move_units` | Move one or more commandable units to `(x, y)`. |
| `stop_units` | Stop one or more commandable units immediately. |
| `send_geologist` | Dispatch the HQ Geologist to survey mountain terrain at `(x, y)`. |
| `send_scout` | Dispatch the HQ Scout to explore near border coordinates `(x, y)`. |
| `recall_specialist` | Recall your `geologist` or `scout` back to the Castle. |
| `garrison_tower` | Garrison the nearest free soldier into an owned military building. |
| `ungarrison_tower` | Withdraw one soldier from an owned military building (retains minimum garrison rules). |
| `set_tower_garrison_target` | Set desired swordsmen and bowmen counts for a GuardTower or Fortress. |
| `set_military_doctrine` | Configure `staffingOrder` / `defaultTowerFill`, apply a fill preset across all towers, or recall wounded soldiers to the Castle. |
| `send_tower_soldier_to_castle` | Send a specific garrisoned soldier from a tower back to the Castle. |
| `call_castle_soldier_to_tower` | Call a specific soldier from the Castle to garrison a tower. |
| `promote_castle_soldier` | Promote a stationed Castle soldier (`swordsman` / `bowman`, `fromRank` `0..3`) using Castle warehouse stock. |
| `launch_tower_assault` | Launch a tower-to-tower assault against an enemy military building. |

---

## 7. Workbench MCP Tools (8, opt-in when `WORKBENCH_ENABLED=true`)

Exposed ONLY when both `MCP_ENABLED` and `WORKBENCH_ENABLED` are truthy (`src/mcp/workbenchTools.ts`).

| Tool | Description |
| :--- | :--- |
| `workbench_status` | Check whether the Studio Asset Pipeline v4 Workbench API is reachable and whether a build/QA job is running. |
| `workbench_list_assets` | List v4 buildings, units, painterly materials, and a compact QA summary (optional `category`, `faction`, `includeSpecs`). |
| `workbench_get_spec` | Read the declarative JSON spec for a single building or unit asset (`category`, `faction`, `id`). |
| `workbench_update_spec` | Validate and save a full `spec` or deep-merged `patch`, optionally triggering a live Blender rebuild (`rebuild: true`). |
| `workbench_rebuild_asset` | Run an incremental Blender 4.0 rebuild + pack + QA pass for one `target` (`faction/id`) or all specs. |
| `workbench_run_qa` | Run the automated visual QA gate (`pipeline/cli.py qa`) and return updated `qa_report.json` metrics. |
| `workbench_list_qa_images` | List generated QA review PNG filenames (optional `autoRunQa`). |
| `workbench_get_qa_image` | Fetch a generated QA review PNG image as an MCP **`image`** content block for visual inspection. |

---

## 8. Simulation & Fog-of-War Behavior

- **Strict Fog of War:** `list_buildings`, `list_units`, and `get_map_overview` hide unexplored/shrouded enemy state for the controlled player seat.
- **Deterministic Solo Stepping:** Solo matches advance purely on demand via `advance_ticks` (stopping early when a new alert arrives or the match ends unless disabled with `stopOnAlert: false` / `stopOnOutcome: false`).
- **Live Couch Multiplayer Sync:** Rooms created or joined via `create_couch_room` / `join_couch_room` connect to `mp-relay.mjs` and run on a synchronized lockstep ticker shared with human browser players.
- **Human-Readable Aliases:** `GameStateView.ts` accepts friendly names and aliases (e.g. `watchtower`, `lumberjack`, `quarry`, `ironmine`, `hq`, `warehouse`) for both buildings and resources.
