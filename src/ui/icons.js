// Thin-line original icon set. Every icon is a 24x24 stroked SVG using currentColor.
const P = {
  // ----- elements -----
  flame: '<path d="M12 3c1.4 3.2 5 4.8 5 9.2a5 5 0 0 1-10 0c0-1.8.8-3.1 1.8-4.1.1 1.5.8 2.3 1.6 2.6C10.5 7.9 11 5.4 12 3z"/><path d="M12 20.8c1.5 0 2.6-1.1 2.6-2.5"/>',
  droplet: '<path d="M12 3.4c3.2 3.9 5.5 6.7 5.5 10a5.5 5.5 0 0 1-11 0c0-3.3 2.3-6.1 5.5-10z"/><path d="M9.4 13.8c0 1.5 1 2.7 2.4 3"/>',
  snowflake: '<path d="M12 2.5v19M3.9 7.2l16.2 9.6M20.1 7.2 3.9 16.8M12 6l-2.2-1.8M12 6l2.2-1.8M12 18l-2.2 1.8M12 18l2.2 1.8M6.6 9.4l-.3-2.7M17.4 14.6l.3 2.7M17.4 9.4l.3-2.7M6.6 14.6l-.3 2.7"/>',
  bolt: '<path d="M13.4 2.5 5 13.3h5.2L9.6 21.5 19 10.4h-5.6z"/>',
  swirl: '<path d="M12 3.8a8.2 8.2 0 1 0 8.2 8.2"/><path d="M12 8a4 4 0 1 0 4 4"/><path d="M12 11.2c1.2-.7 2.7.1 2.7 1.6"/><path d="M3.8 12c0-2.6 1.2-4.9 3-6.3"/>',
  diamond: '<path d="M12 2.6 20 9.3 12 21.4 4 9.3z"/><path d="M4 9.3h16M12 2.6 8.6 9.3 12 21.4l3.4-12.1z"/>',
  // ----- ui -----
  heart: '<path d="M12 20.4S4 15.3 4 9.5A4.2 4.2 0 0 1 12 7.1a4.2 4.2 0 0 1 8 2.4c0 5.8-8 10.9-8 10.9z"/>',
  shield: '<path d="M12 3 5 5.8v5.4c0 4.6 3 7.8 7 9.6 4-1.8 7-5 7-9.6V5.8z"/>',
  sword: '<path d="M20 4 9.6 14.4M20 4l-5.4.6M20 4l-.6 5.4M6 13l5 5M4.5 15.5l4 4M6.6 18.4 4 21"/>',
  orb: '<circle cx="12" cy="12" r="7.5"/><path d="M8.4 9.2c1-1.6 2.7-2.4 4.5-2.3"/><path d="M12 9.5 14.1 12 12 14.5 9.9 12z"/>',
  map: '<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13"/>',
  key: '<circle cx="9.8" cy="9.8" r="4"/><path d="M12.7 12.7 20.5 20.5M16.5 16.5l-2.2 2.2M19 19l-1.6 1.6"/>',
  star: '<path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6 6.8 19.4l1-5.9L3.5 9.4l5.9-.8z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="M5 12.6l4.5 4.5L19 7.4"/>',
  beacon: '<path d="M12 2.6 9.2 10l1.2 8h3.2l1.2-8z"/><path d="M5 21h14M8 13.4l-2.6 1.6M16 13.4l2.6 1.6M10 14h4"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/>',
  crest: '<path d="M4 17.2 3 8l5 3.5L12 5l4 6.5L21 8l-1 9.2zM4.5 20h15"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2"/>',
  play: '<path d="M8 5.3v13.4l11-6.7z"/>',
  sound: '<path d="M4 9.6h3.4L12 5.6v12.8l-4.6-4H4zM15.4 9.2a4 4 0 0 1 0 5.6M18 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  home: '<path d="M4 11.5 12 4l8 7.5M6.5 10v9.6h11V10M10 19.6v-5h4v5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  wing: '<path d="M3 17c5-1 9-5 11-11 2 3 2 6 1 8 2-1 3.5-2.8 4.5-5.4.6 5-2.4 9.4-8.5 10.4-3 .5-5.6-.4-8-2z"/>',
  compass: '<circle cx="12" cy="12" r="8.6"/><path d="M15.4 8.6 13.2 13.2 8.6 15.4l2.2-4.6z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  party: '<circle cx="9" cy="8" r="3"/><path d="M3.5 20c.6-3.4 2.8-5 5.5-5s4.9 1.6 5.5 5"/><circle cx="17" cy="9" r="2.2"/><path d="M16 15.2c2.3.1 4 1.5 4.5 4.4"/>',
  // ----- skill / burst glyphs -----
  claw: '<path d="M5.6 18.6c3.2-1.2 6.4-4.2 8.6-8.6M9 20.4c2.2-2 5-5.2 6.8-9.4M12.4 21.2c2.2-2 4.2-5.4 5-8.6"/>',
  spring: '<path d="M12 3.8c2.6 3.2 4.2 5.2 4.2 7.8a4.2 4.2 0 0 1-8.4 0c0-2.6 1.6-4.6 4.2-7.8z"/><path d="M12 10v6M9 13h6"/>',
  updraft: '<path d="M4.5 16.4c3.2-1 4.4-4 7.4-4.2M4.5 11c4-1 6.2-5 11.4-5.2M7.6 20.4c3.2-1 5.2-3 9.4-3.1"/><path d="M16.8 3.6 19.2 6l-2.4 2.4"/>',
  dash: '<path d="M3.6 16.6l6.2-4.2-4-1 7.4-4.2-2.2 5.2 6.2-2.2-5.4 7.4-2-5.4z"/>',
  shards: '<path d="M6 19.4 9 4.6l2 2.2-3 12.6zM11.6 19.4 14.2 9.8l2 1.4-2.6 8.2zM17 19.4l1.4-5.6 1.8 1.2-1.4 4.4z"/>',
  stoneskin: '<path d="M12 3 6 6v5.5c0 4 2.4 6.8 6 8.6 3.6-1.8 6-4.6 6-8.6V6z"/><path d="M12 7v9M8.6 11.6h6.8"/>',
  wind: '<path d="M3 9h10a2.6 2.6 0 1 0-2.6-2.6M3 13h15a2.4 2.4 0 1 1-2.4 2.4M3 17h7"/>',
  stomp: '<path d="M12 3.6v8.2M8.4 8.6 12 12.2l3.6-3.6M4 17.2c2.5 2 5.2 3 8 3s5.5-1 8-3M6.2 20.6c2 .8 3.9 1.2 5.8 1.2s3.8-.4 5.8-1.2"/>',
  volley: '<path d="M12 21V10M12 21 5.6 8.2M12 21l6.4-12.8M12 21l-3.2-13.2M12 21l3.2-13.2"/>',
  vortex: '<path d="M12 3a9 9 0 1 0 9 9M12 7.4a4.6 4.6 0 1 0 4.6 4.6M12 11.4a.7.7 0 1 0 .7.7"/>',
  chain: '<path d="M13 2.6 6 12h5l-1 9.4L18 11h-5z"/><path d="M2.8 7.2 5.2 9.6M21.2 16.8l-2.4-2.4"/>',
  blizzard: '<path d="M12 3v18M5 6.6l14 10.8M19 6.6 5 17.4M12 6.4 9.6 4.4M12 6.4l2.4-2M12 17.6l-2.4 2M12 17.6l2.4 2"/>',
  quake: '<path d="M3 20.4h18M7 20.4l2.4-5 2 2 2.6-7 2 3 2-5M9 4.2l1.5 2M14.6 3.6 16 5.6M12 7.4l1 1.8"/>',
  moon: '<path d="M19 14.4A8 8 0 0 1 9.6 5 8 8 0 1 0 19 14.4z"/><path d="M17.4 3.6l.7 1.5 1.6.4-1.2 1.2.3 1.7-1.4-.8-1.4.8.3-1.7-1.2-1.2 1.6-.4z"/>',
  burst: '<path d="M12 2.8 14 9l6.4 2-6.4 2-2 6.4-2-6.4L3.6 11 10 9z"/><path d="M19.2 3.2l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z"/>',
  cage: '<path d="M5 4v16M9.4 4v16M14.6 4v16M19 4v16M3 8h18M3 16h18"/>',
  pillars: '<path d="M4 21h4V9L6 4.6 4 9zM10 21h4V7L12 3 10 7zM16 21h4V9l-2-4.4L16 9zM2.6 21h18.8"/>',
  upgrade: '<path d="M12 20V6M6 11.6 12 5.6l6 6M5 21h14"/>',
  swap: '<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
};

