import {
  BuildingType,
  ResourceType,
  buildingInputs,
  buildingOutputs,
  productionInterval,
} from '../../economy/types';
import { DiplomacyManager } from '../Diplomacy';
import { Economy, type BuildingData } from '../Economy';
import { Map as GameMap } from '../Map';
import {
  COURAGE_PER_OFFERING,
  LARGE_TEMPLE_RITUAL_TICKS,
  MAX_COURAGE_SCORE,
  TEMPLE_SPECS,
  getCourageAttackBonusPct,
  getCourageAttackMultiplier,
  getCourageCritBonus,
  getCourageDefenseBonusPct,
  getCourageDefenseMultiplier,
  getSmallTempleInputsForNation,
  getTempleSpec,
  hasTempleChainForNation,
} from '../TempleCourage';
import { computeSoldierHitDamage } from '../SoldierRanks';
import { tickTowerArcherFire, type TowerProjectileEvent } from '../TowerWarfare';
import { Unit } from '../Unit';
import { UnitManager } from '../UnitManager';
import { Terrain, UnitKind, UnitState } from '../types';
import { tickWorkerActivity, type WorkerVisualEvent } from '../WorkerActivity';

function claimArea(map: GameMap, cx: number, cy: number, radius: number, ownerId: number): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tile = map.get(cx + dx, cy + dy);
      if (tile) {
        tile.terrain = Terrain.Grass;
        tile.territory = ownerId;
      }
    }
  }
}

function placeCompletedBuilding(
  economy: Economy,
  map: GameMap,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
): BuildingData {
  claimArea(map, x, y, 4, ownerId);
  economy.addResource(ResourceType.Planks, 20, ownerId);
  economy.addResource(ResourceType.Stone, 20, ownerId);
  const b = economy.tryPlaceBuilding(kind, x, y, map, ownerId);
  if (!b) throw new Error(`Failed to place building ${kind} at (${x}, ${y})`);
  b.constructionProgress = 1.0;
  b.isActive = true;
  return b;
}

