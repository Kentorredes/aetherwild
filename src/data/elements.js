// The six original elements of Aetherwild. Colors are the single source of truth
// and are injected into CSS as custom properties at boot.
export const ELEMENT_IDS = ['ember', 'tide', 'frost', 'volt', 'gale', 'stone'];

export const ELEMENTS = {
  ember: { id: 'ember', name: 'Ember', color: '#ff6b35', glow: '#ffc09a', deep: '#7a2410', icon: 'flame' },
  tide: { id: 'tide', name: 'Tide', color: '#3fa9f5', glow: '#b3e2ff', deep: '#0d3a66', icon: 'droplet' },
  frost: { id: 'frost', name: 'Frost', color: '#8fe3ff', glow: '#e2f8ff', deep: '#1f5a78', icon: 'snowflake' },
  volt: { id: 'volt', name: 'Volt', color: '#b57bff', glow: '#e2ccff', deep: '#3c1d70', icon: 'bolt' },
  gale: { id: 'gale', name: 'Gale', color: '#5fe0c0', glow: '#c2f7ea', deep: '#14594a', icon: 'swirl' },
  stone: { id: 'stone', name: 'Stone', color: '#f0b545', glow: '#ffe4ad', deep: '#6b4a12', icon: 'diamond' },
};

export const elementColor = (id) => ELEMENTS[id]?.color ?? '#ffffff';
