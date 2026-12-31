/**
 * S4WN v2 — Enemy Outpost AI (Pure Logic, No Babylon.js)
 *
 * Gives Player 2 (Enemy Outpost) reactive defense & siege feel:
 * - Dispatches idle enemy defenders when Player 1 approaches enemy buildings
 * - Enemy GuardTowers & Castles fire defensive arrows at nearby attackers
 * - Slowly reinforces from Enemy Castle up to a small garrison cap
 */

import { Map as GameMap } from './Map';
import { Economy } from './Economy';
import { isCombatImmuneSpecialist } from './Unit';
import { UnitManager } from './UnitManager';
import { BuildingType, RESOURCE_COUNT, maxHp, maxSettlers, requiresSettler } from '../economy/types';
import { Terrain, UnitKind, UnitStance, UnitState } from './types';
import { getBuildingFootprintRadius } from './BuildCapabilities';
import { findBestPlacement, pickNextAIBuilding } from './AIPlacementScorer';
import { findBuildingPerimeterTiles } from './BuildingSiege';
import {
  DUEL_ENGAGE_DIST,
  TOWER_ASSAULT_RANGE,
  TOWER_CONTEST_RADIUS,
  isMilitaryGarrisonBuilding,
} from './TowerWarfare';
import { resolveDoorwayDropTile } from './WorkerActivity';

export type DifficultyLevel = 'easy' | 'normal' | 'hard';

export interface DifficultyTuning {
  reinforceInterval: number;
  barracksReinforceInterval: number;
  expandInterval: number;
  firstRaidTick: number;
  raidInterval: number;
  raidMinSquad: number;
  maxGarrison: number;
  maxBuildings: number;
  towerDamage: number;
}

// Normal game speed is 2.5 ticks/sec (150 ticks/min; 4× speed = 600 ticks/min).
export const DIFFICULTY_TUNING: Record<DifficultyLevel, DifficultyTuning> = {
  easy: {
    reinforceInterval: 750,
    barracksReinforceInterval: 540,
    expandInterval: 360,
    firstRaidTick: 3000, // 20 min @ 1× (5 min @ 4×)
    raidInterval: 1500,
    raidMinSquad: 6,
    maxGarrison: 6,
    maxBuildings: 8,
    towerDamage: 8,
  },
  normal: {
    reinforceInterval: 560,
    barracksReinforceInterval: 400,
    expandInterval: 210,
    firstRaidTick: 2100, // 14 min @ 1× (3.5 min @ 4×)
    raidInterval: 1200,
    raidMinSquad: 6,
    maxGarrison: 12,
    maxBuildings: 14,
    towerDamage: 12,
  },
  hard: {
    reinforceInterval: 340,
    barracksReinforceInterval: 240,
    expandInterval: 130,
    firstRaidTick: 1350, // 9 min @ 1× (2.25 min @ 4×)
    raidInterval: 900,
    raidMinSquad: 5,
    maxGarrison: 18,
    maxBuildings: 20,
    towerDamage: 16,
  },
};

export interface ProjectileEvent {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elevated?: boolean;
  isCrit?: boolean;
  buildingKind?: BuildingType;
  buildingOwnerId?: number;
  archerSlot?: number;
}

export interface EnemyRaidEvent {
  count: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
}

export interface EnemyAIBehaviorOptions {
  allowRaids?: boolean;
  allowExpand?: boolean;
  allowInterceptorDispatch?: boolean;
  firstRaidTickOverride?: number;
  maxGarrisonOverride?: number;
  towerDamageOverride?: number;
}

export class EnemyAI {
  public static readonly ENEMY_OWNER = 2;
  public static readonly PLAYER_OWNER = 1;
  private static readonly ALERT_RADIUS = 16;

  private tickCount = 0;
  private recruitToggle = 0;
  private difficulty: DifficultyLevel = 'normal';
  private behavior: EnemyAIBehaviorOptions;
  public recentProjectiles: ProjectileEvent[] = [];
  private raidEvents: EnemyRaidEvent[] = [];

