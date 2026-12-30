import { BuildingType, ResourceType } from '../../economy/types';
import { GameLoop } from '../../game/GameLoop';
import { Map as GameMap } from '../../game/Map';
import { UnitKind, UnitState } from '../../game/types';
import {
  BASE_ANIM_PACE,
  GROUND_WARE_SCALE,
  GROUND_WARE_VISUAL_CENTER_DY,
  GUARD_TOWER_ROOF_SLOTS,
  computeBuildingAnimationState,
  computeBuildingIndicatorAnchors,
  computeBuildingWorldIndicators,
  computeFallingTreePose,
  computeFishingRigPose,
  computeGuardTowerRoofArcherPose,
  computeSproutSaplingScale,
  createUnitMotionTrack,
  getGroundWareSlotOffset,
  getGuardTowerRoofArcherSlot,
  resolveCropSpriteKey,
  resolveGroundWareRenderTile,
  resolveSettlerRole,
  resolveRankedUnitRole,
  resolveUnitSpriteKey,
  resolveVeinSignSpriteKey,
  stepUnitMotionTrack,
} from '../IsoAnimationMath';
import { isoDepth, tileToIso } from '../IsoProjection';

describe('Calm GameLoop Base Speed (2.5 Hz)', () => {
  test('BASE_TICK_INTERVAL is 0.4s (2.5 ticks/sec), BASE_ANIM_PACE is 0.6, and getTickAlpha interpolates [0..1)', () => {
    expect(GameLoop.BASE_TICK_INTERVAL).toBeCloseTo(0.4, 6);
    expect(BASE_ANIM_PACE).toBeCloseTo(0.6, 6);

    const map = new GameMap(20, 20);
    const loop = new GameLoop(map);
    loop.state.isPaused = false;

    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0, 5);

    // At 1x speed, 0.20s is half a tick — should not fire a tick yet
    loop.update(0.2);
    expect(loop.state.ticks).toBe(0);
    expect(loop.getTickAlpha()).toBeCloseTo(0.5, 5);

    // Another 0.21s advances past 0.40s -> triggers exactly 1 tick at 1x speed
    loop.update(0.21);
    expect(loop.state.ticks).toBe(1);
    expect(loop.getTickAlpha()).toBeGreaterThanOrEqual(0);
    expect(loop.getTickAlpha()).toBeLessThan(0.1);

    // At 2x speed, 0.21s reaches 0.42s simulated time -> triggers 1 tick
    loop.setGameSpeed(2.0);
    loop.update(0.21);
    expect(loop.state.ticks).toBe(2);
  });
});

