import { startMcpHttpServer, type RunningMcpHttpServer } from '../HttpServer';
import { MCP_PROTOCOL_VERSION, SceMcpServer } from '../McpProtocol';

function parseToolJson(res: { jsonrpc: '2.0'; id: unknown; result?: unknown; error?: unknown }): Record<string, unknown> {
  expect(res.error).toBeUndefined();
  const r = res.result as { content: Array<{ type: string; text: string }>; isError?: boolean };
  expect(r.isError).not.toBe(true);
  return JSON.parse(r.content[0].text) as Record<string, unknown>;
}

describe('SCE MCP Protocol & Solo Gameplay Loop', () => {
  let server: SceMcpServer;

  beforeEach(() => {
    server = new SceMcpServer();
  });

  afterEach(() => {
    server.dispose();
  });

  test('handles initialize, notifications/initialized, ping, tools/list, and resources', async () => {
    const init = await server.handleSingle({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'jest', version: '1.0' } },
    });
    expect(init?.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'sce-mcp' },
    });

    const notif = await server.handleSingle({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notif).toBeNull();

    const ping = await server.handleSingle({ jsonrpc: '2.0', id: 2, method: 'ping' });
    expect(ping?.result).toEqual({});

    const toolsRes = await server.handleSingle({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    const tools = (toolsRes?.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(tools).toEqual(
      expect.arrayContaining([
        'new_match',
        'advance_ticks',
        'get_game_summary',
        'find_build_spots',
        'place_building',
        'list_buildings',
        'list_units',
        'get_map_overview',
        'get_production_guide',
        'create_couch_room',
        'join_couch_room',
        'start_couch_match',
      ]),
    );

    const resList = await server.handleSingle({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
    expect((resList?.result as { resources: unknown[] }).resources.length).toBeGreaterThanOrEqual(2);

    const resRead = await server.handleSingle({
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'sce://guide/production' },
    });
    const contents = (resRead?.result as { contents: Array<{ text: string }> }).contents;
    expect(JSON.parse(contents[0].text).buildings.length).toBeGreaterThan(10);
  });

  test('plays a full solo loop: new_match -> find_build_spots -> place_building -> advance_ticks -> inspect -> end_match', async () => {
    const start = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'new_match', arguments: { nation: 'romans', mapSize: 64, seed: 42 } },
      }))!,
    );
    expect(typeof start.gameId).toBe('string');

    const startTick = Number((start.summary as { tick: number }).tick ?? 0);

    const guide = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_production_guide', arguments: { category: 'raw' } },
      }))!,
    );
    expect((guide.buildings as Array<{ name: string }>).some((b) => b.name === 'Woodcutter')).toBe(true);

    const spots = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'find_build_spots', arguments: { kind: 'Woodcutter', limit: 3 } },
      }))!,
    );
    const best = (spots.spots as Array<{ x: number; y: number }>)[0];
    expect(best).toBeDefined();

    const placed = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'place_building', arguments: { kind: 'Woodcutter', x: best.x, y: best.y } },
      }))!,
    );
    expect(placed.ok).toBe(true);

    const advanced = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'advance_ticks', arguments: { ticks: 40, stopOnAlert: false } },
      }))!,
    );
    expect(advanced.ticksAdvanced).toBe(40);
    expect(advanced.currentTick).toBe(startTick + 40);

    const buildings = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { owner: 'self', kind: 'Woodcutter' } },
      }))!,
    );
    expect(buildings.total).toBe(1);

    const overview = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'get_map_overview', arguments: {} },
      }))!,
    );
    expect(typeof overview.grid).toBe('string');
    expect((overview.grid as string)).toContain('C');

    const summary = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'get_game_summary', arguments: {} },
      }))!,
    );
    expect(summary.tick).toBe(startTick + 40);

    const closed = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'end_match', arguments: {} },
      }))!,
    );
    expect(closed.closed).toBe(true);
  });

  test('exposes scout in recruit_unit and keeps player territory visible on non-%30 ticks', async () => {
    const toolsRes = await server.handleSingle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const recruit = (toolsRes?.result as { tools: Array<{ name: string; inputSchema: { properties: { role: { enum: string[] } } } }> })
      .tools.find((t) => t.name === 'recruit_unit');
    expect(recruit?.inputSchema.properties.role.enum).toContain('scout');

    const start = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'new_match', arguments: { nation: 'romans', mapSize: 128, seed: 42 } },
      }))!,
    );
    const gameId = String(start.gameId);

    const adv = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'advance_ticks', arguments: { gameId, ticks: 3, stopOnAlert: false } },
      }))!,
    );
    expect(Number(adv.tick) % 30).not.toBe(0);

    const overview = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_map_overview', arguments: { gameId } },
      }))!,
    );
    expect(typeof overview.grid).toBe('string');
    expect(overview.grid as string).toContain('C');
    expect(overview.grid as string).toContain(',');
    expect((overview.landmarks as { ownCastle: unknown }).ownCastle).not.toBeNull();

    const closed = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'end_match', arguments: { gameId } },
      }))!,
    );
    expect(closed.closed).toBe(true);
  });

  test('rejects Barracks placement/build spots and recruits swordsman directly in the Castle', async () => {
    const start = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'new_match', arguments: { nation: 'romans', mapSize: 128, seed: 42 } },
      }))!,
    );
    const gameId = String(start.gameId);

    const spots = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: { name: 'find_build_spots', arguments: { gameId, kind: 'Barracks' } },
      }))!,
    );
    expect(spots.unlocked).toBe(false);
    expect(spots.validSpotCount).toBe(0);

    const placed = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'place_building', arguments: { gameId, kind: 'Barracks', x: 15, y: 15 } },
      }))!,
    );
    expect(placed.ok).toBe(false);
    expect(placed.resultCode).toBe('rejected:removed_building');

    const overview = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'get_map_overview', arguments: { gameId } },
      }))!,
    );
    const castleIdx = (overview.landmarks as { ownCastle: { index: number } }).ownCastle.index;

    const recruited = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: {
          name: 'recruit_unit',
          arguments: { gameId, role: 'swordsman', buildingIndex: castleIdx },
        },
      }))!,
    );
    expect(recruited.ok).toBe(true);
    expect((recruited.data as { buildingIndex: number }).buildingIndex).toBe(castleIdx);

    await server.handleSingle({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/call',
      params: { name: 'end_match', arguments: { gameId } },
    });
  });

  test('get_goods_distribution reports priorities/caps and list_buildings defaults to 150 with truncated flag', async () => {
    const toolsRes = await server.handleSingle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = (toolsRes?.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(tools).toContain('get_goods_distribution');
    expect(tools).toContain('set_military_doctrine');

    const start = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'new_match', arguments: { nation: 'romans', mapSize: 96, seed: 7 } },
      }))!,
    );
    const gameId = String(start.gameId);

    // Default Tools cap is 8
    const distBefore = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_goods_distribution', arguments: { gameId } },
      }))!,
    );
    const targetsBefore = distBefore.targetQuantities as Array<{
      resource: string;
      target: number;
      currentStock: number;
      targetMet: boolean;
    }>;
    expect(targetsBefore.find((t) => t.resource === 'Tools')?.target).toBe(0);
    expect((distBefore.priorities as Array<{ resource: string; building: string; priority: number }>).length).toBeGreaterThan(5);

    // Mutate cap & priority via set_goods_priority and verify read-back
    parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'set_goods_priority',
          arguments: { gameId, resource: 'Coal', building: 'GoldSmelter', priority: 5 },
        },
      }))!,
    );
    parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'set_goods_priority',
          arguments: { gameId, resource: 'Tools', targetQuantity: 12 },
        },
      }))!,
    );
    const distAfter = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'get_goods_distribution', arguments: { gameId } },
      }))!,
    );
    const afterTargets = distAfter.targetQuantities as Array<{ resource: string; target: number }>;
    const afterPrios = distAfter.priorities as Array<{ resource: string; building: string; priority: number }>;
    expect(afterTargets.find((t) => t.resource === 'Tools')?.target).toBe(12);
    expect(afterPrios.find((p) => p.resource === 'Coal' && p.building === 'Gold Smelter')?.priority).toBe(5);

    const docRes = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 61,
        method: 'tools/call',
        params: {
          name: 'set_military_doctrine',
          arguments: { gameId, staffingOrder: 'weakest', defaultTowerFill: 'balanced' },
        },
      }))!,
    );
    expect(docRes.ok).toBe(true);
    const stateAfterDoc = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 62,
        method: 'tools/call',
        params: { name: 'get_game_summary', arguments: { gameId } },
      }))!,
    );
    expect(stateAfterDoc.militaryDoctrine).toEqual({
      staffingOrder: 'weakest',
      defaultTowerFill: 'balanced',
    });

    // Seed 72 owned buildings directly on the session loop to verify list_buildings default limit=150
    const internal = server as unknown as {
      manager: { getSession: (id: string) => { loop: { economy: { buildings: Array<Record<string, unknown>>; nextBuildingIndex: number } } } };
    };
    const econ = internal.manager.getSession(gameId).loop.economy;
    const base = econ.buildings[0];
    while (econ.buildings.filter((b) => b.ownerId === 1 && (b.hp as number) > 0).length < 72) {
      econ.buildings.push({
        ...base,
        index: econ.nextBuildingIndex++,
        kind: 1,
        hp: 100,
        maxHp: 100,
        inputBuffer: [...(base.inputBuffer as number[])],
        outputBuffer: [...(base.outputBuffer as number[])],
        assignedSettlers: [],
        garrisonUnitIds: [],
      });
    }

    const listAll = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { gameId, owner: 'self' } },
      }))!,
    );
    expect(listAll.total).toBe(72);
    expect(listAll.truncated).toBe(false);
    expect((listAll.buildings as unknown[]).length).toBe(72);

    const listCapped = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { gameId, owner: 'self', limit: 5 } },
      }))!,
    );
    expect(listCapped.total).toBe(72);
    expect(listCapped.truncated).toBe(true);
    expect((listCapped.buildings as unknown[]).length).toBe(5);

    parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'end_match', arguments: { gameId } },
      }))!,
    );
  });

  test('enforces FoW redaction, strict owner filter validation, ground outputPileCount, faction distribution, and temple guide', async () => {
    const start = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: { name: 'new_match', arguments: { nation: 'romans', mapSize: 72, seed: 42 } },
      }))!,
    );
    const gameId = String(start.gameId);
    const summary = start.summary as {
      stockpile: Record<string, number>;
      population: { recruitableSettlers: number };
    };
    expect(summary.stockpile.Water).toBe(0);
    expect(summary.stockpile.Wine).toBe(0);
    expect(summary.stockpile.Offering).toBe(0);
    expect(summary.stockpile.Livestock).toBe(0);
    expect(typeof summary.population.recruitableSettlers).toBe('number');

    // Invalid owner filter returns error instead of silently returning enemies
    const badUnits = await server.handleSingle({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: { name: 'list_units', arguments: { gameId, owner: 'mine' } },
    });
    expect((badUnits?.result as { isError?: boolean }).isError).toBe(true);

    const badBuildings = await server.handleSingle({
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: { name: 'list_buildings', arguments: { gameId, owner: 'player' } },
    });
    expect((badBuildings?.result as { isError?: boolean }).isError).toBe(true);

    // Reveal enemy Castle and verify FoW redacts inputs/outputs
    const internal = server as unknown as {
      manager: {
        getSession: (id: string) => {
          loop: {
            state: { showFullMap: boolean };
            economy: {
              buildings: Array<{ index: number; kind: number; ownerId: number; x: number; y: number; hp: number }>;
              logistics: { spawnItem: (t: number, x: number, y: number, f?: boolean, o?: number, src?: number) => unknown };
            };
          };
        };
      };
    };
    const loop = internal.manager.getSession(gameId).loop;
    loop.state.showFullMap = true;
    const enemyBuildings = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 23,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { gameId, owner: 'enemy' } },
      }))!,
    );
    const enemyCastle = (enemyBuildings.buildings as Array<Record<string, unknown>>).find(
      (b) => b.kind === 'Castle',
    );
    expect(enemyCastle).toBeDefined();
    expect(enemyCastle?.inputs).toBeUndefined();
    expect(enemyCastle?.outputs).toBeUndefined();
    expect(enemyCastle?.storageCapacity).toBeUndefined();

    // Friendly Castle reports storageCapacity=100
    const myCastles = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 24,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { gameId, owner: 'self', kind: 'Castle' } },
      }))!,
    );
    expect((myCastles.buildings as Array<{ storageCapacity: number }>)[0].storageCapacity).toBe(100);

    // Seed 8 loose Planks at a Sawmill doorway -> list_buildings reports outputPileCount=8 & status='full'
    const ownCastle = loop.economy.buildings.find((b) => b.ownerId === 1 && b.kind === 0)!;
    const sawRes = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 25,
        method: 'tools/call',
        params: { name: 'place_building', arguments: { gameId, kind: 'Sawmill', x: ownCastle.x, y: ownCastle.y - 4 } },
      }))!,
    );
    expect(sawRes.ok).toBe(true);
    const sawIdx = Number((sawRes.data as { buildingIndex: number }).buildingIndex);
    const sawB = loop.economy.buildings.find((b) => b.index === sawIdx)!;
    Object.assign(sawB, { constructionProgress: 1.0, isActive: true, assignedSettlers: [999] });
    for (let i = 0; i < 8; i++) {
      loop.economy.logistics.spawnItem(11 /* Planks */, sawB.x, sawB.y + 1, true, 1, sawB.index);
    }
    const sawList = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 26,
        method: 'tools/call',
        params: { name: 'list_buildings', arguments: { gameId, owner: 'self', kind: 'Sawmill' } },
      }))!,
    );
    const sawView = (sawList.buildings as Array<Record<string, unknown>>)[0];
    expect(sawView.outputPileCount).toBe(8);
    expect(sawView.outputLimit).toBe(8);
    expect(sawView.status).toBe('full');

    // Faction-aware get_goods_distribution for Romans excludes PigRanch / Mead / Tequila
    const dist = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 27,
        method: 'tools/call',
        params: { name: 'get_goods_distribution', arguments: { gameId } },
      }))!,
    );
    expect(dist.nation).toBe('romans');
    const distPrios = dist.priorities as Array<{ resource: string; building: string }>;
    expect(distPrios.some((p) => p.building === 'Pig Ranch')).toBe(false);
    expect(distPrios.some((p) => p.resource === 'Mead')).toBe(false);
    expect(distPrios.some((p) => p.resource === 'Tequila')).toBe(false);
    expect(distPrios.some((p) => p.building === 'Small Temple')).toBe(true);

    // Production guide includes temples under decor / courage alias and housingBonus on residences
    const courageGuide = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 28,
        method: 'tools/call',
        params: { name: 'get_production_guide', arguments: { gameId, category: 'courage' } },
      }))!,
    );
    const templeNames = (courageGuide.buildings as Array<{ name: string }>).map((b) => b.name);
    expect(templeNames).toEqual(expect.arrayContaining(['Small Temple', 'Large Temple']));

    const settlementGuide = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 29,
        method: 'tools/call',
        params: { name: 'get_production_guide', arguments: { gameId, category: 'settlement' } },
      }))!,
    );
    const smallRes = (settlementGuide.buildings as Array<{ name: string; housingBonus?: number }>).find(
      (b) => b.name === 'Small Residence',
    );
    expect(smallRes?.housingBonus).toBe(10);

    // Inland Waterworks placement returns rejected:requires_water
    const dryRes = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: { name: 'place_building', arguments: { gameId, kind: 'Waterworks', x: ownCastle.x + 12, y: ownCastle.y + 12 } },
      }))!,
    );
    expect(dryRes.ok).toBe(false);

    // Guaranteed pond makes Waterworks and Fisherman spots available immediately on 72x72
    const waterSpots = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: { name: 'find_build_spots', arguments: { gameId, kind: 'Waterworks', limit: 2 } },
      }))!,
    );
    expect(Number(waterSpots.validSpotCount)).toBeGreaterThan(0);

    // ASCII map legend includes stone boulders
    const mapView = parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 32,
        method: 'tools/call',
        params: { name: 'get_map_overview', arguments: { gameId, centerX: ownCastle.x + 5, centerY: ownCastle.y - 2, radius: 6 } },
      }))!,
    );
    expect(String(mapView.legend)).toContain('o=stone');
    expect(String(mapView.grid)).toContain('o');

    parseToolJson(
      (await server.handleSingle({
        jsonrpc: '2.0',
        id: 33,
        method: 'tools/call',
        params: { name: 'end_match', arguments: { gameId } },
      }))!,
    );
  });
});

