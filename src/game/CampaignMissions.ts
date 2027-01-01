/**
 * S4WN v3 — Settlers II-Inspired Campaign (Chapters I & II)
 *
 * Pure simulation module (zero PixiJS / DOM imports).
 *
 * Chapter I  ("The Shipwrecked"):     Peaceful learning mission (0 enemies) on a crisp 96×96 island
 *                                     with 7 monotonic narrative stages, rich stone, ensemble voices,
 *                                     waystone cache & gate discovery events.
 * Chapter II ("Neighbor at the Gate"): All buildings unlocked on a crisp 96×96 misty northern coast;
 *                                     6 narrative stages leading across the central lake to Jarl Björn's
 *                                     non-attacking Viking village holding the second Ancient Portal Gate.
 */

import { Map as GameMap } from './Map';
import { GameLoop } from './GameLoop';
import { BuildingData, Economy, STARTING_TOOLS } from './Economy';
import {
  BuildingType,
  RESOURCE_COUNT,
  ResourceType,
  isDecorationBuilding,
  maxHp,
  maxSettlers,
} from '../economy/types';
import { Terrain, UnitKind, UnitStance } from './types';
import { EnemyAI, EnemyAIBehaviorOptions } from './EnemyAI';
import { spawnHQSpecialists } from './HQSpecialists';
import { TOWER_ASSAULT_RANGE, isTowerBuilding } from './TowerWarfare';

export type CampaignMissionId = 'c1_beginning' | 'c2_neighbor_gate';
export type CampaignSpeakerId = 'octavius' | 'livia' | 'marcus' | 'bjorn';
export type CampaignObjectiveFocus =
  | 'forest'
  | 'stone'
  | 'castle'
  | 'castle_military'
  | 'ridge'
  | 'water'
  | 'front_tower'
  | 'enemy_tower'
  | 'gate';

export const SPEAKER_KEY_BY_ID: Record<CampaignSpeakerId, string> = {
  octavius: 'm.campaign.speaker.octavius',
  livia: 'm.campaign.speaker.livia',
  marcus: 'm.campaign.speaker.marcus',
  bjorn: 'm.campaign.speaker.bjorn',
};

export interface PortalGate {
  x: number;
  y: number;
  ownerId: number;
  captured: boolean;
}

export interface CampaignObjectiveItem {
  id: string;
  labelKey: string;
  current: number;
  target: number;
  done: boolean;
  focusTarget?: CampaignObjectiveFocus;
}

export interface CampaignStageDefinition {
  stageNumber: number;
  speakerId: CampaignSpeakerId;
  titleKey: string;
  storyKey: string;
  hintKey: string;
  directionKey: string;
  newlyUnlocked: BuildingType[];
  recommendedBuildings?: BuildingType[];
  recommendedDecor?: boolean;
  unlocksDecorations?: boolean;
}

export interface CampaignChronicleEntry {
  stageNumber: number;
  speakerId: CampaignSpeakerId;
  titleKey: string;
  storyKey: string;
  hintKey: string;
  directionKey: string;
  completed: boolean;
  newlyUnlocked: BuildingType[];
  unlocksDecorations: boolean;
  isDiscoveryEvent?: boolean;
  eventId?: string;
}

export interface CampaignMissionDefinition {
  id: CampaignMissionId;
  order: number;
  titleKey: string;
  subtitleKey: string;
  descKey: string;
  epilogueKey: string;
  mapSize: number;
  hasEnemy: boolean;
  progressiveUnlocks: boolean;
  gateX: number;
  gateY: number;
  stages: CampaignStageDefinition[];
  nextMissionId: CampaignMissionId | null;
}

export interface CampaignRuntimeState {
  missionId: CampaignMissionId;
  stageIndex: number;
  unlockedBuildings: BuildingType[];
  decorationsUnlocked: boolean;
  passiveAi: boolean;
  triggeredEventIds: string[];
}

export interface SerializedCampaignState {
  missionId: CampaignMissionId;
  stageIndex: number;
  portalGate: PortalGate;
  passiveAi: boolean;
  triggeredEventIds?: string[];
}

export interface CampaignHudSnapshot {
  missionId: CampaignMissionId;
  missionOrder: number;
  titleKey: string;
  epilogueKey: string;
  speakerId: CampaignSpeakerId;
  speakerKey: string;
  stageIndex: number;
  stageCount: number;
  stageTitleKey: string;
  storyKey: string;
  hintKey: string;
  directionKey: string;
  gateDistanceTiles: number;
  chronicleEntries: CampaignChronicleEntry[];
  objectives: CampaignObjectiveItem[];
  unlockedBuildings: BuildingType[] | null;
  recommendedBuildings: BuildingType[];
  recommendedDecor: boolean;
  decorationsUnlocked: boolean;
  triggeredEventIds: string[];
  gateX: number;
  gateY: number;
  gateOwnerId: number;
  gateExplored: boolean;
  gateCaptured: boolean;
  nextMissionId: CampaignMissionId | null;
}

export interface CampaignProgressUpdate {
  snapshot: CampaignHudSnapshot;
  stageAdvanced: boolean;
  newlyUnlocked: BuildingType[];
  unlockedDecorNow: boolean;
  newEvents: CampaignChronicleEntry[];
}

export const PORTAL_LANDMARK_RADIUS = 2.3;
export const CAMPAIGN_PROGRESS_KEY = 's4wn_campaign_progress';
export const C1_WAYSTONE_X = 48;
export const C1_WAYSTONE_Y = 48;
export const C2_VIKING_TOWER_X = 66;
export const C2_VIKING_TOWER_Y = 69;

export const PASSIVE_CAMPAIGN_AI_BEHAVIOR: Readonly<EnemyAIBehaviorOptions> = {
  allowRaids: false,
  allowExpand: false,
  allowInterceptorDispatch: false,
  maxGarrisonOverride: 5,
  towerDamageOverride: 6,
};

const FOOD_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  BuildingType.Farm,
  BuildingType.Fisherman,
  BuildingType.Waterworks,
  BuildingType.Mill,
  BuildingType.Bakery,
  BuildingType.SheepRanch,
  BuildingType.PigRanch,
  BuildingType.GoatRanch,
  BuildingType.GooseRanch,
  BuildingType.Butcher,
]);

const MINE_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  BuildingType.CoalMine,
  BuildingType.IronOreMine,
  BuildingType.GoldMine,
  BuildingType.Mine,
]);

