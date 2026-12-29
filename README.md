<p align="center">
  <img src="assets/ui/logo-1024.png" alt="Settlers Couch Edition (SCE)" width="180" />
</p>

# Settlers Couch Edition (SCE)

Open-source, browser-native isometric strategy game inspired by *The Settlers IV* — built with **TypeScript 6, PixiJS 8 (2D WebGL2 Isometric), Preact 11, and Vite 8**. Designed for comfortable one-handed portrait play on phones and tablets as well as desktop browsers, featuring solo skirmishes, a *Settlers II*-style portal campaign, 2–4 player couch multiplayer, a zero-dependency **MCP server** for AI agents, and **zero original game files required**.

---

## Features

- **Solo, Campaign & 2–4 Player Couch Multiplayer:**
  - Play **Solo vs 1–3 AI** (`Easy`, `Normal`, `Hard`) on **`128` / `160` (default) / `208`** maps, progress through the **Ancient Portal Gate** campaign (Chapters I & II), or host a **Couch Room** with a 4-letter room code and scannable QR code (`?room=CODE` deep-link).
  - Supports **Co-op vs AI** and **PvP / FFA** with team alliances, shared allied Fog of War, tactical map pings, quick couch chat, reconnect snapshots, and deterministic lockstep sync over `/ws`.
- **6 Playable Tribes & 10 Player Colors:**
  - **Romans**, **Vikings**, **Incas**, **Egyptians**, **Ottomans**, and **Greeks** — each with bespoke `@2x` painterly building and unit atlases, heraldic emblems, border stones (*Grenzsteine*), monuments (*Zierobjekte*), and composed `.ogg` soundtracks.
  - **10 independent player colors** tint unit tunics (via `_tunic` mask atlases), grounded front building flags, border stones, and minimap markers. See [docs/TRIBES.md](docs/TRIBES.md).
- **Handcrafted Medieval Timber & Brass UI:**
  - Warm carved walnut panels, burnished brass trims, serif display typography, custom audio sliders, inline SVG emblems/icons, and a full-bleed hand-painted castle backdrop (`assets/ui/splash.png`).
  - Portrait-first `390×844` layout with safe-area insets, 44px+ touch targets, mobile Fullscreen / Wake Lock / background Web Worker heartbeat, and an in-game **Debug Dump & GitHub Issue Reporter** inside the Pause menu.
- **Authentic Living Economy (*Wuselfaktor*):**
  - **Gradual Residence Settler Spawning (*Wohnhaus*):** Completed Residences raise housing capacity immediately (`Castle = 28`, `Small = +10`, `Medium = +30`, `Large = +100`) and spawn free Settlers one-by-one from faction doorways.
  - **Real Forestry, Shrinking Stone & Gold Refining:** Woodcutters fell trees into stumps freeing buildable land; Foresters replant saplings; Stonecutters quarry finite boulders; Gold Mines extract raw **Gold Ore** smelted into **Gold Bars** at the Gold Smelter.
  - **5-Stage Painterly Construction & Compact Build Grid:** Buildings progress through hand-painted `construct_0..3` stages with dust puffs and explicit build times. The compact 6-tab Build Panel (**Raw**, **Food**, **Smiths**, **Town**, **Military**, **Decor**) displays live built and under-construction counts.
  - **Castle Warehouse & Sawmill Logistics:** Starting stockpiles are seeded directly into the Castle warehouse (`200` capacity); Sawmills buffer up to `8` Wood; chimney smoke plumes drift continuously from hearth and workshop chimneys.
  - **Calm Classic Pace:** `2.5 Hz` normal simulation (`1×` / `2×` / `4×` toggle), wildlife, swaying flora, worn dirt & stone paths, and live input/output/ETA production telemetry.
