# SCE Test & QA Suite

Settlers Couch Edition (SCE) verifies code and assets across four layers: pure **Jest** unit/integration tests, build-time static **asset validation**, offline **art pipeline QA**, and **Playwright** browser E2E tests.

---

## Commands

```bash
npm run check           # Fast CI gate: tsc --noEmit + validate:assets + Jest unit tests
npm run check:full      # Full gate: check + Vite build + MCP build + Playwright E2E
npm run typecheck       # npx tsc --noEmit
npm run validate:assets # Verify referenced assets + WebP/JSON/OGG headers & mobile budgets
npm test                # Run Jest unit tests (src/**/__tests__/*.test.ts)
npm run build:mcp       # Build standalone MCP server bundle (dist-mcp/sce-mcp.mjs)
npm run test:ui         # Run Playwright E2E tests (gameplay.spec.ts + workbench.spec.ts)
npm run qa:walks        # Strict biomechanical QA checks on synthesized walk cycles
npm run asset:qa        # Strict Studio Pipeline v4 QA gate + sheets in art_cache/qa/
./tests/run_tests.sh    # Local shell pipeline (check + build + preview + Playwright E2E)
```

---

## Verification Layers

1. **Jest Unit & Integration Tests (`96` suites under `src/**/__tests__/*.test.ts`)**
   - Pure Node/Jest tests (no WebGL required) covering simulation (`Economy`, `GameLoop`, `CommandExecutor`, `TowerWarfare`, `SoldierRanks`, `TowerMedicine`, `TerritoryTakeover`, `HQSpecialists`, `CampaignMissions`, `CouchMatchSetup`, `EnemyAI`, `Logistics`, `WorkerAI`, `ConstructionManager`, `HousingSystem`, `SaveManager`, `DebugDump`, `MultiplayerNetcode`), isometric math (`IsoProjection`, `IsoAnimationMath`, `BuildingSilhouettes`, `BuildingAnimationSpecs`, `V4AssetPipeline`), workbench routing (`workbenchRoute`), localization (`i18n`), audio (`AudioCatalog`, `SoundManager`), nation completeness (`NationBASECompleteness`), and MCP (`McpServer`, `CouchMpBridge`, `WorkbenchMcp`).
2. **Build-Time Asset Validation (`scripts/validate_assets.mjs`)**
   - Scans `src/app/AssetManifest.ts`, `src/iso/V4AssetRegistry.ts`, `src/ui/styles.css`, and `index.html`.
   - Verifies every referenced `/sprites/`, `/ui/`, `/nations/`, and `/audio/` file exists under `assets/`, validates `RIFF/WEBP`, `OggS`, and JSON atlas `frames`/`meta.image` headers, and enforces mobile budgets (`<= 1536 KB` sprite sheets & music, `<= 320 KB` ambience, `<= 128 KB` SFX & UI WebPs).
3. **Offline Art Pipeline QA**
   - `npm run qa:walks` (`scripts/iso_sprites/qa_walk_cycles.py --strict`) validates `@2x` walk cycle geometry and continuity.
   - `npm run asset:qa` (`pipeline/cli.py qa --strict`) validates `@3x` Studio Pipeline v4 shards (budgets, border clipping, foot-contact drift, tunic AOV coverage/bleed, finite sockets, walk height CV) and outputs visual review sheets under `art_cache/qa/`. See [../docs/ASSET_PIPELINE.md](../docs/ASSET_PIPELINE.md).
4. **Playwright E2E Tests (`tests/ui/gameplay.spec.ts`, `tests/ui/workbench.spec.ts`)**
   - Launches headless Chromium against `vite preview` (`http://127.0.0.1:8766`).
   - `gameplay.spec.ts` covers portrait `390×844` and desktop gameplay flows, Couch Lobby, 6 tribes / 10 player colors, map sizes `128`/`160`/`208`, economy/military/warfare panels, save/load, and EN/DE/FR/ES i18n.
   - `workbench.spec.ts` verifies both `/workbench` and legacy `/?workbench=1` boot cleanly with zero page errors.