const C1_STAGES: CampaignStageDefinition[] = [
  {
    stageNumber: 1,
    speakerId: 'octavius',
    titleKey: 'm.campaign.c1.s1.title',
    storyKey: 'm.campaign.c1.s1.story',
    hintKey: 'm.campaign.c1.s1.hint',
    directionKey: 'm.campaign.c1.s1.dir',
    newlyUnlocked: [
      BuildingType.Woodcutter,
      BuildingType.Forester,
      BuildingType.Sawmill,
    ],
    recommendedBuildings: [BuildingType.Woodcutter, BuildingType.Sawmill, BuildingType.Forester],
  },
  {
    stageNumber: 2,
    speakerId: 'livia',
    titleKey: 'm.campaign.c1.s2.title',
    storyKey: 'm.campaign.c1.s2.story',
    hintKey: 'm.campaign.c1.s2.hint',
    directionKey: 'm.campaign.c1.s2.dir',
    newlyUnlocked: [
      BuildingType.Stonecutter,
      BuildingType.SmallResidence,
      BuildingType.StorageYard,
    ],
    recommendedBuildings: [BuildingType.Stonecutter, BuildingType.SmallResidence],
  },
  {
    stageNumber: 3,
    speakerId: 'marcus',
    titleKey: 'm.campaign.c1.s3.title',
    storyKey: 'm.campaign.c1.s3.story',
    hintKey: 'm.campaign.c1.s3.hint',
    directionKey: 'm.campaign.c1.s3.dir',
    newlyUnlocked: [BuildingType.GuardTower],
    recommendedBuildings: [BuildingType.GuardTower],
  },
  {
    stageNumber: 4,
    speakerId: 'livia',
    titleKey: 'm.campaign.c1.s4.title',
    storyKey: 'm.campaign.c1.s4.story',
    hintKey: 'm.campaign.c1.s4.hint',
    directionKey: 'm.campaign.c1.s4.dir',
    newlyUnlocked: [
      BuildingType.Fisherman,
      BuildingType.Waterworks,
      BuildingType.Farm,
      BuildingType.Mill,
      BuildingType.Bakery,
      BuildingType.SheepRanch,
      BuildingType.PigRanch,
      BuildingType.GoatRanch,
      BuildingType.GooseRanch,
      BuildingType.Butcher,
      BuildingType.CoalMine,
      BuildingType.IronOreMine,
      BuildingType.GoldMine,
    ],
    recommendedBuildings: [
      BuildingType.Fisherman,
      BuildingType.Farm,
      BuildingType.Waterworks,
      BuildingType.CoalMine,
    ],
  },
  {
    stageNumber: 5,
    speakerId: 'livia',
    titleKey: 'm.campaign.c1.s5.title',
    storyKey: 'm.campaign.c1.s5.story',
    hintKey: 'm.campaign.c1.s5.hint',
    directionKey: 'm.campaign.c1.s5.dir',
    newlyUnlocked: [
      BuildingType.IronSmelter,
      BuildingType.GoldSmelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
    ],
    recommendedBuildings: [
      BuildingType.IronSmelter,
      BuildingType.Toolsmith,
      BuildingType.Weaponsmith,
    ],
  },
  {
    stageNumber: 6,
    speakerId: 'octavius',
    titleKey: 'm.campaign.c1.s6.title',
    storyKey: 'm.campaign.c1.s6.story',
    hintKey: 'm.campaign.c1.s6.hint',
    directionKey: 'm.campaign.c1.s6.dir',
    newlyUnlocked: [
      BuildingType.MediumResidence,
      BuildingType.Fortress,
      BuildingType.Vineyard,
      BuildingType.Winery,
      BuildingType.Apiary,
      BuildingType.MeadMaker,
      BuildingType.AgaveFarm,
      BuildingType.Distillery,
      BuildingType.SmallTemple,
      BuildingType.LargeTemple,
    ],
    recommendedBuildings: [BuildingType.Fortress, BuildingType.SmallTemple],
    recommendedDecor: true,
    unlocksDecorations: true,
  },
  {
    stageNumber: 7,
    speakerId: 'marcus',
    titleKey: 'm.campaign.c1.s7.title',
    storyKey: 'm.campaign.c1.s7.story',
    hintKey: 'm.campaign.c1.s7.hint',
    directionKey: 'm.campaign.c1.s7.dir',
    newlyUnlocked: [],
    recommendedBuildings: [BuildingType.Fortress, BuildingType.GuardTower],
  },
];

const C2_STAGES: CampaignStageDefinition[] = [
  {
    stageNumber: 1,
    speakerId: 'octavius',
    titleKey: 'm.campaign.c2.s1.title',
    storyKey: 'm.campaign.c2.s1.story',
    hintKey: 'm.campaign.c2.s1.hint',
    directionKey: 'm.campaign.c2.s1.dir',
    newlyUnlocked: [],
    recommendedBuildings: [BuildingType.Woodcutter, BuildingType.Sawmill, BuildingType.Stonecutter],
  },
  {
    stageNumber: 2,
    speakerId: 'marcus',
    titleKey: 'm.campaign.c2.s2.title',
    storyKey: 'm.campaign.c2.s2.story',
    hintKey: 'm.campaign.c2.s2.hint',
    directionKey: 'm.campaign.c2.s2.dir',
    newlyUnlocked: [],
    recommendedBuildings: [BuildingType.GuardTower],
  },
  {
    stageNumber: 3,
    speakerId: 'bjorn',
    titleKey: 'm.campaign.c2.s3.title',
    storyKey: 'm.campaign.c2.s3.story',
    hintKey: 'm.campaign.c2.s3.hint',
    directionKey: 'm.campaign.c2.s3.dir',
    newlyUnlocked: [],
    recommendedBuildings: [BuildingType.IronSmelter, BuildingType.Weaponsmith],
  },
  {
    stageNumber: 4,
    speakerId: 'livia',
    titleKey: 'm.campaign.c2.s4.title',
    storyKey: 'm.campaign.c2.s4.story',
    hintKey: 'm.campaign.c2.s4.hint',
    directionKey: 'm.campaign.c2.s4.dir',
    newlyUnlocked: [],
    recommendedDecor: true,
    recommendedBuildings: [BuildingType.SmallTemple, BuildingType.LargeTemple],
  },
  {
    stageNumber: 5,
    speakerId: 'octavius',
    titleKey: 'm.campaign.c2.s5.title',
    storyKey: 'm.campaign.c2.s5.story',
    hintKey: 'm.campaign.c2.s5.hint',
    directionKey: 'm.campaign.c2.s5.dir',
    newlyUnlocked: [],
    recommendedBuildings: [BuildingType.GuardTower, BuildingType.Fortress],
  },
  {
    stageNumber: 6,
    speakerId: 'octavius',
    titleKey: 'm.campaign.c2.s6.title',
    storyKey: 'm.campaign.c2.s6.story',
    hintKey: 'm.campaign.c2.s6.hint',
    directionKey: 'm.campaign.c2.s6.dir',
    newlyUnlocked: [],
  },
];

export const CAMPAIGN_MISSIONS: Record<CampaignMissionId, CampaignMissionDefinition> = {
  c1_beginning: {
    id: 'c1_beginning',
    order: 1,
    titleKey: 'm.campaign.c1.title',
    subtitleKey: 'm.campaign.c1.subtitle',
    descKey: 'm.campaign.c1.desc',
    epilogueKey: 'm.campaign.c1.epilogue',
    mapSize: 96,
    hasEnemy: false,
    progressiveUnlocks: true,
    gateX: 72,
    gateY: 70,
    stages: C1_STAGES,
    nextMissionId: 'c2_neighbor_gate',
  },
  c2_neighbor_gate: {
    id: 'c2_neighbor_gate',
    order: 2,
    titleKey: 'm.campaign.c2.title',
    subtitleKey: 'm.campaign.c2.subtitle',
    descKey: 'm.campaign.c2.desc',
    epilogueKey: 'm.campaign.c2.epilogue',
    mapSize: 96,
    hasEnemy: true,
    progressiveUnlocks: false,
    gateX: 70,
    gateY: 68,
    stages: C2_STAGES,
    nextMissionId: null,
  },
};

