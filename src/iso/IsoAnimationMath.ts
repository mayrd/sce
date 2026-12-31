/**
 * S4WN — Pure Isometric Unit & Production Animation Kinematics
 *
 * Strictly zero PixiJS/DOM dependencies so all interpolation, continuous turning,
 * crouch pickup/put-down choreography, profession job cycles, footfall timing,
 * workshop production gating, foliage physics, and classic Settlers IV idle
 * vignettes are 100% Jest-testable.
 */

import type { SpriteBuildingNation } from '../app/AssetManifest';
import { BuildingType, ResourceType } from '../economy/types';
import { getBuildingFootprintRadius, type BuildingHealthStatus } from '../game/BuildCapabilities';
import type { BuildingData } from '../game/Economy';
import type { UnitActionCue } from '../game/Unit';
import { UnitKind, UnitState } from '../game/types';
import {
  getBuildingAnimSpec,
  type ChimneySmokeStyle,
  type FireEmitterKind,
  type RanchAnimalSpecies,
  type RanchPaddockSpec,
} from './BuildingAnimationSpecs';
import {
  CanonicalWalkDir,
  IsoFacing8,
  headingToIsoFacing8,
  resolveWalkDir8,
  velocityToIsoFacing,
} from './IsoProjection';
import {
  CARRY_HAND_OFFSETS_8,
  CROUCH_FRAME_COUNT,
  IDLE_FRAME_COUNT,
  IDLE_QUIRK_DURATIONS,
  SETTLER_IDLE_QUIRKS,
  SettlerIdleVariant,
  SettlerSpriteRole,
  WALK_DIRECTIONS_CANONICAL,
  WALK_FRAME_COUNT,
  WORK_FRAME_COUNT,
  getSettlerRoleSpec,
  resolveSettlerRole,
} from './SettlerAnimationSpecs';
import {
  V4_CARRY_HAND_OFFSETS,
  V4_DEATH_FRAME_COUNT,
  V4_IDLE_FRAME_COUNT,
  V4_WORK_FRAME_COUNT,
} from './V4AssetRegistry';

export {
  CARRY_HAND_OFFSETS_8,
  SETTLER_IDLE_QUIRKS,
  WALK_DIRECTIONS_CANONICAL,
  getSettlerRoleSpec,
  resolveSettlerRole,
  WALK_FRAME_COUNT,
  IDLE_FRAME_COUNT,
  CROUCH_FRAME_COUNT,
  WORK_FRAME_COUNT,
  V4_WORK_FRAME_COUNT,
  V4_IDLE_FRAME_COUNT,
  V4_DEATH_FRAME_COUNT,
};
export type {
  CanonicalWalkDir,
  IsoFacing8,
  RanchAnimalSpecies,
  RanchPaddockSpec,
  SettlerIdleVariant,
  SettlerSpriteRole,
};

/** Calm animation clock multiplier at 1× speed so visual loops match the relaxed 2.5 Hz simulation pace. */
export const BASE_ANIM_PACE = 0.6;

/** World-space scale constants keeping settlers, wares, and wildlife proportioned to buildings. */
export const UNIT_WORLD_SCALE = 0.56;
export const CARRIED_WARE_SCALE = 0.62;
export const GROUND_WARE_SCALE = 0.72;
export const WILDLIFE_GRAZER_SCALE = 0.54;
export const WILDLIFE_BUTTERFLY_SCALE = 0.38;
export const WILDLIFE_BIRD_SCALE = 0.52;

const GROUND_WARE_COL_OFFSETS = [0, -7, 7] as const;
/** Logical sprite height (18px) × anchor delta (0.7 - 0.5 = 0.2) × GROUND_WARE_SCALE. */
export const GROUND_WARE_VISUAL_CENTER_DY = -0.2 * 18 * GROUND_WARE_SCALE;

/** Deterministic pixel offset of the `stackIdx`-th ground ware on a tile (center-first, 2 rows of 3). */
export function getGroundWareSlotOffset(stackIdx: number): { ox: number; oy: number } {
  const clamped = Math.max(0, Math.min(5, Math.floor(stackIdx)));
  const col = clamped % 3;
  const row = Math.floor(clamped / 3);
  return {
    ox: GROUND_WARE_COL_OFFSETS[col],
    oy: 3 - row * 5.5,
  };
}

export interface WareAnchorBuilding {
  x: number;
  y: number;
  hp: number;
  kind?: BuildingType;
  constructionProgress?: number;
}

/**
 * Visually tuck integer-tile ground output crates snugly beside the front courtyard
 * of an adjacent completed building while leaving logical coordinates untouched.
 * Rear tiles (`dx < 0 || dy < 0`) and fractional coordinates (e.g. `inputPile`)
 * are never shifted so wares are never hidden behind roofs or double-tucked.
 */
export function resolveGroundWareRenderTile(
  itemX: number,
  itemY: number,
  buildings: ReadonlyArray<WareAnchorBuilding>,
): { x: number; y: number } {
  const rx = Math.round(itemX);
  const ry = Math.round(itemY);
  if (Math.abs(itemX - rx) > 0.01 || Math.abs(itemY - ry) > 0.01) {
    return { x: itemX, y: itemY };
  }

  let bestRank = Infinity;
  let bestSum = Infinity;
  let bestBx = Infinity;
  let bestPos: { x: number; y: number } | null = null;

  for (const b of buildings) {
    if (b.hp <= 0 || (b.constructionProgress ?? 1) < 1.0) continue;
    const dx = rx - Math.round(b.x);
    const dy = ry - Math.round(b.y);
    if (dx < 0 || dy < 0 || (dx === 0 && dy === 0)) continue;

    const radius = b.kind !== undefined ? getBuildingFootprintRadius(b.kind) : 0;
    let rank = -1;
    let ox = 0;
    let oy = 0;

    if (radius === 0) {
      if (dx === 1 && dy === 0) {
        rank = 0;
        ox = 0.68;
        oy = 0.06;
      } else if (dx === 0 && dy === 1) {
        rank = 1;
        ox = 0.06;
        oy = 0.68;
      } else if (dx === 1 && dy === 1) {
        rank = 2;
        ox = 0.68;
        oy = 0.68;
      }
    } else {
      if (dx === 2 && dy === 0) {
        rank = 3;
        ox = 1.56;
        oy = 0.06;
      } else if (dx === 0 && dy === 2) {
        rank = 4;
        ox = 0.06;
        oy = 1.56;
      } else if (dx === 2 && dy === 1) {
        rank = 5;
        ox = 1.56;
        oy = 0.72;
      } else if (dx === 1 && dy === 2) {
        rank = 6;
        ox = 0.72;
        oy = 1.56;
      }
    }

    if (rank < 0) continue;
    const bSum = b.x + b.y;
    if (
      rank < bestRank ||
      (rank === bestRank && (bSum < bestSum || (bSum === bestSum && b.x < bestBx)))
    ) {
      bestRank = rank;
      bestSum = bSum;
      bestBx = b.x;
      bestPos = { x: b.x + ox, y: b.y + oy };
    }
  }

  return bestPos ?? { x: itemX, y: itemY };
}

const FLAG_INPUT_WARE_SLOTS: ReadonlyArray<{ ox: number; oy: number }> = [
  { ox: -11, oy: 3 },
  { ox: -19, oy: 5 },
  { ox: -11, oy: -2.5 },
  { ox: -19, oy: -0.5 },
  { ox: -15, oy: 7.5 },
  { ox: -15, oy: 2 },
  { ox: -7, oy: 6.5 },
  { ox: -7, oy: 1 },
];

const FLAG_OUTPUT_WARE_SLOTS: ReadonlyArray<{ ox: number; oy: number }> = [
  { ox: 11, oy: 3 },
  { ox: 19, oy: 5 },
  { ox: 11, oy: -2.5 },
  { ox: 19, oy: -0.5 },
  { ox: 15, oy: 7.5 },
  { ox: 15, oy: 2 },
  { ox: 7, oy: 6.5 },
  { ox: 7, oy: 1 },
];

/** Deterministic pixel offset of the `stackIdx`-th waiting input ware on the left side of a building flag. */
export function getFlagInputWareSlotOffset(stackIdx: number): { ox: number; oy: number } {
  const clamped = Math.max(0, Math.min(FLAG_INPUT_WARE_SLOTS.length - 1, Math.floor(stackIdx)));
  return FLAG_INPUT_WARE_SLOTS[clamped];
}

/** Deterministic pixel offset of the `stackIdx`-th output/ground ware on the right side of a building flag. */
export function getFlagOutputWareSlotOffset(stackIdx: number): { ox: number; oy: number } {
  const clamped = Math.max(0, Math.min(FLAG_OUTPUT_WARE_SLOTS.length - 1, Math.floor(stackIdx)));
  return FLAG_OUTPUT_WARE_SLOTS[clamped];
}

export type SettlerIdleFx =
  | 'none'
  | 'sigh'
  | 'glint'
  | 'dust'
  | 'bubblegum'
  | 'book'
  | 'jumprope'
  | 'whistle'
  | 'pebble'
  | 'sweat';

export type BuildingIdleVariant =
  | 'calm'
  | 'chimney_wisp'
  | 'breeze_sway'
  | 'roof_bird'
  | 'ember_breathe'
  | 'courtyard_flutter';

export const BUILDING_IDLE_QUIRKS: readonly Exclude<BuildingIdleVariant, 'calm'>[] = [
  'chimney_wisp',
  'breeze_sway',
  'roof_bird',
  'ember_breathe',
  'courtyard_flutter',
];

export interface BuildingIdleTrack {
  variant: BuildingIdleVariant;
  lastVariant: BuildingIdleVariant;
  timer: number;
  duration: number;
  rngState: number;
  lastElapsed: number;
  side: 1 | -1;
}

export interface BuildingIdlePose {
  variant: BuildingIdleVariant;
  progress: number;
  side: 1 | -1;
}

export interface UnitMotionTrack {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
  renderX: number;
  renderY: number;
  walkDist: number;
  lastStepHalf: number;
  headingRad: number;
  targetHeadingRad: number;
  hasHeading: boolean;
  facingFlip: boolean;
  backFacing: boolean;
  facing8: IsoFacing8;
  wasMoving: boolean;
  speedBlend: number;
  smoothBobY: number;
  smoothScaleX: number;
  smoothScaleY: number;
  smoothRotRad: number;
  smoothSkewX: number;
  smoothWareX: number;
  smoothWareY: number;
  workPhaseAcc: number;
  lastSimTick: number;
  idleVariant: SettlerIdleVariant;
  lastIdleQuirk: SettlerIdleVariant;
  idleTimer: number;
  idleDuration: number;
  idleRngState: number;
  lastElapsed: number;
}

export interface UnitVisualPose {
  renderX: number;
  renderY: number;
  facingFlip: boolean;
  backFacing: boolean;
  facing8: IsoFacing8;
  walkDir: CanonicalWalkDir;
  walkMirrorX: boolean;
  isMoving: boolean;
  stepSide: 'left' | 'right';
  headingRad: number;
  walkFrame: number; // 0..11
  walkFrameNext: number; // 0..11
  walkFrameBlend: number; // 0..1 smooth sub-frame blend
  idleFrame: number; // 0..1
  idleFrameNext: number; // 0..1
  idleFrameBlend: number; // 0..1
  crouchFrame: number | null; // 0..3 while picking up / putting down
  crouchFrameNext: number | null;
  crouchFrameBlend: number;
  workFrame: number; // 0..5
  workFrameNext: number; // 0..5
  workFrameBlend: number; // 0..1
  bobY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  skewX: number;
  wareOffsetX: number;
  wareOffsetY: number;
  wareVisibleDuringAction: boolean;
  steppedNow: boolean;
  isStrikeApex: boolean;
  idleVariant: SettlerIdleVariant;
  idleProgress: number; // 0..1
  idleFx: SettlerIdleFx;
  role: SettlerSpriteRole;
}

export type BuildingMechanismKind =
  | 'mill'
  | 'sawmill'
  | 'waterworks'
  | 'forge'
  | 'smelter'
  | 'bakery'
  | 'mine'
  | 'farm'
  | 'fisherman'
  | 'butcher'
  | 'ranch'
  | 'brewery'
  | 'residence'
  | 'construction'
  | 'none';

export interface BuildingAnimState {
  mechanismKind: BuildingMechanismKind;
  isConstructing: boolean;
  isProducing: boolean;
  windowLit: boolean;
  doorOpen: boolean;
  doorOpenProgress: number;
  productionProgress: number;
}

function nextIdleRand(state: number): { value: number; nextState: number } {
  const nextState = (Math.imul(state || 1, 1664525) + 1013904223) >>> 0;
  return { value: nextState / 0x100000000, nextState };
}

function wrapAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out <= -Math.PI) out += Math.PI * 2;
  return out;
}

function isoVectorToHeadingRad(dx: number, dy: number): number {
  // Screen-space isometric vector: sx = dx - dy, sy = dx + dy
  return Math.atan2(dx + dy, dx - dy);
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return target;
  const f = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * f;
}

