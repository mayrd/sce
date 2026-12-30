/**
 * S4WN Babylon.js/TypeScript - Unit Manager
 *
 * Manages all units: spawning, movement, state updates, death.
 * Fully migrated from engine/src/units.rs
 */

import { BASE_UNIT_TILES_PER_TICK, Unit, isCombatImmuneSpecialist } from './Unit';
import { Terrain, UnitKind, UnitState, UnitStance } from './types';
import { Map as GameMap } from './Map';
import { Pathfinder, Path, isTerritoryBoundUnit } from './Pathfinder';
import { computeSoldierHitDamage } from './SoldierRanks';
import { findBuildingPerimeterTiles, getBuildingSiegeRange } from './BuildingSiege';

export class UnitManager {
  units: Unit[] = [];
  nextUnitId: number = 1;
  private deathCount: number = 0;
  private combatCount: number = 0;

  spawnUnit(kind: UnitKind, x: number, y: number): Unit {
    const unit = new Unit(this.nextUnitId++, kind, x, y);
    this.units.push(unit);
    return unit;
  }

  getUnit(id: number): Unit | undefined {
    return this.units.find(u => u.id === id);
  }

  getAliveUnits(): Unit[] {
    return this.units.filter(u => u.isAlive());
  }

  getUnitsInRect(x1: number, y1: number, x2: number, y2: number): Unit[] {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    return this.units.filter(u =>
      u.isAlive() &&
      u.x >= minX && u.x <= maxX &&
      u.y >= minY && u.y <= maxY
    );
  }

  getUnitSummary(): Array<{ id: number; kind: number; x: number; y: number; hp: number; maxHp: number; state: number; stance: number; carriedTool: number }> {
    return this.units.filter(u => u.isAlive()).map(u => ({
      id: u.id,
      kind: u.kind as number,
      x: Math.floor(u.x),
      y: Math.floor(u.y),
      hp: u.hp,
      maxHp: u.getMaxHp(),
      state: u.state as number,
      stance: u.stance as number,
      carriedTool: 0,
    }));
  }

  getUnitDetail(id: number): {
    id: number; kind: number; x: number; y: number;
    hp: number; maxHp: number; state: number; stance: number;
    dyingProgress: number | null; assignedBuilding: number | null;
    target: number | null; carriedTool: number;
  } | undefined {
    const unit = this.getUnit(id);
    if (!unit) return undefined;
    return {
      id: unit.id,
      kind: unit.kind as number,
      x: Math.floor(unit.x),
      y: Math.floor(unit.y),
      hp: unit.hp,
      maxHp: unit.getMaxHp(),
      state: unit.state as number,
      stance: unit.stance as number,
      dyingProgress: unit.dyingTimer !== null ? 1 - unit.dyingTimer : null,
      assignedBuilding: unit.assignedBuilding,
      target: unit.attackTargetId,
      carriedTool: 0,
    };
  }

  getMorale(id: number): { moraleBonus: number; moralePercent: number } | undefined {
    const unit = this.getUnit(id);
    if (!unit) return undefined;
    // Simplified morale: based on rank
    const moraleBonus = unit.rank * 10;
    const moralePercent = 100 + moraleBonus;
    return { moraleBonus, moralePercent };
  }

  // ── Commands ─────────────────────────────────────────────────────

  private resolveUnitStartTile(
    map: GameMap,
    unit: Unit,
    requiredTerritory?: number,
  ): { x: number; y: number } {
    const rx = Math.round(unit.x);
    const ry = Math.round(unit.y);
    if (
      Pathfinder.isPassableFor(map, rx, ry, unit.kind, false, requiredTerritory) ||
      (map.isBlockedByBuilding(rx, ry) &&
        (requiredTerritory === undefined || map.get(rx, ry)?.territory === requiredTerritory))
    ) {
      return { x: rx, y: ry };
    }
    return { x: Math.floor(unit.x), y: Math.floor(unit.y) };
  }

  private getTerritoryOwnerForUnit(unit: Unit): number | undefined {
    return !unit.isRetreatingHome && isTerritoryBoundUnit(unit.kind) && unit.ownerId > 0
      ? unit.ownerId
      : undefined;
  }

