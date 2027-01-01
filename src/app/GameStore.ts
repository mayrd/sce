/**
 * S4WN v3 — Reactive GameStore for Portrait-First Mobile Isometric HUD
 *
 * Bridges the pure simulation & PixiJS IsoGameSession with lightweight Preact drawers.
 */

import type { SpriteBuildingNation } from './AssetManifest';
import {
  type BuildingNamesMode,
  loadBuildingNamesModePreference,
  loadShowProductionBarsPreference,
} from './UiPreferences';
import { BuildingType, RESOURCE_COUNT, ResourceType } from '../economy/types';
import { GameAlert } from '../game/AlertInbox';
import type { BuildingHealthStatus } from '../game/BuildCapabilities';
import type { BuildingProductionInfo } from '../game/WorkerActivity';
import type { CastleRecruitStatusSnapshot } from '../game/BarracksRecruitment';
import type { HousingProductionInfo } from '../game/HousingSystem';
import { DecorationTier } from '../game/Decorations';
import { DifficultyLevel } from '../game/EnemyAI';
import { Terrain } from '../game/types';
import { CouchNation, CouchSeatConfig, SeatPlayerId } from '../game/CouchMatchSetup';
import {
  CampaignHudSnapshot,
  CampaignMissionId,
  type CampaignObjectiveFocus,
  loadCompletedCampaignIds,
} from '../game/CampaignMissions';
import { MatchStatsData } from '../game/MatchStats';
import { PingIntent, PlayerSlotId, RoomSeatInfo, RoomStatePayload } from '../core/MultiplayerNetcode';
import { PlayerStanding, ReconnectSessionInfo } from '../game/CouchCoopActions';
import type { BuildSubTab } from '../economy/buildCategories';
import type { MineralType, MineVeinSummary } from '../game/GeologistSystem';
import type { SelectedUnitDetail } from '../game/UnitInspector';
import type { HQSpecialistStatus } from '../game/HQSpecialists';
import type {
  ArmyRankBreakdownRow,
  ArmyTowerSummary,
  MilitaryDoctrineConfig,
  TowerFillPreset,
  TowerSoldierItem,
  TowerSoldierRankGroup,
  TowerStaffingOrder,
} from '../game/TowerWarfare';
import type { TowerMedicineStatus } from '../game/TowerMedicine';
import type { PlayerColorId } from './AssetManifest';
import type { BuildingKindCount } from '../game/OverviewFilter';

export type {
  ArmyRankBreakdownRow,
  ArmyTowerSummary,
  MilitaryDoctrineConfig,
  TowerFillPreset,
  TowerMedicineStatus,
  TowerSoldierItem,
  TowerSoldierRankGroup,
  TowerStaffingOrder,
};

export interface LatestPingInfo {
  id: number;
  from: PlayerSlotId;
  x: number;
  y: number;
  intent: PingIntent;
  label: string;
  expiresAt: number;
}

export type { BuildSubTab };
export type BottomTab = 'none' | 'build' | 'settlers' | 'economy' | 'army' | 'map' | 'campaign';
export type MapSizeOption = 128 | 160 | 208;
export const DEFAULT_MAP_SIZE: MapSizeOption = 160;
export const MAP_SIZE_OPTIONS: readonly MapSizeOption[] = [128, 160, 208];

export interface ConstructionMaterialProgress {
  resource: ResourceType;
  delivered: number;
  required: number;
}

export interface StorageInventoryEntry {
  resource: ResourceType;
  stored: number;
  allowed: boolean;
}

export interface GarrisonRosterEntry {
  kind: 'swordsman' | 'bowman';
  rank: number;
  count: number;
}

export interface CastlePromotionGroup {
  kind: 'swordsman' | 'bowman';
  rank: number;
  level: number;
  count: number;
  nextRank: number | null;
  goldCost: number;
  specialResource: ResourceType | null;
  specialCost: number;
  canAfford: boolean;
}

export interface TowerAssaultSummary {
  sourceTowerCount: number;
  maxAttackers: number;
  nearestFriendlyTowerIndex: number | null;
  nearestFriendlyTowerSwordsmen: number;
}