describe('IsoAnimationMath', () => {
  test('stepUnitMotionTrack interpolates smoothly across ticks, steps 8 walk frames without double-bounce, and emits footfalls', () => {
    const track = createUnitMotionTrack(10, 10, 1);

    // Same tick midpoint stays cleanly at initial position
    const p0 = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0.5, 0.1, 7);
    expect(p0.renderX).toBe(10);
    expect(p0.renderY).toBe(10);
    expect(p0.idleFrame).toBeGreaterThanOrEqual(0);
    expect(p0.idleFrame).toBeLessThanOrEqual(1);

    // Tick 2 advances position by 1 tile SE (+x, +y)
    const mid = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, 0.5, 0.25, 7);
    expect(mid.renderX).toBeCloseTo(10.5, 4);
    expect(mid.renderY).toBeCloseTo(10.5, 4);
    expect(mid.walkFrame).toBeGreaterThanOrEqual(0);
    expect(mid.walkFrame).toBeLessThan(8);
    // Atlas already encodes stride bob; runtime bobY stays calm without double-bouncing
    expect(Math.abs(mid.bobY)).toBeLessThanOrEqual(0.5);

    // Advance sub-tick alpha across stride threshold -> should emit footstep event cleanly
    let sawFootstep = mid.steppedNow;
    for (let a = 0.6; a <= 1.0; a += 0.1) {
      const p = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, a, 0.35, 7);
      if (p.steppedNow) sawFootstep = true;
    }
    // Continue one more full tile in tick 3 to guarantee crossing a stride boundary
    const pNext = stepUnitMotionTrack(track, 12, 12, UnitState.Moving, 3, 1.0, 0.5, 7);
    if (pNext.steppedNow) sawFootstep = true;
    expect(sawFootstep).toBe(true);
  });

  test('stepUnitMotionTrack computes 6-frame work/combat cycles and smoothly turns toward aim targets', () => {
    const track = createUnitMotionTrack(10, 10, 1);
    // Target to upper-left NW (8, 10): sx = -2 < 0, sy = -2 < 0 -> backFacing & facingFlip
    const nw = stepUnitMotionTrack(track, 10, 10, UnitState.Working, 1, 0, 0.4, 0, 8, 10, 'woodcutter', 'axe');
    expect(nw.backFacing).toBe(true);
    expect(nw.facingFlip).toBe(true);
    expect(nw.workFrame).toBeGreaterThanOrEqual(0);
    expect(nw.workFrame).toBeLessThan(6);

    // Turn smoothly over time toward lower-left SW (10, 12): sx = -2 < 0, sy = +2 >= 0 -> front + facingFlip
    let sw = nw;
    for (let i = 1; i <= 12; i++) {
      sw = stepUnitMotionTrack(track, 10, 10, UnitState.Fighting, 1, 0, 0.4 + i * 0.05, 0, 10, 12, 'swordsman');
    }
    expect(sw.backFacing).toBe(false);
    expect(sw.facingFlip).toBe(true);
  });

  test('computeBuildingAnimationState gates indoor workshops on active inputs, workers & pause flags', () => {
    const activeSawmill = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 8,
      productionProgress: 0.4,
      workerInside: true,
      doorOpenTimer: 4,
    });
    expect(activeSawmill.mechanismKind).toBe('sawmill');
    expect(activeSawmill.isProducing).toBe(true);
    expect(activeSawmill.windowLit).toBe(true);
    expect(activeSawmill.doorOpen).toBe(true);

    const starvedSawmill = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0,
      workerInside: false,
      doorOpenTimer: 0,
    });
    expect(starvedSawmill.isProducing).toBe(false);
    expect(starvedSawmill.windowLit).toBe(false);

    const pausedTargetMill = computeBuildingAnimationState({
      kind: BuildingType.Mill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: true,
      assignedSettlers: [2],
      productionCounter: 10,
      productionProgress: 0.5,
      workerInside: true,
      doorOpenTimer: 0,
    });
    expect(pausedTargetMill.isProducing).toBe(false);

    const constructionSite = computeBuildingAnimationState(
      {
        kind: BuildingType.Bakery,
        constructionProgress: 0.5,
        isActive: false,
        targetPaused: false,
        assignedSettlers: [],
        productionCounter: 0,
        productionProgress: 0,
        workerInside: false,
        doorOpenTimer: 0,
      },
      true,
    );
    expect(constructionSite.isConstructing).toBe(true);
    expect(constructionSite.mechanismKind).toBe('construction');
    expect(constructionSite.isProducing).toBe(true);
  });

  test('computeFallingTreePose & computeSproutSaplingScale produce smooth non-NaN arcs', () => {
    const start = computeFallingTreePose(0, 1.4);
    const hit = computeFallingTreePose(0.9, 1.4);
    const fade = computeFallingTreePose(1.35, 1.4);

    expect(start.angleRad).toBeCloseTo(0, 4);
    expect(start.impactProgress).toBe(0);
    expect(hit.angleRad).toBeGreaterThan(1.2);
    expect(hit.impactProgress).toBeGreaterThan(0);
    expect(fade.alpha).toBeLessThan(0.5);

    expect(computeSproutSaplingScale(0, 0.9)).toBeCloseTo(0.2, 4);
    expect(computeSproutSaplingScale(0.495, 0.9)).toBeGreaterThan(1.0);
    expect(computeSproutSaplingScale(0.9, 0.9)).toBeCloseTo(1.0, 4);
  });

  test('world scale constants keep settlers, wares, and wildlife proportioned to buildings', async () => {
    const {
      UNIT_WORLD_SCALE,
      CARRIED_WARE_SCALE,
      GROUND_WARE_SCALE,
      WILDLIFE_GRAZER_SCALE,
      WILDLIFE_BUTTERFLY_SCALE,
      WILDLIFE_BIRD_SCALE,
    } = await import('../IsoAnimationMath');

    const settlerPx = 34 * UNIT_WORLD_SCALE;
    const smallHouseRatio = settlerPx / 83.5;
    const castleRatio = settlerPx / 131;

    expect(smallHouseRatio).toBeGreaterThanOrEqual(0.18);
    expect(smallHouseRatio).toBeLessThanOrEqual(0.25);
    expect(castleRatio).toBeGreaterThanOrEqual(0.13);
    expect(castleRatio).toBeLessThanOrEqual(0.17);

    expect(CARRIED_WARE_SCALE).toBeGreaterThan(0.5);
    expect(CARRIED_WARE_SCALE).toBeLessThan(0.8);
    expect(GROUND_WARE_SCALE).toBeGreaterThan(0.5);
    expect(GROUND_WARE_SCALE).toBeLessThan(0.8);

    expect(26 * WILDLIFE_GRAZER_SCALE).toBeLessThan(settlerPx);
    expect(21 * WILDLIFE_BUTTERFLY_SCALE).toBeLessThan(10);
    expect(WILDLIFE_BIRD_SCALE).toBeGreaterThan(0.4);
    expect(WILDLIFE_BIRD_SCALE).toBeLessThan(0.7);
  });

  test('idle settlers cycle randomly across classic Settlers IV vignettes without immediate repeats and reset on move', async () => {
    const { SETTLER_IDLE_QUIRKS, getSettlerRoleSpec } = await import('../IsoAnimationMath');
    const seenVariants = new Set<string>();
    const seenFx = new Set<string>();
    const seenIdleFrames = new Set<number>();
    let sawRotation = false;

    // Sample across civilian settler + builder so all 9 idle quirks (including inspect_gear & rope_jumping) are exercised
    for (let u = 1; u <= 16; u++) {
      const role = u <= 10 ? 'settler' : 'builder';
      const track = createUnitMotionTrack(5 + u, 8, 1, u * 997);
      let t = 0;
      for (let step = 0; step < 320; step++) {
        t += 0.25;
        const pose = stepUnitMotionTrack(track, 5 + u, 8, UnitState.Idle, 1, 0, t, u, null, null, role);
        seenVariants.add(pose.idleVariant);
        seenIdleFrames.add(pose.idleFrame);
        if (pose.idleFx !== 'none') seenFx.add(pose.idleFx);
        if (Math.abs(pose.rotationRad) > 0.01) sawRotation = true;
      }
    }

    for (const q of SETTLER_IDLE_QUIRKS) {
      expect(seenVariants.has(q)).toBe(true);
    }
    expect(seenVariants.has('breathe')).toBe(true);
    expect(seenIdleFrames.size).toBe(2);
    expect(seenFx.has('bubblegum')).toBe(true);
    expect(seenFx.has('book')).toBe(true);
    expect(seenFx.has('jumprope')).toBe(true);
    expect(seenFx.has('whistle')).toBe(true);
    expect(seenFx.has('pebble')).toBe(true);
    expect(seenFx.has('sweat')).toBe(true);
    expect(sawRotation).toBe(true);

    // Armored swordsmen use their disciplined military idle pool (no jump rope)
    expect(getSettlerRoleSpec('swordsman').idlePool).not.toContain('rope_jumping');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('rope_jumping');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('chewing_gum');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('reading_book');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('whistling');
    expect(getSettlerRoleSpec('settler').idlePool).toContain('loitering');

    // Explicitly verify a single unit never triggers the exact same quirk twice in consecutive quirk transitions
    const single = createUnitMotionTrack(12, 12, 1, 42);
    const quirkSequence: string[] = [];
    let wasBreathe = true;
    for (let step = 1; step <= 420; step++) {
      const pose = stepUnitMotionTrack(single, 12, 12, UnitState.Idle, 1, 0, step * 0.2, 1, null, null, 'settler');
      if (pose.idleVariant !== 'breathe' && wasBreathe) {
        quirkSequence.push(pose.idleVariant);
        wasBreathe = false;
      } else if (pose.idleVariant === 'breathe') {
        wasBreathe = true;
      }
    }
    expect(quirkSequence.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < quirkSequence.length; i++) {
      expect(quirkSequence[i]).not.toBe(quirkSequence[i - 1]);
    }

    // Switching to Moving resets back to neutral breathe & smoothly damps rotation toward 0
    let movingPose = stepUnitMotionTrack(single, 13, 12, UnitState.Moving, 2, 0.5, 85, 1, null, null, 'settler');
    for (let k = 1; k <= 8; k++) {
      movingPose = stepUnitMotionTrack(single, 13 + k * 0.1, 12, UnitState.Moving, 2, 0.5, 85 + k * 0.08, 1, null, null, 'settler');
    }
    expect(movingPose.idleVariant).toBe('breathe');
    expect(Math.abs(movingPose.rotationRad)).toBeLessThan(0.01);
    expect(movingPose.idleFx).toBe('none');
  });

  test('idle production buildings pick context-appropriate random variants and reset when producing', async () => {
    const {
      pickAllowedBuildingIdleVariants,
      createBuildingIdleTrack,
      stepBuildingIdleTrack,
    } = await import('../IsoAnimationMath');

    const waterPool = pickAllowedBuildingIdleVariants('waterworks', BuildingType.Waterworks);
    expect(waterPool).not.toContain('chimney_wisp');
    expect(waterPool).toContain('breeze_sway');
    expect(waterPool).toContain('roof_bird');

    const bakeryPool = pickAllowedBuildingIdleVariants('bakery', BuildingType.Bakery);
    expect(bakeryPool).toContain('chimney_wisp');
    expect(bakeryPool).toContain('ember_breathe');

    const millPool = pickAllowedBuildingIdleVariants('mill', BuildingType.Mill);
    expect(millPool).toContain('breeze_sway');
    expect(millPool).toContain('roof_bird');

    // Multiple staggered idle buildings visit distinct variants without repeating back-to-back
    const track = createBuildingIdleTrack(3, 1337);
    const transitions: string[] = [];
    let prevActive: string | null = null;
    for (let step = 0; step < 260; step++) {
      const pose = stepBuildingIdleTrack(track, step * 0.25, 'bakery', BuildingType.Bakery, false);
      expect(pose.progress).toBeGreaterThanOrEqual(0);
      expect(pose.progress).toBeLessThanOrEqual(1);
      if (pose.variant !== 'calm' && pose.variant !== prevActive) {
        transitions.push(pose.variant);
        prevActive = pose.variant;
      } else if (pose.variant === 'calm') {
        prevActive = null;
      }
    }
    expect(new Set(transitions).size).toBeGreaterThanOrEqual(3);

    // Another building ID starts staggered cleanly
    const trackB = createBuildingIdleTrack(9, 1337);
    expect(trackB.duration).not.toBe(createBuildingIdleTrack(3, 1337).duration);

    // Active production immediately returns non-residence workshops to 'calm'
    const activeReset = stepBuildingIdleTrack(track, 70, 'bakery', BuildingType.Bakery, true);
    expect(activeReset.variant).toBe('calm');
    expect(activeReset.progress).toBe(0);
  });

  test('workerDriven workshops gate isProducing strictly on activelyProducing and expose doorOpenProgress', () => {
    const walking = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0,
      workerInside: false,
      doorOpenTimer: 2,
      doorOpenProgress: 0.5,
      workerDriven: true,
      activelyProducing: false,
    });
    expect(walking.isProducing).toBe(false);
    expect(walking.doorOpen).toBe(true);
    expect(walking.doorOpenProgress).toBeCloseTo(0.5, 5);

    const working = computeBuildingAnimationState({
      kind: BuildingType.Sawmill,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [1],
      productionCounter: 0,
      productionProgress: 0.4,
      workerInside: false,
      doorOpenTimer: 0,
      doorOpenProgress: 0,
      workerDriven: true,
      activelyProducing: true,
    });
    expect(working.isProducing).toBe(true);
    expect(working.doorOpen).toBe(false);
    expect(working.doorOpenProgress).toBe(0);
  });

  test('Residences gate isProducing on active settler spawning and reflect doorOpenTimer', () => {
    const idle = computeBuildingAnimationState({
      kind: BuildingType.SmallResidence,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [],
      productionCounter: 0,
      productionProgress: 0,
      workerInside: false,
      doorOpenTimer: 0,
      activelyProducing: false,
    });
    expect(idle.isProducing).toBe(false);
    expect(idle.doorOpen).toBe(false);
    expect(idle.doorOpenProgress).toBe(0);

    const spawning = computeBuildingAnimationState({
      kind: BuildingType.SmallResidence,
      constructionProgress: 1.0,
      isActive: true,
      targetPaused: false,
      assignedSettlers: [],
      productionCounter: 3,
      productionProgress: 0.5,
      workerInside: true,
      doorOpenTimer: 4,
      activelyProducing: true,
    });
    expect(spawning.isProducing).toBe(true);
    expect(spawning.productionProgress).toBeCloseTo(0.5, 5);
    expect(spawning.windowLit).toBe(true);
    expect(spawning.doorOpen).toBe(true);
    expect(spawning.doorOpenProgress).toBeCloseTo(1, 5);

    const paused = computeBuildingAnimationState({
      kind: BuildingType.SmallResidence,
      constructionProgress: 1.0,
      isActive: false,
      targetPaused: false,
      assignedSettlers: [],
      productionCounter: 3,
      productionProgress: 0.5,
      workerInside: false,
      doorOpenTimer: 0,
      activelyProducing: false,
    });
    expect(paused.isProducing).toBe(false);
    expect(paused.windowLit).toBe(false);
  });

  test('computeBuildingWorldIndicators drives Settlers 2 pause badge, hourglass waiting badge, progress bar and building names', () => {
    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: false,
        isProducing: false,
        productionProgress: 0.4,
        showProductionBars: true,
        healthStatus: 'no_inputs',
      }),
    ).toEqual({
      showPauseBadge: true,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: true,
      progress: 0,
    });

    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: true,
        isProducing: true,
        productionProgress: 0.65,
        showProductionBars: true,
        healthStatus: 'working',
      }),
    ).toEqual({
      showPauseBadge: false,
      showWaitingBadge: false,
      showProgressBar: true,
      showBuildingName: true,
      progress: 0.65,
    });

    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: true,
        isProducing: true,
        productionProgress: 0.65,
        showProductionBars: false,
        showBuildingNames: false,
      }),
    ).toEqual({
      showPauseBadge: false,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: false,
      progress: 0,
    });

    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: true,
        isProducing: true,
        productionProgress: 0.01,
        showProductionBars: true,
      }),
    ).toEqual({
      showPauseBadge: false,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: true,
      progress: 0,
    });

    // Foreign buildings never show local overlays or labels
    expect(
      computeBuildingWorldIndicators({
        isOwn: false,
        isConstructing: false,
        isActive: false,
        isProducing: true,
        productionProgress: 0.5,
        showProductionBars: true,
        healthStatus: 'no_inputs',
        showBuildingNames: true,
      }),
    ).toEqual({
      showPauseBadge: false,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: false,
      progress: 0,
    });

    // Small vs large label anchor spacing
    const smallAnchor = computeBuildingIndicatorAnchors(100, -40, 'small');
    const largeAnchor = computeBuildingIndicatorAnchors(100, -40, 'large');
    expect(smallAnchor.labelY).toBe(smallAnchor.badgeY + 15);
    expect(largeAnchor.labelY).toBe(largeAnchor.badgeY + 18);

    // Construction sites show pause badge when paused and name when enabled, never hourglass
    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: true,
        isActive: true,
        constructionPaused: true,
        isProducing: false,
        productionProgress: 0.3,
        showProductionBars: true,
        healthStatus: 'no_inputs',
        noWorkSite: true,
      }),
    ).toEqual({
      showPauseBadge: true,
      showWaitingBadge: false,
      showProgressBar: false,
      showBuildingName: true,
      progress: 0,
    });

    // Missing inputs / tools / worker / outdoor work site trigger waiting hourglass badge when idle
    for (const status of ['no_inputs', 'no_tool', 'no_worker'] as const) {
      expect(
        computeBuildingWorldIndicators({
          isOwn: true,
          isConstructing: false,
          isActive: true,
          isProducing: false,
          productionProgress: 0,
          showProductionBars: true,
          healthStatus: status,
        }),
      ).toMatchObject({ showPauseBadge: false, showWaitingBadge: true, showProgressBar: false });
    }
    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: true,
        isProducing: false,
        productionProgress: 0,
        showProductionBars: true,
        healthStatus: 'working',
        noWorkSite: true,
      }),
    ).toMatchObject({ showPauseBadge: false, showWaitingBadge: true, showProgressBar: false });

    // Anti-flicker: mid-cycle building that just consumed its last input stays on progress bar
    expect(
      computeBuildingWorldIndicators({
        isOwn: true,
        isConstructing: false,
        isActive: true,
        isProducing: true,
        productionProgress: 0.45,
        showProductionBars: true,
        healthStatus: 'no_inputs',
      }),
    ).toMatchObject({ showPauseBadge: false, showWaitingBadge: false, showProgressBar: true, progress: 0.45 });

    // Non-missing statuses do not trigger hourglass
    for (const status of ['working', 'no_garrison', 'target_met', 'full'] as const) {
      expect(
        computeBuildingWorldIndicators({
          isOwn: true,
          isConstructing: false,
          isActive: true,
          isProducing: false,
          productionProgress: 0,
          showProductionBars: true,
          healthStatus: status,
        }).showWaitingBadge,
      ).toBe(false);
    }

    // Anchors place name pill cleanly beneath medallion and medallion below progress bar
    const anchors = computeBuildingIndicatorAnchors(200, -56);
    expect(anchors.labelY).toBeGreaterThan(anchors.badgeY + 12);
    expect(anchors.badgeY).toBeGreaterThan(anchors.progressBarY);
  });

  test('resolveUnitSpriteKey equips assigned Settlers with active tool work, crouch, and 8-direction walk sprites', () => {
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'axe', false, 0, 0, 4)).toBe('woodcutter_work_4');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'pickaxe', false, 0, 0, 5)).toBe('miner_work_5');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'saw', false, 0, 0, 3)).toBe('builder_work_3');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'hammer', false, 0, 0, 0)).toBe('builder_work_0');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'scythe', false, 0, 0, 2)).toBe('farmer_work_2');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, true, 'saw', true, 7, 0, 0)).toBe('settler_carry_walk_ne_7');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, false, 'axe', false, 3, 0, 0, null, 's')).toBe('woodcutter_walk_s_3');
    expect(resolveUnitSpriteKey(UnitKind.Swordsman, UnitState.Moving, false, null, false, 5, 0, 0, null, 'e')).toBe('swordsman_walk_e_5');
    expect(resolveUnitSpriteKey(UnitKind.Bowman, UnitState.Moving, false, null, true, 1, 0, 0, null, 'n')).toBe('archer_walk_n_1');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 1, 0)).toBe('settler_idle_front_1');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 0, 0, 3)).toBe('settler_crouch_front_3');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, true, null, true, 0, 0, 0, 2)).toBe('settler_carry_crouch_back_2');
  });

  test('pick_up & put_down crouch choreography bends smoothly down and hands off carried ware along curved hand arc', () => {
    const track = createUnitMotionTrack(10, 10, 1);

    // Pick-up sequence: bends empty-handed (0..0.4), lifts ware from ground to chest (0.45..1.0)
    const reachDown = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.1, 5, 11, 10, 'settler', null, 'pick_up', 0.25);
    expect(reachDown.crouchFrame).toBeGreaterThanOrEqual(1);
    expect(reachDown.wareVisibleDuringAction).toBe(false);

    const grabBottom = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.2, 5, 11, 10, 'settler', null, 'pick_up', 0.50);
    expect(grabBottom.crouchFrame).toBe(3);
    expect(grabBottom.wareVisibleDuringAction).toBe(true);
    expect(grabBottom.wareOffsetY).toBeGreaterThan(4); // Near ground

    const standUp = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 1, 0, 0.45, 5, 11, 10, 'settler', null, 'pick_up', 0.95);
    expect(standUp.crouchFrame).toBeLessThanOrEqual(1);
    expect(standUp.wareVisibleDuringAction).toBe(true);
    expect(standUp.wareOffsetY).toBeLessThan(grabBottom.wareOffsetY); // Lifted toward chest

    // Put-down sequence: lowers ware toward ground then rises empty-handed
    const lowerStart = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 0.6, 5, 11, 10, 'settler_carry', null, 'put_down', 0.15);
    expect(lowerStart.wareVisibleDuringAction).toBe(true);
    const setDown = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 0.8, 5, 11, 10, 'settler_carry', null, 'put_down', 0.52);
    expect(setDown.crouchFrame).toBe(3);
    expect(setDown.wareVisibleDuringAction).toBe(true);
    expect(setDown.wareOffsetY).toBeGreaterThan(lowerStart.wareOffsetY);

    const riseEmpty = stepUnitMotionTrack(track, 10, 10, UnitState.Idle, 2, 0, 1.0, 5, 11, 10, 'settler_carry', null, 'put_down', 0.90);
    expect(riseEmpty.wareVisibleDuringAction).toBe(false);
    expect(riseEmpty.crouchFrame).toBeLessThanOrEqual(1);
  });

  test('continuous turning smoothly rotates headingRad with foreshortening instead of abrupt 1-frame flips', () => {
    const track = createUnitMotionTrack(10, 10, 1);
    // Start moving SE (+1, +1) -> heading = +PI/2 (downward)
    const p0 = stepUnitMotionTrack(track, 11, 11, UnitState.Moving, 2, 1, 0.1, 9, null, null, 'settler');
    const h0 = p0.headingRad;

    // Suddenly reverse NW (-1, -1) -> heading rotates gradually over ~0.35s, foreshortening during turn
    const p1 = stepUnitMotionTrack(track, 10, 10, UnitState.Moving, 3, 0.2, 0.14, 9, null, null, 'settler');
    expect(Math.abs(p1.headingRad - h0)).toBeGreaterThan(0.1);
    expect(Math.abs(p1.headingRad - h0)).toBeLessThan(Math.PI * 0.6);
    expect(p1.scaleX).toBeLessThan(0.99);
  });

  test('8-direction walk progression tracks sector turns, slope cadence, alternating stepSide, and passing start', () => {
    const flatTrack = createUnitMotionTrack(10, 10, 1);

    // Idle -> Moving starts near passing frame 3 (quarter-cycle of 12f) rather than an abrupt wide split at 0
    const firstStep = stepUnitMotionTrack(flatTrack, 10.02, 10, UnitState.Moving, 2, 1, 0.1, 1, null, null, 'swordsman');
    expect(firstStep.isMoving).toBe(true);
    expect(firstStep.walkFrame).toBe(3);
    expect(firstStep.walkDir).toBe('se');
    expect(firstStep.walkMirrorX).toBe(false);
    expect(firstStep.stepSide).toBe('left');
    expect(firstStep.rotationRad).toBeCloseTo(0, 5);

    // Turning smoothly from SE (+x) -> E (+x, -y) -> NW (-x) updates walkDir cleanly & mirrors NW
    let pose = firstStep;
    const seenDirs = new Set<string>([pose.walkDir]);
    for (let k = 1; k <= 12; k++) {
      pose = stepUnitMotionTrack(
        flatTrack,
        10.02 + k * 0.12,
        10 - k * 0.12,
        UnitState.Moving,
        2 + k,
        1,
        0.1 + k * 0.04,
        1,
        null,
        null,
        'swordsman',
      );
      seenDirs.add(pose.walkDir);
    }
    expect(seenDirs.has('e')).toBe(true);

    let nwPose = pose;
    for (let k = 1; k <= 16; k++) {
      nwPose = stepUnitMotionTrack(
        flatTrack,
        11.46 - k * 0.12,
        8.56,
        UnitState.Moving,
        20 + k,
        1,
        0.6 + k * 0.04,
        1,
        null,
        null,
        'swordsman',
      );
    }
    expect(nwPose.walkDir).toBe('ne');
    expect(nwPose.walkMirrorX).toBe(true);

    // Alternating left/right stepSide across half cycles & slower uphill slope cadence + slight uphill lean on E
    const flatRef = createUnitMotionTrack(5, 5, 1);
    const hillTrack = createUnitMotionTrack(5, 5, 1);
    const sidesSeen = new Set<'left' | 'right'>();
    let flatTotalDist = 0;
    let hillTotalDist = 0;
    for (let k = 0; k < 20; k++) {
      const fPose = stepUnitMotionTrack(flatRef, 5 + (k + 1) * 0.06, 5 - (k + 1) * 0.06, UnitState.Moving, 2 + k, 1, k * 0.05, 2, null, null, 'settler', null, 'none', 0, 0);
      const hPose = stepUnitMotionTrack(hillTrack, 5 + (k + 1) * 0.06, 5 - (k + 1) * 0.06, UnitState.Moving, 2 + k, 1, k * 0.05, 3, null, null, 'settler', null, 'none', 0, 0.8);
      sidesSeen.add(fPose.stepSide);
      if (k === 19) {
        flatTotalDist = flatRef.walkDist;
        hillTotalDist = hillTrack.walkDist;
        expect(Math.abs(hPose.rotationRad)).toBeGreaterThan(0.01);
        expect(Math.abs(fPose.rotationRad)).toBeLessThan(0.001);
      }
    }
    expect(sidesSeen.has('left')).toBe(true);
    expect(sidesSeen.has('right')).toBe(true);
    expect(hillTotalDist).toBeLessThan(flatTotalDist);
  });

  test('Pathfinder.trimStart prevents walking backwards to integer start tile & dual unit atlases satisfy all 9 role plans + 540 full-stride walk frames', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const { Path, Pathfinder } = await import('../../game/Pathfinder');
    const { SETTLER_ROLE_SPECS, WALK_FRAME_COUNT } = await import('../SettlerAnimationSpecs');

    // Unit at (10.7, 10.8) heading to (12, 11): tiles[0]=(10,10) must be trimmed
    const raw = new Path([{ x: 10, y: 10 }, { x: 11, y: 11 }, { x: 12, y: 11 }]);
    const trimmed = Pathfinder.trimStart(raw, 10.7, 10.8);
    expect(trimmed.start()).toEqual({ x: 11, y: 11 });

    // Verify units_common_atlas.json (24 wares + 6 build-help badges),
    // settler_plans.json, walk_specs.json, and all 6 per-faction unit atlases.
    const commonPath = path.resolve(__dirname, '../../../assets/sprites/units_common_atlas.json');
    const plansPath = path.resolve(__dirname, '../../../scripts/iso_sprites/settler_plans.json');
    const walkSpecsPath = path.resolve(__dirname, '../../../scripts/iso_sprites/walk_specs.json');

    const commonAtlas = JSON.parse(fs.readFileSync(commonPath, 'utf8'));
    const plans = JSON.parse(fs.readFileSync(plansPath, 'utf8'));
    const walkSpecs = JSON.parse(fs.readFileSync(walkSpecsPath, 'utf8'));

    const expectedWares = [
      'wood', 'planks', 'stone', 'coal', 'ironore', 'iron', 'goldore', 'gold',
      'grain', 'flour', 'bread', 'fish', 'livestock', 'meat', 'water', 'beer',
      'grapes', 'wine', 'honey', 'mead', 'agave', 'tequila', 'tools', 'weapons',
    ];
    for (const w of expectedWares) {
      expect(commonAtlas.frames[`ware_${w}`]).toBeDefined();
    }
    for (const h of ['help_small', 'help_medium', 'help_large', 'help_mine', 'help_flag', 'ping_beacon']) {
      expect(commonAtlas.frames[h]).toBeDefined();
    }
    const expectedIdleProps = [
      'idle_book_0', 'idle_book_1', 'idle_book_2',
      'idle_rope_0', 'idle_rope_1', 'idle_rope_2', 'idle_rope_3',
      'idle_rope_4', 'idle_rope_5', 'idle_rope_6', 'idle_rope_7',
      'idle_rope_rest', 'idle_rope_handles',
      'idle_bubble_0', 'idle_bubble_1',
      'idle_note_0', 'idle_note_1',
      'idle_pebble', 'idle_sweat',
    ];
    for (const k of expectedIdleProps) {
      expect(commonAtlas.frames[k]).toBeDefined();
    }
    expect(commonAtlas.frames.ware_offering).toBeDefined();
    expect(Object.keys(commonAtlas.frames).length).toBe(50);

    expect(WALK_FRAME_COUNT).toBe(12);
    for (const [role] of Object.entries(SETTLER_ROLE_SPECS)) {
      expect(plans.roles[role]).toBeDefined();
      expect(walkSpecs.roles[role]).toBeDefined();
    }
  });

  test('every bespoke faction unit atlas across all 6 factions has complete prefixed frames & 1:1 tunic parity', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { FACTION_UNIT_ATLASES, SPRITE_BUILDING_NATIONS } = await import('../../app/AssetManifest');
    const { SETTLER_ROLE_SPECS, WALK_DIRECTIONS_CANONICAL, WALK_FRAME_COUNT } = await import('../SettlerAnimationSpecs');

    const walkSpecs = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../scripts/iso_sprites/walk_specs.json'), 'utf8'),
    );

    expect(Object.keys(FACTION_UNIT_ATLASES).sort()).toEqual([...SPRITE_BUILDING_NATIONS].sort());

    let totalWalkFrames = 0;
    for (const faction of SPRITE_BUILDING_NATIONS) {
      const readJson = (rel: string) =>
        JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../assets/sprites/${rel}`), 'utf8'));
      const base = readJson(`units_${faction}_atlas.json`);
      const tunic = readJson(`units_${faction}_tunic_atlas.json`);
      const walk = readJson(`units_${faction}_walk_atlas.json`);
      const walkTunic = readJson(`units_${faction}_walk_tunic_atlas.json`);

      expect(Object.keys(base.frames).length).toBe(150);
      expect(Object.keys(tunic.frames).length).toBe(150);
      expect(Object.keys(walk.frames).length).toBe(540);
      expect(Object.keys(walkTunic.frames).length).toBe(540);

      for (const [role, spec] of Object.entries(SETTLER_ROLE_SPECS)) {
        for (const dir of WALK_DIRECTIONS_CANONICAL) {
          for (let f = 0; f < WALK_FRAME_COUNT; f++) {
            const k = `${faction}_${role}_walk_${dir}_${f}`;
            expect(walk.frames[k]).toBeDefined();
            expect(walk.frames[k].frame.w).toBe(walkSpecs.canvas.w);
            expect(walk.frames[k].frame.h).toBe(walkSpecs.canvas.h);
            expect(walkTunic.frames[`${k}_tunic`]).toBeDefined();
            totalWalkFrames++;
          }
        }
        for (const dir of ['front', 'back']) {
          for (let f = 0; f < 2; f++) {
            const k = `${faction}_${role}_idle_${dir}_${f}`;
            expect(base.frames[k]).toBeDefined();
            expect(tunic.frames[`${k}_tunic`]).toBeDefined();
          }
          for (let f = 0; f < 4; f++) {
            const k = `${faction}_${role}_crouch_${dir}_${f}`;
            expect(base.frames[k]).toBeDefined();
            expect(tunic.frames[`${k}_tunic`]).toBeDefined();
          }
        }
        if (spec.hasWorkCycle) {
          for (let f = 0; f < 6; f++) {
            const k = `${faction}_${role}_work_${f}`;
            expect(base.frames[k]).toBeDefined();
            expect(tunic.frames[`${k}_tunic`]).toBeDefined();
          }
        }
      }
    }
    expect(totalWalkFrames).toBe(3240);
  });

  test('getGroundWareSlotOffset centers single wares at ox=0 and stacks row 1 upward', () => {
    expect(getGroundWareSlotOffset(0)).toEqual({ ox: 0, oy: 3 });
    expect(getGroundWareSlotOffset(1)).toEqual({ ox: -7, oy: 3 });
    expect(getGroundWareSlotOffset(2)).toEqual({ ox: 7, oy: 3 });
    const row1 = getGroundWareSlotOffset(3);
    expect(row1.ox).toBe(0);
    expect(row1.oy).toBeCloseTo(-2.5, 4);
    expect(GROUND_WARE_VISUAL_CENTER_DY).toBeCloseTo(-0.2 * 18 * GROUND_WARE_SCALE, 5);
  });

  test('sub-frame walk, work, and idle crossfade blends progress smoothly with lively workRateHz', async () => {
    const { getSettlerRoleSpec } = await import('../SettlerAnimationSpecs');
    expect(getSettlerRoleSpec('woodcutter').workRateHz).toBeGreaterThanOrEqual(5.0);
    expect(getSettlerRoleSpec('builder').workRateHz).toBeGreaterThanOrEqual(5.5);
    expect(getSettlerRoleSpec('swordsman').workRateHz).toBeGreaterThanOrEqual(6.5);

    const walkTrack = createUnitMotionTrack(5, 5, 1);
    let sawWalkBlend = false;
    for (let k = 1; k <= 20; k++) {
      const p = stepUnitMotionTrack(walkTrack, 5 + k * 0.04, 5, UnitState.Moving, 2 + k, 1, k * 0.03, 1, null, null, 'settler');
      expect(p.walkFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.walkFrameBlend).toBeLessThanOrEqual(1);
      expect(p.walkFrameNext).toBe((p.walkFrame + 1) % 12);
      if (p.walkFrameBlend > 0.05 && p.walkFrameBlend < 0.95) sawWalkBlend = true;
    }
    expect(sawWalkBlend).toBe(true);

    const workTrack = createUnitMotionTrack(5, 5, 1);
    let sawWorkBlend = false;
    const workFrames = new Set<number>();
    for (let k = 0; k < 30; k++) {
      const p = stepUnitMotionTrack(workTrack, 5, 5, UnitState.Working, 10, 0, k * 0.04, 2, 6, 5, 'woodcutter', 'axe');
      expect(p.workFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.workFrameBlend).toBeLessThanOrEqual(1);
      expect(p.workFrameNext).toBe((p.workFrame + 1) % 6);
      workFrames.add(p.workFrame);
      if (p.workFrameBlend > 0.05 && p.workFrameBlend < 0.95) sawWorkBlend = true;
    }
    expect(sawWorkBlend).toBe(true);
    expect(workFrames.size).toBeGreaterThanOrEqual(4);

    const idleTrack = createUnitMotionTrack(5, 5, 1);
    let sawIdleBlend = false;
    for (let k = 0; k < 20; k++) {
      const p = stepUnitMotionTrack(idleTrack, 5, 5, UnitState.Idle, 10, 0, k * 0.2, 3, null, null, 'settler');
      expect(p.idleFrameBlend).toBeGreaterThanOrEqual(0);
      expect(p.idleFrameBlend).toBeLessThanOrEqual(1);
      if (p.idleFrameBlend > 0.05 && p.idleFrameBlend < 0.95) sawIdleBlend = true;
    }
    expect(sawIdleBlend).toBe(true);
  });

  test('computeFoliageWindTransform yields continuous travelling gusts scaled by species stiffness', async () => {
    const { computeFoliageWindTransform } = await import('../IsoAnimationMath');
    const a = computeFoliageWindTransform(0.0, 4, 6, 'oak');
    const b = computeFoliageWindTransform(0.016, 4, 6, 'oak');
    const c = computeFoliageWindTransform(0.5, 4, 6, 'oak');
    // Continuous per-frame step without jumps
    expect(Math.abs(b.skewX - a.skewX)).toBeLessThan(0.01);
    expect(Math.abs(c.skewX - a.skewX)).toBeGreaterThan(0.005);
    expect(a.scaleYMul).toBeLessThanOrEqual(1);
    expect(a.scaleYMul).toBeGreaterThan(0.95);

    // Reeds sway more strongly than stiff oaks at the same gust phase
    const reedSamples = Array.from({ length: 20 }, (_, i) =>
      Math.abs(computeFoliageWindTransform(i * 0.25, 3, 5, 'reeds').skewX),
    );
    const oakSamples = Array.from({ length: 20 }, (_, i) =>
      Math.abs(computeFoliageWindTransform(i * 0.25, 3, 5, 'oak').skewX),
    );
    expect(Math.max(...reedSamples)).toBeGreaterThan(Math.max(...oakSamples) * 2.0);
  });

  test('mixRgbHex blends RGB channels accurately and clamps factor to [0, 1]', async () => {
    const { mixRgbHex } = await import('../IsoAnimationMath');
    expect(mixRgbHex(0xe5534b, 0xffffff, 0)).toBe(0xe5534b);
    expect(mixRgbHex(0xe5534b, 0xffffff, 1)).toBe(0xffffff);
    expect(mixRgbHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixRgbHex(0x204060, 0x80a0c0, 0.5)).toBe(0x507090);
    expect(mixRgbHex(0x112233, 0xaabbcc, -0.5)).toBe(0x112233);
    expect(mixRgbHex(0x112233, 0xaabbcc, 2.0)).toBe(0xaabbcc);
  });

  test('computeDeathMistPuffs rises smoothly, expands, fades out, and is deterministic per seed', async () => {
    const { DEATH_MIST_DURATION, computeDeathMistPuffs } = await import('../IsoAnimationMath');
    expect(DEATH_MIST_DURATION).toBeGreaterThan(2.0);
    expect(computeDeathMistPuffs(0, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(-0.1, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(DEATH_MIST_DURATION, DEATH_MIST_DURATION, 7)).toEqual([]);
    expect(computeDeathMistPuffs(1, 0, 7)).toEqual([]);

    const early = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.15, DEATH_MIST_DURATION, 42);
    const peak = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.25, DEATH_MIST_DURATION, 42);
    const mid = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 42);
    const late = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.8, DEATH_MIST_DURATION, 42);
    const ending = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.95, DEATH_MIST_DURATION, 42);

    expect(mid.length).toBe(8);
    expect(mid.some((p) => p.sprite === 'smoke')).toBe(true);
    expect(mid.some((p) => p.sprite === 'steam')).toBe(true);

    const avg = (items: number[]) => items.reduce((a, b) => a + b, 0) / items.length;
    const earlyY = avg(early.map((p) => p.offsetY));
    const midY = avg(mid.map((p) => p.offsetY));
    const lateY = avg(late.map((p) => p.offsetY));
    expect(midY).toBeLessThan(earlyY);
    expect(lateY).toBeLessThan(midY);

    const earlyScale = avg(early.map((p) => p.scale));
    const midScale = avg(mid.map((p) => p.scale));
    const lateScale = avg(late.map((p) => p.scale));
    expect(midScale).toBeGreaterThan(earlyScale);
    expect(lateScale).toBeGreaterThan(midScale);

    const peakAlpha = avg(peak.map((p) => p.alpha));
    const midAlpha = avg(mid.map((p) => p.alpha));
    const lateAlpha = avg(late.map((p) => p.alpha));
    const endingAlpha = avg(ending.map((p) => p.alpha));
    expect(peakAlpha).toBeGreaterThan(midAlpha);
    expect(midAlpha).toBeGreaterThan(lateAlpha);
    expect(lateAlpha).toBeGreaterThan(0.08);
    expect(endingAlpha).toBeGreaterThanOrEqual(0);
    expect(endingAlpha).toBeLessThan(0.12);
    expect(endingAlpha).toBeLessThan(midAlpha * 0.25);

    const midSame = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 42);
    const midOther = computeDeathMistPuffs(DEATH_MIST_DURATION * 0.55, DEATH_MIST_DURATION, 99);
    expect(midSame).toEqual(mid);
    expect(midOther.map((p) => p.offsetX)).not.toEqual(mid.map((p) => p.offsetX));
  });

  test('stepMillRotor ramps smoothly when producing, coasts down when idle, and breeze-rocks gently', async () => {
    const { createBuildingMillTrack, stepMillRotor, MILL_TARGET_SPEED_RAD_S, MILL_FRAME_COUNT } =
      await import('../IsoAnimationMath');
    const track = createBuildingMillTrack(4, 99);
    const seenFrames = new Set<number>();

    // Spin up while producing
    let pose = stepMillRotor(track, 0.05, true);
    for (let i = 0; i < 60; i++) {
      pose = stepMillRotor(track, 0.05, true);
      expect(pose.frame).toBeGreaterThanOrEqual(0);
      expect(pose.frame).toBeLessThan(MILL_FRAME_COUNT);
      seenFrames.add(pose.frame);
    }
    expect(pose.angularVel).toBeGreaterThan(MILL_TARGET_SPEED_RAD_S * 0.85);
    expect(seenFrames.size).toBeGreaterThanOrEqual(5);

    // Coast down smoothly to rest when idle
    const peakVel = pose.angularVel;
    pose = stepMillRotor(track, 0.25, false);
    expect(pose.angularVel).toBeLessThan(peakVel);
    expect(pose.angularVel).toBeGreaterThan(0);
    for (let i = 0; i < 50; i++) {
      pose = stepMillRotor(track, 0.2, false);
    }
    expect(pose.angularVel).toBe(0);

    // Gentle breeze rock while stopped
    const calm = stepMillRotor(track, 0.05, false, { variant: 'calm', progress: 0, side: 1 });
    const sway = stepMillRotor(track, 0.05, false, { variant: 'breeze_sway', progress: 0.25, side: 1 });
    expect(Math.abs(sway.angleRad - calm.angleRad)).toBeGreaterThan(0.1);
  });

  test('computeSmokePuffs, computeFireFlicker, and computeBannerWaveFrame cycle multi-frame painterly keys', async () => {
    const { computeSmokePuffs, computeFireFlicker, computeBannerWaveFrame } =
      await import('../IsoAnimationMath');

    // Smoke puffs cycle across >1 distinct sprite key, emit rich plumes, and respect idleFade
    const warmKeys = new Set<string>();
    const sootKeys = new Set<string>();
    const wispKeys = new Set<string>();
    let maxSootRise = 0;
    let maxWarmRise = 0;
    let maxLightRise = 0;
    let maxSootAlpha = 0;
    let maxIdleAlpha = 0;
    let maxSootScale = 0;
    let maxIdleScale = 0;
    for (let i = 0; i < 20; i++) {
      const t = i * 0.18;
      const warm = computeSmokePuffs(t, 2, 'warm', true);
      const soot = computeSmokePuffs(t, 3, 'soot', true);
      const light = computeSmokePuffs(t, 5, 'light', true);
      const idle = computeSmokePuffs(t, 4, 'warm', false, 1.0);
      expect(soot).toHaveLength(10);
      expect(warm).toHaveLength(9);
      expect(light).toHaveLength(8);
      expect(idle).toHaveLength(5);
      for (const p of warm) {
        warmKeys.add(p.spriteKey);
        maxWarmRise = Math.max(maxWarmRise, -p.offsetY);
      }
      for (const p of soot) {
        sootKeys.add(p.spriteKey);
        maxSootRise = Math.max(maxSootRise, -p.offsetY);
        maxSootAlpha = Math.max(maxSootAlpha, p.alpha);
        maxSootScale = Math.max(maxSootScale, p.scale);
      }
      for (const p of light) {
        maxLightRise = Math.max(maxLightRise, -p.offsetY);
      }
      for (const p of idle) {
        wispKeys.add(p.spriteKey);
        maxIdleAlpha = Math.max(maxIdleAlpha, p.alpha);
        maxIdleScale = Math.max(maxIdleScale, p.scale);
      }
    }
    expect(warmKeys.size).toBeGreaterThan(1);
    expect(sootKeys.size).toBeGreaterThan(1);
    expect(wispKeys.size).toBeGreaterThan(1);
    expect([...warmKeys].every((k) => k.startsWith('smoke_warm_'))).toBe(true);
    expect([...sootKeys].every((k) => k.startsWith('smoke_soot_'))).toBe(true);
    expect([...wispKeys].every((k) => k.startsWith('smoke_wisp_'))).toBe(true);
    expect(maxSootRise).toBeGreaterThan(40);
    expect(maxWarmRise).toBeGreaterThan(35);
    expect(maxLightRise).toBeGreaterThan(30);
    expect(maxSootAlpha).toBeGreaterThan(maxIdleAlpha);
    expect(maxSootScale).toBeGreaterThan(maxIdleScale);
    const dimWisp = computeSmokePuffs(1.2, 1, 'warm', false, 0.0);
    expect(dimWisp.every((p) => p.alpha === 0)).toBe(true);

    // Fire flicker distinguishes active vs banked idle embers across multiple frames
    const ovenKeys = new Set<string>();
    const forgeKeys = new Set<string>();
    const torchKeys = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const t = i * 0.11;
      ovenKeys.add(computeFireFlicker(t, 1, 'oven', true).spriteKey);
      forgeKeys.add(computeFireFlicker(t, 2, 'forge', true).spriteKey);
      torchKeys.add(computeFireFlicker(t, 3, 'torch', true).spriteKey);
    }
    expect(ovenKeys.size).toBeGreaterThan(1);
    expect(forgeKeys.size).toBeGreaterThan(1);
    expect(torchKeys.size).toBeGreaterThan(1);
    const activeFire = computeFireFlicker(0.5, 1, 'oven', true);
    const idleEmber = computeFireFlicker(0.5, 1, 'oven', false);
    expect(activeFire.scale).toBeGreaterThan(idleEmber.scale);
    expect(activeFire.alpha).toBeGreaterThan(idleEmber.alpha);

    // Banner waves across cloth frames 0..3 with non-zero skew
    const bannerKeys = new Set<string>();
    let sawSkew = false;
    for (let i = 0; i < 16; i++) {
      const bv = computeBannerWaveFrame(i * 0.15, 1);
      bannerKeys.add(bv.spriteKey);
      if (Math.abs(bv.skewY) > 0.01) sawSkew = true;
    }
    expect(bannerKeys.size).toBe(4);
    expect(sawSkew).toBe(true);
  });

  test('computeMineCartVisual maps all mine phases and ore types accurately', async () => {
    const { ResourceType } = await import('../../economy/types');
    const { computeMineCartVisual } = await import('../IsoAnimationMath');

    const parked = computeMineCartVisual('parked_empty', 0, null, false, 1.0, 1);
    expect(parked.visible).toBe(true);
    expect(parked.railT).toBe(0);
    expect(parked.oreKey).toBeNull();
    expect(parked.fireAlpha).toBe(0);

    const pushIn = computeMineCartVisual('pushing_in', 0.5, null, true, 1.0, 1);
    expect(pushIn.visible).toBe(true);
    expect(pushIn.railT).toBeCloseTo(0.5, 5);
    expect(pushIn.oreKey).toBeNull();
    expect(pushIn.fireAlpha).toBeGreaterThan(0.2);

    const underground = computeMineCartVisual('underground', 1.0, null, true, 1.0, 1);
    expect(underground.visible).toBe(false);
    expect(underground.fireAlpha).toBeGreaterThan(0.7);

    const expectedOres: Array<[number, string]> = [
      [ResourceType.Coal, 'mine_ore_coal'],
      [ResourceType.IronOre, 'mine_ore_iron'],
      [ResourceType.GoldOre, 'mine_ore_gold'],
      [ResourceType.Gold, 'mine_ore_gold'],
      [ResourceType.Sulfur, 'mine_ore_sulfur'],
    ];
    for (const [res, key] of expectedOres) {
      const out = computeMineCartVisual('pushing_out', 0.4, res, true, 1.0, 1);
      expect(out.visible).toBe(true);
      expect(out.railT).toBeCloseTo(0.4, 5);
      expect(out.oreKey).toBe(key);
    }

    const loaded = computeMineCartVisual('parked_loaded', 0, ResourceType.GoldOre, false, 1.0, 1);
    expect(loaded.visible).toBe(true);
    expect(loaded.railT).toBe(0);
    expect(loaded.oreKey).toBe('mine_ore_gold');
  });

  test('resolveGroundWareRenderTile tucks front ground crates beside radius-0 and radius-1 buildings without hiding rear tiles or shifting fractional inputPiles', () => {
    const sawmill = { x: 10, y: 10, hp: 100, kind: BuildingType.Sawmill, constructionProgress: 1.0 };
    const castle = { x: 20, y: 20, hp: 400, kind: BuildingType.Castle, constructionProgress: 1.0 };
    const buildings = [sawmill, castle];

    // Radius-0 front courtyard tiles tuck closer in iso px while staying in front of building z-order
    for (const [tx, ty] of [
      [11, 10],
      [10, 11],
      [11, 11],
    ] as const) {
      const tucked = resolveGroundWareRenderTile(tx, ty, buildings);
      const bPos = tileToIso(sawmill.x, sawmill.y, 0);
      const rawPos = tileToIso(tx, ty, 0);
      const tuckedPos = tileToIso(tucked.x, tucked.y, 0);
      expect(Math.hypot(tuckedPos.x - bPos.x, tuckedPos.y - bPos.y)).toBeLessThan(
        Math.hypot(rawPos.x - bPos.x, rawPos.y - bPos.y),
      );
      expect(isoDepth(tucked.x, tucked.y, 14)).toBeGreaterThan(isoDepth(sawmill.x, sawmill.y, 21));
    }

    // Radius-1 Castle front courtyard tiles tuck closer
    for (const [tx, ty] of [
      [22, 20],
      [20, 22],
      [22, 21],
      [21, 22],
    ] as const) {
      const tucked = resolveGroundWareRenderTile(tx, ty, buildings);
      const cPos = tileToIso(castle.x, castle.y, 0);
      const rawPos = tileToIso(tx, ty, 0);
      const tuckedPos = tileToIso(tucked.x, tucked.y, 0);
      expect(Math.hypot(tuckedPos.x - cPos.x, tuckedPos.y - cPos.y)).toBeLessThan(
        Math.hypot(rawPos.x - cPos.x, rawPos.y - cPos.y),
      );
      expect(isoDepth(tucked.x, tucked.y, 14)).toBeGreaterThan(isoDepth(castle.x, castle.y, 21));
    }

    // Rear tiles must NEVER tuck behind building roofs
    expect(resolveGroundWareRenderTile(9, 10, buildings)).toEqual({ x: 9, y: 10 });
    expect(resolveGroundWareRenderTile(10, 9, buildings)).toEqual({ x: 10, y: 9 });
    expect(resolveGroundWareRenderTile(9, 9, buildings)).toEqual({ x: 9, y: 9 });

    // Fractional inputPile coordinates must NEVER be double-tucked
    expect(resolveGroundWareRenderTile(10.06, 10.66, buildings)).toEqual({ x: 10.06, y: 10.66 });

    // Under-construction or destroyed buildings do not tuck wares
    const site = { x: 30, y: 30, hp: 100, kind: BuildingType.Woodcutter, constructionProgress: 0.4 };
    expect(resolveGroundWareRenderTile(31, 30, [site])).toEqual({ x: 31, y: 30 });

    // Tile (11, 10) between Building A (10, 10) and Building B (12, 10) belongs cleanly to A's SE courtyard
    const buildingA = { x: 10, y: 10, hp: 100, kind: BuildingType.Woodcutter, constructionProgress: 1.0 };
    const buildingB = { x: 12, y: 10, hp: 100, kind: BuildingType.Sawmill, constructionProgress: 1.0 };
    expect(resolveGroundWareRenderTile(11, 10, [buildingB, buildingA])).toEqual({
      x: 10.68,
      y: 10.06,
    });
  });

  test('rod and bucket decouple from farmer sprite role while scythe remains farmer', () => {
    expect(resolveSettlerRole(UnitKind.Settler, false, 'rod')).toBe('settler');
    expect(resolveSettlerRole(UnitKind.Settler, false, 'bucket')).toBe('settler');
    expect(resolveSettlerRole(UnitKind.Settler, false, 'scythe')).toBe('farmer');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'rod', false, 0, 0, 2)).not.toMatch(
      /^farmer_/,
    );
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Moving, false, 'rod', false, 3, 0, 0, null, 'se')).not.toMatch(
      /^farmer_/,
    );
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Working, false, 'bucket', false, 0, 0, 1)).not.toMatch(
      /^farmer_/,
    );
  });

  test('computeFishingRigPose drives carry, cast, wait, bite, and reel-in-fish across all 4 iso water directions', () => {
    // Carrying rod while walking to/from shore
    const carry = computeFishingRigPose(false, 0, 0, 0, false, 0.5, 3);
    expect(carry.phase).toBe('carry');
    expect(carry.bobberVisible).toBe(true);
    expect(carry.fishVisible).toBe(false);
    expect(carry.splashStrength).toBe(0);
    expect(carry.rodTipY).toBeLessThan(carry.handY);

    // Full 4-phase cycle aimed SE toward water
    const castBack = computeFishingRigPose(true, 0.05, 32, 16, false, 1.0, 1);
    const castPlop = computeFishingRigPose(true, 0.15, 32, 16, false, 1.0, 1);
    const wait = computeFishingRigPose(true, 0.35, 32, 16, false, 1.0, 1);
    const bite = computeFishingRigPose(true, 0.65, 32, 16, false, 1.0, 1);
    const reelStart = computeFishingRigPose(true, 0.76, 32, 16, false, 1.0, 1);
    const reelMid = computeFishingRigPose(true, 0.88, 32, 16, false, 1.0, 1);
    const reelEnd = computeFishingRigPose(true, 0.98, 32, 16, false, 1.0, 1);

    expect(castBack.phase).toBe('cast');
    expect(castBack.fishVisible).toBe(false);
    expect(castPlop.phase).toBe('cast');
    expect(castPlop.splashStrength).toBeGreaterThan(0.2);

    expect(wait.phase).toBe('wait');
    expect(wait.bobberVisible).toBe(true);
    expect(wait.bobberSubmerge).toBe(0);
    expect(wait.fishVisible).toBe(false);

    expect(bite.phase).toBe('bite');
    expect(bite.bobberVisible).toBe(true);
    expect(bite.bobberSubmerge).toBeGreaterThan(0.3);
    expect(bite.rodTipY).toBeGreaterThan(wait.rodTipY);
    expect(bite.splashStrength).toBeGreaterThan(wait.splashStrength);

    expect(reelStart.phase).toBe('reel');
    expect(reelMid.phase).toBe('reel');
    expect(reelEnd.phase).toBe('reel');
    expect(reelStart.fishVisible).toBe(true);
    expect(reelMid.fishVisible).toBe(true);
    expect(reelEnd.fishVisible).toBe(true);
    expect(reelMid.bobberVisible).toBe(false);
    expect(reelStart.splashStrength).toBeGreaterThan(0.5);
    expect(reelMid.rodTipY).toBeLessThan(wait.rodTipY);
    expect(reelMid.bodyLeanRad).toBeLessThan(0); // Leaning back pulling right-facing water

    // Fish travels monotonically from water surface toward fisherman's hand with upward arc lift
    const dStart = Math.hypot(reelStart.fishX - reelStart.handX, reelStart.fishY - reelStart.handY);
    const dMid = Math.hypot(reelMid.fishX - reelMid.handX, reelMid.fishY - reelMid.handY);
    const dEnd = Math.hypot(reelEnd.fishX - reelEnd.handX, reelEnd.fishY - reelEnd.handY);
    expect(dStart).toBeGreaterThan(dMid);
    expect(dMid).toBeGreaterThan(dEnd);
    expect(dEnd).toBeLessThan(5.5);
    const reelDone = computeFishingRigPose(true, 1.0, 32, 16, false, 1.0, 1);
    expect(Math.hypot(reelDone.fishX - reelDone.handX, reelDone.fishY - (reelDone.handY - 2))).toBeLessThan(0.01);

    // Works symmetrically across SE, SW, NE, NW water targets
    for (const [wx, wy] of [
      [32, 16],
      [-32, 16],
      [32, -16],
      [-32, -16],
    ] as const) {
      const r = computeFishingRigPose(true, 0.88, wx, wy, wx < 0, 2.0, 2);
      expect(r.phase).toBe('reel');
      expect(r.fishVisible).toBe(true);
      expect(Math.sign(r.waterX)).toBe(Math.sign(wx));
      expect(Math.sign(r.waterY)).toBe(Math.sign(wy));
      expect(Math.sign(r.bodyLeanRad)).toBe(-Math.sign(wx));
    }
  });

  test('usesCarryPostureForIdleQuirk, computeIdleBookVisual, and computeIdleJumpRopeVisual drive pose and depth sort', async () => {
    const {
      usesCarryPostureForIdleQuirk,
      computeIdleBookVisual,
      computeIdleJumpRopeVisual,
    } = await import('../IsoAnimationMath');

    // Only unburdened civilian settlers switch to arms-raised carry posture for reading_book
    expect(usesCarryPostureForIdleQuirk(UnitKind.Settler, 'reading_book', false)).toBe(true);
    expect(usesCarryPostureForIdleQuirk(UnitKind.Settler, 'reading_book', true)).toBe(false);
    expect(usesCarryPostureForIdleQuirk(UnitKind.Settler, 'rope_jumping', false)).toBe(false);
    expect(usesCarryPostureForIdleQuirk(UnitKind.Worker, 'reading_book', false)).toBe(false);

    // Book fades in/out, visits all 3 page frames, and sorts behind when backFacing
    const bookStart = computeIdleBookVisual(
      { idleProgress: 0.001, facingFlip: false, backFacing: false, rotationRad: 0 },
      true,
    );
    expect(bookStart.visible).toBe(false);

    const bookKeys = new Set<string>();
    for (const p of [0.25, 0.45, 0.55, 0.75, 0.80]) {
      const bv = computeIdleBookVisual(
        { idleProgress: p, facingFlip: false, backFacing: false, rotationRad: 0.05 },
        true,
      );
      expect(bv.visible).toBe(true);
      expect(bv.inFront).toBe(true);
      bookKeys.add(bv.spriteKey);
    }
    expect([...bookKeys].sort()).toEqual(['idle_book_0', 'idle_book_1', 'idle_book_2']);

    const bookBack = computeIdleBookVisual(
      { idleProgress: 0.45, facingFlip: false, backFacing: true, rotationRad: 0 },
      true,
    );
    expect(bookBack.visible).toBe(true);
    expect(bookBack.inFront).toBe(false);
    expect(bookBack.alpha).toBeLessThan(1);

    // Jump rope rests outside [0.12, 0.88], visits all 8 frames, and toggles front/behind accurately
    const ropeHidden = computeIdleJumpRopeVisual({ idleProgress: 0.001, backFacing: false });
    expect(ropeHidden.visible).toBe(false);

    const ropeRest = computeIdleJumpRopeVisual({ idleProgress: 0.06, backFacing: false });
    expect(ropeRest.visible).toBe(true);
    expect(ropeRest.ropeKey).toBe('idle_rope_rest');
    expect(ropeRest.inFront).toBe(false);

    const seenRopeFrames = new Set<number>();
    const activeStart = 0.12;
    const activeEnd = 0.88;
    const spanPerSkip = (activeEnd - activeStart) / 4;
    for (let k = 0; k < 8; k++) {
      const frac = (k + 0.5) / 8;
      const p = activeStart + frac * spanPerSkip;
      const rv = computeIdleJumpRopeVisual({ idleProgress: p, backFacing: false });
      expect(rv.visible).toBe(true);
      expect(rv.frameIndex).toBe(k);
      expect(rv.ropeKey).toBe(`idle_rope_${k}`);
      seenRopeFrames.add(rv.frameIndex);

      const expectedFront = k >= 1 && k <= 4;
      expect(rv.inFront).toBe(expectedFront);

      const rvBack = computeIdleJumpRopeVisual({ idleProgress: p, backFacing: true });
      expect(rvBack.inFront).toBe(!expectedFront);
    }
    expect(seenRopeFrames.size).toBe(8);

    // Peak hop (frac = 0.5) maps to underfoot frame 4 drawn in front of the settler
    const peakHop = computeIdleJumpRopeVisual({
      idleProgress: activeStart + 0.5 * spanPerSkip,
      backFacing: false,
    });
    expect(peakHop.ropeKey).toBe('idle_rope_4');
    expect(peakHop.inFront).toBe(true);
  });

  test('ranch livestock herd simulation stays inside paddock, visits all poses, scales young bonus animal, and is deterministic', async () => {
    const {
      ranchAnimalSpeciesForBuilding,
      samplePaddockPoint,
      createRanchHerdTrack,
      stepRanchHerd,
    } = await import('../IsoAnimationMath');
    const { getBuildingAnimSpec } = await import('../BuildingAnimationSpecs');

    expect(ranchAnimalSpeciesForBuilding(BuildingType.GoatRanch)).toBe('goat');
    expect(ranchAnimalSpeciesForBuilding(BuildingType.SheepRanch)).toBe('sheep');
    expect(ranchAnimalSpeciesForBuilding(BuildingType.PigRanch)).toBe('pig');
    expect(ranchAnimalSpeciesForBuilding(BuildingType.GooseRanch)).toBe('goose');
    expect(ranchAnimalSpeciesForBuilding(BuildingType.DonkeyRanch)).toBe('goat');

    const paddock = getBuildingAnimSpec(BuildingType.GoatRanch, 'incas').paddock!;
    const minX = Math.min(...paddock.corners.map((c) => c.x));
    const maxX = Math.max(...paddock.corners.map((c) => c.x));
    const minY = Math.min(...paddock.corners.map((c) => c.y));
    const maxY = Math.max(...paddock.corners.map((c) => c.y));

    const center = samplePaddockPoint(paddock, 0.5, 0.5);
    expect(center.x).toBeGreaterThanOrEqual(minX);
    expect(center.x).toBeLessThanOrEqual(maxX);
    expect(center.y).toBeGreaterThanOrEqual(minY);
    expect(center.y).toBeLessThanOrEqual(maxY);

    // Determinism check
    const tA = createRanchHerdTrack(7, paddock, 1234);
    const tB = createRanchHerdTrack(7, paddock, 1234);
    expect(stepRanchHerd(tA, 0.1, paddock, 'goat', false)).toEqual(
      stepRanchHerd(tB, 0.1, paddock, 'goat', false),
    );

    // Idle hides bonus animal slot; producing fades it in
    const idleTrack = createRanchHerdTrack(11, paddock, 55);
    const idlePoses = stepRanchHerd(idleTrack, 0.05, paddock, 'goat', false);
    expect(idlePoses.length).toBe(paddock.baseCount);

    const seenStates = new Set<string>();
    const seenKeys = new Set<string>();
    let sawYoungActive = false;
    for (let s = 0; s < 140; s++) {
      const poses = stepRanchHerd(idleTrack, 0.18, paddock, 'goat', true);
      if (poses.length === paddock.activeCount) {
        sawYoungActive = poses.some((p) => p.isYoung && p.scaleMul < 0.8);
      }
      for (let i = 0; i < poses.length; i++) {
        const p = poses[i];
        expect(p.x).toBeGreaterThanOrEqual(minX);
        expect(p.x).toBeLessThanOrEqual(maxX);
        expect(p.y).toBeGreaterThanOrEqual(minY);
        expect(p.y).toBeLessThanOrEqual(maxY);
        expect(p.facingX === 1 || p.facingX === -1).toBe(true);
        if (i > 0) expect(p.y).toBeGreaterThanOrEqual(poses[i - 1].y);
        seenStates.add(p.state);
        seenKeys.add(p.spriteKey);
      }
    }
    expect(sawYoungActive).toBe(true);
    expect([...seenStates].sort()).toEqual(['graze', 'idle', 'walk']);
    for (const k of [
      'ranch_goat_idle_0', 'ranch_goat_idle_1',
      'ranch_goat_graze_0', 'ranch_goat_graze_1',
      'ranch_goat_walk_0', 'ranch_goat_walk_1',
    ]) {
      expect(seenKeys.has(k)).toBe(true);
    }
  });

  test('getFlagInputWareSlotOffset and getFlagOutputWareSlotOffset separate input (left) and output (right) below banner cloth', async () => {
    const { getFlagInputWareSlotOffset, getFlagOutputWareSlotOffset } = await import('../IsoAnimationMath');
    const inputCoords = new Set<string>();
    const outputCoords = new Set<string>();

    for (let i = 0; i < 8; i++) {
      const s = getFlagInputWareSlotOffset(i);
      expect(s.ox).toBeLessThan(0);
      expect(s.oy).toBeGreaterThanOrEqual(-3);
      inputCoords.add(`${s.ox},${s.oy}`);
    }
    expect(inputCoords.size).toBe(8);

    for (let i = 0; i < 8; i++) {
      const s = getFlagOutputWareSlotOffset(i);
      expect(s.ox).toBeGreaterThan(0);
      expect(s.oy).toBeGreaterThanOrEqual(-3);
      outputCoords.add(`${s.ox},${s.oy}`);
    }
    expect(outputCoords.size).toBe(8);

    // Out-of-range indices clamp cleanly
    expect(getFlagInputWareSlotOffset(-2)).toEqual(getFlagInputWareSlotOffset(0));
    expect(getFlagInputWareSlotOffset(99)).toEqual(getFlagInputWareSlotOffset(7));
    expect(getFlagOutputWareSlotOffset(-1)).toEqual(getFlagOutputWareSlotOffset(0));
    expect(getFlagOutputWareSlotOffset(99)).toEqual(getFlagOutputWareSlotOffset(7));
  });

  test('resolveRankedUnitRole and resolveUnitSpriteKey map soldier ranks 0..4 to dedicated tier keys', () => {
    expect(resolveRankedUnitRole('swordsman', 0)).toBe('swordsman');
    expect(resolveRankedUnitRole('swordsman', 1)).toBe('swordsman_r1');
    expect(resolveRankedUnitRole('swordsman', 4)).toBe('swordsman_r4');
    expect(resolveRankedUnitRole('swordsman', 99)).toBe('swordsman_r4');
    expect(resolveRankedUnitRole('archer', 2)).toBe('archer_r2');
    expect(resolveRankedUnitRole('archer', -3)).toBe('archer');
    expect(resolveRankedUnitRole('settler', 3)).toBe('settler');

    expect(resolveUnitSpriteKey(UnitKind.Swordsman, UnitState.Idle, false, null, false, 0, 1, 0, null, null, 0)).toBe('swordsman_idle_front_1');
    expect(resolveUnitSpriteKey(UnitKind.Swordsman, UnitState.Idle, false, null, false, 0, 1, 0, null, null, 3)).toBe('swordsman_r3_idle_front_1');
    expect(resolveUnitSpriteKey(UnitKind.Swordsman, UnitState.Moving, false, null, false, 5, 0, 0, null, 'e', 4)).toBe('swordsman_r4_walk_e_5');
    expect(resolveUnitSpriteKey(UnitKind.Bowman, UnitState.Fighting, false, null, false, 0, 0, 2, null, null, 2)).toBe('archer_r2_work_2');
    expect(resolveUnitSpriteKey(UnitKind.Settler, UnitState.Idle, false, null, false, 0, 0, 0, null, null, 4)).toBe('settler_idle_front_0');
  });

  test('every faction ships complete 5-tier soldier rank atlases (144 + 480 frames, 1:1 tunic parity) and <=128 KB portraits', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { FACTION_SOLDIER_ATLASES, SOLDIER_PORTRAIT_SHEETS, SPRITE_BUILDING_NATIONS } = await import('../../app/AssetManifest');
    const { WALK_DIRECTIONS_CANONICAL, WALK_FRAME_COUNT } = await import('../SettlerAnimationSpecs');

    expect(Object.keys(FACTION_SOLDIER_ATLASES).sort()).toEqual([...SPRITE_BUILDING_NATIONS].sort());
    expect(Object.keys(SOLDIER_PORTRAIT_SHEETS).sort()).toEqual([...SPRITE_BUILDING_NATIONS].sort());

    const rankedRoles = [
      'swordsman_r1', 'swordsman_r2', 'swordsman_r3', 'swordsman_r4',
      'archer_r1', 'archer_r2', 'archer_r3', 'archer_r4',
    ];
    for (const faction of SPRITE_BUILDING_NATIONS) {
      const readJson = (rel: string) =>
        JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../assets/sprites/${rel}`), 'utf8'));
      const base = readJson(`soldiers_${faction}_atlas.json`);
      const tunic = readJson(`soldiers_${faction}_tunic_atlas.json`);
      const walk = readJson(`soldiers_${faction}_walk_atlas.json`);
      const walkTunic = readJson(`soldiers_${faction}_walk_tunic_atlas.json`);

      expect(Object.keys(base.frames).length).toBe(144);
      expect(Object.keys(tunic.frames).length).toBe(144);
      expect(Object.keys(walk.frames).length).toBe(480);
      expect(Object.keys(walkTunic.frames).length).toBe(480);

      for (const suffix of ['', '_tunic', '_walk', '_walk_tunic']) {
        const wPath = path.resolve(__dirname, `../../../assets/sprites/soldiers_${faction}${suffix}_atlas.webp`);
        expect(fs.statSync(wPath).size).toBeLessThanOrEqual(1536 * 1024);
      }

      for (const role of rankedRoles) {
        for (const dir of WALK_DIRECTIONS_CANONICAL) {
          for (let f = 0; f < WALK_FRAME_COUNT; f++) {
            const k = `${faction}_${role}_walk_${dir}_${f}`;
            expect(walk.frames[k]).toBeDefined();
            expect(walkTunic.frames[`${k}_tunic`]).toBeDefined();
          }
        }
        for (const dir of ['front', 'back']) {
          for (let f = 0; f < 2; f++) {
            const k = `${faction}_${role}_idle_${dir}_${f}`;
            expect(base.frames[k]).toBeDefined();
            expect(tunic.frames[`${k}_tunic`]).toBeDefined();
          }
          for (let f = 0; f < 4; f++) {
            const k = `${faction}_${role}_crouch_${dir}_${f}`;
            expect(base.frames[k]).toBeDefined();
            expect(tunic.frames[`${k}_tunic`]).toBeDefined();
          }
        }
        for (let f = 0; f < 6; f++) {
          const k = `${faction}_${role}_work_${f}`;
          expect(base.frames[k]).toBeDefined();
          expect(tunic.frames[`${k}_tunic`]).toBeDefined();
        }
      }

      const portraitWebp = path.resolve(__dirname, `../../../assets/ui/soldier_portraits_${faction}.webp`);
      const portraitJson = path.resolve(__dirname, `../../../assets/ui/soldier_portraits_${faction}.json`);
      expect(fs.existsSync(portraitWebp)).toBe(true);
      expect(fs.statSync(portraitWebp).size).toBeLessThanOrEqual(128 * 1024);
      const pMeta = JSON.parse(fs.readFileSync(portraitJson, 'utf8'));
      expect(Object.keys(pMeta.frames).length).toBe(10);
    }
  });

  test('resolveVeinSignSpriteKey maps every mineral vein type and all 5 painted signs exist at 56x68 in nature_atlas.json', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    expect(resolveVeinSignSpriteKey(ResourceType.Coal, 5)).toBe('sign_coal');
    expect(resolveVeinSignSpriteKey(ResourceType.IronOre, 3)).toBe('sign_iron');
    expect(resolveVeinSignSpriteKey(ResourceType.GoldOre, 2)).toBe('sign_gold');
    expect(resolveVeinSignSpriteKey(ResourceType.Sulfur, 4)).toBe('sign_sulfur');
    expect(resolveVeinSignSpriteKey(ResourceType.GoldOre, 0)).toBe('sign_empty');
    expect(resolveVeinSignSpriteKey(ResourceType.IronOre, -1)).toBe('sign_empty');

    const natureAtlasPath = path.resolve(__dirname, '../../../assets/sprites/nature_atlas.json');
    const natureMeta = JSON.parse(fs.readFileSync(natureAtlasPath, 'utf8'));
    for (const key of ['sign_coal', 'sign_iron', 'sign_gold', 'sign_sulfur', 'sign_empty'] as const) {
      expect(natureMeta.frames[key]).toBeDefined();
      expect(natureMeta.frames[key].sourceSize).toEqual({ w: 56, h: 68 });
      expect(natureMeta.frames[key].frame.w).toBe(56);
      expect(natureMeta.frames[key].frame.h).toBe(68);
    }
  });

  test('GUARD_TOWER_ROOF_SLOTS defines 2 distinct high roof positions for all 6 factions and poses track/fire accurately', () => {
    const factions = ['romans', 'vikings', 'incas', 'egyptians', 'ottomans', 'greeks'] as const;
    for (const fac of factions) {
      const pair = GUARD_TOWER_ROOF_SLOTS[fac];
      expect(pair).toHaveLength(2);
      expect(pair[0].x).toBeLessThan(pair[1].x);
      expect(pair[0].y).toBeLessThan(-25);
      expect(pair[1].y).toBeLessThan(-25);
      expect(getGuardTowerRoofArcherSlot(fac, 0)).toEqual(pair[0]);
      expect(getGuardTowerRoofArcherSlot(fac, 1)).toEqual(pair[1]);
      expect(getGuardTowerRoofArcherSlot(fac, 2)).toEqual(pair[0]);
    }

    // Idle sentry uses default facing and sits high on Roman roof
    const idlePose = computeGuardTowerRoofArcherPose({
      nation: 'romans',
      slot: 0,
      towerX: 10,
      towerY: 10,
      targetX: null,
      targetY: null,
      towerFireAnimTicks: 0,
      tickAlpha: 0,
      wallElapsed: 1.0,
      unitId: 1,
      buildingIndex: 2,
    });
    expect(idlePose.isFiring).toBe(false);
    expect(idlePose.facingFlip).toBe(true);
    expect(idlePose.backFacing).toBe(false);
    expect(idlePose.arrowOriginY).toBeLessThan(-35);

    // Firing toward SE/front-right faces right, front-facing, triggers apex frame
    const fireRight = computeGuardTowerRoofArcherPose({
      nation: 'romans',
      slot: 1,
      towerX: 10,
      towerY: 10,
      targetX: 15,
      targetY: 11,
      towerFireAnimTicks: 2,
      maxFireAnimTicks: 6,
      tickAlpha: 0.2,
      wallElapsed: 1.0,
      unitId: 2,
      buildingIndex: 2,
    });
    expect(fireRight.isFiring).toBe(true);
    expect(fireRight.facingFlip).toBe(false);
    expect(fireRight.backFacing).toBe(false);
    expect(fireRight.isReleaseApex).toBe(true);
    expect(fireRight.v4WorkFrame).toBe(5);

    // Target to the NW behind tower flips to backFacing
    const fireBack = computeGuardTowerRoofArcherPose({
      nation: 'romans',
      slot: 0,
      towerX: 10,
      towerY: 10,
      targetX: 7,
      targetY: 8,
      towerFireAnimTicks: 4,
      maxFireAnimTicks: 6,
      tickAlpha: 0.0,
      wallElapsed: 1.0,
      unitId: 1,
      buildingIndex: 2,
    });
    expect(fireBack.backFacing).toBe(true);
    expect(fireBack.facingFlip).toBe(true);
  });

  test('resolveCropSpriteKey maps wheat and vine stages 0..3 and all 8 frames exist at 136x96 in nature_atlas.json', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    expect(resolveCropSpriteKey('wheat', 0)).toBe('wheat_0');
    expect(resolveCropSpriteKey('wheat', 3)).toBe('wheat_3');
    expect(resolveCropSpriteKey('vine', 0)).toBe('vine_0');
    expect(resolveCropSpriteKey('vine', 2)).toBe('vine_2');
    expect(resolveCropSpriteKey('vine', 3)).toBe('vine_3');

    const natureAtlasPath = path.resolve(__dirname, '../../../assets/sprites/nature_atlas.json');
    const natureMeta = JSON.parse(fs.readFileSync(natureAtlasPath, 'utf8'));
    for (const prefix of ['wheat', 'vine'] as const) {
      for (let st = 0; st <= 3; st++) {
        const key = `${prefix}_${st}`;
        expect(natureMeta.frames[key]).toBeDefined();
        expect(natureMeta.frames[key].sourceSize).toEqual({ w: 136, h: 96 });
        expect(natureMeta.frames[key].frame.w).toBe(136);
        expect(natureMeta.frames[key].frame.h).toBe(96);
      }
    }
  });

  test('ware_offering frame exists in units_common_atlas.json', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const atlasPath = path.resolve(__dirname, '../../../assets/sprites/units_common_atlas.json');
    const meta = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));
    expect(meta.frames.ware_offering).toBeDefined();
    expect(meta.frames.ware_offering.frame.w).toBe(36);
    expect(meta.frames.ware_offering.frame.h).toBe(36);
  });
});
