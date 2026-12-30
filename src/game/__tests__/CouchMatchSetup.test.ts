import { createCouchMatch, evaluateCouchMatchOutcome } from '../CouchMatchSetup';
import { GameLoop } from '../GameLoop';
import { Economy } from '../Economy';
import { ALL_RESOURCES, BuildingType, ResourceType } from '../../economy/types';

describe('CouchMatchSetup (2–4 Players + AI + Teams)', () => {
  test('creates a 2P Co-op vs 2 AI match with shared allied vision and independent stockpiles', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 2, difficulty: 'normal' },
        { playerId: 4, kind: 'ai', nation: 'romans', team: 2, difficulty: 'hard' },
      ],
    });

    // 4 Castles placed (one per seat): human seats start with 5 (3/2), AI seats with 3 (2/1) inside HQ
    const castles = loop.economy.buildings.filter((b) => b.kind === BuildingType.Castle);
    expect(castles).toHaveLength(4);
    expect(loop.economy.logistics.getItems()).toHaveLength(0);
    for (const c of castles) {
      const expected = c.ownerId <= 2 ? 5 : 3;
      expect(c.garrisonUnitIds).toHaveLength(expected);
      for (const uid of c.garrisonUnitIds ?? []) {
        expect(loop.unitManager.getUnit(uid)?.isGarrisoned()).toBe(true);
      }
      const stock = loop.economy.getStockpile(c.ownerId);
      let totalStored = 0;
      for (const r of ALL_RESOURCES) {
        expect(c.inputBuffer[r]).toBe(stock[r]);
        expect(c.inputBuffer[r]).toBeLessThanOrEqual(Economy.CASTLE_STORAGE_CAPACITY);
        totalStored += c.inputBuffer[r];
      }
      expect(totalStored).toBeGreaterThan(0);
    }

    // Each AI starting GuardTower also starts garrisoned with 3 defenders (2/1)
    const aiTowers = loop.economy.buildings.filter((b) => b.kind === BuildingType.GuardTower);
    expect(aiTowers).toHaveLength(2);
    for (const tw of aiTowers) {
      expect(tw.garrisonUnitIds).toHaveLength(3);
    }

    // 2 independent AI controllers for seats 3 & 4
    expect(loop.aiControllers).toHaveLength(2);
    expect(loop.aiControllers.map((a) => a.ownerId)).toEqual([3, 4]);

    // Team 1 players are allies, hostile to Team 2
    expect(loop.diplomacy.areAllies(1, 2)).toBe(true);
    expect(loop.diplomacy.isHostile(1, 2)).toBe(false);
    expect(loop.diplomacy.isHostile(1, 3)).toBe(true);
    expect(loop.diplomacy.isHostile(2, 4)).toBe(true);
    expect(loop.diplomacy.areAllies(3, 4)).toBe(true);

    // Per-player stockpiles & Castle warehouse inventories are independent and stay synced
    const p1Castle = castles.find((b) => b.ownerId === 1)!;
    const p2Castle = castles.find((b) => b.ownerId === 2)!;
    const p1PlanksBefore = loop.economy.getResource(ResourceType.Planks, 1);
    const p2PlanksBefore = loop.economy.getResource(ResourceType.Planks, 2);
    loop.economy.removeResource(ResourceType.Planks, 5, 2);
    expect(loop.economy.getResource(ResourceType.Planks, 1)).toBe(p1PlanksBefore);
    expect(loop.economy.getResource(ResourceType.Planks, 2)).toBe(p2PlanksBefore - 5);
    expect(p1Castle.inputBuffer[ResourceType.Planks]).toBe(p1PlanksBefore);
    expect(p2Castle.inputBuffer[ResourceType.Planks]).toBe(p2PlanksBefore - 5);

    // Shared allied Fog of War reveals teammate's (Player 2) Castle!
    expect(loop.map.isExplored(p2Castle.x, p2Castle.y)).toBe(true);

    // Match starts in playing state
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('playing');

    // Eliminating Team 2 castles grants victory to Team 1
    for (const c of castles.filter((b) => b.ownerId === 3 || b.ownerId === 4)) {
      c.hp = 0;
    }
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('victory');
  });

  test('runs 30 multi-AI ticks cleanly without errors', () => {
    const loop = createCouchMatch({
      width: 60,
      height: 60,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 3, difficulty: 'normal' },
      ],
    });
    for (let i = 0; i < 30; i++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
    }
    expect(loop.state.ticks).toBeGreaterThanOrEqual(30);
    expect(evaluateCouchMatchOutcome(loop, 1)).toBe('playing');
  });

  test('always keeps Player 1 territory border + 1-tile outer margin visible even across culled ticks', () => {
    const loop = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
        { playerId: 3, kind: 'ai', nation: 'incas', team: 2, difficulty: 'normal' },
      ],
    });

    const assertP1BorderVisible = () => {
      let ownedCount = 0;
      for (let y = 0; y < loop.map.height; y++) {
        for (let x = 0; x < loop.map.width; x++) {
          if (loop.map.get(x, y)?.territory !== 1) continue;
          ownedCount++;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              const nt = loop.map.get(nx, ny);
              if (!nt) continue;
              expect(nt.visibility).toBeGreaterThan(0);
              expect(loop.map.isExplored(nx, ny)).toBe(true);
            }
          }
        }
      }
      expect(ownedCount).toBeGreaterThan(100);
    };

    assertP1BorderVisible();

    // Hostile AI castle stays fogged/unexplored
    const aiCastle = loop.economy.buildings.find((b) => b.ownerId === 3 && b.kind === BuildingType.Castle)!;
    expect(loop.map.get(aiCastle.x, aiCastle.y)?.visibility).toBe(0);
    expect(loop.map.isExplored(aiCastle.x, aiCastle.y)).toBe(false);

    // Move camera far away so tick uses updateVisibilityCulled(), then verify border +1 margin stays visible
    loop.viewCuller.setCenter(0, 0);
    loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);
    assertP1BorderVisible();
  });

  test('all game modes start with STARTING_TOOLS (18) to staff the full bootstrap chain', async () => {
    const { Economy, STARTING_TOOLS } = await import('../Economy');
    const { createRomanSkirmish } = await import('../SkirmishSetup');
    const { createCampaignMatch } = await import('../CampaignMissions');

    expect(STARTING_TOOLS).toBe(18);
    expect(new Economy().getResource(ResourceType.Tools)).toBe(STARTING_TOOLS);
    expect(new Economy().getResource(ResourceType.Tools, 2)).toBe(STARTING_TOOLS);

    const couch = createCouchMatch({
      width: 64,
      height: 64,
      localPlayerId: 1,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'human', nation: 'vikings', team: 1 },
      ],
    });
    expect(couch.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
    expect(couch.economy.getResource(ResourceType.Tools, 2)).toBe(STARTING_TOOLS);

    const skirmish = createRomanSkirmish();
    expect(skirmish.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);

    const c1 = createCampaignMatch('c1_beginning');
    const c2 = createCampaignMatch('c2_neighbor_gate');
    expect(c1.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
    expect(c2.economy.getResource(ResourceType.Tools, 1)).toBe(STARTING_TOOLS);
  });

  test('generates spacious 128/160/208 maps with wide seat separation, frontier biomes, and guaranteed veins', async () => {
    const { getSeatAnchors } = await import('../CouchMatchSetup');
    const { Terrain } = await import('../types');
    for (const sz of [128, 160, 208] as const) {
      const loop = createCouchMatch({
        width: sz,
        height: sz,
        localPlayerId: 1,
        seats: [
          { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
          { playerId: 2, kind: 'ai', nation: 'vikings', team: 2 },
          { playerId: 3, kind: 'ai', nation: 'incas', team: 3 },
          { playerId: 4, kind: 'ai', nation: 'egyptians', team: 4 },
        ],
      });
      const anchors = getSeatAnchors(sz, sz);
      expect(Math.abs(anchors[2].x - anchors[1].x)).toBeGreaterThanOrEqual(75);
      expect(Math.abs(anchors[2].y - anchors[1].y)).toBeGreaterThanOrEqual(75);

      let forests = 0;
      let mountains = 0;
      let water = 0;
      for (let y = 0; y < sz; y++) {
        for (let x = 0; x < sz; x++) {
          const ter = loop.map.get(x, y)?.terrain;
          if (ter === Terrain.Forest) forests++;
          else if (ter === Terrain.Mountain) mountains++;
          else if (ter === Terrain.Water || ter === Terrain.DeepWater) water++;
        }
      }
      expect(forests).toBeGreaterThan(250);
      expect(mountains).toBeGreaterThan(150);
      expect(water).toBeGreaterThan(100);

      const cx = Math.floor(sz / 2);
      const cy = Math.floor(sz / 2);
      const veins = loop.geologist.getAllVeins();
      for (const pid of [1, 2, 3, 4] as const) {
        const a = anchors[pid];
        const mx = a.x + (a.x < cx ? 10 : -10);
        const my = a.y + (a.y < cy ? -3 : 3);
        const near = veins.filter((v) => Math.hypot(v.x - mx, v.y - my) <= 3);
        expect(near.filter((v) => v.resource === ResourceType.Coal).length).toBeGreaterThanOrEqual(2);
        expect(near.filter((v) => v.resource === ResourceType.IronOre).length).toBeGreaterThanOrEqual(1);
        expect(near.filter((v) => v.resource === ResourceType.GoldOre).length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  test('keeps off-camera GuardTower and adjacent enemy building visible on non-full ticks and spawns 64 home stone on spacious maps', async () => {
    const { GameLoop } = await import('../GameLoop');
    const { Terrain } = await import('../types');
    const loop = createCouchMatch({
      width: 128,
      height: 128,
      seats: [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
      ],
      localPlayerId: 1,
      seed: 99,
    });
    loop.state.isPaused = false;
    loop.disableEnemyAI = true;

    const p1Castle = loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === BuildingType.Castle)!;
    const cx = Math.floor(loop.map.width / 2);
    const cy = Math.floor(loop.map.height / 2);
    const sx = p1Castle.x + (p1Castle.x < cx ? 5 : -5);
    const sy = p1Castle.y + (p1Castle.y < cy ? -2 : 2);
    let stoneTotal = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const s = loop.map.worldResources.getStoneAt(loop.map, sx + dx, sy + dy);
        if (s) stoneTotal += s.remaining;
      }
    }
    expect(stoneTotal).toBeGreaterThanOrEqual(64);

    // Place a completed GuardTower & nearby enemy building far away from ViewCuller (0,0) radius 10
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t1 = loop.map.get(70 + dx, 70 + dy)!;
        t1.terrain = Terrain.Grass;
        t1.territory = 1;
        const t2 = loop.map.get(76 + dx, 70 + dy)!;
        t2.terrain = Terrain.Grass;
        t2.territory = 2;
      }
    }
    const tower = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 70, 70, loop.map, 1)!;
    expect(tower).not.toBeNull();
    tower.constructionProgress = 1.0;
    tower.isActive = true;
    const enemyHut = loop.economy.tryPlaceBuilding(BuildingType.GuardTower, 76, 70, loop.map, 2)!;
    expect(enemyHut).not.toBeNull();
    enemyHut.constructionProgress = 1.0;
    enemyHut.isActive = true;

    loop.viewCuller.setCenter(0, 0);
    loop.viewCuller.setRadius(10);

    // Advance past tick 1 onto non-full ticks (e.g. ticks 2, 3, 15)
    for (let t = 0; t < 15; t++) {
      loop.update(GameLoop.BASE_TICK_INTERVAL);
      expect(loop.map.get(enemyHut.x, enemyHut.y)?.visibility ?? 0).toBeGreaterThan(0);
      expect(loop.map.isExplored(enemyHut.x, enemyHut.y)).toBe(true);
    }
  });
});
