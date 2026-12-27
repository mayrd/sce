import {
  PLAYER_COLORS,
  PLAYER_COLOR_COUNT,
  PLAYER_COLOR_IDS,
  cycleNextPlayerColor,
  getPlayerColor,
  getPlayerColorById,
  normalizePlayerColorId,
  pickDistinctPlayerColors,
  resolveSeatColorId,
} from '../AssetManifest';
import { createCouchMatch } from '../../game/CouchMatchSetup';

describe('10-color player palette & seat color assignment', () => {
  test('defines 10 unique high-contrast player colors while preserving legacy 1..4', () => {
    expect(PLAYER_COLOR_COUNT).toBe(10);
    expect(PLAYER_COLOR_IDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const seenHex = new Set<string>();
    const seenNames = new Set<string>();
    for (const cid of PLAYER_COLOR_IDS) {
      const entry = PLAYER_COLORS[cid];
      expect(entry.id).toBe(cid);
      expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(entry.num).toBe(parseInt(entry.hex.slice(1), 16));
      expect(entry.name.length).toBeGreaterThan(0);
      expect(seenHex.has(entry.hex)).toBe(false);
      expect(seenNames.has(entry.name)).toBe(false);
      seenHex.add(entry.hex);
      seenNames.add(entry.name);
      expect(getPlayerColorById(cid)).toBe(entry);
    }

    expect(PLAYER_COLORS[1].hex).toBe('#e5534b');
    expect(PLAYER_COLORS[2].hex).toBe('#4ea1ff');
    expect(PLAYER_COLORS[3].hex).toBe('#3ec985');
    expect(PLAYER_COLORS[4].hex).toBe('#f2b84b');
  });

  test('normalizes, resolves, picks distinct colors, and cycles skipping taken colors', () => {
    expect(normalizePlayerColorId(7)).toBe(7);
    expect(normalizePlayerColorId(0, 2)).toBe(2);
    expect(normalizePlayerColorId(11, 3)).toBe(3);
    expect(normalizePlayerColorId(4.5, 1)).toBe(1);
    expect(normalizePlayerColorId('5', 4)).toBe(4);

    expect(resolveSeatColorId(1, { 1: 9, 2: 10 })).toBe(9);
    expect(resolveSeatColorId(2, { 1: 9, 2: 10 })).toBe(10);
    expect(resolveSeatColorId(3, { 1: 9 })).toBe(3);
    expect(resolveSeatColorId(99, undefined)).toBe(1);

    expect(getPlayerColor(1, { 1: 5 }).hex).toBe(PLAYER_COLORS[5].hex);
    expect(getPlayerColor(2).hex).toBe(PLAYER_COLORS[2].hex);
    expect(getPlayerColorById(99).id).toBe(1);

    expect(pickDistinctPlayerColors([5], 3)).toEqual([1, 2, 3]);
    expect(pickDistinctPlayerColors([1, 2, 3, 4], 3)).toEqual([5, 6, 7]);
    expect(cycleNextPlayerColor(1, new Set([2, 3]))).toBe(4);
    expect(cycleNextPlayerColor(10, new Set())).toBe(1);
    expect(cycleNextPlayerColor(9, new Set([10, 1]))).toBe(2);
  });

  test('createCouchMatch persists custom seatColors onto GameLoop', () => {
    const loop = createCouchMatch({
      width: 48,
      height: 48,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1, colorId: 5 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, colorId: 7, difficulty: 'easy' },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 3, colorId: 9, difficulty: 'easy' },
        { playerId: 4, kind: 'ai', nation: 'greeks', team: 4, colorId: 10, difficulty: 'easy' },
      ],
      localPlayerId: 1,
    });

    expect(loop.seatColors[1]).toBe(5);
    expect(loop.seatColors[2]).toBe(7);
    expect(loop.seatColors[3]).toBe(9);
    expect(loop.seatColors[4]).toBe(10);
  });
});
