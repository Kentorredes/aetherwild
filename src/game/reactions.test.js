import { describe, test, expect } from 'vitest';
import { resolveReaction, AURA_DURATION, FROZEN_VULN, REACTION_IDS } from './reactions.js';

const both = (a, b, id, extra) => {
  for (const [x, y] of [[a, b], [b, a]]) {
    const r = resolveReaction(x, y);
    expect(r?.id).toBe(id);
    expect(r).toMatchObject(extra);
  }
};

describe('reaction table', () => {
  test('constants match the spec', () => {
    expect(AURA_DURATION).toBe(6);
    expect(FROZEN_VULN).toBe(0.2);
    expect(REACTION_IDS.sort()).toEqual(['arc', 'bind', 'blast', 'crystal', 'fracture', 'scald', 'shatter', 'spread']);
  });
  test('every reaction pair resolves with the spec numbers', () => {
    both('ember', 'tide', 'scald', { mult: 2.0, aoeRadius: 3, consume: true });
    both('ember', 'frost', 'shatter', { mult: 2.6, consume: true });
    both('volt', 'tide', 'arc', { mult: 1.6, consume: true, chain: { count: 3, radius: 8, mult: 0.6 } });
    both('volt', 'ember', 'blast', { mult: 2.0, consume: true, aoeRadius: 5, knockback: 6 });
    both('volt', 'frost', 'fracture', { mult: 1.5, consume: true, fracture: { vuln: 0.25, duration: 6 } });
    for (const el of ['ember', 'tide', 'frost', 'volt']) both('gale', el, 'spread', { mult: 1.2, consume: true, spread: { radius: 6 } });
    for (const el of ['ember', 'tide', 'frost', 'volt']) both('stone', el, 'crystal', { mult: 1.3, consume: true, shield: { pct: 0.15, duration: 8 } });
  });
  test('tide + frost binds and keeps a frost aura', () => {
    for (const [a, b] of [['tide', 'frost'], ['frost', 'tide']]) {
      const r = resolveReaction(a, b);
      expect(r).toMatchObject({ id: 'bind', mult: 1.2, consume: false, keepAuraElement: 'frost', freeze: { normal: 2.5, elite: 1.2 } });
    }
  });
  test('spread carries the aura element and crystal consumes the aura', () => {
    const s = resolveReaction('tide', 'gale');
    expect(s).toMatchObject({ id: 'spread', spreadElement: 'tide', consume: true });
    expect(resolveReaction('stone', 'ember')).toMatchObject({ id: 'crystal', consume: true });
  });
  test('same element, gale+stone, and missing aura are not reactions', () => {
    for (const el of ['ember', 'tide', 'frost', 'volt', 'gale', 'stone']) expect(resolveReaction(el, el)).toBeNull();
    expect(resolveReaction('gale', 'stone')).toBeNull();
    expect(resolveReaction('stone', 'gale')).toBeNull();
    expect(resolveReaction(null, 'ember')).toBeNull();
    expect(resolveReaction('ember', null)).toBeNull();
    expect(resolveReaction('nope', 'ember')).toBeNull();
  });
  test('every reaction has a name and a display color', () => {
    for (const [a, b] of [['ember', 'tide'], ['ember', 'frost'], ['tide', 'frost'], ['volt', 'tide'], ['volt', 'ember'], ['volt', 'frost'], ['gale', 'tide'], ['stone', 'frost']]) {
      const r = resolveReaction(a, b);
      expect(typeof r.name).toBe('string');
      expect(r.name.length).toBeGreaterThan(2);
      expect(r.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
