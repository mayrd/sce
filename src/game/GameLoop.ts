/**
 * S4WN Babylon.js/TypeScript - Game Loop
 *
 * Tick-based simulation loop. Runs economy, units, AI at 10 TPS.
 * Fully migrated from engine/src/lib.rs game loop logic.
 */

import { Economy, type BuildingData } from './Economy';
import { UnitManager } from './UnitManager';
import type { Unit } from './Unit';
import { Map as GameMap } from './Map';
import { Nation } from './Nation';
import type { CouchNation } from './CouchMatchSetup';
import { COUCH_NATIONS, normalizeCouchNation } from './CouchMatchSetup';
import { normalizePlayerColorId, type PlayerColorId } from '../app/AssetManifest';
import { WorkerAI } from './WorkerAI';
import { CombatAI } from './CombatAI';
import { Pathfinder, isTerritoryBoundUnit } from './Pathfinder';
import { TerritoryManager } from './TerritoryManager';
import {
  computeCastleConnectedBuildings,
  syncTerritoryTakeover,
  type TerritoryTakeoverResult,
} from './TerritoryTakeover';
import { SaveData, SaveExtras, SaveManager } from '../core/SaveManager';
import { ViewCuller } from '../core/ViewCuller';
import { ConstructionManager, type PauseConstructionResult } from './ConstructionManager';
import { DifficultyLevel, EnemyAI, type ProjectileEvent } from './EnemyAI';
import {
  BuildingType,
  RESOURCE_COUNT,
  ResourceType,
  buildingName,
  decorationTierToBuildingType,
  maxHp,
  resourceName,
} from '../economy/types';
import { RoadNetwork, shouldUnitLeaveFootpath } from './RoadNetwork';
import { EconomyDistribution } from './EconomyDistribution';
import { GeologistSystem, isMountainTerrain } from './GeologistSystem';
import { SCOUT_VISION_RADIUS, tickHQSpecialists } from './HQSpecialists';
import { AlertInbox } from './AlertInbox';
import { MatchStatsTracker } from './MatchStats';
import { DecorationManager } from './Decorations';
import { DiplomacyManager } from './Diplomacy';
import { Terrain, UnitKind, UnitState } from './types';
import { getBuildingFootprintRadius } from './BuildCapabilities';
import { findBuildingPerimeterTiles, getBuildingSiegeRange, SiegeHitEvent, tickBuildingSiege } from './BuildingSiege';
import {
  DEFAULT_MILITARY_DOCTRINE,
  type MilitaryDoctrineConfig,
  hasDefendingSwordsmen,
  isMilitaryGarrisonBuilding,
  isTowerBuilding,
  sanitizeMilitaryDoctrine,
  tickTowerArcherFire,
  tickTowerDuelsAndCapture,
  tickTowerStaffing,
} from './TowerWarfare';
import { isEligibleSettlerForRecruit, tickBarracksRecruitment } from './BarracksRecruitment';
import {
  registerTowerMedicineDemands,
  tickTowerMedicineHealing,
} from './TowerMedicine';
import { resolveBuildingFlagTile } from './WorkerActivity';
import {
  type CampaignRuntimeState,
  type PortalGate,
  restoreCampaignState,
  serializeCampaignState,
} from './CampaignMissions';
import {
  computeOwnerHousingCap,
  isActiveHousingBuilding,
  syncSettlementHousing,
  type HousingSyncMode,
  type HousingSyncResult,
} from './HousingSystem';

export interface GameState {
  gameTime: number;
  ticks: number;
  isPaused: boolean;
  gameSpeed: number;
  dayPhase: number;
  showFullMap: boolean;
}

export interface CombatVisualEvent {
  type: 'heal' | 'tower_capture' | 'raid_warning' | 'theft';
  x: number;
  y: number;
  ownerId?: number;
  prevOwnerId?: number;
}

export class GameLoop {
  economy: Economy;
  unitManager: UnitManager;
  map: GameMap;
  nation: Nation;
  territoryManager: TerritoryManager;
  workerAI: WorkerAI;
  combatAI: CombatAI;
  enemyAI: EnemyAI;
  /** All active AI controllers (supports 1..3 AI opponents alongside 1..4 human couch players). */
  aiControllers: EnemyAI[] = [];
  /** When true (e.g. peaceful Campaign Chapter I), no EnemyAI controllers tick. */
  disableEnemyAI = false;
  /** Optional Settlers II-style Ancient Portal Gate objective landmark. */
  portalGate: PortalGate | null = null;
  /** Optional active campaign mission state (progressive building unlocks & passive AI flag). */
  campaignState: CampaignRuntimeState | null = null;
  /** Local human player's seat ID (1..4). Defaults to 1 for solo play. */
  localPlayerId: number = 1;
  /** Faction architecture per seat ID (1..4). */
  seatNations: Record<number, CouchNation> = {
    1: 'romans',
    2: 'vikings',
    3: 'incas',
    4: 'egyptians',
  };
  /** Player color ID (1..10) per seat ID (1..4). */
  seatColors: Record<number, PlayerColorId> = {
    1: 1,
    2: 2,
    3: 3,
    4: 4,
  };
  constructionManager: ConstructionManager;
  roadNetwork: RoadNetwork;
  distribution: EconomyDistribution;
  militaryDoctrines: Record<number, MilitaryDoctrineConfig> = {};
  geologist: GeologistSystem;
  alertInbox: AlertInbox;
  decorations: DecorationManager = new DecorationManager();
  diplomacy: DiplomacyManager = new DiplomacyManager();
  matchStats: MatchStatsTracker = new MatchStatsTracker();

  getMilitaryDoctrine(ownerId: number): MilitaryDoctrineConfig {
    return sanitizeMilitaryDoctrine(this.militaryDoctrines[ownerId], DEFAULT_MILITARY_DOCTRINE);
  }

  setMilitaryDoctrine(
    ownerId: number,
    patch: Partial<MilitaryDoctrineConfig>,
  ): MilitaryDoctrineConfig {
    const next = sanitizeMilitaryDoctrine(patch, this.getMilitaryDoctrine(ownerId));
    this.militaryDoctrines[ownerId] = next;
    return next;
  }

  private prevBuildingHp = new Map<number, number>();
  private completedBuildingIds = new Set<number>();
  private combatVisualEvents: CombatVisualEvent[] = [];
  private siegeHitEvents: SiegeHitEvent[] = [];
  private towerProjectiles: ProjectileEvent[] = [];
  private matchStatsSeeded = false;
  private trackedPlayerBuildings = new Set<number>();
  private trackedEnemyBuildings = new Set<number>();
  private trackedPlayerUnits = new Set<number>();
  private trackedEnemyUnits = new Set<number>();
  private autoGarrisonPausedUntil = new Map<number, number>();
  private spawnedHousingBuildingIds = new Set<number>();
  private spottedRaidKeys = new Set<string>();
  private castleConnectedIds: Set<number> | null = null;
  private lastConnectedBuildingCount = -1;

  /** Check whether `building` has a walkable friendly/allied land path to its owner's Castle. */
  public isBuildingConnectedToCastle(building: BuildingData): boolean {
    const count = this.economy?.buildings?.length ?? 0;
    if (this.castleConnectedIds === null || count !== this.lastConnectedBuildingCount) {
      this.castleConnectedIds = computeCastleConnectedBuildings(this.economy, this.map, this.diplomacy);
      this.lastConnectedBuildingCount = count;
    }
    return this.castleConnectedIds.has(building.index);
  }

  /** Sync hostile territory takeovers for non-military buildings, workers, and ground wares. */
  public syncTerritoryOwnership(): TerritoryTakeoverResult {
    const res = syncTerritoryTakeover({
      map: this.map,
      economy: this.economy,
      unitManager: this.unitManager,
      diplomacy: this.diplomacy,
      constructionManager: this.constructionManager,
      seatNations: this.seatNations,
      onBuildingTakenOver: (b) => {
        this.completedBuildingIds.add(b.index);
        this.prevBuildingHp.set(b.index, b.hp);
        this.spawnedHousingBuildingIds.delete(b.index);
      },
    });
    this.castleConnectedIds = computeCastleConnectedBuildings(this.economy, this.map, this.diplomacy);
    this.lastConnectedBuildingCount = this.economy?.buildings?.length ?? 0;
    return res;
  }

