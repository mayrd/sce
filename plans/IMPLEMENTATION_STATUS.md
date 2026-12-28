# SCE — Implementation Status & Roadmap

**Settlers Couch Edition (SCE)** runs on the **v3 PixiJS 8 Mobile Isometric Engine** with the **Studio 3D-to-2D Pipeline v4** overlay (`ASSET_VERSION = 'iso-v30'`), **6 playable tribes**, **2–4 player + AI couch multiplayer**, an offline **FluidSynth `.ogg` audio pipeline**, and a zero-dependency **MCP server**.

---

## 1. Completed Systems

| Area | Status | Key Modules & Details |
| :--- | :---: | :--- |
| **Pure Multi-Player Simulation Core (1–4P + AI)** | ✅ Complete | Zero-DOM/PixiJS simulation (`src/game/`, `src/economy/`, `src/core/`): `GameLoop`, `CommandExecutor` (shared browser + MCP), `Economy` (`CASTLE_STORAGE_CAPACITY = 200`, `BASE_STORAGE = 50`, `STORAGE_PER_YARD = 50`, `SAWMILL_WOOD_INPUT_CAP = 8`, Gold Ore `24` / Gold Bars `3` split), `HousingSystem` (gradual doorway settler spawning), `ConstructionManager` (explicit build times & resume-to-back queue), `Logistics`, `WorkerAI`, `WorkerActivity`, `EconomyDistribution`, `BuildCapabilities`, `OverviewFilter`, `SettlerCensus`, `SettlementAdvisor`, `RoadNetwork`, `Pathfinder`, `GeologistSystem`, `Decorations`, `WildlifeSim`, `AlertInbox`, `MatchStats`, `SaveManager` v3, `DebugDump`. |
| **6 Playable Tribes & 10 Player Colors** | ✅ Complete | `romans`, `vikings`, `incas`, `egyptians`, `ottomans`, `greeks` (`HUMAN_NATIONS` / `COUCH_NATIONS`) with legacy `'mayans' → 'incas'` migration and `10` independent `PLAYER_COLORS`. Legacy `trojans` & `dark` manifests remain registry-only (`NationBASECompleteness.test.ts`). See [docs/TRIBES.md](../docs/TRIBES.md). |
| **S2×S4 Hybrid Tower Warfare, Ranks & Takeover** | ✅ Complete | `TowerWarfare` (`MIN_MILITARY_GARRISON = 1`, `TOWER_ASSAULT_RANGE = 2.5 × GUARD_TOWER_INFLUENCE_RADIUS = 25`, 1:1 doorway duels, elevated Bowman volleys, preserved `visualNation`), `SoldierRanks` (5 tiers: Recruit → Private → Sergeant → Captain → General promoted strictly in Castle warehouse with Gold + faction drink), `TowerMedicine` (Wine / Mead / Tequila healing barrels), `TerritoryTakeover` (Castle-connectivity BFS, non-military building/ware takeover, worker retreat), `BuildingSiege`, visibility-gated raid alerts. |
| **HQ Specialists & Ancient Portal Campaign** | ✅ Complete | `HQSpecialists` (Castle Geologist surveys + `20`-tile Scout exploration around border stones) and `CampaignMissions` (Ancient Portal Gate Chapters I & II: `c1_beginning`, `c2_neighbor_gate`). |
| **PixiJS 8 Isometric Engine & Dual Asset Pipeline** | ✅ Complete | `src/iso/`: `IsoProjection`, `IsoSpriteBank`, `IsoWorldRenderer`, `BuildingAnimRenderer` (richer chimney plumes, spinning sails, saw blades, fires, input ware piles, grounded front flags), `IsoCamera`, `IsoInputController`, 5-stage painterly `construct_0..3` animations. **34 `@2x` painted atlases** + **8 `@3x` Studio Pipeline v4 Roman vertical-slice shards** (`10` buildings + `5` units, `10,140` total frames). Dev-only **Browser Asset Workbench** at `?workbench=1` (`src/workbench/` + `scripts/workbench_api.mjs`). See [docs/ASSET_PIPELINE.md](../docs/ASSET_PIPELINE.md). |
| **Portrait Mobile HUD, i18n & Diagnostics** | ✅ Complete | `src/ui/`: `MainMenu` (`128`/`160`/`208` maps, default `160`), `TopBar`, `BottomDock` (5 tabs), compact `BuildPanel` grid with built/constructing counts across 6 categories, `SelectionPanel`, `MobileDrawers`, `Minimap`, `CampaignHud`, `PauseModal`, `OutcomeModal`, `QrCodeSvg`; `MobileDeviceControls` (Wake Lock, Fullscreen, background heartbeat); `DebugDump` & GitHub Issue reporter; live EN / DE / FR / ES switching (`src/i18n/`). |
| **Offline `.ogg` Audio Pipeline** | ✅ Complete | `scripts/audio_pipeline/` produces `57` Ogg Vorbis files (`8` music tracks, `8` ambience loops/birds, `41` SFX cues) orchestrated by `SoundManager`, `AudioCatalog`, `MedievalMusic`, `NatureAmbience`, and `AudioEcology` (with `FoleySynth` procedural fallback). |
| **2–4P Couch Multiplayer & Single-Container Deploy** | ✅ Complete | `CouchMatchSetup`, `MultiplayerNetcode` (lockstep, pings, reconnect snapshots), `scripts/mp-relay.mjs` (4-char room codes, QR `?room=CODE` deep-link), Caddy 2 + Node 22 multi-arch Docker image (`linux/amd64`, `linux/arm64`) serving PWA + `/ws` + optional `/mcp`. |
| **Zero-Dependency MCP Server** | ✅ Complete | `src/mcp/` bundled to `dist-mcp/sce-mcp.mjs`: JSON-RPC 2.0 (`2025-03-26`), **36 tools**, **2 resources**, Streamable HTTP (`MCP_PORT=8768`, Caddy `/mcp`) & `--stdio`, solo headless matches & live Couch MP bridge, opt-in via `MCP_ENABLED=true`. See [docs/MCP_SERVER.md](../docs/MCP_SERVER.md). |

---

## 2. Upcoming Roadmap

- **Expand Studio Pipeline v4 beyond the Roman vertical slice:** Migrate remaining Roman buildings and units, followed by **Vikings**, **Incas**, **Egyptians**, **Ottomans**, and **Greeks** (`pipeline/specs/`).
- **Additional Ancient Portal Campaign Chapters:** Extend `CampaignMissions.ts` past Chapter II with new multi-faction objectives and maps.
- **Deeper Faction-Unique Economy Chains:** Wire distinct livestock/drink/munitions chains reflected in `assets/nations/*/nation.json` (`llama`, `maize`/`chicha`, `dates`/`date_beer`, `coffee`/`spiced_coffee`, `olives`/`olive_oil`, `gunpowder`) into gameplay and `buildCategories.ts`.
- **Workbench & Tooling Refinements:** Continue streamlining Studio v4 spec editing, QA sheet diffing, and automated asset checks.