// Pure traversal rules: gliding, climbing, swim exhaustion, stamina and dodge.
// No Three.js, no state, fully unit-testable.

export const STAMINA = {
  max: 100,
  sprint: 15,
  glide: 12,
  climb: 10,
  swim: 8,
  dodge: 25,
  regen: 25,
  regenDelay: 0.8,
};

// 18.4 m/s with the 1.0 -> 0.55 falloff over 0.35 s covers ~5 m (spec).
export const DODGE = { tapMax: 0.25, duration: 0.35, speed: 18.4, iframes: 0.25, cost: 25 };

export const SLOPE_CLIMB = 0.66;
export const SWIM_DEPTH = 1.2;

export function canGlide({ grounded, climbing, swimming, vy }) {
  return !grounded && !climbing && !swimming && vy < 0;
}

export function canClimb({ grounded, slope, movingIntoSlope, stamina }) {
  return !!grounded && slope >= SLOPE_CLIMB && !!movingIntoSlope && stamina > 0;
}

export function shouldSwimRespawn({ stamina, waterDepth }) {
  return stamina <= 0 && waterDepth > SWIM_DEPTH;
}

/**
 * Advances the stamina wheel by dt.
 * - drainPerSec > 0: spends stamina at that rate (clamped to 0).
 * - drainPerSec <= 0: after `regenDelay` seconds without use, regenerates 25/s.
 * `sinceUse` is the time elapsed since stamina was last spent (before this tick).
 */
export function staminaTick(stamina, drainPerSec, dt, sinceUse) {
  if (drainPerSec > 0) {
    return { stamina: Math.max(0, stamina - drainPerSec * dt), rejoined: false };
  }
  const delayLeft = Math.max(0, STAMINA.regenDelay - sinceUse);
  if (dt <= delayLeft) return { stamina, rejoined: false };
  const regenTime = Math.min(dt, dt - delayLeft);
  const next = Math.min(STAMINA.max, stamina + STAMINA.regen * regenTime);
  return { stamina: next, rejoined: next >= STAMINA.max };
}
