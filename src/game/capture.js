// Pure capture rules: weakening thresholds, capture chance, target picking.
export const WEAKEN_THRESHOLD = 0.35;
export const ELITE_THRESHOLD = 0.2;
export const CAPTURE_RANGE = 18;
export const CAPTURE_CONE = Math.cos((35 * Math.PI) / 180);

export function isWeakened(hp, maxHp, elite = false) {
  if (maxHp <= 0) return false;
  return hp / maxHp <= (elite ? ELITE_THRESHOLD : WEAKEN_THRESHOLD) + 1e-9;
}

export function captureChance(hp, maxHp, elite = false) {
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  const raw = 0.15 + 0.75 * (1 - ratio) - (elite ? 0.2 : 0);
  return Math.max(0.05, Math.min(0.95, raw));
}

/**
 * Picks the wild creature an orb would hit: alive, already weakened, within
 * CAPTURE_RANGE and inside the forward cone. Nearest weakened target wins.
 * candidates: [{ id, pos:{x,z}, weakened, alive, elite }]
 */
export function pickCaptureTarget(playerPos, aimDir, candidates) {
  const len = Math.hypot(aimDir.x, aimDir.z) || 1;
  const fx = aimDir.x / len;
  const fz = aimDir.z / len;
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!c || !c.alive || !c.weakened) continue;
    const dx = c.pos.x - playerPos.x;
    const dz = c.pos.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > CAPTURE_RANGE) continue;
    if (dist > 1.2) {
      const dot = (dx * fx + dz * fz) / dist;
      if (dot < CAPTURE_CONE) continue;
    }
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}