describe('Offering & Courage Temple Chain', () => {
  test('defines faction-specific SmallTemple recipes and culturally authentic temple names', () => {
    expect(hasTempleChainForNation('romans')).toBe(true);
    expect(hasTempleChainForNation('vikings')).toBe(false);
    expect(hasTempleChainForNation('egyptians')).toBe(false);

    expect(getSmallTempleInputsForNation('romans')).toEqual([
      { resource: ResourceType.Wine, amount: 1 },
      { resource: ResourceType.Livestock, amount: 1 },
      { resource: ResourceType.Gold, amount: 1 },
    ]);
    expect(getSmallTempleInputsForNation('vikings')).toEqual([
      { resource: ResourceType.Mead, amount: 1 },
      { resource: ResourceType.Livestock, amount: 1 },
      { resource: ResourceType.Gold, amount: 1 },
    ]);
    expect(getSmallTempleInputsForNation('incas')).toEqual([
      { resource: ResourceType.Tequila, amount: 1 },
      { resource: ResourceType.Livestock, amount: 1 },
      { resource: ResourceType.Gold, amount: 1 },
    ]);

    expect(getTempleSpec('romans', BuildingType.SmallTemple).de).toBe('Opferschrein');
    expect(getTempleSpec('romans', BuildingType.LargeTemple).de).toBe('Pantheon');
    expect(getTempleSpec('egyptians', BuildingType.LargeTemple).de).toBe('Pyramide');
    expect(TEMPLE_SPECS.egyptians.large.en).toContain('Pyramid');

    expect(buildingInputs(BuildingType.SmallTemple)).toEqual([
      { resource: ResourceType.Wine, amount: 1 },
      { resource: ResourceType.Livestock, amount: 1 },
      { resource: ResourceType.Gold, amount: 1 },
    ]);
    expect(buildingOutputs(BuildingType.SmallTemple)).toEqual([
      { resource: ResourceType.Offering, amount: 1 },
    ]);
    expect(buildingInputs(BuildingType.LargeTemple)).toEqual([
      { resource: ResourceType.Offering, amount: 1 },
    ]);
    expect(buildingOutputs(BuildingType.LargeTemple)).toEqual([]);
    expect(productionInterval(BuildingType.LargeTemple)).toBe(LARGE_TEMPLE_RITUAL_TICKS);
    expect(LARGE_TEMPLE_RITUAL_TICKS).toBe(150);
  });

  test('SmallTemple consumes faction Drink + Livestock + Gold to produce Offering (passive Economy.tick)', () => {
    const map = new GameMap(40, 40);
    const economy = new Economy();
    economy.nationResolver = (id) => (id === 2 ? 'vikings' : 'romans');

    const romanTemple = placeCompletedBuilding(economy, map, BuildingType.SmallTemple, 10, 10, 1);
    romanTemple.assignedSettlers = [101];
    economy.addResource(ResourceType.Wine, 1, 1);
    economy.addResource(ResourceType.Livestock, 1, 1);
    economy.addResource(ResourceType.Gold, 1, 1);
    romanTemple.inputBuffer[ResourceType.Wine] = 1;
    romanTemple.inputBuffer[ResourceType.Livestock] = 1;
    romanTemple.inputBuffer[ResourceType.Gold] = 1;

    const vikingTemple = placeCompletedBuilding(economy, map, BuildingType.SmallTemple, 24, 24, 2);
    vikingTemple.assignedSettlers = [202];
    economy.addResource(ResourceType.Mead, 1, 2);
    economy.addResource(ResourceType.Livestock, 1, 2);
    economy.addResource(ResourceType.Gold, 1, 2);
    vikingTemple.inputBuffer[ResourceType.Mead] = 1;
    vikingTemple.inputBuffer[ResourceType.Livestock] = 1;
    vikingTemple.inputBuffer[ResourceType.Gold] = 1;

    const beforeRoman = economy.getResource(ResourceType.Offering, 1);
    const beforeViking = economy.getResource(ResourceType.Offering, 2);

    for (let i = 0; i < 25; i++) {
      economy.tick(1.0);
    }

    expect(economy.getResource(ResourceType.Offering, 1)).toBe(beforeRoman + 1);
    expect(economy.getResource(ResourceType.Offering, 2)).toBe(beforeViking + 1);
    expect(romanTemple.inputBuffer[ResourceType.Wine]).toBe(0);
    expect(romanTemple.inputBuffer[ResourceType.Livestock]).toBe(0);
    expect(romanTemple.inputBuffer[ResourceType.Gold]).toBe(0);
    expect(vikingTemple.inputBuffer[ResourceType.Mead]).toBe(0);
  });

  test('LargeTemple converts 1 Offering into +10 Courage over 150 ticks (passive & WorkerActivity) and caps at 100', () => {
    const map = new GameMap(32, 32);

    // Passive fallback via Economy.tick
    const passiveEco = new Economy();
    const passiveTemple = placeCompletedBuilding(passiveEco, map, BuildingType.LargeTemple, 12, 12, 1);
    passiveTemple.assignedSettlers = [11];
    passiveEco.addResource(ResourceType.Offering, 2, 1);
    passiveTemple.inputBuffer[ResourceType.Offering] = 2;

    for (let i = 0; i < 149; i++) {
      passiveEco.tick(1.0);
    }
    expect(passiveEco.getCourage(1)).toBe(0);
    passiveEco.tick(1.0);
    expect(passiveEco.getCourage(1)).toBe(COURAGE_PER_OFFERING);
    expect(passiveEco.getOfferingsConverted(1)).toBe(1);
    expect(passiveTemple.inputBuffer[ResourceType.Offering]).toBe(1);

    // Cap enforcement at MAX_COURAGE_SCORE (100): pauses without wasting Offering
    passiveEco.addCourage(90, 1);
    expect(passiveEco.getCourage(1)).toBe(MAX_COURAGE_SCORE);
    for (let i = 0; i < 160; i++) {
      passiveEco.tick(1.0);
    }
    expect(passiveTemple.targetPaused).toBe(true);
    expect(passiveEco.getCourage(1)).toBe(MAX_COURAGE_SCORE);
    expect(passiveTemple.inputBuffer[ResourceType.Offering]).toBe(1);

    // WorkerActivity indoor ritual lifecycle
    const eco = new Economy();
    const temple = placeCompletedBuilding(eco, map, BuildingType.LargeTemple, 15, 15, 1);
    eco.addResource(ResourceType.Offering, 2, 1);
    temple.inputBuffer[ResourceType.Offering] = 2;

    const priest = new Unit(1, UnitKind.Settler, 15, 15);
    priest.ownerId = 1;
    priest.isInsideBuilding = true;
    priest.workPhase = 'inside';
    priest.workTimer = 0;
    temple.assignedSettlers = [priest.id];

    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 320; t++) {
      tickWorkerActivity(priest, temple, eco, map, events, t, 'romans');
      if (eco.getCourage(1) >= COURAGE_PER_OFFERING) break;
    }

    expect(eco.getCourage(1)).toBe(COURAGE_PER_OFFERING);
    expect(eco.getOfferingsConverted(1)).toBe(1);
    expect(temple.inputBuffer[ResourceType.Offering]).toBe(1);
    expect(events.some((e) => e.type === 'produce' && e.x === 15 && e.y === 15)).toBe(true);
    expect(priest.workPhase).toBe('inside');
  });

  test('Courage boosts attack (+40%), crit chance (+15%), and reduces incoming damage (-30%) across melee & towers', () => {
    expect(getCourageAttackMultiplier(0)).toBeCloseTo(1.0, 5);
    expect(getCourageAttackMultiplier(100)).toBeCloseTo(1.4, 5);
    expect(getCourageDefenseMultiplier(0)).toBeCloseTo(1.0, 5);
    expect(getCourageDefenseMultiplier(100)).toBeCloseTo(0.7, 5);
    expect(getCourageCritBonus(100)).toBeCloseTo(0.15, 5);
    expect(getCourageAttackBonusPct(50)).toBe(20);
    expect(getCourageDefenseBonusPct(50)).toBe(15);

    const a = new Unit(1, UnitKind.Swordsman, 10, 10);
    a.ownerId = 1;
    const b = new Unit(2, UnitKind.Swordsman, 10.5, 10);
    b.ownerId = 2;

    const baseHit = computeSoldierHitDamage(a, b, 12345, 1.0, 0, 0);
    const atkBoost = computeSoldierHitDamage(a, b, 12345, 1.0, 100, 0);
    const defBoost = computeSoldierHitDamage(a, b, 12345, 1.0, 0, 100);
    expect(atkBoost.damage).toBeGreaterThan(baseHit.damage);
    expect(defBoost.damage).toBeLessThan(baseHit.damage);

    // UnitManager melee combat applies courageResolver
    const map = new GameMap(24, 24);
    const runMeleeHit = (c1: number, c2: number): number => {
      const um = new UnitManager();
      const s1 = um.spawnUnit(UnitKind.Swordsman, 10, 10);
      s1.ownerId = 1;
      const s2 = um.spawnUnit(UnitKind.Swordsman, 10.5, 10);
      s2.ownerId = 2;
      um.attackUnit(s1.id, s2.id);
      um.tick(map, undefined, (ownerId) => (ownerId === 1 ? c1 : c2));
      return s2.getMaxHp() - s2.hp;
    };

    const baseDmgDealt = runMeleeHit(0, 0);
    const boostedDmgDealt = runMeleeHit(100, 0);
    const reducedDmgDealt = runMeleeHit(0, 100);
    expect(boostedDmgDealt).toBeGreaterThan(baseDmgDealt);
    expect(reducedDmgDealt).toBeLessThan(baseDmgDealt);

    // TowerWarfare archer volley applies Courage for tower owner & target owner
    const runTowerShot = (towerCourage: number, enemyCourage: number): number => {
      const eco = new Economy();
      const tower = placeCompletedBuilding(eco, map, BuildingType.GuardTower, 10, 10, 1);
      const um = new UnitManager();
      const archer = um.spawnUnit(UnitKind.Bowman, 10, 10);
      archer.ownerId = 1;
      archer.garrisonBuildingIndex = tower.index;
      tower.garrisonUnitIds = [archer.id];
      const enemy = um.spawnUnit(UnitKind.Swordsman, 13, 10);
      enemy.ownerId = 2;
      enemy.state = UnitState.Idle;
      eco.addCourage(towerCourage, 1);
      eco.addCourage(enemyCourage, 2);
      const dip = new DiplomacyManager();
      const projectiles: TowerProjectileEvent[] = [];
      tickTowerArcherFire(eco, um, dip, 7, projectiles);
      expect(projectiles.length).toBeGreaterThan(0);
      return enemy.getMaxHp() - enemy.hp;
    };

    const towerBase = runTowerShot(0, 0);
    const towerAtk = runTowerShot(100, 0);
    const towerDef = runTowerShot(0, 100);
    expect(towerAtk).toBeGreaterThan(towerBase);
    expect(towerDef).toBeLessThan(towerBase);
  });

  test('Economy save/load persists playerCourage and offeringsConverted', () => {
    const eco = new Economy();
    eco.grantCourageFromOffering(1, 3);
    eco.grantCourageFromOffering(2, 6);
    const raw = JSON.parse(JSON.stringify(eco.toJSON()));

    const loaded = new Economy();
    loaded.restoreFromJSON(raw);
    expect(loaded.getCourage(1)).toBe(30);
    expect(loaded.getOfferingsConverted(1)).toBe(3);
    expect(loaded.getCourage(2)).toBe(60);
    expect(loaded.getOfferingsConverted(2)).toBe(6);
  });

  test('monuments and Offerings combine into getCourage, share combat bonuses, and pause LargeTemple at 100', () => {
    const map = new GameMap(40, 40);
    const eco = new Economy();
    placeCompletedBuilding(eco, map, BuildingType.DecorSmall, 8, 8, 1);
    placeCompletedBuilding(eco, map, BuildingType.DecorMedium, 14, 8, 1);
    placeCompletedBuilding(eco, map, BuildingType.DecorGrand, 20, 8, 1);
    expect(eco.getDecorationCourage(1)).toBe(30);
    expect(eco.getCourage(1)).toBe(30);

    // Same combat bonuses as Offering-derived Courage
    const a = new Unit(1, UnitKind.Swordsman, 10, 10);
    a.ownerId = 1;
    const b = new Unit(2, UnitKind.Swordsman, 10.5, 10);
    b.ownerId = 2;
    const fromDecor = computeSoldierHitDamage(a, b, 4242, 1.0, eco.getCourage(1), 0);
    const fromOffering = computeSoldierHitDamage(a, b, 4242, 1.0, 30, 0);
    expect(fromDecor).toEqual(fromOffering);

    // LargeTemple pauses without wasting Offering when monuments + Offerings hit MAX_COURAGE_SCORE (100)
    const temple = placeCompletedBuilding(eco, map, BuildingType.LargeTemple, 14, 16, 1);
    temple.assignedSettlers = [77];
    eco.grantCourageFromOffering(1, 7); // 70 base + 30 decor = 100
    expect(eco.getCourage(1)).toBe(MAX_COURAGE_SCORE);
    eco.addResource(ResourceType.Offering, 1, 1);
    temple.inputBuffer[ResourceType.Offering] = 1;

    for (let i = 0; i < 160; i++) {
      eco.tick(1.0);
    }
    expect(temple.targetPaused).toBe(true);
    expect(temple.inputBuffer[ResourceType.Offering]).toBe(1);
    expect(eco.getCourage(1)).toBe(MAX_COURAGE_SCORE);
  });
});
