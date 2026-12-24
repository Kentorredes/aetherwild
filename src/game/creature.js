// Creature runtime math: stats, leveling, creation.
import { SPECIES } from '../data/species.js';

export const MAX_LEVEL = 10;
export const HP_GROWTH = 1.12;
export const ATK_GROWTH = 1.08;

let uidCounter = 0;

export function creatureStats(speciesId, level) {
  const base = SPECIES[speciesId].stats;
  const lv = Math.max(1, Math.min(MAX_LEVEL, level));
  return {
    hp: Math.round(base.hp * HP_GROWTH ** (lv - 1)),
    atk: Math.round(base.atk * ATK_GROWTH ** (lv - 1)),
    speed: base.speed,
  };
}

/** Shards needed to go from `level` to `level + 1`. 0 at the cap. */
export function levelCost(level) {
  return level >= MAX_LEVEL ? 0 : 2 * level;
}

export function createCreature(speciesId, level = 1) {
  const sp = SPECIES[speciesId];
  if (!sp) throw new Error(`Unknown species: ${speciesId}`);
  const lv = Math.max(1, Math.min(MAX_LEVEL, level));
  const s = creatureStats(speciesId, lv);
  uidCounter += 1;
  return {
    uid: `c${uidCounter}_${speciesId}`,
    speciesId,
    level: lv,
    maxHp: s.hp,
    hp: s.hp,
    atk: s.atk,
    speed: s.speed,
    energy: 0,
    maxEnergy: sp.burst.cost,
    alive: true,
    shield: null,
    speedBuffUntil: 0,
  };
}

/** Spends state.shards to level a creature (party or stable). Heals to full. */
export function levelUpCreature(state, creature) {
  if (!creature || creature.level >= MAX_LEVEL) return false;
  const cost = levelCost(creature.level);
  if (state.shards < cost) return false;
  if (!state.party?.includes(creature) && !state.stable?.includes(creature)) return false;
  state.shards -= cost;
  creature.level += 1;
  const s = creatureStats(creature.speciesId, creature.level);
  creature.maxHp = s.hp;
  creature.atk = s.atk;
  creature.speed = s.speed;
  creature.hp = creature.maxHp;
  creature.alive = true;
  creature.energy = 0;
  state._emit?.('partyChanged', state);
  state._emit?.('shardsChanged', state.shards);
  return true;
}
