# Asset & Audio Pipeline — Settlers Couch Edition (SCE)

SCE uses **100% original assets** in standard web formats under `assets/` (served as Vite `publicDir`), built by three reproducible offline pipelines:

1. **Painterly 2D Isometric Pipeline (`@2x`)** — `scripts/iso_sprites/` + `art_src/painted/`
2. **Studio 3D-to-2D Pipeline v4 (`@3x` Cycles overlay)** — `pipeline/` + `art_src/materials/` + `art_src/meshes/` + live `?workbench=1` Browser Workbench
3. **Offline Audio Pipeline (`.ogg` Vorbis)** — `scripts/audio_pipeline/`

---

## 1. Asset Policy (Non-Negotiable)

- **Zero original *Settlers IV* assets** (sprites, textures, sounds, music) may ever be extracted, referenced, or committed.
- All runtime media must be generated from scratch under `assets/`.
- Standard web formats only: `.webp`, `.png`, `.ico`, `.json`, `.ogg` — never proprietary containers.
- Bump `ASSET_VERSION` (currently `'iso-v37'`) in [AssetManifest.ts](../src/app/AssetManifest.ts) whenever regenerating runtime sprites or audio so browsers and PWAs invalidate cached assets cleanly.

---

## 2. Current Validated Runtime Inventory

Verified by `npm run validate:assets` ([validate_assets.mjs](../scripts/validate_assets.mjs)):

| Category | Count | Format & Limit |
| :--- | :---: | :--- |
| **Total referenced assets** | `179` | Scanned across `AssetManifest.ts`, `V4AssetRegistry.ts`, `styles.css`, and `index.html` |
| **Sprite atlases (WebP + JSON)** | `42` sheets (`34` painted `@2x` + `8` Studio v4 `@3x` shards), `10,140` frames | `RIFF/WEBP`, valid JSON `frames` + `meta.image`, `<= 1536 KB` (`1.5 MB`) per sheet |
| **Audio — Music** | `8` tracks | `OggS` Vorbis, `<= 1536 KB` (`1.5 MB`) per track |
| **Audio — Ambience** | `8` files (`4` biome loops + `4` bird calls) | `OggS` Vorbis, `<= 320 KB` per file |
| **Audio — SFX** | `41` cues (UI & world Foley) | `OggS` Vorbis, `<= 128 KB` per cue |
| **UI Faction Emblems** | `6` WebPs (`assets/ui/emblems/*.webp`) | `RIFF/WEBP`, `<= 128 KB` per emblem |
| **UI Building Guild-Sign Icon Sheets** | `6` WebP + JSON pairs (`assets/ui/building_icons_{faction}.{webp,json}`) | `RIFF/WEBP`, `8×5` grid @ `96×96`, `<= 128 KB` per sheet |
| **Nation Packs & PWA Icons** | `6` referenced `nation.json` packs (`8` total on disk) + icons/manifest/splash | JSON / PNG / ICO |

Current aggregate validated media size: `~21.6 MB` sprites (lazy-loaded per faction) and `~9.4 MB` audio.

---

## 3. Track 1 — Painterly 2D Isometric Pipeline (`@2x`)

Source cutouts and seamless textures live under `art_src/painted/`:

- `buildings/`, `building_parts/` — faction & common building sprites and construction stages (`construct_0..3.webp`)
- `decor/`, `idle_props/`, `livestock/`, `nature/`, `terrain/`, `wares/` — props, ranch animals, trees/rocks/border stones, seamless biome textures, and carried ware crates (including `goldore.webp`)
- `units/{romans,vikings,incas,egyptians,ottomans,greeks}/` — per-faction settler & soldier base frames

### Main Atlas Packer

```bash
npm run generate   # python3 scripts/iso_sprites/build_painted_atlases.py
```

Packs **34 `@2x` Retina WebP + PixiJS v8 JSON atlases** into `assets/sprites/` (enforcing a `<= 1420 KB` packer ceiling and `<= 4096 px` sheet height):