export function smoothBlend(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function resolveTargetFacing(
  dx: number,
  dy: number,
): { facingFlip: boolean; backFacing: boolean } {
  const facing = velocityToIsoFacing(dx, dy);
  return {
    facingFlip: facing === 'sw' || facing === 'nw',
    backFacing: facing === 'ne' || facing === 'nw',
  };
}

export function createUnitMotionTrack(
  x: number,
  y: number,
  simTick: number,
  salt = 0,
): UnitMotionTrack {
  const seed =
    ((Math.imul(Math.floor(x * 73 + y * 131 + simTick * 17), 2654435761) ^ salt) >>> 0) || 1;
  const r0 = nextIdleRand(seed);
  const initialHeading = Math.PI * 0.25; // SE front-right
  return {
    prevX: x,
    prevY: y,
    currX: x,
    currY: y,
    renderX: x,
    renderY: y,
    walkDist: 0,
    lastStepHalf: 0,
    headingRad: initialHeading,
    targetHeadingRad: initialHeading,
    hasHeading: false,
    facingFlip: false,
    backFacing: false,
    facing8: 'se',
    wasMoving: false,
    speedBlend: 0,
    smoothBobY: 0,
    smoothScaleX: 1,
    smoothScaleY: 1,
    smoothRotRad: 0,
    smoothSkewX: 0,
    smoothWareX: 0,
    smoothWareY: 0,
    workPhaseAcc: r0.value * WORK_FRAME_COUNT,
    lastSimTick: simTick,
    idleVariant: 'breathe',
    lastIdleQuirk: 'breathe',
    idleTimer: 0,
    idleDuration: 0.5 + r0.value * 2.8,
    idleRngState: r0.nextState,
    lastElapsed: -1,
  };
}

export function stepUnitMotionTrack(
  track: UnitMotionTrack,
  unitX: number,
  unitY: number,
  state: UnitState,
  simTick: number,
  tickAlpha: number,
  elapsedSec: number,
  unitId: number,
  targetX?: number | null,
  targetY?: number | null,
  role: SettlerSpriteRole = 'settler',
  workTool?: string | null,
  actionCue: UnitActionCue = 'none',
  actionCueProgress = 0,
  terrainSlope = 0,
): UnitVisualPose {
  const spec = getSettlerRoleSpec(role);

  if (simTick !== track.lastSimTick) {
    const jumpDist = Math.hypot(unitX - track.currX, unitY - track.currY);
    if (jumpDist > 2.5) {
      track.prevX = unitX;
      track.prevY = unitY;
    } else {
      track.prevX = track.currX;
      track.prevY = track.currY;
    }
    track.currX = unitX;
    track.currY = unitY;
    track.lastSimTick = simTick;
  }

  const dt = track.lastElapsed >= 0 ? Math.max(0, Math.min(0.25, elapsedSec - track.lastElapsed)) : 0;
  track.lastElapsed = elapsedSec;

  const alpha = Math.max(0, Math.min(1, tickAlpha));
  const renderX = track.prevX + (track.currX - track.prevX) * alpha;
  const renderY = track.prevY + (track.currY - track.prevY) * alpha;

  const moveDx = renderX - track.renderX;
  const moveDy = renderY - track.renderY;
  const moveStepDist = Math.hypot(moveDx, moveDy);
  const simDx = track.currX - track.prevX;
  const simDy = track.currY - track.prevY;

  track.renderX = renderX;
  track.renderY = renderY;

  const isActionCrouch = actionCue === 'pick_up' || actionCue === 'put_down';
  const isMoving = !isActionCrouch && (state === UnitState.Moving || moveStepDist > 0.0025);

  // ── 1. Continuous Heading & Hysteresis-Damped 8-Dir Turning ────────────────
  let desiredHeading: number | null = null;
  if (
    (isActionCrouch || state === UnitState.Working || state === UnitState.Fighting) &&
    targetX !== null &&
    targetX !== undefined &&
    targetY !== null &&
    targetY !== undefined
  ) {
    const tdx = targetX - renderX;
    const tdy = targetY - renderY;
    if (Math.hypot(tdx, tdy) > 0.08) {
      desiredHeading = isoVectorToHeadingRad(tdx, tdy);
    }
  } else if (moveStepDist > 0.002) {
    desiredHeading = isoVectorToHeadingRad(moveDx, moveDy);
  } else if (state === UnitState.Moving && Math.hypot(simDx, simDy) > 0.01) {
    desiredHeading = isoVectorToHeadingRad(simDx, simDy);
  }

  let turnSquashX = 1;
  if (desiredHeading !== null) {
    track.targetHeadingRad = desiredHeading;
    if (!track.hasHeading || dt <= 0) {
      track.headingRad = desiredHeading;
      track.hasHeading = true;
      const sx = Math.cos(desiredHeading);
      const sy = Math.sin(desiredHeading);
      track.facingFlip = sx < 0;
      track.backFacing = sy < 0;
      track.facing8 = headingToIsoFacing8(track.headingRad);
    } else {
      const diff = wrapAngleRad(desiredHeading - track.headingRad);
      const maxStep = spec.turnRateRadS * dt;
      if (Math.abs(diff) <= maxStep) {
        track.headingRad = desiredHeading;
      } else {
        track.headingRad = wrapAngleRad(track.headingRad + Math.sign(diff) * maxStep);
      }
      // Subtle horizontal foreshortening while pivoting across left<->right or front<->back
      const turnIntensity = Math.min(1, Math.abs(diff) / (Math.PI * 0.45));
      const crossFactor = 1 - Math.abs(Math.cos(track.headingRad));
      turnSquashX = 1 - (1 - spec.turnSquashMin) * turnIntensity * (0.45 + 0.55 * crossFactor);

      // Apply quadrant hysteresis so diagonal paths never flicker facing
      const h = spec.hysteresisRad;
      const cosH = Math.cos(track.headingRad);
      const sinH = Math.sin(track.headingRad);
      const hystSin = Math.sin(h);
      if (track.facingFlip && cosH > hystSin) track.facingFlip = false;
      else if (!track.facingFlip && cosH < -hystSin) track.facingFlip = true;
      if (track.backFacing && sinH > hystSin) track.backFacing = false;
      else if (!track.backFacing && sinH < -hystSin) track.backFacing = true;
      track.facing8 = headingToIsoFacing8(track.headingRad, track.facing8);
    }
  }

  const { dir: walkDir, mirrorX: walkMirrorX } = resolveWalkDir8(track.facing8);

  // Smooth start/stop velocity blend
  track.speedBlend = damp(track.speedBlend, isMoving ? 1 : 0, isMoving ? 10 : 8, dt);

  let facingFlipOut = track.facingFlip;
  let walkFrame = 0;
  let walkFrameNext = 0;
  let walkFrameBlend = 0;
  let idleFrame = 0;
  let idleFrameNext = 1;
  let idleFrameBlend = 0;
  let crouchFrame: number | null = null;
  let crouchFrameNext: number | null = null;
  let crouchFrameBlend = 0;
  let workFrame = 0;
  let workFrameNext = 0;
  let workFrameBlend = 0;
  let stepSide: 'left' | 'right' = 'left';
  let targetBobY = 0;
  let targetScaleX = turnSquashX;
  let targetScaleY = 1;
  let targetRotRad = 0;
  let targetSkewX = 0;
  let targetWareX = 0;
  let targetWareY = 0;
  let wareVisibleDuringAction = false;
  let steppedNow = false;
  let isStrikeApex = false;
  let idleVariant: SettlerIdleVariant = 'breathe';
  let idleProgress = 0;
  let idleFx: SettlerIdleFx = 'none';

  // ── 2. Active Bend-Down Pickup / Put-Down Choreography ───────────────────
  if (isActionCrouch) {
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    const p = Math.max(0, Math.min(1, actionCueProgress));
    // Smooth bell curve: upright (0) -> crouched reach (1) -> upright (0)
    const bend = Math.sin(p * Math.PI);
    const cfPos = bend * (CROUCH_FRAME_COUNT - 1);
    crouchFrame = Math.min(CROUCH_FRAME_COUNT - 1, Math.floor(cfPos + 0.05));
    crouchFrameNext = Math.min(CROUCH_FRAME_COUNT - 1, crouchFrame + 1);
    crouchFrameBlend =
      crouchFrame === crouchFrameNext ? 0 : smoothBlend(0.1, 0.95, Math.max(0, cfPos - crouchFrame));
    const forwardSign = facingFlipOut ? -1 : 1;

    if (actionCue === 'pick_up') {
      // Reach down empty-handed (0..0.44), grasp crate at ground and hoist smoothly to chest (0.44..1.0)
      if (p >= 0.42) {
        wareVisibleDuringAction = true;
        const liftT = Math.min(1, (p - 0.42) / 0.48);
        const easedLift = liftT * liftT * (3 - 2 * liftT);
        targetWareY = (1 - easedLift) * 11.5;
        targetWareX = forwardSign * (1 - easedLift) * 2.5;
      }
    } else {
      // Lower crate smoothly from chest to ground (0..0.56), release and stand back up (0.56..1.0)
      if (p <= 0.62) {
        wareVisibleDuringAction = true;
        const dropT = Math.min(1, p / 0.55);
        const easedDrop = dropT * dropT * (3 - 2 * dropT);
        targetWareY = easedDrop * 11.5;
        targetWareX = forwardSign * easedDrop * 2.5;
      }
    }
    targetBobY = 0;
    targetScaleX = turnSquashX;
    targetScaleY = 1;
    targetSkewX = forwardSign * bend * 0.035;
  } else if (isMoving) {
    // ── 3. Smooth 12-Frame Periodic Walk Gait with Sub-Frame Blend ─────────
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 1.2) track.idleDuration = 1.8;

    // On Idle -> Moving transition, seed walkDist near passing frame 3 (quarter-cycle) so legs transition smoothly
    if (!track.wasMoving) {
      const targetStartCycle = 3.1 / WALK_FRAME_COUNT;
      track.walkDist = targetStartCycle / spec.cyclesPerTile;
      track.lastStepHalf = Math.floor(targetStartCycle * 2.0);
    }

    const clampedSlope = Math.max(-1, Math.min(1, terrainSlope));
    const slopeCadence = Math.max(0.78, Math.min(1.12, 1 - clampedSlope * 0.2));
    const rawStep = moveStepDist > 0.0005 ? moveStepDist : Math.max(0.012, dt * 0.28);
    track.walkDist += rawStep * slopeCadence;

    const cyclePos = track.walkDist * spec.cyclesPerTile;
    const framePos = cyclePos * WALK_FRAME_COUNT;
    walkFrame = ((Math.floor(framePos) % WALK_FRAME_COUNT) + WALK_FRAME_COUNT) % WALK_FRAME_COUNT;
    walkFrameNext = (walkFrame + 1) % WALK_FRAME_COUNT;
    walkFrameBlend = smoothBlend(0.20, 1.0, framePos - Math.floor(framePos));
    stepSide = walkFrame < WALK_FRAME_COUNT / 2 ? 'left' : 'right';

    // Exactly 2 footfalls per stride cycle (frames 0 & 6)
    const halfIdx = Math.floor(cyclePos * 2.0);
    if (halfIdx !== track.lastStepHalf) {
      steppedNow = true;
      track.lastStepHalf = halfIdx;
    }

    // Subtle continuous 60 FPS stride rhythm keeping |bobY| well under 0.5px (zero double-bounce)
    const strideWave = Math.sin(cyclePos * Math.PI * 2.0);
    targetBobY = -Math.abs(strideWave) * 0.28;
    targetScaleX = turnSquashX;
    targetScaleY = 1;
    // Subtle terrain incline torso lean on diagonal & lateral walks (0 when strictly S/N or flat)
    targetRotRad =
      walkDir !== 's' && walkDir !== 'n'
        ? clampedSlope * 0.045 * (walkMirrorX ? -1 : 1)
        : 0;
    targetSkewX = strideWave * 0.022;
    targetWareX = strideWave * (spec.carryMode ? 0.85 : 1.0);
    targetWareY = -Math.abs(strideWave) * (spec.carryMode ? 0.7 : 0.9);
  } else if (state === UnitState.Working || state === UnitState.Fighting) {
    // ── 4. Profession-Specific 6-Frame Work & Combat Choreography ──────────
    track.idleVariant = 'breathe';
    track.idleTimer = 0;
    if (track.idleDuration < 1.2) track.idleDuration = 1.8;

    const isFishing = workTool === 'rod' && state === UnitState.Working;
    const isDrawingWater = workTool === 'bucket' && state === UnitState.Working;
    const isSawing = workTool === 'saw' && state === UnitState.Working;

    const effectiveRate = isFishing
      ? spec.workRateHz * 0.55
      : isSawing
        ? spec.workRateHz * 1.15
        : spec.workRateHz;

    if (dt > 0) {
      track.workPhaseAcc = (track.workPhaseAcc + dt * effectiveRate) % WORK_FRAME_COUNT;
    } else {
      track.workPhaseAcc = (elapsedSec * effectiveRate + (unitId % 17) * 0.37) % WORK_FRAME_COUNT;
    }

    workFrame = Math.floor(track.workPhaseAcc) % WORK_FRAME_COUNT;
    workFrameNext = (workFrame + 1) % WORK_FRAME_COUNT;
    workFrameBlend = smoothBlend(0.15, 1.0, track.workPhaseAcc - Math.floor(track.workPhaseAcc));
    const dirSign = facingFlipOut ? -1 : 1;
    const swingPhase = (track.workPhaseAcc / WORK_FRAME_COUNT) * Math.PI * 2;
    const swing = Math.sin(swingPhase);

    if (isFishing) {
      // Fishing torso lean & water splashes are driven by computeFishingRigPose()
      isStrikeApex = false;
      targetRotRad = 0;
      targetSkewX = 0;
    } else if (isDrawingWater) {
      isStrikeApex = false;
      targetRotRad = swing * 0.04 * dirSign;
      targetSkewX = -swing * 0.03 * dirSign;
    } else if (isSawing) {
      // Reciprocating smooth sawmill push-pull rhythm
      isStrikeApex = workFrame === 2 || workFrame === 4;
      targetRotRad = swing * 0.055 * dirSign;
      targetSkewX = -swing * 0.068 * dirSign;
      targetBobY = Math.abs(swing) * 0.5;
    } else {
      isStrikeApex = spec.strikeApexFrames.includes(workFrame);
      // Continuous 60 FPS wind-up lean back into crisp forward strike follow-through
      targetSkewX = -swing * 0.065 * dirSign;
      targetRotRad = swing * 0.045 * dirSign;
      targetBobY = Math.max(0, swing) * 0.65;
      targetScaleX = turnSquashX * (1 + Math.max(0, swing) * 0.02);
      targetScaleY = 1 - Math.max(0, swing) * 0.025;
    }
    targetWareY = targetBobY * 0.4;
  } else {
    // ── 5. Rich Classic Settlers IV Idle Vignettes (Role-Curated & Smooth) ─
    track.idleTimer += dt;
    if (track.idleTimer >= track.idleDuration) {
      if (track.idleVariant === 'breathe') {
        const basePool = spec.idlePool;
        const pool =
          basePool.length > 1 ? basePool.filter((q) => q !== track.lastIdleQuirk) : basePool;
        const rPick = nextIdleRand(track.idleRngState);
        const chosen = pool[Math.min(pool.length - 1, Math.floor(rPick.value * pool.length))];
        const rDur = nextIdleRand(rPick.nextState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = chosen;
        track.lastIdleQuirk = chosen;
        track.idleTimer = 0;
        const [minD, maxD] = IDLE_QUIRK_DURATIONS[chosen];
        track.idleDuration = minD + rDur.value * (maxD - minD);
      } else {
        const rDur = nextIdleRand(track.idleRngState);
        track.idleRngState = rDur.nextState;
        track.idleVariant = 'breathe';
        track.idleTimer = 0;
        track.idleDuration = 2.4 + rDur.value * 3.4;
      }
    }

    idleVariant = track.idleVariant;
    const p = Math.max(0, Math.min(1, track.idleTimer / Math.max(0.01, track.idleDuration)));
    idleProgress = p;
    // Smooth C1 fade-in/out envelope so every idle vignette begins and ends seamlessly
    const env = Math.sin(Math.min(1, p / 0.16) * (Math.PI * 0.5)) *
      Math.sin(Math.min(1, (1 - p) / 0.16) * (Math.PI * 0.5));
    const dirSign = track.facingFlip ? -1 : 1;

    switch (idleVariant) {
      case 'chewing_gum': {
        // Rhythmic jaw munch -> inflate glossy pink bubble -> POP! with tiny head recoil
        const chew = Math.sin(p * Math.PI * 10);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * chew;
        if (p < 0.78) {
          targetScaleY = 1 + chew * 0.012 * env;
          targetRotRad = -0.025 * env * dirSign;
        } else if (p < 0.86) {
          // Surprised tiny recoil right on bubble pop
          const popT = (p - 0.78) / 0.08;
          targetRotRad = -0.065 * Math.sin(popT * Math.PI) * dirSign;
          targetScaleY = 1 + 0.025 * Math.sin(popT * Math.PI);
        } else {
          // Chuckle settle
          targetRotRad = Math.sin((p - 0.86) * Math.PI * 6) * 0.02 * env;
        }
        idleFx = 'bubblegum';
        break;
      }
      case 'reading_book': {
        // Tilt gently downward reading an open miniature tome with page turns
        const pageNod = Math.sin(p * Math.PI * 4) * 0.02;
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * Math.sin(p * Math.PI * 2);
        targetRotRad = (0.055 + pageNod) * env * dirSign;
        targetBobY = 0.55 * env;
        targetScaleY = 1 - 0.015 * env;
        idleFx = 'book';
        break;
      }
      case 'rope_jumping': {
        // 4 rhythmic light jump-rope skips synced with a 3D swinging rope arc
        const skips = 4;
        const activeStart = 0.12;
        const activeEnd = 0.88;
        if (p >= activeStart && p <= activeEnd) {
          const lp = ((p - activeStart) / (activeEnd - activeStart)) * skips;
          const frac = lp - Math.floor(lp);
          const hop = Math.sin(frac * Math.PI);
          targetBobY = -hop * 3.8;
          targetScaleY = 1 + (hop - 0.35) * 0.045;
          targetScaleX = turnSquashX * (1 - (hop - 0.35) * 0.03);
          idleFrame = 0;
          idleFrameNext = 1;
          idleFrameBlend = hop;
          if (frac > 0.88) steppedNow = true;
        } else {
          idleFrame = 0;
          idleFrameBlend = 0;
        }
        idleFx = 'jumprope';
        break;
      }
      case 'whistling': {
        // Jaunty relaxed head-sway while musical notes float up
        const sway = Math.sin(p * Math.PI * 4);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * sway;
        targetRotRad = (-0.04 + sway * 0.045) * env * dirSign;
        targetBobY = -Math.abs(sway) * 0.55 * env;
        targetScaleY = 1 + 0.014 * env;
        idleFx = 'whistle';
        break;
      }
      case 'loitering': {
        // Casual slouch lean + impatient weight shift + kicking a little pebble
        const sway = Math.sin(p * Math.PI * 2);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = Math.abs(sway);
        targetRotRad = (-0.03 + sway * 0.065) * env;
        targetBobY = Math.abs(sway) * 0.45 * env;
        targetScaleX = turnSquashX * (1 + Math.abs(sway) * 0.018 * env);
        targetScaleY = 1 - Math.abs(sway) * 0.016 * env;
        idleFx = 'pebble';
        break;
      }
      case 'wipe_brow': {
        // Lean slightly back & wipe forehead with glistening sweat flick
        const arc = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = arc;
        targetRotRad = -0.055 * arc * dirSign;
        targetScaleY = 1 + 0.022 * arc;
        targetBobY = -0.5 * arc;
        if (p > 0.32 && p < 0.78) idleFx = 'sweat';
        break;
      }
      case 'stretch': {
        // Smooth gentle arched back-stretch + soft sigh puff
        const arc = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = arc;
        targetScaleY = 1 + arc * 0.075;
        targetScaleX = turnSquashX * (1 - arc * 0.045);
        targetBobY = -arc * 1.25;
        targetRotRad = -arc * 0.065 * dirSign;
        if (p > 0.42 && p < 0.68) idleFx = 'sigh';
        break;
      }
      case 'look_around': {
        // Smooth foreshortened glance left and right without abrupt mirror popping
        const glanceWave = Math.sin(p * Math.PI * 2);
        const turnCross = Math.abs(glanceWave);
        if (p >= 0.24 && p < 0.58) {
          facingFlipOut = !track.facingFlip;
        } else {
          facingFlipOut = track.facingFlip;
        }
        // Gently foreshorten across the 0.24 and 0.58 flip edges so it reads as a smooth pivot
        const edgeDist = Math.min(Math.abs(p - 0.24), Math.abs(p - 0.58));
        const flipForeshorten = edgeDist < 0.07 ? 0.76 + (edgeDist / 0.07) * 0.24 : 1;
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = turnCross;
        targetScaleX = turnSquashX * flipForeshorten;
        targetRotRad = glanceWave * 0.045 * env;
        targetScaleY = 1 + 0.01 * env;
        break;
      }
      case 'inspect_gear': {
        // Steady downward inspection nod with metallic tool/weapon glint
        const nod = Math.sin(p * Math.PI);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = nod;
        targetRotRad = 0.065 * nod * dirSign;
        targetBobY = nod * 0.65;
        targetScaleY = 1 - nod * 0.02;
        if (p > 0.30 && p < 0.70) idleFx = 'glint';
        break;
      }
      case 'breathe':
      default: {
        const breathe = Math.sin(elapsedSec * 1.9 + (unitId % 23) * 1.13);
        idleFrame = 0;
        idleFrameNext = 1;
        idleFrameBlend = 0.5 + 0.5 * breathe;
        targetScaleY = 1 + breathe * 0.014;
        targetScaleX = turnSquashX * (1 - breathe * 0.007);
        targetSkewX = Math.sin(elapsedSec * 1.1 + unitId) * 0.012;
        targetWareY = breathe * 0.35;
        break;
      }
    }
    if (idleFrame === 0 && idleFrameNext === 1 && idleFrameBlend > 0.5) {
      idleFrame = 1;
      idleFrameNext = 0;
      idleFrameBlend = 1 - idleFrameBlend;
    }
    targetWareX = Math.sin(targetRotRad) * 2.2;
    targetWareY += targetBobY * 0.5;
  }

  // ── 6. Exponential Pose Damping (C1-Smooth Across Every State Change) ────
  const posLambda = isActionCrouch ? 16 : 14;
  track.smoothBobY = damp(track.smoothBobY, targetBobY, posLambda, dt);
  track.smoothScaleX = damp(track.smoothScaleX, targetScaleX, 16, dt);
  track.smoothScaleY = damp(track.smoothScaleY, targetScaleY, 16, dt);
  track.smoothRotRad = damp(track.smoothRotRad, targetRotRad, 14, dt);
  track.smoothSkewX = damp(track.smoothSkewX, targetSkewX, 16, dt);
  track.smoothWareX = damp(track.smoothWareX, targetWareX, 16, dt);
  track.smoothWareY = damp(track.smoothWareY, targetWareY, 16, dt);

  track.wasMoving = isMoving;

  return {
    renderX,
    renderY,
    facingFlip: facingFlipOut,
    backFacing: track.backFacing,
    facing8: track.facing8,
    walkDir,
    walkMirrorX,
    isMoving,
    stepSide,
    headingRad: track.headingRad,
    walkFrame,
    walkFrameNext,
    walkFrameBlend,
    idleFrame,
    idleFrameNext,
    idleFrameBlend,
    crouchFrame,
    crouchFrameNext,
    crouchFrameBlend,
    workFrame,
    workFrameNext,
    workFrameBlend,
    bobY: track.smoothBobY,
    scaleX: track.smoothScaleX,
    scaleY: track.smoothScaleY,
    rotationRad: track.smoothRotRad,
    skewX: track.smoothSkewX,
    wareOffsetX: track.smoothWareX,
    wareOffsetY: track.smoothWareY,
    wareVisibleDuringAction,
    steppedNow,
    isStrikeApex,
    idleVariant,
    idleProgress,
    idleFx,
    role,
  };
}

export function classifyBuildingMechanism(kind: BuildingType): BuildingMechanismKind {
  switch (kind) {
    case BuildingType.Mill:
      return 'mill';
    case BuildingType.Sawmill:
      return 'sawmill';
    case BuildingType.Waterworks:
      return 'waterworks';
    case BuildingType.Toolsmith:
    case BuildingType.Weaponsmith:
    case BuildingType.WeaponFoundry:
      return 'forge';
    case BuildingType.Smelter:
    case BuildingType.IronSmelter:
    case BuildingType.GoldSmelter:
      return 'smelter';
    case BuildingType.Bakery:
      return 'bakery';
    case BuildingType.Mine:
    case BuildingType.CoalMine:
    case BuildingType.IronOreMine:
    case BuildingType.GoldMine:
    case BuildingType.SulfurMine:
      return 'mine';
    case BuildingType.Farm:
    case BuildingType.TrojanFarm:
    case BuildingType.AgaveFarm:
    case BuildingType.Vineyard:
    case BuildingType.Apiary:
      return 'farm';
    case BuildingType.Fisherman:
      return 'fisherman';
    case BuildingType.Butcher:
    case BuildingType.Slaughterhouse:
      return 'butcher';
    case BuildingType.PigRanch:
    case BuildingType.GoatRanch:
    case BuildingType.GooseRanch:
    case BuildingType.SheepRanch:
    case BuildingType.DonkeyRanch:
      return 'ranch';
    case BuildingType.Brewery:
    case BuildingType.MeadMaker:
    case BuildingType.Distillery:
    case BuildingType.Winery:
      return 'brewery';
    case BuildingType.SmallResidence:
    case BuildingType.MediumResidence:
    case BuildingType.LargeResidence:
      return 'residence';
    default:
      return 'none';
  }
}

const INDOOR_WORKSHOP_KINDS = new Set<BuildingMechanismKind>([
  'sawmill',
  'mill',
  'bakery',
  'butcher',
  'ranch',
  'brewery',
  'smelter',
  'forge',
  'mine',
]);

export function computeBuildingAnimationState(
  building: Pick<
    BuildingData,
    | 'kind'
    | 'constructionProgress'
    | 'isActive'
    | 'targetPaused'
    | 'assignedSettlers'
    | 'productionCounter'
    | 'productionProgress'
    | 'workerInside'
    | 'doorOpenTimer'
    | 'doorOpenProgress'
    | 'activelyProducing'
    | 'workerDriven'
  >,
  hasActiveBuilder = false,
): BuildingAnimState {
  if (building.constructionProgress < 1.0) {
    return {
      mechanismKind: 'construction',
      isConstructing: true,
      isProducing: hasActiveBuilder,
      windowLit: false,
      doorOpen: false,
      doorOpenProgress: 0,
      productionProgress: building.constructionProgress,
    };
  }

  const mechanismKind = classifyBuildingMechanism(building.kind);
  const canOperate =
    building.isActive && !building.targetPaused && building.assignedSettlers.length > 0;

  let isProducing = false;
  if (mechanismKind === 'residence') {
    isProducing = Boolean(
      building.isActive && (building.activelyProducing || building.productionProgress > 0.01),
    );
  } else if (building.workerDriven) {
    isProducing = canOperate && Boolean(building.activelyProducing);
  } else if (
    INDOOR_WORKSHOP_KINDS.has(mechanismKind) ||
    building.kind === BuildingType.SmallTemple ||
    building.kind === BuildingType.LargeTemple
  ) {
    isProducing =
      canOperate &&
      (building.productionCounter > 0 ||
        building.productionProgress > 0 ||
        Boolean(building.workerInside));
  } else if (mechanismKind !== 'none') {
    isProducing = canOperate;
  }

  const doorOpenProgress =
    building.doorOpenProgress !== undefined
      ? Math.max(0, Math.min(1, building.doorOpenProgress))
      : building.doorOpenTimer && building.doorOpenTimer > 0
        ? Math.min(1, building.doorOpenTimer / 4)
        : 0;

  return {
    mechanismKind,
    isConstructing: false,
    isProducing,
    windowLit: Boolean(building.workerInside && building.isActive && !building.targetPaused),
    doorOpen: doorOpenProgress > 0.01,
    doorOpenProgress,
    productionProgress: Math.max(0, Math.min(1, building.productionProgress)),
  };
}

export interface BuildingWorldIndicators {
  showPauseBadge: boolean;
  showWaitingBadge: boolean;
  showProgressBar: boolean;
  showBuildingName: boolean;
  progress: number;
}

export function computeBuildingIndicatorAnchors(
  baseY: number,
  roofRidgeY: number,
  labelSize: 'small' | 'large' = 'small',
): { badgeY: number; labelY: number; progressBarY: number } {
  const badgeY = baseY + Math.min(-26, roofRidgeY * 0.62);
  return {
    badgeY,
    labelY: badgeY + (labelSize === 'large' ? 18 : 15),
    progressBarY: baseY + Math.min(-44, roofRidgeY - 5),
  };
}

export function computeBuildingWorldIndicators(params: {
  isOwn: boolean;
  isConstructing: boolean;
  isActive: boolean;
  constructionPaused?: boolean;
  isProducing: boolean;
  productionProgress: number;
  showProductionBars: boolean;
  healthStatus?: BuildingHealthStatus;
  noWorkSite?: boolean;
  showBuildingNames?: boolean;
}): BuildingWorldIndicators {
  if (!params.isOwn) {
    return {
      showPauseBadge: false,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: false,
      progress: 0,
    };
  }
  const showBuildingName = params.showBuildingNames ?? true;
  if (params.isConstructing) {
    return {
      showPauseBadge: Boolean(params.constructionPaused),
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName,
      progress: 0,
    };
  }
  const clamped = Math.max(0, Math.min(1, params.productionProgress));
  const showPauseBadge = !params.isActive;
  const missingForProduction =
    params.healthStatus === 'no_inputs' ||
    params.healthStatus === 'no_work_site' ||
    params.healthStatus === 'no_tool' ||
    params.healthStatus === 'no_worker' ||
    Boolean(params.noWorkSite);
  const showWaitingBadge =
    params.isActive && !showPauseBadge && !params.isProducing && missingForProduction;
  const showProgressBar =
    params.showProductionBars &&
    params.isActive &&
    !showWaitingBadge &&
    params.isProducing &&
    clamped > 0.02;
  return {
    showPauseBadge,
    showWaitingBadge,
    showProgressBar,
    showBuildingName,
    progress: showProgressBar ? clamped : 0,
  };
}

export type VeinSignSpriteKey =
  | 'sign_coal'
  | 'sign_iron'
  | 'sign_gold'
  | 'sign_sulfur'
  | 'sign_empty';

/** Resolve the nature_atlas signpost sprite key for a Geologist mineral vein marker. */
export function resolveVeinSignSpriteKey(
  resource: ResourceType,
  remaining: number,
): VeinSignSpriteKey {
  if (remaining <= 0) return 'sign_empty';
  if (resource === ResourceType.GoldOre) return 'sign_gold';
  if (resource === ResourceType.IronOre) return 'sign_iron';
  if (resource === ResourceType.Sulfur) return 'sign_sulfur';
  return 'sign_coal';
}

/** Resolve the nature_atlas crop sprite key for dynamic wheat and grapevine growth stages (0..3). */
export function resolveCropSpriteKey(kind: 'wheat' | 'vine', stage: 0 | 1 | 2 | 3): string {
  const clamped = Math.max(0, Math.min(3, Math.floor(stage)));
  return kind === 'vine' ? `vine_${clamped}` : `wheat_${clamped}`;
}

export const ROOF_ARCHER_SCALE = UNIT_WORLD_SCALE * 0.72;

export interface GuardTowerRoofSlot {
  x: number;
  y: number;
  defaultFacingFlip: boolean;
}

/** Pixel-calibrated battlement/gallery foot anchors relative to GuardTower sprite anchor (0.5, 0.78). */
export const GUARD_TOWER_ROOF_SLOTS: Record<
  SpriteBuildingNation,
  readonly [GuardTowerRoofSlot, GuardTowerRoofSlot]
> = {
  romans: [
    { x: -10, y: -59, defaultFacingFlip: true },
    { x: 10, y: -59, defaultFacingFlip: false },
  ],
  vikings: [
    { x: -8, y: -48, defaultFacingFlip: true },
    { x: 8, y: -48, defaultFacingFlip: false },
  ],
  incas: [
    { x: -9, y: -73, defaultFacingFlip: true },
    { x: 9, y: -73, defaultFacingFlip: false },
  ],
  egyptians: [
    { x: -11, y: -69, defaultFacingFlip: true },
    { x: 11, y: -69, defaultFacingFlip: false },
  ],
  ottomans: [
    { x: -7, y: -46, defaultFacingFlip: true },
    { x: 7, y: -46, defaultFacingFlip: false },
  ],
  greeks: [
    { x: -11, y: -65, defaultFacingFlip: true },
    { x: 11, y: -65, defaultFacingFlip: false },
  ],
};

export function getGuardTowerRoofArcherSlot(
  nation: SpriteBuildingNation,
  slot: number,
): GuardTowerRoofSlot {
  const pair = GUARD_TOWER_ROOF_SLOTS[nation] ?? GUARD_TOWER_ROOF_SLOTS.romans;
  const idx = ((Math.floor(slot) % 2) + 2) % 2;
  return pair[idx];
}

export interface GuardTowerRoofArcherPose {
  x: number;
  y: number;
  facingFlip: boolean;
  backFacing: boolean;
  isFiring: boolean;
  workFrame: number;
  v4WorkFrame: number;
  idleFrame: number;
  isReleaseApex: boolean;
  bobY: number;
  arrowOriginX: number;
  arrowOriginY: number;
}

export function computeGuardTowerRoofArcherPose(params: {
  nation: SpriteBuildingNation;
  slot: number;
  towerX: number;
  towerY: number;
  targetX: number | null;
  targetY: number | null;
  towerFireAnimTicks: number;
  maxFireAnimTicks?: number;
  tickAlpha: number;
  wallElapsed: number;
  unitId: number;
  buildingIndex: number;
}): GuardTowerRoofArcherPose {
  const slotPos = getGuardTowerRoofArcherSlot(params.nation, params.slot);
  let facingFlip = slotPos.defaultFacingFlip;
  let backFacing = false;

  if (params.targetX !== null && params.targetY !== null) {
    const dx = params.targetX - params.towerX;
    const dy = params.targetY - params.towerY;
    const isoDx = dx - dy;
    const isoDy = dx + dy;
    if (Math.abs(isoDx) > 0.1) {
      facingFlip = isoDx < 0;
    }
    backFacing = isoDy < -0.35;
  }

  const maxTicks = Math.max(1, params.maxFireAnimTicks ?? 6);
  const isFiring = params.towerFireAnimTicks > 0;
  let workFrame = 0;
  let v4WorkFrame = 0;
  let isReleaseApex = false;
  if (isFiring) {
    const rawProgress = (maxTicks - params.towerFireAnimTicks + params.tickAlpha) / maxTicks;
    const progress = Math.max(0, Math.min(0.999, rawProgress));
    workFrame = Math.min(3, Math.floor(progress * 4));
    v4WorkFrame = Math.min(7, Math.floor(progress * 8));
    isReleaseApex = v4WorkFrame === 5 || workFrame === 2;
  }

  const idleFrame = Math.floor(params.wallElapsed * 1.4 + params.unitId * 0.7) & 1;
  const bobY = isFiring
    ? -0.4 * Math.sin((v4WorkFrame / 7) * Math.PI)
    : Math.sin(params.wallElapsed * 2.1 + params.buildingIndex * 1.3 + params.slot * 2.2) * 0.45;

  return {
    x: slotPos.x,
    y: slotPos.y,
    facingFlip,
    backFacing,
    isFiring,
    workFrame,
    v4WorkFrame,
    idleFrame,
    isReleaseApex,
    bobY,
    arrowOriginX: slotPos.x + (facingFlip ? -5 : 5),
    arrowOriginY: slotPos.y - 11,
  };
}

/** Map base unit role + soldier rank (0..4) to dedicated ranked role key for swordsman/archer. */
export function resolveRankedUnitRole(baseRole: string, rank = 0): string {
  if (baseRole !== 'swordsman' && baseRole !== 'archer') return baseRole;
  const clamped = Number.isFinite(rank) ? Math.max(0, Math.min(4, Math.floor(rank))) : 0;
  return clamped >= 1 ? `${baseRole}_r${clamped}` : baseRole;
}

/** Resolve animated atlas frame key for any unit, including 8-direction walk, crouch, rank tiers & job actions. */
export function resolveUnitSpriteKey(
  kind: UnitKind,
  state: UnitState,
  carrying: boolean,
  workTool: string | null | undefined,
  isBackFacing: boolean,
  walkFrame: number,
  idleFrame = 0,
  workFrame = 0,
  crouchFrame: number | null = null,
  walkDir?: CanonicalWalkDir | null,
  rank = 0,
): string {
  const wf = ((walkFrame % WALK_FRAME_COUNT) + WALK_FRAME_COUNT) % WALK_FRAME_COUNT;
  const af = ((idleFrame % IDLE_FRAME_COUNT) + IDLE_FRAME_COUNT) % IDLE_FRAME_COUNT;
  const kf = ((workFrame % WORK_FRAME_COUNT) + WORK_FRAME_COUNT) % WORK_FRAME_COUNT;
  const dir = isBackFacing ? 'back' : 'front';
  const baseRole = resolveSettlerRole(kind, carrying, workTool);
  const role = resolveRankedUnitRole(baseRole, rank);

  if (crouchFrame !== null && crouchFrame !== undefined) {
    const cf = ((crouchFrame % CROUCH_FRAME_COUNT) + CROUCH_FRAME_COUNT) % CROUCH_FRAME_COUNT;
    return `${role}_crouch_${dir}_${cf}`;
  }

  const wd: CanonicalWalkDir = walkDir ?? (isBackFacing ? 'ne' : 'se');
  if (baseRole === 'swordsman' || baseRole === 'archer') {
    if (state === UnitState.Fighting) return `${role}_work_${kf}`;
    return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
  }
  if (baseRole === 'geologist' || baseRole === 'woodcutter' || baseRole === 'miner' || baseRole === 'farmer' || baseRole === 'builder') {
    if (state === UnitState.Working) return `${role}_work_${kf}`;
    return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
  }
  return state === UnitState.Moving ? `${role}_walk_${wd}_${wf}` : `${role}_idle_${dir}_${af}`;
}

export function resolveUnitV4Dir4(isBackFacing: boolean): 'se' | 'ne' {
  return isBackFacing ? 'ne' : 'se';
}

export function resolveUnitDeathFrame(dyingTimer: number): number {
  const dp = 1 - Math.max(0, Math.min(1, dyingTimer));
  return Math.max(0, Math.min(V4_DEATH_FRAME_COUNT - 1, Math.floor(dp * V4_DEATH_FRAME_COUNT)));
}

export function resolveV4WorkFrame(workPhaseAcc: number): number {
  const scaled = (workPhaseAcc / WORK_FRAME_COUNT) * V4_WORK_FRAME_COUNT;
  return ((Math.floor(scaled) % V4_WORK_FRAME_COUNT) + V4_WORK_FRAME_COUNT) % V4_WORK_FRAME_COUNT;
}

export function resolveV4IdleFrame(elapsedSec: number, unitId: number): number {
  const phase = elapsedSec * 1.15 + (unitId % 19) * 0.41;
  return ((Math.floor(phase) % V4_IDLE_FRAME_COUNT) + V4_IDLE_FRAME_COUNT) % V4_IDLE_FRAME_COUNT;
}

export function resolveCarryHandOffset(
  nation: string,
  dir: CanonicalWalkDir,
): { x: number; y: number; inFront: boolean } {
  const override = V4_CARRY_HAND_OFFSETS[nation]?.[dir];
  return override ?? CARRY_HAND_OFFSETS_8[dir];
}

export function pickAllowedBuildingIdleVariants(
  mechanismKind: BuildingMechanismKind,
  buildingType: BuildingType,
  nation?: SpriteBuildingNation,
): Exclude<BuildingIdleVariant, 'calm'>[] {
  let pool: Exclude<BuildingIdleVariant, 'calm'>[];
  switch (mechanismKind) {
    case 'bakery':
    case 'forge':
    case 'smelter':
    case 'sawmill':
    case 'butcher':
    case 'brewery':
    case 'residence':
      pool = ['chimney_wisp', 'ember_breathe', 'roof_bird', 'breeze_sway', 'courtyard_flutter'];
      break;
    case 'mill':
    case 'waterworks':
    case 'fisherman':
    case 'farm':
    case 'ranch':
      pool = ['breeze_sway', 'roof_bird', 'courtyard_flutter'];
      break;
    case 'mine':
      pool = ['ember_breathe', 'roof_bird', 'breeze_sway'];
      break;
    default:
      if (
        buildingType === BuildingType.Castle ||
        buildingType === BuildingType.Woodcutter ||
        buildingType === BuildingType.Forester ||
        buildingType === BuildingType.Healer ||
        buildingType === BuildingType.Barracks ||
        buildingType === BuildingType.Fortress
      ) {
        pool = ['chimney_wisp', 'ember_breathe', 'roof_bird', 'breeze_sway', 'courtyard_flutter'];
      } else {
        pool = ['roof_bird', 'breeze_sway', 'courtyard_flutter'];
      }
      break;
  }

  if (nation) {
    const spec = getBuildingAnimSpec(buildingType, nation);
    const hasChimney = (spec.chimneys?.length ?? 0) > 0;
    const hasFire = (spec.fires?.length ?? 0) > 0 || Boolean(spec.mineRail);
    pool = pool.filter((v) => {
      if (v === 'chimney_wisp') return hasChimney;
      if (v === 'ember_breathe') return hasFire;
      return true;
    });
    if (pool.length === 0) {
      return ['roof_bird', 'breeze_sway'];
    }
  }
  return pool;
}

export function createBuildingIdleTrack(buildingIndex: number, salt = 0): BuildingIdleTrack {
  const seed = ((Math.imul(buildingIndex + 1, 2246822519) ^ salt) >>> 0) || 1;
  const r0 = nextIdleRand(seed);
  return {
    variant: 'calm',
    lastVariant: 'calm',
    timer: 0,
    duration: 0.4 + r0.value * 3.4,
    rngState: r0.nextState,
    lastElapsed: -1,
    side: r0.value >= 0.5 ? 1 : -1,
  };
}

export function stepBuildingIdleTrack(
  track: BuildingIdleTrack,
  elapsedSec: number,
  mechanismKind: BuildingMechanismKind,
  buildingType: BuildingType,
  isProducing: boolean,
  nation?: SpriteBuildingNation,
): BuildingIdlePose {
  const dt = track.lastElapsed >= 0 ? Math.max(0, Math.min(0.5, elapsedSec - track.lastElapsed)) : 0;
  track.lastElapsed = elapsedSec;

  if (isProducing && mechanismKind !== 'residence') {
    track.variant = 'calm';
    track.timer = 0;
    if (track.duration < 0.8) track.duration = 1.6;
    return { variant: 'calm', progress: 0, side: track.side };
  }

  track.timer += dt;
  if (track.timer >= track.duration) {
    if (track.variant === 'calm') {
      const rawPool = pickAllowedBuildingIdleVariants(mechanismKind, buildingType, nation);
      const pool = rawPool.length > 1 ? rawPool.filter((v) => v !== track.lastVariant) : rawPool;
      const rPick = nextIdleRand(track.rngState);
      const chosen = pool[Math.min(pool.length - 1, Math.floor(rPick.value * pool.length))];
      const rSide = nextIdleRand(rPick.nextState);
      const rDur = nextIdleRand(rSide.nextState);
      track.rngState = rDur.nextState;
      track.variant = chosen;
      track.lastVariant = chosen;
      track.side = rSide.value > 0.5 ? 1 : -1;
      track.timer = 0;
      track.duration = 3.2 + rDur.value * 2.2;
    } else {
      const rDur = nextIdleRand(track.rngState);
      track.rngState = rDur.nextState;
      track.variant = 'calm';
      track.timer = 0;
      track.duration = 2.2 + rDur.value * 3.6;
    }
  }

  return {
    variant: track.variant,
    progress: Math.max(0, Math.min(1, track.timer / Math.max(0.01, track.duration))),
    side: track.side,
  };
}

export function computeFallingTreePose(
  age: number,
  duration: number,
): { angleRad: number; alpha: number; impactProgress: number } {
  const t = Math.max(0, Math.min(1, age / Math.max(0.01, duration)));
  // Gravity-accelerated topple during the first 60%, slight bounce settle & dust fade in final 40%
  const fallT = Math.min(1, t / 0.6);
  const easedFall = fallT * fallT;
  const settleWave = t > 0.6 && t < 0.78 ? -Math.sin(((t - 0.6) / 0.18) * Math.PI) * 0.08 : 0;
  const angleRad = Math.min(1.48, easedFall * 1.42 + settleWave);
  const impactProgress = t >= 0.58 ? Math.min(1, (t - 0.58) / 0.42) : 0;
  const alpha = t < 0.72 ? 1.0 : Math.max(0, 1 - (t - 0.72) / 0.28);
  return { angleRad, alpha, impactProgress };
}

export function computeSproutSaplingScale(age: number, duration: number): number {
  const t = Math.max(0, Math.min(1, age / Math.max(0.01, duration)));
  if (t < 0.55) {
    const p = t / 0.55;
    return 0.2 + p * 0.88; // Overshoots cleanly to 1.08
  }
  const settle = (t - 0.55) / 0.45;
  return 1.08 - 0.08 * settle;
}

export type FoliageWindKind = 'oak' | 'pine' | 'birch' | 'palm' | 'sapling' | 'fern' | 'reeds' | 'flowers' | 'bush';

export interface FoliageWindTransform {
  /** Horizontal lean shear (`sprite.skew.x`) anchored at the trunk/stem base. */
  skewX: number;
  /** Subtle vertical squash multiplier so bending canopies preserve silhouette length. */
  scaleYMul: number;
}

const FOLIAGE_WIND_AMPLITUDE: Record<FoliageWindKind, number> = {
  oak: 0.048,
  pine: 0.048,
  birch: 0.062,
  palm: 0.072,
  sapling: 0.085,
  fern: 0.105,
  flowers: 0.105,
  bush: 0.105,
  reeds: 0.135,
};

/**
 * Compute a smooth 60 FPS travelling wind gust transform for trees, saplings,
 * ferns, reeds, wildflowers, and bushes anchored at their base.
 */
export function computeFoliageWindTransform(
  elapsedSec: number,
  tx: number,
  ty: number,
  kind: FoliageWindKind,
): FoliageWindTransform {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const amp = FOLIAGE_WIND_AMPLITUDE[kind];
  const wave =
    0.68 * Math.sin(t * 1.85 + tx * 0.34 + ty * 0.22) +
    0.32 * Math.sin(t * 3.55 - tx * 0.21 + ty * 0.46) +
    0.16;
  const skewX = wave * amp;
  const scaleYMul = 1 - Math.abs(skewX) * 0.14;
  return { skewX, scaleYMul };
}

/** Total duration of a fallen soldier's rising mist cloud in `fxDt` seconds (~4.7s wall time at 1x speed). */
export const DEATH_MIST_DURATION = 2.8;

export interface DeathMistPuff {
  sprite: 'smoke' | 'steam';
  offsetX: number;
  offsetY: number;
  scale: number;
  rotationRad: number;
  alpha: number;
  /** 0 = pure player color, 1 = pure white (used to tint luminous inner wisps). */
  highlightMix: number;
}

/** Linearly blend two 24-bit RGB hex colors, clamping factor to [0, 1]. */
export function mixRgbHex(baseColor: number, targetColor: number, factor: number): number {
  const f = Math.max(0, Math.min(1, factor));
  const br = (baseColor >> 16) & 0xff;
  const bg = (baseColor >> 8) & 0xff;
  const bb = baseColor & 0xff;
  const tr = (targetColor >> 16) & 0xff;
  const tg = (targetColor >> 8) & 0xff;
  const tb = targetColor & 0xff;
  const r = Math.max(0, Math.min(255, Math.round(br + (tr - br) * f)));
  const g = Math.max(0, Math.min(255, Math.round(bg + (tg - bg) * f)));
  const b = Math.max(0, Math.min(255, Math.round(bb + (tb - bb) * f)));
  return (r << 16) | (g << 8) | b;
}

/**
 * Compute staggered billowing mist puffs that rise smoothly above a fallen soldier
 * and slowly dissipate in the owning player's color.
 */
export function computeDeathMistPuffs(
  age: number,
  duration: number,
  seed: number,
): DeathMistPuff[] {
  if (duration <= 0 || age <= 0 || age >= duration) return [];
  const g = age / duration;
  const puffs: DeathMistPuff[] = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const delay = i * 0.042;
    if (g <= delay) continue;
    const span = 1 - delay;
    const p = Math.min(1, (g - delay) / span);
    const phase = (seed * 1.6180339 + i * 2.399963) % (Math.PI * 2);
    const spinDir = ((seed + i) & 1) === 0 ? 1 : -1;

    const riseEase = 1 - Math.pow(1 - p, 1.45);
    const baseY = -7 - (i % 3) * 3.0;
    const riseHeight = 56 + (i % 3) * 8 + (i >= 4 ? 6 : 0);
    const offsetY = baseY - riseEase * riseHeight;

    const spread = (i - 3.5) * (1.8 + p * 3.2);
    const sway = Math.sin(p * Math.PI * 2.0 + phase) * (2.5 + p * 4.5);
    const offsetX = spread + sway;

    const isEven = i % 2 === 0;
    const sprite: 'smoke' | 'steam' = isEven ? 'smoke' : 'steam';
    const highlightMix = isEven ? 0.04 : 0.30;
    const baseScale = isEven ? 1.95 + (i / 7) * 0.55 : 1.85 + (i / 7) * 0.60;
    const maxAlpha = isEven ? 0.96 : 0.88;

    const scale = baseScale * (0.76 + p * 1.15);
    const rotationRad = spinDir * (phase * 0.5 + p * 1.15);

    const fadeIn = smoothBlend(0, 0.12, p);
    const fadeOut = p <= 0.28 ? 1 : Math.pow(1 - (p - 0.28) / 0.72, 1.35);
    const alpha = maxAlpha * fadeIn * fadeOut;

    puffs.push({
      sprite,
      offsetX,
      offsetY,
      scale,
      rotationRad,
      alpha,
      highlightMix,
    });
  }
  return puffs;
}



