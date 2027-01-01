/**
 * SCE MCP — Tool Definitions & Dispatcher
 *
 * Exposes all gameplay, observation, lifecycle, and live Couch Multiplayer
 * tools with human-readable building/resource names.
 */

import type { PlayableNation } from '../app/AssetManifest';
import type { PingIntent } from '../core/MultiplayerNetcode';
import type { CampaignMissionId } from '../game/CampaignMissions';
import type { DecorationTier } from '../game/Decorations';
import type { DifficultyLevel } from '../game/EnemyAI';
import type { GameSessionManager } from './GameSessionManager';
import {
  buildGameSummary,
  buildGoodsDistributionView,
  buildMapOverview,
  buildProductionGuide,
  findBuildSpots,
  listBuildingsView,
  listUnitsView,
  parseBuildingType,
  parseOwnerFilter,
  parseResourceType,
} from './GameStateView';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export type McpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface McpToolResult {
  content: Array<McpContentBlock>;
  isError?: boolean;
}

const GAME_ID_PROP = {
  type: 'string',
  description: 'Optional match ID (defaults to most recently created/used match).',
};

export const MCP_TOOLS: ReadonlyArray<McpToolDefinition> = [
  // ── Lifecycle & Time ───────────────────────────────────────────────
  {
    name: 'new_match',
    description: 'Start a new solo headless match (skirmish vs AI or campaign mission).',
    inputSchema: {
      type: 'object',
      properties: {
        nation: { type: 'string', description: 'romans | vikings | incas | egyptians | ottomans | greeks (default: romans)' },
        mapSize: { type: 'number', description: 'Map width/height in tiles (48..96, default: 72).' },
        seed: { type: 'number', description: 'Optional deterministic map seed.' },
        campaignMissionId: { type: 'string', description: 'Optional campaign mission ID (e.g. c1_beginning).' },
        opponents: {
          type: 'array',
          description: 'Optional AI opponents (1..3).',
          items: {
            type: 'object',
            properties: {
              nation: { type: 'string' },
              difficulty: { type: 'string', enum: ['easy', 'normal', 'hard'] },
              team: { type: 'number' },
            },
          },
        },
      },
    },
  },
  {
    name: 'list_matches',
    description: 'List all active solo and live couch multiplayer sessions on this MCP server.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'end_match',
    description: 'Close and clean up an active match (disconnecting from the relay if multiplayer).',
    inputSchema: {
      type: 'object',
      properties: { gameId: GAME_ID_PROP },
    },
  },
  {
    name: 'advance_ticks',
    description: 'Advance a solo match by N simulation ticks (2.5 ticks = 1 sec game time). Stops early on new alert or victory/defeat by default.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        ticks: { type: 'number', description: 'Number of ticks to advance (1..1000, default: 25).' },
        stopOnAlert: { type: 'boolean', description: 'Stop early when a new alert arrives (default: true).' },
        stopOnOutcome: { type: 'boolean', description: 'Stop early on victory/defeat (default: true).' },
        stopOnStageAdvance: { type: 'boolean', description: 'Stop early when campaign stage advances or a story event triggers (default: true in campaign).' },
      },
    },
  },

  // ── Live Couch Multiplayer ─────────────────────────────────────────
  {
    name: 'create_couch_room',
    description: 'Create a live 2–4 player couch multiplayer room on mp-relay.mjs so a human player can join using the returned 4-char roomCode.',
    inputSchema: {
      type: 'object',
      properties: {
        nation: { type: 'string', description: 'Your faction (default: romans).' },
        mode: { type: 'string', enum: ['coop', 'pvp'], description: 'Match mode (default: coop).' },
        mapSize: { type: 'number', description: 'Map size (default: 72).' },
        theme: { type: 'string', description: 'Visual theme (default: spring).' },
      },
    },
  },
  {
    name: 'join_couch_room',
    description: 'Join an existing live couch multiplayer room created by a human player.',
    inputSchema: {
      type: 'object',
      properties: {
        roomCode: { type: 'string', description: '4-character room code (e.g. ABCD).' },
        nation: { type: 'string', description: 'Your faction (default: vikings).' },
      },
      required: ['roomCode'],
    },
  },
  {
    name: 'start_couch_match',
    description: 'Start a live couch room match (when acting as host player 1).',
    inputSchema: {
      type: 'object',
      properties: { gameId: GAME_ID_PROP },
    },
  },
  {
    name: 'send_chat',
    description: 'Send a short chat message to other players in a live couch room.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        text: { type: 'string', description: 'Chat message (max 240 chars).' },
      },
      required: ['text'],
    },
  },
  {
    name: 'send_map_ping',
    description: 'Send an ally map ping to coordinates (x, y) in a live couch room.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        x: { type: 'number' },
        y: { type: 'number' },
        intent: { type: 'string', enum: ['look', 'attack', 'defend', 'goods'] },
        label: { type: 'string' },
      },
      required: ['x', 'y'],
    },
  },

  // ── Observation ────────────────────────────────────────────────────
  {
    name: 'get_game_summary',
    description: 'Get a compact snapshot: tick, outcome, stockpiles, population, building counts, stalled buildings, alerts, and player standings.',
    inputSchema: {
      type: 'object',
      properties: { gameId: GAME_ID_PROP },
    },
  },
  {
    name: 'list_buildings',
    description: 'List buildings with position, HP, progress, status, garrison, and buffers (respects Fog of War for enemies).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        owner: { type: 'string', enum: ['self', 'ally', 'enemy', 'all'], description: 'Default: self.' },
        kind: { type: 'string', description: 'Optional building type name filter (e.g. Woodcutter).' },
        onlyStalled: { type: 'boolean', description: 'Only return buildings not actively working or building.' },
        limit: { type: 'number', description: 'Max buildings returned (default: 150, max: 300).' },
      },
    },
  },
  {
    name: 'get_goods_distribution',
    description:
      'Inspect current goods distribution priorities (1..5) and target stock caps (0=unlimited) with current stock levels.',
    inputSchema: {
      type: 'object',
      properties: { gameId: GAME_ID_PROP },
    },
  },
  {
    name: 'list_units',
    description: 'List units and counts by kind (respects Fog of War for enemies).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        owner: { type: 'string', enum: ['self', 'ally', 'enemy', 'all'], description: 'Default: self.' },
        kind: { type: 'string', description: 'Optional unit kind filter (e.g. Swordsman, Geologist).' },
        onlyIdle: { type: 'boolean' },
        onlyMilitary: { type: 'boolean' },
        limit: { type: 'number', description: 'Max units returned (default: 60).' },
      },
    },
  },
  {
    name: 'find_build_spots',
    description: 'Find and rank valid (x, y) placement tiles in your territory for a given building type.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        kind: { type: 'string', description: 'Building name (e.g. Woodcutter, Sawmill, Stonecutter, CoalMine, GuardTower, SmallResidence).' },
        limit: { type: 'number', description: 'Max spots returned (default: 8).' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'get_map_overview',
    description: 'Get a compact Fog-of-War-aware ASCII map (downsampled whole map, or 1:1 slice around centerX/centerY) plus key landmarks.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        centerX: { type: 'number' },
        centerY: { type: 'number' },
        radius: { type: 'number', description: 'Slice radius around center (4..20, default: 12).' },
        step: { type: 'number', description: 'Downsampling step.' },
      },
    },
  },
  {
    name: 'get_production_guide',
    description: 'Reference guide of buildable buildings with construction costs, inputs, outputs, settler requirement, housing bonus, placement requirements, and garrison cap.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Optional filter: raw | food | smiths | settlement | military | decor (alias: courage).' },
        nation: { type: 'string', description: 'Optional nation for faction-specific buildings/recipes (defaults to active match nation or romans).' },
      },
    },
  },

  // ── Economy & Building Actions ─────────────────────────────────────
  {
    name: 'place_building',
    description: 'Place a new building site at (x, y) using its readable name (e.g. Woodcutter, Sawmill, GuardTower).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        kind: { type: 'string', description: 'Building type name or numeric ID.' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['kind', 'x', 'y'],
    },
  },
  {
    name: 'place_decoration',
    description: 'Place a constructible faction monument/decoration site (small | medium | grand) at (x, y); built by settlers using Planks, Stone, and Gold.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        tier: { type: 'string', enum: ['small', 'medium', 'grand'] },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['tier', 'x', 'y'],
    },
  },
  {
    name: 'toggle_pause_building',
    description: 'Pause or resume a building (or an in-progress construction site).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
      },
      required: ['buildingIndex'],
    },
  },
  {
    name: 'demolish_building',
    description: 'Demolish an owned building (refunds 50% Planks & Stone, releases workers/garrison).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
      },
      required: ['buildingIndex'],
    },
  },
  {
    name: 'set_work_area',
    description: 'Relocate the outdoor work-area flag of a Woodcutter, Forester, Stonecutter, Farm, etc.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['buildingIndex', 'x', 'y'],
    },
  },
  {
    name: 'set_storage_filter',
    description: 'Allow or block one resource (or all resources) in a Castle, StorageYard, or Storehouse.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
        resource: { type: 'string', description: 'Resource name (e.g. Wood, Stone).' },
        allowed: { type: 'boolean' },
        all: { type: 'boolean', description: 'If set, applies to all resources at once.' },
      },
      required: ['buildingIndex'],
    },
  },
  {
    name: 'set_goods_priority',
    description: 'Configure goods distribution priority (1..5) for a resource→building rule and/or target stock cap (0=unlimited).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        resource: { type: 'string', description: 'Resource name (e.g. Coal, Wood, IronIngots).' },
        building: { type: 'string', description: 'Optional consumer building name for priority rule.' },
        priority: { type: 'number', description: 'Priority 1 (low) to 5 (high).' },
        targetQuantity: { type: 'number', description: 'Optional stockpile cap (0..200; 0=unlimited).' },
      },
      required: ['resource'],
    },
  },
  {
    name: 'gift_resource',
    description: 'Gift resources to an allied player seat.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        toPlayerId: { type: 'number' },
        resource: { type: 'string' },
        amount: { type: 'number' },
      },
      required: ['toPlayerId', 'resource', 'amount'],
    },
  },

  // ── Units, Specialists & Military ──────────────────────────────────
  {
    name: 'recruit_unit',
    description:
      'Recruit a swordsman/archer directly in your completed Castle (requires 1 Weapon stored in the Castle warehouse + 1 free Settler), or convert a free settler into a geologist or missing HQ scout at the Castle.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        role: { type: 'string', enum: ['swordsman', 'archer', 'bowman', 'geologist', 'scout'] },
        buildingIndex: {
          type: 'number',
          description: 'Optional completed Castle building index (defaults to your Castle).',
        },
      },
      required: ['role'],
    },
  },
  {
    name: 'move_units',
    description: 'Move one or more commandable units to (x, y).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        ids: { type: 'array', items: { type: 'number' } },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['ids', 'x', 'y'],
    },
  },
  {
    name: 'stop_units',
    description: 'Stop one or more commandable units immediately.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        ids: { type: 'array', items: { type: 'number' } },
      },
      required: ['ids'],
    },
  },
  {
    name: 'send_geologist',
    description: 'Dispatch your HQ Geologist to survey mountain terrain at (x, y) for ore veins.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'send_scout',
    description: 'Dispatch your HQ Scout to explore near border coordinates (x, y).',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'recall_specialist',
    description: 'Recall your Geologist or Scout back to the Castle.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        kind: { type: 'string', enum: ['geologist', 'scout'] },
      },
      required: ['kind'],
    },
  },
  {
    name: 'garrison_tower',
    description: 'Garrison the nearest free soldier into an owned military building.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
      },
      required: ['buildingIndex'],
    },
  },
  {
    name: 'ungarrison_tower',
    description: 'Withdraw one soldier from an owned military building.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
      },
      required: ['buildingIndex'],
    },
  },
  {
    name: 'set_tower_garrison_target',
    description: 'Set desired swordsmen and bowmen counts for a GuardTower or Fortress.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
        desiredSwordsmen: { type: 'number' },
        desiredBowmen: { type: 'number' },
      },
      required: ['buildingIndex', 'desiredSwordsmen', 'desiredBowmen'],
    },
  },
  {
    name: 'set_military_doctrine',
    description:
      'Configure military doctrine (staffingOrder, defaultTowerFill), apply a fill preset across all towers, or recall wounded soldiers to the Castle.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        staffingOrder: {
          type: 'string',
          enum: ['strongest', 'weakest'],
          description: 'Optional rank priority when staffing GuardTowers/Fortresses.',
        },
        defaultTowerFill: {
          type: 'string',
          enum: ['minimal', 'balanced', 'full'],
          description: 'Optional default fill level for newly completed towers.',
        },
        applyAllTowersFill: {
          type: 'string',
          enum: ['minimal', 'balanced', 'full'],
          description: 'Optional preset applied immediately to all owned towers.',
        },
        recallWounded: {
          type: 'boolean',
          description: 'If true, recalls wounded soldiers from towers back to the Castle HQ.',
        },
        buildingIndex: {
          type: 'number',
          description: 'Optional specific tower index when recallWounded is true.',
        },
      },
    },
  },
  {
    name: 'send_tower_soldier_to_castle',
    description: 'Send a specific garrisoned soldier from a tower back to the Castle.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
        unitId: { type: 'number' },
      },
      required: ['buildingIndex', 'unitId'],
    },
  },
  {
    name: 'call_castle_soldier_to_tower',
    description: 'Call a specific soldier from the Castle to garrison a tower.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number' },
        unitId: { type: 'number' },
      },
      required: ['buildingIndex', 'unitId'],
    },
  },
  {
    name: 'promote_castle_soldier',
    description: 'Promote a soldier stationed in your Castle to the next rank.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: {
          type: 'number',
          description: 'Optional completed Castle building index (defaults to your Castle).',
        },
        kind: { type: 'string', enum: ['swordsman', 'bowman', 'archer'] },
        fromRank: { type: 'number', description: 'Optional current rank (0..3, default: 0).' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'launch_tower_assault',
    description: 'Launch an S2-style assault from nearby friendly towers against an enemy military building.',
    inputSchema: {
      type: 'object',
      properties: {
        gameId: GAME_ID_PROP,
        buildingIndex: { type: 'number', description: 'Target enemy building index.' },
        count: { type: 'number', description: 'Number of attackers to dispatch.' },
      },
      required: ['buildingIndex', 'count'],
    },
  },
];

