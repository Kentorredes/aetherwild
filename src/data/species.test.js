import { describe, test, expect } from 'vitest';
import { SPECIES, SPECIES_IDS, STARTERS, ENCOUNTERS } from './species.js';
import { REGIONS } from './regions.js';
import { ELEMENTS, ELEMENT_IDS } from './elements.js';

describe('species data', () => {
  test('eleven species, three starters, all with a full kit and model recipe', () => {
    expect(SPECIES_IDS.length).toBe(11);
    expect(STARTERS).toEqual(['cindercub', 'mizzlet', 'breezle']);
    for (const id of SPECIES_IDS) {
      const sp = SPECIES[id];
      expect(sp.id).toBe(id);
      expect(ELEMENT_IDS).toContain(sp.element);
      expect(sp.stats.hp).toBeGreaterThanOrEqual(110);
      expect(sp.stats.hp).toBeLessThanOrEqual(190);
      expect(sp.stats.atk).toBeGreaterThanOrEqual(16);
      expect(sp.stats.atk).toBeLessThanOrEqual(30);
      expect(sp.skill.id).toBeTruthy();
      expect(sp.skill.cooldown).toBeGreaterThanOrEqual(6);
      expect(sp.skill.cooldown).toBeLessThanOrEqual(10);
      expect(sp.burst.id).toBeTruthy();
      expect(sp.burst.cost).toBeGreaterThanOrEqual(60);
      expect(sp.burst.cost).toBeLessThanOrEqual(80);
      expect(sp.attack.hits).toEqual([1, 1.1, 1.5]);
      expect(['melee', 'ranged']).toContain(sp.attack.kind);
      expect(sp.model.archetype).toBeTruthy();
      expect(Object.keys(sp.model.colors).sort()).toEqual(['accent', 'primary', 'secondary']);
      for (const c of Object.values(sp.model.colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    }
    const elites = SPECIES_IDS.filter((id) => SPECIES[id].elite).sort();
    expect(elites).toEqual(['cinderox', 'glacierne', 'runewarden', 'voltaroc']);
  });
  test('elements table has six original elements with spec colors', () => {
    expect(ELEMENT_IDS).toEqual(['ember', 'tide', 'frost', 'volt', 'gale', 'stone']);
    expect(ELEMENTS.ember.color).toBe('#ff6b35');
    expect(ELEMENTS.tide.color).toBe('#3fa9f5');
    expect(ELEMENTS.frost.color).toBe('#8fe3ff');
    expect(ELEMENTS.volt.color).toBe('#b57bff');
    expect(ELEMENTS.gale.color).toBe('#5fe0c0');
    expect(ELEMENTS.stone.color).toBe('#f0b545');
  });
  test('every region has encounters, a non-elite resident, and every element is catchable wild', () => {
    const regionIds = REGIONS.map((r) => r.id);
    expect(Object.keys(ENCOUNTERS).sort()).toEqual([...regionIds].sort());
    const wildElements = new Set();
    for (const r of REGIONS) {
      const list = ENCOUNTERS[r.id];
      expect(list.length).toBeGreaterThan(0);
      expect(list.some((e) => !SPECIES[e.species].elite)).toBe(true);
      const elites = list.filter((e) => SPECIES[e.species].elite);
      expect(elites.length).toBe(['frostspine', 'cindercrag', 'stormreach', 'ruinhollow'].includes(r.id) ? 1 : 0);
      for (const e of list) {
        expect(SPECIES[e.species]).toBeTruthy();
        expect(e.level).toBeGreaterThanOrEqual(1);
        expect(e.level).toBeLessThanOrEqual(10);
        if (!SPECIES[e.species].elite) wildElements.add(SPECIES[e.species].element);
      }
    }
    expect([...wildElements].sort()).toEqual([...ELEMENT_IDS].sort());
  });
  test('each starter is also a catchable wild in its home region', () => {
    expect(ENCOUNTERS.heartfield.some((e) => e.species === 'breezle' && !SPECIES[e.species].elite)).toBe(true);
    expect(ENCOUNTERS.mirrormere.some((e) => e.species === 'mizzlet')).toBe(true);
    expect(ENCOUNTERS.cindercrag.some((e) => e.species === 'cindercub')).toBe(true);
  });
});
