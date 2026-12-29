# Settlers Couch Edition (SCE) — System Architecture

> High-level architectural entry point for **SCE v3 / Studio Pipeline v4**. For rules and commands see [AGENTS.md](../AGENTS.md). For immutable *Settlers IV History Edition* baseline data see [BASE.md](../BASE.md).

SCE is a portrait-first mobile & desktop PWA reimplementation of *The Settlers IV* built with **TypeScript 6, PixiJS 8 (2D WebGL2 Isometric), Preact 11, and Vite 8**, accompanied by a zero-dependency **MCP server** (`dist-mcp/sce-mcp.mjs`) and dual offline asset pipelines (`@2x` painterly atlases + `@3x` Blender 4.0 Cycles v4 shards + FluidSynth `.ogg` audio).

---

## 1. Layered Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Browser Client (Preact 11 + PixiJS 8)   │  MCP Server (Node 22)     │
│  src/ui/, src/i18n/, src/audio/          │  src/mcp/ (HTTP / stdio)  │
│  src/iso/ (IsoWorldRenderer, SpriteBank) │  src/workbench/           │
├──────────────────────────────────────────┴───────────────────────────┤
│  Application & Networking Layer                                      │
│  src/main.ts, src/app/ (GameStore, IsoGameSession, AssetManifest,    │
│  MobileDeviceControls), scripts/mp-relay.mjs (/ws)                   │
├──────────────────────────────────────────────────────────────────────┤
│  Pure Simulation Core (Zero PixiJS / DOM imports — Node/Jest safe)   │
│  src/game/, src/economy/, src/core/, src/iso/IsoProjection.ts,       │
│  src/iso/V4AssetRegistry.ts                                          │
└──────────────────────────────────────────────────────────────────────┘
```

### Layer 1 — Entry, URL Routes & Couch Networking (`src/main.ts`)
- Boots the portrait-first Preact HUD immediately (`App.tsx` + `MainMenu.tsx`).
- Supports URL routes:
  - `?room=CODE` — deep-links directly into the 2–4 player Couch Multiplayer lobby.
  - `/workbench` (or `/workbench/`, legacy `/?workbench=1` via [workbenchRoute.ts](../src/workbench/workbenchRoute.ts)) — lazy-loads the interactive Studio Pipeline v4 Asset Workbench (`src/workbench/AssetWorkbench.tsx`).
- Wires `MobileDeviceControls` (Screen Wake Lock, Fullscreen API, standalone PWA detection, and background Web Worker heartbeat so solo/campaign games continue ticking when backgrounded).
- Connects `MultiplayerClient` to the zero-dep RFC 6455 WebSocket relay ([mp-relay.mjs](../scripts/mp-relay.mjs)) using same-origin `/ws` (`resolveDefaultRelayUrl()`).

### Layer 2 — Application & Reactive State (`src/app/`)
- **GameStore (`GameStore.ts`):** Lightweight reactive state store driving the TopBar, 5-tab Bottom Dock, context sheets, drawers, and Couch Lobby. Supports map sizes `128`, `160` (default), and `208`.
- **IsoGameSession (`IsoGameSession.ts`):** Composition root connecting `GameLoop`, `WildlifeSim`, `SoundManager`, `IsoWorldRenderer`, `IsoCamera`, `IsoInputController`, optional `LockstepCoordinator`, and `CommandExecutor`.
- **AssetManifest (`AssetManifest.ts`):** Authoritative registry of `ASSET_VERSION` (`'iso-v30'`), the `6` playable tribes (`HUMAN_NATIONS`), `10` player colors (`PLAYER_COLORS`), `34` painted `@2x` sprite atlases, `6` faction emblems, `6` referenced nation packs, `57` `.ogg` audio cues, and PWA icons. Re-exports Studio Pipeline v4 shard lists from `src/iso/V4AssetRegistry.ts`.
- **MobileDeviceControls (`MobileDeviceControls.ts`):** Wake Lock, Fullscreen, and background simulation timer management.

### Layer 3 — Pure Simulation Core (`src/game/`, `src/economy/`, `src/core/`)
**Strictly free of PixiJS and DOM imports** so all gameplay, economy, projection, and networking logic runs deterministically in Node/Jest and inside the headless MCP server.

- **Shared Command Dispatch:** [CommandExecutor.ts](../src/game/CommandExecutor.ts) executes gameplay commands identically for both browser UI sessions (`IsoGameSession`) and headless MCP sessions (`GameSessionManager`).
- **Economy & Logistics:** `Economy` (per-player stockpiles `1..4`, `CASTLE_STORAGE_CAPACITY = 1000`, `BASE_STORAGE = 50`, `STORAGE_PER_YARD = 50`, `SAWMILL_WOOD_INPUT_CAP = 8`, Gold Ore `24` / Gold Bars `3` split), `EconomyDistribution`, `Logistics`, `WorkerAI`, `WorkerActivity`, `ConstructionManager` (explicit build times & 5-stage construction), `HousingSystem` (gradual doorway settler spawning for completed Residences), `ResourceRateTracker`, `OverviewFilter`, `SettlerCensus`, `SettlementAdvisor`, `ProductionChains`, `BuildCapabilities`, `buildCategories.ts` (6 tabs: `raw`, `food`, `smiths`, `settlement`, `military`, `decor`).
- **S2×S4 Hybrid Warfare & Territory:** `TowerWarfare` (`MIN_MILITARY_GARRISON = 1`, `TOWER_ASSAULT_RANGE = 2.5 × GUARD_TOWER_INFLUENCE_RADIUS`, 1:1 doorway duels, elevated Bowman volleys, preserved `visualNation` on captured towers), `SoldierRanks` (5 tiers: Recruit → Private → Sergeant → Captain → General promoted strictly in Castle warehouse with Gold + faction drink), `TowerMedicine` (faction medicine barrel healing: Wine / Mead / Tequila), `TerritoryTakeover` (Castle-connectivity BFS, non-military building/ware takeover & worker retreat), `TerritoryManager`, `BuildingSiege`, `CombatAI`, `BarracksRecruitment`, `TrainingQueue`, `BuildingRepair`, `FormationMath`.
- **Specialists, Campaign & Multiplayer Setup:** `HQSpecialists` (Castle Geologist surveys & `20`-tile Scout border exploration), `GeologistSystem` (finite mountain ore veins), `SpecialistOrders`, `IdleSpecialistFinder`, `CampaignMissions` (Ancient Portal Gate Chapters I & II), `CouchMatchSetup` (`2–4` seats, Human/AI/Teams, `6` playable tribes), `CouchCoopActions`, `Diplomacy` (shared vision & alliances), `EnemyAI`, `Decorations` (*Zierobjekte*), `RoadNetwork`, `Pathfinder`, `WildlifeSim`, `VictoryConditions`, `AlertInbox`, `MatchStats`, `BorderPost`, `ControlGroups`, `GameSpeedControl`, `MinimapLayers`, `SelectionMath`, `UnitInspector`, `VisualThemes`.
- **Core Utilities (`src/core/`):** `SaveManager` (`SAVE_VERSION = 3`, 3 slots in `localStorage`), `MultiplayerNetcode` (deterministic lockstep + checksums + pings + reconnect snapshots + same-origin `/ws` relay URL), `DebugDump` (chronological action log + diagnostics + GitHub Issue URL builder), `Logger`, `ErrorHandler`, `BackgroundSimClock`, `ViewCuller`.

### Layer 4 — PixiJS 8 Isometric 2D Engine (`src/iso/`)
- **Projection & Math (pure):** `IsoProjection` (2:1 dimetric `64×32` logical tiles, picking, sorting, culling), `IsoTerrainHeight`, `IsoTerrainShapes`, `IsoFogMath`, `IsoFootpathMath`, `IsoAnimationMath`, `BuildingSilhouettes`, `BuildingAnimationSpecs`, `SettlerAnimationSpecs`, `IsoBorderStones`, `IsoPortalGate`, `V4AssetRegistry`.
- **Rendering & Input:** `IsoSpriteBank` (loads `@2x` painted atlases and overlays `@3x` Studio Pipeline v4 shards; keeps legacy textures for Workbench compare mode), `IsoWorldRenderer`, `BuildingAnimRenderer` (chimney smoke plumes, spinning sails, saw blades, fires, input ware piles, front player flags, progress bars), `IsoFogOverlay`, `IsoRoundedTileCache`, `IsoCamera` (touch inertia pan + pinch zoom), `IsoInputController`, `IsoHitTest`.

### Layer 5 — UI, i18n & Audio (`src/ui/`, `src/i18n/`, `src/audio/`)
- **Portrait-First Preact 11 UI (`src/ui/`):** `App`, `MainMenu` (Solo / Campaign / Couch tabs, 6 tribes, 10 player colors, map sizes `128`/`160`/`208`), `QrCodeSvg`, `TopBar`, `BottomDock` (5 thumb tabs: Build, Settlers, Goods, Army, Map), `BuildPanel` (compact flat grid with built/constructing counts across 6 tabs), `SelectionPanel`, `MobileDrawers`, `Minimap`, `CampaignHud`, `PauseModal` (language, SFX/Ambience/Music sliders, save, Debug Dump & GitHub Bug Report), `OutcomeModal`, `ResourceIcon`, `MenuIcons`.
- **Localization (`src/i18n/`):** Live `EN` / `DE` / `FR` / `ES` switching via `i18n.ts`, `store.ts`, `translations.ts`, `gameNames.ts`, `detectLocale.ts`, and `types.ts`.
- **Audio (`src/audio/`):** `SoundManager` (gain buses + protective limiter), `AudioCatalog` (round-robin variants + human pitch variation), `MedievalMusic` (8 `.ogg` soundtracks), `NatureAmbience` (4 stereo biome loops + 4 bird calls), `FoleySynth` (41 `.ogg` Foley cues + procedural fallback).

### Layer 6 — Headless MCP Server & Asset Workbench
- **MCP Server (`src/mcp/`):** Zero-dependency JSON-RPC 2.0 server (`2025-03-26`) exposing **37 gameplay tools** and **2 resources** by default over Streamable HTTP or `--stdio` for solo headless matches and live Couch MP rooms. When `WORKBENCH_ENABLED=true`, [workbenchTools.ts](../src/mcp/workbenchTools.ts) adds **8 `workbench_*` tools** and **2 `sce://workbench/*` resources** (`45` tools / `4` resources total). See [MCP_SERVER.md](MCP_SERVER.md).
- **Asset Workbench (`src/workbench/` + `scripts/workbench_api.mjs` + `scripts/workbench-server.mjs`):** Browser inspection and spec-editing tool served at `/workbench` (and legacy `/?workbench=1`) during both `npm run dev` (Vite middleware) and Docker when `WORKBENCH_ENABLED=true` (`scripts/workbench-server.mjs` proxied at `/api/workbench/*`). See [ASSET_PIPELINE.md](ASSET_PIPELINE.md).

