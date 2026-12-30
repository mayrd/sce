import { BuildingType, ResourceType, garrisonCapacity } from '../../economy/types';
import {
  BARRACKS_TRAINING_TICKS,
  getCastleRecruitStatus,
  orderCastleRecruit,
  tickCastleRecruitment,
} from '../BarracksRecruitment';
import { executeGameCommand } from '../CommandExecutor';
import { Economy } from '../Economy';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';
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

describe('Castle Weapon Supply & Physical Settler Recruitment', () => {
  test('Castle registers priority Weapons demand and pulls stored Weapons from a StorageYard', () => {
    const map = makeGrassMap(28, 28);
    const economy = new Economy();
    const um = new UnitManager();
    const workerAI = new WorkerAI(economy, um, map);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 8, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    const yard = economy.tryPlaceBuilding(BuildingType.StorageYard, 16, 12, map, 1)!;
    yard.constructionProgress = 1.0;
    yard.isActive = true;

    economy.addResource(ResourceType.Weapons, 3, 1);
    yard.inputBuffer[ResourceType.Weapons] = 3;

    // Spawn carriers beside StorageYard so they haul dispatched Weapons into Castle
    for (let i = 0; i < 4; i++) {
      const u = um.spawnUnit(UnitKind.Settler, 15 + (i % 2), 14 + Math.floor(i / 2));
      u.ownerId = 1;
    }

    economy.registerStorageYardDemands();
    const castleWeaponDemand = economy.logistics
      .getDemands()
      .find((d) => d.buildingIndex === castle.index && d.type === ResourceType.Weapons);
    expect(castleWeaponDemand).toBeDefined();
    expect(castleWeaponDemand?.priority).toBe(4);

    for (let t = 0; t < 240; t++) {
      economy.tick(1.0);
      workerAI.tick();
      workerAI.logisticsTick();
      um.tick(map);
      if (economy.getWarehouseStored(castle, ResourceType.Weapons) >= 1) break;
    }

    expect(economy.getWarehouseStored(castle, ResourceType.Weapons)).toBeGreaterThanOrEqual(1);
  });

  test('rejects recruitment when Castle has 0 Weapons even if global stock holds Weapons', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 12, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    // Global stock has 4 weapons (e.g. stored in a remote StorageYard), Castle has 0
    economy.addResource(ResourceType.Weapons, 4, 1);
    const settler = um.spawnUnit(UnitKind.Settler, 13, 15);
    settler.ownerId = 1;

    const status = getCastleRecruitStatus(castle, economy, um);
    expect(status.weaponsStored).toBe(0);
    expect(status.availableWeapons).toBe(0);
    expect(status.canRecruit).toBe(false);

    const res = orderCastleRecruit(economy, um, map, castle.index, 1, UnitKind.Swordsman);
    expect(res).toEqual({ ok: false, reason: 'no_weapons' });
    expect(settler.recruitBarracksIndex).toBeNull();
    expect(settler.kind).toBe(UnitKind.Settler);
  });

  test('full loop: settlers walk to Castle door, consume Castle weapon, train inside & graduate directly into Castle garrison', () => {
    const map = makeGrassMap(28, 28);
    const economy = new Economy();
    const um = new UnitManager();
    const workerAI = new WorkerAI(economy, um, map);

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 10, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;

    economy.addResource(ResourceType.Weapons, 2, 1);
    castle.inputBuffer[ResourceType.Weapons] = 2;

    // Add a Woodcutter needing a worker to ensure WorkerAI doesn't steal en-route recruits
    const woodcutter = economy.tryPlaceBuilding(BuildingType.Woodcutter, 16, 18, map, 1)!;
    woodcutter.constructionProgress = 1.0;
    woodcutter.isActive = true;

    const s1 = um.spawnUnit(UnitKind.Settler, 20, 11);
    s1.ownerId = 1;
    const s2 = um.spawnUnit(UnitKind.Settler, 20, 13);
    s2.ownerId = 1;

    const r1 = orderCastleRecruit(economy, um, map, castle.index, 1, UnitKind.Swordsman);
    const r2 = orderCastleRecruit(economy, um, map, castle.index, 1, UnitKind.Bowman);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.unitId).not.toBe(r2.unitId);

    // Weapons are reserved immediately so a 3rd recruit fails
    const s3 = um.spawnUnit(UnitKind.Settler, 21, 12);
    s3.ownerId = 1;
    expect(orderCastleRecruit(economy, um, map, castle.index, 1, UnitKind.Swordsman)).toEqual({
      ok: false,
      reason: 'no_weapons',
    });

    const midStatus = getCastleRecruitStatus(castle, economy, um);
    expect(midStatus.weaponsStored).toBe(2);
    expect(midStatus.enRouteRecruits).toBe(2);
    expect(midStatus.availableWeapons).toBe(0);
    expect(midStatus.canRecruit).toBe(false);

    let sawTrainingInside = false;
    let maxTrainingTicks = 0;
    const graduated: UnitKind[] = [];

    for (let t = 0; t < 260; t++) {
      workerAI.tick();
      um.tick(map);
      const events = tickCastleRecruitment(economy, um, map);
      for (const e of events) {
        graduated.push(e.kind);
        // Must graduate directly into the Castle garrison (no walk-out-and-back-in)
        const u = um.getUnit(e.unitId)!;
        expect(u.isGarrisoned()).toBe(true);
        expect(u.garrisonBuildingIndex).toBe(castle.index);
      }

      for (const r of [s1, s2]) {
        if (r.recruitPhase === 'training') {
          sawTrainingInside = true;
          expect(r.isInsideBuilding).toBe(true);
          expect(r.assignedBuilding).toBeNull();
          maxTrainingTicks = Math.max(maxTrainingTicks, r.recruitTimer);
        }
      }
      if (graduated.length === 2) break;
    }

    expect(sawTrainingInside).toBe(true);
    expect(maxTrainingTicks).toBeGreaterThanOrEqual(BARRACKS_TRAINING_TICKS - 1);
    expect(graduated.sort()).toEqual([UnitKind.Swordsman, UnitKind.Bowman].sort());
    expect(economy.getWarehouseStored(castle, ResourceType.Weapons)).toBe(0);
    expect(economy.resources[ResourceType.Weapons]).toBe(0);
    expect(castle.garrisonUnitIds).toContain(s1.id);
    expect(castle.garrisonUnitIds).toContain(s2.id);
  });

  test('rejects targeting a Barracks or a full Castle garrison (40/40)', () => {
    const map = makeGrassMap();
    const economy = new Economy();
    const um = new UnitManager();

    const castle = economy.tryPlaceBuilding(BuildingType.Castle, 8, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;
    const barracks = economy.tryPlaceBuilding(BuildingType.Barracks, 16, 12, map, 1)!;
    barracks.constructionProgress = 1.0;
    barracks.isActive = true;
    economy.addResource(ResourceType.Weapons, 4, 1);
    castle.inputBuffer[ResourceType.Weapons] = 2;
    barracks.inputBuffer[ResourceType.Weapons] = 2;

    const s = um.spawnUnit(UnitKind.Settler, 9, 15);
    s.ownerId = 1;

    expect(orderCastleRecruit(economy, um, map, barracks.index, 1, UnitKind.Swordsman)).toEqual({
      ok: false,
      reason: 'invalid_castle',
    });

    const cap = garrisonCapacity(BuildingType.Castle);
    for (let i = 0; i < cap; i++) {
      const g = um.spawnUnit(UnitKind.Swordsman, castle.x, castle.y);
      g.ownerId = 1;
      economy.garrisonUnit(castle.index, g.id);
      g.garrison(castle.index);
    }
    const status = getCastleRecruitStatus(castle, economy, um);
    expect(status.hasGarrisonSpace).toBe(false);
    expect(status.canRecruit).toBe(false);
    expect(orderCastleRecruit(economy, um, map, castle.index, 1, UnitKind.Swordsman)).toEqual({
      ok: false,
      reason: 'castle_full',
    });
  });

  test('CommandExecutor rejects placing Barracks and releases legacy/destroyed Castle recruits cleanly', () => {
    const map = makeGrassMap();
    const loop = new GameLoop(map);
    loop.economy = new Economy();
    loop.unitManager = new UnitManager();
    loop.economy.addResource(ResourceType.Planks, 20, 1);
    loop.economy.addResource(ResourceType.Stone, 20, 1);

    const placeRes = executeGameCommand(loop, 1, {
      tick: 0,
      type: 'place_building',
      payload: { kind: BuildingType.Barracks, x: 12, y: 12 },
    });
    expect(placeRes.ok).toBe(false);
    expect(placeRes.resultCode).toBe('rejected:removed_building');

    const castle = loop.economy.tryPlaceBuilding(BuildingType.Castle, 10, 12, map, 1)!;
    castle.constructionProgress = 1.0;
    castle.isActive = true;
    loop.economy.addResource(ResourceType.Weapons, 2, 1);
    castle.inputBuffer[ResourceType.Weapons] = 2;

    const walker = loop.unitManager.spawnUnit(UnitKind.Settler, 19, 12);
    walker.ownerId = 1;
    const trainee = loop.unitManager.spawnUnit(UnitKind.Settler, 11, 14);
    trainee.ownerId = 1;

    expect(orderCastleRecruit(loop.economy, loop.unitManager, map, castle.index, 1, UnitKind.Swordsman).ok).toBe(true);
    expect(orderCastleRecruit(loop.economy, loop.unitManager, map, castle.index, 1, UnitKind.Bowman).ok).toBe(true);

    tickCastleRecruitment(loop.economy, loop.unitManager, map);
    expect(trainee.recruitPhase).toBe('training');
    expect(trainee.isInsideBuilding).toBe(true);
    expect(walker.recruitPhase).toBe('walking');

    castle.hp = 0;
    tickCastleRecruitment(loop.economy, loop.unitManager, map);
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