- Shared: `terrain_atlas`, `nature_atlas`, `buildings_common_atlas`, `units_common_atlas`
- Per faction (`romans`, `vikings`, `incas`, `egyptians`, `ottomans`, `greeks`):
  - `buildings_{faction}_atlas`
  - `units_{faction}_atlas`, `units_{faction}_tunic_atlas`, `units_{faction}_walk_atlas`, `units_{faction}_walk_tunic_atlas`

*(Note: `scripts/iso_sprites/build_atlases.py` is the earlier v3.1 procedural generator, superseded by `build_painted_atlases.py`.)*

### Settler Animation & Walk-Cycle Commands

| Command | Script | Purpose |
| :--- | :--- | :--- |
| `npm run plan:settlers` | `scripts/iso_sprites/settler_choreography.py` | Validates rig landmarks & action plans; writes `settler_plans.json`. |
| `npm run plan:walks` | `scripts/iso_sprites/walk_pipeline_spec.py` | Validates 8-phase gait × 5 canonical directions (mirrored to 8 compass dirs); writes `walk_specs.json`. |
| `npm run generate:walks` | `scripts/iso_sprites/synthesize_full_walk_cycles.py` | Synthesizes full multi-direction walk frames. |
| `npm run qa:walks` | `scripts/iso_sprites/qa_walk_cycles.py --strict` | Runs strict biomechanical QA checks on walk cycles. |
| `npm run generate:settlers` | *(chained)* | Runs choreography → walk synthesis → `animate_settlers.py` → `build_painted_atlases.py --units-only`. |
| `npm run extract:silhouettes` | `scripts/iso_sprites/extract_building_silhouettes.py` | Extracts building silhouettes into `src/iso/BuildingSilhouettes.ts`. |

Additional single-purpose helpers under `scripts/iso_sprites/`: `build_building_mechanisms.py`, `build_mill_rotors.py`, `build_ranch_animals.py`, `build_settler_idle_props.py`, `cutout_painted.py`, `cutout_faction_emblems.py`, `clean_building_bases.py`, `clean_ranch_bases.py`, `export_building_anim_specs.py`, and `qa_building_anims.py`.

---

## 4. Track 2 — Studio 3D-to-2D Pipeline v4 (`@3x` Cycles Overlay)

Studio Pipeline v4 is a deterministic headless **Blender 4.0 Cycles CPU** pipeline (`pipeline/`) that renders parametric 3D buildings and articulated settlers (or drop-in `.glb` overrides — see [art_src/meshes/README.md](../art_src/meshes/README.md)) into `@3x` supersampled sharded WebP/JSON atlases.

### Key Render & Packing Parameters (`pipeline/specs/pipeline_config.json`)

- **Scale & supersampling:** `scale: 3`, `supersample: 1.35`, dimetric ortho camera (`rotX: 60°`, `rotZ: 45°`, logical tile `64×32`)
- **Samples:** `32` buildings, `18` units, `20` mechanisms (denoised, warm sepia contour pass)
- **Sharding limits:** `<= 2048×2048 px`, `<= 1454 KB` WebP (`q=88..68` ladder)
- **Caching:** SHA-256 content-addressed render & processed-frame cache under gitignored `art_cache/` (`pipeline/cache.py`)

### Runtime Overlay Integration

[IsoSpriteBank.ts](../src/iso/IsoSpriteBank.ts) loads each faction's `@2x` painted atlases first, then seamlessly overlays any `@3x` v4 shards registered in the auto-generated [V4AssetRegistry.ts](../src/iso/V4AssetRegistry.ts) (written by `pipeline/sync_ts_specs.py` from `assets/sprites/v4_manifest.json`). Legacy `@2x` textures stay accessible in memory for Before/After Workbench comparisons.

### Full Roman Faction Set (100%)

