// Pure combat math: energy table, damage formula, cast locks.
export const ENERGY = { normal: 1, skill: 2, hitTaken: 3, reaction: 4, mote: 10, burst: 0 };

export const BURST_ENERGY_RULE = 'A burst consumes all energy and grants no energy itself; energy is only gained once per landing action.';

export function energyFor(kind) {
  return ENERGY[kind] ?? 0;
}

export function finalDamage(base, { reactionMult = 1, vuln = 0, frozenBonus = 0 } = {}) {
  return base * reactionMult * (1 + vuln) * (1 + frozenBonus);
}

const CAST_LOCK = { normal: 0.18, skill: 0.25, burst: 0.5 };
export function castLock(kind) {
  return CAST_LOCK[kind] ?? CAST_LOCK.normal;
}

/** Energy for a swing: granted once if it landed on at least one target. */
export function swingEnergy(hits) {
  return hits > 0 ? ENERGY.normal : 0;
}