---

## 2. Build, Verification & Single-Port Container Deployment

- **Vite Dev & Preview Proxy ([vite.config.ts](../vite.config.ts)):** Proxies `/ws` (WebSocket) and `/mcp` to loopback `127.0.0.1:${RELAY_PORT:-8767}` and `127.0.0.1:${MCP_PORT:-8768}` alongside the Workbench dev API plugin.
- **CI Pipeline ([ci.yml](../.github/workflows/ci.yml)):** Runs on Node 22: `npx tsc --noEmit` → `npm run validate:assets` → `npm test` → `npm run build` → Playwright Chromium E2E (`npm run test:ui`). On `main`, builds and publishes multi-arch `linux/amd64` + `linux/arm64` Docker images to `ghcr.io/mayrd/sce:latest`.
- **Single-Port Production Container ([Dockerfile](../Dockerfile), [docker-compose.yml](../docker-compose.yml), [Caddyfile](../web/Caddyfile), [docker-entrypoint.sh](../scripts/docker-entrypoint.sh)):**
  - **Stage 1 (`node:22-bookworm-slim`):** Runs `npm run validate:assets && npm run build && npm run build:mcp`.
  - **Stage 2 (`caddy:2-alpine`):** Supplies the Caddy 2 binary.
  - **Stage 3 (`ubuntu:24.04`):** Exposes **strictly port `:80`** (`EXPOSE 80`) and bundles Caddy 2 + Node 22 + Python 3 (`numpy`, `scipy`, `pillow`) + Blender 4.0 Cycles CPU under `dumb-init` and `scripts/docker-entrypoint.sh`. All internal Node backends bind strictly to `127.0.0.1` loopback and are routed by mutually-exclusive Caddy `handle` blocks:
    - `/` → static PWA (`dist/`)
    - `/healthz` → `200 ok`
    - `/ws`, `/ws/*` → `mp-relay.mjs` (`127.0.0.1:${RELAY_PORT:8767}`, incl. `/ws/healthz`)
    - `/mcp`, `/mcp/*` → `sce-mcp.mjs` (`127.0.0.1:${MCP_PORT:8768}`, `flush_interval -1`, `15m` timeout, opt-in `MCP_ENABLED=true`)
    - `/workbench`, `/workbench/` → SPA rewrite to `/index.html` (`Cache-Control: no-cache`, legacy `/?workbench=1` supported)
    - `/api/workbench`, `/api/workbench/*` → `workbench-server.mjs` (`127.0.0.1:${WORKBENCH_PORT:8769}`, `15m` timeout, opt-in `WORKBENCH_ENABLED=true`)

---

## 3. Deeper Documentation

- [TRIBES.md](TRIBES.md) — 6 playable tribes, 10 player colors, legacy `'mayans'` migration, and `trojans`/`dark` status
- [ASSET_PIPELINE.md](ASSET_PIPELINE.md) — `@2x` painterly pipeline, Studio Pipeline v4 (`@3x` Cycles), `/workbench`, audio pipeline, and validator budgets
- [MCP_SERVER.md](MCP_SERVER.md) — Streamable HTTP / stdio MCP server, environment variables, 37 gameplay + 8 Workbench tools, and 2 + 2 resources
- [../tests/README.md](../tests/README.md) — Jest, asset validation, pipeline QA, and Playwright E2E guide
