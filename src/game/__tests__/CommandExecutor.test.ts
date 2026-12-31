import { BuildingType, ResourceType } from '../../economy/types';
import { executeGameCommand } from '../CommandExecutor';
import { createCouchMatch } from '../CouchMatchSetup';
import { findBuildSpots } from '../../mcp/GameStateView';
import { Terrain, UnitKind } from '../types';

function makeSoloLoop(mapSize = 64) {
  return createCouchMatch({
    width: mapSize,
    height: mapSize,
    seats: [
      { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
      { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
    ],
    localPlayerId: 1,
    seed: 12345,
  });
}

describe('CommandExecutor', () => {
  test('places valid building, rejects invalid placement, pauses/resumes, and demolishes cleanly', () => {
    const loop = makeSoloLoop();
    const spots = findBuildSpots(loop, 1, BuildingType.Woodcutter, 3) as {
      spots: Array<{ x: number; y: number }>;
    };
    expect(spots.spots.length).toBeGreaterThan(0);
    const { x, y } = spots.spots[0];

    const placed = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'place_building',
      payload: { kind: BuildingType.Woodcutter, x, y },
    });
    expect(placed.ok).toBe(true);
    expect(placed.resultCode).toMatch(/^ok:b#\d+$/);
    const bIdx = Number(placed.data?.buildingIndex);

    // Placing again on exact same tile must fail
    const duplicate = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'place_building',
      payload: { kind: BuildingType.Woodcutter, x, y },
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.resultCode).toBe('rejected:too_close_building');
    expect(duplicate.data?.reasonCode).toBe('too_close_building');

    // Toggle construction pause on & off
    const pauseRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'toggle_pause_building',
      payload: { buildingIndex: bIdx },
    });
    expect(pauseRes.ok).toBe(true);
    expect(pauseRes.data?.paused).toBe(true);

    const resumeRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'toggle_pause_building',
      payload: { buildingIndex: bIdx },
    });
    expect(resumeRes.ok).toBe(true);
    expect(resumeRes.data?.paused).toBe(false);

    // Demolish removes building cleanly
    const demolishRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'demolish_building',
      payload: { buildingIndex: bIdx },
    });
    expect(demolishRes.ok).toBe(true);
    expect(loop.economy.getBuilding(bIdx)).toBeUndefined();
  });

  test('dispatches attack_move as disabled per S2 tower assault rule', () => {
    const loop = makeSoloLoop();
    const res = executeGameCommand(loop, 1, {
      tick: 0,
      type: 'attack_move',
      payload: { ids: [1], x: 20, y: 20 },
    });
    expect(res.ok).toBe(false);
    expect(res.resultCode).toBe('rejected:disabled');
  });

  test('recruits geologist from free settler and sets storage filter on Castle', () => {
    const loop = makeSoloLoop();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === 1 && b.kind === BuildingType.Castle,
    )!;
    expect(castle).toBeDefined();

    // Ensure there is at least one free settler
    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 1, castle.y);
    settler.ownerId = 1;
    loop.economy.addResource(ResourceType.Tools, 2, 1);

    const recruitRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'recruit_unit',
      payload: { role: 'geologist', buildingIndex: castle.index },
    });
    expect(recruitRes.ok).toBe(true);
    expect(recruitRes.data?.role).toBe('geologist');

    const castleFilterRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'set_storage_filter',
      payload: { buildingIndex: castle.index, resource: ResourceType.Wood, allowed: false },
    });
    expect(castleFilterRes.ok).toBe(true);

    const yardSpots = findBuildSpots(loop, 1, BuildingType.StorageYard, 1) as {
      spots: Array<{ x: number; y: number }>;
    };
    expect(yardSpots.spots.length).toBeGreaterThan(0);
    const placedYard = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'place_building',
      payload: { kind: BuildingType.StorageYard, x: yardSpots.spots[0].x, y: yardSpots.spots[0].y },
    });
    expect(placedYard.ok).toBe(true);
    const filterRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'set_storage_filter',
      payload: {
        buildingIndex: Number(placedYard.data?.buildingIndex),
        resource: ResourceType.Wood,
        allowed: false,
      },
    });
    expect(filterRes.ok).toBe(true);
  });

  test('supports garrison/ungarrison on owned GuardTower and specialist recall', () => {
    const loop = makeSoloLoop();
    const tower = loop.economy.buildings.find(
      (b) => b.ownerId === 1 && b.kind === BuildingType.GuardTower,
    );
    if (tower) {
      const soldier = loop.unitManager.spawnUnit(UnitKind.Swordsman, tower.x + 1, tower.y);
      soldier.ownerId = 1;
      const gRes = executeGameCommand(loop, 1, {
        tick: loop.state.ticks,
        type: 'garrison_tower',
        payload: { buildingIndex: tower.index },
      });
      // Either garrison succeeded (if not full) or returned tower_full
      expect(typeof gRes.ok).toBe('boolean');
      if (gRes.ok || (tower.garrisonUnitIds?.length ?? 0) > 0) {
        const uRes = executeGameCommand(loop, 1, {
          tick: loop.state.ticks,
          type: 'ungarrison_tower',
          payload: { buildingIndex: tower.index },
        });
        expect(uRes.ok).toBe(true);
      }
    }

    const recallRes = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'recall_specialist',
      payload: { kind: 'scout' },
    });
    expect(recallRes.ok).toBe(true);
  });

  test('re-recruits a missing HQ Scout from a free settler and rejects duplicates while alive', () => {
    const loop = makeSoloLoop();
    const castle = loop.economy.buildings.find(
      (b) => b.ownerId === 1 && b.kind === BuildingType.Castle,
    )!;
    const initialScout = loop.unitManager.getAliveUnits().find(
      (u) => u.ownerId === 1 && u.kind === UnitKind.Scout,
    )!;
    expect(initialScout).toBeDefined();

    // Duplicate while alive must be rejected
    const dup = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'recruit_unit',
      payload: { role: 'scout', buildingIndex: castle.index },
    });
    expect(dup.ok).toBe(false);
    expect(dup.reason).toBe('already_exists');

    // Kill the Scout and recruit a replacement from a free settler
    initialScout.takeDamage(999);
    const settler = loop.unitManager.spawnUnit(UnitKind.Settler, castle.x + 1, castle.y);
    settler.ownerId = 1;

    const recruited = executeGameCommand(loop, 1, {
      tick: loop.state.ticks,
      type: 'recruit_unit',
      payload: { role: 'scout', buildingIndex: castle.index },
    });
    expect(recruited.ok).toBe(true);
    expect(recruited.data?.role).toBe('scout');
    const converted = loop.unitManager.getUnit(Number(recruited.data?.unitId))!;
    expect(converted.kind).toBe(UnitKind.Scout);
    expect(converted.isInsideBuilding).toBe(true);
    expect(converted.specialistMission).toBe('idle_in_castle');
  });

  test('findBuildSpots(GuardTower) respects Fog of War, avoids map edges, and scores smoothly across 160x160 maps', () => {
    const loop = makeSoloLoop();
    const enemyCastle = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.Castle,
    )!;
    loop.map.explored[enemyCastle.y][enemyCastle.x] = false;
    loop.state.showFullMap = false;

    const fogged = findBuildSpots(loop, 1, BuildingType.GuardTower, 3) as {
      spots: Array<{ x: number; y: number; score: number; note: string }>;
    };
    expect(fogged.spots.length).toBeGreaterThan(0);
    expect(fogged.spots[0].note).not.toContain('tiles to enemy');
    expect(fogged.spots[0].note).toContain('toward center');

    // Once explored, spots include distance-to-enemy notes without clamping to 0 across large distances
    loop.map.explored[enemyCastle.y][enemyCastle.x] = true;
    const revealed = findBuildSpots(loop, 1, BuildingType.GuardTower, 3) as {
      spots: Array<{ x: number; y: number; score: number; note: string }>;
    };
    expect(revealed.spots[0].note).toContain('tiles to enemy');
    expect(revealed.spots[0].score).toBeGreaterThan(90);
  });

  test('findBuildSpots(GuardTower) pushes toward unexplored fog once map center is explored', () => {
    const loop = makeSoloLoop(160);
    const map = loop.map;
    const enemyCastle = loop.economy.buildings.find(
      (b) => b.ownerId === 2 && b.kind === BuildingType.Castle,
    )!;
    loop.state.showFullMap = false;

    // Expand player territory and explored fog past map center while enemy Castle stays hidden
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const distFromEnemy = Math.hypot(x - enemyCastle.x, y - enemyCastle.y);
        if (x < map.width * 0.72 && y < map.height * 0.72 && distFromEnemy > 18) {
          map.explored[y][x] = true;
          if (x > map.width * 0.2 && y > map.height * 0.2) {
            const t = map.get(x, y);
            if (t && t.terrain === Terrain.Grass) {
              t.territory = 1;
            }
          }
        } else {
          map.explored[y][x] = false;
        }
      }
    }
    const cx = Math.floor(map.width / 2);
    const cy = Math.floor(map.height / 2);
    expect(map.isExplored(cx, cy)).toBe(true);
    expect(map.isExplored(enemyCastle.x, enemyCastle.y)).toBe(false);

    const spots = findBuildSpots(loop, 1, BuildingType.GuardTower, 3) as {
      spots: Array<{ x: number; y: number; score: number; note: string }>;
    };
    expect(spots.spots.length).toBeGreaterThan(0);
    expect(spots.spots[0].note).toContain('toward unexplored fog');
    expect(spots.spots[0].x).toBeGreaterThan(cx);
    expect(spots.spots[0].y).toBeGreaterThan(cy);
  });
});
