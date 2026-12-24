// Elemental reaction table. Pure data + lookup, no Three.js, no side effects.
// Only direct hits are resolved here; callers own auras, FX, energy and damage.
import { ELEMENTS } from '../data/elements.js';

export const AURA_DURATION = 6;
export const FROZEN_VULN = 0.2;
export const REACTION_IDS = ['scald', 'shatter', 'bind', 'arc', 'blast', 'fracture', 'spread', 'crystal'];

export function resolveReaction(auraElement, hitElement) {
  if (!auraElement || !hitElement) return null;
  if (!ELEMENTS[auraElement] || !ELEMENTS[hitElement]) return null;
  if (auraElement === hitElement) return null;

  const pair = [auraElement, hitElement].sort().join('+');

  switch (pair) {
    case 'ember+tide':
      return { id: 'scald', name: 'Scald', mult: 2.0, color: '#ffb27a', glow: '#ffe2c4', consume: true, keepAuraElement: null, aoeRadius: 3 };
    case 'ember+frost':
      return { id: 'shatter', name: 'Shatter', mult: 2.6, color: '#ffe2d0', glow: '#ffffff', consume: true, keepAuraElement: null };
    case 'frost+tide':
      return {
        id: 'bind', name: 'Bind', mult: 1.2, color: '#c9f2ff', glow: '#ffffff', consume: false, keepAuraElement: 'frost',
        freeze: { normal: 2.5, elite: 1.2 }, frozenBonus: FROZEN_VULN,
      };
    case 'tide+volt':
      return {
        id: 'arc', name: 'Arc', mult: 1.6, color: '#b9a6ff', glow: '#efe8ff', consume: true, keepAuraElement: null,
        chain: { count: 3, radius: 8, mult: 0.6 },
      };
    case 'ember+volt':
      return { id: 'blast', name: 'Blast', mult: 2.0, color: '#ff8f5e', glow: '#ffe0b8', consume: true, keepAuraElement: null, aoeRadius: 5, knockback: 6 };
    case 'frost+volt':
      return {
        id: 'fracture', name: 'Fracture', mult: 1.5, color: '#d6b8ff', glow: '#f2e8ff', consume: true, keepAuraElement: null,
        fracture: { vuln: 0.25, duration: 6 },
      };
    default:
      break;
  }

  if (hitElement === 'gale' || auraElement === 'gale') {
    const other = hitElement === 'gale' ? auraElement : hitElement;
    if (other === 'stone') return null;
    return {
      id: 'spread', name: 'Spread', mult: 1.2, color: ELEMENTS.gale.color, glow: ELEMENTS[other].glow,
      consume: true, keepAuraElement: null, spread: { radius: 6 }, spreadElement: other,
    };
  }
  if (hitElement === 'stone' || auraElement === 'stone') {
    const other = hitElement === 'stone' ? auraElement : hitElement;
    if (other === 'stone') return null;
    return {
      id: 'crystal', name: 'Crystal', mult: 1.3, color: ELEMENTS.stone.color, glow: ELEMENTS[other].glow,
      consume: true, keepAuraElement: null, shield: { pct: 0.15, duration: 8 },
    };
  }
  return null;
}