export const CAMPAIGN_MISSION_LIST: readonly CampaignMissionDefinition[] = [
  CAMPAIGN_MISSIONS.c1_beginning,
  CAMPAIGN_MISSIONS.c2_neighbor_gate,
];

interface DiscoveryEventDef {
  id: string;
  missionId: CampaignMissionId;
  speakerId: CampaignSpeakerId;
  titleKey: string;
  storyKey: string;
  hintKey: string;
  directionKey: string;
}

const DISCOVERY_EVENT_DEFS: Readonly<Record<string, DiscoveryEventDef>> = {
  c1_waystone_cache: {
    id: 'c1_waystone_cache',
    missionId: 'c1_beginning',
    speakerId: 'marcus',
    titleKey: 'm.campaign.ev.c1Waystone.title',
    storyKey: 'm.campaign.ev.c1Waystone.story',
    hintKey: 'm.campaign.ev.c1Waystone.hint',
    directionKey: 'm.campaign.c1.s7.dir',
  },
  c1_gate_sighted: {
    id: 'c1_gate_sighted',
    missionId: 'c1_beginning',
    speakerId: 'marcus',
    titleKey: 'm.campaign.ev.c1Gate.title',
    storyKey: 'm.campaign.ev.c1Gate.story',
    hintKey: 'm.campaign.c1.s7.hint',
    directionKey: 'm.campaign.c1.s7.dir',
  },
  c2_vikings_sighted: {
    id: 'c2_vikings_sighted',
    missionId: 'c2_neighbor_gate',
    speakerId: 'bjorn',
    titleKey: 'm.campaign.ev.c2Vikings.title',
    storyKey: 'm.campaign.ev.c2Vikings.story',
    hintKey: 'm.campaign.ev.c2Vikings.hint',
    directionKey: 'm.campaign.c2.s3.dir',
  },
  c2_gate_sighted: {
    id: 'c2_gate_sighted',
    missionId: 'c2_neighbor_gate',
    speakerId: 'marcus',
    titleKey: 'm.campaign.ev.c2Gate.title',
    storyKey: 'm.campaign.ev.c2Gate.story',
    hintKey: 'm.campaign.c2.s6.hint',
    directionKey: 'm.campaign.c2.s6.dir',
  },
};

function paintDisc(
  map: GameMap,
  cx: number,
  cy: number,
  radius: number,
  terrain: Terrain,
  elevation: number,
): void {
  const r2 = radius * radius;
  const rCeil = Math.ceil(radius);
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const t = map.get(cx + dx, cy + dy);
      if (!t) continue;
      t.terrain = terrain;
      t.elevation = elevation;
    }
  }
}

function addBuilding(
  eco: Economy,
  kind: BuildingType,
  x: number,
  y: number,
  ownerId: number,
): BuildingData {
  const hp = maxHp(kind);
  const b: BuildingData = {
    index: eco.nextBuildingIndex++,
    kind,
    x,
    y,
    hp,
    maxHp: hp,
    constructionProgress: 1.0,
    isActive: true,
    productionProgress: 0,
    productionCounter: 0,
    inputBuffer: new Array(RESOURCE_COUNT).fill(0),
    outputBuffer: new Array(RESOURCE_COUNT).fill(0),
    assignedSettlers: [],
    maxSettlers: maxSettlers(kind),
    destructionTimer: null,
    destructionProgress: null,
    ownerId,
    garrisonUnitIds: [],
  };
  eco.buildings.push(b);
  return b;
}

function garrisonSoldier(
  loop: GameLoop,
  building: BuildingData,
  kind: UnitKind,
  ownerId: number,
  stance: UnitStance,
): void {
  const u = loop.unitManager.spawnUnit(kind, building.x, building.y);
  u.ownerId = ownerId;
  u.stance = stance;
  loop.economy.garrisonUnit(building.index, u.id);
  u.garrison(building.index);
}

/** Return cumulative unlocked BuildingType list for a mission/stage, or null if all buildings are unlocked. */
export function getUnlockedBuildingsForStage(
  missionId: CampaignMissionId,
  stageIndex: number,
): BuildingType[] | null {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return null;
  const clamped = Math.max(0, Math.min(mission.stages.length - 1, stageIndex));
  const out = new Set<BuildingType>();
  for (let i = 0; i <= clamped; i++) {
    for (const kind of mission.stages[i].newlyUnlocked) {
      out.add(kind);
    }
  }
  return Array.from(out);
}

function areDecorationsUnlockedForStage(missionId: CampaignMissionId, stageIndex: number): boolean {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  const clamped = Math.max(0, Math.min(mission.stages.length - 1, stageIndex));
  for (let i = 0; i <= clamped; i++) {
    if (mission.stages[i].unlocksDecorations) return true;
  }
  return false;
}