// ── Per-Faction Building Mechanism Animation Kinematics (Pure, Pixi-Free) ────

export interface BuildingMillTrack {
  /** Cumulative rotor angle in radians (4-fold symmetry across 8 frames over [0, pi/2)). */
  angleRad: number;
  /** Current angular velocity in rad/s. */
  angularVel: number;
}

export interface MillRotorPose {
  frame: number; // 0..7
  nextFrame: number; // 0..7
  blend: number; // 0..1 smooth cross-frame blend
  angularVel: number;
  angleRad: number;
}

export const MILL_TARGET_SPEED_RAD_S = 1.05;
export const MILL_FRAME_COUNT = 8;

export function createBuildingMillTrack(buildingIndex: number, salt = 0): BuildingMillTrack {
  const seed = ((Math.imul(buildingIndex + 1, 2654435761) ^ salt) >>> 0) % 8;
  return {
    angleRad: seed * (Math.PI / 16),
    angularVel: 0,
  };
}

/**
 * Step a windmill rotor with physical spin-up acceleration (~1.4s), gentle
 * friction coast-down when idle, and subtle breeze rock during `breeze_sway`.
 */
export function stepMillRotor(
  track: BuildingMillTrack,
  dt: number,
  isProducing: boolean,
  idlePose?: BuildingIdlePose,
): MillRotorPose {
  const clampedDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const targetVel = isProducing ? MILL_TARGET_SPEED_RAD_S : 0;
  const accel = isProducing ? 0.78 : 0.62;
  track.angularVel += (targetVel - track.angularVel) * (1 - Math.exp(-accel * 2.1 * clampedDt));
  if (!isProducing && Math.abs(track.angularVel) < 0.008) {
    track.angularVel = 0;
  }
  track.angleRad += track.angularVel * clampedDt;

  let displayAngle = track.angleRad;
  if (!isProducing && track.angularVel < 0.05 && idlePose?.variant === 'breeze_sway') {
    // Gentle breeze gust rocking (~10° back and forth) while unmistakably idle
    displayAngle += Math.sin(idlePose.progress * Math.PI * 2) * 0.17 * idlePose.side;
  }

  const quarterTurn = Math.PI * 0.5;
  const wrapped = ((displayAngle % quarterTurn) + quarterTurn) % quarterTurn;
  const pos = (wrapped / quarterTurn) * MILL_FRAME_COUNT;
  const frame = Math.floor(pos) % MILL_FRAME_COUNT;
  const nextFrame = (frame + 1) % MILL_FRAME_COUNT;
  const blend = smoothBlend(0.15, 0.95, pos - Math.floor(pos));

  return { frame, nextFrame, blend, angularVel: track.angularVel, angleRad: displayAngle };
}