export interface SelectedBuildingSnapshot {
  index: number;
  kind: BuildingType;
  ownerId: number;
  visualNation?: SpriteBuildingNation;
  isHostile: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  constructionProgress: number;
  constructionMaterials: ConstructionMaterialProgress[];
  isActive: boolean;
  isPaused: boolean;
  settlers: number;
  maxSettlers: number;
  garrisonCount: number;
  garrisonCap: number;
  garrisonSwordsmen: number;
  garrisonBowmen: number;
  maxSwordsmen: number;
  maxBowmen: number;
  desiredSwordsmen: number;
  desiredBowmen: number;
  enRouteSwordsmen: number;
  enRouteBowmen: number;
  garrisonRoster: GarrisonRosterEntry[];
  towerSoldiers: TowerSoldierItem[];
  castleReserveSoldiers: TowerSoldierItem[];
  towerRankGroups: TowerSoldierRankGroup[];
  castleReserveRankGroups: TowerSoldierRankGroup[];
  hasCastleSpace: boolean;
  towerMedicine: TowerMedicineStatus | null;
  castlePromotionGroups: CastlePromotionGroup[];
  castleGoldStored: number;
  castleDrinkStored: number;
  assaultPlan: TowerAssaultSummary | null;
  workArea: { x: number; y: number } | null;
  status: BuildingHealthStatus;
  statusLabel: string;
  veinRemaining: number | null;
  veinMax: number | null;
  mineVeins: MineVeinSummary | null;
  production: BuildingProductionInfo | null;
  storageInventory: StorageInventoryEntry[] | null;
  storageCapacity: number;
  storageCapacityBonus: number;
  castleRecruitStatus: CastleRecruitStatusSnapshot | null;
  housingProduction: HousingProductionInfo | null;
}

export interface SelectedUnitsSnapshot {
  count: number;
  ids: number[];
  swordsmen: number;
  archers: number;
  geologists: number;
  civilians: number;
  hasCommandable: boolean;
  primary: SelectedUnitDetail | null;
}

export interface SelectedVeinSnapshot {
  x: number;
  y: number;
  resource: MineralType;
  richness: number;
  remaining: number;
  maxAmount: number;
  ownedByLocal: boolean;
}

export interface SelectedMountainSnapshot {
  x: number;
  y: number;
  geologistStatus: HQSpecialistStatus;
}

export interface SelectedBorderStoneSnapshot {
  x: number;
  y: number;
  wx: number;
  wy: number;
  radius: number;
  unexploredCount: number;
  scoutStatus: HQSpecialistStatus;
}

export interface ArmySummary {
  totalSoldiers: number;
  swordsmen: number;
  archers: number;
  inCastle: number;
  inTowers: number;
  highestRank: number;
  towerCount: number;
  towerCap: number;
  enRouteSoldiers: number;
  woundedTotal: number;
  woundedInTowers: number;
  recallableWoundedCount: number;
  rankRows: ArmyRankBreakdownRow[];
  towers: ArmyTowerSummary[];
  doctrine: MilitaryDoctrineConfig;
  geologists: number;
  geologistStatus: HQSpecialistStatus;
  scoutStatus: HQSpecialistStatus;
  freeSettlers: number;
  housingUsed: number;
  housingCap: number;
  combatStrength: number;
  courage: number;
  courageMax: number;
  courageAttackPct: number;
  courageDefensePct: number;
}

export interface GameStoreState {
  screen: 'menu' | 'playing';
  hasSave: boolean;
  localPlayerId: SeatPlayerId;
  nation: CouchNation;
  seatColors: Record<number, PlayerColorId>;
  mapSize: MapSizeOption;
  isPaused: boolean;
  gameSpeed: number;
  gameTime: number;
  zoom: number;
  outcome: 'playing' | 'victory' | 'defeat';

  // Resources (local player's stockpile)
  resources: number[];
  buildingCounts: Partial<Record<BuildingType, number>>;
  buildingStatusCounts: Partial<Record<BuildingType, BuildingKindCount>>;
  decorationCounts: Partial<Record<DecorationTier, number>>;
  resourceDrawerOpen: boolean;

  // Navigation & interaction modes
  activeTab: BottomTab;
  buildSubTab: BuildSubTab;
  placingBuilding: BuildingType | null;
  placingDecoration: DecorationTier | null;
  settingWorkArea: boolean;
  pingMode: boolean;
  pingIntent: PingIntent;
  latestPing: LatestPingInfo | null;
  pendingPlacementTile: { x: number; y: number; valid: boolean } | null;

  // Selection
  selectedBuilding: SelectedBuildingSnapshot | null;
  selectedUnits: SelectedUnitsSnapshot | null;
  selectedVein: SelectedVeinSnapshot | null;
  selectedMountain: SelectedMountainSnapshot | null;
  selectedBorderStone: SelectedBorderStoneSnapshot | null;
  army: ArmySummary;