export function isBuildingUnlockedInCampaign(
  kind: BuildingType,
  state: CampaignRuntimeState | null,
): boolean {
  if (kind === BuildingType.Barracks) return false;
  if (!state) return true;
  if (isDecorationBuilding(kind)) return areDecorationsUnlockedInCampaign(state);
  const mission = CAMPAIGN_MISSIONS[state.missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  return state.unlockedBuildings.includes(kind);
}

export function areDecorationsUnlockedInCampaign(state: CampaignRuntimeState | null): boolean {
  if (!state) return true;
  const mission = CAMPAIGN_MISSIONS[state.missionId];
  if (!mission || !mission.progressiveUnlocks) return true;
  return state.decorationsUnlocked;
}

/** 1-indexed stage in which `kind` becomes available (returns 1 if unlocked immediately). */
export function getBuildingUnlockStage(kind: BuildingType, missionId: CampaignMissionId): number {
  const mission = CAMPAIGN_MISSIONS[missionId];
  if (!mission || !mission.progressiveUnlocks) return 1;
  if (isDecorationBuilding(kind)) {
    for (const stage of mission.stages) {
      if (stage.unlocksDecorations) {
        return stage.stageNumber;
      }
    }
    return mission.stages.length;
  }
  for (const stage of mission.stages) {
    if (stage.newlyUnlocked.includes(kind)) {
      return stage.stageNumber;
    }
  }
  return mission.stages.length;
}

function seedStoneCluster(map: GameMap, cx: number, cy: number, rich = false): void {
  const offsets: Array<[number, number, 'rock_0' | 'rock_1']> = rich
    ? [
        [0, 0, 'rock_1'],
        [1, 0, 'rock_0'],
        [0, 1, 'rock_0'],
        [-1, 1, 'rock_1'],
        [1, -1, 'rock_0'],
        [-1, 0, 'rock_0'],
        [0, -1, 'rock_1'],
        [2, 0, 'rock_1'],
      ]
    : [
        [0, 0, 'rock_1'],
        [1, 0, 'rock_0'],
        [0, 1, 'rock_0'],
        [-1, 1, 'rock_1'],
        [1, -1, 'rock_0'],
        [2, 0, 'rock_1'],
      ];
  for (const [dx, dy, variant] of offsets) {
    const t = map.get(cx + dx, cy + dy);
    if (t && t.terrain === Terrain.Grass) {
      map.worldResources.placeStoneDeposit(cx + dx, cy + dy, 8, variant);
    }
  }
}

function buildChapter1Map(): GameMap {
  const size = CAMPAIGN_MISSIONS.c1_beginning.mapSize;
  const map = new GameMap(size, size, 'demo');

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = map.get(x, y);
      if (!t) continue;
      const edgeDist = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (edgeDist <= 1) {
        t.terrain = Terrain.DeepWater;
        t.elevation = -2;
      } else if (edgeDist === 2) {
        t.terrain = Terrain.Water;
        t.elevation = -1;
      } else {
        t.terrain = Terrain.Grass;
        t.elevation = 0;
      }
    }
  }

  // NW landing meadow around Castle (18, 18), pine groves, fishing bay & rich stone outcrop (64 stone)
  paintDisc(map, 18, 18, 9, Terrain.Grass, 0);
  paintDisc(map, 9, 18, 3.2, Terrain.Water, -1);
  paintDisc(map, 12, 25, 4.5, Terrain.Forest, 0);
  paintDisc(map, 13, 11, 4, Terrain.Forest, 0);
  paintDisc(map, 26, 11, 3.5, Terrain.Forest, 0);
  seedStoneCluster(map, 24, 15, true);

  // Central ore ridge — southeast of Castle, reachable by first Guard Tower
  paintDisc(map, 36, 28, 5.2, Terrain.Mountain, 4);

  // Mid-island valley with lake, groves & two generous stone outcrops along the road to the gate
  paintDisc(map, 44, 52, 3.8, Terrain.Water, -1);
  paintDisc(map, 32, 46, 4, Terrain.Forest, 0);
  paintDisc(map, 56, 44, 4, Terrain.Forest, 0);
  paintDisc(map, 46, 66, 4, Terrain.Forest, 0);
  seedStoneCluster(map, 42, 42, false);
  seedStoneCluster(map, 56, 54, false);

  // Second eastern ore massif
  paintDisc(map, 62, 34, 5.0, Terrain.Mountain, 4);

  // Clear plateau around Ancient Portal Gate (72, 70)
  paintDisc(map, 72, 70, 6.5, Terrain.Grass, 0);
  paintDisc(map, 80, 65, 3.8, Terrain.Forest, 0);
  paintDisc(map, 65, 79, 3.8, Terrain.Forest, 0);

  return map;
}

function buildChapter2Map(): GameMap {
  const size = CAMPAIGN_MISSIONS.c2_neighbor_gate.mapSize;
  const map = new GameMap(size, size, 'demo');

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = map.get(x, y);
      if (!t) continue;
      t.terrain = Terrain.Grass;
      t.elevation = 0;
    }
  }

  // Grand central lake with wide open flanks
  paintDisc(map, 46, 46, 5.5, Terrain.Water, -1);
  paintDisc(map, 46, 46, 2.5, Terrain.DeepWater, -2);

  // Player 1 starting area around Castle (18, 18) with rich stone outcrop (64 stone)
  paintDisc(map, 18, 18, 8, Terrain.Grass, 0);
  paintDisc(map, 11, 25, 4.5, Terrain.Forest, 0);
  paintDisc(map, 24, 11, 3.8, Terrain.Forest, 0);
  paintDisc(map, 9, 17, 3, Terrain.Water, -1);
  paintDisc(map, 31, 25, 4.8, Terrain.Mountain, 4);
  seedStoneCluster(map, 23, 15, true);

  // Twin frontier mountain ridges, forest belts & mid-route stone outcrops
  paintDisc(map, 34, 56, 4.5, Terrain.Mountain, 4);
  paintDisc(map, 56, 34, 4.5, Terrain.Mountain, 4);
  paintDisc(map, 38, 33, 4, Terrain.Forest, 0);
  paintDisc(map, 56, 58, 4, Terrain.Forest, 0);
  paintDisc(map, 30, 70, 4.5, Terrain.Forest, 0);
  paintDisc(map, 68, 30, 4.5, Terrain.Forest, 0);
  seedStoneCluster(map, 42, 36, false);
  seedStoneCluster(map, 36, 50, false);

  // Viking neighbor clearing & grove around Castle (81, 81)
  paintDisc(map, 81, 81, 8, Terrain.Grass, 0);
  paintDisc(map, 87, 75, 4, Terrain.Forest, 0);

  // Clear meadow around Ancient Portal Gate (70, 68) and Guard Tower (66, 69)
  paintDisc(map, 70, 68, 4, Terrain.Grass, 0);
  paintDisc(map, 66, 69, 3.5, Terrain.Grass, 0);

  return map;
}