- **S2×S4 Hybrid Tower Warfare, Ranks & HQ Specialists:**
  - **5-Tier Soldier Ranks:** Promote Swordsmen and Bowmen strictly inside your **Castle** warehouse (`Recruit` → `Private` → `Sergeant` → `Captain` → `General`) using Gold Bars (plus faction drink — **Wine**, **Mead**, or **Tequila** — for General).
  - **Tower Duels, Assaults & Faction Medicine:** Garrisoned Castles, Guard Towers, and Fortresses fight 1:1 doorway duels, fire elevated Bowman volleys, launch tower-to-tower assaults (`2.5×` tower influence radius, keeping at least 1 defender), and heal wounded troops with delivered faction medicine barrels.
  - **Hostile Territory Takeover:** Non-military buildings and wares captured inside enemy borders flip ownership and retreat evicted workers home while preserving the original building's architecture (`visualNation`).
  - **HQ Geologist & Scout:** Geologists climb Mountain/Snow tiles to survey finite ore veins (Coal, Iron Ore, Gold Ore); Scouts explore `20`-tile radii around border stones.
- **Dual Isometric Art Pipeline (`@2x` + Studio v4 `@3x`) & Workbench:**
  - Runtime loads `34` `@2x` painterly WebP/JSON atlases and seamlessly overlays **Studio Pipeline v4** `@3x` Blender 4.0 Cycles shards (starting with the **Romans** vertical slice: `10` buildings + `5` animated units).
  - Includes an interactive **Browser Asset Workbench** (`/workbench`, or legacy `/?workbench=1`) for Before/After comparison, 10-color preview, frame/socket scrubbing, and one-click Blender rebuilds (works both under `npm run dev` at `http://localhost:3000/workbench` and in Docker with `WORKBENCH_ENABLED=true` at `http://localhost:8766/workbench`). See [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md).
- **Composed Audio & 4-Language Localization:**
  - `57` offline-rendered `.ogg` Vorbis audio files (`8` music soundtracks, `8` ambience loops/birds, `41` SFX cues) with independent **SFX / Ambience / Music** volume sliders.
  - Live **English, German, French, and Spanish** (`EN` / `DE` / `FR` / `ES`) switching across menus, build tabs, context sheets, alerts, and modals.

---

## Deployment (Docker & Docker Compose)

Settlers Couch Edition (SCE) ships as a single **Ubuntu 24.04** container (`linux/amd64` and `linux/arm64`) bundling **Caddy 2 + Node 22 + Blender 4.0 Cycles CPU**, serving the built PWA with gzip/zstd compression, immutable hashed asset caching, `/healthz`, the `/ws` WebSocket relay for 2–4 player couch rooms, the optional `/mcp` server, and the optional Studio Asset Workbench (`/workbench` and `/api/workbench/*`).

### Option 1: Pull & Run Prebuilt Image (GHCR)

```bash
docker compose up -d
```

The game is served at `http://localhost:8766` (override with `SCE_PORT=8080 docker compose up -d`; legacy `S4WN_PORT` is also honored as a fallback).

### Option 2: Build Locally with Docker Compose

```bash
docker compose up --build -d
```

### Option 3: Standalone Docker Build

```bash
docker build -t sce:local .
docker run -d --name sce -p 8766:80 --restart unless-stopped sce:local
```

### Single-Port URL Routing

All container services are exposed strictly on **one port (`:80` inside the container, mapped to `SCE_PORT`, default `8766`)**. Every internal Node backend binds strictly to `127.0.0.1` loopback and is reverse-proxied by Caddy 2:

| URL Path | Service | Notes |
|---|---|---|
| `/` | Game PWA | Static files + `/?room=XXXX` couch invites |
| `/healthz` | Container health check | Returns `200 ok` |
| `/ws`, `/ws/*` | Couch Multiplayer WebSocket Relay | Internal `127.0.0.1:8767` (incl. `/ws/healthz`) |
| `/mcp`, `/mcp/*` | MCP Streamable HTTP Server | Internal `127.0.0.1:8768` when `MCP_ENABLED=true` (incl. `/mcp/`, `/mcp/healthz`, `/mcp/info`) |
| `/workbench`, `/workbench/` | Studio Asset Pipeline v4 Workbench UI | SPA entry (legacy `/?workbench=1` also supported) |
| `/api/workbench/*` | Studio Asset Pipeline v4 Workbench API | Internal `127.0.0.1:8769` when `WORKBENCH_ENABLED=true` |