  // Economy & Distribution (reactive snapshot for Goods drawer)
  distributionRules: Array<{ resource: number; building: number; weight: number }>;
  distributionTargets: Array<{ resource: ResourceType; target: number }>;

  // Alerts, Toasts & Couch Multiplayer
  alerts: GameAlert[];
  /** Ephemeral top alert pill shown briefly when a new alert arrives (cleared automatically after ALERT_BANNER_DURATION_MS). */
  bannerAlert: GameAlert | null;
  toast: string | null;
  pauseMenuOpen: boolean;
  showProductionBars: boolean;
  buildingNamesMode: BuildingNamesMode;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  muted: boolean;
  musicTrackLabel: string;

  // Multiplayer room status
  mpConnected: boolean;
  mpError: string | null;
  mpRoom: RoomStatePayload | null;
  mpChatLog: Array<{ from: PlayerSlotId; text: string }>;
  mpUnreadChat: number;
  matchStats: MatchStatsData | null;
  matchStandings: PlayerStanding[] | null;
  reconnectOffer: ReconnectSessionInfo | null;
  allyIds: number[];

  // Campaign state (Settlers II-inspired chapters)
  campaign: CampaignHudSnapshot | null;
  campaignUnreadCount: number;
  completedCampaigns: CampaignMissionId[];

  // Mobile device controls (Fullscreen & Screen Wake Lock)
  fullscreenSupported: boolean;
  isFullscreen: boolean;
  isStandalonePwa: boolean;
  wakeLockSupported: boolean;
  wakeLockEnabled: boolean;
  wakeLockActive: boolean;
}

export interface GameCommands {
  startSoloMatch: (nation: CouchNation, mapSize: MapSizeOption, aiCount: number, difficulty: DifficultyLevel, colorId?: PlayerColorId) => void;
  startCampaignMission: (missionId: CampaignMissionId) => void;
  startCouchMatch: (seats: CouchSeatConfig[], mapSize: MapSizeOption, localPlayerId: SeatPlayerId, seed?: number) => void;
  continueSavedGame: () => void;
  returnToMenu: () => void;

  // Camera & speed
  setZoom: (z: number) => void;
  focusCastle: () => void;
  focusTower: () => void;
  focusBuilding: (buildingIndex: number) => void;
  focusTile: (x: number, y: number) => void;
  focusCampaignObjective: (target: CampaignObjectiveFocus) => void;
  reinforceFrontTower: (towerIndex: number) => void;
  togglePause: () => void;
  cycleGameSpeed: () => void;

  // Mobile device controls
  toggleFullscreen: () => Promise<void>;
  toggleWakeLock: () => Promise<void>;
  toggleShowProductionBars: () => void;
  setBuildingNamesMode: (mode: BuildingNamesMode) => void;

  // Build & Decor
  startPlaceBuilding: (kind: BuildingType) => void;
  startPlaceDecoration: (tier: DecorationTier) => void;
  confirmPlacement: () => void;
  cancelModes: () => void;

  // Building Context actions
  toggleSelectedBuildingPause: () => void;
  toggleSelectedStorageResource: (resource: ResourceType) => void;
  setSelectedStorageAllAllowed: (allowed: boolean) => void;
  startSetWorkArea: () => void;
  recruitFromSelected: (kind: 'swordsman' | 'archer') => void;
  garrisonSelectedTower: () => void;
  ungarrisonSelectedTower: () => void;
  setTowerGarrisonTarget: (desiredSwordsmen: number, desiredBowmen: number) => void;
  setTowerGarrisonTargetFor: (buildingIndex: number, desiredSwordsmen: number, desiredBowmen: number) => void;
  sendTowerSoldierToCastle: (unitId: number) => void;
  callCastleSoldierToTower: (unitId: number) => void;
  promoteCastleSoldier: (kind: 'swordsman' | 'bowman', fromRank: number) => void;
  setMilitaryDoctrine: (patch: Partial<MilitaryDoctrineConfig>) => void;
  applyAllTowersFill: (preset: TowerFillPreset) => void;
  recallWoundedToCastle: (buildingIndex?: number) => void;
  demolishSelectedBuilding: () => void;
  attackSelectedBuilding: (attackerCount?: number) => void;
  clearSelection: () => void;

