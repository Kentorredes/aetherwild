# Aetherwild — *Tame the Elements*

An original, fully procedural creature-collecting action game that runs in the browser. Explore the open wilds of **Aetheria** in third person, climb, glide, swim and dodge with a single stamina wheel, fight wild and elite creatures in real time with elemental skills and bursts, trigger elemental reactions, and capture weakened creatures with a thrown orb. Awaken the six Beacons, grow your party, restore balance to a world on the edge of storm.

Everything you see and hear is generated at runtime: Three.js geometry, procedural surface-texture sets, vertex-coloured terrain, shader water and sky, canvas-drawn icons, particle FX, WebAudio synthesised music and sound effects. The only bundled files are the web fonts in `public/fonts/`.

## Play

**Play online:** <https://kentorredes.github.io/aetherwild/> — works on desktop browsers and on phones in landscape (touch controls appear automatically).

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

**On a phone** (landscape only; open the game in a phone browser and touch controls appear automatically — add `?touch=1` to force them or `?touch=0` to hide them):

| Touch | Action |
|---|---|
| Drag anywhere on the left side | Floating joystick — move |
| Drag on the right side of the world | Look around (a tap or drag never attacks) |
| Attack (big button, bottom-right) | Attack combo; hold to keep attacking |
| Jump / Dodge | Jump (tap again in the air to glide) / Dodge dash |
| Sprint | Tap to toggle sprint on or off |
| Skill / Burst | Elemental skill / burst (right-hand cluster) |
| Tap the prompt pill | Interact (beacon, chest) or throw a capture orb |
| Tap a party card | Swap the active companion |
| Party / Pause (top-right) | Party & Stable menu / pause menu |

Menus are tap-driven on a phone-sized landscape screen, and holding the phone upright shows a "rotate your phone" overlay and pauses the game. Touch devices render at a 1.25 pixel-ratio cap without composer MSAA (shadows and bloom stay); desktop output is unchanged. A touchscreen laptop gets the touch layout and phone preset; clicking the world still locks the pointer and the mouse keeps desktop look sensitivity (`?touch=0` forces the desktop layout instead).

Traversal is per species: run speed is the active companion's Speed stat and sprinting multiplies it by that species' sprint factor (Cindercub baseline: 6.4 m/s run, 10.0 m/s sprint), while acceleration, braking, turning, jump height, glide, climb, swim and dodge each follow the creature's own handling profile — a Runewarden carries real weight through a turn, a Sparkit changes direction almost on the spot. Wild creatures move on the same principles, with per-species inertia and turn rates.

## Movement traits

| Species | Feel | Sprint m/s | Jump m | Glide fwd / sink m/s | Dash m | Swim m/s |
|---|---|---|---|---|---|---|
| Sparkit | Lightning hare: snappiest ground control, longest dash, no wings | 11.4 | 1.95 | 8.8 / 2.7 | 5.5 | 3.7 |
| Mizzlet | Floating sprite: long floaty jump, quick in the air, fastest swimmer | 9.8 | 2.00 | 9.8 / 1.7 | 5.3 | 4.2 |
| Breezle | Ribbon fox: fast, low-sink glider, light and quick on its feet | 10.9 | 2.00 | 10.6 / 1.8 | 5.3 | 3.6 |
| Glimmoth | Moth: highest jump and slowest sink, drifts down from anywhere | 10.3 | 2.05 | 10.2 / 1.6 | 5.1 | 3.2 |
| Chillop | Puffin: paddles well, short hop, average on land | 9.0 | 1.70 | 8.6 / 2.3 | 4.8 | 3.9 |
| Cindercub | Balanced beast: the baseline every profile is measured against | 10.0 | 1.80 | 9.0 / 2.4 | 5.0 | 3.5 |
| Glacierne | Big puffin: heavy build, slow to turn, steady wings | 8.6 | 1.62 | 9.6 / 2.0 | 4.6 | 3.3 |
| Cinderox | Big beast: big momentum, low heavy jump, weak glide | 9.0 | 1.50 | 8.0 / 3.2 | 4.3 | 3.0 |
| Voltaroc | Colossus: big flyer with the fastest glide, slow on the ground | 10.9 | 1.85 | 10.8 / 1.9 | 4.8 | 3.4 |
| Bouldrin | Stone golem: slow to start and turn, long skid, short heavy hop | 8.1 | 1.42 | 6.8 / 4.0 | 4.0 | 2.4 |
| Runewarden | Great stone warden: the heaviest body, widest turns, shortest dash | 7.6 | 1.32 | 6.2 / 4.4 | 3.7 | 2.0 |

