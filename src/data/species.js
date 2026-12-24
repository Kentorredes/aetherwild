// The eleven original creatures of Aetherwild and where they live.
// Kit ids are executed in src/game/skills.js; model recipes are built in
// src/game/creatureModel.js.

export const SPECIES = {
  cindercub: {
    id: 'cindercub', name: 'Cindercub', element: 'ember', role: 'bruiser', roleLabel: 'Bruiser',
    elite: false, starter: true,
    lore: 'A lion-hearted cub whose tail-flame burns brighter with every friend it makes.',
    stats: { hp: 150, atk: 25, speed: 6.4 },
    attack: { kind: 'melee', range: 2.8, arc: 1.9, hits: [1, 1.1, 1.5] },
    skill: { id: 'flamePounce', name: 'Flame Pounce', cooldown: 8, mult: 2.2, desc: 'Pounce forward in a corona of embers, scorching everything in a small blast.' },
    burst: { id: 'pyreRoar', name: 'Pyre Roar', cost: 70, mult: 3.6, desc: 'A searing cone of flame that leaves the ground burning for 4 seconds.' },
    model: { archetype: 'beast', scale: 0.95, colors: { primary: '#e8642c', secondary: '#ffd9a8', accent: '#ffb347' }, features: ['flameTail', 'earTufts', 'chestFluff', 'emberChest'] },
  },
  mizzlet: {
    id: 'mizzlet', name: 'Mizzlet', element: 'tide', role: 'support', roleLabel: 'Support',
    elite: false, starter: true,
    lore: 'A gentle droplet spirit that floats above the shallows, humming to calm storms.',
    stats: { hp: 125, atk: 22, speed: 6.2 },
    attack: { kind: 'ranged', range: 16, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 23, radius: 0.5, color: '#3fa9f5' } },
    skill: { id: 'soothingSpring', name: 'Soothing Spring', cooldown: 9, mult: 1.8, desc: 'A bubbling splash that heals the whole party for 20% of max HP.' },
    burst: { id: 'tidalBloom', name: 'Tidal Bloom', cost: 65, mult: 3.2, desc: 'A blossoming wave that crashes down at the target, then mends the party for 15%.' },
    model: { archetype: 'sprite', scale: 0.9, colors: { primary: '#3d9be9', secondary: '#bfe8ff', accent: '#ffffff' }, features: ['finEars', 'orbRing', 'dropletTail'] },
  },
  breezle: {
    id: 'breezle', name: 'Breezle', element: 'gale', role: 'skirmisher', roleLabel: 'Skirmisher',
    elite: false, starter: true,
    lore: 'A ribbon-tailed fox that rides the high winds and never seems to touch the grass.',
    stats: { hp: 120, atk: 23, speed: 6.9 },
    attack: { kind: 'ranged', range: 14, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 26, radius: 0.45, color: '#5fe0c0' } },
    skill: { id: 'updraft', name: 'Updraft', cooldown: 7, mult: 2.0, desc: 'Kicks up a slicing ring of wind and launches you skyward — glide away or dive back in.' },
    burst: { id: 'cyclone', name: 'Cyclone', cost: 65, mult: 2.6, desc: 'Summons a pulling vortex for 4 seconds that grinds everything caught inside.' },
    model: { archetype: 'fox', scale: 1.0, colors: { primary: '#43c9ad', secondary: '#e9fff8', accent: '#1c8f7a' }, features: ['ribbonTail', 'earTufts', 'scarf'] },
  },
  sparkit: {
    id: 'sparkit', name: 'Sparkit', element: 'volt', role: 'skirmisher', roleLabel: 'Skirmisher',
    elite: false, starter: false,
    lore: 'A jittery hare whose bolt-shaped ears crackle whenever it gets excited.',
    stats: { hp: 130, atk: 21, speed: 7.2 },
    attack: { kind: 'melee', range: 2.3, arc: 1.7, hits: [1, 1.1, 1.5] },
    skill: { id: 'staticDash', name: 'Static Dash', cooldown: 6, mult: 2.5, desc: 'Blink forward as a bolt of lightning, shocking everything along the line.' },
    burst: { id: 'overloadChain', name: 'Overload Chain', cost: 60, mult: 3.0, desc: 'A thunderclap that leaps between up to three foes.' },
    model: { archetype: 'jack', scale: 0.8, colors: { primary: '#f2c531', secondary: '#3a2d6b', accent: '#b57bff' }, features: ['boltEars', 'boltTail', 'cheekSparks'] },
  },
  chillop: {
    id: 'chillop', name: 'Chillop', element: 'frost', role: 'caster', roleLabel: 'Caster',
    elite: false, starter: false,
    lore: 'A round snowbird with a crest of living ice. Its waddle is surprisingly fast.',
    stats: { hp: 140, atk: 20, speed: 5.8 },
    attack: { kind: 'ranged', range: 15, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 20, radius: 0.55, color: '#8fe3ff' } },
    skill: { id: 'iceShards', name: 'Ice Shards', cooldown: 7, mult: 0.9, desc: 'Fires three splinters of ice in a tight fan.' },
    burst: { id: 'blizzard', name: 'Blizzard', cost: 65, mult: 2.8, desc: 'A howling snowfield that chills and slows everything inside for 4 seconds.' },
    model: { archetype: 'puffin', scale: 0.85, colors: { primary: '#eaf6ff', secondary: '#8fd8f5', accent: '#8fe3ff' }, features: ['crystalCrest', 'iceTail', 'bellyPatch'] },
  },
  bouldrin: {
    id: 'bouldrin', name: 'Bouldrin', element: 'stone', role: 'tank', roleLabel: 'Tank',
    elite: false, starter: false,
    lore: 'A sleepy little golem. Moss grows on whichever shoulder it has not moved in a while.',
    stats: { hp: 185, atk: 22, speed: 5.6 },
    attack: { kind: 'melee', range: 2.9, arc: 2.1, hits: [1, 1.1, 1.5] },
    skill: { id: 'stoneSkin', name: 'Stone Skin', cooldown: 10, mult: 0.8, desc: 'Wraps itself in a 25%-HP stone ward for 8 seconds and thumps nearby foes.' },
    burst: { id: 'quake', name: 'Quake', cost: 75, mult: 3.0, desc: 'Splits the earth in a wide ring, stunning everything hit for 2 seconds.' },
    model: { archetype: 'golem', scale: 1.15, colors: { primary: '#8b7a63', secondary: '#5f5446', accent: '#6fcf97' }, features: ['floatingFists', 'mossShoulder', 'boulderBack'] },
  },
  glimmoth: {
    id: 'glimmoth', name: 'Glimmoth', element: 'gale', role: 'support', roleLabel: 'Support',
    elite: false, starter: false,
    lore: 'A rare dusk moth said to carry good fortune on its powdery wings.',
    stats: { hp: 115, atk: 19, speed: 6.6 },
    attack: { kind: 'ranged', range: 16, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 21, radius: 0.5, color: '#b9f5e6' } },
    skill: { id: 'tailwind', name: 'Tailwind', cooldown: 9, mult: 1.5, desc: 'A gust that speeds the whole party up by 25% for 8 seconds.' },
    burst: { id: 'moonsilk', name: 'Moonsilk', cost: 70, mult: 2.0, desc: 'Silver dust drifts down, healing the party for 30% and searing foes.' },
    model: { archetype: 'moth', scale: 0.95, colors: { primary: '#d9c8ff', secondary: '#5fe0c0', accent: '#fff3c4' }, features: ['wideWings', 'featherAntennae', 'glowTail'] },
  },
  cinderox: {
    id: 'cinderox', name: 'Cinderox', element: 'ember', role: 'bruiser', roleLabel: 'Elite Bruiser',
    elite: true, starter: false,
    lore: 'The horned warden of Cinder Crag. Its hooves leave glowing prints in the ash.',
    stats: { hp: 175, atk: 27, speed: 6.0 },
    attack: { kind: 'melee', range: 3.2, arc: 2.2, hits: [1, 1.1, 1.5] },
    skill: { id: 'magmaStomp', name: 'Magma Stomp', cooldown: 8, mult: 2.4, desc: 'A ground-shaking stomp that erupts in a ring of magma.' },
    burst: { id: 'eruption', name: 'Eruption', cost: 75, mult: 3.2, desc: 'Two staggered blasts of molten rock burst around Cinderox.' },
    model: { archetype: 'beast', scale: 1.55, colors: { primary: '#8f2d1c', secondary: '#ffb347', accent: '#ff6b35' }, features: ['horns', 'flameTail', 'emberChest', 'bigShoulders'] },
  },
  glacierne: {
    id: 'glacierne', name: 'Glacierne', element: 'frost', role: 'caster', roleLabel: 'Elite Caster',
    elite: true, starter: false,
    lore: 'An ancient snowbird crowned with antlers of glacier ice. Blizzards follow its call.',
    stats: { hp: 165, atk: 26, speed: 5.8 },
    attack: { kind: 'ranged', range: 17, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 21, radius: 0.65, color: '#aeefff' } },
    skill: { id: 'icicleVolley', name: 'Icicle Volley', cooldown: 8, mult: 0.7, desc: 'Looses five long icicles in a wide fan.' },
    burst: { id: 'whiteout', name: 'Whiteout', cost: 75, mult: 2.8, desc: 'A white wall of frost that freezes briefly and slows everything it touches.' },
    model: { archetype: 'puffin', scale: 1.7, colors: { primary: '#dff1fb', secondary: '#6ea9d8', accent: '#aef0ff' }, features: ['crystalAntlers', 'bellyPatch', 'iceWings', 'crownCrest'] },
  },
  voltaroc: {
    id: 'voltaroc', name: 'Voltaroc', element: 'volt', role: 'skirmisher', roleLabel: 'Elite Striker',
    elite: true, starter: false,
    lore: 'A storm roc that nests atop Stormreach. Thunder answers its shriek.',
    stats: { hp: 160, atk: 28, speed: 7.0 },
    attack: { kind: 'ranged', range: 16, arc: 0, hits: [1, 1.1, 1.5], proj: { speed: 25, radius: 0.55, color: '#c9a6ff' } },
    skill: { id: 'stormDive', name: 'Storm Dive', cooldown: 7, mult: 2.6, desc: 'Dives in a streak of lightning, detonating on impact.' },
    burst: { id: 'thunderCage', name: 'Thunder Cage', cost: 75, mult: 3.0, desc: 'Bars of lightning slam down and arc between up to four foes.' },
    model: { archetype: 'colossus', scale: 1.45, colors: { primary: '#6d4bc4', secondary: '#e7dcff', accent: '#b57bff' }, features: ['bigWings', 'boltCrest', 'tailFan'] },
  },
  runewarden: {
    id: 'runewarden', name: 'Runewarden', element: 'stone', role: 'tank', roleLabel: 'Elite Guardian',
    elite: true, starter: false,
    lore: 'A silent colossus of Ruinhollow. The golden runes on its body spell a forgotten promise.',
    stats: { hp: 190, atk: 25, speed: 5.4 },
    attack: { kind: 'melee', range: 3.3, arc: 2.3, hits: [1, 1.1, 1.5] },
    skill: { id: 'bulwark', name: 'Bulwark', cooldown: 9, mult: 1.8, desc: 'Raises a rune-lit ward worth 25% of max HP and pulses with force.' },
    burst: { id: 'judgmentPillars', name: 'Judgment Pillars', cost: 80, mult: 3.4, desc: 'Three pillars of golden stone crash down around the Warden.' },
    model: { archetype: 'golem', scale: 1.6, colors: { primary: '#9a8f7c', secondary: '#4b423e', accent: '#f0b545' }, features: ['floatingFists', 'runeInlays', 'crownStone', 'bigShoulders'] },
  },
};