  // Settlers & Army actions
  selectUnitGroup: (group: 'geologists') => void;
  issueUnitStanceOrStop: (action: 'stop') => void;
  recruitQuickUnit: (kind: 'geologist') => void;
  sendGeologistToSelectedMountain: () => void;
  sendScoutToSelectedBorderStone: () => void;
  sendGeologistToTile: (x: number, y: number) => void;
  recallHQSpecialist: (kind: 'geologist' | 'scout') => void;

  // Economy Distribution & Ally Gifts
  setDistributionPriority: (resource: number, building: number, weight: number) => void;
  setDistributionTarget: (resource: ResourceType, target: number) => void;
  resetDistributionPriorities: () => void;
  resetDistributionTargets: () => void;
  getDistributionSnapshot: () => Array<{ resource: number; building: number; weight: number }>;
  giftResourceToAlly: (toPlayerId: number, resource: ResourceType, amount: number) => void;

  // Couch Multiplayer & Pings
  togglePingMode: () => void;
  setPingIntent: (intent: PingIntent) => void;
  sendCouchChat: (text: string) => void;
  clearUnreadChat: () => void;
  hostCouchRoom: (nation: CouchNation, mode: 'coop' | 'pvp', mapSize: MapSizeOption, seats?: RoomSeatInfo[], colorId?: PlayerColorId) => Promise<void>;
  joinCouchRoom: (roomCode: string, nation: CouchNation, colorId?: PlayerColorId) => Promise<void>;
  reconnectCouchRoom: (info: ReconnectSessionInfo) => Promise<void>;
  dismissReconnectOffer: () => void;
  updateCouchSeats: (seats: RoomSeatInfo[]) => void;
  updateMyCouchSeat: (patch: { nation?: CouchNation; ready?: boolean; colorId?: PlayerColorId }) => void;
  launchCouchRoomMatch: () => void;
  requestCouchRematch: () => void;
  returnToCouchLobby: () => void;
  leaveCouchRoom: () => void;

  // Save, Audio & Diagnostics
  saveGame: (slot?: number) => void;
  setAudioVolumes: (sfx: number, ambience: number, music: number, muted: boolean) => void;
  nextMusicTrack: () => void;
  downloadDebugDump: () => void;
  reportGitHubIssue: () => void;
  getDebugDumpBundle: () => { filename: string; issueUrl: string; actionCount: number; json: string } | null;

  // Minimap data accessor
  getMinimapData: () => {
    width: number;
    height: number;
    tiles: Array<{ terrain: Terrain; territory: number; explored: boolean; visible: boolean; hasTree?: boolean }>;
    buildings: Array<{ x: number; y: number; ownerId: number; isCastle: boolean }>;
    units: Array<{ x: number; y: number; ownerId: number }>;
    pings: Array<{ x: number; y: number; color: string; age: number }>;
    portalGate?: { x: number; y: number; ownerId: number; captured: boolean } | null;
    cameraTile: { x: number; y: number };
    seatColors?: Record<number, PlayerColorId>;
  } | null;
}

export type StoreListener = (state: GameStoreState) => void;

export const ALERT_BANNER_DURATION_MS = 4000;
export const TOWER_ALERT_BANNER_DURATION_MS = 6500;

export function isHighPriorityAlert(alert: GameAlert | null | undefined): boolean {
  return alert?.code === 'tower_captured' || alert?.code === 'tower_lost';
}

export class GameStore {
  public state: GameStoreState;
  public commands!: GameCommands;
  private listeners = new Set<StoreListener>();
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private alertBannerTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBannerAlertId = 0;