const ELEMENT_ICONS = { ember: 'flame', tide: 'droplet', frost: 'snowflake', volt: 'bolt', gale: 'swirl', stone: 'diamond' };

const KIT_ICONS = {
  // skills
  flamePounce: 'claw', soothingSpring: 'spring', updraft: 'updraft', staticDash: 'dash',
  iceShards: 'shards', stoneSkin: 'stoneskin', tailwind: 'wind', magmaStomp: 'stomp',
  icicleVolley: 'volley', stormDive: 'dash', bulwark: 'stoneskin',
  // bursts
  pyreRoar: 'burst', tidalBloom: 'spring', cyclone: 'vortex', overloadChain: 'chain',
  blizzard: 'blizzard', quake: 'quake', moonsilk: 'moon', eruption: 'burst',
  whiteout: 'blizzard', thunderCage: 'cage', judgmentPillars: 'pillars',
};
const ELEMENT_KIT_ICONS = { flamePounce: 'claw', soothingSpring: 'spring', updraft: 'updraft', staticDash: 'dash', iceShards: 'shards', stoneSkin: 'stoneskin', tailwind: 'wind', magmaStomp: 'stomp', icicleVolley: 'volley', stormDive: 'dash', bulwark: 'stoneskin', pyreRoar: 'burst', tidalBloom: 'spring', cyclone: 'vortex', overloadChain: 'chain', blizzard: 'blizzard', quake: 'quake', moonsilk: 'moon', eruption: 'burst', whiteout: 'blizzard', thunderCage: 'cage', judgmentPillars: 'pillars' };

export const ICON_NAMES = Object.keys(P);

export function hasIcon(name) { return !!P[name]; }

export function svgIcon(name, size = 24, extraClass = '') {
  const body = P[name] || P.star;
  return `<svg class="icon ${extraClass}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function elementIcon(element, size = 24) {
  return svgIcon(ELEMENT_ICONS[element] || 'diamond', size, 'icon-el');
}

export function elementIconName(element) {
  return ELEMENT_ICONS[element] || 'diamond';
}

export function kitIcon(kitId, size = 24) {
  return svgIcon(KIT_ICONS[kitId] || ELEMENT_KIT_ICONS[kitId] || 'burst', size);
}

export function kitIconName(kitId) {
  return KIT_ICONS[kitId] || ELEMENT_KIT_ICONS[kitId] || 'burst';
}
