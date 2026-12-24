import { describe, test, expect } from 'vitest';
import { creatureStats, levelCost, createCreature, levelUpCreature, MAX_LEVEL } from './creature.js';
import { SPECIES } from '../data/species.js';

describe('creature math', () => {
  test('stats scale +12% HP and +8% ATK per level, speed is flat', () => {
    const b = SPECIES.cindercub.stats;
    expect(creatureStats('cindercub', 1)).toEqual({ hp: b.hp, atk: b.atk, speed: b.speed });
    expect(creatureStats('cindercub', 3)).toEqual({
      hp: Math.round(b.hp * 1.12 ** 2),
      atk: Math.round(b.atk * 1.08 ** 2),
      speed: b.speed,
    });
  });
  test('level cost curve totals 90 from 1 to 10 and is 0 at cap', () => {
    let total = 0;
    for (let l = 1; l < MAX_LEVEL; l++) {
      expect(levelCost(l)).toBe(2 * l);
      total += levelCost(l);
    }
    expect(total).toBe(90);
    expect(levelCost(10)).toBe(0);
    expect(levelCost(12)).toBe(0);
    expect(MAX_LEVEL).toBe(10);
  });
  test('createCreature fills runtime fields', () => {
    const c = createCreature('sparkit', 2);
    const s = creatureStats('sparkit', 2);
    expect(c).toMatchObject({ speciesId: 'sparkit', level: 2, maxHp: s.hp, hp: s.hp, atk: s.atk, speed: s.speed, energy: 0, maxEnergy: SPECIES.sparkit.burst.cost, alive: true, shield: null, speedBuffUntil: 0 });
    expect(typeof c.uid).toBe('string');
    expect(createCreature('sparkit').uid).not.toBe(createCreature('sparkit').uid);
  });
  test('levelUp deducts shards, heals, and refuses when poor or capped', () => {
    const c = createCreature('sparkit', 1);
    c.hp = 5;
    const events = [];
    const state = { party: [c], stable: [], shards: 1, _emit: (e) => events.push(e) };
    expect(levelUpCreature(state, c)).toBe(false);
    expect(state.shards).toBe(1);
    state.shards = 2;
    expect(levelUpCreature(state, c)).toBe(true);
    expect(state.shards).toBe(0);
    expect(c.level).toBe(2);
    expect(c.hp).toBe(c.maxHp);
    expect(c.maxHp).toBe(creatureStats('sparkit', 2).hp);
    expect(c.energy).toBe(0);
    expect(events).toContain('partyChanged');
    state.shards = 99;
    state.party[0].level = 10;
    expect(levelUpCreature(state, state.party[0])).toBe(false);
    expect(state.shards).toBe(99);
  });
  test('levelUp works on stable creatures too', () => {
    const c = createCreature('chillop', 1);
    const state = { party: [], stable: [c], shards: 10 };
    expect(levelUpCreature(state, c)).toBe(true);
    expect(c.level).toBe(2);
    expect(state.shards).toBe(8);
  });
});
