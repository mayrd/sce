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

      const { getBuildingWorkLayout } = require('../WorkerActivity');
      const layout = getBuildingWorkLayout(kind, 'romans');
      const outerX = mine.x + layout.mineRail.outer.dx;
      const outerY = mine.y + layout.mineRail.outer.dy;
      const archX = mine.x + layout.mineRail.arch.dx;
      const archY = mine.y + layout.mineRail.arch.dy;
      const pushStartX = mine.x + layout.mineRail.pushStart.dx;
      const pushStartY = mine.y + layout.mineRail.pushStart.dy;

      const events: WorkerVisualEvent[] = [];
      let sawParkedEmpty = false;
      let sawWalkToPushStart = false;
      let sawPushingIn = false;
      let maxPushInProgress = -1;
      let sawUnderground = false;
      let sawPushingOut = false;
      let minPushOutProgress = 2;
      let sawLoadedOre = false;
      let sawPostDepositEmpty = false;
      let prevPhase = miner.workPhase;
      let prevX = miner.x;
      let prevY = miner.y;

      for (let t = 0; t < 200; t++) {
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

        if (prevPhase === 'fetching_input' && miner.workPhase === 'walking_to_station') {
          sawWalkToPushStart = true;
          expect(mine.mineCartPhase ?? 'parked_empty').toBe('parked_empty');
        }
        if (prevPhase === 'walking_to_station' && miner.workPhase === 'mine_pushing_in') {
          // Miner walked smoothly to pushStart behind parked cart with no teleport jump
          expect(Math.hypot(miner.x - prevX, miner.y - prevY)).toBeLessThanOrEqual(0.35);
          expect(Math.hypot(miner.x - pushStartX, miner.y - pushStartY)).toBeLessThanOrEqual(0.35);
        }

        const phase = mine.mineCartPhase ?? 'parked_empty';
        if (phase === 'parked_empty' && !sawPushingIn) {
          sawParkedEmpty = true;
        }
        if (miner.workPhase === 'mine_pushing_in') {
          expect(phase).toBe('pushing_in');
          expect(miner.workTool).toBe('pickaxe');
          const p = mine.mineCartProgress ?? 0;
          const expectedT = p - 0.28;
          const ex = outerX + (archX - outerX) * expectedT;
          const ey = outerY + (archY - outerY) * expectedT;
          expect(Math.hypot(miner.x - ex, miner.y - ey)).toBeLessThanOrEqual(0.05);
          sawPushingIn = true;
          maxPushInProgress = Math.max(maxPushInProgress, p);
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
          expect(miner.workTool).toBe('pickaxe');
          const p = mine.mineCartProgress ?? 1;
          const expectedT = Math.min(1.05, p + 0.24);
          const ex = outerX + (archX - outerX) * expectedT;
          const ey = outerY + (archY - outerY) * expectedT;
          expect(Math.hypot(miner.x - ex, miner.y - ey)).toBeLessThanOrEqual(0.05);
          sawPushingOut = true;
          minPushOutProgress = Math.min(minPushOutProgress, p);
          if (mine.mineCartOre === ore) sawLoadedOre = true;
          const info = computeBuildingProductionInfo(mine, economy, map, [miner], 'working', 0.4, false, 'romans');
          expect(info?.activityState).toBe('producing');
          expect(info?.status).toBe('working');
        }
        if (sawPushingOut && phase === 'parked_empty') {
          sawPostDepositEmpty = true;
          break;
        }
        prevPhase = miner.workPhase;
        prevX = miner.x;
        prevY = miner.y;
      }

      expect(sawParkedEmpty).toBe(true);
      expect(sawWalkToPushStart).toBe(true);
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