export interface SmokePuffVisual {
  spriteKey: string;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotationRad: number;
  alpha: number;
}

export function computeSmokePuffs(
  elapsedSec: number,
  seed: number,
  style: ChimneySmokeStyle,
  isProducing: boolean,
  idleFade = 1,
): SmokePuffVisual[] {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const useWisp = !isProducing || style === 'light';
  const count = isProducing ? (style === 'soot' ? 10 : style === 'warm' ? 9 : 8) : 5;
  const speed = isProducing ? (style === 'soot' ? 0.34 : style === 'warm' ? 0.30 : 0.27) : 0.22;
  const frameTotal = useWisp ? 4 : 6;
  const prefix = isProducing ? (style === 'soot' ? 'smoke_soot_' : style === 'warm' ? 'smoke_warm_' : 'smoke_wisp_') : 'smoke_wisp_';
  const clampedIdleFade = Math.max(0, Math.min(1, idleFade));
  const baseMaxAlpha = isProducing
    ? (style === 'soot' ? 0.95 : style === 'warm' ? 0.92 : 1.0)
    : 0.86 * clampedIdleFade;
  const riseH = isProducing ? (style === 'soot' ? 56 : style === 'warm' ? 50 : 42) : 30;
  const driftX = isProducing ? (style === 'soot' ? 25 : style === 'warm' ? 22 : 18) : 13;
  const baseScale = isProducing ? (style === 'soot' ? 1.32 : style === 'warm' ? 1.24 : 1.62) : 1.24;
  const growth = isProducing ? (style === 'soot' ? 1.22 : style === 'warm' ? 1.16 : 1.18) : 1.05;
  const startScale = isProducing ? (style === 'light' ? 0.60 : 0.58) : 0.56;
  const spinDir = seed % 2 === 0 ? 1 : -1;

  const out: SmokePuffVisual[] = [];
  for (let i = 0; i < count; i++) {
    const p = ((t * speed + i / count + seed * 0.17) % 1 + 1) % 1;
    const fIdx = Math.min(frameTotal - 1, Math.floor(p * frameTotal));
    const fadeIn = Math.min(1, p / 0.12);
    const fadeOut = Math.pow(Math.max(0, 1 - p), 0.58);
    out.push({
      spriteKey: `${prefix}${fIdx}`,
      offsetX: Math.pow(p, 1.22) * driftX + Math.sin(t * 1.8 + i * 1.15 + seed) * (1.2 + p * 2.6),
      offsetY: -Math.pow(p, 0.92) * riseH,
      scale: baseScale * (startScale + p * growth),
      rotationRad: spinDir * (p * 1.05 + (seed % 5) * 0.12),
      alpha: Math.min(1, baseMaxAlpha * fadeIn * fadeOut),
    });
  }
  return out;
}

