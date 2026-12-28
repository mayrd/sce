# MCP Server — Settlers Couch Edition (SCE)

SCE includes a zero-dependency **Model Context Protocol (MCP)** server (`src/mcp/`, bundled to `dist-mcp/sce-mcp.mjs`) implementing JSON-RPC 2.0 protocol revision **`2025-03-26`** (`serverInfo: { name: "sce-mcp", version: "3.0.0" }`).

AI agents can run **solo headless matches** (skirmish vs AI or Portal Campaign Chapters I–II) or join **live 2–4 player Couch Multiplayer rooms** over `scripts/mp-relay.mjs` using Node 22's built-in `WebSocket` global. Every action flows through the exact same pure simulation core (`GameLoop` + [CommandExecutor.ts](../src/game/CommandExecutor.ts)) used by the browser client.

---

## 1. Module Architecture (`src/mcp/`)

| Module | Responsibility |
| :--- | :--- |
| [cli.ts](../src/mcp/cli.ts) | CLI entrypoint supporting Streamable HTTP (`--http`, default) and local `--stdio` modes. |
| [HttpServer.ts](../src/mcp/HttpServer.ts) | Zero-dep Node `http` server implementing Streamable HTTP (`POST /mcp`, `DELETE /mcp`, `Mcp-Session-Id`, CORS, `GET /`, `GET /healthz`, optional bearer auth, SSE reply mode, `1 MB` JSON body cap). |
| [McpProtocol.ts](../src/mcp/McpProtocol.ts) | JSON-RPC 2.0 handler (`initialize`, `notifications/*`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, single & batch payloads). |
| [tools.ts](../src/mcp/tools.ts) | Definitions and dispatcher for all **36 MCP tools**. |
| [GameSessionManager.ts](../src/mcp/GameSessionManager.ts) | Lifecycle manager for solo matches (`advance_ticks`) and live Couch MP sessions (`LockstepCoordinator` + `mp-relay.mjs`). |
| [GameStateView.ts](../src/mcp/GameStateView.ts) | Fog-of-War-aware, token-efficient snapshots, ASCII map overview, ranked build-spot finder, production guide, and human-readable building/resource name resolvers. |

Unit and integration tests live in `src/mcp/__tests__/McpServer.test.ts` and `src/mcp/__tests__/CouchMpBridge.test.ts` (live loopback against `mp-relay.mjs`).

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

- `POST /mcp` — JSON-RPC 2.0 endpoint (returns `application/json`, or `text/event-stream` when `Accept` requests only `text/event-stream`). Notifications return `202`.
- `DELETE /mcp` — closes the session identified by `Mcp-Session-Id`.
- `GET /` — JSON service metadata (`service`, `transport`, `endpoint`, `authRequired`, `activeMatches`, `activeSessions`).
- `GET /healthz` — returns `200 ok`.
- `GET /mcp` — returns `405 Method Not Allowed`.

### Local stdio Mode (CLI / IDE MCP Clients)

```bash
npm run mcp:stdio   # Newline-delimited JSON-RPC over stdin/stdout
```

### Docker / Docker Compose (Opt-In)

In production containers (`Dockerfile` / `docker-compose.yml`), `sce-mcp.mjs` is **disabled by default** (`MCP_ENABLED=false`). Enable it with:

```bash
MCP_ENABLED=true MCP_TOKEN=your-secret docker compose up -d
```

When enabled, it is reachable directly at `http://localhost:8768/mcp` and reverse-proxied through Caddy at `http://localhost:8766/mcp`.

---

## 3. Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MCP_ENABLED` | `false` | Set to `true` (`1`, `yes`, `on`) to start `sce-mcp.mjs` inside Docker. |
| `MCP_HOST` | `0.0.0.0` | Bind address for the Streamable HTTP server. |
| `MCP_PORT` | `8768` | Listen port, Compose host mapping, and Caddy `/mcp` upstream port. |
| `MCP_TOKEN` | *(empty)* | Optional bearer token requiring `Authorization: Bearer <token>` on `/mcp` (timing-safe comparison). |
| `RELAY_URL` | `ws://127.0.0.1:8767` | Couch Multiplayer WebSocket relay URL (`scripts/mp-relay.mjs`). |
| `MCP_MAX_SESSIONS` | `16` | Maximum concurrent matches (`1..128`; oldest session evicted when full). |

---

## 4. Client Configuration Examples

### Streamable HTTP Client

```json
{
  "mcpServers": {
    "sce": {
      "url": "http://localhost:8768/mcp",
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
curl -sS -X POST http://localhost:8768/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

---

## 5. MCP Resources (2)

| URI | MIME Type | Description |
| :--- | :--- | :--- |
| `sce://guide/production` | `application/json` | Costs, inputs, outputs, settler requirements, and garrison limits for buildable SCE buildings. |
| `sce://matches` | `application/json` | Snapshot of active solo and live couch multiplayer sessions. |

---

## 6. Tool Catalog (36 Tools)

Most tools accept an optional `gameId` (defaulting to the most recently created/used match).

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

### Observation (6)

| Tool | Description |
| :--- | :--- |
| `get_game_summary` | Compact snapshot: tick, outcome, stockpiles, population, building counts, stalled buildings, alerts, and player standings. |
| `list_buildings` | List buildings with position, HP, progress, status, garrison, and buffers (respects Fog of War for enemies). |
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

### Units, Specialists & Military (13)

| Tool | Description |
| :--- | :--- |
| `recruit_unit` | Recruit a `swordsman` / `archer` at a Barracks, or convert a free settler into a `geologist` at a Castle. |
| `move_units` | Move one or more commandable units to `(x, y)`. |
| `stop_units` | Stop one or more commandable units immediately. |
| `send_geologist` | Dispatch the HQ Geologist to survey mountain terrain at `(x, y)`. |
| `send_scout` | Dispatch the HQ Scout to explore near border coordinates `(x, y)`. |
| `recall_specialist` | Recall your `geologist` or `scout` back to the Castle. |
| `garrison_tower` | Garrison the nearest free soldier into an owned military building. |
| `ungarrison_tower` | Withdraw one soldier from an owned military building (retains minimum garrison rules). |
| `set_tower_garrison_target` | Set desired swordsmen and bowmen counts for a GuardTower or Fortress. |
| `send_tower_soldier_to_castle` | Send a specific garrisoned soldier from a tower back to the Castle. |
| `call_castle_soldier_to_tower` | Call a specific soldier from the Castle to garrison a tower. |
| `promote_castle_soldier` | Promote a stationed Castle soldier (`swordsman` / `bowman`, `fromRank` `0..3`) using Castle warehouse stock. |
| `launch_tower_assault` | Launch a tower-to-tower assault against an enemy military building. |

---

## 7. Simulation & Fog-of-War Behavior

- **Strict Fog of War:** `list_buildings`, `list_units`, and `get_map_overview` hide unexplored/shrouded enemy state for the controlled player seat.
- **Deterministic Solo Stepping:** Solo matches advance purely on demand via `advance_ticks` (stopping early when a new alert arrives or the match ends unless disabled with `stopOnAlert: false` / `stopOnOutcome: false`).
- **Live Couch Multiplayer Sync:** Rooms created or joined via `create_couch_room` / `join_couch_room` connect to `mp-relay.mjs` and run on a synchronized lockstep ticker shared with human browser players.
- **Human-Readable Aliases:** `GameStateView.ts` accepts friendly names and aliases (e.g. `watchtower`, `lumberjack`, `quarry`, `ironmine`, `hq`, `warehouse`) for both buildings and resources.