  /** Temporarily suppress auto-garrison for a building (e.g. after manually deploying soldiers). */
  pauseAutoGarrisonForBuilding(buildingIndex: number, ticks = 75): void {
    this.autoGarrisonPausedUntil.set(buildingIndex, this.state.ticks + ticks);
  }

  /** Re-enable immediate auto-garrison eligibility for a building. */
  clearAutoGarrisonPause(buildingIndex: number): void {
    this.autoGarrisonPausedUntil.delete(buildingIndex);
  }

  /** Drain queued visual events (healing bursts, tower captures) for the renderer. */
  drainCombatVisualEvents(): CombatVisualEvent[] {
    if (this.combatVisualEvents.length === 0) return [];
    const out = this.combatVisualEvents;
    this.combatVisualEvents = [];
    return out;
  }

  /** Drain elevated tower archer arrows fired by any faction's garrisoned Bowmen. */
  drainTowerProjectiles(): ProjectileEvent[] {
    if (this.towerProjectiles.length === 0) return [];
    const out = this.towerProjectiles;
    this.towerProjectiles = [];
    return out;
  }

  /** Drain queued building siege hits (sparks, arrows, collapses) for FX & spatial foley. */
  drainSiegeHitEvents(): SiegeHitEvent[] {
    if (this.siegeHitEvents.length === 0) return [];
    const out = this.siegeHitEvents;
    this.siegeHitEvents = [];
    return out;
  }

  state: GameState = {
    gameTime: 0,
    ticks: 0,
    isPaused: false,  // Start unpaused — game-start event is redundant backup
    gameSpeed: 1.0,
    dayPhase: 0.25,
    showFullMap: false,
  };

  /** View culler — skips off-screen entities for performance. */
  viewCuller: ViewCuller = new ViewCuller();

  /** Per-tick callbacks for external subscribers (e.g. UI panels, debug tools). */
  private tickSubscribers: Array<(gameLoop: GameLoop) => void> = [];

  static readonly BASE_TICK_INTERVAL: number = 1.0 / 2.5; // 2.5 Hz calm Settlers IV normal pace (0.4s/tick; 2×=5 Hz, 4×=10 Hz)
  static readonly TERRITORY_VISIBILITY_MARGIN = 1; // Always reveal 1 tile past visible territory borders

  private tickAccumulator: number = 0;
  private readonly TICK_INTERVAL: number = GameLoop.BASE_TICK_INTERVAL;

  /** Register a callback that fires once per simulation tick. */
  onTick(fn: (gameLoop: GameLoop) => void): void {
    this.tickSubscribers.push(fn);
  }

  /** Normalized [0..1) interpolation progress between the previous and next simulation tick. */
  getTickAlpha(): number {
    return Math.max(0, Math.min(1, this.tickAccumulator / this.TICK_INTERVAL));
  }

  constructor(map: GameMap) {
    this.map = map;
    this.economy = new Economy();
    this.economy.nationResolver = (ownerId) => this.seatNations[ownerId] ?? 'romans';
    this.unitManager = new UnitManager();
    this.nation = new Nation();
    this.workerAI = new WorkerAI(
      this.economy,
      this.unitManager,
      this.map,
      (ownerId) => this.seatNations[ownerId] ?? 'romans',
    );
    const isHostile = (a: number, b: number) => this.diplomacy.isHostile(a, b);
    this.combatAI = new CombatAI(this.unitManager, isHostile);
    this.territoryManager = new TerritoryManager(map, this.unitManager, this.economy);
    this.enemyAI = new EnemyAI(map, this.economy, this.unitManager, 'normal', isHostile, 2);
    this.aiControllers = [this.enemyAI];
    this.constructionManager = new ConstructionManager();
    this.roadNetwork = new RoadNetwork(map.width, map.height);
    this.map.roadSpeedResolver = (x, y) => this.roadNetwork.getPathPreferenceMultiplier(x, y);
    this.distribution = new EconomyDistribution();
    this.geologist = new GeologistSystem(map);
    this.alertInbox = new AlertInbox();
    this.economy.itemOwnerResolver = (x, y) =>
      this.map.get(Math.floor(x), Math.floor(y))?.territory ?? 0;
    this.economy.carriedCountResolver = (resource, ownerId) => {
      let count = 0;
      for (const u of this.unitManager.units) {
        if (
          u.hp > 0 &&
          u.ownerId === ownerId &&
          u.assignedBuilding === null &&
          u.carrying &&
          u.carrying.resource === resource
        ) {
          count += u.carrying.amount;
        }
      }
      return count;
    };
    this.economy.buildingFlagResolver = (b) => resolveBuildingFlagTile(this.map, b);
    this.economy.buildingConnectedResolver = (b) => this.isBuildingConnectedToCastle(b);
  }

  /** Sync impassable building footprints (and optional Ancient Portal Gate) into the map obstacle sets. */
  private syncBuildingBlockers(): void {
    if (typeof this.map.syncBuildingBlockers === 'function' && Array.isArray(this.economy.buildings)) {
      const blockers = this.economy.buildings.map((b) => ({
        x: b.x,
        y: b.y,
        hp: b.hp,
        radius: getBuildingFootprintRadius(b.kind),
      }));
      if (this.portalGate) {
        blockers.push({ x: this.portalGate.x, y: this.portalGate.y, hp: 1, radius: 0 });
      }
      this.map.syncBuildingBlockers(blockers);
    }
  }