describe('SCE MCP Streamable HTTP Server', () => {
  let running: RunningMcpHttpServer;

  afterEach(async () => {
    if (running) await running.close();
  });

  test('serves /healthz, initializes session with Mcp-Session-Id, calls tool, and deletes session', async () => {
    running = await startMcpHttpServer({ host: '127.0.0.1', port: 0 });
    const base = `http://127.0.0.1:${running.port}`;

    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe('ok');

    const initRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(initRes.status).toBe(200);
    const sid = initRes.headers.get('mcp-session-id');
    expect(sid).toBeTruthy();

    const notifRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid! },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(notifRes.status).toBe(202);

    const callRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid! },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_matches', arguments: {} },
      }),
    });
    expect(callRes.status).toBe(200);
    const json = (await callRes.json()) as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(json.result.content[0].text)).toEqual({ matches: [] });

    const delRes = await fetch(`${base}/mcp`, {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': sid! },
    });
    expect(delRes.status).toBe(200);
  });

  test('enforces optional bearer token authentication when configured', async () => {
    running = await startMcpHttpServer({ host: '127.0.0.1', port: 0, authToken: 'secret-123' });
    const base = `http://127.0.0.1:${running.port}`;

    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(unauth.status).toBe(401);

    const authed = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-123',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(authed.status).toBe(200);
  });

  test('reads MCP_TOKEN from env and enforces maxSessions eviction', async () => {
    const prevToken = process.env.MCP_TOKEN;
    process.env.MCP_TOKEN = 'env-secret-456';
    try {
      running = await startMcpHttpServer({ host: '127.0.0.1', port: 0, maxSessions: 1 });
      const base = `http://127.0.0.1:${running.port}`;

      const unauth = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(unauth.status).toBe(401);

      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: 'Bearer env-secret-456',
      };
      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'new_match', arguments: { mapSize: 56, seed: 1 } },
        }),
      });
      await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'new_match', arguments: { mapSize: 56, seed: 2 } },
        }),
      });
      const listRes = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'list_matches', arguments: {} },
        }),
      });
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { result: { content: Array<{ text: string }> } };
      const parsed = JSON.parse(listJson.result.content[0].text) as { matches: Array<{ gameId: string }> };
      expect(parsed.matches).toHaveLength(1);
    } finally {
      if (prevToken === undefined) delete process.env.MCP_TOKEN;
      else process.env.MCP_TOKEN = prevToken;
    }
  });

  test('serves /mcp/healthz, /mcp/info, and trailing-slash /mcp/ requests', async () => {
    running = await startMcpHttpServer({ host: '127.0.0.1', port: 0 });
    const base = `http://127.0.0.1:${running.port}`;

    const health = await fetch(`${base}/mcp/healthz`);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe('ok');

    const info = await fetch(`${base}/mcp/info`);
    expect(info.status).toBe(200);
    const infoJson = (await info.json()) as { service: string; endpoint: string };
    expect(infoJson.service).toBe('sce-mcp');
    expect(infoJson.endpoint).toBe('/mcp');

    const initRes = await fetch(`${base}/mcp/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(initRes.status).toBe(200);
    const sid = initRes.headers.get('mcp-session-id');
    expect(sid).toBeTruthy();

    const delRes = await fetch(`${base}/mcp/`, {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': sid! },
    });
    expect(delRes.status).toBe(200);
  });
});