### MCP Server (AI Gameplay)

The container bundles a zero-dependency **Model Context Protocol (MCP)** server (`/opt/sce/sce-mcp.mjs`, protocol `2025-03-26`) exposing **37 gameplay tools** and **2 resources** (plus **8 optional Workbench tools** and **2 resources** when `WORKBENCH_ENABLED=true`) so AI agents can play solo headless matches or join live 2–4 player Couch Multiplayer rooms via `mp-relay.mjs`:

- **Streamable HTTP endpoint:** `http://localhost:8766/mcp` (trailing slash `/mcp/` also accepted; local CLI `npm run mcp:http` listens on `:8768`)
- **Health check:** `GET http://localhost:8766/mcp/healthz`
- **Service metadata:** `GET http://localhost:8766/mcp/info`
- **Local stdio mode:** `npm run build:mcp && npm run mcp:stdio`

| Environment Variable | Default | Description |
|---|---|---|
| `MCP_ENABLED` | `false` | Set to `true` (or `1`/`yes`/`on`) to start `sce-mcp.mjs` in Docker |
| `MCP_HOST` | `127.0.0.1` (Docker) / `0.0.0.0` (CLI) | Loopback-only inside Docker; proxied via Caddy `/mcp` on port `80` |
| `MCP_PORT` | `8768` | Internal listen port behind Caddy `/mcp` (not published directly) |
| `MCP_TOKEN` | _(empty)_ | Optional bearer token requiring `Authorization: Bearer <token>` on `/mcp` |
| `RELAY_URL` | `ws://127.0.0.1:8767` | Internal couch multiplayer WebSocket relay URL |
| `MCP_MAX_SESSIONS` | `16` | Max concurrent MCP matches (`1–128`; oldest evicted when full) |

See [docs/MCP_SERVER.md](docs/MCP_SERVER.md) for the full tool catalog, resources, and client configuration snippets.

### Asset Workbench (Docker)

The container also bundles the **Studio Asset Pipeline v4 Workbench** (Blender 4.0 CPU Cycles + Python post-processor/packer/QA + Node API proxied under `/api/workbench/*`). Open `http://localhost:8766/workbench` (or legacy `http://localhost:8766/?workbench=1`) in your browser to inspect sprites, edit declarative specs, run QA, and trigger live Blender rebuilds with hot-reload.

| Environment Variable | Default | Description |
|---|---|---|
| `WORKBENCH_ENABLED` | `false` | Set to `true` (or `1`/`yes`/`on`) to start `workbench-server.mjs` in Docker |
| `WORKBENCH_PORT` | `8769` | Internal listen port behind Caddy `/api/workbench/*` (not published directly) |

To persist edited specs, custom `.glb` overrides, and render cache across container restarts, uncomment the optional `volumes:` block in `docker-compose.yml` (`/opt/sce/workbench/pipeline/specs`, `/opt/sce/workbench/art_src/meshes`, `/opt/sce/workbench/art_cache`).

When **both** `MCP_ENABLED=true` and `WORKBENCH_ENABLED=true`, the MCP server (`/mcp` and `--stdio`) also exposes 8 Workbench tools (`workbench_status`, `workbench_list_assets`, `workbench_get_spec`, `workbench_update_spec`, `workbench_rebuild_asset`, `workbench_run_qa`, `workbench_list_qa_images`, `workbench_get_qa_image`) and 2 resources (`sce://workbench/catalog`, `sce://workbench/qa`).

---

## Local Development

Requires **Node.js 22+**. Optional offline pipeline dependencies:
- **Python 3.12** (`Pillow`, `numpy`, `scipy`) for regenerating `@2x` painterly sprite atlases
- **Blender 4.0** for **Studio Pipeline v4** (`@3x` Cycles rendering & `/workbench` rebuilds)
- **FluidSynth + GM SoundFont + FFmpeg** for regenerating `.ogg` audio tracks