  public readonly ownerId: number;

  constructor(
    private map: GameMap,
    private economy: Economy,
    private unitManager: UnitManager,
    difficulty: DifficultyLevel = 'normal',
    private isHostile: (ownerA: number, ownerB: number) => boolean = () => true,
    ownerId: number = EnemyAI.ENEMY_OWNER,
    behavior: EnemyAIBehaviorOptions = {},
  ) {
    this.difficulty = difficulty;
    this.ownerId = ownerId;
    this.behavior = { ...behavior };
  }

  getBehaviorOptions(): EnemyAIBehaviorOptions {
    return { ...this.behavior };
  }

  setBehaviorOptions(opts: EnemyAIBehaviorOptions): void {
    this.behavior = { ...opts };
  }

  consumeRaidEvents(): EnemyRaidEvent[] {
    if (this.raidEvents.length === 0) return [];
    const out = this.raidEvents;
    this.raidEvents = [];
    return out;
  }

  setDifficulty(level: DifficultyLevel): void {
    this.difficulty = level;
  }

  getDifficulty(): DifficultyLevel {
    return this.difficulty;
  }

  getTuning(): DifficultyTuning {
    return DIFFICULTY_TUNING[this.difficulty];
  }

  tick(): void {
    this.tickCount++;
    this.recentProjectiles = [];

    if (!this.economy?.buildings) return;
    const enemyBuildings = this.economy.buildings.filter(
      (b) => b.ownerId === this.ownerId && b.hp > 0 && b.constructionProgress >= 1.0,
    );
    if (enemyBuildings.length === 0) return;

    const tuning = DIFFICULTY_TUNING[this.difficulty];
    const maxGarrison = this.behavior.maxGarrisonOverride ?? tuning.maxGarrison;
    const towerDamage = this.behavior.towerDamageOverride ?? tuning.towerDamage;

    const hostileUnits = this.unitManager.getAliveUnits().filter(
      (u) =>
        u.ownerId !== this.ownerId &&
        !u.isGarrisoned() &&
        !u.isInsideBuilding &&
        !isCombatImmuneSpecialist(u.kind) &&
        this.isHostile(this.ownerId, u.ownerId),
    );
    const enemyFighters = this.unitManager.getAliveUnits().filter(
      (u) => u.ownerId === this.ownerId && u.canFight(),
    );

    // 1. Reactive defense only for already-deployed non-garrisoned defenders
    if (
      this.behavior.allowInterceptorDispatch !== false &&
      this.tickCount % 5 === 0 &&
      hostileUnits.length > 0
    ) {
      this.dispatchDefenders(
        enemyBuildings,
        enemyFighters.filter(
          (u) =>
            !u.isGarrisoned() &&
            u.duelPartnerId === null &&
            u.duelBuildingIndex === null &&
            u.assaultTargetBuildingIndex === null &&
            !u.isReturningToGarrison,
        ),
        hostileUnits,
      );
    }

    // 2. Defensive arrows are fired by actual garrisoned Bowmen in GameLoop via TowerWarfare.tickTowerArcherFire
    void towerDamage;

    // 3. Terrain-aware, bottleneck-driven settlement expansion around AI Castle
    if (
      this.behavior.allowExpand !== false &&
      this.tickCount % tuning.expandInterval === 0 &&
      enemyBuildings.length < tuning.maxBuildings
    ) {
      const castle = enemyBuildings.find((b) => b.kind === BuildingType.Castle);
      if (castle) {
        const hasMountain = this.hasMountainNearby(castle.x, castle.y, 12);
        const nextKind = pickNextAIBuilding(enemyBuildings, hasMountain, this.difficulty);
        if (nextKind !== null) {
          this.expandSettlement(castle, nextKind);
        }
      }
    }

    // 4. Reinforce soldiers directly inside the AI Castle HQ (never loose on the meadow)
    const hasWeaponsmith = enemyBuildings.some((b) => b.kind === BuildingType.Weaponsmith);
    const hasGoldSmelter = enemyBuildings.some((b) => b.kind === BuildingType.GoldSmelter);
    const reinforceEvery = hasWeaponsmith ? tuning.barracksReinforceInterval : tuning.reinforceInterval;
    if (this.tickCount % reinforceEvery === 0 && enemyFighters.length < maxGarrison) {
      const castle = enemyBuildings.find((b) => b.kind === BuildingType.Castle);
      if (castle) {
        const maxBowmen = Math.max(2, Math.floor(maxGarrison * 0.3));
        const enemyBowmen = enemyFighters.filter((u) => u.kind === UnitKind.Bowman).length;
        const kind =
          this.recruitToggle % 3 === 2 && enemyBowmen < maxBowmen
            ? UnitKind.Bowman
            : UnitKind.Swordsman;
        this.recruitToggle++;
        const u = this.unitManager.spawnUnit(kind, castle.x, castle.y);
        u.ownerId = this.ownerId;
        u.stance = UnitStance.StandGround;
        if (this.difficulty === 'hard' && hasGoldSmelter && this.recruitToggle % 2 === 0) {
          u.rank = 1;
          u.hp = u.getMaxHp();
        }
        if (this.economy.garrisonUnit(castle.index, u.id)) {
          u.garrison(castle.index);
        }
      }
    }

    // 5. Tactical S2 tower-to-tower raid after buildup grace window when strike squad reaches threshold
    const firstRaidTick = this.behavior.firstRaidTickOverride ?? tuning.firstRaidTick;
    if (
      this.behavior.allowRaids !== false &&
      this.tickCount >= firstRaidTick &&
      (this.tickCount - firstRaidTick) % tuning.raidInterval === 0
    ) {
      this.launchCounterRaid(enemyFighters, tuning.raidMinSquad);
    }

    // 6. Spawn AI Settlers to staff & operate Castle-connected production sites (including captured ones)
    if (this.tickCount % 20 === 0) {
      const castle = enemyBuildings.find((b) => b.kind === BuildingType.Castle && b.destructionTimer == null);
      if (castle) {
        const needsWorker = enemyBuildings.some(
          (b) =>
            b.isActive &&
            b.destructionTimer == null &&
            requiresSettler(b.kind) &&
            b.assignedSettlers.length < b.maxSettlers &&
            this.economy.isBuildingConnectedToCastle(b),
        );
        if (needsWorker) {
          const aiCivilians = this.unitManager
            .getAliveUnits()
            .filter(
              (u) =>
                u.ownerId === this.ownerId &&
                (u.kind === UnitKind.Settler || u.kind === UnitKind.Worker),
            );
          const hasIdleSettler = aiCivilians.some(
            (u) =>
              u.kind === UnitKind.Settler &&
              u.assignedBuilding === null &&
              u.constructionRole === null &&
              u.recruitBarracksIndex === null &&
              !u.isRetreatingHome,
          );
          if (!hasIdleSettler && aiCivilians.length < 12) {
            const door = resolveDoorwayDropTile(
              this.map,
              castle.x,
              castle.y,
              false,
              getBuildingFootprintRadius(castle.kind),
            );
            const s = this.unitManager.spawnUnit(UnitKind.Settler, door.x, door.y);
            s.ownerId = this.ownerId;
            s.stance = UnitStance.Passive;
          }
        }
      }
    }
  }

