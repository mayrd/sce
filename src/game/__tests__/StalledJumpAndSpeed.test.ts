import { cycleGameSpeed, stepGameSpeed } from '../GameSpeedControl';
import { pickNextStalledBuilding } from '../OverviewFilter';
import { BuildingHealthStatus } from '../BuildCapabilities';
import { GameLoop } from '../GameLoop';
import { Map as GameMap } from '../Map';

describe('GameSpeedControl', () => {
  test('steps cleanly across 1 -> 1.5 -> 2 -> 4 -> 8 and clamps at bounds', () => {
    expect(stepGameSpeed(1, 1)).toBe(1.5);
    expect(stepGameSpeed(1.5, 1)).toBe(2);
    expect(stepGameSpeed(2, 1)).toBe(4);
    expect(stepGameSpeed(4, 1)).toBe(8);
    expect(stepGameSpeed(8, 1)).toBe(8);

    expect(stepGameSpeed(8, -1)).toBe(4);
    expect(stepGameSpeed(4, -1)).toBe(2);
    expect(stepGameSpeed(2, -1)).toBe(1.5);
    expect(stepGameSpeed(1.5, -1)).toBe(1);
    expect(stepGameSpeed(1, -1)).toBe(1);

    // Non-standard intermediate speeds snap cleanly
    expect(stepGameSpeed(0.5, 1)).toBe(1.5);
    expect(stepGameSpeed(3, 1)).toBe(4);
    expect(stepGameSpeed(3, -1)).toBe(1.5);
    expect(stepGameSpeed(6, 1)).toBe(8);
    expect(stepGameSpeed(6, -1)).toBe(2);
  });

  test('cycleGameSpeed wraps cleanly 1 -> 1.5 -> 2 -> 4 -> 8 -> 1 and resets unknown values', () => {
    expect(cycleGameSpeed(1)).toBe(1.5);
    expect(cycleGameSpeed(1.5)).toBe(2);
    expect(cycleGameSpeed(2)).toBe(4);
    expect(cycleGameSpeed(4)).toBe(8);
    expect(cycleGameSpeed(8)).toBe(1);
    expect(cycleGameSpeed(0.5)).toBe(1);
    expect(cycleGameSpeed(3)).toBe(1);
  });

  test('GameLoop advances ticks accurately at 1.5x and 8x speeds', () => {
    const loop15 = new GameLoop(new GameMap(16, 16));
    loop15.state.isPaused = false;
    loop15.setGameSpeed(1.5);
    loop15.update(GameLoop.BASE_TICK_INTERVAL * 2);
    expect(loop15.state.ticks).toBe(3);

    const loop8 = new GameLoop(new GameMap(16, 16));
    loop8.state.isPaused = false;
    loop8.setGameSpeed(8);
    loop8.update(GameLoop.BASE_TICK_INTERVAL);
    expect(loop8.state.ticks).toBe(8);
  });
});

describe('pickNextStalledBuilding', () => {
  test('cycles only stalled buildings in ascending index order and wraps cleanly', () => {
    const entries: Array<{ index: number; status: BuildingHealthStatus }> = [
      { index: 1, status: 'working' },
      { index: 5, status: 'no_inputs' },
      { index: 3, status: 'paused' },
      { index: 2, status: 'no_worker' },
      { index: 8, status: 'full' },
    ];

    expect(pickNextStalledBuilding(entries, null)?.index).toBe(2);
    expect(pickNextStalledBuilding(entries, 2)?.index).toBe(5);
    expect(pickNextStalledBuilding(entries, 5)?.index).toBe(8);
    expect(pickNextStalledBuilding(entries, 8)?.index).toBe(2); // wrap around

    expect(pickNextStalledBuilding([{ index: 1, status: 'working' }], null)).toBeNull();
  });
});