```bash
npm install              # Install dependencies
npm run dev              # Start Vite dev server on http://localhost:3000 (/workbench or /?workbench=1)
npm run mp:relay         # Optional: run local Couch Multiplayer WebSocket relay (port 8767)
npm run workbench:server # Optional: run standalone Asset Workbench API server (port 8769)
npm run build            # Production build → dist/
npm run build:mcp        # Standalone MCP server bundle → dist-mcp/sce-mcp.mjs
npm run mcp:http         # Run MCP server over Streamable HTTP (port 8768)
npm run mcp:stdio        # Run MCP server over stdin/stdout
npm run preview          # Preview built dist/ on http://127.0.0.1:8766
```

### Verification & Asset Pipeline

```bash
npm run check           # Fast CI gate: tsc --noEmit + validate:assets + Jest unit tests
npm run check:full      # Full gate: check + Vite build + MCP build + Playwright E2E
npm run typecheck       # npx tsc --noEmit
npm run validate:assets # Verify sprite atlases, emblems, audio catalog & mobile size budgets
npm test                # Jest unit tests (pure simulation, projection & MCP core)
npm run test:ui         # Playwright E2E suite (portrait 390×844, desktop, i18n & workbench)
npm run generate        # Rebuild 34 @2x painterly WebP/JSON sprite atlases
npm run generate:settlers # Plan + synthesize + animate + pack settler unit atlases
npm run qa:walks        # Strict biomechanical QA checks on walk cycles
npm run generate:audio  # Regenerate 57 offline FluidSynth .ogg music/ambience/SFX files
npm run asset:materials # Build seamless 512×512 PBR material sets for Studio Pipeline v4
npm run asset:build     # Build @3x Blender Cycles v4 atlases (e.g. -- romans/mill --force --qa)
npm run asset:qa        # Strict automated QA gate + review sheets in art_cache/qa/
```

---

## Controls (Touch & Desktop)

| Input | Action |
|---|---|
| **1-finger drag** / **Click-drag** | Pan camera (with smooth flick inertia on touch) |
| **2-finger pinch** / **Mouse wheel** | Zoom camera centered on pinch midpoint or cursor |
| **Right-edge `+` / `−` / Castle rail** | One-handed zoom and jump to Castle |
| **Tap** / **Click** | Select building or unit; issue move / attack / survey / scout order when units are selected |
| **Build Placement mode** | Tap a green Build-Help spot to preview; tap again or press **✓ Build** to confirm |
| **5-Tab Bottom Dock** | Open **Build**, **Settlers**, **Goods** (priority), **Army**, and **Map** (minimap, alerts, pings, couch chat) |
| **Top Bar** | Expand full resource stockpile, check Free Settlers, toggle `1×`/`2×`/`4×` speed, pause, or open **Menu / Save / Audio / Language / Debug Dump** |

---

## Documentation

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — SCE v3/v4 layered system architecture and module map
- **[docs/TRIBES.md](docs/TRIBES.md)** — 6 playable tribes, 10 player colors, legacy migrations, and `trojans`/`dark` status
- **[docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md)** — `@2x` painterly pipeline, Studio Pipeline v4 (`@3x` Cycles), `/workbench`, audio pipeline, and validator budgets
- **[docs/MCP_SERVER.md](docs/MCP_SERVER.md)** — zero-dependency MCP server, HTTP/stdio modes, env vars, 37 gameplay + 8 optional Workbench tools, and 2 + 2 resources
- **[AGENTS.md](AGENTS.md)** — project conventions, commands, asset policy, and recent session log
- **[BASE.md](BASE.md)** — immutable *Settlers IV History Edition* buildings, resources, settlers, and tutorial reference
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and upcoming roadmap
- **[tests/README.md](tests/README.md)** — Jest, asset validation, pipeline QA, and Playwright E2E guide