/** Build a ready-to-play GameLoop for Campaign Chapter I or II. */
export function createCampaignMatch(missionId: CampaignMissionId): GameLoop {
  const mission = CAMPAIGN_MISSIONS[missionId];
  const isCh1 = missionId === 'c1_beginning';
  const map = isCh1 ? buildChapter1Map() : buildChapter2Map();
  const loop = new GameLoop(map);

  loop.localPlayerId = 1;
  loop.territoryManager.currentNationId = 1;
  loop.seatNations[1] = 'romans';
  loop.seatNations[2] = 'vikings';
  loop.seatColors[1] = 1;
  loop.seatColors[2] = 2;
  loop.diplomacy.setTeam(1, 1);

  const eco = loop.economy;
  const stock1 = eco.getStockpile(1);
  stock1.fill(0);
  stock1[ResourceType.Wood] = isCh1 ? 12 : 24;
  stock1[ResourceType.Planks] = isCh1 ? 26 : 24;
  stock1[ResourceType.Stone] = 22;
  stock1[ResourceType.Bread] = 12;
  stock1[ResourceType.Tools] = STARTING_TOOLS;
  stock1[ResourceType.IronIngots] = 4;
  stock1[ResourceType.Coal] = 4;
  stock1[ResourceType.Weapons] = 4;
  stock1[ResourceType.Gold] = 4;

  const p1X = 18;
  const p1Y = 18;
  const p1Castle = addBuilding(eco, BuildingType.Castle, p1X, p1Y, 1);
  eco.seedCastleStartingStock(p1Castle, 1);
  // S2×S4 hybrid warfare: all starting soldiers are stationed inside the Castle HQ (0 loose)
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Swordsman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Bowman, 1, UnitStance.Defensive);
  garrisonSoldier(loop, p1Castle, UnitKind.Bowman, 1, UnitStance.Defensive);

  const crew: Array<[UnitKind, number, number]> = [
    [UnitKind.Settler, 2, 1], [UnitKind.Settler, 3, 1], [UnitKind.Settler, 2, 2],
    [UnitKind.Settler, 3, 2], [UnitKind.Settler, 1, 2], [UnitKind.Settler, 1, 3],
    [UnitKind.Settler, 2, 3], [UnitKind.Settler, -1, 2], [UnitKind.Settler, -2, 2],
    [UnitKind.Settler, -2, 1], [UnitKind.Settler, 0, 3], [UnitKind.Settler, -1, 3],
    [UnitKind.Settler, 1, -2], [UnitKind.Settler, 2, -2], [UnitKind.Settler, 3, -2],
    [UnitKind.Settler, -1, -2], [UnitKind.Settler, 0, -2], [UnitKind.Settler, -2, -2],
    [UnitKind.Worker, 2, 0], [UnitKind.Worker, 3, 0], [UnitKind.Worker, -2, 0],
  ];
  for (const [kind, dx, dy] of crew) {
    const u = loop.unitManager.spawnUnit(kind, p1X + dx, p1Y + dy);
    u.ownerId = 1;
    if (u.canFight()) u.stance = UnitStance.Defensive;
  }
  spawnHQSpecialists(loop, p1Castle, 1);

  if (isCh1) {
    // Guaranteed mineral veins on the central ridge (36, 28)
    loop.geologist.ensureVein(34, 28, ResourceType.Coal, 3);
    loop.geologist.ensureVein(35, 28, ResourceType.Coal, 2);
    loop.geologist.ensureVein(37, 28, ResourceType.IronOre, 3);
    loop.geologist.ensureVein(38, 29, ResourceType.IronOre, 2);
    loop.geologist.ensureVein(36, 30, ResourceType.GoldOre, 2);

    // Second eastern ore massif (62, 34)
    loop.geologist.ensureVein(60, 34, ResourceType.Coal, 3);
    loop.geologist.ensureVein(62, 33, ResourceType.IronOre, 3);
    loop.geologist.ensureVein(63, 35, ResourceType.GoldOre, 3);

    loop.disableEnemyAI = true;
    loop.aiControllers = [];
  } else {
    // Guaranteed mineral veins on the home-east ridge (31, 25)
    loop.geologist.ensureVein(29, 25, ResourceType.Coal, 3);
    loop.geologist.ensureVein(30, 25, ResourceType.Coal, 2);
    loop.geologist.ensureVein(32, 25, ResourceType.IronOre, 2);
    loop.geologist.ensureVein(31, 27, ResourceType.GoldOre, 2);

    // Simple, non-attacking Viking neighbor (Jarl Björn, Player 2) holding the second Portal Gate
    loop.diplomacy.setTeam(2, 2);
    const p2Castle = addBuilding(eco, BuildingType.Castle, 81, 81, 2);
    eco.seedCastleStartingStock(p2Castle, 2);
    garrisonSoldier(loop, p2Castle, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Castle, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Castle, UnitKind.Bowman, 2, UnitStance.StandGround);

    // Beginner-friendly frontier guard post (1 Swordsman + 1 Bowman, no instant AI refill)
    const p2Tower = addBuilding(eco, BuildingType.GuardTower, C2_VIKING_TOWER_X, C2_VIKING_TOWER_Y, 2);
    p2Tower.desiredSwordsmen = 1;
    p2Tower.desiredBowmen = 1;
    garrisonSoldier(loop, p2Tower, UnitKind.Swordsman, 2, UnitStance.StandGround);
    garrisonSoldier(loop, p2Tower, UnitKind.Bowman, 2, UnitStance.StandGround);

    // Living scenic Viking village buildings
    addBuilding(eco, BuildingType.Woodcutter, 85, 77, 2);
    addBuilding(eco, BuildingType.Sawmill, 81, 86, 2);
    addBuilding(eco, BuildingType.SmallResidence, 76, 85, 2);
    addBuilding(eco, BuildingType.Farm, 86, 83, 2);

    const isHostile = (a: number, b: number) => loop.diplomacy.isHostile(a, b);
    const passiveAi = new EnemyAI(
      map,
      eco,
      loop.unitManager,
      'easy',
      isHostile,
      2,
      { ...PASSIVE_CAMPAIGN_AI_BEHAVIOR },
    );
    loop.enemyAI = passiveAi;
    loop.aiControllers = [passiveAi];
    loop.disableEnemyAI = false;
  }

  // Register Ancient Portal Gate landmark + campaign runtime state
  const gate: PortalGate = {
    x: mission.gateX,
    y: mission.gateY,
    ownerId: 0,
    captured: false,
  };
  loop.portalGate = gate;
  loop.economy.blockedLandmark = {
    x: gate.x,
    y: gate.y,
    radius: PORTAL_LANDMARK_RADIUS,
  };
  loop.campaignState = {
    missionId,
    stageIndex: 0,
    unlockedBuildings: getUnlockedBuildingsForStage(missionId, 0) ?? [],
    decorationsUnlocked: areDecorationsUnlockedForStage(missionId, 0),
    passiveAi: !isCh1,
    triggeredEventIds: [],
  };

  // Initial territory, gate ownership, visibility, housing sync, and first tick
  loop.territoryManager.updateTerritory();
  gate.ownerId = loop.map.get(gate.x, gate.y)?.territory ?? 0;
  gate.captured = gate.ownerId === loop.localPlayerId;
  loop.syncHousingPopulation('immediate');
  loop.update(GameLoop.BASE_TICK_INTERVAL + 0.01);

  return loop;
}

function countCompleted(loop: GameLoop, ownerId: number, pred: (b: BuildingData) => boolean): number {
  let count = 0;
  for (const b of loop.economy.buildings) {
    if (b.ownerId === ownerId && b.hp > 0 && b.constructionProgress >= 1.0 && pred(b)) {
      count++;
    }
  }
  return count;
}

function countCompletedDecorations(loop: GameLoop, ownerId: number): number {
  const built = countCompleted(loop, ownerId, (b) => isDecorationBuilding(b.kind));
  const legacy = loop.decorations.getDecorations().filter((d) => d.ownerId === ownerId).length;
  return built + legacy;
}

function countAliveSoldiers(loop: GameLoop, ownerId: number): number {
  return loop.unitManager
    .getAliveUnits()
    .filter((u) => u.ownerId === ownerId && u.canFight()).length;
}

function countPromotedSoldiers(loop: GameLoop, ownerId: number): number {
  return loop.unitManager
    .getAliveUnits()
    .filter((u) => u.ownerId === ownerId && u.canFight() && u.rank >= 1).length;
}

function hasFrontTowerReadyForCh2(loop: GameLoop, ownerId: number): boolean {
  const targetBuilding = loop.economy.buildings.find(
    (b) =>
      b.ownerId !== ownerId &&
      b.hp > 0 &&
      b.kind === BuildingType.GuardTower &&
      b.x === C2_VIKING_TOWER_X &&
      b.y === C2_VIKING_TOWER_Y,
  );
  const tx = targetBuilding ? targetBuilding.x : (loop.portalGate?.x ?? 70);
  const ty = targetBuilding ? targetBuilding.y : (loop.portalGate?.y ?? 68);
  for (const b of loop.economy.buildings) {
    if (b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0) continue;
    if (!isTowerBuilding(b.kind)) continue;
    if (Math.hypot(b.x - tx, b.y - ty) > TOWER_ASSAULT_RANGE) continue;
    let sw = 0;
    for (const uid of b.garrisonUnitIds ?? []) {
      const u = loop.unitManager.getUnit(uid);
      if (u && u.isAlive() && u.kind === UnitKind.Swordsman) sw++;
    }
    if (sw >= 2) return true;
  }
  return false;
}

