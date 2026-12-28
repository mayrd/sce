import { BuildingType, ResourceType } from '../../economy/types';
import { Economy } from '../Economy';
import { Map as GameMap } from '../Map';
import { Unit } from '../Unit';
import { Terrain, UnitKind } from '../types';
import {
  computeBuildingProductionInfo,
  tickWorkerActivity,
  type WorkerVisualEvent,
} from '../WorkerActivity';

function createMountainMineMap(size = 24): GameMap {
  const map = new GameMap(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = map.get(x, y);
      if (tile) {
        tile.terrain = x >= 8 && x <= 14 && y >= 8 && y <= 14 ? Terrain.Mountain : Terrain.Grass;
        tile.territory = 1;
      }
    }
  }
  return map;
}

describe('MineCartActivity simulation state machine', () => {
  const mineCases: Array<{ kind: BuildingType; ore: ResourceType; label: string }> = [
    { kind: BuildingType.CoalMine, ore: ResourceType.Coal, label: 'CoalMine' },
    { kind: BuildingType.IronOreMine, ore: ResourceType.IronOre, label: 'IronOreMine' },
    { kind: BuildingType.GoldMine, ore: ResourceType.GoldOre, label: 'GoldMine' },
    { kind: BuildingType.SulfurMine, ore: ResourceType.Sulfur, label: 'SulfurMine' },
  ];

  test.each(mineCases)(
    '$label runs parked_empty -> pushing_in -> underground -> pushing_out (loaded) -> deposit -> parked_empty',
    ({ kind, ore }) => {
      const map = createMountainMineMap();
      const economy = new Economy();
      economy.addResource(ResourceType.Planks, 30);
      economy.addResource(ResourceType.Stone, 30);

      const mine = economy.tryPlaceBuilding(kind, 11, 11, map, 1)!;
      expect(mine).not.toBeNull();
      mine.constructionProgress = 1.0;
      mine.isActive = true;
      mine.inputBuffer[ResourceType.Bread] = 2;

      const miner = new Unit(1, UnitKind.Settler, 11, 12.2);
      miner.ownerId = 1;
      miner.assignTo(mine.index);
      mine.assignedSettlers.push(miner.id);

      const events: WorkerVisualEvent[] = [];
      let sawParkedEmpty = false;
      let sawPushingIn = false;
      let maxPushInProgress = -1;
      let sawUnderground = false;
      let sawPushingOut = false;
      let minPushOutProgress = 2;
      let sawLoadedOre = false;
      let sawPostDepositEmpty = false;

      for (let t = 0; t < 180; t++) {
        const goal = miner.path?.goal();
        if (goal) {
          const dx = goal.x - miner.x;
          const dy = goal.y - miner.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= 0.5) {
            miner.x = goal.x;
            miner.y = goal.y;
            miner.path = null;
          } else {
            miner.x += (dx / dist) * 0.45;
            miner.y += (dy / dist) * 0.45;
          }
        }

        tickWorkerActivity(miner, mine, economy, map, events, t, 'romans');

        const phase = mine.mineCartPhase ?? 'parked_empty';
        if (phase === 'parked_empty' && !sawPushingIn) {
          sawParkedEmpty = true;
        }
        if (miner.workPhase === 'mine_pushing_in') {
          expect(phase).toBe('pushing_in');
          sawPushingIn = true;
          maxPushInProgress = Math.max(maxPushInProgress, mine.mineCartProgress ?? 0);
          const info = computeBuildingProductionInfo(mine, economy, map, [miner], 'working', 0.4, false, 'romans');
          expect(info?.activityState).toBe('producing');
          expect(info?.status).toBe('working');
        }
        if (phase === 'underground') {
          sawUnderground = true;
          expect(mine.activelyProducing).toBe(true);
        }
        if (miner.workPhase === 'mine_pushing_out') {
          expect(phase).toBe('pushing_out');
          sawPushingOut = true;
          minPushOutProgress = Math.min(minPushOutProgress, mine.mineCartProgress ?? 1);
          if (mine.mineCartOre === ore) sawLoadedOre = true;
          const info = computeBuildingProductionInfo(mine, economy, map, [miner], 'working', 0.4, false, 'romans');
          expect(info?.activityState).toBe('producing');
          expect(info?.status).toBe('working');
        }
        if (sawPushingOut && phase === 'parked_empty') {
          sawPostDepositEmpty = true;
          break;
        }
      }

      expect(sawParkedEmpty).toBe(true);
      expect(sawPushingIn).toBe(true);
      expect(maxPushInProgress).toBeGreaterThanOrEqual(0.8);
      expect(sawUnderground).toBe(true);
      expect(sawPushingOut).toBe(true);
      expect(minPushOutProgress).toBeLessThanOrEqual(0.25);
      expect(sawLoadedOre).toBe(true);
      expect(sawPostDepositEmpty).toBe(true);
    },
  );

  test('pausing a mine mid-push resets mine cart state cleanly', () => {
    const map = createMountainMineMap();
    const economy = new Economy();
    economy.addResource(ResourceType.Planks, 30);
    economy.addResource(ResourceType.Stone, 30);

    const mine = economy.tryPlaceBuilding(BuildingType.IronOreMine, 11, 11, map, 1)!;
    mine.constructionProgress = 1.0;
    mine.isActive = true;
    mine.inputBuffer[ResourceType.Bread] = 2;

    const miner = new Unit(2, UnitKind.Settler, 11, 12.2);
    miner.ownerId = 1;
    miner.assignTo(mine.index);
    mine.assignedSettlers.push(miner.id);

    const events: WorkerVisualEvent[] = [];
    for (let t = 0; t < 120 && miner.workPhase !== 'mine_pushing_in'; t++) {
      const goal = miner.path?.goal();
      if (goal) {
        miner.x = goal.x;
        miner.y = goal.y;
        miner.path = null;
      }
      tickWorkerActivity(miner, mine, economy, map, events, t, 'vikings');
    }
    expect(miner.workPhase).toBe('mine_pushing_in');
    expect(mine.mineCartPhase).toBe('pushing_in');

    // Pause building mid-push -> cart must reset immediately on next worker tick
    mine.targetPaused = true;
    tickWorkerActivity(miner, mine, economy, map, events, 41, 'vikings');
    expect(mine.mineCartPhase).toBe('parked_empty');
    expect(mine.mineCartProgress).toBe(0);
    expect(mine.mineCartOre).toBeNull();
  });
});