Dodge distances are the ideal 0.35 s falloff from the profile's dodge speed (in-engine at 60 Hz the measured dash lands about 0.25–0.45 m higher). Exact numbers live in `src/game/handling.js` and are pinned by `src/game/handling.test.js`.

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
| `npm test` | Vitest unit tests (rules, reactions, capture, state, terrain, math, surface foundry, surface detail, mesh kit, creature model) |
| `npm run smoke` | End-to-end Playwright smoke test against `vite preview` (boots its own preview on port 4173, or uses `BASE_URL`) |
| `node tests/capture.mjs [url] [prefix]` | Dev tool (dev server running): regenerates the `docs/screenshots/15-*.png` visual-QA shots (override the file prefix with the third argument) |
| `node tests/perf.mjs [gpu\|sw] [url]` | Dev tool (dev server running): prints draw calls, triangles and frame time per scene (default `gpu` uses ANGLE/D3D11; `sw` forces SwiftShader) |
| `node tests/movement.mjs [url]` | Dev tool (dev server running): per-species handling probe — measures acceleration, stop distance, jump peak, reversal, sprint, dodge, glide-sink swap and wild-creature inertia in-engine and checks them against the design table |
| `node tests/touch.mjs [url]` | Mobile touch probe (Playwright phone emulation, CDP multi-touch): 26 checks covering touch layer detection, joystick, look drag (touch gain and mouse gain on a touch device), multi-touch, attack / jump / dodge / sprint, skill / burst, prompt and party taps (incl. hidden-pill hit testing and Enter activation), menus, stuck-input release, portrait overlay, safe-area insets, phone renderer preset and font loading. No URL → local dev server; pass `https://kentorredes.github.io/aetherwild/` for the live site. Captures `docs/screenshots/mobile-*.png` unless `--no-shots` is passed |

The smoke test walks the full loop in a real browser: boot → starter select → keyboard traversal and swimming → border clamp → the reaction table → capture and the double-throw guard → overflow to the Stable → party menu levelling and swapping → Beacon awaken, rest and fast travel → pause on pointer-lock loss with a frozen simulation → party wipe and revive → reload with fresh state. It writes step screenshots to `docs/screenshots/smoke-*.png`.

## Tech stack

