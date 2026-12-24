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
- **Capture.** Weaken a creature to ≤35% HP (elites ≤20%), then press `F` to throw an orb. The chance rises as HP falls, up to 90% at the weakest point (70% for elites). A failed throw enrages the target (+10% HP, +15% attack for 8 s). You may carry three companions in the field; further captures wait in the Stable.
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
| `node tests/capture.mjs [url] [prefix]` | Dev tool (dev server running): regenerates the `docs/screenshots/15-*.png` visual-QA shots (override the file prefix with the third argument) |
| `node tests/perf.mjs` | Dev tool (dev server running): prints draw calls, triangles and frame time per scene |

The smoke test walks the full loop in a real browser: boot → starter select → keyboard traversal and swimming → border clamp → the reaction table → capture and the double-throw guard → overflow to the Stable → party menu levelling and swapping → Beacon awaken, rest and fast travel → pause on pointer-lock loss with a frozen simulation → party wipe and revive → reload with fresh state. It writes step screenshots to `docs/screenshots/smoke-*.png`.

## Tech stack

- [Vite](https://vite.dev) + vanilla ES modules, no UI framework, no TypeScript.
- [Three.js](https://threejs.org) renderer with ACES tone mapping, a custom `EffectComposer` (RenderPass + subtle UnrealBloom + a display-space grade pass with vignette and dither), 4× MSAA on hardware GPUs, and a 1.75 device-pixel-ratio cap.
- Everything visual is procedural: no external art assets. Surface richness comes from a small painted-card and noise-detail pipeline generated at boot (see `src/engine/props.js` and `src/engine/detail.js`): alpha-tested grass/reed/flower cards with wind sway, a single seamless noise tile sampled in world space on terrain, bark, foliage, rock and ruins, vertex-coloured trail/snow/wet-shore blending, a shader water surface with sky reflection and sun glitter, and instanced cloud sheets.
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
  data/                  elements, species, regions
  engine/                renderer, terrain, water, sky, props, detail, particles, input, audio, math
  game/                  state, creature, player, traversal, playerCombat, skills, reactions
                         (reaction table), combat, enemy, projectiles, capture (+captureSystem),
                         worldObjects, creatureModel
  ui/                    hud, screens, worldLabels, minimap, icons, dom
docs/
  superpowers/specs/     design spec
  superpowers/plans/     implementation plan
  screenshots/           captured verification screenshots
tests/
  smoke.mjs              end-to-end smoke test (npm run smoke)
  capture.mjs            dev tool: regenerates the 1440x900 docs/screenshots/15-*.png QA shots
  perf.mjs               dev tool: logs draw calls, triangles and frame time per scene
  shot.mjs               one-off screenshot helper
```

`capture.mjs` and `perf.mjs` expect a dev server on `http://localhost:5173` (`npm run dev`) and use the real GPU via ANGLE/D3D11 when available.

## Notes

- Game state lives only in memory; reloading starts fresh from the title screen.
- Each region keeps its own wild population: walking or fast-travelling into a region retires the previous region's wilds and seeds the new region's encounter table.
- Debug hooks are exposed on `window.__aetherwild` (`snapshot`, `start`, `teleport`, `spawn`, reaction/capture helpers, `perf`, UI helpers) and drive the smoke test and dev tools.

## Performance

Budget: fewer than 160 draw calls and 350k triangles per frame, 1440×900, DPR capped at 1.75. `renderer.info.render` is reset once per frame in `src/engine/renderer.js` and read after the full composer chain, so the numbers below include the scene, the directional shadow map and the bloom passes. Measured with `node tests/perf.mjs gpu` (headless Chromium 1440×900, DPR 1, ANGLE/D3D11 on an NVIDIA GeForce RTX 4060; frame time is the mean of 3–5 s samples, paced by `requestAnimationFrame` at 16.7 ms):

| Scene | Draw calls | Triangles | Avg frame | FPS |
|---|---|---|---|---|
| Heartfield spawn, idle (5 s) | 87 | 180,365 | 16.67 ms | 60.0 |
| Heartfield, player + 3 Sparkits in melee range (5 s) | 125 | 189,921 | 16.72 ms | 59.8 |
| Mirrormere, regional wild population (3 s) | 88 | 181,311 | 16.67 ms | 60.0 |
| Frostspine, regional wild population (3 s) | 79 | 168,679 | 16.67 ms | 60.0 |
| Cinder Crag, regional wild population (3 s) | 140 | 194,891 | 16.67 ms | 60.0 |
| Stormreach, regional wild population (3 s) | 91 | 171,325 | 16.67 ms | 60.0 |
| Ruinhollow, regional wild population (3 s) | 111 | 189,493 | 16.67 ms | 60.0 |

What keeps it inside the budget:

- Every creature model is built from shared unit primitives and then rigid-node merged at build time (`mergeStaticParts` in `src/game/creatureModel.js`): matte opaque parts of a node collapse into one vertex-coloured mesh, glow/translucent parts keep their materials, and only the largest piece casts a shadow. A wild Sparkit now costs about a dozen draw calls including its shadow, down from ~30.
- Enemy models are distance-culled at 52 m from the camera (nameplates already fade at 48 m), so far-off regional spawns cost simulation time only.
- Props are instanced with hard population caps (450 trees, 250 rocks, 2,500 grass tufts, 80 crystals/ruins), particles/rings/beams/pillars/projectiles/nameplates are pre-allocated pools.
- Surface detail adds no draw calls: one 128×128 seamless noise tile is shared by terrain, bark, foliage, rock and ruin materials through `onBeforeCompile` (`src/engine/detail.js`), and world-space sampling makes it tile-free per object. Grass (2,400 blade-card tufts), flowers (one batch) and all tree/rock/ruin parts stay in instanced batches; wind sway runs in the vertex shader from a single time uniform. The 12 cloud sheets render as one `InstancedMesh` (previously 11 separate planes). Painted card textures (grass blades, petals) are tiny canvases generated once at boot.

Known limit: packing six or more wild creatures on top of the player in one camera frame is a deliberate stress case and reaches ~209 draw calls (201,513 triangles, 17.2 ms, 58 fps on the RTX 4060). Triangles stay well under 350k there; draw calls only exceed 160 in that artificial pile-up, not in normal exploration or 3–4 creature fights.

The test environment's software fallback (SwiftShader, used by the smoke test for portability) renders the same frames at ~6 fps (≈160 ms); that figure reflects CPU rasterisation, not the game's GPU cost, so it is not listed as a performance result.