export interface FireFlickerVisual {
  spriteKey: string;
  scale: number;
  alpha: number;
  glowAlpha: number;
  tint: number;
}

export function computeFireFlicker(
  elapsedSec: number,
  seed: number,
  kind: FireEmitterKind,
  isProducing: boolean,
): FireFlickerVisual {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const rate = isProducing ? 7.2 : 2.6;
  const frame = ((Math.floor(t * rate + seed * 1.3) % 4) + 4) % 4;
  const flick = Math.sin(t * 8.1 + seed) * 0.6 + Math.cos(t * 13.7 + seed * 1.9) * 0.4;
  const prefix =
    kind === 'oven'
      ? 'fire_oven_'
      : kind === 'forge' || kind === 'furnace'
        ? 'fire_forge_'
        : 'torch_flame_';
  const tint = kind === 'oven' ? 0xffcb72 : kind === 'torch' || kind === 'brazier' ? 0xffbe5e : 0xffaa48;

  if (!isProducing) {
    return {
      spriteKey: `${prefix}${frame}`,
      scale: 0.58 + flick * 0.04,
      alpha: 0.24 + flick * 0.05,
      glowAlpha: 0.16 + flick * 0.04,
      tint,
    };
  }
  return {
    spriteKey: `${prefix}${frame}`,
    scale: 0.96 + flick * 0.07,
    alpha: 0.92 + flick * 0.06,
    glowAlpha: 0.48 + flick * 0.10,
    tint,
  };
}

