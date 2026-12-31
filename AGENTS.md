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
- **[docs/MCP_SERVER.md](docs/MCP_SERVER.md)** — zero-dependency MCP server (`38` gameplay + `8` optional Workbench tools, `2` + `2` resources, HTTP & stdio).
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
| **S2×S4 Hybrid Warfare & Economy** | ✅ Complete | Castle warehouse (`1000`), Gold Ore/Bars split, gradual Residence spawning, `TowerWarfare` 1:1 duels & `2.5×` assault range, `SoldierRanks` (5 tiers), `TowerMedicine`, `TerritoryTakeover` |
| **Campaign, Specialists & Couch MP** | ✅ Complete | Ancient Portal Gate Ch. I & II, HQ Geologist & `20`-tile Scout, 2–4P + AI lockstep relay, QR room lobby, `128`/`160`/`208` maps |
| **MCP Server & Studio Pipeline v4** | ✅ Complete (Romans 100%) | `38` gameplay + `8` opt-in Workbench MCP tools (`dist-mcp/sce-mcp.mjs`); `@3x` Blender Cycles full Roman set (26 buildings, 3 decors, 4 mechanisms, 9 units) + `/workbench` (dev & opt-in Docker) |
| **Audio, i18n & Diagnostics** | ✅ Complete | 57 `.ogg` cues (`8` music, `8` ambience, `41` SFX), live EN/DE/FR/ES switching, `DebugDump` & GitHub Bug Report |

Full matrix and upcoming roadmap: [plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md).

---

## 6. Asset Pipeline & MCP Quick Reference

- **Painterly `@2x` atlases:** `34` sheets under `assets/sprites/` built from `art_src/painted/` via `scripts/iso_sprites/build_painted_atlases.py`.
- **Studio Pipeline v4 (`@3x` Cycles):** `8` sharded sheets (`3` building + `5` unit pairs) under `assets/sprites/*_v4_*` (100% Roman set: 26 buildings, 3 decorations, 4 mechanisms incl. `mine`, 9 units) built via `pipeline/cli.py`, registered in auto-generated [src/iso/V4AssetRegistry.ts](src/iso/V4AssetRegistry.ts), with drop-in `.glb` overrides documented in [art_src/meshes/README.md](art_src/meshes/README.md). Workbench (`/workbench` or legacy `/?workbench=1`) runs via [scripts/workbench_api.mjs](scripts/workbench_api.mjs) in `vite dev` and loopback [scripts/workbench-server.mjs](scripts/workbench-server.mjs) inside Docker when `WORKBENCH_ENABLED=true`.
- **Audio (`.ogg`):** `57` files under `assets/audio/` built via `scripts/audio_pipeline/build_all.py`.
- **MCP Server:** `src/mcp/` implements JSON-RPC 2.0 `2025-03-26` (`38` gameplay tools, `2` resources; plus `8` `workbench_*` tools & `2` `sce://workbench/*` resources when both `MCP_ENABLED=true` and `WORKBENCH_ENABLED=true`) over Streamable HTTP (`http://localhost:8766/mcp` via Caddy `:80` in Docker; `:8768` for local `npm run mcp:http`) and `--stdio`.
- **Reference docs:** [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md) and [docs/MCP_SERVER.md](docs/MCP_SERVER.md).

---

## 7. Session Log (Recent)

*(Rolling window keeping the pivot anchor + recent sessions concise.)*