- **26 buildings + 3 decorations + 4 mechanisms** (`buildings_romans_v4_{0..2}_atlas`): `bakery`, `barracks`, `brewery`, `butcher`, `castle`, `farm`, `fisherman`, `forester`, `fortress`, `healer`, `mill`, `mine`, `ranch`, `residence_m`, `residence_s`, `sawmill`, `smelter`, `stonecutter`, `storage`, `toolsmith`, `tower`, `vineyard`, `waterworks`, `weaponsmith`, `winery`, `woodcutter` (each with 3D `build_1..3` construction stages), plus `decor_small`, `decor_medium`, `decor_grand` and animated 3D mechanisms (`mill` sails/shadows, `sawmill` blade, `bakery_oven` fire, `mine` fire/minecart).
- **17 units** (`units_romans_v4_{0..8}{,_tunic}_atlas`): `settler`, `settler_carry`, `woodcutter`, `builder`, `farmer`, `geologist`, `miner`, plus all 5 escalating tiers of `swordsman` (`swordsman`, `swordsman_r1..r4`) and `archer` (`archer`, `archer_r1..r4`) (12-frame 5-dir walk, 8-frame 2-dir work on non-carrier roles, 4-frame idle, 4-frame crouch, 6-frame death, warm Mediterranean unit lighting in `scene_rig.py`, SSS skin shading in `materials.py`, unclipped player-color `PlayerMask` tunic luminance curve in `postprocess.py`, and sculpted pleats/rivets/lacing across `settler_builder.py`, `roman_unit_gear.py`, and `roman_soldier_ranks.py`).

### Directory Layout (`pipeline/`)

| Path | Responsibility |
| :--- | :--- |
| `pipeline/cli.py` | Unified CLI orchestrator (`materials`, `build`, `qa`). |
| `pipeline/schema.py` | JSON spec validation for `pipeline_config.json`, factions, buildings, and units. |
| `pipeline/cache.py` | SHA-256 cache stamps (`v4.3.0`) and cache directory helpers (`art_cache/`). |
| `pipeline/materials/build_materials.py` | Builds **22** seamless `512×512` PBR material sets (`albedo.png`, `normal.png`, `roughness.png`) under `art_src/materials/` — 12 architectural/shared sets (incl. rebuilt moiré-free `cloth_player_tunic` mapped to `[170..236]`) + 10 painterly character sets (`leather_roman_dark`, `leather_roman_tan`, `cloth_linen_warm`, `cloth_wool_dyed`, `straw_woven_hat`, `metal_roman_steel`, `metal_roman_bronze`, `metal_roman_gold`, `armor_roman_scale`, `hair_painterly`). |
| `pipeline/blender/` | `scene_rig.py` (with warm `is_unit=True` lighting rig), `materials.py` (box-projected PBR + SSS `skin()`), `building_primitives.py`, `building_builder.py`, `settler_builder.py`, `roman_unit_gear.py`, `roman_soldier_ranks.py`, `settler_anims.py`, `render_entry.py`. |
| `pipeline/postprocess.py` | Bilateral denoise, shadow feathering, warm-sepia micro-contours, warm unit color grade & unclipped tunic shading curve, trimming. |
| `pipeline/packer.py` | Row-shelf sharded `@3x` WebP/JSON packer and `v4_manifest.json` writer. |
| `pipeline/qa.py` | Strict automated QA gate and visual review sheet generator (`art_cache/qa/`). |
| `pipeline/sync_ts_specs.py` | Merges building sockets and regenerates `src/iso/V4AssetRegistry.ts`. |
| `pipeline/specs/` | Declarative JSON specs (`pipeline_config.json`, `factions/`, `buildings/`, `units/`). |

### CLI Commands

Requires Python 3.12 (Pillow, NumPy, SciPy) and **Blender 4.0** on `PATH` for rendering:

```bash
npm run asset:materials                                  # Rebuild seamless PBR material sets
npm run asset:build                                      # Build all configured v4 specs (cached)
npm run asset:build -- romans/mill --force --qa          # Force-rebuild a single asset & run QA
npm run asset:qa                                         # Strict QA gate + sheets in art_cache/qa/
```

Strict QA (`pipeline/qa.py --strict`) enforces:
1. Atlas byte/dimension budgets (`<= 1536 KB`, `<= 2048×2048 px`)
2. Zero frame-border clipping on outer 1px canvas border
3. Unit foot-contact grounding (`<= 1.5` logical px drift across walk/idle/crouch/work)
4. Tunic AOV mask coverage (`0.04..0.65`) with zero alpha bleed outside base silhouette
5. Finite building sockets and silhouette bounds
6. Walk cycle silhouette height CV (`<= 0.12`)