/** Distance from the closest owned Castle or garrisoned military tower/fortress to the gate. */
function computeGateDistanceTiles(loop: GameLoop, ownerId: number, gate: PortalGate): number {
  if (gate.captured) return 0;
  let best = Infinity;
  for (const b of loop.economy.buildings) {
    if (b.ownerId !== ownerId || b.hp <= 0 || b.constructionProgress < 1.0) continue;
    const isClaimingMilitary =
      b.kind === BuildingType.Castle ||
      (isTowerBuilding(b.kind) && (b.garrisonUnitIds?.length ?? 0) >= 1);
    if (!isClaimingMilitary) continue;
    const dist = Math.hypot(b.x - gate.x, b.y - gate.y);
    if (dist < best) best = dist;
  }
  return Number.isFinite(best) ? Math.round(best) : 0;
}

function stageCompleted(loop: GameLoop, missionId: CampaignMissionId, stageIndex: number): boolean {
  const localId = loop.localPlayerId;
  if (missionId === 'c1_beginning') {
    if (stageIndex === 0) {
      return (
        countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter) >= 1 &&
        countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill) >= 1
      );
    }
    if (stageIndex === 1) {
      return (
        countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter) >= 1 &&
        countCompleted(
          loop,
          localId,
          (b) =>
            b.kind === BuildingType.SmallResidence ||
            b.kind === BuildingType.MediumResidence ||
            b.kind === BuildingType.LargeResidence,
        ) >= 1
      );
    }
    if (stageIndex === 2) {
      return (
        countCompleted(
          loop,
          localId,
          (b) => b.kind === BuildingType.GuardTower && (b.garrisonUnitIds?.length ?? 0) >= 1,
        ) >= 1
      );
    }
    if (stageIndex === 3) {
      return (
        countCompleted(loop, localId, (b) => FOOD_BUILDINGS.has(b.kind)) >= 2 &&
        countCompleted(loop, localId, (b) => MINE_BUILDINGS.has(b.kind)) >= 1
      );
    }
    if (stageIndex === 4) {
      return (
        countCompleted(loop, localId, (b) => b.kind === BuildingType.IronSmelter) >= 1 &&
        countCompleted(loop, localId, (b) => b.kind === BuildingType.Toolsmith) >= 1 &&
        countCompleted(loop, localId, (b) => b.kind === BuildingType.Weaponsmith) >= 1
      );
    }
    if (stageIndex === 5) {
      return countAliveSoldiers(loop, localId) >= 7 && countCompletedDecorations(loop, localId) >= 1;
    }
    return false;
  }

  // Chapter II (6 narrative stages, non-locking)
  if (stageIndex === 0) {
    return (
      countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter) >= 1 &&
      countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill) >= 1 &&
      countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter) >= 1
    );
  }
  if (stageIndex === 1) {
    return (
      countCompleted(
        loop,
        localId,
        (b) => isTowerBuilding(b.kind) && (b.garrisonUnitIds?.length ?? 0) >= 1,
      ) >= 1
    );
  }
  if (stageIndex === 2) {
    return (
      countCompleted(loop, localId, (b) => b.kind === BuildingType.Weaponsmith) >= 1 &&
      countAliveSoldiers(loop, localId) >= 8
    );
  }
  if (stageIndex === 3) {
    return countPromotedSoldiers(loop, localId) >= 1;
  }
  if (stageIndex === 4) {
    return hasFrontTowerReadyForCh2(loop, localId) || Boolean(loop.portalGate?.captured);
  }
  return false;
}