| Session | Summary |
|---|---|
| P128 | **SCE v3 Pivot — Mobile Isometric *Settlers IV*:** Replaced the legacy 3D engine with PixiJS 8 2D isometric rendering (`src/iso/`), portrait-first Preact HUD, 2–4P + AI couch multiplayer relay (`scripts/mp-relay.mjs`), and Caddy 2 single-container Docker deployment. |
| P272 | **Geologist & Scout Combat Immunity (Settlers II Rule):** Exported `isCombatImmuneSpecialist` (`Geologist` / `Scout`) in `src/game/Unit.ts` (leaving `takeDamage` intact for replacement tests), excluded immune specialists & indoor units from `TowerWarfare.tickTowerArcherFire` (incl. Rank-4 double-shot) and `EnemyAI` intruder dispatch, blocked/cleared targeting in `UnitManager` (`attackUnit`, `tickUnits`, `tickGarrisons`) and `CombatAI`, and added unit tests in `HQSpecialists.test.ts` (`101/101` Jest, `build`, `build:mcp`). |
| P273 | **Doorway Walk-In on Defense & Capture + En-Route Defense:** Replaced `<= 2.95`-tile snapping and `DUEL_ENGAGE_DIST` capture teleporting in `TowerWarfare.ts` with `isAtBuildingDoorway`/`walkSoldierToBuildingDoor` across dispatch, staffing, return, defense victory, and tower capture/reinforcement (setting `assaultTargetBuildingIndex` so off-screen capturers stay unculled); guarded `BuildingSiege.ts` so Swordsmen capturing undefended towers keep walking instead of stopping for siege hits; kept en-route stationing soldiers `UnitStance.Defensive` and preserved `garrisonTargetBuildingIndex`/`homeBuildingIndex` while defending nearby threats; updated `TowerWarfare.test.ts` (`260`→`340` swap ticks + 4 new tests) & `S4MechanicsOverhaul.test.ts` (`101/101` Jest / `1136/1136`, `build`, `build:mcp`). |
| P274 | **Remove Barracks & Move Soldier Recruitment to Castle:** Removed `BuildingType.Barracks` from `buildCategories.ts` (`23` base buildings), `AIPlacementScorer.ts`, `CampaignMissions.ts` (Ch. I Stage 5, Ch. II objective → `Weaponsmith`, locked in `isBuildingUnlockedInCampaign`), `CommandExecutor.ts` (`rejected:removed_building`), `IsoGameSession.ts` (dropped `focusBarracks` & `barracksCount`), `GameStore.ts`, `main.ts`, `SelectionPanel.tsx`, `MobileDrawers.tsx`, and MCP `findBuildSpots`/`tools.ts` (keeping enum `16`, `Economy.tryPlaceBuilding`, `BASE.md`, and assets intact for legacy saves); moved physical recruitment directly into `Castle` (`BarracksRecruitment.ts`, `Economy.ts` priority-hauling `Weapons` from `StorageYard` to `Castle`, direct garrison graduation, `SkirmishSetup.ts`, `EnemyAI.ts`, `UnitInspector.ts`, `SettlementAdvisor.ts`); added `castle-recruit-card` (`btn-train-swordsman`/`btn-train-archer`, chips, progress & hints) to `CastleMilitaryPanel.tsx` with EN/DE/FR/ES i18n and updated unit + E2E tests (`104/104` Jest / `1157/1157`, `build`, `build:mcp`, `14/14` E2E). |
| P275 | **Offering & Courage Temple Chain + Roman v4 Temples:** Replaced Settlers IV Mana with `ResourceType.Offering` (`25`), `SmallTemple` (`85`, Drink+Livestock+Gold→Offering), and `LargeTemple` (`86`, 1 Offering / `150` ticks = 60s → `+10` Courage, cap `100`, paused at max) via pure `TempleCourage.ts`, `Economy.ts` (save/load, owner-aware inputs, priority `4`), `WorkerActivity.ts`, `UnitManager.ts`, `TowerWarfare.ts` (`+40%` atk / `+15%` crit / `-30%` dmg taken), `GameStateView.ts`, and `ArmyDrawer` Courage card + `SelectionPanel` hint + EN/DE/FR/ES i18n; exposed Roman-only build menu (*Opferschrein* / *Pantheon*), painted `ware_offering` + 6×41 guild icons, built `@3x` Cycles Roman v4 temples w/ `build_1..3`, silhouettes, & `V4_EXTRA_ANIM_SPECS` (`Errors: 0`, `ASSET_VERSION='iso-v42'`, `105/105` Jest / `1163/1163`, `build`, `build:mcp`, `14/14` E2E). |
| P276 | **Goods Transport, Military Menu & 20+ Soldier Tower UI Overhaul:** Rebuilt `EconomyDrawerPanel.tsx` with 5-level (`1..5`) priorities fixing default-`4` highlight gaps, grouped faction rules (Coal×4, Mine Foods w/ favorites, Livestock, faction Drink medicine priority wired into `TowerMedicine.ts` + reset defaults), and stockpile Limits tab; redesigned `ArmyDrawerPanel.tsx` (Overview rank breakdown, Towers list w/ global presets, Doctrine `staffingOrder`/`defaultTowerFill`, wounded recall, save/load, `focusCastle()` closing active drawers, MCP `set_military_doctrine`, `38` gameplay tools); extracted rank-grouped `TowerGarrisonPanel.tsx` collapsing 20+ Castle soldiers to ≤5 rows/role with EN/DE/FR/ES i18n & `MilitaryOverhaul.test.ts` (`106/106` Jest / `1170/1170`, `build`, `build:mcp`, `14/14` E2E). |
| P277 | **Campaign Ch. I Redesign (`128×128`), Story Chronicle & Bottom-Bar Tab:** Expanded `c1_beginning` in `CampaignMissions.ts` to a `128×128` island (`gateX=102, gateY=100`, 3 guaranteed ore ridges) with 7 monotonic narrative stages covering all production cycles (Timber → Stone/Homes → GuardTower → 2 Food & 1 Mine → IronSmelter/Toolsmith/Weaponsmith → 7+ Soldiers & 1 Monument + Fortress/Temples/Medicine → Ancient Gate), Captain Octavius log entries, southeast compass hints & `gateDistanceTiles` (also exposed in `GameStateView.ts`); replaced floating `CampaignHud` with bottom-bar `Chronik` tab (`BottomDock.tsx`, `ChronicleScrollIcon`, unread pulse, `CampaignDrawer.tsx` w/ Current/Log subtabs) & full EN/DE/FR/ES copy (`106/106` Jest / `1170/1170`, `build`, `build:mcp`, `14/14` E2E). |
| P278 | **Uniform Production Input Limit (`8`):** Added `Economy.BUILDING_INPUT_LIMIT = 8` (aliasing `SAWMILL_WOOD_INPUT_CAP`) and raised `getBuildingInputCap()` / `getRemainingInputRoom()` across all workshops, food mines, `SmallTemple`, and `LargeTemple` from `2`/`4` to `8` (leaving construction sites, `Castle`, `StorageYard`, and tower medicine buffers at their dedicated caps); updated & expanded `BuildingIOCaps.test.ts` (`106/106` Jest / `1171/1171`, `build`, `build:mcp`). |
| P279 | **Per-Resource Warehouse Storage Limits (`100` Castle / `20` StorageYard):** Replaced shared total warehouse caps (`1000`/`50`) with independent per-resource limits (`Economy.BASE_STORAGE = 100`, `CASTLE_STORAGE_CAPACITY = 100`, `STORAGE_PER_YARD = 20`) across `getRemainingInputRoom()`, `registerStorageYardDemands()` (guarding Castle promo dispatches per resource), and `WorkerAI` (removed `inFlightByBuildingTotal`); updated `SelectionPanel.tsx` (`stored/cap` rows + total badge), `.m-storage-cap`, EN/DE/FR/ES summaries, and unit/E2E tests (`106/106` Jest / `1170/1170`, `build`, `build:mcp`). |
| P280 | **Courage (`Mut`) Build Tab, Temple Move & Unified Decoration Courage:** Renamed build subtab `'decor'` (`m.build.tab.decor`) to `Mut` (DE) / `Courage` (EN/FR) / `Valor` (ES) (keeping key `'decor'` & `build-subtab-decor`), updated `m.campaign.c1.s6.hint` across EN/DE/FR/ES, moved `SmallTemple`/`LargeTemple` from `'military'` to `'decor'` in `buildCategories.ts` & `BuildPanel.tsx`, and unified monuments into `Economy.getCourage` (`DecorSmall=+5`, `DecorMedium=+10`, `DecorGrand=+15`, shared cap `100`, removed duplicate bonus from `combatStrength`, optional `courageBonus` in `SerializedDecorationsState`) with `decor-courage-*` / `decor-courage-card` UI in `BuildPanel.tsx` & `SelectionPanel.tsx` (`106/106` Jest / `1171/1171`, `build`, `build:mcp`, `14/14` E2E). |
| P281 | **Building Names 3-Way Selector (Off / Small / Large, Default Small):** Replaced the binary building-names toggle with a persisted `BuildingNamesMode` (`'off' | 'small' | 'large'`, default `'small'`, migrating legacy `'0'`/`'false'`/`'1'`/`'true'` in `UiPreferences.ts`); added `@3x` boxless `small`/`large` label styles (`fontPx` `16`/`27`) in `IsoBuildingLabelCache.ts`, adjusted label anchor spacing in `IsoAnimationMath.ts` / `BuildingAnimRenderer.ts` / `IsoWorldRenderer.ts`, wired `buildingNamesMode` & `setBuildingNamesMode` across `GameStore.ts` / `main.ts` / `IsoGameSession.ts` / `PauseModal.tsx` (segmented `Aus`/`Klein`/`Groß`, EN/DE/FR/ES i18n), stabilized the pre-existing `isPaused` race in `gameplay.spec.ts` Castle recruitment check, and updated unit + E2E tests (`106/106` Jest / `1173/1173`, `build`, `build:mcp`, `14/14` E2E). |
| P282 | **Live MCP Playtest Fixes (P0–P3):** Tagged `sourceBuildingIndex` on crates (`Logistics.ts`/`Economy.ts`/`WorkerActivity.ts`/`ConstructionManager.ts`) so Castles sweep adjacent workshops w/o self-loops; enforced `Waterworks` water proximity (`<=7`) + `'no_work_site'` status; allowed recruiting empty-handed carriers & excluded `Worker` from `getFreeSettlerCount` + kept builders on open sites (`WorkerAI.ts`); added `'building_destroyed'` alerts, safe rear-tower emergency rebalance, guaranteed starting ponds (`paintCircle` int-bounds fix), faster AI economy, & MCP FoW redaction/strict `owner`/ground `outputPileCount`/faction distribution/temples in guide/`place_building` codes/`bowman`/`archer` aliases (`107/107` Jest / `1185/1185`, `build`, `build:mcp`, `14/14` E2E). |
| P283 | **18-Field Crop Cycle & Playtest Round 2 (P0–P3):** Tuned Farm/Vineyard plots (`MAX_CROP_PLOTS_PER_BUILDING = 18`, `CROP_MATURE_TICKS = 1560`) with FIFO `lastHarvestOrder`; fixed peninsula flag deadlocks & carrier reachability, forward AI tower chains/`hard` Rank-1 recruits, `Toolsmith` default priority `4` + empty-input fairness + `no_tool` alert (EN/DE/FR/ES), explored fog terrain in `buildMapOverview`, anchor-weighted scout, settler-free `StorageYard`, `findBuildSpots` boulder/meadow scoring, and optional Castle `buildingIndex`/rejection codes/`constructionPhase` (`107/107` Jest / `1193/1193`, `build`, `build:mcp`, `14/14` E2E). |