export interface BannerWaveVisual {
  spriteKey: string;
  skewY: number;
  scaleX: number;
}

export function computeBannerWaveFrame(elapsedSec: number, seed: number): BannerWaveVisual {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const frame = ((Math.floor(t * 5.2 + seed * 0.7) % 4) + 4) % 4;
  return {
    spriteKey: `banner_cloth_${frame}`,
    skewY: Math.sin(t * 4.8 + seed) * 0.05,
    scaleX: 0.96 + Math.cos(t * 6.4 + seed) * 0.04,
  };
}

export type MineCartPhase = 'parked_empty' | 'pushing_in' | 'underground' | 'pushing_out' | 'parked_loaded';

export interface MineCartVisual {
  /** Interpolated position along rail: 0 = outer stop, 1 = inside tunnel arch. */
  railT: number;
  /** False only when deeply hidden underground inside the mine shaft. */
  visible: boolean;
  wheelFrame: 0 | 1;
  oreKey: string | null;
  alpha: number;
  /** 0..1 warm interior fire illumination alpha for `{faction}_mine_fire_*`. */
  fireAlpha: number;
  fireFrame: number;
}

export function resourceToMineOreKey(ore: ResourceType | null | undefined): string | null {
  switch (ore) {
    case ResourceType.Coal: return 'mine_ore_coal';
    case ResourceType.IronOre: return 'mine_ore_iron';
    case ResourceType.GoldOre:
    case ResourceType.Gold: return 'mine_ore_gold';
    case ResourceType.Sulfur: return 'mine_ore_sulfur';
    case ResourceType.Stone: return 'mine_ore_stone';
    default: return null;
  }
}

export function computeMineCartVisual(
  phase: MineCartPhase | undefined,
  progress: number | undefined,
  ore: ResourceType | null | undefined,
  isProducing: boolean,
  elapsedSec: number,
  seed: number,
): MineCartVisual {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const p = Math.max(0, Math.min(1, progress ?? 0));
  const effPhase: MineCartPhase = phase ?? (isProducing ? 'underground' : 'parked_empty');
  const fireFrame = ((Math.floor(t * 6.8 + seed * 1.1) % 4) + 4) % 4;
  const flick = 0.90 + 0.10 * Math.sin(t * 7.6 + seed);

  if (effPhase === 'underground') {
    return {
      railT: 1,
      visible: false,
      wheelFrame: 0,
      oreKey: null,
      alpha: 0,
      fireAlpha: Math.min(1, 0.92 * flick),
      fireFrame,
    };
  }
  if (effPhase === 'pushing_in') {
    return {
      railT: p,
      visible: p < 0.94,
      wheelFrame: (Math.floor(p * 12) & 1) as 0 | 1,
      oreKey: null,
      alpha: p > 0.72 ? Math.max(0, 1 - (p - 0.72) / 0.24) : 1,
      fireAlpha: Math.min(1, (0.20 + p * 0.65) * flick),
      fireFrame,
    };
  }
  if (effPhase === 'pushing_out') {
    return {
      railT: p,
      visible: p < 0.94,
      wheelFrame: (Math.floor((1 - p) * 12) & 1) as 0 | 1,
      oreKey: resourceToMineOreKey(ore),
      alpha: p > 0.72 ? Math.max(0, 1 - (p - 0.72) / 0.24) : 1,
      fireAlpha: Math.min(1, (0.18 + p * 0.68) * flick),
      fireFrame,
    };
  }
  if (effPhase === 'parked_loaded') {
    return {
      railT: 0,
      visible: true,
      wheelFrame: 0,
      oreKey: resourceToMineOreKey(ore),
      alpha: 1,
      fireAlpha: isProducing ? 0.55 * flick : 0.08 * flick,
      fireFrame,
    };
  }
  // parked_empty (default idle state)
  return {
    railT: 0,
    visible: true,
    wheelFrame: 0,
    oreKey: null,
    alpha: 1,
    fireAlpha: isProducing ? 0.42 * flick : 0,
    fireFrame,
  };
}

export type FishingPhase = 'carry' | 'cast' | 'wait' | 'bite' | 'reel';

export interface FishingRigPose {
  phase: FishingPhase;
  handX: number;
  handY: number;
  rodMidX: number;
  rodMidY: number;
  rodTipX: number;
  rodTipY: number;
  lineVisible: boolean;
  lineMidX: number;
  lineMidY: number;
  lineEndX: number;
  lineEndY: number;
  bobberVisible: boolean;
  bobberSubmerge: number;
  splashStrength: number;
  waterX: number;
  waterY: number;
  fishVisible: boolean;
  fishX: number;
  fishY: number;
  fishRotRad: number;
  fishScaleMul: number;
  bodyLeanRad: number;
}

/**
 * Pure 4-phase fishing animation model in logical world px relative to the Fisherman's foot origin:
 *   - `'carry'`: walking between hut and shore with angled bamboo rod & dangling bobber
 *   - `'cast'` (`p < 0.18`): wind-up backswing -> forward whip cast -> water entry plop
 *   - `'wait'` (`0.18 <= p < 0.60`): calm floating bobber with gentle line catenary
 *   - `'bite'` (`0.60 <= p < 0.74`): rapid tugs bend rod tip down & submerge bobber
 *   - `'reel'` (`p >= 0.74`): Fisherman leans back, sweeps rod up, and reels a wriggling fish out of the water
 */