function buildObjectivesForState(loop: GameLoop, state: CampaignRuntimeState): CampaignObjectiveItem[] {
  const localId = loop.localPlayerId;
  const gate = loop.portalGate;
  const gateCaptured = Boolean(gate?.captured);

  if (state.missionId === 'c1_beginning') {
    switch (state.stageIndex) {
      case 0: {
        const wc = countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter);
        const sm = countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill);
        return [
          { id: 'wc', labelKey: 'm.campaign.obj.woodcutter', current: Math.min(1, wc), target: 1, done: wc >= 1, focusTarget: 'forest' },
          { id: 'sm', labelKey: 'm.campaign.obj.sawmill', current: Math.min(1, sm), target: 1, done: sm >= 1, focusTarget: 'castle' },
        ];
      }
      case 1: {
        const st = countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter);
        const res = countCompleted(
          loop,
          localId,
          (b) =>
            b.kind === BuildingType.SmallResidence ||
            b.kind === BuildingType.MediumResidence ||
            b.kind === BuildingType.LargeResidence,
        );
        return [
          { id: 'st', labelKey: 'm.campaign.obj.stonecutter', current: Math.min(1, st), target: 1, done: st >= 1, focusTarget: 'stone' },
          { id: 'res', labelKey: 'm.campaign.obj.residence', current: Math.min(1, res), target: 1, done: res >= 1, focusTarget: 'castle' },
        ];
      }
      case 2: {
        const gt = countCompleted(
          loop,
          localId,
          (b) => b.kind === BuildingType.GuardTower && (b.garrisonUnitIds?.length ?? 0) >= 1,
        );
        return [
          { id: 'gt', labelKey: 'm.campaign.obj.guardTower', current: Math.min(1, gt), target: 1, done: gt >= 1, focusTarget: 'ridge' },
        ];
      }
      case 3: {
        const food = countCompleted(loop, localId, (b) => FOOD_BUILDINGS.has(b.kind));
        const mine = countCompleted(loop, localId, (b) => MINE_BUILDINGS.has(b.kind));
        return [
          { id: 'food', labelKey: 'm.campaign.obj.food', current: Math.min(2, food), target: 2, done: food >= 2, focusTarget: 'water' },
          { id: 'mine', labelKey: 'm.campaign.obj.mine', current: Math.min(1, mine), target: 1, done: mine >= 1, focusTarget: 'ridge' },
        ];
      }
      case 4: {
        const smelter = countCompleted(loop, localId, (b) => b.kind === BuildingType.IronSmelter);
        const toolsmith = countCompleted(loop, localId, (b) => b.kind === BuildingType.Toolsmith);
        const weaponsmith = countCompleted(loop, localId, (b) => b.kind === BuildingType.Weaponsmith);
        return [
          { id: 'ironSmelter', labelKey: 'm.campaign.obj.ironSmelter', current: Math.min(1, smelter), target: 1, done: smelter >= 1, focusTarget: 'castle' },
          { id: 'toolsmith', labelKey: 'm.campaign.obj.toolsmith', current: Math.min(1, toolsmith), target: 1, done: toolsmith >= 1, focusTarget: 'castle' },
          { id: 'weaponsmith', labelKey: 'm.campaign.obj.weaponsmith', current: Math.min(1, weaponsmith), target: 1, done: weaponsmith >= 1, focusTarget: 'castle' },
        ];
      }
      case 5: {
        const soldiers = countAliveSoldiers(loop, localId);
        const decor = countCompletedDecorations(loop, localId);
        return [
          { id: 'soldiers', labelKey: 'm.campaign.obj.soldiers', current: Math.min(7, soldiers), target: 7, done: soldiers >= 7, focusTarget: 'castle_military' },
          { id: 'decor', labelKey: 'm.campaign.obj.decor', current: Math.min(1, decor), target: 1, done: decor >= 1, focusTarget: 'castle' },
        ];
      }
      default:
        return [
          { id: 'gate', labelKey: 'm.campaign.obj.claimGate', current: gateCaptured ? 1 : 0, target: 1, done: gateCaptured, focusTarget: 'gate' },
        ];
    }
  }

  // Chapter II: 6 narrative stages
  switch (state.stageIndex) {
    case 0: {
      const wc = countCompleted(loop, localId, (b) => b.kind === BuildingType.Woodcutter);
      const sm = countCompleted(loop, localId, (b) => b.kind === BuildingType.Sawmill);
      const st = countCompleted(loop, localId, (b) => b.kind === BuildingType.Stonecutter);
      return [
        { id: 'wc', labelKey: 'm.campaign.obj.woodcutter', current: Math.min(1, wc), target: 1, done: wc >= 1, focusTarget: 'forest' },
        { id: 'sm', labelKey: 'm.campaign.obj.sawmill', current: Math.min(1, sm), target: 1, done: sm >= 1, focusTarget: 'castle' },
        { id: 'st', labelKey: 'm.campaign.obj.stonecutter', current: Math.min(1, st), target: 1, done: st >= 1, focusTarget: 'stone' },
      ];
    }
    case 1: {
      const gt = countCompleted(
        loop,
        localId,
        (b) => isTowerBuilding(b.kind) && (b.garrisonUnitIds?.length ?? 0) >= 1,
      );
      return [
        { id: 'gt', labelKey: 'm.campaign.obj.guardTower', current: Math.min(1, gt), target: 1, done: gt >= 1, focusTarget: 'front_tower' },
      ];
    }
    case 2: {
      const ws = countCompleted(loop, localId, (b) => b.kind === BuildingType.Weaponsmith);
      const soldiers = countAliveSoldiers(loop, localId);
      return [
        { id: 'weaponsmith', labelKey: 'm.campaign.obj.weaponsmith', current: Math.min(1, ws), target: 1, done: ws >= 1, focusTarget: 'castle' },
        { id: 'soldiers', labelKey: 'm.campaign.obj.soldiers', current: Math.min(8, soldiers), target: 8, done: soldiers >= 8, focusTarget: 'castle_military' },
      ];
    }
    case 3: {
      const promoted = countPromotedSoldiers(loop, localId);
      return [
        { id: 'promoted', labelKey: 'm.campaign.obj.promotedSoldier', current: Math.min(1, promoted), target: 1, done: promoted >= 1, focusTarget: 'castle_military' },
      ];
    }
    case 4: {
      const ready = hasFrontTowerReadyForCh2(loop, localId) || gateCaptured;
      return [
        { id: 'frontTower', labelKey: 'm.campaign.obj.frontTowerReady', current: ready ? 1 : 0, target: 1, done: ready, focusTarget: 'front_tower' },
      ];
    }
    default:
      return [
        { id: 'gate', labelKey: 'm.campaign.obj.claimGate', current: gateCaptured ? 1 : 0, target: 1, done: gateCaptured, focusTarget: 'enemy_tower' },
      ];
  }
}

function grantWaystoneBonus(loop: GameLoop, ownerId: number): void {
  const gifts: Array<[ResourceType, number]> = [
    [ResourceType.Stone, 10],
    [ResourceType.Planks, 8],
    [ResourceType.Bread, 4],
  ];
  const castle = loop.economy.buildings.find(
    (b) => b.ownerId === ownerId && b.kind === BuildingType.Castle && b.hp > 0,
  );
  for (const [res, amt] of gifts) {
    loop.economy.addResource(res, amt, ownerId);
    if (castle) {
      loop.economy.depositBuildingInput(castle, res, amt);
    }
  }
}

function evaluateDiscoveryEvents(
  loop: GameLoop,
  state: CampaignRuntimeState,
  gate: PortalGate,
): CampaignChronicleEntry[] {
  const newlyTriggered: CampaignChronicleEntry[] = [];
  const localId = loop.localPlayerId;
  const trigger = (eventId: string) => {
    if (state.triggeredEventIds.includes(eventId)) return;
    const def = DISCOVERY_EVENT_DEFS[eventId];
    if (!def) return;
    state.triggeredEventIds.push(eventId);
    newlyTriggered.push({
      stageNumber: state.stageIndex + 1,
      speakerId: def.speakerId,
      titleKey: def.titleKey,
      storyKey: def.storyKey,
      hintKey: def.hintKey,
      directionKey: def.directionKey,
      completed: true,
      newlyUnlocked: [],
      unlocksDecorations: false,
      isDiscoveryEvent: true,
      eventId: def.id,
    });
  };

  const gateExplored = loop.state.showFullMap || loop.map.isExplored(gate.x, gate.y);

  if (state.missionId === 'c1_beginning') {
    const wsTile = loop.map.get(C1_WAYSTONE_X, C1_WAYSTONE_Y);
    const waystoneSeen =
      !state.triggeredEventIds.includes('c1_waystone_cache') &&
      Boolean(
        wsTile &&
          (loop.map.isExplored(C1_WAYSTONE_X, C1_WAYSTONE_Y) || wsTile.territory === localId),
      );
    if (waystoneSeen) {
      grantWaystoneBonus(loop, localId);
      trigger('c1_waystone_cache');
    }
    if (gateExplored && !gate.captured) {
      trigger('c1_gate_sighted');
    }
  } else {
    const vikingSeen = loop.economy.buildings.some(
      (b) =>
        b.ownerId !== localId &&
        b.hp > 0 &&
        (loop.map.isExplored(b.x, b.y) || (loop.map.get(b.x, b.y)?.visibility ?? 0) > 0.05),
    );
    if (vikingSeen) {
      trigger('c2_vikings_sighted');
    }
    if (gateExplored && !gate.captured) {
      trigger('c2_gate_sighted');
    }
  }

  return newlyTriggered;
}

/**
 * Evaluate live campaign objectives, advance narrative stages monotonically,
 * and fire one-time dynamic discovery events.
 */
