import { BuildingType, ResourceType } from '../../economy/types';
import {
  BARRACKS_TRAINING_TICKS,
  BARRACKS_WEAPON_CAPACITY,
  getBarracksStatus,
  orderBarracksRecruit,
  registerBarracksWeaponDemands,
  tickBarracksRecruitment,
} from '../BarracksRecruitment';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { tickTowerStaffing } from '../TowerWarfare';
import { UnitManager } from '../UnitManager';
import { WorkerAI } from '../WorkerAI';
import { Terrain, UnitKind, UnitState } from '../types';

function makeGrassMap(w = 24, h = 24): GameMap {
  const map = new GameMap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tile = map.get(x, y);
      if (!tile) continue;
      tile.terrain = Terrain.Grass;
      tile.elevation = 0;
      tile.territory = 1;
    }
  }
  return map;
}

describe('Barracks Weapon Supply & Physical Settler Recruitment', () => {
  test('completed Barracks demands Weapons up to 8/8 and carriers never exceed 8/8', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();
    const workerAI = new WorkerAI(economy, um, map);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 6, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const barracks = economy.tryPlaceBuilding(BuildingType.Barracks, 14, 12, map, 1)!;
    barracks.constructionProgress = 1.0;
    barracks.isActive = true;

    economy.addResource(ResourceType.Weapons, 12, 1);

    // Spawn 6 carriers near Castle
    for (let i = 0; i < 6; i++) {
      const u = um.spawnUnit(UnitKind.Settler, 7 + (i % 3), 11 + Math.floor(i / 3));
      u.ownerId = 1;
    }

    for (let t = 0; t < 350; t++) {
      registerBarracksWeaponDemands(economy);
      economy.tick(1.0);
      workerAI.tick();
      workerAI.logisticsTick();
      um.tick(map);

      const status = getBarracksStatus(barracks, economy, um);
      expect(status.weaponsStored).toBeLessThanOrEqual(BARRACKS_WEAPON_CAPACITY);
      expect(status.weaponsStored + status.weaponsEnRoute).toBeLessThanOrEqual(
        BARRACKS_WEAPON_CAPACITY,
      );
    }

    const finalStatus = getBarracksStatus(barracks, economy, um);
    expect(finalStatus.weaponsStored).toBe(BARRACKS_WEAPON_CAPACITY);
    expect(economy.getBuildingInputCap(barracks, ResourceType.Weapons)).toBe(8);
  });

  test('rejects recruitment when global stock has Weapons but Barracks has 0/8 on site', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();

    const barracks = economy.tryPlaceBuilding(BuildingType.Barracks, 12, 12, map, 1)!;
    barracks.constructionProgress = 1.0;
    barracks.isActive = true;

    // Global stock has 4 weapons, but Barracks inputBuffer has 0
    economy.addResource(ResourceType.Weapons, 4, 1);
    const settler = um.spawnUnit(UnitKind.Settler, 15, 12);
    settler.ownerId = 1;

    const status = getBarracksStatus(barracks, economy, um);
    expect(status.weaponsStored).toBe(0);
    expect(status.availableWeapons).toBe(0);
    expect(status.canRecruit).toBe(false);

    const res = orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Swordsman);
    expect(res).toEqual({ ok: false, reason: 'no_weapons' });
    expect(settler.recruitBarracksIndex).toBeNull();
    expect(settler.kind).toBe(UnitKind.Settler);
  });

  test('full loop: 2 settlers walk, reserve weapons, train inside, graduate & garrison in Castle', () => {
    const map = makeGrassMap(28, 28);
    const economy = new Economy();
    const um = new UnitManager();
    const workerAI = new WorkerAI(economy, um, map);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 6, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const barracks = economy.tryPlaceBuilding(BuildingType.Barracks, 14, 12, map, 1)!;
    barracks.constructionProgress = 1.0;
    barracks.isActive = true;

    // Put 2 physical weapons inside the Barracks & mirror in global stock
    economy.addResource(ResourceType.Weapons, 2, 1);
    barracks.inputBuffer[ResourceType.Weapons] = 2;

    // Add a Woodcutter needing a worker to ensure WorkerAI doesn't steal en-route recruits
    const woodcutter = economy.tryPlaceBuilding(BuildingType.Woodcutter, 10, 18, map, 1)!;
    woodcutter.constructionProgress = 1.0;
    woodcutter.isActive = true;

    // Spawn 2 settlers away from the Barracks so they physically walk
    const s1 = um.spawnUnit(UnitKind.Settler, 20, 11);
    s1.ownerId = 1;
    const s2 = um.spawnUnit(UnitKind.Settler, 20, 13);
    s2.ownerId = 1;

    // Order Swordsman and Bowman
    const r1 = orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Swordsman);
    const r2 = orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Bowman);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.unitId).not.toBe(r2.unitId);

    // Weapons are reserved immediately so a 3rd click fails even with a 3rd idle settler
    const s3 = um.spawnUnit(UnitKind.Settler, 21, 12);
    s3.ownerId = 1;
    const r3 = orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Swordsman);
    expect(r3).toEqual({ ok: false, reason: 'no_weapons' });

    const midStatus = getBarracksStatus(barracks, economy, um);
    expect(midStatus.weaponsStored).toBe(2);
    expect(midStatus.enRouteRecruits).toBe(2);
    expect(midStatus.availableWeapons).toBe(0);
    expect(midStatus.canRecruit).toBe(false);

    // Settlers remain Settlers (not instant teleport) while walking
    expect(s1.kind).toBe(UnitKind.Settler);
    expect(s2.kind).toBe(UnitKind.Settler);
    expect(s1.recruitPhase).toBe('walking');
    expect(s2.recruitPhase).toBe('walking');

    // Run simulation — WorkerAI must not reassign s1/s2 to Woodcutter or hauling
    let sawTrainingInside = false;
    let maxTrainingTicks = 0;
    const graduated: Array<UnitKind> = [];

    for (let t = 0; t < 260; t++) {
      workerAI.tick();
      um.tick(map);
      const events = tickBarracksRecruitment(economy, um, map);
      for (const e of events) graduated.push(e.kind);
      tickTowerStaffing(economy, um, map, t, undefined, t);

      for (const r of [s1, s2]) {
        if (r.recruitPhase === 'training') {
          sawTrainingInside = true;
          expect(r.isInsideBuilding).toBe(true);
          expect(r.assignedBuilding).toBeNull();
          maxTrainingTicks = Math.max(maxTrainingTicks, r.recruitTimer);
        }
      }
      if (graduated.length === 2 && s1.isGarrisoned() && s2.isGarrisoned()) {
        break;
      }
    }

    expect(sawTrainingInside).toBe(true);
    expect(maxTrainingTicks).toBeGreaterThanOrEqual(BARRACKS_TRAINING_TICKS - 1);
    expect(graduated.sort()).toEqual([UnitKind.Swordsman, UnitKind.Bowman].sort());
    expect(barracks.inputBuffer[ResourceType.Weapons] ?? 0).toBe(0);
    expect(economy.resources[ResourceType.Weapons]).toBe(0);

    // Both graduated soldiers marched into the Castle and garrisoned inside
    expect(s1.isGarrisoned()).toBe(true);
    expect(s2.isGarrisoned()).toBe(true);
    expect(s1.garrisonBuildingIndex).toBe(castle.index);
    expect(s2.garrisonBuildingIndex).toBe(castle.index);
  });

  test('destroying Barracks mid-walk or mid-training cleanly releases Settler', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();

    const barracks = economy.tryPlaceBuilding(BuildingType.Barracks, 12, 12, map, 1)!;
    barracks.constructionProgress = 1.0;
    barracks.isActive = true;
    economy.addResource(ResourceType.Weapons, 2, 1);
    barracks.inputBuffer[ResourceType.Weapons] = 2;

    const walker = um.spawnUnit(UnitKind.Settler, 19, 12);
    walker.ownerId = 1;
    const trainee = um.spawnUnit(UnitKind.Settler, 12, 12);
    trainee.ownerId = 1;

    expect(orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Swordsman).ok).toBe(
      true,
    );
    expect(orderBarracksRecruit(economy, um, map, barracks.index, 1, UnitKind.Bowman).ok).toBe(
      true,
    );

    // Advance 1 tick so close settler enters training inside
    tickBarracksRecruitment(economy, um, map);
    expect(trainee.recruitPhase).toBe('training');
    expect(trainee.isInsideBuilding).toBe(true);
    expect(walker.recruitPhase).toBe('walking');

    // Destroy Barracks
    barracks.hp = 0;
    tickBarracksRecruitment(economy, um, map);

    for (const u of [walker, trainee]) {
      expect(u.recruitBarracksIndex).toBeNull();
      expect(u.recruitTargetKind).toBeNull();
      expect(u.recruitPhase).toBeNull();
      expect(u.recruitTimer).toBe(0);
      expect(u.isInsideBuilding).toBe(false);
      expect(u.state).toBe(UnitState.Idle);
      expect(u.kind).toBe(UnitKind.Settler);
    }
  });
});