export function computeFishingRigPose(
  isWorking: boolean,
  cycleProgress: number,
  waterRelX: number,
  waterRelY: number,
  facingFlip: boolean,
  elapsedSec: number,
  unitId = 0,
): FishingRigPose {
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
  const ease = (v: number): number => {
    const t = clamp01(v);
    return t * t * (3 - 2 * t);
  };

  if (!isWorking) {
    const dir = facingFlip ? -1 : 1;
    const handX = dir * 4.5;
    const handY = -10.5;
    const sway = Math.sin(elapsedSec * 6.5 + unitId) * 0.9;
    const rodTipX = handX + dir * 13.5;
    const rodTipY = handY - 13.0 + sway;
    const rodMidX = (handX + rodTipX) * 0.5 - dir * 1.1;
    const rodMidY = (handY + rodTipY) * 0.5 - 2.0;
    const lineSway = Math.sin(elapsedSec * 5.2 + unitId * 0.7) * 1.1;
    const lineEndX = rodTipX + lineSway;
    const lineEndY = rodTipY + 5.5;
    return {
      phase: 'carry',
      handX,
      handY,
      rodMidX,
      rodMidY,
      rodTipX,
      rodTipY,
      lineVisible: true,
      lineMidX: rodTipX + lineSway * 0.45,
      lineMidY: (rodTipY + lineEndY) * 0.5,
      lineEndX,
      lineEndY,
      bobberVisible: true,
      bobberSubmerge: 0,
      splashStrength: 0,
      waterX: rodTipX,
      waterY: rodTipY,
      fishVisible: false,
      fishX: 0,
      fishY: 0,
      fishRotRad: 0,
      fishScaleMul: 0,
      bodyLeanRad: 0,
    };
  }

  const p = clamp01(cycleProgress);
  const rawLen = Math.hypot(waterRelX, waterRelY);
  const fallbackDir = facingFlip ? -1 : 1;
  const rawX = rawLen < 1e-3 ? fallbackDir * 26 : waterRelX;
  const rawY = rawLen < 1e-3 ? 12 : waterRelY;
  const normLen = rawLen < 1e-3 ? Math.hypot(rawX, rawY) : rawLen;
  const ux = rawX / normLen;
  const uy = rawY / normLen;
  const targetDist = Math.max(18, Math.min(34, normLen * 0.85));
  const waterX = ux * targetDist;
  const waterY = uy * targetDist;

  const dir = waterX >= 0 ? 1 : -1;
  const handX = dir * 4.5;
  const handY = -10.5;
  const steadyTipX = handX + ux * 17.5;
  const steadyTipY = handY - 9.5 + uy * 5.0;

  // Phase 1: Cast (wind-up backswing -> forward whip cast -> water entry plop)
  if (p < 0.18) {
    const cp = p / 0.18;
    const backTipX = handX - dir * 5.5;
    const backTipY = handY - 19.5;
    const extTipX = steadyTipX + ux * 1.5;
    const extTipY = steadyTipY - 1.5;

    if (cp < 0.38) {
      const t = ease(cp / 0.38);
      const rodTipX = steadyTipX + (backTipX - steadyTipX) * t;
      const rodTipY = steadyTipY + (backTipY - steadyTipY) * t;
      const rodMidX = (handX + rodTipX) * 0.5 - dir * (1.2 + t * 1.6);
      const rodMidY = (handY + rodTipY) * 0.5 - 2.2;
      const lineEndX = rodTipX - dir * (1.0 + t * 1.5);
      const lineEndY = rodTipY + 5.5;
      return {
        phase: 'cast',
        handX,
        handY,
        rodMidX,
        rodMidY,
        rodTipX,
        rodTipY,
        lineVisible: true,
        lineMidX: (rodTipX + lineEndX) * 0.5 - dir * 0.8,
        lineMidY: (rodTipY + lineEndY) * 0.5,
        lineEndX,
        lineEndY,
        bobberVisible: true,
        bobberSubmerge: 0,
        splashStrength: 0,
        waterX,
        waterY,
        fishVisible: false,
        fishX: 0,
        fishY: 0,
        fishRotRad: 0,
        fishScaleMul: 0,
        bodyLeanRad: -dir * 0.08 * t,
      };
    }

    if (cp < 0.72) {
      const t = ease((cp - 0.38) / 0.34);
      const rodTipX = backTipX + (extTipX - backTipX) * t;
      const rodTipY = backTipY + (extTipY - backTipY) * t;
      const rodMidX = (handX + rodTipX) * 0.5;
      const rodMidY = (handY + rodTipY) * 0.5 - 2.4;
      const startBobX = backTipX - dir * 2.5;
      const startBobY = backTipY + 5.5;
      const lineEndX = startBobX + (waterX - startBobX) * t;
      const lineEndY = startBobY + (waterY - startBobY) * t - Math.sin(t * Math.PI) * 11;
      return {
        phase: 'cast',
        handX,
        handY,
        rodMidX,
        rodMidY,
        rodTipX,
        rodTipY,
        lineVisible: true,
        lineMidX: (rodTipX + lineEndX) * 0.5,
        lineMidY: (rodTipY + lineEndY) * 0.5 - Math.sin(t * Math.PI) * 3.5,
        lineEndX,
        lineEndY,
        bobberVisible: true,
        bobberSubmerge: 0,
        splashStrength: 0,
        waterX,
        waterY,
        fishVisible: false,
        fishX: 0,
        fishY: 0,
        fishRotRad: 0,
        fishScaleMul: 0,
        bodyLeanRad: dir * 0.09 * Math.sin(t * Math.PI),
      };
    }

    const t = ease((cp - 0.72) / 0.28);
    const rodTipX = extTipX + (steadyTipX - extTipX) * t;
    const rodTipY = extTipY + (steadyTipY - extTipY) * t;
    const rodMidX = (handX + rodTipX) * 0.5;
    const rodMidY = (handY + rodTipY) * 0.5 - 2.0;
    return {
      phase: 'cast',
      handX,
      handY,
      rodMidX,
      rodMidY,
      rodTipX,
      rodTipY,
      lineVisible: true,
      lineMidX: (rodTipX + waterX) * 0.5,
      lineMidY: (rodTipY + waterY) * 0.5 + 2.4 * t,
      lineEndX: waterX,
      lineEndY: waterY,
      bobberVisible: true,
      bobberSubmerge: 0,
      splashStrength: Math.sin(t * Math.PI) * 0.78,
      waterX,
      waterY,
      fishVisible: false,
      fishX: 0,
      fishY: 0,
      fishRotRad: 0,
      fishScaleMul: 0,
      bodyLeanRad: dir * 0.03 * (1 - t),
    };
  }

  // Phase 2: Wait (calm breathing rod + floating bobber + slack catenary)
  if (p < 0.60) {
    const breath = Math.sin(elapsedSec * 2.2 + unitId) * 0.6;
    const bob = Math.sin(elapsedSec * 3.4 + unitId) * 0.75;
    const rodTipX = steadyTipX;
    const rodTipY = steadyTipY + breath;
    const lineEndX = waterX;
    const lineEndY = waterY + bob;
    return {
      phase: 'wait',
      handX,
      handY,
      rodMidX: (handX + rodTipX) * 0.5,
      rodMidY: (handY + rodTipY) * 0.5 - 2.0,
      rodTipX,
      rodTipY,
      lineVisible: true,
      lineMidX: (rodTipX + lineEndX) * 0.5,
      lineMidY: (rodTipY + lineEndY) * 0.5 + 3.0,
      lineEndX,
      lineEndY,
      bobberVisible: true,
      bobberSubmerge: 0,
      splashStrength: 0.22,
      waterX,
      waterY,
      fishVisible: false,
      fishX: 0,
      fishY: 0,
      fishRotRad: 0,
      fishScaleMul: 0,
      bodyLeanRad: 0,
    };
  }

  // Phase 3: Bite (rapid fish tugs flex rod downward and submerge bobber)
  if (p < 0.74) {
    const bp = (p - 0.60) / 0.14;
    const tug = Math.abs(Math.sin(bp * Math.PI * 3.5));
    const rodTipX = steadyTipX + ux * (tug * 1.2);
    const rodTipY = steadyTipY + 1.5 + tug * 4.8;
    const rodMidX = (handX + rodTipX) * 0.5;
    const rodMidY = (handY + rodTipY) * 0.5 - (3.2 + tug * 2.2);
    const lineEndX = waterX + Math.sin(bp * Math.PI * 7) * 1.1;
    const lineEndY = waterY + 2.4 * tug;
    return {
      phase: 'bite',
      handX,
      handY,
      rodMidX,
      rodMidY,
      rodTipX,
      rodTipY,
      lineVisible: true,
      lineMidX: (rodTipX + lineEndX) * 0.5,
      lineMidY: (rodTipY + lineEndY) * 0.5,
      lineEndX,
      lineEndY,
      bobberVisible: true,
      bobberSubmerge: 0.35 + tug * 0.65,
      splashStrength: 0.55 + tug * 0.45,
      waterX,
      waterY,
      fishVisible: false,
      fishX: 0,
      fishY: 0,
      fishRotRad: 0,
      fishScaleMul: 0,
      bodyLeanRad: dir * 0.04 * tug,
    };
  }

  // Phase 4: Reel in (fisherman leans back, sweeps rod up, pulls wriggling fish out of water)
  const rp = (p - 0.74) / 0.26;
  const eased = ease(rp);
  const rodTipX = handX + ux * (17.5 - 8.5 * eased);
  const rodTipY = steadyTipY - 10.5 * eased;
  const rodMidX = (handX + rodTipX) * 0.5 + ux * (2.2 * Math.sin(rp * Math.PI));
  const rodMidY = (handY + rodTipY) * 0.5 - (3.4 + 2.6 * Math.sin(rp * Math.PI));
  const fishX = waterX + (handX - waterX) * eased;
  const fishY = waterY + (handY - 2 - waterY) * eased - Math.sin(rp * Math.PI) * 13.5;
  const fishScaleMul = 0.45 + 0.55 * Math.min(1, rp / 0.22);
  const fishRotRad = Math.sin(rp * Math.PI * 6) * 0.36 + (dir > 0 ? -0.32 : 0.32);

  return {
    phase: 'reel',
    handX,
    handY,
    rodMidX,
    rodMidY,
    rodTipX,
    rodTipY,
    lineVisible: true,
    lineMidX: (rodTipX + fishX) * 0.5,
    lineMidY: (rodTipY + fishY - 1.5) * 0.5,
    lineEndX: fishX,
    lineEndY: fishY - 1.5,
    bobberVisible: false,
    bobberSubmerge: 0,
    splashStrength: rp < 0.55 ? 1 - rp / 0.55 : 0,
    waterX,
    waterY,
    fishVisible: true,
    fishX,
    fishY,
    fishRotRad,
    fishScaleMul,
    bodyLeanRad: -dir * 0.11 * Math.sin(rp * Math.PI),
  };
}

/** World scale for the 36×32 @2x painted open medieval book prop (`units_common_atlas`). */
export const IDLE_BOOK_SCALE = 0.48;
/** Ground foot anchor inside the 84×104 @2x painted jump-rope frames (`88 / 104`). */
export const IDLE_ROPE_ANCHOR_Y = 88 / 104;

export interface IdleBookVisual {
  visible: boolean;
  spriteKey: 'idle_book_0' | 'idle_book_1' | 'idle_book_2';
  offsetX: number;
  offsetY: number;
  rotationRad: number;
  alpha: number;
  inFront: boolean;
}

export interface IdleJumpRopeVisual {
  visible: boolean;
  ropeKey:
    | 'idle_rope_rest'
    | 'idle_rope_0'
    | 'idle_rope_1'
    | 'idle_rope_2'
    | 'idle_rope_3'
    | 'idle_rope_4'
    | 'idle_rope_5'
    | 'idle_rope_6'
    | 'idle_rope_7';
  frameIndex: number;
  inFront: boolean;
  alpha: number;
  handlesAlpha: number;
  wristOffsetX: number;
  wristOffsetY: number;
}

/** Use the arms-raised `settler_carry` pose while an unburdened civilian settler reads a book. */
export function usesCarryPostureForIdleQuirk(
  kind: UnitKind,
  idleVariant: SettlerIdleVariant,
  carrying: boolean,
): boolean {
  return !carrying && kind === UnitKind.Settler && idleVariant === 'reading_book';
}

/** Compute sprite frame, palm-cradled placement, and Y-sort layer for `reading_book`. */
export function computeIdleBookVisual(
  pose: Pick<UnitVisualPose, 'idleProgress' | 'facingFlip' | 'backFacing' | 'rotationRad'>,
  usesCarryPosture: boolean,
): IdleBookVisual {
  const p = Math.max(0, Math.min(1, pose.idleProgress));
  const fade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12);
  if (fade <= 0.04) {
    return {
      visible: false,
      spriteKey: 'idle_book_0',
      offsetX: 0,
      offsetY: 0,
      rotationRad: 0,
      alpha: 0,
      inFront: !pose.backFacing,
    };
  }

  let spriteKey: IdleBookVisual['spriteKey'] = 'idle_book_0';
  if ((p >= 0.40 && p < 0.50) || (p >= 0.72 && p < 0.78)) {
    spriteKey = 'idle_book_1';
  } else if ((p >= 0.50 && p < 0.60) || (p >= 0.78 && p < 0.84)) {
    spriteKey = 'idle_book_2';
  }

  const dir = pose.facingFlip ? -1 : 1;
  if (pose.backFacing) {
    return {
      visible: true,
      spriteKey,
      offsetX: dir * 1.4,
      offsetY: -8.2,
      rotationRad: dir * -0.04 + pose.rotationRad * 0.4,
      alpha: fade * 0.75,
      inFront: false,
    };
  }

  return {
    visible: true,
    spriteKey,
    offsetX: dir * (usesCarryPosture ? 2.0 : 2.6),
    offsetY: usesCarryPosture ? -8.3 : -8.4,
    rotationRad: dir * 0.05 + pose.rotationRad * 0.55,
    alpha: fade,
    inFront: true,
  };
}

/**
 * Compute braided jump-rope phase frame, wrist handle sway, and true front/behind
 * depth-sort flag synchronized to the 4 rhythmic skips in `stepUnitMotionTrack`.
 */