export function evaluateCampaignProgress(loop: GameLoop): CampaignProgressUpdate | null {
  const state = loop.campaignState;
  const gate = loop.portalGate;
  if (!state || !gate) return null;
  if (!Array.isArray(state.triggeredEventIds)) {
    state.triggeredEventIds = [];
  }

  const mission = CAMPAIGN_MISSIONS[state.missionId];
  let stageAdvanced = false;
  const newlyUnlocked: BuildingType[] = [];
  let unlockedDecorNow = false;

  while (
    state.stageIndex < mission.stages.length - 1 &&
    stageCompleted(loop, state.missionId, state.stageIndex)
  ) {
    state.stageIndex++;
    stageAdvanced = true;
    const stage = mission.stages[state.stageIndex];
    if (mission.progressiveUnlocks) {
      for (const kind of stage.newlyUnlocked) {
        if (!state.unlockedBuildings.includes(kind)) {
          state.unlockedBuildings.push(kind);
          newlyUnlocked.push(kind);
        }
      }
      if (stage.unlocksDecorations && !state.decorationsUnlocked) {
        state.decorationsUnlocked = true;
        unlockedDecorNow = true;
      }
    }
  }

  const newEvents = evaluateDiscoveryEvents(loop, state, gate);

  const clampedIdx = Math.min(state.stageIndex, mission.stages.length - 1);
  const stage = mission.stages[clampedIdx];
  const unlockedList = mission.progressiveUnlocks ? [...state.unlockedBuildings] : null;
  const stageEntries: CampaignChronicleEntry[] = mission.stages
    .slice(0, clampedIdx + 1)
    .map((s, idx) => ({
      stageNumber: s.stageNumber,
      speakerId: s.speakerId,
      titleKey: s.titleKey,
      storyKey: s.storyKey,
      hintKey: s.hintKey,
      directionKey: s.directionKey,
      completed: idx < clampedIdx || gate.captured,
      newlyUnlocked: [...s.newlyUnlocked],
      unlocksDecorations: Boolean(s.unlocksDecorations),
    }));

  const eventEntries: CampaignChronicleEntry[] = state.triggeredEventIds
    .map((id) => DISCOVERY_EVENT_DEFS[id])
    .filter((d): d is DiscoveryEventDef => Boolean(d && d.missionId === mission.id))
    .map((def) => ({
      stageNumber: clampedIdx + 1,
      speakerId: def.speakerId,
      titleKey: def.titleKey,
      storyKey: def.storyKey,
      hintKey: def.hintKey,
      directionKey: def.directionKey,
      completed: true,
      newlyUnlocked: [],
      unlocksDecorations: false,
      isDiscoveryEvent: true,
      eventId: def.id,
    }));

  const snapshot: CampaignHudSnapshot = {
    missionId: mission.id,
    missionOrder: mission.order,
    titleKey: mission.titleKey,
    epilogueKey: mission.epilogueKey,
    speakerId: stage.speakerId,
    speakerKey: SPEAKER_KEY_BY_ID[stage.speakerId],
    stageIndex: state.stageIndex,
    stageCount: mission.stages.length,
    stageTitleKey: stage.titleKey,
    storyKey: stage.storyKey,
    hintKey: stage.hintKey,
    directionKey: stage.directionKey,
    gateDistanceTiles: computeGateDistanceTiles(loop, loop.localPlayerId, gate),
    chronicleEntries: [...stageEntries, ...eventEntries],
    objectives: buildObjectivesForState(loop, state),
    unlockedBuildings: unlockedList,
    recommendedBuildings: stage.recommendedBuildings ? [...stage.recommendedBuildings] : [],
    recommendedDecor: Boolean(stage.recommendedDecor),
    decorationsUnlocked: state.decorationsUnlocked,
    triggeredEventIds: [...state.triggeredEventIds],
    gateX: gate.x,
    gateY: gate.y,
    gateOwnerId: gate.ownerId,
    gateExplored: loop.state.showFullMap || loop.map.isExplored(gate.x, gate.y),
    gateCaptured: gate.captured,
    nextMissionId: mission.nextMissionId,
  };

  return { snapshot, stageAdvanced, newlyUnlocked, unlockedDecorNow, newEvents };
}

/**
 * Campaign victory evaluator:
 * - Defeat if no allied Castle remains.
 * - Victory strictly when the Ancient Portal Gate lies inside the player's territory.
 * - Never triggers premature domination victory on 0 enemies.
 */
export function evaluateCampaignOutcome(
  loop: GameLoop,
  localPlayerId = 1,
): 'playing' | 'victory' | 'defeat' {
  const alliedCastleAlive = loop.economy.buildings.some(
    (b) =>
      b.kind === BuildingType.Castle &&
      b.hp > 0 &&
      loop.diplomacy.areAllies(localPlayerId, b.ownerId),
  );
  if (!alliedCastleAlive) return 'defeat';
  if (loop.portalGate?.captured) return 'victory';
  return 'playing';
}

export function serializeCampaignState(loop: GameLoop): SerializedCampaignState | undefined {
  if (!loop.campaignState || !loop.portalGate) return undefined;
  return {
    missionId: loop.campaignState.missionId,
    stageIndex: loop.campaignState.stageIndex,
    portalGate: { ...loop.portalGate },
    passiveAi: loop.campaignState.passiveAi,
    triggeredEventIds: [...(loop.campaignState.triggeredEventIds ?? [])],
  };
}

export function restoreCampaignState(loop: GameLoop, data: SerializedCampaignState): void {
  const mission = CAMPAIGN_MISSIONS[data.missionId];
  if (!mission) return;

  const clampedStage = Math.max(0, Math.min(mission.stages.length - 1, data.stageIndex ?? 0));
  loop.campaignState = {
    missionId: data.missionId,
    stageIndex: clampedStage,
    unlockedBuildings: getUnlockedBuildingsForStage(data.missionId, clampedStage) ?? [],
    decorationsUnlocked: areDecorationsUnlockedForStage(data.missionId, clampedStage),
    passiveAi: Boolean(data.passiveAi),
    triggeredEventIds: Array.isArray(data.triggeredEventIds) ? [...data.triggeredEventIds] : [],
  };

  const gate: PortalGate = {
    x: data.portalGate?.x ?? mission.gateX,
    y: data.portalGate?.y ?? mission.gateY,
    ownerId: data.portalGate?.ownerId ?? 0,
    captured: Boolean(data.portalGate?.captured),
  };
  loop.portalGate = gate;
  loop.economy.blockedLandmark = {
    x: gate.x,
    y: gate.y,
    radius: PORTAL_LANDMARK_RADIUS,
  };

  if (!mission.hasEnemy) {
    loop.disableEnemyAI = true;
    loop.aiControllers = [];
  } else {
    loop.disableEnemyAI = false;
    const isHostile = (a: number, b: number) => loop.diplomacy.isHostile(a, b);
    const behavior = data.passiveAi ? { ...PASSIVE_CAMPAIGN_AI_BEHAVIOR } : {};
    const ai = new EnemyAI(loop.map, loop.economy, loop.unitManager, 'easy', isHostile, 2, behavior);
    loop.enemyAI = ai;
    loop.aiControllers = [ai];
  }
}

export function loadCompletedCampaignIds(): CampaignMissionId[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CAMPAIGN_PROGRESS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is CampaignMissionId => id === 'c1_beginning' || id === 'c2_neighbor_gate',
    );
  } catch {
    return [];
  }
}

export function markCampaignCompleted(id: CampaignMissionId): CampaignMissionId[] {
  const existing = loadCompletedCampaignIds();
  if (!existing.includes(id)) {
    existing.push(id);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify(existing));
      } catch {
        // ignore quota errors
      }
    }
  }
  return existing;
}
