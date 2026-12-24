# Aetherwild — *Tame the Elements*

An original, fully procedural creature-collecting action game that runs in the browser. Explore the open wilds of **Aetheria** in third person, climb, glide, swim and dodge with a single stamina wheel, fight wild and elite creatures in real time with elemental skills and bursts, trigger elemental reactions, and capture weakened creatures with a thrown orb. Awaken the six Beacons, grow your party, restore balance to a world on the edge of storm.

Everything you see and hear is generated at runtime: Three.js geometry, vertex-coloured terrain, shader water and sky, canvas-drawn icons, particle FX, WebAudio synthesised music and sound effects. The only bundled files are the web fonts in `public/fonts/`.

## Play

```bash
npm install        # three (runtime) + vite / vitest / playwright (dev)
npm run dev        # dev server on http://localhost:5173
npm run build      # production bundle in dist/
npm run preview    # serve the production build on http://localhost:4173
```

Open the dev or preview URL in a desktop browser, click **Begin Journey**, pick one of the three starter companions (Cindercub, Mizzlet or Breezle) and follow the road from the Heartfield Beacon.

## Controls

| Input | Action |
|---|---|
| `W` `A` `S` `D` | Move |
| Mouse (click the world to lock the pointer) | Look around |
| `Shift` hold | Sprint (drains stamina) |
| `Shift` tap | Dodge dash with brief invulnerability (25 stamina) |
| `Space` | Jump; press again while falling to open the glider |
| Walk into a steep wall | Auto-climb while stamina lasts |
| `LMB` | Normal attack combo (3 hits) |
| `E` | Elemental skill |
| `Q` | Elemental burst (needs full energy) |
| `1` `2` `3` | Swap active companion |
| `F` | Interact (beacon, chest) or throw a capture orb at a weakened creature |
| `Tab` | Party & Stable menu (pause, level up, reorder) |
| `Esc` | Pause / close the current menu |
| `M` | Mute / unmute audio |

## How it plays

- **Explore.** Six regions ring the central Heartfield: the lake bowl of Mirrormere, the snowy peaks of Frostspine, the lava-cracked Cinder Crag, windswept Stormreach and the terraced ruins of Ruinhollow. Travelling with a stamina budget — sprinting, gliding, climbing, swimming and dodging all draw from the same wheel — is the core of movement.
- **Fight.** Every attack, skill and burst carries an element: **Ember, Tide, Frost, Volt, Gale, Stone**. A direct elemental hit leaves a 6-second aura; hitting a different element triggers the reaction:
  - Ember + Tide → **Scald** (2.0×, splash)
  - Ember + Frost → **Shatter** (2.6×)
  - Tide + Frost → **Bind** (1.2×, freezes; keeps Frost aura, +20% damage while frozen)
  - Volt + Tide → **Arc** (1.6×, chains to 3 nearby foes)
  - Volt + Ember → **Blast** (2.0×, AoE + knockback)
  - Volt + Frost → **Fracture** (1.5×, +25% vulnerability)
  - Gale + any → **Spread** (1.2×, swirls the aura outward)
  - Stone + any → **Crystal** (1.3×, grants a shield)
  - Stone + Gale is inert (no reaction). Persistent damage zones never apply auras or trigger reactions.
- **Capture.** Weaken a creature to ≤35% HP (elites ≤20%), then press `F` to throw an orb. The chance rises as HP falls, up to 95%. A failed throw enrages the target (+10% HP, +15% attack for 8 s). You may carry three companions in the field; further captures wait in the Stable.
- **Grow.** Open shard chests and awaken Beacons for Aether Shards, then spend them in the Party menu to level companions (cost `2 × level`, up to level 10). Awakened Beacons heal the party, set your respawn point and unlock fast travel.
- **Survive.** If the whole party faints you revive at the last Beacon. Lose pointer lock while playing and the game pauses.

## World at a glance

| Region | Terrain | Wild / elite species |
|---|---|---|
| Heartfield | Rolling meadow, start plateau | Sparkit, Breezle, Glimmoth (rare) |
| Mirrormere | Lake bowl and shore | Mizzlet, Sparkit, Glimmoth |
| Frostspine | Snowy peaks | Chillop, Glacierne (elite) |
| Cinder Crag | Red-black ridges, lava cracks | Sparkit, Bouldrin, Cindercub, Cinderox (elite) |
| Stormreach | Windswept ridge, spires | Sparkit, Breezle, Glimmoth, Voltaroc (elite) |
| Ruinhollow | Terraced ruins | Bouldrin, Runewarden (elite) |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Preview the production build on port 4173 |
| `npm test` | Vitest unit tests (pure logic: rules, reactions, capture, state, terrain, math) |
| `npm run smoke` | End-to-end Playwright smoke test against `vite preview` (boots its own preview on port 4173, or uses `BASE_URL`) |

The smoke test walks the full loop in a real browser: boot → starter select → keyboard traversal and swimming → border clamp → the reaction table → capture and the double-throw guard → overflow to the Stable → party menu levelling and swapping → Beacon awaken, rest and fast travel → pause on pointer-lock loss with a frozen simulation → party wipe and revive → reload with fresh state. It writes step screenshots to `docs/screenshots/smoke-*.png`.

## Tech stack

- [Vite](https://vite.dev) + vanilla ES modules, no UI framework, no TypeScript.
- [Three.js](https://threejs.org) renderer with ACES tone mapping, a custom `EffectComposer` (RenderPass + subtle UnrealBloom) and a 1.75 device-pixel-ratio cap.
- WebAudio synthesis for all music (region-keyed generative pads, plucks and arps) and 28 SFX recipes.
- Vitest for unit tests, Playwright (Chromium, SwiftShader-capable) for the smoke test and screenshots.

## Project layout

```
index.html
public/fonts/            bundled Cinzel + Outfit web fonts
public/favicon.svg
src/
  main.js                boot, context, frame loop, modes, debug hooks
  styles/                base tokens, HUD, screens
  data/                  elements (+reaction table), species, regions
  engine/                renderer, terrain, water, sky, props, particles, input, audio, math
  game/                  state, creature, player, traversal, playerCombat, skills, combat,
                         enemy, projectiles, capture (+captureSystem), worldObjects, creatureModel
  ui/                    hud, screens, worldLabels, minimap, icons, dom
docs/
  superpowers/specs/     design spec
  superpowers/plans/     implementation plan
  screenshots/           captured verification screenshots
tests/
  smoke.mjs              end-to-end smoke test
  shot.mjs               one-off screenshot helper
```

## Notes

- Game state lives only in memory; reloading starts fresh from the title screen.
- Debug hooks are exposed on `window.__aetherwild` (snapshot, start, teleport, spawn, reactions/capture helpers, UI click helpers) and drive the smoke test.
- Performance is tuned for a 160-draw-call / 350k-triangle frame budget; see the numbers below.

### Performance snapshot

See [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) for the measured draw calls, triangle count and frame time on the reference machine.
