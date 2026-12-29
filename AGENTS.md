# AGENTS.md — Settlers Couch Edition (SCE) Project Reference

## 1. Agent Rules

### Asset Policy (Non-Negotiable)
- **NO original *Settlers IV* assets** (sprites, textures, sounds, music) are ever extracted, referenced, or committed.
- All visuals and audio must be **generated from scratch** under `assets/` in standard web formats only: `.webp`, `.png`, `.ico`, `.json`, `.ogg`.
- Every referenced asset must pass `npm run validate:assets` (`RIFF/WEBP`, `OggS`, valid JSON atlas `frames` + `meta.image`, and mobile budgets: `<= 1536 KB` sprite sheets & music, `<= 320 KB` ambience, `<= 128 KB` SFX & UI WebPs).
- Bump `ASSET_VERSION` in [src/app/AssetManifest.ts](src/app/AssetManifest.ts) whenever regenerating runtime sprites or audio.

### Base Knowledge
- **[siedlercommunity.de/siedler4](https://www.siedlercommunity.de/siedler4/)** — authoritative *Settlers IV* gameplay/economy source.
- **[BASE.md](BASE.md)** — immutable *Settlers IV History Edition* reference table (validated by `NationBASECompleteness.test.ts`; **do not edit unless explicitly asked**).
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — SCE v3/v4 layered system architecture & module map.
- **[docs/TRIBES.md](docs/TRIBES.md)** — 6 playable tribes, 10 player colors, legacy `'mayans'` migration, and `trojans`/`dark` status.
- **[docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md)** — `@2x` painterly pipeline, Studio Pipeline v4 (`@3x` Cycles), `/workbench`, and offline audio pipeline.
- **[docs/MCP_SERVER.md](docs/MCP_SERVER.md)** — zero-dependency MCP server (`37` gameplay + `8` optional Workbench tools, `2` + `2` resources, HTTP & stdio).
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and upcoming roadmap.

### Session Protocol
- **Start:** Check `git status` & open GitHub PRs/issues → read `plans/IMPLEMENTATION_STATUS.md`.
- **During:** Keep changes atomic; follow TDD for pure simulation/projection/MCP logic; run `npm run check` before committing.
- **End:** Verify `npm run check && npm run build && npm run build:mcp` are green (plus `npm run test:ui` for UI/rendering changes) → commit on a feature branch → push & open PR → append a concise 1–2 sentence entry to §7 **and trim §7 to the most recent ~15–20 sessions** so this file stays compact (`< 20 KB`) and never truncates.

---

## 2. Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| Language | TypeScript 6 (strict mode) | `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns` |
| 2D Isometric Engine | PixiJS 8 (`pixi.js`) | Batched WebGL2 `@2x` painted + `@3x` v4 sprites, Y-sorted layers, touch inertia camera |
| UI Overlay | Preact 11 | Portrait-first one-handed mobile HUD driven by `GameStore` + EN/DE/FR/ES i18n |
| Build | Vite 8 | `publicDir: 'assets'`, production sourcemaps → `dist/`; `/ws` + `/mcp` + workbench dev middleware |
| MCP Server | Node 22 ESM (`dist-mcp/sce-mcp.mjs`) | Zero-dep JSON-RPC 2.0 (`2025-03-26`), HTTP & `--stdio`, optional Workbench MCP proxy |
| Asset Pipelines | Python 3.12 + Blender 4.0 + FluidSynth/FFmpeg | Offline `@2x` atlas packer, `@3x` Cycles v4 renderer, and `.ogg` Vorbis audio pipeline |
| Unit Tests | Jest 30 + `ts-jest` | `96` pure rendering-free suites (`src/**/__tests__/`) |
| E2E Tests | Playwright | Portrait (`390×844`), desktop, i18n, and `/workbench` tests (`tests/ui/*.spec.ts`) |
| Production | Caddy 2 + Node 22 + Blender 4.0 (`ubuntu:24.04`) | Single-port (`:80`) 3-stage container (`linux/amd64`, `linux/arm64`), loopback backends for `/ws`, `/mcp`, `/api/workbench/*` |

---

## 3. Code Style & Architectural Guardrails

- **Strict TypeScript:** `npx tsc --noEmit` must be clean before every commit.
- **Pure simulation core:** Keep `src/game/`, `src/economy/`, `src/core/`, `src/mcp/`, `src/iso/IsoProjection.ts`, and `src/iso/V4AssetRegistry.ts` **free of PixiJS/DOM imports** so simulation, projection, and MCP logic stay fast and unit-testable in Node/Jest.
- **Browser + MCP parity:** Route gameplay actions through [src/game/CommandExecutor.ts](src/game/CommandExecutor.ts) and keep `src/mcp/tools.ts` / `src/mcp/GameStateView.ts` synchronized when adding or changing player commands.
- **Small, cohesive modules:** Prefer single-responsibility files (`< 300–400 LOC`).
- **Mobile-first ergonomics:** Portrait-first one-handed reachability, 44px+ touch targets, `touch-action: none` on `#renderCanvas`, safe-area insets, pooled sprites to avoid GC stutter.
- **Gitignored artifacts:** Never commit `node_modules/`, `dist/`, `dist-mcp/`, `art_cache/`, `art_src/painted/walk_frames_v2/`, `test-results/`, `playwright-report/`, `.venv/`, or `__pycache__/`.
- **GitHub workflow:** Use feature branches and PRs; never push directly to `main`.

---

## 4. Exact Build, Verify, Asset, MCP & Deploy Commands

```bash
npm install                 # Install dependencies (CI uses npm ci)

# --- Verification ---
npm run check               # Fast gate: tsc --noEmit + validate:assets + Jest unit tests
npm run check:full          # Full gate: check + Vite build + MCP build + Playwright E2E
npm run typecheck           # npx tsc --noEmit
npm run validate:assets     # Verify referenced assets + WebP/JSON/OGG headers & budgets
npm test                    # Jest unit tests
npm run test:ui             # Playwright E2E suite (gameplay.spec.ts + workbench.spec.ts)

# --- Build & Run ---
npm run dev                 # Vite dev server (http://localhost:3000; /workbench or /?workbench=1)
npm run mp:relay            # Local Couch Multiplayer WebSocket relay (port 8767)
npm run workbench:server    # Standalone Workbench HTTP API server (default 127.0.0.1:8769)
npm run build               # Vite production build → dist/
npm run preview             # Serve built dist/ on http://127.0.0.1:8766

# --- MCP Server ---
npm run build:mcp           # Bundle standalone Node 22 ESM MCP server → dist-mcp/sce-mcp.mjs
npm run mcp:http            # Streamable HTTP MCP server (default http://0.0.0.0:8768/mcp)
npm run mcp:stdio           # Local stdio JSON-RPC MCP server

# --- Asset & Audio Pipelines ---
npm run generate            # Pack 34 @2x painterly WebP/JSON atlases from art_src/painted/
npm run plan:settlers       # Validate settler choreography plans
npm run plan:walks          # Validate 8-phase walk cycle specs
npm run generate:walks      # Synthesize full multi-direction walk cycles
npm run qa:walks            # Strict biomechanical walk-cycle QA
npm run generate:settlers   # Plan + synthesize + animate + repack unit atlases
npm run extract:silhouettes # Regenerate src/iso/BuildingSilhouettes.ts
npm run generate:icons      # Build 6 faction guild-sign UI sheets + BuildingIconRegistry.ts
npm run generate:buildings:signs # Rebuild icons + @2x painted building signs + specs/silhouettes
npm run generate:audio      # Rebuild 57 offline FluidSynth .ogg music/ambience/SFX files
npm run asset:materials     # Rebuild 10 seamless 512×512 PBR sets for Studio Pipeline v4
npm run asset:build         # Build @3x Blender Cycles v4 atlases (e.g. -- romans/mill --force --qa)
npm run asset:qa            # Strict v4 QA gate + review sheets in art_cache/qa/

# --- Docker Deployment (single exposed port :80 → SCE_PORT, default 8766) ---
docker compose up --build -d                                # Build & run locally on http://localhost:8766
docker compose up -d                                        # Pull & run ghcr.io/mayrd/sce:latest
MCP_ENABLED=true docker compose up -d                       # Enable optional MCP server at /mcp
WORKBENCH_ENABLED=true docker compose up -d                 # Enable optional Blender Asset Workbench at /workbench
MCP_ENABLED=true WORKBENCH_ENABLED=true docker compose up -d # Enable both MCP & Workbench MCP tools
```

---

## 5. Current Status & Tribes Quick Reference

| Track | Status | Highlights |
|---|---|---|
| **PixiJS 8 Isometric Engine & v3 Pivot** | ✅ Complete | `IsoWorldRenderer`, `IsoSpriteBank`, `IsoProjection`, `IsoCamera`, `IsoInputController`, 5-stage painterly construction, chimney smoke |
| **6 Playable Tribes & 10 Colors** | ✅ Complete | `romans`, `vikings`, `incas`, `egyptians`, `ottomans`, `greeks` (`trojans`/`dark` legacy registry-only); see [docs/TRIBES.md](docs/TRIBES.md) |
| **S2×S4 Hybrid Warfare & Economy** | ✅ Complete | Castle warehouse (`200`), Gold Ore/Bars split, gradual Residence spawning, `TowerWarfare` 1:1 duels & `2.5×` assault range, `SoldierRanks` (5 tiers), `TowerMedicine`, `TerritoryTakeover` |
| **Campaign, Specialists & Couch MP** | ✅ Complete | Ancient Portal Gate Ch. I & II, HQ Geologist & `20`-tile Scout, 2–4P + AI lockstep relay, QR room lobby, `128`/`160`/`208` maps |
| **MCP Server & Studio Pipeline v4** | ✅ Complete (Romans 100%) | `37` gameplay + `8` opt-in Workbench MCP tools (`dist-mcp/sce-mcp.mjs`); `@3x` Blender Cycles full Roman set (26 buildings, 3 decors, 4 mechanisms, 9 units) + `/workbench` (dev & opt-in Docker) |
| **Audio, i18n & Diagnostics** | ✅ Complete | 57 `.ogg` cues (`8` music, `8` ambience, `41` SFX), live EN/DE/FR/ES switching, `DebugDump` & GitHub Bug Report |

Full matrix and upcoming roadmap: [plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md).

---

## 6. Asset Pipeline & MCP Quick Reference

- **Painterly `@2x` atlases:** `34` sheets under `assets/sprites/` built from `art_src/painted/` via `scripts/iso_sprites/build_painted_atlases.py`.
- **Studio Pipeline v4 (`@3x` Cycles):** `8` sharded sheets (`3` building + `5` unit pairs) under `assets/sprites/*_v4_*` (100% Roman set: 26 buildings, 3 decorations, 4 mechanisms incl. `mine`, 9 units) built via `pipeline/cli.py`, registered in auto-generated [src/iso/V4AssetRegistry.ts](src/iso/V4AssetRegistry.ts), with drop-in `.glb` overrides documented in [art_src/meshes/README.md](art_src/meshes/README.md). Workbench (`/workbench` or legacy `/?workbench=1`) runs via [scripts/workbench_api.mjs](scripts/workbench_api.mjs) in `vite dev` and loopback [scripts/workbench-server.mjs](scripts/workbench-server.mjs) inside Docker when `WORKBENCH_ENABLED=true`.
- **Audio (`.ogg`):** `57` files under `assets/audio/` built via `scripts/audio_pipeline/build_all.py`.
- **MCP Server:** `src/mcp/` implements JSON-RPC 2.0 `2025-03-26` (`37` gameplay tools, `2` resources; plus `8` `workbench_*` tools & `2` `sce://workbench/*` resources when both `MCP_ENABLED=true` and `WORKBENCH_ENABLED=true`) over Streamable HTTP (`http://localhost:8766/mcp` via Caddy `:80` in Docker; `:8768` for local `npm run mcp:http`) and `--stdio`.
- **Reference docs:** [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md) and [docs/MCP_SERVER.md](docs/MCP_SERVER.md).

---

## 7. Session Log (Recent)

*(Rolling window keeping the pivot anchor + recent sessions concise.)*

| Session | Summary |
|---|---|
| P128 | **SCE v3 Pivot — Mobile Isometric *Settlers IV*:** Replaced the legacy 3D engine with PixiJS 8 2D isometric rendering (`src/iso/`), portrait-first Preact HUD, 2–4P + AI couch multiplayer relay (`scripts/mp-relay.mjs`), and Caddy 2 single-container Docker deployment. |
| P246 | **Castle Menu 2-Tab Layout & Numbered Soldier Ranks:** Removed duplicate `storage-stocked-chips` above the Castle warehouse list; split the Castle selection sheet into `Storage`/`Military` tabs (`m.castle.tabStorage`/`tabMilitary`, EN/DE/FR/ES) with a new `CastleMilitaryPanel.tsx` backed by pure `buildCastlePromotionGroups()` listing all 5 Swordsmen and 5 Bowmen tiers with disabled-button contrast polish; updated `tSoldierRank()` to include tier numbers `(1)`–`(5)` across all locales (`96/96` Jest, `12/12` E2E). |
| P247 | **Softer Building-to-Terrain Transitions:** Added pure `IsoBuildingGroundMath.ts` + lazy `@2x` `IsoBuildingGroundCache.ts` mounted on `buildingGroundLayer` between `blendLayer` and `roadLayer` in `IsoWorldRenderer.ts` for all 6 factions; overhauled Studio Pipeline v4 `add_organic_yard()` into a 5-ring tapered skirt with `YardRadial` alpha fade, `GroundMask` AOV wired to feathered alpha, `visible_shadow=False`, Porter-Duff shadow blending & ground contour ink suppression (rebuilt all 29 Roman v4 buildings, `cache.py` `v4.2.0`, `Errors: 0`); added `_feather_building_ground_rim()` for `@2x` painted buildings (`build_painted_atlases.py --buildings-only`); bumped `ASSET_VERSION` to `'iso-v33'` (`97/97` Jest, `12/12` E2E). |
| P248 | **Enforce Attack Range on EnemyAI:** Restricted `EnemyAI.launchCounterRaid()` targets and source garrisons/loose raiders (plus `dispatchDefenders()` chases) strictly to `TOWER_ASSAULT_RANGE` (`25` tiles = `2.5×` GuardTower radius), iterating in-range targets in priority order; updated lakeside raid fixture and added 3 dedicated range unit tests in `EnemyAI.test.ts` (`96/96` Jest). |
| P249 | **Sawmill Recipe (`1 Wood → 2 Planks`):** Changed Sawmill inputs/outputs from `2 Wood → 1 Plank` to `1 Wood → 2 Planks` in `src/economy/types.ts` and all 8 `assets/nations/*/nation.json` manifests (updating `Economy.ts` comment and unit tests in `types.test.ts`, `Economy.test.ts`, `S4MechanicsOverhaul.test.ts`, and `WorkerActivity.test.ts`; `BASE.md` untouched; `96/96` Jest). |
| P250 | **MCP Balancing & Deadlock Fixes:** Fixed mountain mine rim & Fisherman north-shore doorway deadlocks, off-camera non-full-tick FoW wiping (`updateVisibility()` + headless `ViewCuller`), `EnemyAI` raiding incomplete sites, frontline tower/Fortress transfers, `AlertInbox` warfare retention, `recruit_unit(scout)` re-recruitment, and `find_build_spots` FoW/edge scoring; tuned `STARTING_TOOLS` (`18`), default `Tools` cap (`8`), Castle `16`-slot promo reserve + `StorageYard` transfer, home stone (`8×8` spacious), and `Mill` (`2 Grain → 1 Flour`) across all 8 manifests (`BASE.md` untouched; `97/97` Jest). |
| P251 | **Roman v4 Doorway Anchors, Mine Redesign, Rail Sync & Burlap Sacks:** Replaced legacy Roman door offsets with exact 3D-projected bottom-center `V4_BUILDING_DOORS` anchors (`{ x, y, w, h, side, style }`) across all 26 Roman buildings, added `Winery`→`brewery` mapping, unobstructed SE `toolsmith` door & shifted `butcher` stall, and rendered true 2:1 isometric arched doorways with outward wall-normal swinging leaves; added seamless `roman_rock_cliff` PBR textures and rebuilt `romans_mine` (`finished`, `build_1..3` w/o z-fighting, clear tunnel void, `minecart` matching `±0.105` rail gauge) while locking `Miner` (`pickaxe`) to rendered `mineRail`/`smoothCartT` with tunnel-throat fade and smooth `walking_to_station`/`mine_pushing_out` start; added `cloth_burlap_sack` PBR + sculpted tied burlap sacks (`mill`/`brewery`/`storage`) replacing white UV-sphere "eggs" (`cli.py` hydrated cache reuse); bumped `ASSET_VERSION` to `'iso-v34'` (`Errors: 0` QA, `97/97` Jest, `12/12` E2E). |
| P252 | **Faction Building Guild-Sign Icons & Embedded Plaques:** Generated 6 empty tribe frames + 39 painterly craft motifs compiled into `assets/ui/building_icons_{faction}.{webp,json}` (`<= 115 KB` each) and `BuildingIconRegistry.ts`, replaced emojis with `<BuildingIcon />` in `BuildPanel.tsx`/`SelectionPanel.tsx`, and embedded matching plaques on all 26 Roman v4 buildings (Blender `add_guild_sign` w/ camera-ray-verified wall placement + fixed backplate z-offset) and all `@2x` painted buildings (`guild_signs.py` 2:1 shear + `building_sign_anchors.json`) plus runtime mine/smelter variant overlays (`BuildingAnimRenderer.ts`); saved `generate:icons`/`generate:buildings:signs` scripts + `docs/ASSET_PIPELINE.md` §8 and bumped `ASSET_VERSION` to `'iso-v35'`. |
| P253 | **Settlers 2 Building Pause Badge & Toggleable Progress Bar:** Added pure `UiPreferences.ts` (`localStorage` `'sce_show_production_bars'`, default `true`) and `computeBuildingWorldIndicators()` (`IsoAnimationMath.ts`), wired `showProductionBars`/`toggleShowProductionBars` through `GameStore.ts`/`main.ts`/`IsoGameSession.ts` with localized EN/DE/FR/ES toggle in `PauseModal.tsx`, and rendered a bronze-rimmed crimson Settlers 2 pause medallion (`drawBuildingPauseBadge`) on paused own buildings/construction sites (incl. v4) plus a compact toggleable progress bar above actively producing buildings (`BuildingAnimRenderer.ts`/`IsoWorldRenderer.ts`). |
| P254 | **5-Tier Soldier Rank Assets Across All 6 Tribes:** Generated 60 painterly soldier designs (`6 tribes × 2 classes × 5 ranks`, front+back) into `24` lazy-loaded `@2x` atlases (`soldiers_{faction}_{,tunic_,walk_,walk_tunic_}atlas`, `144`+`480` frames, `q=86`) + `6` `5×2` UI portrait sheets (`<= 24 KB` each) via `generate:soldiers`, built all `10` escalating Roman 3D v4 soldier tiers (`roman_soldier_ranks.py`), wired `resolveRankedUnitRole()`/`FACTION_SOLDIER_ATLASES`/`<SoldierPortrait />` into runtime & Castle/Selection UI (`crestY` lifted), documented in `docs/ASSET_PIPELINE.md` §9, bumped `ASSET_VERSION` to `'iso-v36'`. |
| P255 | **Pathfinder Corner-Cut, Rescue Loop & MCP Polish:** Blocked diagonal corner-cutting across all impassable terrain/out-of-bounds neighbors in `Pathfinder.findPathForUnit` (preserving Geologist Mountain paths & building-egress steps); switched `UnitManager` terrain rescue & start-tile lookup to `Math.round` (`Moving`→`Idle` on rescue); updated `findBuildSpots` (`GuardTower`/`Fortress`) with `O(1)` unexplored prefix sum pushing past map center toward fog; let `recruitHQSpecialist` recruit busy free settlers (3-tier priority, releasing reservations & dropping crates safely); reinforced freshly captured towers immediately from trailing attackers (`desiredSwordsmen >= min(2, max)`) & re-garrisoned victorious defenders in range; raised `list_buildings` default limit to `150` (`max 300`, `truncated` flag) and added `get_goods_distribution` MCP tool (`37` gameplay tools). |
| P256 | **Game Speeds `1.5×` & `8×`:** Added `1.5` and `8` to `GAME_SPEED_STEPS` and exported `cycleGameSpeed()` in `src/game/GameSpeedControl.ts`, wired `src/main.ts` to use it, capped ambient wildlife speed at `4.0` in `IsoGameSession.ts`, added `data-testid="btn-speed"` with `tabular-nums`/`nowrap` styling in `TopBar.tsx`/`styles.css`, updated EN/DE/FR/ES `keys.gameSpeed`, and expanded `StalledJumpAndSpeed.test.ts` & `gameplay.spec.ts`. |
| P257 | **Refresh-Safe Autosave & F5 Auto-Resume:** Added pure `SessionRecovery.ts` (`sessionStorage` active marker + `shouldAutoResumeOnBoot`), isolated `s4wn_autosave` slot + `loadLatest()`/`hasAnySave()` + `distribution`/`camera`/`wasPaused`/unit recruit & garrison fields in `SaveManager.ts`, safe unassigned carrier ware drop in `GameLoop.applySaveData`, `pagehide`/`visibilitychange`/periodic/dirty autosaves and victory/defeat cleanup in `IsoGameSession.ts`, boot auto-resume + crash-loop guard in `main.ts`, EN/DE/FR/ES `m.toast.sessionRestored`, unit tests (`SessionRecovery.test.ts`, `SaveManager.test.ts`), and Playwright F5 reload E2E (`gameplay.spec.ts`). |
| P258 | **Roman v4 Unit Painterly Textures, Warm Lighting & Detail Overhaul:** Added 10 seamless character PBR sets (`leather_roman_dark`/`tan`, `cloth_linen_warm`, `cloth_wool_dyed`, `straw_woven_hat`, `metal_roman_steel`/`bronze`/`gold`, `armor_roman_scale`, `hair_painterly`) + rebuilt moiré-free `cloth_player_tunic` (`[170..236]`), warm `is_unit=True` Cycles lighting (`scene_rig.py`), SSS `skin()` (`materials.py`), unclipped tunic shading curve + warm grading (`postprocess.py`), and sculpted pleats/rivets/lacing/handles (`settler_builder.py`, `roman_unit_gear.py`, `roman_soldier_ranks.py`); rebuilt all 17 Roman units into `units_romans_v4_{0..8}{,_tunic}_atlas.*` (`cache.py` `v4.3.0`, buildings & `BASE.md` untouched), updated `docs/ASSET_PIPELINE.md`, bumped `ASSET_VERSION` to `'iso-v37'` (`Errors: 0` QA, `100/100` Jest / `1119/1119`, `13/13` E2E). |