Outputs review sheets to `art_cache/qa/` (`qa_report.json`, `before_after_buildings.png`, `before_after_units.png`, `turntable_{role}.png`, `colors_10_{role}.png`, `scale_diorama_romans.png`).

---

## 5. Live Browser Asset Workbench (`/workbench`)

The Asset Workbench provides interactive Before/After inspection, 10-player-color testing, action/direction/frame scrubbing, construction-stage scrubbing, socket overlays, schema-validated spec editing, QA report viewing, and one-click **Save & Incremental Blender Re-render** with live hot-reload. Both `/workbench` (`/workbench/`) and legacy `/?workbench=1` are supported via [workbenchRoute.ts](../src/workbench/workbenchRoute.ts).

### Running the Workbench

- **Local dev server:**
  ```bash
  npm run dev
  # Open http://localhost:3000/workbench (or http://localhost:3000/?workbench=1)
  ```
- **Standalone Node API server** (default `http://127.0.0.1:8769/api/workbench`, configurable via `WORKBENCH_HOST`, `WORKBENCH_PORT`, `WORKBENCH_ROOT`):
  ```bash
  npm run workbench:server   # node scripts/workbench-server.mjs
  ```
- **Docker / Docker Compose (opt-in, single port `:80`):**
  ```bash
  WORKBENCH_ENABLED=true docker compose up -d
  # Open http://localhost:8766/workbench (or http://localhost:8766/?workbench=1)
  ```
  The Ubuntu 24.04 container bundles Blender 4.0 Cycles CPU, Python 3 (`numpy`, `scipy`, `pillow`), `pipeline/`, and `art_src/materials/`, running `scripts/workbench-server.mjs` strictly on loopback `127.0.0.1:${WORKBENCH_PORT:8769}` behind Caddy `/api/workbench` & `/api/workbench/*` (`15m` timeout) when `WORKBENCH_ENABLED=true`. Uncomment the `volumes:` block in [docker-compose.yml](../docker-compose.yml) to persist `/opt/sce/workbench/pipeline/specs`, `/opt/sce/workbench/art_src/meshes`, and `/opt/sce/workbench/art_cache`.

### Frontend & Backend Endpoints

- **Frontend:** `src/workbench/{AssetWorkbench.tsx,WorkbenchStage.ts,workbenchRoute.ts,workbench.css}` (lazy-loaded in [src/main.ts](../src/main.ts) when `isWorkbenchRoute(window.location)` matches).
- **Backend API:** [workbench_api.mjs](../scripts/workbench_api.mjs) powers both `vite dev` middleware ([vite.config.ts](../vite.config.ts)) and standalone [workbench-server.mjs](../scripts/workbench-server.mjs) (excluded from the production Vite bundle `dist/`):
  - `GET /api/workbench/status`
  - `GET /api/workbench/catalog`
  - `GET /api/workbench/spec/:category/:faction/:id`
  - `PUT /api/workbench/spec/:category/:faction/:id` *(validated via `pipeline/schema.py`)*
  - `POST /api/workbench/rebuild` *(runs `pipeline/cli.py build ... --qa`)*
  - `POST /api/workbench/qa` *(runs automated QA gate & regenerates review sheets)*
  - `GET /api/workbench/qa-image/:filename`

When **both** `MCP_ENABLED=true` and `WORKBENCH_ENABLED=true`, the MCP server also exposes 8 `workbench_*` tools and 2 `sce://workbench/*` resources — see [MCP_SERVER.md](MCP_SERVER.md).

---

## 6. Track 3 — Offline Audio Pipeline (`.ogg` Vorbis)

```bash
npm run generate:audio   # python3 scripts/audio_pipeline/build_all.py
```

Requires Python 3.12, **FluidSynth** with a General MIDI SoundFont (`.sf2`), and **FFmpeg**. Runs 4 stages:

1. `compose_music.py` — renders `8` `.ogg` music tracks (`6` faction themes + menu theme + skirmish tension)
2. `build_ambience.py` — renders `4` seamless 18s stereo biome loops (`meadow`, `forest`, `water`, `mountain`) + `4` bird calls
3. `build_sfx.py` — synthesizes `41` UI and world Foley `.ogg` cues (physical DSP + FluidSynth)
4. `verify_audio_qa.py` — runs FFmpeg round-trip checks and spectrogram QA

At runtime, [SoundManager.ts](../src/audio/SoundManager.ts) manages separate gain buses (`master` with protective compressor → `ui`, `sfx`, `ambience`, `music`), round-robin variant playback and micro-pitch humanization ([AudioCatalog.ts](../src/audio/AudioCatalog.ts)), streaming music ([MedievalMusic.ts](../src/audio/MedievalMusic.ts)), biome cross-fading ([NatureAmbience.ts](../src/audio/NatureAmbience.ts)), spatial distance/panning ([AudioEcology.ts](../src/game/AudioEcology.ts)), and Web Audio Foley fallback ([FoleySynth.ts](../src/audio/FoleySynth.ts)).

---

## 7. Build-Time Validator (`npm run validate:assets`)

[validate_assets.mjs](../scripts/validate_assets.mjs) runs as part of `npm run check`, `npm run check:full`, and Docker Stage 1 builds. It scans `src/app/AssetManifest.ts`, `src/iso/V4AssetRegistry.ts`, `src/ui/styles.css`, and `index.html`, verifies every referenced `/sprites/`, `/ui/`, `/nations/`, and `/audio/` asset exists under `assets/`, validates file headers (`RIFF/WEBP`, `OggS`) and atlas JSON schema (`frames`, `meta.image`), and enforces the mobile byte budgets listed in §2.

---

## 8. Building Guild-Sign & Icon Pipeline

Every build-menu icon and in-world building plaque shares one single source of truth so UI cards ([BuildPanel.tsx](../src/ui/BuildPanel.tsx), [SelectionPanel.tsx](../src/ui/SelectionPanel.tsx)) and building textures match per tribe (`romans`, `vikings`, `incas`, `egyptians`, `ottomans`, `greeks`).

### Source & Config Files

| Path | Responsibility |
| :--- | :--- |
| `art_src/icons/frames/{faction}.png` | 6 empty `256×256` RGBA faction plaque frames (style-matched to `assets/ui/emblems/`). |
| `art_src/icons/motifs/{icon_id}.png` | 39 painterly `256×256` RGBA craft/building motifs (shared across tribes). |
| `scripts/iso_sprites/building_icons_spec.json` | Grid layout (`8×5` @ `96×96`), faction interior framing/tint/shadow, icon list, procedural fallbacks, and `BuildingType`/sprite override maps. |
| `scripts/iso_sprites/extract_icon_sources.py` | Cutout extractor supporting `--add-motif`, `--add-frame`, and `--faction-override` when adding new art sheets. |
| `scripts/iso_sprites/build_building_icons.py` | Deterministic compiler emitting `assets/ui/building_icons_{faction}.{webp,json}` (`<= 128 KB`, auto quality ladder) and regenerating [BuildingIconRegistry.ts](../src/ui/BuildingIconRegistry.ts). |
| `scripts/iso_sprites/guild_signs.py` | 2:1 isometric affine-shear plaque compositor (`sw` `+0.46` / `se` `-0.46`) with doorway-derived auto-placement, opaque wall-alpha checks, and obstacle avoidance. |
| `scripts/iso_sprites/building_sign_anchors.json` | Optional per-building `{ x, y, side, size }` overrides for `@2x` painted buildings. |
| `pipeline/blender/building_primitives.py` (`add_guild_sign`) | 3D UV-mapped Blender plaque mounted on finished Roman v4 buildings via `spec.signPlacement` or `_resolve_roman_sign_placement` in `pipeline/blender/building_builder.py`, emitting `sockets["sign"]`. |

### Commands

```bash
npm run generate:icons             # Rebuild 6 UI icon sheets + src/ui/BuildingIconRegistry.ts
npm run generate:buildings:signs   # Rebuild icons + @2x painted building atlases with signs + anim specs + silhouettes
```

### Adding a New Building in the Future