- [Vite](https://vite.dev) + vanilla ES modules, no UI framework, no TypeScript.
- [Three.js](https://threejs.org) renderer with ACES tone mapping (exposure 1.15), a custom `EffectComposer` (RenderPass + subtle UnrealBloom 0.42 / radius 0.6 / threshold 0.82 + OutputPass + a display-space grade pass with saturation 1.10, contrast 1.05, warm-highlight / cool-shadow split tone, vignette 0.42 and dither), 4× MSAA on hardware GPUs, and a 1.75 device-pixel-ratio cap. Touch devices get a lighter preset: a 1.25 pixel-ratio cap and no composer MSAA (shadows, bloom and grade stay); `createRenderer` reports `quality: 'touch' | 'full'`.
- Touch controls are a thin DOM layer (`src/ui/touch.js`, `src/styles/touch.css`) over the existing input object: it feeds virtual keys, virtual clicks, an analog move axis and look deltas into `src/engine/input.js`, so keyboard / mouse / gameplay code reads the same codes and the desktop path is numerically unchanged. Pure constants and mapping helpers live in `src/engine/touchMath.js` (`vitest`). Touch mode is detected from touch hardware (`?touch=1` / `?touch=0` override).
- Everything visual is procedural: no external art assets. A surface-texture foundry (`src/engine/textures.js`) generates 13 seamless RGBA sets (height, roughness variation, pattern/tint, mask — grass, dirt, rock, sand, snow, bark, leaf, stone, wood, metal, fur, scale, wave) as mipmapped `DataTexture`s at 256² on desktop and 128² on touch. `injectSurfaceDetail()` (`src/engine/detail.js`) samples them world-/object-space triplanar (no UVs needed), modulates albedo and roughness and derives gradient-perturbed normals, while composing with a pre-existing `onBeforeCompile` such as wind sway: no extra draw calls, one shared material patch per mode (the program cache key includes the mode and the baked scale/strength/tint options). Because it replaces `normal` after `normal_fragment_maps`, a material uses either this detail normal or an up-normal hook that writes `normal` in `normal_fragment_begin` — never both.
- World dressing (`src/engine/props.js`, helpers in `src/engine/meshKit.js`): terrain blends textured grass / dirt trail / rock / sand / snow layers by region, slope, trail and wet shore; broadleaf trees have smooth tapered trunks with root flare, limbs and a merged multi-lobe canopy, pines have merged drooping tiers with snow-dusted tops in Frostspine, and dead trees are gnarled trunks with kinked branches; rocks are displaced smooth icospheres; ruins are fluted lathe columns, beveled blocks and torus arches with mossy stone detail; crystals are smooth with a fresnel emissive rim and lava flows with a scrolling magma pattern; grass is 3-plane painted star cards (4,500 tufts on `full`, 2,400 on `touch`) with wind sway, and flowers use three painted variants. Beacon spires and chests (`src/game/worldObjects.js`) are rebuilt as smooth textured meshes with painted vertex-colour bands, rune inlays, beveled trim and soft additive shader light shafts.
- Sky and water: the sky dome is a 3-stop gradient (zenith → mid → warm horizon) with a horizon haze band, sun disc + halo + scattering glow, `full`-only cirrus streaks and 18 painted cumulus billboards in two drifting layers (one instanced draw call); every region has its own sky/fog palette, a warm key light (2.8) with a ±38 m 2048 shadow frustum, cool hemisphere fill and linear fog (70 → 400). The lake (`src/engine/water.js`) is a custom shader with vertex swell, three scrolling wave-normal samples, depth absorption (turquoise shallows → deep azure), crest glow, fresnel sky reflection, two sun glints and noisy shoreline foam driven by the shore depth attribute.
- Creatures (`src/game/creatureModel.js`) keep their species, silhouettes, rigs, animations and API but are built from smooth, denser primitives with no flat shading. Matte parts merge into one lit mesh per rigid node with baked vertex colour; the shared lit materials paint procedural fur, scale or rock patterns in object space, lift ambient, add a two-tone warm/cool read and a cool fresnel rim, and eyes are dark glossy ovals with two catchlights (golems keep glowing rune eyes).
- WebAudio synthesis for all music (region-keyed generative pads, plucks and arps) and 28 SFX recipes.
- Creatures handle per species. `src/game/handling.js` holds one pure movement profile per species (acceleration, braking, turn rate, air control, sprint factor, jump peak and gravity, glide forward/sink, climb, swim, dodge speed, footstep interval). The player controller reads the active creature's profile fresh every frame, so swapping mid-glide or mid-air changes the handling immediately; wild creatures use the same profiles for acceleration, braking, turn rate and idle wander speed instead of stepping toward targets. Motion coupling is animation-only: the creature model banks into turns, pitches with speed changes and compresses on landing (`src/game/creatureModel.js`), and rigs blend their gait continuously with actual speed.
- Vitest for unit tests, Playwright (Chromium, SwiftShader-capable) for the smoke test, the mobile touch probe and screenshots.
- **Hosting / deployment:** the game is public at <https://kentorredes.github.io/aetherwild/> from the public repository [`Kentorredes/aetherwild`](https://github.com/Kentorredes/aetherwild). Every push to `main` runs `.github/workflows/pages.yml` on GitHub Actions: `npm ci` → `npx vitest run` → `npm run build` → `actions/upload-pages-artifact` (`dist/`) → `actions/deploy-pages` to GitHub Pages. The build is fully relative (`base: './'`), so `dist/` also works from any subpath.

## Project layout

```
index.html
public/fonts/            bundled Cinzel + Outfit web fonts
public/favicon.svg
src/
  main.js                boot, context, frame loop, modes, debug hooks
  styles/                base tokens, HUD, screens, touch (touch layer + compact phone menus)
  data/                  elements, species, regions
  engine/                renderer (desktop + phone preset), terrain, textures (surface foundry),
                         detail (triplanar surface detail), meshKit (smooth prop geometry helpers),
                         sky, water, props, particles, input (keyboard / mouse / virtual touch),
                         audio, math, touchMath (pure touch constants + mapping helpers)
  game/                  state, creature, handling (per-species movement profiles), player,
                         traversal, playerCombat, skills, reactions (reaction table), combat,
                         enemy, projectiles, capture (+captureSystem), worldObjects,
                         creatureModel
  ui/                    hud, screens, touch (joystick, look, button cluster, rotate overlay),
                         worldLabels, minimap, icons, dom
.github/workflows/
  pages.yml              CI: vitest + build, deploy dist/ to GitHub Pages on every push to main
docs/
  superpowers/specs/     design specs (game, mobile touch controls & online play)
  superpowers/plans/     implementation plans
  screenshots/           captured verification screenshots (desktop 15-*, smoke-*, mobile-*)
tests/
  smoke.mjs              end-to-end smoke test (npm run smoke)
  touch.mjs              mobile touch probe (Playwright phone emulation + CDP multi-touch)
  capture.mjs            dev tool: regenerates the 1440x900 docs/screenshots/15-*.png QA shots
  perf.mjs               dev tool: logs draw calls, triangles and frame time per scene
  movement.mjs           dev tool: per-species handling probe (checks handling against the design table)
  shot.mjs               one-off screenshot helper
```

`capture.mjs`, `perf.mjs` and `movement.mjs` expect a dev server on `http://localhost:5173` (`npm run dev`) and use the real GPU via ANGLE/D3D11 when available.

## Notes

- Game state lives only in memory; reloading starts fresh from the title screen.
- Each region keeps its own wild population: walking or fast-travelling into a region retires the previous region's wilds and seeds the new region's encounter table.
- Debug hooks are exposed on `window.__aetherwild` (`snapshot`, `start`, `teleport`, `spawn`, reaction/capture helpers, `perf`, UI helpers) and drive the smoke test and dev tools.

## Performance

Budget: fewer than 160 draw calls in normal play, at most 650k triangles per frame, 60 fps on every scene at 1440×900, DPR capped at 1.75. `renderer.info.render` is reset once per frame in `src/engine/renderer.js` and read after the full composer chain, so the numbers below include the scene, the directional shadow map and the bloom passes. Measured with `node tests/perf.mjs gpu` (headless Chromium 1440×900, DPR 1, ANGLE/D3D11 on an NVIDIA GeForce RTX 4060; frame time is the mean of 3–5 s samples, paced by `requestAnimationFrame` at 16.7 ms). Ranges are the min–max of three consecutive runs; wild populations vary by a handful of draw calls and a few hundred triangles between runs as creatures wander in and out of the 52 m cull distance:

| Scene | Draw calls | Triangles | Avg frame | FPS |
|---|---|---|---|---|
| Heartfield spawn, idle (5 s) | 85–89 | 585,951–585,959 | 16.67 ms | 60.0 |
| Heartfield, player + 3 Sparkits in melee range (5 s) | 121 | 608,607 | 16.72 ms | 59.8 |
| Heartfield + 6 enemies, stress case (5 s) | 209–216 | 636,937–636,951 | 16.67 ms | 60.0 |
| Mirrormere, regional wild population (3 s) | 84–95 | 533,083–540,603 | 16.67 ms | 60.0 |
| Frostspine, regional wild population (3 s) | 76–77 | 546,923–548,859 | 16.67 ms | 60.0 |
| Cinder Crag, regional wild population (3 s) | 138–147 | 588,885–594,837 | 16.67 ms | 60.0 |
| Stormreach, regional wild population (3 s) | 87–88 | 544,365–544,397 | 16.67 ms | 60.0 |
| Ruinhollow, regional wild population (3 s) | 113 | 606,277 | 16.67 ms | 60.0 |

Every scene renders at 60 fps (the 3-Sparkit sample averages 59.8 because a single vsync interval lands in a 5 s window); normal play stays at or below 147 draw calls and 606k triangles. Boot on the local preview build is 1.70 s on average of three loads (2.9 s first/cold load, ~1.1 s warm); generating all 13 full-resolution 256² surface sets takes 429 ms of that in the browser.

What keeps it inside the budget:

- Every creature model is built from shared unit primitives and then rigid-node merged at build time (`mergeStaticParts` in `src/game/creatureModel.js`): matte opaque parts of a node collapse into one vertex-coloured mesh using the shared lit fur/scale/rock material, glow/translucent parts keep their materials, and only the largest piece casts a shadow. A wild Sparkit costs about a dozen draw calls including its shadow, down from ~30.
- Enemy models are distance-culled at 52 m from the camera (nameplates already fade at 48 m), so far-off regional spawns cost simulation time only.
- Props are instanced from fixed scatter target counts: 211 trees (101 broadleaf, 68 pines, 42 dead), 410 rocks/pebbles (106 base boulders, 119 satellite boulders, 185 pebbles — 225 boulders across three instanced batches and pebbles in one lighter batch), 4,500 grass tufts as 3-plane star cards on `full` (2,400 on `touch`), flowers (target counts 170 Heartfield / 80 Mirrormere / 70 Stormreach / 70 Ruinhollow across three painted variants), plus crystals, ruins and reeds — each family in one or a few instanced batches. Particles/rings/beams/pillars/projectiles/nameplates are pre-allocated pools, and the 18 drifting cloud billboards render as one `InstancedMesh`.
- Surface detail adds no draw calls: the 13 seamless generated sets (256² on `full`, 128² on `touch`) are sampled triplanar in the existing material shaders through `injectSurfaceDetail()` (`src/engine/detail.js`), and world-space sampling makes them tile-free across merged and instanced geometry without UVs. Wind sway runs in the vertex shader from a single time uniform; the beacon light-shaft shader is procedural noise with no texture unit. Beacon bodies and chests stay one merged mesh each, and only chest bodies cast shadows.
- The low-HP party card uses a static warning gradient instead of a looping opacity animation, which keeps the HUD off the compositor's critical path when a pack of enemies is attacking.

Known limit: packing six or more wild creatures on top of the player in one camera frame is a deliberate stress case and reaches 209–216 draw calls (about 637k triangles). It holds 60 fps on the RTX 4060; draw calls only exceed 160 in that artificial pile-up, not in normal exploration or 3–4 creature fights (≤147 calls, ≤606k triangles).

Touch preset: same rebuilt geometry and instance counts as `full`, 128² surface textures, 2,400 grass tufts, DPR cap 1.25, no composer MSAA (shadows, bloom and grade stay). Real-phone frame rate has not been measured in this loop.

The software fallback (SwiftShader, used by the smoke test for portability; `node tests/perf.mjs sw`) renders the same frames far slower — 1.5–2.6 fps (≈380–650 ms per frame) across these scenes; that figure reflects CPU rasterisation, not the game's GPU cost, so it is not listed as a performance result. Shaders still compile and render correctly there, which is what the smoke test and screenshot tools rely on.