  /** Smoothly walk idle outdoor units off newly placed building footprints onto the nearest passable tile. */
  private evictIdleUnitsFromBuildings(): void {
    if (
      typeof this.map?.isBlockedByBuilding !== 'function' ||
      typeof this.unitManager?.getAliveUnits !== 'function'
    ) {
      return;
    }
    for (const u of this.unitManager.getAliveUnits()) {
      if (
        u.isGarrisoned() ||
        u.isInsideBuilding ||
        u.state !== UnitState.Idle ||
        u.actionCueTimer > 0
      ) {
        continue;
      }
      if (
        (u.path && !u.path.isEmpty()) ||
        u.workPhase !== 'idle' ||
        u.constructionRole !== null ||
        u.recruitBarracksIndex !== null
      ) {
        continue;
      }
      if (!this.map.isBlockedByBuilding(u.x, u.y)) continue;

      const sx = Math.round(u.x);
      const sy = Math.round(u.y);
      const territoryOwner =
        !u.isRetreatingHome && isTerritoryBoundUnit(u.kind) && u.ownerId > 0 ? u.ownerId : undefined;
      const requiredTerritory =
        territoryOwner !== undefined &&
        Pathfinder.hasTerritoryForOwner(this.map, territoryOwner, { x: sx, y: sy })
          ? territoryOwner
          : undefined;
      let bestTile: { x: number; y: number } | null = null;
      let bestScore = Infinity;
      for (let r = 1; r <= 3; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const nx = sx + dx;
            const ny = sy + dy;
            if (!Pathfinder.isPassableFor(this.map, nx, ny, u.kind, false, requiredTerritory)) continue;
            const dist = Math.hypot(nx - u.x, ny - u.y);
            const score = dist + (this.map.isNearBuildingEaves(nx, ny) ? 1.5 : 0);
            if (score < bestScore) {
              bestScore = score;
              bestTile = { x: nx, y: ny };
            }
          }
        }
        if (bestTile && bestScore < r + 0.6) break;
      }
      if (!bestTile) continue;
      const path = Pathfinder.findPathForUnit(
        this.map,
        { x: sx, y: sy },
        bestTile,
        u.kind,
        false,
        territoryOwner,
      );
      if (path) {
        u.moveAlong(Pathfinder.trimStart(path, u.x, u.y, this.map));
        u.state = UnitState.Moving;
      }
    }
  }

  update(dt: number): void {
    if (this.state.isPaused) return;

    this.state.gameTime += dt;
    this.tickAccumulator += dt * this.state.gameSpeed;

    while (this.tickAccumulator >= this.TICK_INTERVAL) {
      this.tickAccumulator -= this.TICK_INTERVAL;
      this.tick();
    }

    // Update day phase (full cycle every 120 seconds)
    this.state.dayPhase = (this.state.gameTime % 120) / 120;
  }

  private tick(): void {
    this.state.ticks++;

    // Economy always runs (production is global)
    // Pass construction site indices so Economy skips auto-advancing progress
    // for buildings managed by ConstructionManager
    const skipIndices = new Set(this.constructionManager.sites.keys());
    this.economy.tick(
      1.0,
      skipIndices,
      (r, b) => this.distribution.getPriority(r, b),
      (r) => this.distribution.isTargetMet(r, this.economy.getResource(r)),
    );
    // Queue high-priority medicine barrel deliveries ONLY for towers/fortresses with wounded stationed soldiers
    registerTowerMedicineDemands(
      this.economy,
      this.unitManager,
      this.seatNations,
      (r, b) => this.distribution.getPriority(r, b),
    );

    // Keep building footprints (and optional Ancient Portal Gate) blocked so settlers walk around them
    this.syncBuildingBlockers();
    this.evictIdleUnitsFromBuildings();

    // Notify external subscribers (UI panels, debug tools)
    for (const fn of this.tickSubscribers) {
      fn(this);
    }

    const isFullTick = this.viewCuller.isFullTick(this.state.ticks);

    // Apply Geologist discovered mountain vein bonus (+50%) & finite extraction to active Mines
    if (isFullTick && Array.isArray(this.economy.buildings)) {
      const aliveUnits = typeof this.unitManager?.getAliveUnits === 'function' ? this.unitManager.getAliveUnits() : [];
      for (const b of this.economy.buildings) {
        const isActiveWork = b.productionCounter > 0 || Boolean(b.workerDriven && b.activelyProducing);
        if (b.constructionProgress < 1.0 || !b.isActive || !isActiveWork) continue;
        const mult = this.geologist.getMineBonusMultiplier(b.kind, b.x, b.y);
        if (mult > 1.0) {
          if (b.workerDriven) {
            const miner = aliveUnits.find(
              (u) => u.assignedBuilding === b.index && u.workPhase === 'working' && u.workTimer > 1,
            );
            if (miner) {
              miner.workTimer = Math.max(1, miner.workTimer - 2);
            }
          } else {
            b.productionCounter += 2;
          }
          if (this.state.ticks % 20 === 0) {
            const ext = this.geologist.extractFromMine(b.kind, b.x, b.y, 1);
            const inRangeRemaining =
              this.geologist.getMineVeinSummary(b.kind, b.x, b.y)?.remaining ?? 0;
            if (ext.depletedNow && inRangeRemaining <= 0 && b.ownerId === this.localPlayerId) {
              this.alertInbox.push(
                {
                  category: 'economy',
                  code: 'mine_depleted',
                  params: { x: Math.round(b.x), y: Math.round(b.y) },
                  title: 'Mine Vein Depleted!',
                  detail: `Ore deposit exhausted near (${b.x}, ${b.y}) — send a Geologist to find a new vein.`,
                  x: b.x,
                  y: b.y,
                  tick: this.state.ticks,
                  dedupeKey: `mine-depleted-${b.index}`,
                },
                300,
              );
            }
          }
        }
      }
    }

    // Unit tick — cull off-screen units on non-full ticks, with road speed bonus
    const roadSpeedAt = (x: number, y: number) => this.roadNetwork.getSpeedMultiplier(x, y);
    const courageAt = (ownerId: number) => this.economy.getCourage(ownerId);
    if (isFullTick || this.state.showFullMap) {
      this.unitManager.tick(this.map, roadSpeedAt, courageAt);
    } else {
      this.unitManager.tickCulled(this.map, this.viewCuller, roadSpeedAt, courageAt);
    }
    if (typeof this.unitManager.tickGarrisons === 'function') {
      this.unitManager.tickGarrisons(this.economy, (a, b) => this.diplomacy.isHostile(a, b));
    }

    // Construction manager runs after unit movement (so newly-arrived settlers become Idle)
    // and before WorkerAI logistics (so sites claim idle diggers/builders before carriers).
    this.constructionManager.tick(this.unitManager, this.economy, this.map);

    // Record organic Settlers IV footpath/road wear under free moving settlers (never forest/field workers or specialists)
    for (const u of this.unitManager.getAliveUnits()) {
      if (shouldUnitLeaveFootpath(u)) {
        const wearStep = u.carrying ? 0.018 : 0.013;
        this.roadNetwork.recordFootstep(u.x, u.y, wearStep, this.map);
      }
    }
    if (isFullTick) {
      this.roadNetwork.decayUnused(0.004);
    }

    // Advance living tree growth, stump decay & crop/vine growth before Worker AI chooses targets
    if (this.map.worldResources) {
      this.map.worldResources.tick(this.map);
      if (Array.isArray(this.economy?.buildings)) {
        this.map.worldResources.syncCropFields(
          this.map,
          this.economy.buildings,
          (b) => resolveBuildingFlagTile(this.map, b as BuildingData),
          this.state.ticks,
        );
      }
    }

    // Worker AI & Barracks physical recruitment
    this.workerAI.tick();
    this.workerAI.logisticsTick();
    if (Array.isArray(this.economy?.buildings) && typeof this.unitManager.getAliveUnits === 'function') {
      tickBarracksRecruitment(this.economy, this.unitManager, this.map);
    }

    // Combat AI & Live Building Siege
    this.combatAI.tick();
    this.tickBuildingCombat();
    const ais = this.disableEnemyAI
      ? []
      : this.aiControllers.length > 0
        ? this.aiControllers
        : [this.enemyAI];
    for (const ai of ais) {
      ai.tick();
      if (typeof ai.consumeRaidEvents === 'function') {
        // Drain queued AI dispatch records; player alerts fire only once raiders are visible & targeting a local tower.
        ai.consumeRaidEvents();
      }
    }
    // Diplomacy tick (ceasefire countdown & allied Gold dividends)
    const dipTick = this.diplomacy.tick();
    if (dipTick.ceasefireExpired) {
      this.alertInbox.push(
        {
          category: 'warfare',
          code: 'ceasefire_expired',
          title: 'Ceasefire Expired!',
          detail: 'The 60-second truce has ended — hostilities have resumed.',
          x: Math.floor(this.map.width * 0.5),
          y: Math.floor(this.map.height * 0.5),
          tick: this.state.ticks,
          dedupeKey: 'ceasefire-expired',
        },
        120,
      );
    }
    if (dipTick.alliedDividendGold > 0) {
      this.economy.addResource(ResourceType.Gold, dipTick.alliedDividendGold);
    }

    this.tickPlayerDefenseAndHealing();

    // Autonomous Geologist surveying
    this.tickAutonomousSpecialists();
    this.syncHousingPopulation();
    this.tickSettlementAlerts();

    // Update territory on full ticks/showFullMap; always seed ownership/connectivity on tick 1
    if (isFullTick || this.state.showFullMap) {
      this.territoryManager.updateTerritory();
    }
    if (this.state.ticks === 1 || isFullTick || this.state.showFullMap) {
      this.syncTerritoryOwnership();
    }
    if (this.portalGate) {
      this.portalGate.ownerId = this.map.get(this.portalGate.x, this.portalGate.y)?.territory ?? 0;
      if (this.portalGate.ownerId === this.localPlayerId) {
        this.portalGate.captured = true;
      }
    }

    // Update visibility across all allied buildings/units every tick so off-camera vision never wipes on non-full ticks
    this.updateVisibility();

    // Emit enemy raid alerts only once hostile raiders are visible and targeting a local tower/garrison building
    this.tickVisibleRaidAlerts();

    // Track cumulative match statistics & rolling timeline
    this.tickMatchStats();
  }

  /** True when tile (x, y) is currently visible to the local player (including off-camera allied vision). */
  public isPositionVisibleToLocalPlayer(x: number, y: number): boolean {
    if (this.state.showFullMap) return true;
    const tx = Math.round(x);
    const ty = Math.round(y);
    if ((this.map.get(tx, ty)?.visibility ?? 0) > 0) return true;

    // Mirror updateVisibility() radii so off-camera GuardTowers/Castles/Scouts spot raiders on culled ticks.
    if (typeof this.economy?.getCompleteBuildings === 'function') {
      for (const building of this.economy.getCompleteBuildings()) {
        if (!this.canSeeOwner(building.ownerId)) continue;
        const isMajor =
          building.kind === BuildingType.Castle ||
          building.kind === BuildingType.Fortress ||
          building.kind === BuildingType.GuardTower;
        const radius = isMajor ? 14 : 9;
        if (Math.hypot(tx - building.x, ty - building.y) < radius) return true;
      }
    }
    if (typeof this.unitManager?.getAliveUnits === 'function') {
      for (const unit of this.unitManager.getAliveUnits()) {
        if (!this.canSeeOwner(unit.ownerId) || unit.isInsideBuilding || unit.isGarrisoned()) continue;
        const radius = unit.kind === UnitKind.Scout ? SCOUT_VISION_RADIUS : 7;
        if (Math.hypot(tx - Math.floor(unit.x), ty - Math.floor(unit.y)) < radius) return true;
      }
    }
    return false;
  }

  private getTargetedLocalMilitaryBuilding(u: Unit): BuildingData | null {
    for (const idx of [u.assaultTargetBuildingIndex, u.attackBuildingIndex]) {
      if (idx === null) continue;
      const b = this.economy.getBuilding(idx);
      if (
        b &&
        b.ownerId === this.localPlayerId &&
        b.hp > 0 &&
        b.destructionTimer === null &&
        isMilitaryGarrisonBuilding(b.kind)
      ) {
        return b;
      }
    }
    return null;
  }

  private seedSpottedRaidKeys(): void {
    this.spottedRaidKeys.clear();
    if (!Array.isArray(this.economy?.buildings) || typeof this.unitManager?.getAliveUnits !== 'function') return;
    for (const u of this.unitManager.getAliveUnits()) {
      if (
        !u.canFight() ||
        u.isGarrisoned() ||
        u.isInsideBuilding ||
        u.ownerId === this.localPlayerId ||
        !this.diplomacy.isHostile(this.localPlayerId, u.ownerId)
      ) {
        continue;
      }
      const targetB = this.getTargetedLocalMilitaryBuilding(u);
      if (!targetB || !this.isPositionVisibleToLocalPlayer(u.x, u.y)) continue;
      this.spottedRaidKeys.add(`${u.id}:${targetB.index}`);
    }
  }

  /** Alert the local player only once a hostile combat soldier is visible and targeting a local tower/military building. */
  private tickVisibleRaidAlerts(): void {
    if (!Array.isArray(this.economy?.buildings) || typeof this.unitManager?.getAliveUnits !== 'function') return;

    const activeTargetByUnit = new Map<number, BuildingData>();
    const visibleGroups = new Map<string, { attackerOwnerId: number; targetB: BuildingData; raiders: Unit[] }>();

    for (const u of this.unitManager.getAliveUnits()) {
      if (
        !u.canFight() ||
        u.isGarrisoned() ||
        u.isInsideBuilding ||
        u.ownerId === this.localPlayerId ||
        !this.diplomacy.isHostile(this.localPlayerId, u.ownerId)
      ) {
        continue;
      }
      const targetB = this.getTargetedLocalMilitaryBuilding(u);
      if (!targetB) continue;
      activeTargetByUnit.set(u.id, targetB);
      if (!this.isPositionVisibleToLocalPlayer(u.x, u.y)) continue;

      const groupKey = `${u.ownerId}:${targetB.index}`;
      let group = visibleGroups.get(groupKey);
      if (!group) {
        group = { attackerOwnerId: u.ownerId, targetB, raiders: [] };
        visibleGroups.set(groupKey, group);
      }
      group.raiders.push(u);
    }

    for (const key of this.spottedRaidKeys) {
      const sep = key.indexOf(':');
      const uid = Number(key.slice(0, sep));
      const bidx = Number(key.slice(sep + 1));
      if (activeTargetByUnit.get(uid)?.index !== bidx) {
        this.spottedRaidKeys.delete(key);
      }
    }

    for (const group of visibleGroups.values()) {
      const hasUnspotted = group.raiders.some(
        (r) => !this.spottedRaidKeys.has(`${r.id}:${group.targetB.index}`),
      );
      if (!hasUnspotted) continue;

      for (const r of group.raiders) {
        this.spottedRaidKeys.add(`${r.id}:${group.targetB.index}`);
      }

      let lead = group.raiders[0];
      let bestDist = Math.hypot(lead.x - group.targetB.x, lead.y - group.targetB.y);
      for (let i = 1; i < group.raiders.length; i++) {
        const r = group.raiders[i];
        const d = Math.hypot(r.x - group.targetB.x, r.y - group.targetB.y);
        if (d < bestDist) {
          bestDist = d;
          lead = r;
        }
      }

      const count = group.raiders.length;
      const pushed = this.alertInbox.push(
        {
          category: 'warfare',
          code: 'enemy_raid',
          params: { count, buildingKind: group.targetB.kind },
          title: 'Incoming Enemy Raid!',
          detail:
            count === 1
              ? '1 enemy raider spotted marching toward your settlement.'
              : `${count} enemy raiders spotted marching toward your settlement.`,
          x: Math.round(lead.x),
          y: Math.round(lead.y),
          tick: this.state.ticks,
          dedupeKey: `enemy-raid-${group.attackerOwnerId}-${group.targetB.index}`,
        },
        180,
      );
      if (pushed) {
        this.combatVisualEvents.push({
          type: 'raid_warning',
          x: lead.x,
          y: lead.y,
          ownerId: group.attackerOwnerId,
        });
      }
    }
  }

  /** Emit deduplicated jump-to-location alerts for local player completions, attacks, and stalled workshops. */
  private tickSettlementAlerts(): void {
    if (!Array.isArray(this.economy?.buildings)) return;
    const tick = this.state.ticks;

    for (const b of this.economy.buildings) {
      // 1. Track building completions for ALL owners so capturing an enemy building never emits a bogus completion alert
      if (b.constructionProgress >= 1.0 && !this.completedBuildingIds.has(b.index)) {
        this.completedBuildingIds.add(b.index);
        if (b.ownerId === this.localPlayerId && tick > 2) {
          this.alertInbox.push(
            {
              category: 'construction',
              code: 'building_complete',
              params: { buildingKind: b.kind, x: Math.round(b.x), y: Math.round(b.y) },
              title: `${buildingName(b.kind)} complete`,
              detail: `Finished at (${Math.round(b.x)}, ${Math.round(b.y)})`,
              x: b.x,
              y: b.y,
              tick,
              dedupeKey: `done:${b.index}`,
            },
            300,
          );
        }
      }

      if (b.ownerId !== this.localPlayerId) continue;

      // 2. Detect buildings taking enemy damage (skip destroyed buildings so tower_lost isn't clobbered)
      const prevHp = this.prevBuildingHp.get(b.index);
      if (prevHp !== undefined && b.hp < prevHp && b.hp > 0 && b.destructionTimer === null) {
        this.alertInbox.push(
          {
            category: 'warfare',
            code: 'building_under_attack',
            params: { buildingKind: b.kind, hp: Math.max(0, Math.round(b.hp)), maxHp: b.maxHp },
            title: `${buildingName(b.kind)} under attack!`,
            detail: `HP ${Math.max(0, Math.round(b.hp))}/${b.maxHp}`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `atk:${b.index}`,
          },
          150,
        );
      }
      this.prevBuildingHp.set(b.index, b.hp);

      // 3. Warn when a production building's output pile hits the 8/8 Settlers IV cap
      if (
        tick % 50 === 0 &&
        b.constructionProgress >= 1.0 &&
        b.isActive &&
        !b.targetPaused &&
        this.economy.logistics?.getStackCountNear(b.x, b.y, 1.8) >= Economy.BUILDING_OUTPUT_LIMIT
      ) {
        this.alertInbox.push(
          {
            category: 'economy',
            code: 'output_full',
            params: { buildingKind: b.kind, max: Economy.BUILDING_OUTPUT_LIMIT },
            title: `${buildingName(b.kind)} output full (8/8)`,
            detail: `Carriers needed to haul goods away`,
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: `full:${b.index}`,
          },
          2400,
        );
      }

      // 4. Warn when Tools hit 0 and an active workshop is waiting for a tool to staff
      if (
        tick % 50 === 0 &&
        b.constructionProgress >= 1.0 &&
        b.isActive &&
        !b.targetPaused &&
        this.economy.getRequiresSettler(b.kind) &&
        b.assignedSettlers.length === 0 &&
        this.economy.getResource(ResourceType.Tools, this.localPlayerId) < 1
      ) {
        this.alertInbox.push(
          {
            category: 'economy',
            code: 'no_tool',
            params: { buildingKind: b.kind },
            title: `${buildingName(b.kind)} needs a Tool`,
            detail: 'No Tools available — produce Tools at a Toolsmith',
            x: b.x,
            y: b.y,
            tick,
            dedupeKey: 'no_tool_global',
          },
          900,
        );
      }
    }
  }

  /**
   * Autonomous Settlers-IV specialists:
   * - Geologists climb onto Mountain/Snow terrain, hammer-survey each mountain tile in turn
   *   to discover mineral veins, and systematically explore every reachable tile on the mountain.
   */
  private tickAutonomousSpecialists(): void {
    if (!this.map || typeof this.map.get !== 'function') return;
    tickHQSpecialists(this);
    const units = this.unitManager.getAliveUnits();

    const reservedMountainTargets = new Set<string>();
    for (const u of units) {
      if (u.kind !== UnitKind.Geologist || u.specialistMission !== null) continue;
      if (u.state === UnitState.Moving && u.path && !u.path.isEmpty() && u.targetX !== null && u.targetY !== null) {
        reservedMountainTargets.add(`${Math.round(u.targetX)},${Math.round(u.targetY)}`);
      }
    }

    for (const u of units) {
      // Legacy standalone Geologist mountain climbing & exhaustive mountain tile surveying
      if (u.kind === UnitKind.Geologist && u.specialistMission === null) {
        if (u.state === UnitState.Moving && u.path && !u.path.isEmpty()) {
          u.workTool = 'hammer';
          continue;
        }
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        const curTile = this.map.get(cx, cy);
        const onMountain = Boolean(curTile && isMountainTerrain(curTile.terrain));

        if (onMountain && !this.geologist.isTileSurveyed(cx, cy)) {
          u.state = UnitState.Working;
          u.workTool = 'hammer';
          u.geologistSurveyTimer++;
          if (u.geologistSurveyTimer < 10) continue;
          u.geologistSurveyTimer = 0;

          const found = this.geologist.surveyTile(cx, cy);
          if (found.length > 0 && (u.ownerId || 1) === this.localPlayerId) {
            const first = found[0];
            const resLabel = resourceName(first.resource as ResourceType);
            this.alertInbox.push(
              {
                category: 'geologist',
                code: 'vein_discovered',
                params: { resourceKind: first.resource as ResourceType, x: first.x, y: first.y },
                title: `${resLabel} vein discovered!`,
                detail: `+50% mine yield near (${first.x}, ${first.y})`,
                x: first.x,
                y: first.y,
                tick: this.state.ticks,
                dedupeKey: `vein_region:${first.resource}:${Math.floor(first.x / 6)},${Math.floor(first.y / 6)}`,
              },
              400,
            );
          }

          const nextMtn = this.geologist.findNextUnsurveyedMountainTile(
            this.map,
            cx,
            cy,
            6,
            reservedMountainTargets,
          );
          if (nextMtn && typeof this.unitManager.moveUnitTo === 'function') {
            reservedMountainTargets.add(`${nextMtn.x},${nextMtn.y}`);
            this.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, this.map);
          } else {
            u.state = UnitState.Idle;
            u.workTool = 'hammer';
          }
          continue;
        }

        u.geologistSurveyTimer = 0;
        if (!onMountain && !this.isNearMountain(cx, cy, 2)) continue;

        const nextMtn = this.geologist.findNextUnsurveyedMountainTile(
          this.map,
          cx,
          cy,
          6,
          reservedMountainTargets,
        );
        if (nextMtn && typeof this.unitManager.moveUnitTo === 'function') {
          reservedMountainTargets.add(`${nextMtn.x},${nextMtn.y}`);
          u.workTool = 'hammer';
          this.unitManager.moveUnitTo(u.id, nextMtn.x, nextMtn.y, this.map);
        } else {
          u.state = UnitState.Idle;
          u.workTool = 'hammer';
        }
      }

      // 3. Gardener Swamp reclamation (converts Swamp tiles to buildable Grass)
      if (u.kind === UnitKind.Gardener && !(u.state === UnitState.Moving && u.path && !u.path.isEmpty())) {
        const cx = Math.round(u.x);
        const cy = Math.round(u.y);
        u.expandTimer++;
        if (u.expandTimer >= 25) {
          u.expandTimer = 0;
          const tile = this.map.get(cx, cy);
          if (tile && tile.terrain === Terrain.Swamp) {
            tile.terrain = Terrain.Grass;
            u.state = UnitState.Working;
            u.workTool = 'scythe';
          } else {
            u.state = UnitState.Idle;
            u.workTool = null;
          }
        }
      }

      // 4. Thief scouting & stealing from nearby enemy buildings
      if (u.kind === UnitKind.Thief && !(u.state === UnitState.Moving && u.path && !u.path.isEmpty())) {
        u.expandTimer++;
        if (u.expandTimer >= 60) {
          u.expandTimer = 0;
          const nearEnemy = this.economy?.buildings?.find(
            (b) => b.ownerId !== (u.ownerId || 1) && Math.hypot(b.x - u.x, b.y - u.y) <= 4.5,
          );
          if (nearEnemy) {
            this.economy.addResource(ResourceType.Wood, 1);
            this.economy.addResource(ResourceType.Gold, 1);
            this.combatVisualEvents.push({
              type: 'theft',
              x: u.x,
              y: u.y,
              ownerId: u.ownerId || 1,
            });
          }
        }
      }
    }
  }

  /** Total settlement housing capacity (Castle 28 + completed Castle-connected Residences). */
  getHousingCap(ownerId = 1): number {
    return computeOwnerHousingCap(
      this.economy?.buildings,
      ownerId,
      (b) => this.isBuildingConnectedToCastle(b),
    );
  }

  /** Count unassigned civilian Settlers (excludes dedicated Worker builders). */
  getFreeSettlerCount(ownerId = 1): number {
    if (!this.unitManager?.getAliveUnits) return 0;
    return this.unitManager
      .getAliveUnits()
      .filter(
        (u) =>
          u.ownerId === ownerId &&
          u.kind === UnitKind.Settler &&
          u.assignedBuilding === null &&
          u.constructionRole === null &&
          u.recruitBarracksIndex === null,
      ).length;
  }

  /** Count Settlers currently eligible for Castle recruitment (idle first, or empty-handed carriers). */
  getRecruitableSettlerCount(ownerId = 1): number {
    if (!this.unitManager?.getAliveUnits) return 0;
    return this.unitManager
      .getAliveUnits()
      .filter((u) => isEligibleSettlerForRecruit(u, ownerId)).length;
  }

  /**
   * Handle unit marches toward hostile buildings, periodic siege damage,
   * garrison sally-outs on Guard Towers/Fortresses, and cleanup on destruction.
   */
  private tickBuildingCombat(): void {
    if (!this.economy?.buildings || typeof this.unitManager.getAliveUnits !== 'function') return;
    const alive = this.unitManager.getAliveUnits();

    // 1. Keep building-attack marches aimed at walkable perimeter slots & clear dead targets
    for (const u of alive) {
      if (!u.canFight() || u.isGarrisoned() || u.attackBuildingIndex === null) continue;
      const tb = this.economy.getBuilding(u.attackBuildingIndex);
      if (
        !tb ||
        tb.hp <= 0 ||
        tb.destructionTimer !== null ||
        !this.diplomacy.isHostile(u.ownerId, tb.ownerId)
      ) {
        u.attackBuildingIndex = null;
        u.attackMoveTarget = null;
        u.projectileTargetX = null;
        u.projectileTargetY = null;
        if (u.attackTargetId === null && u.state === UnitState.Fighting) {
          u.state = UnitState.Idle;
        }
        continue;
      }

      if (
        u.attackTargetId === null &&
        (!u.path || u.path.isEmpty()) &&
        Math.hypot(u.x - tb.x, u.y - tb.y) > getBuildingSiegeRange(u) &&
        !(u.assaultTargetBuildingIndex === tb.index && hasDefendingSwordsmen(tb, this.unitManager))
      ) {
        const slot = findBuildingPerimeterTiles(this.map, tb.x, tb.y, 1, u.x, u.y)[0];
        this.unitManager.moveUnitTo(u.id, slot.x, slot.y, this.map);
      }
    }

    // 2. Apply siege hits every 4 ticks
    if (this.state.ticks % 4 !== 0) return;

    const hits = tickBuildingSiege(this.economy, this.unitManager, (a, b) => this.diplomacy.isHostile(a, b));
    const hitAttackers = new Set<number>();
    let territoryChanged = false;

    for (const hit of hits) {
      hitAttackers.add(hit.attackerId);
      if (this.siegeHitEvents.length >= 64) {
        this.siegeHitEvents.shift();
      }
      this.siegeHitEvents.push(hit);

      const b = this.economy.getBuilding(hit.buildingIndex);
      if (!b) continue;

      if (hit.destroyed) {
        if (b.ownerId === this.localPlayerId && isTowerBuilding(b.kind)) {
          this.alertInbox.push(
            {
              category: 'warfare',
              code: 'tower_lost',
              params: {
                buildingKind: b.kind,
                x: Math.round(b.x),
                y: Math.round(b.y),
                destroyed: true,
              },
              title: 'Tower Lost!',
              detail: `Enemy forces destroyed your ${b.kind === BuildingType.Fortress ? 'Fortress' : 'Guard Tower'} at (${Math.round(b.x)}, ${Math.round(b.y)})`,
              x: b.x,
              y: b.y,
              tick: this.state.ticks,
              dedupeKey: `tower-destroyed-${b.index}`,
            },
            10,
          );
        } else if (b.ownerId === this.localPlayerId) {
          const bLabel = buildingName(b.kind);
          this.alertInbox.push(
            {
              category: 'warfare',
              code: 'building_destroyed',
              params: {
                buildingKind: b.kind,
                x: Math.round(b.x),
                y: Math.round(b.y),
              },
              title: `${bLabel} destroyed!`,
              detail: `Enemy forces destroyed your ${bLabel} at (${Math.round(b.x)}, ${Math.round(b.y)})`,
              x: b.x,
              y: b.y,
              tick: this.state.ticks,
              dedupeKey: `building-destroyed-${b.index}`,
            },
            10,
          );
        }
        const drop = findBuildingPerimeterTiles(this.map, b.x, b.y, 1, hit.fromX, hit.fromY)[0];
        const trappedIds = new Set<number>(b.garrisonUnitIds ?? []);
        for (const u of alive) {
          if (u.isGarrisoned() && u.garrisonBuildingIndex === b.index) {
            trappedIds.add(u.id);
          }
        }
        for (const gid of trappedIds) {
          this.economy.ungarrisonUnit(b.index, gid);
          const gu = this.unitManager.getUnit(gid);
          this.unitManager.ungarrisonUnit(gid);
          if (gu && gu.isAlive()) {
            gu.x = drop.x;
            gu.y = drop.y;
            gu.state = UnitState.Idle;
          }
        }
        territoryChanged = true;
      }
    }

    // Clear lingering siege Fighting animations when no hostile building remains in range
    for (const u of alive) {
      if (u.isGarrisoned() || u.attackTargetId !== null || u.state !== UnitState.Fighting) continue;
      if (hitAttackers.has(u.id)) continue;
      const reach = getBuildingSiegeRange(u);
      const stillNearHostile = this.economy.buildings.some(
        (b) =>
          b.hp > 0 &&
          b.destructionTimer === null &&
          this.diplomacy.isHostile(u.ownerId, b.ownerId) &&
          Math.hypot(u.x - b.x, u.y - b.y) <= reach,
      );
      if (!stillNearHostile) {
        u.state = UnitState.Idle;
        u.projectileTargetX = null;
        u.projectileTargetY = null;
      }
    }

    if (territoryChanged) {
      this.territoryManager.updateTerritory();
      this.syncTerritoryOwnership();
      this.refreshVisibility();
    }
  }

  /**
   * Settlers II × IV hybrid military & defense rules:
   * 1. Garrisoned towers/fortresses consume faction medicine barrels (+70 HP each) to heal wounded stationed soldiers.
   * 2. Garrisoned Bowmen fire real elevated arrows (with crit & double-shot) across all factions.
   * 3. GuardTowers/Fortresses auto-staff from owner's Castle & route idle soldiers back indoors.
   * 4. Strict 1:1 Swordsman duels outside attacked towers/castles & breach capture when Swordsmen fall.
   */
  public tickPlayerDefenseAndHealing(): void {
    if (!this.economy?.buildings || typeof this.unitManager.getAliveUnits !== 'function') return;
    const alive = this.unitManager.getAliveUnits();
    for (const u of alive) {
      if (u.garrisonCooldownTicks > 0) u.garrisonCooldownTicks--;
    }

    // 1. Faction-specific medicine barrels heal wounded soldiers stationed in towers/fortresses
    tickTowerMedicineHealing(
      this.economy,
      this.unitManager,
      this.seatNations,
      this.state.ticks,
      this.combatVisualEvents,
    );

    // 2. Elevated Bowmen arrow volleys fired by real garrisoned archers (all factions)
    tickTowerArcherFire(
      this.economy,
      this.unitManager,
      this.diplomacy,
      this.state.ticks,
      this.towerProjectiles,
    );

    // 3. Auto-staff towers from Castle HQ & route loose idle soldiers back inside
    const skipStaffingOwners = this.campaignState?.passiveAi
      ? new Set<number>(this.aiControllers.map((ai) => ai.ownerId))
      : undefined;
    const staffingChanged =
      this.state.ticks % 2 === 0
        ? tickTowerStaffing(
            this.economy,
            this.unitManager,
            this.map,
            this.state.ticks,
            this.autoGarrisonPausedUntil,
            this.state.ticks,
            this.militaryDoctrines,
            skipStaffingOwners,
          )
        : false;

    // 4. Strict 1:1 Swordsman duels outside attacked buildings & tower capture
    const duelChanged = tickTowerDuelsAndCapture(
      this.economy,
      this.unitManager,
      this.map,
      this.diplomacy,
      this.state.ticks,
      this.combatVisualEvents,
      this.alertInbox,
      this.localPlayerId,
      (buildingIndex, hp) => {
        this.completedBuildingIds.add(buildingIndex);
        this.prevBuildingHp.set(buildingIndex, hp);
      },
      this.seatNations,
    );

    if (staffingChanged || duelChanged) {
      this.territoryManager.updateTerritory();
      this.syncTerritoryOwnership();
      this.refreshVisibility();
    }
  }

  /** Synchronize every non-AI owner with active Castle-connected housing so population converges 1:1 to housingCap. */
  public syncHousingPopulation(mode: HousingSyncMode = 'gradual'): HousingSyncResult {
    const aiOwners = new Set<number>(this.aiControllers.map((ai) => ai.ownerId));
    return syncSettlementHousing(
      this.economy,
      this.unitManager,
      this.map,
      this.constructionManager,
      aiOwners,
      this.spawnedHousingBuildingIds,
      {
        mode,
        nationResolver: (ownerId) => this.seatNations[ownerId] ?? 'romans',
        isConnected: (b) => this.isBuildingConnectedToCastle(b),
      },
    );
  }

  private isNearMountain(cx: number, cy: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const t = this.map.get(cx + dx, cy + dy);
        if (t && isMountainTerrain(t.terrain)) return true;
      }
    }
    return false;
  }

  private canSeeOwner(ownerId: number): boolean {
    if (ownerId === 0 || ownerId === this.localPlayerId) return true;
    return this.diplomacy.hasSharedVision() && this.diplomacy.areAllies(this.localPlayerId, ownerId);
  }

  private canSeeTerritoryOwner(ownerId: number): boolean {
    return ownerId > 0 && this.canSeeOwner(ownerId);
  }

  private applyTerritoryBorderVisibility(): void {
    if (typeof this.map.revealTerritoryWithMargin === 'function') {
      this.map.revealTerritoryWithMargin(
        (ownerId) => this.canSeeTerritoryOwner(ownerId),
        GameLoop.TERRITORY_VISIBILITY_MARGIN,
      );
    }
  }

  /** Immediately recompute fog-of-war visibility (including the 1-tile territory border margin). */
  public refreshVisibility(): void {
    this.updateVisibility();
  }

  private updateVisibility(): void {
    if (this.state.showFullMap) {
      this.map.setAllVisible();
      return;
    }

    const sources: Array<{ x: number; y: number; radius: number }> = [];

    for (const building of this.economy.getCompleteBuildings()) {
      if (!this.canSeeOwner(building.ownerId)) continue;
      const isMajor =
        building.kind === BuildingType.Castle ||
        building.kind === BuildingType.Fortress ||
        building.kind === BuildingType.GuardTower;
      sources.push({ x: building.x, y: building.y, radius: isMajor ? 14 : 9 });
    }

    for (const unit of this.unitManager.getAliveUnits()) {
      if (!this.canSeeOwner(unit.ownerId) || unit.isInsideBuilding) continue;
      const radius = unit.kind === UnitKind.Scout ? SCOUT_VISION_RADIUS : 7;
      sources.push({ x: Math.floor(unit.x), y: Math.floor(unit.y), radius });
    }

    this.map.computeVisibility(sources);
    this.applyTerritoryBorderVisibility();
  }

  // ── Controls ─────────────────────────────────────────────────────

  togglePause(): void {
    this.state.isPaused = !this.state.isPaused;
  }

  toggleConstructionPause(buildingIndex: number): PauseConstructionResult {
    const b = this.economy.getBuilding(buildingIndex);
    if (b && b.constructionProgress < 1.0 && !this.constructionManager.sites.has(buildingIndex)) {
      const site = this.constructionManager.registerSite(b.index, b.kind, b.x, b.y, b.ownerId, this.map);
      site.paused = Boolean(b.constructionPaused);
    }
    return this.constructionManager.toggleSitePause(buildingIndex, this.economy, this.unitManager);
  }

  setGameSpeed(speed: number): void {
    this.state.gameSpeed = Math.max(0.25, Math.min(8.0, speed));
  }

  setDayPhase(phase: number): void {
    this.state.dayPhase = phase;
  }

  revealMap(): void {
    this.state.showFullMap = true;
    this.map.setAllVisible();
  }

  // ── Match Statistics Tracking ────────────────────────────────

  private tickMatchStats(): void {
    if (!Array.isArray(this.economy?.buildings)) return;
    const aliveBuildings = this.economy.buildings.filter((b) => b.hp > 0);
    const curPlayerB = new Set<number>();
    const curEnemyB = new Set<number>();
    for (const b of aliveBuildings) {
      if (b.ownerId === 1 && b.constructionProgress >= 1.0) curPlayerB.add(b.index);
      if (b.ownerId === 2) curEnemyB.add(b.index);
    }

    const aliveUnits = this.unitManager.getAliveUnits();
    const curPlayerU = new Set<number>();
    const curEnemyU = new Set<number>();
    let playerMilitary = 0;
    for (const u of aliveUnits) {
      if (u.ownerId === 1) {
        curPlayerU.add(u.id);
        if (u.canFight()) playerMilitary++;
      } else if (u.ownerId === 2) {
        curEnemyU.add(u.id);
      }
    }

    if (!this.matchStatsSeeded) {
      this.matchStatsSeeded = true;
      this.trackedPlayerBuildings = curPlayerB;
      this.trackedEnemyBuildings = curEnemyB;
      this.trackedPlayerUnits = curPlayerU;
      this.trackedEnemyUnits = curEnemyU;
    } else {
      for (const id of curPlayerB) {
        if (!this.trackedPlayerBuildings.has(id)) this.matchStats.recordBuildingConstructed(1);
      }
      for (const id of this.trackedPlayerBuildings) {
        if (!curPlayerB.has(id)) this.matchStats.recordBuildingLost(1);
      }
      for (const id of this.trackedEnemyBuildings) {
        if (!curEnemyB.has(id)) this.matchStats.recordEnemyBuildingDestroyed(1);
      }
      for (const id of curPlayerU) {
        if (!this.trackedPlayerUnits.has(id)) this.matchStats.recordUnitTrained(1);
      }
      for (const id of this.trackedPlayerUnits) {
        if (!curPlayerU.has(id)) this.matchStats.recordUnitLost(1);
      }
      for (const id of this.trackedEnemyUnits) {
        if (!curEnemyU.has(id)) this.matchStats.recordEnemyUnitDefeated(1);
      }
      this.trackedPlayerBuildings = curPlayerB;
      this.trackedEnemyBuildings = curEnemyB;
      this.trackedPlayerUnits = curPlayerU;
      this.trackedEnemyUnits = curEnemyU;
    }

    this.matchStats.veinsDiscovered = this.geologist.getDiscoveredVeins().length;
    this.matchStats.stoneRoadsBuilt = this.roadNetwork.getAllWornRoads().length;

    if (this.state.ticks === 1 || this.state.ticks % 50 === 0) {
      let territoryTiles = 0;
      const totalTiles = this.map.width * this.map.height;
      for (let y = 0; y < this.map.height; y++) {
        for (let x = 0; x < this.map.width; x++) {
          if (this.map.get(x, y)?.territory === 1) territoryTiles++;
        }
      }
      let stockpileTotal = 0;
      for (let i = 0; i < this.economy.resources.length; i++) {
        stockpileTotal += this.economy.resources[i] ?? 0;
      }
      this.matchStats.sampleTimeline(
        this.state.gameTime,
        curPlayerU.size,
        playerMilitary,
        territoryTiles,
        totalTiles,
        stockpileTotal,
      );
    }
  }

  // ── Save / Load ──────────────────────────────────────────────

  private buildSaveExtras(extras?: SaveExtras): SaveExtras {
    return {
      difficulty: this.enemyAI.getDifficulty(),
      localPlayerId: this.localPlayerId,
      seatNations: { ...this.seatNations },
      seatColors: { ...this.seatColors },
      geologist: this.geologist.serialize(),
      roads: this.roadNetwork.serialize(),
      matchStats: this.matchStats.serialize(),
      decorations: this.decorations.serialize(),
      diplomacy: this.diplomacy.serialize(),
      campaign: serializeCampaignState(this),
      constructionSites: this.constructionManager.serialize(),
      distribution: this.distribution.serialize(),
      militaryDoctrines: Object.fromEntries(
        Object.entries(this.militaryDoctrines).map(([k, v]) => [Number(k), sanitizeMilitaryDoctrine(v)]),
      ),
      ...(extras ?? {}),
    };
  }

  save(slot = 0, nation?: string, extras?: SaveExtras): boolean {
    return SaveManager.save(
      this.state,
      this.map,
      this.economy,
      this.unitManager,
      slot,
      nation,
      this.buildSaveExtras(extras),
    );
  }

  saveAutosave(nation?: string, extras?: SaveExtras): boolean {
    return SaveManager.saveAutosave(
      this.state,
      this.map,
      this.economy,
      this.unitManager,
      nation,
      this.buildSaveExtras(extras),
    );
  }

  applySaveData(data: SaveData): void {
    const gs = data.gameState ?? ({} as Partial<GameState>);
    this.state = {
      gameTime: typeof gs.gameTime === 'number' && Number.isFinite(gs.gameTime) ? gs.gameTime : 0,
      ticks: typeof gs.ticks === 'number' && Number.isFinite(gs.ticks) ? gs.ticks : 0,
      isPaused: true,
      gameSpeed: typeof gs.gameSpeed === 'number' && gs.gameSpeed > 0 ? gs.gameSpeed : 1,
      dayPhase: typeof gs.dayPhase === 'number' && Number.isFinite(gs.dayPhase) ? gs.dayPhase : 0.25,
      showFullMap: Boolean(gs.showFullMap),
    };
    this.map = SaveManager.restoreMap(data);
    this.economy = SaveManager.restoreEconomy(data);
    this.unitManager = SaveManager.restoreUnits(data, { preserveUnassignedCarrying: true });
    for (const u of this.unitManager.units) {
      if (
        (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker) &&
        u.isAlive() &&
        !u.isGarrisoned() &&
        u.assignedBuilding === null &&
        u.specialistMission === null &&
        u.recruitBarracksIndex === null &&
        u.carrying !== null
      ) {
        const dropRes = u.carrying.resource as ResourceType;
        const dropCount = Math.max(1, Math.floor(u.carrying.amount || 1));
        const rx = Math.round(u.x);
        const ry = Math.round(u.y);
        for (let i = 0; i < dropCount; i++) {
          if (!this.economy.logistics.spawnItem(dropRes, rx, ry, false, u.ownerId)) {
            this.economy.logistics.spawnItem(dropRes, rx, ry, true, u.ownerId);
          }
        }
        u.carrying = null;
      }
    }

    if (typeof data.localPlayerId === 'number' && data.localPlayerId >= 1 && data.localPlayerId <= 4) {
      this.localPlayerId = data.localPlayerId;
    }
    if (data.seatNations && typeof data.seatNations === 'object') {
      const nextNations: Record<number, CouchNation> = {};
      for (const [k, v] of Object.entries(data.seatNations)) {
        if (
          v === 'mayans' ||
          (typeof v === 'string' && (COUCH_NATIONS as readonly string[]).includes(v))
        ) {
          nextNations[Number(k)] = normalizeCouchNation(v);
        }
      }
      if (Object.keys(nextNations).length > 0) {
        this.seatNations = nextNations;
      }
    } else if (
      data.nation === 'mayans' ||
      (typeof data.nation === 'string' && (COUCH_NATIONS as readonly string[]).includes(data.nation))
    ) {
      this.seatNations[this.localPlayerId] = normalizeCouchNation(data.nation);
    }

    if (data.seatColors && typeof data.seatColors === 'object') {
      const nextColors: Record<number, PlayerColorId> = { 1: 1, 2: 2, 3: 3, 4: 4 };
      for (const [k, v] of Object.entries(data.seatColors)) {
        const pid = Number(k);
        if (Number.isInteger(pid) && pid >= 1 && pid <= 4) {
          nextColors[pid] = normalizePlayerColorId(v, normalizePlayerColorId(pid, 1));
        }
      }
      this.seatColors = nextColors;
    }

    this.diplomacy = new DiplomacyManager();
    if (data.diplomacy) {
      this.diplomacy.deserialize(data.diplomacy);
    }
    const isHostile = (a: number, b: number) => this.diplomacy.isHostile(a, b);

    // Re-create AI & world subsystems bound to restored instances
    this.constructionManager = new ConstructionManager();
    this.constructionManager.deserialize(data.constructionSites, this.map);
    for (const site of this.constructionManager.sites.values()) {
      const b = this.economy.getBuilding(site.buildingIndex);
      if (b && b.constructionProgress < 1.0) {
        if (site.paused) b.constructionPaused = true;
        else if (b.constructionPaused) site.paused = true;
      }
    }
    for (const b of this.economy.buildings) {
      if (
        b.hp > 0 &&
        b.destructionTimer === null &&
        b.constructionProgress < 1.0 &&
        !this.constructionManager.sites.has(b.index)
      ) {
        const site = this.constructionManager.registerSite(b.index, b.kind, b.x, b.y, b.ownerId, this.map);
        site.paused = Boolean(b.constructionPaused);
      }
    }

    this.economy.nationResolver = (ownerId) => this.seatNations[ownerId] ?? 'romans';
    this.workerAI = new WorkerAI(
      this.economy,
      this.unitManager,
      this.map,
      (ownerId) => this.seatNations[ownerId] ?? 'romans',
    );
    this.combatAI = new CombatAI(this.unitManager, isHostile);
    this.territoryManager = new TerritoryManager(this.map, this.unitManager, this.economy);
    this.territoryManager.currentNationId = this.localPlayerId;
    const diff = (data.difficulty === 'easy' || data.difficulty === 'hard'
      ? data.difficulty
      : 'normal') as DifficultyLevel;
    this.enemyAI = new EnemyAI(this.map, this.economy, this.unitManager, diff, isHostile);
    this.aiControllers = [this.enemyAI];
    this.portalGate = null;
    this.campaignState = null;
    this.disableEnemyAI = false;
    this.economy.blockedLandmark = null;
    if (data.campaign) {
      restoreCampaignState(this, data.campaign);
    }

    this.geologist = new GeologistSystem(this.map);
    if (data.geologist) {
      this.geologist.deserialize(data.geologist);
    }

    this.roadNetwork = new RoadNetwork(this.map.width, this.map.height);
    if (data.roads) {
      this.roadNetwork.deserialize(data.roads);
    }
    this.map.roadSpeedResolver = (x, y) => this.roadNetwork.getPathPreferenceMultiplier(x, y);
    this.economy.buildingFlagResolver = (b) => resolveBuildingFlagTile(this.map, b);

    this.matchStats = new MatchStatsTracker();
    if (data.matchStats) {
      this.matchStats.deserialize(data.matchStats);
    }
    this.decorations = new DecorationManager();
    if (data.decorations) {
      const legacyDecor = new DecorationManager();
      legacyDecor.deserialize(data.decorations);
      for (const d of legacyDecor.getDecorations()) {
        const occupied = this.economy.buildings.some(
          (b) => b.hp > 0 && Math.round(b.x) === Math.round(d.x) && Math.round(b.y) === Math.round(d.y),
        );
        if (occupied) continue;
        const kind = decorationTierToBuildingType(d.tier);
        const idx = this.economy.nextBuildingIndex++;
        const hp = maxHp(kind);
        this.economy.buildings.push({
          index: idx,
          kind,
          x: d.x,
          y: d.y,
          hp,
          maxHp: hp,
          constructionProgress: 1.0,
          isActive: true,
          productionProgress: 0,
          productionCounter: 0,
          inputBuffer: new Array(RESOURCE_COUNT).fill(0),
          outputBuffer: new Array(RESOURCE_COUNT).fill(0),
          assignedSettlers: [],
          maxSettlers: 0,
          destructionTimer: null,
          destructionProgress: null,
          ownerId: d.ownerId,
          garrisonUnitIds: [],
          visualNation: d.nation,
          constructionDeferredPayment: false,
          constructionPaused: false,
        });
      }
      this.economy.decorationCombatBonus = 0;
      this.economy.decorationCourageBonus = 0;
    }
    this.distribution = new EconomyDistribution();
    if (data.distribution) {
      this.distribution.deserialize(data.distribution);
    }
    this.militaryDoctrines = {};
    if (data.militaryDoctrines && typeof data.militaryDoctrines === 'object') {
      for (const [k, v] of Object.entries(data.militaryDoctrines)) {
        const pid = Number(k);
        if (Number.isInteger(pid) && pid >= 1 && pid <= 4 && v && typeof v === 'object') {
          this.militaryDoctrines[pid] = sanitizeMilitaryDoctrine(v);
        }
      }
    }
    this.matchStatsSeeded = false;
    this.autoGarrisonPausedUntil.clear();
    this.completedBuildingIds.clear();
    this.prevBuildingHp.clear();
    this.spawnedHousingBuildingIds.clear();
    for (const b of this.economy.buildings) {
      if (b.visualNation) {
        b.visualNation = normalizeCouchNation(b.visualNation);
      }
      this.prevBuildingHp.set(b.index, b.hp);
      if (b.constructionProgress >= 1.0) {
        this.completedBuildingIds.add(b.index);
      }
      if (isActiveHousingBuilding(b)) {
        this.spawnedHousingBuildingIds.add(b.index);
      }
    }
    this.syncHousingPopulation('trim_only');
    this.tickAccumulator = 0;

    // Ensure building blockers, territory & visibility are immediately coherent on frame 1 after load
    this.syncBuildingBlockers();
    this.territoryManager.updateTerritory();
    if (this.state.showFullMap) {
      this.map.setAllVisible();
    } else {
      this.refreshVisibility();
    }
    this.seedSpottedRaidKeys();
  }

  load(slot = 0): boolean {
    const data = SaveManager.load(slot);
    if (!data) return false;
    this.applySaveData(data);
    return true;
  }

  hasSave(): boolean {
    return SaveManager.hasSave();
  }

  // ── Stats ────────────────────────────────────────────────────────

  getStats(): { fps: number; ticks: number; gameTime: number; zoom: number } {
    return {
      fps: 0, // Set externally by renderer
      ticks: this.state.ticks,
      gameTime: this.state.gameTime,
      zoom: 0, // Set externally by camera
    };
  }
}