function okJson(data: unknown): McpToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function errJson(message: string): McpToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
  };
}

function asOptionalGameId(args: Record<string, unknown>): string | undefined {
  return typeof args.gameId === 'string' && args.gameId.trim() ? args.gameId.trim() : undefined;
}

export async function callMcpTool(
  manager: GameSessionManager,
  name: string,
  rawArgs?: Record<string, unknown>,
): Promise<McpToolResult> {
  const args = rawArgs ?? {};
  const gameId = asOptionalGameId(args);

  try {
    switch (name) {
      // ── Lifecycle & Time ───────────────────────────────────────────
      case 'new_match': {
        const res = manager.createSoloMatch({
          nation: typeof args.nation === 'string' ? args.nation : undefined,
          mapSize: typeof args.mapSize === 'number' ? args.mapSize : undefined,
          seed: typeof args.seed === 'number' ? args.seed : undefined,
          campaignMissionId:
            typeof args.campaignMissionId === 'string'
              ? (args.campaignMissionId as CampaignMissionId)
              : undefined,
          opponents: Array.isArray(args.opponents)
            ? (args.opponents as Array<{ nation?: string; difficulty?: DifficultyLevel; team?: number }>)
            : undefined,
        });
        return okJson(res);
      }

      case 'list_matches':
        return okJson({ matches: manager.listMatches() });

      case 'end_match': {
        const closed = manager.endMatch(gameId);
        return okJson({ closed });
      }

      case 'advance_ticks': {
        const ticks = typeof args.ticks === 'number' ? args.ticks : 25;
        const res = manager.advanceTicks(gameId, ticks, {
          stopOnAlert: typeof args.stopOnAlert === 'boolean' ? args.stopOnAlert : undefined,
          stopOnOutcome: typeof args.stopOnOutcome === 'boolean' ? args.stopOnOutcome : undefined,
          stopOnStageAdvance:
            typeof args.stopOnStageAdvance === 'boolean' ? args.stopOnStageAdvance : undefined,
        });
        return okJson(res);
      }

      // ── Live Couch Multiplayer ─────────────────────────────────────
      case 'create_couch_room': {
        const res = await manager.createCouchRoom({
          nation: typeof args.nation === 'string' ? args.nation : undefined,
          mode: args.mode === 'pvp' ? 'pvp' : 'coop',
          mapSize: typeof args.mapSize === 'number' ? args.mapSize : undefined,
          theme: typeof args.theme === 'string' ? args.theme : undefined,
        });
        return okJson(res);
      }

      case 'join_couch_room': {
        const res = await manager.joinCouchRoom({
          roomCode: String(args.roomCode ?? ''),
          nation: typeof args.nation === 'string' ? args.nation : undefined,
        });
        return okJson(res);
      }

      case 'start_couch_match':
        return okJson(await manager.startCouchMatch(gameId));

      case 'send_chat':
        return okJson(manager.sendChat(gameId, String(args.text ?? '')));

      case 'send_map_ping':
        return okJson(
          manager.sendMapPing(
            gameId,
            Number(args.x),
            Number(args.y),
            typeof args.intent === 'string' ? (args.intent as PingIntent) : undefined,
            typeof args.label === 'string' ? args.label : undefined,
          ),
        );

      // ── Observation ────────────────────────────────────────────────
      case 'get_game_summary': {
        const session = manager.getSession(gameId);
        if (!session.loop) {
          return okJson({
            gameId: session.gameId,
            mode: session.mode,
            roomCode: session.roomCode,
            mpConnected: session.mpConnected,
            mpStarted: session.mpStarted,
            playerId: session.playerId,
            room: session.room,
            status: 'waiting_in_lobby',
          });
        }
        return okJson(buildGameSummary(session.loop, session.playerId, manager.getSummaryMeta(session)));
      }

      case 'list_buildings': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        const owner = parseOwnerFilter(args.owner);
        if (owner === null) {
          return errJson(
            `Invalid owner filter "${String(args.owner)}". Expected one of: self, ally, enemy, all.`,
          );
        }
        return okJson(
          listBuildingsView(loop, session.playerId, {
            owner,
            kind: typeof args.kind === 'string' ? args.kind : undefined,
            onlyStalled: Boolean(args.onlyStalled),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          }),
        );
      }

      case 'get_goods_distribution': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        return okJson(buildGoodsDistributionView(loop, session.playerId));
      }

      case 'list_units': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        const owner = parseOwnerFilter(args.owner);
        if (owner === null) {
          return errJson(
            `Invalid owner filter "${String(args.owner)}". Expected one of: self, ally, enemy, all.`,
          );
        }
        return okJson(
          listUnitsView(loop, session.playerId, {
            owner,
            kind: typeof args.kind === 'string' ? args.kind : undefined,
            onlyIdle: Boolean(args.onlyIdle),
            onlyMilitary: Boolean(args.onlyMilitary),
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          }),
        );
      }

      case 'find_build_spots': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        const kind = parseBuildingType(args.kind as string | number);
        if (kind === null) return errJson(`Unknown building type "${String(args.kind)}".`);
        const limit = typeof args.limit === 'number' ? args.limit : 8;
        return okJson(findBuildSpots(loop, session.playerId, kind, limit));
      }

      case 'get_map_overview': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        return okJson(
          buildMapOverview(loop, session.playerId, {
            centerX: typeof args.centerX === 'number' ? args.centerX : undefined,
            centerY: typeof args.centerY === 'number' ? args.centerY : undefined,
            radius: typeof args.radius === 'number' ? args.radius : undefined,
            step: typeof args.step === 'number' ? args.step : undefined,
          }),
        );
      }

      case 'get_production_guide': {
        let nation: PlayableNation = 'romans';
        if (typeof args.nation === 'string' && args.nation.trim()) {
          nation = args.nation.trim().toLowerCase() as PlayableNation;
        } else {
          try {
            const session = manager.getSession(gameId);
            if (session.loop) {
              nation = (session.loop.seatNations[session.playerId] ?? 'romans') as PlayableNation;
            }
          } catch {
            // No active session — default to romans
          }
        }
        return okJson(
          buildProductionGuide(typeof args.category === 'string' ? args.category : undefined, nation),
        );
      }

      // ── Economy & Building Actions ─────────────────────────────────
      case 'place_building': {
        const kind = parseBuildingType(args.kind as string | number);
        if (kind === null) return errJson(`Unknown building type "${String(args.kind)}".`);
        const outcome = manager.dispatchAction(gameId, {
          type: 'place_building',
          payload: { kind, x: Number(args.x), y: Number(args.y) },
        });
        return okJson(outcome);
      }

      case 'place_decoration': {
        const tier = String(args.tier ?? 'small') as DecorationTier;
        const outcome = manager.dispatchAction(gameId, {
          type: 'place_decoration',
          payload: { tier, x: Number(args.x), y: Number(args.y) },
        });
        return okJson(outcome);
      }

      case 'toggle_pause_building':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'toggle_pause_building',
            payload: { buildingIndex: Number(args.buildingIndex) },
          }),
        );

      case 'demolish_building':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'demolish_building',
            payload: { buildingIndex: Number(args.buildingIndex) },
          }),
        );

      case 'set_work_area':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'set_work_area',
            payload: {
              buildingIndex: Number(args.buildingIndex),
              x: Number(args.x),
              y: Number(args.y),
            },
          }),
        );

      case 'set_storage_filter': {
        const payload: Record<string, unknown> = {
          buildingIndex: Number(args.buildingIndex),
        };
        if (args.all !== undefined) {
          payload.all = Boolean(args.all);
        } else {
          const res = parseResourceType(args.resource as string | number);
          if (res === null) return errJson(`Unknown resource "${String(args.resource)}".`);
          payload.resource = res;
          payload.allowed = Boolean(args.allowed);
        }
        return okJson(manager.dispatchAction(gameId, { type: 'set_storage_filter', payload }));
      }

      case 'set_goods_priority': {
        const session = manager.getSession(gameId);
        const loop = manager.requireLoop(session);
        const res = parseResourceType(args.resource as string | number);
        if (res === null) return errJson(`Unknown resource "${String(args.resource)}".`);
        const updates: Record<string, unknown> = { resource: args.resource };
        if (args.building !== undefined && typeof args.priority === 'number') {
          const bKind = parseBuildingType(args.building as string | number);
          if (bKind === null) return errJson(`Unknown building type "${String(args.building)}".`);
          loop.distribution.setPriority(res, bKind, args.priority);
          updates.priority = loop.distribution.getPriority(res, bKind);
          updates.building = args.building;
        }
        if (typeof args.targetQuantity === 'number') {
          loop.distribution.setTargetQuantity(res, args.targetQuantity);
          updates.targetQuantity = loop.distribution.getTargetQuantity(res);
        }
        return okJson({ ok: true, ...updates });
      }

      case 'gift_resource': {
        const res = parseResourceType(args.resource as string | number);
        if (res === null) return errJson(`Unknown resource "${String(args.resource)}".`);
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'gift_resource',
            payload: {
              to: Number(args.toPlayerId),
              resource: res,
              amount: Number(args.amount),
            },
          }),
        );
      }

      // ── Units, Specialists & Military ──────────────────────────────
      case 'recruit_unit':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'recruit_unit',
            payload: {
              role: String(args.role),
              ...(args.buildingIndex !== undefined ? { buildingIndex: Number(args.buildingIndex) } : {}),
            },
          }),
        );

      case 'move_units':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'move_units',
            payload: {
              ids: Array.isArray(args.ids) ? args.ids.map(Number) : [],
              x: Number(args.x),
              y: Number(args.y),
            },
          }),
        );

      case 'stop_units':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'stop_units',
            payload: { ids: Array.isArray(args.ids) ? args.ids.map(Number) : [] },
          }),
        );

      case 'send_geologist':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'send_geologist',
            payload: { x: Number(args.x), y: Number(args.y) },
          }),
        );

      case 'send_scout':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'send_scout',
            payload: { x: Number(args.x), y: Number(args.y) },
          }),
        );

      case 'recall_specialist':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'recall_specialist',
            payload: { kind: String(args.kind) },
          }),
        );

      case 'garrison_tower':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'garrison_tower',
            payload: { buildingIndex: Number(args.buildingIndex) },
          }),
        );

      case 'ungarrison_tower':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'ungarrison_tower',
            payload: { buildingIndex: Number(args.buildingIndex) },
          }),
        );

      case 'set_tower_garrison_target': {
        const rawSw = args.desiredSwordsmen ?? args.swordsmen;
        const rawBw = args.desiredBowmen ?? args.bowmen;
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'set_tower_garrison_target',
            payload: {
              buildingIndex: args.buildingIndex !== undefined ? Number(args.buildingIndex) : NaN,
              desiredSwordsmen: rawSw !== undefined ? Number(rawSw) : NaN,
              desiredBowmen: rawBw !== undefined ? Number(rawBw) : NaN,
            },
          }),
        );
      }

      case 'set_military_doctrine': {
        const results: Record<string, unknown> = { ok: true };
        if (args.staffingOrder !== undefined || args.defaultTowerFill !== undefined) {
          results.doctrine = manager.dispatchAction(gameId, {
            type: 'set_military_doctrine',
            payload: {
              ...(args.staffingOrder !== undefined ? { staffingOrder: args.staffingOrder } : {}),
              ...(args.defaultTowerFill !== undefined ? { defaultTowerFill: args.defaultTowerFill } : {}),
            },
          });
        }
        if (args.applyAllTowersFill !== undefined) {
          results.fillResult = manager.dispatchAction(gameId, {
            type: 'apply_all_towers_fill',
            payload: { preset: args.applyAllTowersFill },
          });
        }
        if (args.recallWounded === true) {
          results.recallResult = manager.dispatchAction(gameId, {
            type: 'recall_wounded_to_castle',
            payload:
              typeof args.buildingIndex === 'number' ? { buildingIndex: args.buildingIndex } : {},
          });
        }
        return okJson(results);
      }

      case 'send_tower_soldier_to_castle':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'send_tower_soldier_to_castle',
            payload: { buildingIndex: Number(args.buildingIndex), unitId: Number(args.unitId) },
          }),
        );

      case 'call_castle_soldier_to_tower':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'call_castle_soldier_to_tower',
            payload: { buildingIndex: Number(args.buildingIndex), unitId: Number(args.unitId) },
          }),
        );

      case 'promote_castle_soldier':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'promote_castle_soldier',
            payload: {
              ...(args.buildingIndex !== undefined ? { buildingIndex: Number(args.buildingIndex) } : {}),
              kind: String(args.kind ?? args.role ?? ''),
              fromRank: args.fromRank === undefined ? 0 : Number(args.fromRank),
            },
          }),
        );

      case 'launch_tower_assault':
        return okJson(
          manager.dispatchAction(gameId, {
            type: 'launch_tower_assault',
            payload: {
              buildingIndex: Number(args.buildingIndex),
              count: Number(args.count),
            },
          }),
        );

      default:
        return errJson(`Unknown tool "${name}".`);
    }
  } catch (err) {
    return errJson(err instanceof Error ? err.message : String(err));
  }
}