export function computeIdleJumpRopeVisual(
  pose: Pick<UnitVisualPose, 'idleProgress' | 'backFacing'>,
): IdleJumpRopeVisual {
  const p = Math.max(0, Math.min(1, pose.idleProgress));
  const fade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12);
  if (fade <= 0.04) {
    return {
      visible: false,
      ropeKey: 'idle_rope_rest',
      frameIndex: -1,
      inFront: pose.backFacing,
      alpha: 0,
      handlesAlpha: 0,
      wristOffsetX: 0,
      wristOffsetY: 0,
    };
  }

  const activeStart = 0.12;
  const activeEnd = 0.88;
  const skips = 4;
  if (p < activeStart || p > activeEnd) {
    return {
      visible: true,
      ropeKey: 'idle_rope_rest',
      frameIndex: -1,
      inFront: pose.backFacing,
      alpha: fade,
      handlesAlpha: fade,
      wristOffsetX: 0,
      wristOffsetY: 0,
    };
  }

  const lp = ((p - activeStart) / (activeEnd - activeStart)) * skips;
  const frac = lp - Math.floor(lp);
  const frameIndex = Math.floor(frac * 8) % 8;
  const baseInFront = frameIndex >= 1 && frameIndex <= 4;
  const inFront = pose.backFacing ? !baseInFront : baseInFront;
  const theta = frac * Math.PI * 2;

  return {
    visible: true,
    ropeKey: `idle_rope_${frameIndex}` as IdleJumpRopeVisual['ropeKey'],
    frameIndex,
    inFront,
    alpha: fade,
    handlesAlpha: fade,
    wristOffsetX: Math.sin(theta) * 0.45,
    wristOffsetY: -Math.cos(theta) * 0.45,
  };
}

export type RanchAnimalState = 'idle' | 'graze' | 'walk';

export interface RanchAnimalTrack {
  u: number;
  v: number;
  targetU: number;
  targetV: number;
  facingX: -1 | 1;
  state: RanchAnimalState;
  stateTimer: number;
  stateDuration: number;
  animPhase: number;
  hopPhase: number;
  hopCooldown: number;
  alpha: number;
  isYoung: boolean;
  scaleMul: number;
}

export interface RanchHerdTrack {
  rngState: number;
  animals: RanchAnimalTrack[];
}

export interface RanchAnimalPose {
  x: number;
  y: number;
  facingX: -1 | 1;
  state: RanchAnimalState;
  spriteKey: string;
  nextSpriteKey: string | null;
  crossfade: number;
  bobY: number;
  scaleMul: number;
  rotationRad: number;
  alpha: number;
  isYoung: boolean;
}

/** Map a livestock ranch `BuildingType` to its painted animal sprite species. */
export function ranchAnimalSpeciesForBuilding(kind: BuildingType): RanchAnimalSpecies {
  switch (kind) {
    case BuildingType.GoatRanch:
      return 'goat';
    case BuildingType.PigRanch:
      return 'pig';
    case BuildingType.GooseRanch:
      return 'goose';
    case BuildingType.SheepRanch:
      return 'sheep';
    case BuildingType.DonkeyRanch:
    default:
      return 'goat';
  }
}

/** Bilinearly sample a local building offset inside a 4-corner convex paddock floor quad. */
export function samplePaddockPoint(
  paddock: RanchPaddockSpec,
  u: number,
  v: number,
): { x: number; y: number } {
  const cu = Math.max(0, Math.min(1, u));
  const cv = Math.max(0, Math.min(1, v));
  const [p0, p1, p2, p3] = paddock.corners;
  const topX = p0.x * (1 - cu) + p1.x * cu;
  const topY = p0.y * (1 - cu) + p1.y * cu;
  const botX = p3.x * (1 - cu) + p2.x * cu;
  const botY = p3.y * (1 - cu) + p2.y * cu;
  return {
    x: topX * (1 - cv) + botX * cv,
    y: topY * (1 - cv) + botY * cv,
  };
}

function nextHerdRand(state: number): { value: number; nextState: number } {
  const next = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return { value: next / 4294967296, nextState: next };
}

function pickSeparatedTarget(
  track: RanchHerdTrack,
  selfIndex: number,
): { u: number; v: number } {
  const self = track.animals[selfIndex];
  let bestU = 0.5;
  let bestV = 0.5;
  let bestScore = -Infinity;
  const minUv = 0.12;
  const spanUv = 0.76;

  for (let attempt = 0; attempt < 8; attempt++) {
    const ru = nextHerdRand(track.rngState);
    track.rngState = ru.nextState;
    const rv = nextHerdRand(track.rngState);
    track.rngState = rv.nextState;
    const cu = minUv + ru.value * spanUv;
    const cv = minUv + rv.value * spanUv;
    const travel = Math.hypot(cu - self.u, cv - self.v);
    let minPeer = Infinity;
    for (let j = 0; j < track.animals.length; j++) {
      if (j === selfIndex) continue;
      const other = track.animals[j];
      const d = Math.hypot(cu - other.targetU, cv - other.targetV);
      if (d < minPeer) minPeer = d;
    }
    const travelBonus = travel >= 0.24 ? 0.35 : travel;
    const score = Math.min(0.65, minPeer) + travelBonus;
    if (score > bestScore) {
      bestScore = score;
      bestU = cu;
      bestV = cv;
    }
  }
  return { u: bestU, v: bestV };
}

/** Create a deterministic staggered herd track inside a ranch paddock. */
export function createRanchHerdTrack(
  buildingIndex: number,
  paddock: RanchPaddockSpec,
  seed = 0x5c3a1,
): RanchHerdTrack {
  let rng = (Math.imul(buildingIndex + 1, 2654435761) ^ Math.imul(seed | 0, 1597334677)) >>> 0;
  const rand = (): number => {
    const r = nextHerdRand(rng);
    rng = r.nextState;
    return r.value;
  };

  const total = Math.max(1, paddock.activeCount);
  const baseCount = Math.max(1, Math.min(total, paddock.baseCount));
  const animals: RanchAnimalTrack[] = [];
  const initStates: readonly RanchAnimalState[] = ['graze', 'idle', 'walk', 'graze'];

  for (let i = 0; i < total; i++) {
    const angle = (i / total) * Math.PI * 2 + rand() * 0.45;
    const u = Math.max(0.14, Math.min(0.86, 0.5 + Math.cos(angle) * 0.28));
    const v = Math.max(0.14, Math.min(0.86, 0.5 + Math.sin(angle) * 0.26));
    const st = initStates[i % initStates.length];
    const isYoung = total > 1 && i === total - 1;
    const dur =
      st === 'graze' ? 2.2 + rand() * 2.2 : st === 'idle' ? 1.6 + rand() * 1.6 : 1.5 + rand() * 1.0;

    animals.push({
      u,
      v,
      targetU: u,
      targetV: v,
      facingX: rand() < 0.5 ? -1 : 1,
      state: st,
      stateTimer: rand() * dur * 0.5,
      stateDuration: dur,
      animPhase: rand() * Math.PI * 2,
      hopPhase: 0,
      hopCooldown: 2.5 + rand() * 4.5,
      alpha: i < baseCount ? 1 : 0,
      isYoung,
      scaleMul: isYoung ? 0.74 : 0.94 + rand() * 0.10,
    });
  }

  const track: RanchHerdTrack = { rngState: rng, animals };
  for (let i = 0; i < animals.length; i++) {
    if (animals[i].state === 'walk') {
      const next = pickSeparatedTarget(track, i);
      animals[i].targetU = next.u;
      animals[i].targetV = next.v;
    }
  }
  return track;
}

/**
 * Advance all herd animals inside a ranch paddock and return visible poses
 * sorted back-to-front by local `y`.
 */
export function stepRanchHerd(
  track: RanchHerdTrack,
  dt: number,
  paddock: RanchPaddockSpec,
  species: RanchAnimalSpecies,
  isProducing: boolean,
): RanchAnimalPose[] {
  const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const baseCount = Math.max(1, Math.min(track.animals.length, paddock.baseCount));
  const poses: RanchAnimalPose[] = [];

  for (let i = 0; i < track.animals.length; i++) {
    const a = track.animals[i];

    // Smoothly fade bonus young livestock in while producing and out when idle
    const targetAlpha = i < baseCount || isProducing ? 1 : 0;
    const fadeRate = safeDt * 1.4;
    if (a.alpha < targetAlpha) {
      a.alpha = Math.min(targetAlpha, a.alpha + fadeRate);
    } else if (a.alpha > targetAlpha) {
      a.alpha = Math.max(targetAlpha, a.alpha - fadeRate);
    }

    a.stateTimer += safeDt;

    const prevPos = samplePaddockPoint(paddock, a.u, a.v);
    let bobY = 0;
    let rotationRad = 0;
    let rateHz = 1.5;

    if (a.state === 'walk') {
      const du = a.targetU - a.u;
      const dv = a.targetV - a.v;
      const dist = Math.hypot(du, dv);
      const baseSpeed = isProducing ? 0.30 : 0.19;
      const speed = baseSpeed * (a.isYoung ? 1.22 : 1.0);
      const step = speed * safeDt;
      rateHz = isProducing ? 4.8 : 3.6;

      if (dist <= step || dist < 0.015) {
        a.u = Math.max(0.12, Math.min(0.88, a.targetU));
        a.v = Math.max(0.12, Math.min(0.88, a.targetV));
        const rNext = nextHerdRand(track.rngState);
        track.rngState = rNext.nextState;
        const rDur = nextHerdRand(track.rngState);
        track.rngState = rDur.nextState;
        if (rNext.value < 0.60) {
          a.state = 'graze';
          a.stateDuration = 2.2 + rDur.value * 2.2;
        } else {
          a.state = 'idle';
          a.stateDuration = 1.6 + rDur.value * 1.6;
        }
        a.stateTimer = 0;
      } else {
        a.u = Math.max(0.12, Math.min(0.88, a.u + (du / dist) * step));
        a.v = Math.max(0.12, Math.min(0.88, a.v + (dv / dist) * step));
      }

      const nextPos = samplePaddockPoint(paddock, a.u, a.v);
      const dx = nextPos.x - prevPos.x;
      if (Math.abs(dx) > 0.01) {
        a.facingX = dx >= 0 ? 1 : -1;
      }
      bobY = -Math.abs(Math.sin(a.animPhase * Math.PI)) * (a.isYoung ? 1.35 : 0.95);
      rotationRad = Math.sin(a.animPhase * Math.PI) * 0.045 * a.facingX;
    } else if (a.state === 'graze') {
      rateHz = isProducing ? 2.8 : 2.2;
      if (a.stateTimer >= a.stateDuration) {
        const rNext = nextHerdRand(track.rngState);
        track.rngState = rNext.nextState;
        const rDur = nextHerdRand(track.rngState);
        track.rngState = rDur.nextState;
        a.stateTimer = 0;
        if (rNext.value < 0.58) {
          const next = pickSeparatedTarget(track, i);
          a.targetU = next.u;
          a.targetV = next.v;
          a.state = 'walk';
          a.stateDuration = 2.5;
        } else {
          a.state = 'idle';
          a.stateDuration = 1.6 + rDur.value * 1.6;
        }
      }
    } else {
      // idle
      rateHz = 1.5;
      if (a.stateTimer >= a.stateDuration) {
        const next = pickSeparatedTarget(track, i);
        a.targetU = next.u;
        a.targetV = next.v;
        a.state = 'walk';
        a.stateTimer = 0;
        a.stateDuration = 2.5;
      }
    }

    // Playful little goat hop now and then (especially lively for young kids!)
    if (species === 'goat' && a.alpha > 0.2) {
      if (a.hopPhase > 0) {
        a.hopPhase += safeDt * 2.8;
        if (a.hopPhase >= 1) {
          a.hopPhase = 0;
        } else {
          bobY -= Math.sin(a.hopPhase * Math.PI) * (a.isYoung ? 3.2 : 2.4);
          rotationRad += Math.sin(a.hopPhase * Math.PI * 2) * 0.09 * a.facingX;
        }
      } else {
        a.hopCooldown -= safeDt * (isProducing ? 1.4 : 0.85);
        if (a.hopCooldown <= 0 && a.state !== 'graze') {
          a.hopPhase = 0.01;
          const rCd = nextHerdRand(track.rngState);
          track.rngState = rCd.nextState;
          a.hopCooldown = 3.2 + rCd.value * 5.0;
        }
      }
    }

    a.animPhase += safeDt * rateHz;
    if (a.alpha <= 0.02) continue;

    const cycle = a.animPhase % 2;
    const f0 = cycle < 1 ? 0 : 1;
    const f1 = f0 === 0 ? 1 : 0;
    const frac = cycle < 1 ? cycle : cycle - 1;
    const crossfade = frac > 0.55 ? (frac - 0.55) / 0.45 : 0;

    const pos = samplePaddockPoint(paddock, a.u, a.v);
    poses.push({
      x: pos.x,
      y: pos.y,
      facingX: a.facingX,
      state: a.state,
      spriteKey: `ranch_${species}_${a.state}_${f0}`,
      nextSpriteKey: crossfade > 0.06 ? `ranch_${species}_${a.state}_${f1}` : null,
      crossfade,
      bobY,
      scaleMul: a.scaleMul,
      rotationRad,
      alpha: a.alpha,
      isYoung: a.isYoung,
    });
  }

  poses.sort((p1, p2) => p1.y - p2.y);
  return poses;
}

