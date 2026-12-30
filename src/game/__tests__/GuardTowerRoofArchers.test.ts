import { BuildingType } from '../../economy/types';
import { DiplomacyManager } from '../Diplomacy';
import { Economy, type BuildingData } from '../Economy';
import { Map as GameMap } from '../Map';
import {
  TOWER_FIRE_ANIM_TICKS,
  tickTowerArcherFire,
  type TowerProjectileEvent,
} from '../TowerWarfare';
import { Terrain, UnitKind, UnitStance } from '../types';
import { UnitManager } from '../UnitManager';

function makeOpenMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      map.setTerrain(x, y, Terrain.Grass);
      const t = map.get(x, y);
      if (t) t.territory = 1;
    }
  }
  return map;
}

function addTower(economy: Economy, map: GameMap, x: number, y: number, ownerId = 1): BuildingData {
  const b = economy.tryPlaceBuilding(BuildingType.GuardTower, x, y, map, ownerId)!;
  b.constructionProgress = 1.0;
  b.isActive = true;
  b.garrisonUnitIds = [];
  return b;
}

describe('GuardTower rooftop archers simulation', () => {
  test('garrisoned bowmen aim at enemies, emit GuardTower slot metadata (0 & 1), stay garrisoned, and decay fire animation', () => {
    const map = makeOpenMap(28);
    const economy = new Economy();
    const um = new UnitManager();
    const diplomacy = new DiplomacyManager();
    diplomacy.declareWar();

    const tower = addTower(economy, map, 12, 12, 1);
    const b0 = um.spawnUnit(UnitKind.Bowman, tower.x, tower.y);
    const b1 = um.spawnUnit(UnitKind.Bowman, tower.x, tower.y);
    b0.ownerId = 1;
    b1.ownerId = 1;
    b0.stance = UnitStance.StandGround;
    b1.stance = UnitStance.StandGround;
    b0.garrison(tower.index);
    b1.garrison(tower.index);
    tower.garrisonUnitIds = [b0.id, b1.id];

    const enemy = um.spawnUnit(UnitKind.Swordsman, tower.x + 3, tower.y + 2);
    enemy.ownerId = 2;

    const projectiles: TowerProjectileEvent[] = [];
    tickTowerArcherFire(economy, um, diplomacy, 1, projectiles);

    expect(projectiles.length).toBeGreaterThanOrEqual(2);
    const slots = new Set(projectiles.map((p) => p.archerSlot));
    expect(slots.has(0)).toBe(true);
    expect(slots.has(1)).toBe(true);
    for (const p of projectiles) {
      expect(p.buildingKind).toBe(BuildingType.GuardTower);
      expect(p.buildingOwnerId).toBe(1);
      expect(p.elevated).toBe(true);
    }

    // Both bowmen stay garrisoned (protected from ground melee & click-drag) and track enemy
    expect(b0.isGarrisoned()).toBe(true);
    expect(b1.isGarrisoned()).toBe(true);
    expect(b0.towerFireAnimTicks).toBe(TOWER_FIRE_ANIM_TICKS);
    expect(b1.towerFireAnimTicks).toBe(TOWER_FIRE_ANIM_TICKS);
    expect(b0.projectileTargetX).toBe(enemy.x);
    expect(b0.projectileTargetY).toBe(enemy.y);

    // Move enemy out of range: fire animation decays back to 0 and aim target clears
    enemy.x = 27;
    enemy.y = 27;
    for (let t = 2; t <= TOWER_FIRE_ANIM_TICKS + 2; t++) {
      tickTowerArcherFire(economy, um, diplomacy, t, []);
    }
    expect(b0.towerFireAnimTicks).toBe(0);
    expect(b1.towerFireAnimTicks).toBe(0);
    expect(b0.projectileTargetX).toBeNull();
    expect(b0.projectileTargetY).toBeNull();
  });

  test('ungarrison and death clear towerFireAnimTicks and projectileTargetX/Y', () => {
    const map = makeOpenMap(20);
    const economy = new Economy();
    const um = new UnitManager();
    const tower = addTower(economy, map, 10, 10, 1);

    const b0 = um.spawnUnit(UnitKind.Bowman, 10, 10);
    b0.ownerId = 1;
    b0.garrison(tower.index);
    b0.towerFireAnimTicks = 4;
    b0.projectileTargetX = 14;
    b0.projectileTargetY = 12;

    b0.ungarrison();
    expect(b0.isGarrisoned()).toBe(false);
    expect(b0.towerFireAnimTicks).toBe(0);
    expect(b0.projectileTargetX).toBeNull();
    expect(b0.projectileTargetY).toBeNull();

    b0.garrison(tower.index);
    b0.towerFireAnimTicks = 5;
    b0.takeDamage(9999);
    expect(b0.isAlive()).toBe(false);
    expect(b0.towerFireAnimTicks).toBe(0);
  });
});