  moveUnitTo(unitId: number, x: number, y: number, map: GameMap): boolean {
    const unit = this.getUnit(unitId);
    if (!unit || !unit.isAlive()) return false;

    const territoryOwner = this.getTerritoryOwnerForUnit(unit);
    const requiredTerritory =
      territoryOwner !== undefined &&
      Pathfinder.hasTerritoryForOwner(map, territoryOwner, { x: unit.x, y: unit.y }, { x, y })
        ? territoryOwner
        : undefined;
    const path = Pathfinder.findPathForUnit(
      map,
      this.resolveUnitStartTile(map, unit, requiredTerritory),
      { x, y },
      unit.kind,
      false,
      territoryOwner,
    );
    if (!path) return false;

    unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y, map));
    unit.state = UnitState.Moving;
    unit.targetX = x;
    unit.targetY = y;
    return true;
  }

  moveUnitsTo(unitIds: number[], x: number, y: number, map: GameMap): number {
    let moved = 0;
    for (const id of unitIds) {
      const u = this.getUnit(id);
      if (u) {
        u.garrisonTargetBuildingIndex = null;
        u.attackBuildingIndex = null;
      }
      if (this.moveUnitTo(id, x, y, map)) moved++;
    }
    return moved;
  }

  setUnitStance(unitId: number, stance: UnitStance): boolean {
    const unit = this.getUnit(unitId);
    if (!unit) return false;
    unit.stance = stance;
    return true;
  }

  setUnitsStance(unitIds: number[], stance: UnitStance): number {
    let set = 0;
    for (const id of unitIds) {
      if (this.setUnitStance(id, stance)) set++;
    }
    return set;
  }

  /** Order selected fighting units to patrol back and forth between their current tile and (toX, toY). */
  patrolUnits(unitIds: number[], toX: number, toY: number, map: GameMap): number {
    let ordered = 0;
    for (const id of unitIds) {
      const unit = this.getUnit(id);
      if (!unit || !unit.isAlive() || !unit.canFight()) continue;
      unit.patrolRoute = {
        fromX: unit.x,
        fromY: unit.y,
        toX,
        toY,
        headingToEnd: true,
      };
      unit.attackMoveTarget = null;
      unit.attackTargetId = null;
      unit.attackBuildingIndex = null;
      unit.garrisonTargetBuildingIndex = null;
      if (unit.stance === UnitStance.Passive) {
        unit.stance = UnitStance.Aggressive;
      }
      if (this.moveUnitTo(unit.id, toX, toY, map)) {
        ordered++;
      }
    }
    return ordered;
  }

  /** Order selected fighting units to attack-move to (toX, toY), engaging enemies en route. */
  attackMoveUnits(unitIds: number[], toX: number, toY: number, map: GameMap): number {
    let ordered = 0;
    for (const id of unitIds) {
      const unit = this.getUnit(id);
      if (!unit || !unit.isAlive() || !unit.canFight()) continue;
      unit.attackMoveTarget = { x: toX, y: toY };
      unit.patrolRoute = null;
      unit.attackTargetId = null;
      unit.attackBuildingIndex = null;
      unit.garrisonTargetBuildingIndex = null;
      if (unit.stance === UnitStance.Passive) {
        unit.stance = UnitStance.Aggressive;
      }
      if (this.moveUnitTo(unit.id, toX, toY, map)) {
        ordered++;
      }
    }
    return ordered;
  }

  /** Order fighting units to march around and besiege a specific hostile building. */
  attackBuildingUnits(
    unitIds: number[],
    buildingIndex: number,
    bx: number,
    by: number,
    map: GameMap,
  ): number {
    const fighters = unitIds
      .map((id) => this.getUnit(id))
      .filter((u): u is Unit => Boolean(u && u.isAlive() && u.canFight() && !u.isGarrisoned()));
    if (fighters.length === 0) return 0;

    let sumX = 0;
    let sumY = 0;
    for (const u of fighters) {
      sumX += u.x;
      sumY += u.y;
    }
    const avgX = sumX / fighters.length;
    const avgY = sumY / fighters.length;
    const slots = findBuildingPerimeterTiles(map, bx, by, fighters.length, avgX, avgY);

    let ordered = 0;
    for (let i = 0; i < fighters.length; i++) {
      const unit = fighters[i];
      const slot = slots[i];
      unit.attackBuildingIndex = buildingIndex;
      unit.attackMoveTarget = { x: slot.x, y: slot.y };
      unit.patrolRoute = null;
      unit.attackTargetId = null;
      unit.garrisonTargetBuildingIndex = null;
      unit.garrisonCooldownTicks = 30;
      unit.stance = UnitStance.Aggressive;

      if (Math.hypot(unit.x - bx, unit.y - by) <= getBuildingSiegeRange(unit)) {
        unit.path = null;
        unit.state = UnitState.Fighting;
        ordered++;
      } else if (this.moveUnitTo(unit.id, slot.x, slot.y, map)) {
        ordered++;
      }
    }
    return ordered;
  }

  /** Immediately halt selected units and cancel patrol, attack-move, movement, and attack targets. */
  stopUnits(unitIds: number[]): number {
    let stopped = 0;
    for (const id of unitIds) {
      const unit = this.getUnit(id);
      if (!unit || !unit.isAlive()) continue;
      unit.path = null;
      unit.targetX = null;
      unit.targetY = null;
      unit.attackTargetId = null;
      unit.attackBuildingIndex = null;
      unit.patrolRoute = null;
      unit.attackMoveTarget = null;
      unit.garrisonTargetBuildingIndex = null;
      unit.projectileTargetX = null;
      unit.projectileTargetY = null;
      unit.state = UnitState.Idle;
      stopped++;
    }
    return stopped;
  }

  /** Advance patrol waypoints and resume attack-move marches after combat ends. */
  tickTacticalOrders(map: GameMap): void {
    for (const unit of this.units) {
      if (!unit.isAlive() || !unit.canFight()) continue;
      if (unit.attackTargetId !== null || unit.state === UnitState.Fighting) continue;
      if (unit.state === UnitState.Moving && unit.path !== null) continue;

      if (unit.patrolRoute) {
        const r = unit.patrolRoute;
        const curGoalX = r.headingToEnd ? r.toX : r.fromX;
        const curGoalY = r.headingToEnd ? r.toY : r.fromY;
        const dist = Math.hypot(unit.x - curGoalX, unit.y - curGoalY);
        if (dist <= 1.6) {
          r.headingToEnd = !r.headingToEnd;
        }
        const nextX = r.headingToEnd ? r.toX : r.fromX;
        const nextY = r.headingToEnd ? r.toY : r.fromY;
        this.moveUnitTo(unit.id, nextX, nextY, map);
      } else if (unit.attackMoveTarget) {
        const t = unit.attackMoveTarget;
        const dist = Math.hypot(unit.x - t.x, unit.y - t.y);
        if (dist <= 1.6) {
          unit.attackMoveTarget = null;
        } else {
          this.moveUnitTo(unit.id, t.x, t.y, map);
        }
      }
    }
  }

  attackUnit(attackerId: number, targetId: number): boolean {
    const attacker = this.getUnit(attackerId);
    const target = this.getUnit(targetId);
    if (
      !attacker ||
      !target ||
      !attacker.canFight() ||
      !target.isAlive() ||
      isCombatImmuneSpecialist(target.kind)
    ) {
      return false;
    }

    attacker.attackTargetId = targetId;
    attacker.state = UnitState.Fighting;
    return true;
  }

  // ── Tick ─────────────────────────────────────────────────────────

  tick(
    map: GameMap,
    speedMultiplierAt?: (x: number, y: number) => number,
    courageResolver?: (ownerId: number) => number,
  ): void {
    this.tickUnits(map, null, speedMultiplierAt, courageResolver);
    this.tickTacticalOrders(map);
  }

  /**
   * Tick units with view culling — only update units within view radius.
   * Off-screen units are skipped (they pause in place).
   * Every 30th tick, a full pass runs (handled by GameLoop).
   */
  tickCulled(
    map: GameMap,
    culler: { isWithinView(x: number, y: number): boolean },
    speedMultiplierAt?: (x: number, y: number) => number,
    courageResolver?: (ownerId: number) => number,
  ): void {
    this.tickUnits(map, culler, speedMultiplierAt, courageResolver);
    this.tickTacticalOrders(map);
  }

  private tickUnits(
    map: GameMap,
    culler: { isWithinView(x: number, y: number): boolean } | null,
    speedMultiplierAt?: (x: number, y: number) => number,
    courageResolver?: (ownerId: number) => number,
  ): void {
    this.deathCount = 0;
    this.combatCount = 0;

    for (const unit of this.units) {
      // Defensive rescue: even off-screen under tickCulled, rescue any living fighting unit
      // stranded on impassable non-building terrain (e.g. legacy lake drop) to nearest passable tile in r=1..2.
      if (
        unit.isAlive() &&
        unit.canFight() &&
        !unit.isGarrisoned() &&
        !unit.isInsideBuilding &&
        typeof map?.isBlockedByBuilding === 'function'
      ) {
        const ux = Math.round(unit.x);
        const uy = Math.round(unit.y);
        if (
          !Pathfinder.isPassableFor(map, ux, uy, unit.kind) &&
          !map.isBlockedByBuilding(ux, uy)
        ) {
          let bestTile: { x: number; y: number } | null = null;
          let bestDist = Infinity;
          for (let r = 1; r <= 2 && !bestTile; r++) {
            for (let dy = -r; dy <= r; dy++) {
              for (let dx = -r; dx <= r; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                const nx = ux + dx;
                const ny = uy + dy;
                if (!Pathfinder.isPassableFor(map, nx, ny, unit.kind)) continue;
                const d = Math.hypot(nx - unit.x, ny - unit.y);
                if (d < bestDist) {
                  bestDist = d;
                  bestTile = { x: nx, y: ny };
                }
              }
            }
          }
          if (bestTile) {
            unit.x = bestTile.x;
            unit.y = bestTile.y;
            unit.path = null;
            if (unit.state === UnitState.Moving) {
              unit.state = UnitState.Idle;
            }
          }
        }
      }

      // Skip off-screen idle units when culling (marching tower guards, attacking armies, surveying geologists & active economy/construction units keep moving)
      if (
        culler &&
        !unit.isRetreatingHome &&
        unit.garrisonTargetBuildingIndex === null &&
        unit.assaultTargetBuildingIndex === null &&
        unit.duelPartnerId === null &&
        unit.duelBuildingIndex === null &&
        unit.attackTargetId === null &&
        unit.attackBuildingIndex === null &&
        unit.attackMoveTarget === null &&
        unit.constructionRole === null &&
        unit.recruitBarracksIndex === null &&
        unit.logisticsTargetItemId === null &&
        unit.logisticsTargetBuildingIndex === null &&
        unit.carrying === null &&
        !(unit.assignedBuilding !== null && (unit.path !== null || unit.workPhase === 'idle')) &&
        !(unit.path !== null && map.get(Math.floor(unit.x), Math.floor(unit.y))?.terrain === Terrain.Mountain) &&
        !(
          unit.kind === UnitKind.Geologist &&
          (unit.path !== null ||
            unit.state === UnitState.Working ||
            (unit.specialistMission !== null && unit.specialistMission !== 'idle_in_castle'))
        ) &&
        !(
          unit.kind === UnitKind.Scout &&
          unit.specialistMission !== null &&
          unit.specialistMission !== 'idle_in_castle'
        ) &&
        !culler.isWithinView(Math.floor(unit.x), Math.floor(unit.y))
      ) {
        continue;
      }

      // Handle dying animation. Note: isAlive() is false while dyingTimer !== null,
      // so this must run BEFORE the isAlive() bail-out below, otherwise the
      // countdown (and death registration) would never run.
      if (unit.dyingTimer !== null) {
        const wasAboveZero = unit.dyingTimer > 0;
        unit.dyingTimer -= 0.1;
        if (wasAboveZero && unit.dyingTimer <= 0) {
          this.deathCount++;
        }
        continue;
      }

      if (!unit.isAlive()) continue;

      // Advance pickup/put-down crouch timer; hold walking cleanly while settler bends down & lifts/sets ware
      if (unit.actionCueTimer > 0) {
        unit.actionCueTimer--;
        if (unit.actionCueTimer <= 0) {
          unit.clearActionCue();
        }
        // Keep attack cooldown ticking below, skip walking step while crouched
      } else if (!unit.isGarrisoned() && unit.path && !unit.path.isEmpty()) {
        // Handle movement (boosted +25% on Stone Roads, +10% on worn footpaths; garrisoned units hold post)
        // Carry leftover step budget smoothly across corners so settlers glide without tile-boundary micro-stutters.
        const roadMult = speedMultiplierAt ? speedMultiplierAt(unit.x, unit.y) : 1.0;
        let remaining = unit.getSpeed() * BASE_UNIT_TILES_PER_TICK * roadMult;
        let tiles = unit.path.getTiles();
        let consumed = false;

        if (typeof map?.isBlockedByBuilding === 'function' && tiles.length > 0) {
          const lookahead = Math.min(6, tiles.length);
          let obstructed = false;
          for (let k = 0; k < lookahead; k++) {
            const wp = tiles[k];
            if (map.isBlockedByBuilding(wp.x, wp.y)) {
              obstructed = true;
              break;
            }
            if (
              k === 0 &&
              !map.isBlockedByBuilding(unit.x, unit.y) &&
              !Pathfinder.hasBuildingClearLine(map, unit.x, unit.y, wp.x, wp.y)
            ) {
              const doorwayEgress =
                Pathfinder.isInsideBuildingMargin(map, unit.x, unit.y) &&
                !map.isBlockedByBuilding(wp.x, wp.y) &&
                Math.hypot(wp.x - unit.x, wp.y - unit.y) <= 1.55;
              if (!doorwayEgress) {
                obstructed = true;
                break;
              }
            }
            if (
              k > 0 &&
              !Pathfinder.hasBuildingClearLine(map, tiles[k - 1].x, tiles[k - 1].y, wp.x, wp.y)
            ) {
              obstructed = true;
              break;
            }
          }
          if (obstructed) {
            const goal = tiles[tiles.length - 1];
            const allowMountain =
              unit.kind === UnitKind.Geologist ||
              Pathfinder.isMountainTile(map, unit.x, unit.y) ||
              Pathfinder.isMountainTile(map, goal.x, goal.y);
            const territoryOwner = this.getTerritoryOwnerForUnit(unit);
            const requiredTerritory =
              territoryOwner !== undefined &&
              Pathfinder.hasTerritoryForOwner(map, territoryOwner, { x: unit.x, y: unit.y }, goal)
                ? territoryOwner
                : undefined;
            let detourStart = { x: Math.round(unit.x), y: Math.round(unit.y) };
            if (
              !Pathfinder.isPassableFor(
                map,
                detourStart.x,
                detourStart.y,
                unit.kind,
                allowMountain,
                requiredTerritory,
              )
            ) {
              let bestDist = Infinity;
              for (let radius = 1; radius <= 2; radius++) {
                let foundInRing = false;
                for (let dy = -radius; dy <= radius; dy++) {
                  for (let dx = -radius; dx <= radius; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
                    const nx = detourStart.x + dx;
                    const ny = detourStart.y + dy;
                    if (
                      !Pathfinder.isPassableFor(
                        map,
                        nx,
                        ny,
                        unit.kind,
                        allowMountain,
                        requiredTerritory,
                      )
                    ) {
                      continue;
                    }
                    const d = Math.hypot(nx - unit.x, ny - unit.y);
                    if (d < bestDist) {
                      bestDist = d;
                      detourStart = { x: nx, y: ny };
                      foundInRing = true;
                    }
                  }
                }
                if (foundInRing) break;
              }
            }
            const detour = Pathfinder.findPathForUnit(
              map,
              detourStart,
              goal,
              unit.kind,
              allowMountain,
              territoryOwner,
            );
            tiles = detour ? Pathfinder.trimStart(detour, unit.x, unit.y, map).getTiles() : [];
            consumed = true;
          }
        }

        while (remaining > 1e-6 && tiles.length > 0) {
          const nextTile = tiles[0];
          const dx = nextTile.x - unit.x;
          const dy = nextTile.y - unit.y;
          const dist = Math.hypot(dx, dy);

          if (dist <= remaining) {
            unit.x = nextTile.x;
            unit.y = nextTile.y;
            remaining -= dist;
            tiles = tiles.slice(1);
            consumed = true;
          } else {
            unit.x += (dx / dist) * remaining;
            unit.y += (dy / dist) * remaining;
            remaining = 0;
          }
        }

        if (consumed) {
          if (tiles.length === 0) {
            unit.path = null;
            unit.isRetreatingHome = false;
            unit.state = UnitState.Idle;
          } else {
            unit.path = new Path(tiles);
          }
        }
      }

      // Handle attack cooldown
      if (unit.attackCooldown > 0) {
        unit.attackCooldown--;
      }

      // Handle combat
      if (unit.attackTargetId !== null) {
        const target = this.getUnit(unit.attackTargetId);
        if (!target || !target.isAlive() || isCombatImmuneSpecialist(target.kind)) {
          unit.attackTargetId = null;
          unit.projectileTargetX = null;
          unit.projectileTargetY = null;
          unit.state = UnitState.Idle;
          continue;
        }

        const dist = Math.sqrt(
          (unit.x - target.x) ** 2 + (unit.y - target.y) ** 2
        );

        if (dist <= unit.getAttackRange()) {
          unit.path = null;
          unit.state = UnitState.Fighting;
          if (unit.attackCooldown <= 0) {
            const hit = computeSoldierHitDamage(
              unit,
              target,
              this.combatCount * 37 + unit.id * 19 + target.id * 11,
              1.0,
              courageResolver ? courageResolver(unit.ownerId) : 0,
              courageResolver ? courageResolver(target.ownerId) : 0,
            );
            const died = target.takeDamage(hit.damage);
            unit.attackCooldown = unit.getAttackInterval();
            this.combatCount++;
            if (died) {
              unit.addExperience(25);
              if (unit.duelPartnerId === target.id) {
                const heal = unit.getDuelVictoryHeal();
                if (heal > 0) {
                  unit.hp = Math.min(unit.getMaxHp(), unit.hp + heal);
                }
                unit.duelPartnerId = null;
              }
            }
          }
        } else if (!unit.isGarrisoned()) {
          // Move towards target without resetting the path every tick
          const targetTileX = Math.floor(target.x);
          const targetTileY = Math.floor(target.y);
          const curGoal = unit.path?.goal();
          const needsRepath =
            !unit.path ||
            unit.path.isEmpty() ||
            !curGoal ||
            Math.hypot(curGoal.x - targetTileX, curGoal.y - targetTileY) > 1.5;
          if (needsRepath) {
            const { x: startX, y: startY } = this.resolveUnitStartTile(map, unit);
            let path: Path | undefined;
            if (startX === targetTileX && startY === targetTileY) {
              path = Path.new([{ x: target.x, y: target.y }]);
            } else {
              path = Pathfinder.findPathForUnit(
                map,
                { x: startX, y: startY },
                { x: targetTileX, y: targetTileY },
                unit.kind,
              );
              if (!path && typeof map?.isBlockedByBuilding === 'function') {
                const maxAdjDist = Math.max(1.45, unit.getAttackRange());
                let bestPath: Path | undefined;
                let bestDist = Infinity;
                for (let dy = -1; dy <= 1; dy++) {
                  for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    const nx = targetTileX + dx;
                    const ny = targetTileY + dy;
                    if (!Pathfinder.isPassableFor(map, nx, ny, unit.kind)) continue;
                    if (Math.hypot(nx - target.x, ny - target.y) > maxAdjDist) continue;
                    const adjPath = Pathfinder.findPathForUnit(
                      map,
                      { x: startX, y: startY },
                      { x: nx, y: ny },
                      unit.kind,
                    );
                    if (!adjPath) continue;
                    const d = Math.hypot(nx - unit.x, ny - unit.y);
                    if (d < bestDist) {
                      bestDist = d;
                      bestPath = adjPath;
                    }
                  }
                }
                path = bestPath;
              }
            }
            if (path) {
              unit.moveAlong(Pathfinder.trimStart(path, unit.x, unit.y, map));
            }
          }
          if (unit.path && !unit.path.isEmpty()) {
            unit.state = UnitState.Moving;
          } else {
            // Target is genuinely unreachable — clear deadlocked chase/duel pairing instead of spinning Moving with pathLen=0
            unit.attackTargetId = null;
            if (unit.duelPartnerId === target.id) {
              unit.duelPartnerId = null;
              if (target.duelPartnerId === unit.id) {
                target.duelPartnerId = null;
              }
              if (target.attackTargetId === unit.id) {
                target.attackTargetId = null;
                target.state = UnitState.Idle;
              }
            }
            unit.state = UnitState.Idle;
          }
        }
      }
    }
  }

  getRecentDeathCount(): number {
    return this.deathCount;
  }

  getRecentCombatCount(): number {
    return this.combatCount;
  }

  // ── Garrison Logic ──────────────────────────────────────────────

  /** Get all garrisoned units across all buildings */
  getGarrisonedUnits(): Array<{ unitId: number; buildingIndex: number }> {
    const result: Array<{ unitId: number; buildingIndex: number }> = [];
    for (const unit of this.units) {
      if (unit.isGarrisoned() && unit.isAlive()) {
        result.push({ unitId: unit.id, buildingIndex: unit.garrisonBuildingIndex! });
      }
    }
    return result;
  }

  /** Garrison a unit inside a building */
  garrisonUnit(unitId: number, buildingIndex: number): boolean {
    const unit = this.getUnit(unitId);
    if (!unit || !unit.isAlive()) return false;
    if (!unit.canFight()) return false; // Only military units can garrison
    unit.garrison(buildingIndex);
    return true;
  }

  /** Force a unit out of its garrison (e.g., building destroyed) */
  ungarrisonUnit(unitId: number): void {
    const unit = this.getUnit(unitId);
    if (unit) {
      unit.ungarrison();
    }
  }

  /** Tick garrisoned units: prune dead/stale refs and let non-hybrid defenders target hostile intruders. */
  tickGarrisons(
    economy: import('./Economy').Economy,
    isHostile: (ownerA: number, ownerB: number) => boolean = (a, b) => a === 0 || b === 0 || a !== b,
  ): void {
    // Keep building.garrisonUnitIds synchronized with living garrisoned units
    for (const b of economy.buildings) {
      if (!b.garrisonUnitIds || b.garrisonUnitIds.length === 0) continue;
      b.garrisonUnitIds = b.garrisonUnitIds.filter((uid) => {
        const u = this.getUnit(uid);
        return Boolean(u && u.isAlive() && u.garrisonBuildingIndex === b.index);
      });
    }

    const searchRadius = 6;
    const garrisoned = this.getGarrisonedUnits();
    for (const { unitId, buildingIndex } of garrisoned) {
      const unit = this.getUnit(unitId);
      const building = economy.getBuilding(buildingIndex);
      if (!unit || !building || !unit.isAlive()) continue;

      // If building is destroyed, force unit out and clean building garrison list
      if (building.destructionTimer !== null || building.hp <= 0) {
        economy.ungarrisonUnit(buildingIndex, unitId);
        this.ungarrisonUnit(unitId);
        continue;
      }

      // Swordsmen & Bowmen inside towers/castles are governed by TowerWarfare (1:1 duels + archer volleys)
      if (unit.kind === UnitKind.Swordsman || unit.kind === UnitKind.Bowman) {
        continue;
      }

      // Clear stale, friendly, garrisoned, or out-of-range targets
      if (unit.attackTargetId !== null) {
        const cur = this.getUnit(unit.attackTargetId);
        const curDist = cur ? Math.hypot(building.x - cur.x, building.y - cur.y) : Infinity;
        if (
          !cur ||
          !cur.isAlive() ||
          cur.isGarrisoned() ||
          isCombatImmuneSpecialist(cur.kind) ||
          !isHostile(unit.ownerId, cur.ownerId) ||
          curDist > searchRadius
        ) {
          unit.attackTargetId = null;
          unit.projectileTargetX = null;
          unit.projectileTargetY = null;
          unit.state = UnitState.Idle;
        } else {
          continue;
        }
      }

      // Find hostile, non-garrisoned enemies within defensive tower/castle perimeter
      for (const other of this.getAliveUnits()) {
        if (other.id === unit.id) continue;
        if (!other.canFight()) continue;
        if (other.isGarrisoned()) continue;
        if (!isHostile(unit.ownerId, other.ownerId)) continue;

        const dist = Math.sqrt(
          (building.x - other.x) ** 2 + (building.y - other.y) ** 2
        );

        if (dist <= searchRadius) {
          this.attackUnit(unit.id, other.id);
          break;
        }
      }
    }
  }
}