export const SPECIES_IDS = Object.keys(SPECIES);
export const STARTERS = ['cindercub', 'mizzlet', 'breezle'];

/** Wild populations per region: [{ species, level, elite }]. Each entry is one spawn slot. */
export const ENCOUNTERS = {
  heartfield: [
    { species: 'sparkit', level: 1 }, { species: 'sparkit', level: 1 }, { species: 'sparkit', level: 2 }, { species: 'sparkit', level: 2 },
    { species: 'breezle', level: 3 }, { species: 'breezle', level: 3 },
    { species: 'glimmoth', level: 4 },
  ],
  mirrormere: [
    { species: 'mizzlet', level: 2 }, { species: 'mizzlet', level: 2 }, { species: 'mizzlet', level: 2 }, { species: 'mizzlet', level: 3 }, { species: 'mizzlet', level: 3 },
    { species: 'sparkit', level: 2 }, { species: 'sparkit', level: 2 },
    { species: 'glimmoth', level: 4 },
  ],
  frostspine: [
    { species: 'chillop', level: 4 }, { species: 'chillop', level: 4 }, { species: 'chillop', level: 4 }, { species: 'chillop', level: 5 }, { species: 'chillop', level: 5 },
    { species: 'glacierne', level: 8, elite: true },
  ],
  cindercrag: [
    { species: 'sparkit', level: 4 }, { species: 'sparkit', level: 4 }, { species: 'sparkit', level: 4 },
    { species: 'bouldrin', level: 4 }, { species: 'bouldrin', level: 4 }, { species: 'bouldrin', level: 5 },
    { species: 'cindercub', level: 5 },
    { species: 'cinderox', level: 8, elite: true },
  ],
  stormreach: [
    { species: 'sparkit', level: 4 }, { species: 'sparkit', level: 4 }, { species: 'sparkit', level: 5 },
    { species: 'breezle', level: 5 }, { species: 'breezle', level: 5 },
    { species: 'glimmoth', level: 5 },
    { species: 'voltaroc', level: 8, elite: true },
  ],
  ruinhollow: [
    { species: 'bouldrin', level: 5 }, { species: 'bouldrin', level: 5 }, { species: 'bouldrin', level: 5 }, { species: 'bouldrin', level: 6 }, { species: 'bouldrin', level: 6 },
    { species: 'runewarden', level: 8, elite: true },
  ],
};

// Elites span levels 8-10: 760 HP at L8 up to 800 HP at L10 (spec: 600-800).
export const ELITE_STATS = { hpBase: 620, hpPerLevel: 20, atk: 24 };
