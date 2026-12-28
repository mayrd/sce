# Tribes & Nations Reference — Settlers Couch Edition (SCE)

SCE features **6 playable tribes** (`HUMAN_NATIONS` / `COUCH_NATIONS` / `SPRITE_BUILDING_NATIONS` in [AssetManifest.ts](../src/app/AssetManifest.ts) and [CouchMatchSetup.ts](../src/game/CouchMatchSetup.ts)), **10 independent player colors**, and 2 additional registry-only legacy nation manifests retained for *Settlers IV History Edition* completeness testing.

For the immutable *Settlers IV History Edition* baseline data table, see [BASE.md](../BASE.md).

---

## 1. Playable Tribes (6)

All 6 playable tribes ship with bespoke `@2x` painterly building atlases, unit + walk + tunic-mask atlases, heraldic shield emblems (`assets/ui/emblems/*.webp`), bespoke faction border stones (*Grenzsteine*), 3 monument (*Zierobjekte*) tiers, and a dedicated `.ogg` soundtrack.

| Tribe (`id`) | Tagline | Default Color | Starting Stockpile Bonus (`CouchMatchSetup.ts`) | Livestock Ranch (`buildCategories.ts`) | Tower Medicine & General Drink (`TowerMedicine.ts` / `SoldierRanks.ts`) | Monuments / *Zierobjekte* (`Decorations.ts`: Small / Medium / Grand) | Soundtrack (`AUDIO_MUSIC`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Romans** (`romans`) | Stone & Bread | `#e5534b` | Baseline (`24` Wood, `18` Planks, `18` Stone, `10` Bread, `4` Iron/Coal/Weapons/Gold) | Sheep Ranch (`SheepRanch`) | Vineyard → Grapes → Winery → **Wine** | Marble Bust / Roman Obelisk / Triumphal Arch | `music_romans_pastoral.ogg` |
| **Vikings** (`vikings`) | Timber & Mead | `#4ea1ff` | Extra Timber (`30` Wood, `22` Planks) | Pig Ranch (`PigRanch`) | Apiary → Honey → Mead Brewery → **Mead** | Standing Stone / Axe Statue / Dragon Ship Prow | `music_vikings_nordic.ogg` |
| **Incas** (`incas`) | Terraces & Gold | `#2db87a` | Extra Stone & Gold (`26` Stone, `8` Gold) | Goat Ranch (`GoatRanch`) *(manifest metadata: `llama`)* | Agave Farm → Agave → Distillery → **Tequila** *(manifest metadata: `maize` → `chicha`)* | Intihuatana Stela / Condor Statue / Golden Sun Disc | `music_incas_andes.ogg` |
| **Egyptians** (`egyptians`) | Pyramids & Nile | `#e8b838` | Extra Stone & Food (`24` Stone, `14` Bread) | Goat Ranch (`GoatRanch`) | Vineyard → Grapes → Winery → **Wine** *(manifest metadata: `dates` → `date_beer`)* | Lotus Pillar / Sphinx Statue / Golden Obelisk | `music_egyptians_nile.ogg` |
| **Ottomans** (`ottomans`) | Domes & Steel | `#c93b6b` | Extra Industry & Arms (`6` Iron, `6` Coal, `6` Weapons) | Sheep Ranch (`SheepRanch`) | Vineyard → Grapes → Winery → **Wine** *(manifest metadata: `coffee` → `spiced_coffee` + `gunpowder`)* | Iznik Fountain / Crescent Stela / Sultan's Pavilion | `music_ottomans_bazaar.ogg` |
| **Greeks** (`greeks`) | Marble & Phalanx | `#3b9ed8` | Extra Construction & Gold (`20` Planks, `22` Stone, `6` Gold) | Goat Ranch (`GoatRanch`) | Vineyard → Grapes → Winery → **Wine** *(manifest metadata: `olives` → `olive_oil`)* | Doric Pillar / Owl Statue / Marble Temple Arch | `music_greeks_aegean.ogg` |

> **Note on gameplay vs. manifest metadata:** In the streamlined Couch Edition simulation (`buildCategories.ts`, `TowerMedicine.ts`), **Egyptians**, **Ottomans**, and **Greeks** currently share the **Wine** medicine/promotion chain, and **Incas** use **Goat Ranch** + **Agave/Tequila** buildings in gameplay. Each tribe's `assets/nations/{id}/nation.json` manifest records its distinct cultural flavor metadata (for example `llama`, `maize`/`chicha`, `dates`/`date_beer`, `coffee`/`spiced_coffee`, `olives`/`olive_oil`, and `gunpowder`) for validation and future economy expansion.

### Monument (*Zierobjekte*) Costs & Combat Bonus

All tribes share identical tier costs and global combat strength bonuses in [Decorations.ts](../src/game/Decorations.ts):

| Tier | Planks | Stone | Gold | Combat Bonus |
| :--- | :---: | :---: | :---: | :---: |
| `small` | 1 | 1 | 1 | +1 |
| `medium` | 2 | 3 | 2 | +2 |
| `grand` | 3 | 5 | 3 | +3 |

### Legacy `'mayans'` Migration

**Incas** (`incas`) replaced the legacy `'mayans'` identifier in SCE. Both `normalizeCouchNation()` ([CouchMatchSetup.ts](../src/game/CouchMatchSetup.ts)) and `spriteNationKey()` ([AssetManifest.ts](../src/app/AssetManifest.ts)), as well as `DecorationManager.deserialize()` and `GameLoop` load normalization, automatically migrate saved/untrusted `'mayans'` IDs to `'incas'`.

---

## 2. Selectable Player Colors (10)

Player colors are independent of tribe selection (`PLAYER_COLORS` in [AssetManifest.ts](../src/app/AssetManifest.ts)). Every seat in Solo or Couch Multiplayer picks a distinct color ID (`1..10`), which tints:

- Unit tunics and capes via `_tunic` mask atlases
- Grounded building front player flags
- Territory border stones (*Grenzsteine*) and overlays
- Minimap markers and lobby badges

| ID | Name | Hex |
| :---: | :--- | :--- |
| `1` | Crimson | `#e5534b` |
| `2` | Azure | `#4ea1ff` |
| `3` | Emerald | `#3ec985` |
| `4` | Gold | `#f2b84b` |
| `5` | Violet | `#a864ff` |
| `6` | Orange | `#ff7f32` |
| `7` | Turquoise | `#22d3ee` |
| `8` | Rose | `#f462b0` |
| `9` | Ivory | `#eef2f7` |
| `10` | Obsidian | `#454d5e` |

---

## 3. Faction Art & Pipeline Status

| Tribe | `@2x` Painted Building Atlas | `@2x` Painted Unit + Walk + Tunic Atlases | Emblem & Border Stones | Music Track | Studio Pipeline v4 (`@3x` Cycles Overlay) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Romans** | ✅ | ✅ | ✅ | ✅ | ✅ Vertical slice (`10` buildings + `5` units) |
| **Vikings** | ✅ | ✅ | ✅ | ✅ | Planned (uses `@2x` painted atlases) |
| **Incas** | ✅ | ✅ | ✅ | ✅ | Planned (uses `@2x` painted atlases) |
| **Egyptians** | ✅ | ✅ | ✅ | ✅ | Planned (uses `@2x` painted atlases) |
| **Ottomans** | ✅ | ✅ | ✅ | ✅ | Planned (uses `@2x` painted atlases) |
| **Greeks** | ✅ | ✅ | ✅ | ✅ | Planned (uses `@2x` painted atlases) |

See [ASSET_PIPELINE.md](ASSET_PIPELINE.md) for how `@2x` painted atlases and `@3x` Studio Pipeline v4 shards combine at runtime.

---

## 4. Registry-Only / Legacy Nation Packs (`trojans`, `dark`)

Two additional manifests exist under `assets/nations/` and are registered in `NationRegistry` / `NationLoader` (`8` total manifests, cross-checked against [BASE.md](../BASE.md) by [NationBASECompleteness.test.ts](../src/__tests__/NationBASECompleteness.test.ts)):

| Tribe (`id`) | Legacy `NationType` | Status in SCE |
| :--- | :---: | :--- |
| **Trojans** (`trojans`) | `3` | Registry-only (not selectable in Solo, Campaign, or Couch Multiplayer). `spriteNationKey()` maps `'trojans'` to `'romans'`. |
| **Dark Tribe** (`dark`) | `4` | Registry-only NPC metadata (not selectable in Solo, Campaign, or Couch Multiplayer). `spriteNationKey()` maps `'dark'` to `'romans'`. |

Neither `trojans` nor `dark` currently has bespoke `@2x` painted atlases, UI emblems, or music tracks under `assets/`.

---

## 5. Relationship to `BASE.md`

[BASE.md](../BASE.md) is kept immutable as the authoritative *Settlers IV History Edition* reference table (buildings, resources, settlers, and tutorial notes) used by `NationBASECompleteness.test.ts` and gameplay economy specs. SCE adapts and expands that baseline into 6 playable tribes with streamlined mobile-friendly Couch Edition production chains.