1. Extract a painterly motif PNG (`--add-motif <id>`) into `art_src/icons/motifs/` (or rely on `fallbackShape` in `building_icons_spec.json` for instant bootstrapping).
2. Add the icon entry and `buildingTypeMap` / `buildingSpriteMap` (and any `faction*Overrides`) to `scripts/iso_sprites/building_icons_spec.json`.
3. Run `npm run generate:buildings:signs` to update all 6 UI sheets, `BuildingIconRegistry.ts`, `@2x` painted building atlases (raw `art_src/painted/buildings/*.webp` stay untouched), and non-v4 `sign` sockets.
4. For Blender Studio v4 buildings, optionally specify `"iconId"` and `"signPlacement": { "side": "sw"|"se", "pos": [x, y, z], "size": 0.26 }` in the building's JSON spec under `pipeline/specs/buildings/`, then run `npm run asset:build -- <faction>/<id> --finished-only --force --qa`.
5. For multi-variant buildings sharing one base sprite (like `CoalMine`/`IronOreMine`/`GoldMine` or `IronSmelter`/`GoldSmelter`), add the `BuildingType` to `VARIANT_SIGN_BUILDINGS` in [BuildingAnimRenderer.ts](../src/iso/BuildingAnimRenderer.ts) so the runtime overlays the exact variant plaque onto `spec.sign`.
6. Bump `ASSET_VERSION` in [AssetManifest.ts](../src/app/AssetManifest.ts) and run `npm run check`.

---

## 9. 5-Tier Soldier Rank Asset Pipeline (`Stufe 1..5`)

Both combat classes (`swordsman` and `archer`) across all 6 playable tribes (`romans`, `vikings`, `incas`, `egyptians`, `ottomans`, `greeks`) ship dedicated escalating assets for all 5 soldier ranks (**60 distinct soldier designs**), transitioning visually from humble iron/wood levies (Tier 1) through bronze/leather (Tier 2), steel/crested (Tier 3), gilded officers with capes & plumes (Tier 4), to royal gold-armored generals (Tier 5):

- **Painterly `@2x` source cutouts:** `art_src/painted/units/{faction}/{cls}{,_r1.._r4}_{front,back}.webp` extracted from `2×5` `#FF00FF` contact sheets by `scripts/iso_sprites/extract_soldier_ranks.py` (connected-component body assignment prevents overlapping weapon tips from clipping into neighbors; `split_player_tunic` keeps all 10 player colors crisp).
- **Painterly `@2x` runtime atlases:** Built via `npm run generate:soldiers` (`scripts/iso_sprites/build_soldier_rank_atlases.py`), refreshing base `units_{faction}_*` (`150` + `540` frames) and emitting 4 lazy-loaded ranked sheets per tribe: `assets/sprites/soldiers_{faction}_{,tunic_,walk_,walk_tunic_}atlas.{webp,json}` (`144` non-walk + `480` walk frames, `<= 1420 KB` mobile budget).
- **Studio Pipeline v4 (`@3x` Cycles, Romans):** `pipeline/blender/roman_soldier_ranks.py` builds 10 escalating 3D Roman soldier models (`swordsman`, `swordsman_r1..r4`, `archer`, `archer_r1..r4`) driven by `outfit.soldierTier` (`1..5`) and `outfit.soldierClass` in `pipeline/specs/units/romans/*.json`.
- **UI Portraits (`5×2` @ `96×96 px`):** `assets/ui/soldier_portraits_{faction}.{webp,json}` (`<= 128 KB`, `~20–24 KB` each) tinted to each tribe's signature color with rank-tiered frame borders, rendered via [SoldierPortrait.tsx](../src/ui/SoldierPortrait.tsx) in `CastleMilitaryPanel.tsx` and `SelectionPanel.tsx`.
- **Runtime lookup:** `resolveRankedUnitRole()` (`src/iso/IsoAnimationMath.ts`) + `IsoSpriteBank.ts` (`FACTION_SOLDIER_ATLASES`) resolve ranked sprites with graceful fallback to Rank 0; `IsoWorldRenderer.ts` lifts floating rank badges above sculpted/painted crests & plumes.