  private hasMountainNearby(cx: number, cy: number, radius: number): boolean {
    for (let dy = -radius; dy <= radius; dy += 2) {
      for (let dx = -radius; dx <= radius; dx += 2) {
        const t = this.map.get(cx + dx, cy + dy);
        if (t && t.terrain === Terrain.Mountain) return true;
      }
    }
    return false;
  }

  private expandSettlement(castle: { x: number; y: number }, kind: BuildingType): void {
    const hostileBuildings = this.economy.buildings.filter(
      (b) => b.ownerId !== this.ownerId && b.hp > 0 && this.isHostile(this.ownerId, b.ownerId),
    );
    const hostileCastles = hostileBuildings.filter((b) => b.kind === BuildingType.Castle);
    const anchorPool = hostileCastles.length > 0 ? hostileCastles : hostileBuildings;
    let hostileAnchor: { x: number; y: number } | null = null;
    let bestHostileDist = Infinity;
    for (const h of anchorPool) {
      const d = Math.hypot(h.x - castle.x, h.y - castle.y);
      if (d < bestHostileDist) {
        bestHostileDist = d;
        hostileAnchor = { x: h.x, y: h.y };
      }
    }

    const isTower = kind === BuildingType.GuardTower || kind === BuildingType.Fortress;
    let spot: { x: number; y: number; score: number } | null = null;
    if (isTower && this.difficulty !== 'easy' && hostileAnchor) {
      const ownMilitary = this.economy.buildings.filter(
        (b) =>
          b.ownerId === this.ownerId &&
          b.hp > 0 &&
          b.constructionProgress >= 1.0 &&
          isMilitaryGarrisonBuilding(b.kind),
      );
      ownMilitary.sort(
        (a, b) =>
          Math.hypot(a.x - hostileAnchor!.x, a.y - hostileAnchor!.y) -
          Math.hypot(b.x - hostileAnchor!.x, b.y - hostileAnchor!.y),
      );
      const forwardHub = ownMilitary[0];
      if (forwardHub) {
        spot = findBestPlacement(
          this.map,
          this.economy.buildings,
          kind,
          forwardHub,
          10,
          this.ownerId,
          hostileAnchor,
        );
      }
    }
    if (!spot) {
      spot = findBestPlacement(
        this.map,
        this.economy.buildings,
        kind,
        castle,
        14,
        this.ownerId,
        hostileAnchor,
      );
    }
    if (!spot) return;

    const hp = maxHp(kind);
    const targetSw = this.difficulty === 'hard' ? 3 : this.difficulty === 'normal' ? 2 : 1;
    const targetBw = this.difficulty === 'hard' ? 2 : 1;
    this.economy.buildings.push({
      index: this.economy.nextBuildingIndex++,
      kind,
      x: spot.x,
      y: spot.y,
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
      ownerId: this.ownerId,
      garrisonUnitIds: [],
      desiredSwordsmen: isTower ? targetSw : undefined,
      desiredBowmen: isTower ? targetBw : undefined,
    });
  }

