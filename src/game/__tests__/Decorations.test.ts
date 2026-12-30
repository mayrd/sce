/**
 * Unit tests for Settlers IV Faction Decorations (Zierobjekte)
 * and Combat Strength (Kampfkraft) integration.
 */

import { Map as GameMap } from '../Map';
import { Economy } from '../Economy';
import {
  DecorationManager,
  getDecorationsForNation,
} from '../Decorations';
import { executeGameCommand } from '../CommandExecutor';
import { createRomanSkirmish, PLAYER_ID } from '../SkirmishSetup';
import { evaluateVictoryCondition } from '../VictoryConditions';
import { PlayableNation } from '../../app/AssetManifest';
import { Terrain } from '../types';
import { BuildingType, ResourceType } from '../../economy/types';

function makeOwnedGrassMap(size = 20): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y)!;
      tile.terrain = Terrain.Grass;
      tile.territory = x < 14 ? 1 : 0;
    }
  }
  return map;
}

describe('Faction Decorations (Zierobjekte)', () => {
  it('provides 3 localized monuments per playable nation with ascending courage bonuses', () => {
    const nations: PlayableNation[] = ['romans', 'vikings', 'incas', 'egyptians', 'ottomans', 'greeks', 'trojans'];
    for (const nation of nations) {
      const specs = getDecorationsForNation(nation);
      expect(specs).toHaveLength(3);
      expect(specs.map((s) => s.combatBonus)).toEqual([1, 2, 3]);
      expect(specs.map((s) => s.courageBonus)).toEqual([5, 10, 15]);
      for (const spec of specs) {
        expect(spec.names.en.length).toBeGreaterThan(0);
        expect(spec.names.de.length).toBeGreaterThan(0);
        expect(spec.names.fr.length).toBeGreaterThan(0);
        expect(spec.names.es.length).toBeGreaterThan(0);
      }
    }
  });

  it('validates territory, resources, deducts costs, boosts Economy.getCourage, and serializes cleanly', () => {
    const map = makeOwnedGrassMap(20);
    const eco = new Economy();
    eco.storageCapacity = 200;
    eco.addResource(ResourceType.Planks, 10);
    eco.addResource(ResourceType.Stone, 10);
    eco.addResource(ResourceType.Gold, 5);

    const mgr = new DecorationManager();

    // Outside territory rejected
    expect(mgr.placeDecoration('small', 'romans', 16, 10, 1, eco, map).ok).toBe(false);

    // Inside territory succeeds
    const res1 = mgr.placeDecoration('medium', 'vikings', 6, 6, 1, eco, map);
    expect(res1.ok).toBe(true);
    expect(res1.decoration?.combatBonus).toBe(2);
    expect(res1.decoration?.courageBonus).toBe(10);
    expect(eco.getResource(ResourceType.Gold)).toBe(3);

    // Overlapping placement rejected
    expect(mgr.placeDecoration('small', 'vikings', 6, 6, 1, eco, map).ok).toBe(false);

    // Economy courage reflects legacy decorationCourageBonus
    eco.tick(1.0);
    expect(eco.decorationCourageBonus).toBe(10);
    expect(eco.getCourage(1)).toBe(10);

    // Round-trip serialization
    const restored = new DecorationManager();
    restored.deserialize(mgr.serialize());
    expect(restored.getDecorations()).toHaveLength(1);
    expect(restored.getTotalCombatBonus(1)).toBe(2);
    expect(restored.getTotalCourageBonus(1)).toBe(10);
    expect(restored.getDecorations()[0]?.courageBonus).toBe(10);
  });

  it('builds decorations via tryPlaceBuilding, deferred carrier delivery (Planks/Stone/Gold), and builders', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    const planksBefore = loop.economy.getResource(ResourceType.Planks, PLAYER_ID);
    const stoneBefore = loop.economy.getResource(ResourceType.Stone, PLAYER_ID);
    const goldBefore = Math.max(loop.economy.getResource(ResourceType.Gold, PLAYER_ID), 2);
    loop.economy.resources[ResourceType.Gold] = goldBefore;
    castle.inputBuffer[ResourceType.Gold] = goldBefore;
    loop.economy.tick(1.0);
    const baseStrength = loop.economy.combatStrength;
    const baseCourage = loop.economy.getCourage(PLAYER_ID);

    // Pick a free grass tile near the Castle
    let spot: { x: number; y: number } | null = null;
    for (let dy = 3; dy <= 7 && !spot; dy++) {
      for (let dx = -4; dx <= 4 && !spot; dx++) {
        const tx = Math.floor(castle.x) + dx;
        const ty = Math.floor(castle.y) + dy;
        const tile = loop.map.get(tx, ty);
        if (tile && tile.territory === PLAYER_ID && tile.terrain === Terrain.Grass && loop.map.isBuildable(tx, ty)) {
          const probe = executeGameCommand(loop, PLAYER_ID, {
            tick: 0,
            type: 'place_decoration',
            payload: { tier: 'small', x: tx, y: ty },
          });
          if (probe.ok) {
            spot = { x: tx, y: ty };
          }
        }
      }
    }
    expect(spot).not.toBeNull();

    const decorBuilding = loop.economy.getBuildingAt(spot!.x, spot!.y)!;
    expect(decorBuilding).toBeDefined();
    expect(decorBuilding.kind).toBe(BuildingType.DecorSmall);
    expect(decorBuilding.constructionProgress).toBe(0);
    expect(decorBuilding.constructionDeferredPayment).toBe(true);
    expect(loop.constructionManager.sites.has(decorBuilding.index)).toBe(true);

    // Deferred payment: zero resources deducted up front
    expect(loop.economy.getResource(ResourceType.Planks, PLAYER_ID)).toBe(planksBefore);
    expect(loop.economy.getResource(ResourceType.Stone, PLAYER_ID)).toBe(stoneBefore);
    expect(loop.economy.getResource(ResourceType.Gold, PLAYER_ID)).toBe(goldBefore);

    // Incomplete decoration grants 0 courage bonus and 0 monument victory progress
    loop.economy.tick(1.0);
    expect(loop.economy.getCourage(PLAYER_ID)).toBe(baseCourage);
    expect(loop.economy.combatStrength).toBe(baseStrength);
    expect(evaluateVictoryCondition('monument', loop, 'en').snapshot.progress).toBe('0/5');

    // Run simulation until carriers deliver Planks + Stone + Gold and a builder finishes the monument
    for (let i = 0; i < 600 && decorBuilding.constructionProgress < 1.0; i++) {
      loop.update(0.4);
    }
    expect(decorBuilding.constructionProgress).toBe(1.0);
    expect(loop.constructionManager.sites.has(decorBuilding.index)).toBe(false);
    expect(loop.economy.getResource(ResourceType.Planks, PLAYER_ID)).toBe(planksBefore - 1);
    expect(loop.economy.getResource(ResourceType.Stone, PLAYER_ID)).toBe(stoneBefore - 1);
    expect(loop.economy.getResource(ResourceType.Gold, PLAYER_ID)).toBe(goldBefore - 1);

    // Completed monument grants +5 Courage (no duplicate legacy combatStrength bonus) and counts toward Monument Victory
    loop.economy.tick(1.0);
    expect(loop.economy.getCourage(PLAYER_ID)).toBe(baseCourage + 5);
    expect(loop.economy.combatStrength).toBe(baseStrength);
    expect(evaluateVictoryCondition('monument', loop, 'en').snapshot.progress).toBe('1/5');

    // Stacks additively with sacrificed Offerings
    loop.economy.grantCourageFromOffering(PLAYER_ID, 1);
    expect(loop.economy.getCourage(PLAYER_ID)).toBe(baseCourage + 15);

    // Demolishing removes the +5 monument Courage bonus while keeping Offering Courage
    const demo = loop.economy.demolishBuilding(decorBuilding.index);
    expect(demo.ok).toBe(true);
    loop.economy.tick(1.0);
    expect(loop.economy.getCourage(PLAYER_ID)).toBe(baseCourage + 10);
  });

  it('places medium and grand monuments via place_building and migrates legacy saved decorations', () => {
    const loop = createRomanSkirmish({ width: 64, height: 64 });
    const castle = loop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
    let placedGrand = false;
    for (let dy = 3; dy <= 8 && !placedGrand; dy++) {
      for (let dx = -5; dx <= 5 && !placedGrand; dx++) {
        const tx = Math.floor(castle.x) + dx;
        const ty = Math.floor(castle.y) + dy;
        const res = executeGameCommand(loop, PLAYER_ID, {
          tick: 0,
          type: 'place_building',
          payload: { kind: BuildingType.DecorGrand, x: tx, y: ty },
        });
        if (res.ok) {
          placedGrand = true;
          const b = loop.economy.getBuilding(Number(res.data!.buildingIndex))!;
          expect(b.kind).toBe(BuildingType.DecorGrand);
          expect(b.constructionProgress).toBe(0);
          expect(loop.constructionManager.sites.get(b.index)?.requiredMaterials).toEqual([
            { resource: ResourceType.Planks, amount: 3 },
            { resource: ResourceType.Stone, amount: 5 },
            { resource: ResourceType.Gold, amount: 3 },
          ]);
        }
      }
    }
    expect(placedGrand).toBe(true);

    // Verify legacy save migration converts DecorationManager items to completed BuildingData without double-counting
    const { SaveManager } = require('../../core/SaveManager');
    const prevLS = (globalThis as { localStorage?: Storage }).localStorage;
    const store = new Map<string, string>();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; },
    } as Storage;
    try {
      const legacyLoop = createRomanSkirmish({ width: 64, height: 64 });
      const lc = legacyLoop.economy.buildings.find((b) => b.ownerId === PLAYER_ID && b.kind === BuildingType.Castle)!;
      legacyLoop.decorations.deserialize({
        nextId: 2,
        items: [
          {
            id: 1,
            tier: 'medium',
            nation: 'romans',
            x: Math.floor(lc.x) + 5,
            y: Math.floor(lc.y) + 5,
            ownerId: PLAYER_ID,
            combatBonus: 2,
          },
        ],
      });
      expect(legacyLoop.save(0, 'romans')).toBe(true);
      const saveData = SaveManager.load(0)!;
      const restored = createRomanSkirmish({ width: 64, height: 64 });
      restored.applySaveData(saveData);
      expect(restored.decorations.getDecorations()).toHaveLength(0);
      const migrated = restored.economy.getBuildingAt(Math.floor(lc.x) + 5, Math.floor(lc.y) + 5)!;
      expect(migrated).toBeDefined();
      expect(migrated.kind).toBe(BuildingType.DecorMedium);
      expect(migrated.constructionProgress).toBe(1.0);
      expect(evaluateVictoryCondition('monument', restored, 'en').snapshot.progress).toBe('1/5');
      restored.economy.tick(1.0);
      expect(restored.economy.decorationCombatBonus).toBe(0);
      expect(restored.economy.decorationCourageBonus).toBe(0);
      expect(restored.economy.getCourage(PLAYER_ID)).toBe(10);
    } finally {
      if (prevLS === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        (globalThis as { localStorage?: Storage }).localStorage = prevLS;
      }
    }
  });
});
