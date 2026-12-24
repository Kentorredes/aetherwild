import { describe, test, expect } from 'vitest';
import { ENERGY, energyFor, finalDamage, castLock, BURST_ENERGY_RULE, swingEnergy } from './combatRules.js';

describe('combat rules', () => {
  test('energy per landing action matches the spec table', () => {
    expect(ENERGY).toEqual({ normal: 1, skill: 2, hitTaken: 3, reaction: 4, mote: 10, burst: 0 });
    expect(energyFor('normal')).toBe(1);
    expect(energyFor('skill')).toBe(2);
    expect(energyFor('hitTaken')).toBe(3);
    expect(energyFor('reaction')).toBe(4);
    expect(energyFor('mote')).toBe(10);
    expect(energyFor('burst')).toBe(0);
    expect(energyFor('unknown')).toBe(0);
  });

  test('energy is granted once per landing action regardless of targets hit', () => {
    expect(swingEnergy(0)).toBe(0);
    expect(swingEnergy(1)).toBe(1);
    expect(swingEnergy(5)).toBe(1);
    expect(typeof BURST_ENERGY_RULE).toBe('string');
  });

  test('final damage multiplies reaction, vulnerability and frozen bonus', () => {
    expect(finalDamage(100)).toBe(100);
    expect(finalDamage(100, { reactionMult: 2.6 })).toBe(260);
    expect(finalDamage(100, { vuln: 0.25 })).toBe(125);
    expect(finalDamage(100, { reactionMult: 1.2, vuln: 0.25, frozenBonus: 0.2 })).toBe(180);
    expect(finalDamage(40, { reactionMult: 2.0, vuln: 0.25 })).toBe(100);
  });

  test('cast locks scale with the weight of the action', () => {
    expect(castLock('normal')).toBe(0.18);
    expect(castLock('skill')).toBe(0.25);
    expect(castLock('burst')).toBe(0.5);
    expect(castLock('normal')).toBeLessThan(castLock('skill'));
    expect(castLock('skill')).toBeLessThan(castLock('burst'));
  });
});