  private launchCounterRaid(enemyFighters: import('./Unit').Unit[], minSquad = 5): void {
    // Require enough total fighters, not only non-Bowman garrisoned Swordsmen, so Bowman-heavy garrisons never deadlock raids
    if (enemyFighters.length < minSquad) return;

    const looseIdle = enemyFighters.filter(
      (u) => !u.isGarrisoned() && u.state === UnitState.Idle && u.attackTargetId === null && u.duelPartnerId === null,
    );
    const garrisonSwords = enemyFighters.filter(
      (u) => u.isGarrisoned() && u.kind === UnitKind.Swordsman && u.garrisonBuildingIndex !== null,
    );

    const hostileTargets = this.economy.buildings.filter(
      (b) =>
        b.ownerId !== this.ownerId &&
        b.hp > 0 &&
        b.destructionTimer == null &&
        b.constructionProgress >= 1.0 &&
        this.isHostile(this.ownerId, b.ownerId) &&
        isMilitaryGarrisonBuilding(b.kind),
    );
    if (hostileTargets.length === 0) return;

    const ownMilitary = this.economy.buildings.filter(
      (b) =>
        b.ownerId === this.ownerId &&
        b.hp > 0 &&
        b.destructionTimer == null &&
        b.constructionProgress >= 1.0 &&
        isMilitaryGarrisonBuilding(b.kind),
    );
    if (ownMilitary.length === 0) return;

    // Enforce the exact same TOWER_ASSAULT_RANGE (25 tiles = 2.5× GuardTower radius) used by player/MCP assaults
    const inRangeTargets = hostileTargets.filter((t) =>
      ownMilitary.some((m) => Math.hypot(t.x - m.x, t.y - m.y) <= TOWER_ASSAULT_RANGE),
    );
    if (inRangeTargets.length === 0) return;

    const scoreTarget = (b: typeof hostileTargets[number]): number => {
      const dist = Math.min(...ownMilitary.map((m) => Math.hypot(b.x - m.x, b.y - m.y)));
      const emptyCastleBonus =
        b.kind === BuildingType.Castle && (b.garrisonUnitIds?.length ?? 0) === 0 ? -8 : 0;
      return dist + emptyCastleBonus;
    };
    inRangeTargets.sort((a, b) => scoreTarget(a) - scoreTarget(b));

    // Skip pulling raiders from towers/castles that are currently under active assault
    const aliveUnits = this.unitManager.getAliveUnits();
    const underAttackBuildingIndices = new Set<number>();
    for (const m of ownMilitary) {
      const hasActiveDuelist = aliveUnits.some(
        (u) => u.ownerId === this.ownerId && !u.isGarrisoned() && u.duelBuildingIndex === m.index,
      );
      const hasNearbyHostile = aliveUnits.some(
        (u) =>
          u.ownerId !== this.ownerId &&
          !u.isGarrisoned() &&
          this.isHostile(this.ownerId, u.ownerId) &&
          Math.hypot(u.x - m.x, u.y - m.y) <= TOWER_CONTEST_RADIUS,
      );
      if (hasActiveDuelist || hasNearbyHostile) {
        underAttackBuildingIndices.add(m.index);
      }
    }

    // Pick the highest-priority in-range target that can muster enough raiders strictly within TOWER_ASSAULT_RANGE
    let targetB: typeof hostileTargets[number] | null = null;
    let selectedLoose: import('./Unit').Unit[] = [];
    let eligibleFromGarrison: import('./Unit').Unit[] = [];
    for (const candidate of inRangeTargets) {
      const isEmptyCastle =
        candidate.kind === BuildingType.Castle && (candidate.garrisonUnitIds?.length ?? 0) === 0;
      const minLaunchCount = isEmptyCastle ? 1 : 2;

      const candidateLoose = looseIdle
        .filter((u) => Math.hypot(u.x - candidate.x, u.y - candidate.y) <= TOWER_ASSAULT_RANGE)
        .sort(
          (a, b) =>
            Math.hypot(a.x - candidate.x, a.y - candidate.y) -
            Math.hypot(b.x - candidate.x, b.y - candidate.y),
        )
        .slice(0, 3);
      const neededFromGarrison = Math.max(0, 3 - candidateLoose.length);

      const candidateGarrisonSwords = garrisonSwords
        .filter((gs) => {
          const src = gs.garrisonBuildingIndex !== null ? this.economy.getBuilding(gs.garrisonBuildingIndex) : undefined;
          if (!src || src.hp <= 0 || src.destructionTimer != null || src.constructionProgress < 1.0) return false;
          if (underAttackBuildingIndices.has(src.index)) return false;
          return Math.hypot(src.x - candidate.x, src.y - candidate.y) <= TOWER_ASSAULT_RANGE;
        })
        .sort((a, b) => {
          const srcA = this.economy.getBuilding(a.garrisonBuildingIndex!)!;
          const srcB = this.economy.getBuilding(b.garrisonBuildingIndex!)!;
          return (
            Math.hypot(srcA.x - candidate.x, srcA.y - candidate.y) -
            Math.hypot(srcB.x - candidate.x, srcB.y - candidate.y)
          );
        });

      const simulatedRemainingBySrc = new Map<number, number>();
      const candidateFromGarrison: import('./Unit').Unit[] = [];
      for (const gs of candidateGarrisonSwords) {
        if (candidateFromGarrison.length >= neededFromGarrison) break;
        const src = this.economy.getBuilding(gs.garrisonBuildingIndex!)!;
        const rem = simulatedRemainingBySrc.get(src.index) ?? (src.garrisonUnitIds?.length ?? 0);
        if (rem <= 1) continue;
        simulatedRemainingBySrc.set(src.index, rem - 1);
        candidateFromGarrison.push(gs);
      }

      if (candidateLoose.length + candidateFromGarrison.length >= minLaunchCount) {
        targetB = candidate;
        selectedLoose = candidateLoose;
        eligibleFromGarrison = candidateFromGarrison;
        break;
      }
    }
    if (!targetB) return;

    const raiders: import('./Unit').Unit[] = [...selectedLoose];
    for (const gs of eligibleFromGarrison) {
      const src = gs.garrisonBuildingIndex !== null ? this.economy.getBuilding(gs.garrisonBuildingIndex) : undefined;
      if (!src || (src.garrisonUnitIds?.length ?? 0) <= 1) continue;
      this.economy.ungarrisonUnit(src.index, gs.id);
      gs.ungarrison();
      const drop = resolveDoorwayDropTile(
        this.map,
        src.x,
        src.y,
        false,
        getBuildingFootprintRadius(src.kind),
      );
      gs.x = drop.x;
      gs.y = drop.y;
      gs.homeBuildingIndex = src.index;
      raiders.push(gs);
    }
    if (raiders.length === 0) return;

    const slots = findBuildingPerimeterTiles(
      this.map,
      targetB.x,
      targetB.y,
      raiders.length,
      raiders[0].x,
      raiders[0].y,
    );
    for (let i = 0; i < raiders.length; i++) {
      const raider = raiders[i];
      const slot = slots[i % slots.length];
      raider.stance = UnitStance.Aggressive;
      raider.assaultTargetBuildingIndex = targetB.index;
      if (targetB.kind === BuildingType.Castle) {
        raider.attackBuildingIndex = targetB.index;
      }
      const moved = this.unitManager.moveUnitTo(raider.id, slot.x, slot.y, this.map);
      if (!moved && Math.hypot(raider.x - targetB.x, raider.y - targetB.y) > DUEL_ENGAGE_DIST) {
        raider.assaultTargetBuildingIndex = null;
        raider.attackBuildingIndex = null;
      }
    }

    const lead = raiders[0];
    this.raidEvents.push({
      count: raiders.length,
      fromX: lead.x,
      fromY: lead.y,
      targetX: slots[0].x,
      targetY: slots[0].y,
    });
  }

  private dispatchDefenders(
    enemyBuildings: Array<{ x: number; y: number }>,
    enemyFighters: import('./Unit').Unit[],
    playerUnits: import('./Unit').Unit[],
  ): void {
    // Find closest intruding player unit to any enemy building
    let intruder: import('./Unit').Unit | null = null;
    let closestDist = EnemyAI.ALERT_RADIUS;

    for (const p of playerUnits) {
      for (const b of enemyBuildings) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < closestDist) {
          closestDist = d;
          intruder = p;
        }
      }
    }

    if (!intruder) return;

    for (const defender of enemyFighters) {
      if (defender.attackTargetId !== null) continue;
      if (defender.state === UnitState.Moving) continue;
      if (Math.hypot(defender.x - intruder.x, defender.y - intruder.y) > TOWER_ASSAULT_RANGE) continue;
      defender.stance = UnitStance.Aggressive;
      this.unitManager.moveUnitTo(
        defender.id,
        Math.round(intruder.x),
        Math.round(intruder.y),
        this.map,
      );
    }
  }
}
