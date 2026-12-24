// World constants and the six regions of Aetheria.
export const WORLD_SIZE = 400;
export const HALF = 200;
export const PLAY_RADIUS = 170;
export const WATER_LEVEL = 0;

/** Mirrormere's lake bowl. Centered on the Mirrormere region centre. */
export const LAKE = { x: -84, z: 56, radius: 44, shore: 16, depth: 9 };

export const REGIONS = [
  {
    id: 'heartfield', name: 'Heartfield', element: 'gale',
    center: { x: 0, z: 14 }, radius: 56, beacon: { x: 0, z: 14 },
    palette: { grass: [0.36, 0.58, 0.24], rock: [0.52, 0.5, 0.42], sand: [0.74, 0.68, 0.47], fog: '#bcd9ea' },
    sky: { top: '#2f6fc4', horizon: '#cfe6f5' },
    music: { root: 62, mode: 'major', tempo: 84 },
  },
  {
    id: 'mirrormere', name: 'Mirrormere', element: 'tide',
    center: { x: -84, z: 56 }, radius: 60, beacon: { x: -100, z: 108 },
    palette: { grass: [0.24, 0.5, 0.42], rock: [0.4, 0.46, 0.5], sand: [0.78, 0.74, 0.58], fog: '#b9dce8' },
    sky: { top: '#2a74b8', horizon: '#c6e9f2' },
    music: { root: 57, mode: 'lydian', tempo: 78 },
  },
  {
    id: 'frostspine', name: 'Frostspine', element: 'frost',
    center: { x: -24, z: -98 }, radius: 68, beacon: { x: -24, z: -86 },
    palette: { grass: [0.82, 0.88, 0.93], rock: [0.5, 0.58, 0.7], sand: [0.86, 0.9, 0.95], fog: '#cfe2f2' },
    sky: { top: '#4b82c8', horizon: '#e4eef8' },
    music: { root: 66, mode: 'minor', tempo: 70 },
  },
  {
    id: 'cindercrag', name: 'Cinder Crag', element: 'ember',
    center: { x: 86, z: 70 }, radius: 62, beacon: { x: 86, z: 74 },
    palette: { grass: [0.42, 0.26, 0.2], rock: [0.24, 0.2, 0.2], sand: [0.5, 0.3, 0.22], fog: '#d9a184' },
    sky: { top: '#7a4a52', horizon: '#f0b586' },
    music: { root: 50, mode: 'phrygian', tempo: 92 },
  },
  {
    id: 'stormreach', name: 'Stormreach', element: 'volt',
    center: { x: 102, z: -32 }, radius: 58, beacon: { x: 96, z: -34 },
    palette: { grass: [0.34, 0.36, 0.5], rock: [0.4, 0.4, 0.5], sand: [0.5, 0.5, 0.58], fog: '#b7b9d6' },
    sky: { top: '#4a4f9a', horizon: '#d9c8ef' },
    music: { root: 59, mode: 'dorian', tempo: 104 },
  },
  {
    id: 'ruinhollow', name: 'Ruinhollow', element: 'stone',
    center: { x: 6, z: 112 }, radius: 52, beacon: { x: 6, z: 112 },
    palette: { grass: [0.46, 0.5, 0.3], rock: [0.56, 0.53, 0.46], sand: [0.68, 0.62, 0.48], fog: '#d8d2bb' },
    sky: { top: '#5b84b8', horizon: '#ecdfc2' },
    music: { root: 55, mode: 'mixolydian', tempo: 76 },
  },
];

export const REGION_BY_ID = Object.fromEntries(REGIONS.map((r) => [r.id, r]));

/** Where the player starts (just south of the Heartfield beacon). */
export const SPAWN = { x: 0, z: 22 };
