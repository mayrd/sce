/**
 * S4WN v2 — Pure Game Speed Stepper (Babylon-free)
 *
 * Steps and cycles simulation speed cleanly across 1x <-> 1.5x <-> 2x <-> 4x <-> 8x.
 */

export const GAME_SPEED_STEPS = [1, 1.5, 2, 4, 8] as const;

export function stepGameSpeed(current: number, direction: 1 | -1): number {
  let idx = 0;
  for (let i = 0; i < GAME_SPEED_STEPS.length; i++) {
    if (GAME_SPEED_STEPS[i] <= current) idx = i;
  }
  const nextIdx = Math.max(0, Math.min(GAME_SPEED_STEPS.length - 1, idx + direction));
  return GAME_SPEED_STEPS[nextIdx];
}

export function cycleGameSpeed(current: number): number {
  const idx = GAME_SPEED_STEPS.findIndex((s) => Math.abs(s - current) < 0.001);
  return GAME_SPEED_STEPS[(idx === -1 ? 0 : idx + 1) % GAME_SPEED_STEPS.length];
}