  constructor(hasSave: boolean) {
    this.state = {
      screen: 'menu',
      hasSave,
      localPlayerId: 1,
      nation: 'romans',
      seatColors: { 1: 1, 2: 2, 3: 3, 4: 4 },
      mapSize: DEFAULT_MAP_SIZE,
      isPaused: false,
      gameSpeed: 1,
      gameTime: 0,
      zoom: 1.05,
      outcome: 'playing',
      resources: new Array(RESOURCE_COUNT).fill(0),
      buildingCounts: {},
      buildingStatusCounts: {},
      decorationCounts: {},
      resourceDrawerOpen: false,
      activeTab: 'none',
      buildSubTab: 'raw',
      placingBuilding: null,
      placingDecoration: null,
      settingWorkArea: false,
      pingMode: false,
      pingIntent: 'look',
      latestPing: null,
      pendingPlacementTile: null,
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      army: {
        totalSoldiers: 0,
        swordsmen: 0,
        archers: 0,
        inCastle: 0,
        inTowers: 0,
        highestRank: 0,
        towerCount: 0,
        towerCap: 0,
        enRouteSoldiers: 0,
        woundedTotal: 0,
        woundedInTowers: 0,
        recallableWoundedCount: 0,
        rankRows: [],
        towers: [],
        doctrine: { staffingOrder: 'strongest', defaultTowerFill: 'minimal' },
        geologists: 0,
        geologistStatus: 'ready',
        scoutStatus: 'ready',
        freeSettlers: 0,
        housingUsed: 0,
        housingCap: 28,
        combatStrength: 100,
        courage: 0,
        courageMax: 100,
        courageAttackPct: 0,
        courageDefensePct: 0,
      },
      distributionRules: [],
      distributionTargets: [],
      alerts: [],
      bannerAlert: null,
      toast: null,
      pauseMenuOpen: false,
      showProductionBars: loadShowProductionBarsPreference(),
      buildingNamesMode: loadBuildingNamesModePreference(),
      sfxVolume: 0.7,
      ambienceVolume: 0.45,
      musicVolume: 0.35,
      muted: false,
      musicTrackLabel: 'Founding March (Overture)',
      mpConnected: false,
      mpError: null,
      mpRoom: null,
      mpChatLog: [],
      mpUnreadChat: 0,
      matchStats: null,
      matchStandings: null,
      reconnectOffer: null,
      allyIds: [],
      campaign: null,
      campaignUnreadCount: 0,
      completedCampaigns: loadCompletedCampaignIds(),
      fullscreenSupported: false,
      isFullscreen: false,
      isStandalonePwa: false,
      wakeLockSupported: false,
      wakeLockEnabled: false,
      wakeLockActive: false,
    };
  }

  subscribe(fn: StoreListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private clearAlertBannerTimer(): void {
    if (this.alertBannerTimer) {
      clearTimeout(this.alertBannerTimer);
      this.alertBannerTimer = null;
    }
  }

  update(patch: Partial<GameStoreState>): void {
    let nextPatch: Partial<GameStoreState> = patch;

    if (patch.screen === 'menu') {
      this.clearAlertBannerTimer();
      this.lastBannerAlertId = 0;
      nextPatch = {
        ...patch,
        bannerAlert: null,
        alerts: patch.alerts ?? [],
      };
    } else if (patch.alerts !== undefined && patch.bannerAlert === undefined) {
      if (patch.alerts.length === 0) {
        this.clearAlertBannerTimer();
        this.lastBannerAlertId = 0;
        nextPatch = { ...patch, bannerAlert: null };
      } else {
        if (patch.alerts[0].id < this.lastBannerAlertId) {
          this.lastBannerAlertId = 0;
        }
        const unseen = patch.alerts.filter((a) => a.id > this.lastBannerAlertId);
        if (unseen.length > 0) {
          this.lastBannerAlertId = Math.max(...unseen.map((a) => a.id));
          const candidate = unseen.find(isHighPriorityAlert) ?? unseen[0];
          const protectCurrent =
            this.state.bannerAlert !== null &&
            isHighPriorityAlert(this.state.bannerAlert) &&
            !isHighPriorityAlert(candidate);
          if (!protectCurrent) {
            nextPatch = { ...patch, bannerAlert: candidate };
            this.clearAlertBannerTimer();
            const durationMs = isHighPriorityAlert(candidate)
              ? TOWER_ALERT_BANNER_DURATION_MS
              : ALERT_BANNER_DURATION_MS;
            this.alertBannerTimer = setTimeout(() => {
              this.alertBannerTimer = null;
              this.update({ bannerAlert: null });
            }, durationMs);
          }
        } else if (this.state.bannerAlert) {
          const refreshed = patch.alerts.find((a) => a.id === this.state.bannerAlert!.id);
          if (refreshed) {
            nextPatch = { ...patch, bannerAlert: refreshed };
          }
        }
      }
    }

    this.state = { ...this.state, ...nextPatch };
    for (const fn of this.listeners) fn(this.state);
  }

  dismissAlertBanner(): void {
    this.clearAlertBannerTimer();
    if (this.state.bannerAlert !== null) {
      this.update({ bannerAlert: null });
    }
  }

  showToast(message: string, durationMs = 2400): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.update({ toast: message });
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.update({ toast: null });
    }, durationMs);
  }
}
