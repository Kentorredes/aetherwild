# Aetherwild — Stylized-Realistic Visual Overhaul (design)

Date: 2026-12-26 · Status: approved (2026-12-26) · Builder check done
(builder-review calls: touch runs the same rebuilt geometry; beacon spires and chests are in scope.
User chose the recommended creature source: stay procedural, no third-party models.)

## Intent and why

The game reads as a low-poly toy. The user asked for it to look **textured, high-quality and
realistic**, with **Genshin Impact** named as the quality bar. Literal Genshin fidelity (hundreds of
artists' authored models, textures and bespoke shaders) is not reachable by a procedural browser
game, so the target is Genshin's **look pillars**, reached procedurally:

- smooth, dense, organic forms instead of faceted `flatShading` primitives;
- rich surface detail everywhere (generated albedo + height/normal + roughness "texture sets")
  blended by region, slope and altitude;
- lush layered vegetation, sunlit canopies, textured cliffs and ruins;
- vibrant colour: deep azure skies with warm horizons, bright stylized water, coloured shadows;
- soft anime-styled creatures with painted gradients, glossy eyes and a strong rim light;
- punchier lighting and post (contrast, warm highlights, cool shadows, restrained bloom).

Everything stays **original and generated at runtime** (no bundled art beyond the existing fonts,
no new runtime dependencies). Desktop gets full quality; phones keep the lighter touch preset.

## Goals

- No flat-shaded hero asset left (terrain, trees, rocks, ruins, creatures, beacon spires, chests).
  Smooth normals with real procedural textures, normal/height detail and roughness variation on
  every large surface.
- Terrain stops reading as flat green vertex paint: grass / dirt trail / rock / sand / snow layers
  are textured, normal-perturbed and blended, with re-authored, more saturated region palettes.
- Trees, pines, dead trees, rocks and ruins are rebuilt as textured, believable shapes (trunks with
  root flare and limbs, multi-lobe leaf canopies, layered drooping pines, displaced boulders,
  eroded stone) at higher instanced density, inside the draw-call budget.
- Creatures keep their species, silhouettes, features, rigs and animations but render smooth and
  "painted": procedural fur/scale pattern, soft two-tone shading, glossy anime eyes, brighter rim.
- Water, sky, fog and lighting are retuned together per region: vivid stylized lake (depth colour,
  scrolling wave normals, fresnel sky reflection, shoreline foam), sun disc + halo, lit cumulus
  clouds, horizon haze, warmer key light, cooler fill, crisper shadows.
- The result is visibly "Genshin-like" in screenshots at 1440×900 and on the phone preset, while
  every existing test suite, probe, control and gameplay number stays green.

## Non-goals

- No Genshin characters, regions, names, assets, models, music or UI; Aetherwild's original IP is
  unchanged (species, elements, region names, HUD, screens).
- No bundled texture files, glTF props, environment maps or new runtime dependencies; no change to
  the "everything is generated at runtime" rule (fonts stay the only static files).
- No gameplay, physics, collision-rule, balance, audio, control or layout changes. `heightAt`,
  `regionAt`, `slopeAt`, `waterDepthAt`, `trailDistance` and spawn/beacon data stay numerically
  identical, so movement/smoke probes and the minimap keep their ground truth.
- No SSAO/GTAO/screen-space reflection/volumetric fog passes (cost and SwiftShader risk); ambient
  occlusion is baked into vertex colours and textures instead.
- No new species, regions, animations or features; no UI restyle.

## Anti-goals

- No leftover `flatShading: true` on hero meshes (trees, rocks, ruins, terrain, creatures, beacon
  spires, chests).
- No washed-out pastel look, no flat green carpet, no faceted blobs or flat-coloured cones.
- No drop below the performance bar: 60 fps on every `perf.mjs gpu` scene on the RTX 4060, draw
  calls < 160 in normal desktop play, no per-frame allocations in hot loops.
- No broken or dark creature shading (e.g. double-sided cards lit from below, inverted normals).
- No regression in `npx vitest run`, `npx vite build`, `tests/smoke.mjs`, `tests/movement.mjs`,
  `tests/touch.mjs` (local and live), `tests/capture.mjs` errors, or the touch renderer contract
  (`quality` = `full`/`touch`, DPR caps, MSAA off on touch, shadows/bloom/grade on).

## Constraints

- Stack: Vite 8 + vanilla ES modules + Three.js 0.187 (only `three/addons` already used). Static
  build served from GitHub Pages at `/aetherwild/` (`base: './'`).
- Everything procedural and deterministic: seeded `mulberry32` only, no `Math.random()` in world or
  texture generation; textures generated once at boot.
- Shaders must compile on the SwiftShader software path used by the smoke test (no compute, no
  WebGL2-only extensions, no huge fragment loops in the terrain/grass shaders).
- Phones: the touch preset (DPR ≤ 1.25, no composer MSAA, grass count cap 2,400, smaller generated
  textures) must keep the 26-check touch probe green; mobile frame rate is not measurable on real
  hardware in this loop (already a deferred minor) but shader/memory cost must stay modest.
- Renderer contract used by probes: `view.quality` (`'full' | 'touch'`), `TOUCH_MAX_DPR = 1.25`,
  `MAX_DPR = 1.75`, shadows + bloom + grade always on.

## Approaches considered

- **A — Stylized-realistic "open-world anime", fully procedural (picked by the user).** Smooth
  dense meshes, generated texture sets with normal/roughness detail, rebuilt vegetation and rocks,
  painted creature shading, richer water/sky/lighting/post. Keeps zero bundled assets, original IP
  and the phone path. Trade-off: reads as a polished anime open-world, not a 1:1 Genshin copy.
- **B — Photoreal PBR nature.** Realistic textures and naturalistic animals; clashes with the
  creature-collector charm, costs more GPU and does not give the Genshin look. Not picked.
- **C — Bundled authored assets** (offline-generated texture atlases/normal maps, glTF props).
  Closer to production texture quality, but breaks the runtime-only rule, adds download weight and
  still cannot produce Genshin-grade rigged characters. Not picked.

## The design

Eight workstreams. A new shared module set under `src/engine/` (names are the builder's call) backs
terrain, props, creatures and water:

### 1. Procedural surface-texture foundry (`src/engine/textures.js`, replaces the 128 px tile role of `detail.js`)

- Deterministic seamless tileable generators (periodic value-noise fbm, Worley/cellular, directional
  streaks, drawn strokes) producing a **surface set** per family: one RGBA `DataTexture` with
  **R = height, G = roughness variation, B = tint/pattern, A = mask**, plus the shader derives
  perturbed normals from height by sampling the height channel at small offsets (triplanar for
  props, planar world-XZ for terrain). 256×256 on `full`, 128×128 on `touch`, mipmapped,
  `NoColorSpace`; generated once, lazily, at boot.
- Families: `grass`, `dirt`, `terrainRock` (strata + cracks), `sand`, `snow`, `bark` (vertical
  furrows), `leaf` (clumped foliage mottle), `stone` (block cracks + moss), `fur` (soft directional
  strokes), `scale`/`cell` (for golem/crystal creatures). Water reuses a `wave` height tile.
- `injectSurfaceDetail(material, mode, opts)` is generalised (or replaced by a new material helper):
  wraps any existing `onBeforeCompile`/cache key, samples the set with world/object-space
  coordinates, modulates albedo, perturbs the shading normal, and shifts roughness. Existing wind
  sway and up-normal hooks keep composing.
- Cost: a handful of 256² textures (≈ 3 MB VRAM) and memoryless shader sampling; no extra draw calls.

### 2. Terrain (`src/engine/terrain.js`)

- `heightAt` and all pure functions untouched. Vertex colours re-authored as brighter, deeper,
  more saturated base colours per region (sunlit yellow-green → deep green drift, cool rock, wet
  sand, turquoise lakebed, white snow caps) — they remain the biome/weight carrier.
- Terrain material (one mesh, one material, one draw call) gets: region ground texture at two
  scales (macro colour drift ~30 m + fine grain), rock layer blended on steep slopes and high
  ground, snow grain/sparkle on high ridges, dirt texture on the existing trail, wet-sand darkening
  and glossy roughness on the shoreline, normal perturbation (flat grass moderate, rock strong),
  roughness variation. Grid stays 192×192 (optional 256 on `full` if boot time allows).

### 3. World dressing (`src/engine/props.js` + geometry helpers)

- Shared builders: smooth normals, seeded vertex displacement, tapered lathe limbs, vertex-colour
  AO ramp (dark at base/underside, bright at top).
- **Broadleaf trees:** smooth tapered trunk with root flare, 3–4 real limbs, canopy = 5–7
  overlapping displaced smooth leaf masses merged into **one** canopy geometry per tree (one
  instanced batch, replacing today's 3), tinted by sunlit top / shaded underside, leaf-texture
  shading + wind sway. Density up (≈ 71 → ~100 on `full`).
- **Pines:** trunk + 5–6 drooping, irregular-rim tiers merged into one foliage geometry per tree;
  needle-texture shading; snow-dusted upper tiers in Frostspine. Density up (≈ 64 → ~90).
- **Dead trees:** gnarled trunk plus 2–3 kinked branches merged (no cone hat).
- **Rocks:** 2–3 displaced, smooth boulder geometries (subdivided icospheres, noise displacement,
  flat base) with stratified rock texture, normal perturbation and moss on up-facing parts; small
  clusters instead of single lumps; pebbles folded into the same batch.
- **Ruins:** eroded, bevel-edged pillar/cap blocks and arches with block-crack stone texture, normal
  detail and moss streaks; rubble kept in the same batch.
- **Grass:** 3-plane star cards per tuft, 2–3 painted tuft variants, taller varied blades with
  dark roots and bright tips, wind sway; **4,500 tufts on `full`, 2,400 on `touch`**.
- **Flowers:** 3 painted variants (round, bell, daisy) in one atlas, slightly larger, wind sway.
- **Reeds, crystals, lava:** reeds sway textured; crystals smooth, saturated, fresnel emissive rim;
  lava gets a slow animated flow pattern.
- Collider rules unchanged in kind (trunks, big rocks, crystals, pillars); counts grow only where
  trees/rocks are added. All populations stay instanced; draw calls should stay flat or drop.

### 4. Creatures (`src/game/creatureModel.js`)

- Smooth higher-resolution primitives (e.g. sphere 24×16, capsule limbs/bodies, lathe ears/tails),
  smooth normals, `flatShading` removed. Same 8 archetypes, 11 species recipes, feature flags,
  proportions, `model.scale`/height and every animation rig (`animate`, `setState`,
  `disposeCreatureModel` API unchanged).
- Shared creature material (`LIT_MAT`) v2: vertex colour × procedural fur/scale pattern in object
  space (no UVs needed, works on merged geometry) + soft two-tone "painted" diffuse ramp +
  element-neutral coloured ambient + stronger cool/lit Fresnel rim; glossy eyes with pupil and two
  catchlights for an anime read. Emissive accents keep their glow, slightly brighter with fresnel.
- Static-node merging, shadow-caster rule and per-creature draw-call count stay as today.

### 5. Water (`src/engine/water.js`)

- New fragment: two scrolling wave-normal samples from the generated `wave` tile at different
  scales/directions; depth-based absorption (clear turquoise shallows → azure → deep blue), fresnel
  sky reflection, sun specular path and glints, animated shoreline foam bands with noise froth
  (driven by the existing `aDepth`), soft edge alpha; slightly stronger vertex swell. No render
  targets.

### 6. Sky and atmosphere (`src/engine/sky.js`, `src/data/regions.js`, `src/game/worldObjects.js`)

- Sky dome: 3-stop gradient (zenith → mid → warm horizon) + horizon haze band + sun disc, tight
  core, warm halo and soft scattering glow; subtle high-altitude cirrus streaks on `full` only.
- Clouds: richer 1024×512 painted cumulus texture (soft sunlit tops, lavender shadowed bases),
  16–20 billboards in two altitude layers drifting slowly, one instanced draw call.
- Lighting: warmer, stronger key sun (≈ 2.6–3.0), tuned hemisphere sky/ground per region, cool fill;
  shadow map stays 2048 with a slightly tighter shadow frustum (≈ ±38 m) for crisper shadows.
- Fog: linear, near ≈ 70 → far ≈ 400, colour following the region's horizon/fog so distant
  mountains fade into haze; dome horizon matched to the fog colour.
- Region palettes and sky colours re-authored to vivid schemes (Heartfield azure → warm cream;
  Mirrormere teal; Frostspine crisp cold blue; Cinder Crag burnt orange / smoky plum; Stormreach
  indigo-violet; Ruinhollow golden amber), same object shape and ids.
- Interactables in `worldObjects.js` (in scope, not just their effects — the title camera frames a
  beacon as its centrepiece): beacon spire bodies get smooth, beveled lathe/tapered geometry with
  the new stone texture set, normal detail, moss, and glowing rune inlays; chests get smooth
  beveled bodies with wood/metal material sets and emissive trim. Beacon light shafts become
  soft-edged, vertically fading, noise-scrolling shader shafts replacing the flat additive cylinder
  slab; rings, glow and FX pools retuned. One merged body mesh per beacon/chest as today, so draw
  calls stay flat.

### 7. Post and quality presets (`src/engine/renderer.js`)

- Same composer chain order: RenderPass → UnrealBloom → OutputPass → Grade. Retuned: exposure
  ≈ 1.15, bloom strength ≈ 0.42 / radius 0.6 / threshold ≈ 0.82, grade saturation ≈ 1.10, contrast
  ≈ 1.05, warm-highlight/cool-shadow split tone, vignette ≈ 0.42, dither kept.
- Quality presets decided in `createRenderer` as today: `full` = full-res textures, 4× MSAA on
  hardware GPUs, full density; `touch` = 128² textures, no composer MSAA, DPR cap 1.25, grass
  2,400. **My call:** `touch` runs the *same rebuilt geometry and the same instance counts* as
  `full` (one asset pipeline, no legacy low-poly touch path), so phone screenshots are judged by
  the same smooth-and-textured criteria; only texture resolution, grass count, DPR and MSAA differ.
  `quality` stays `'full' | 'touch'`.

### 8. Performance budgets

- **Desktop `full`:** draw calls < 160 in normal play (the existing 6-enemy stress case may stay
  above, documented), triangles ≤ 650k (raises the old 350k ceiling for denser smooth meshes),
  60 fps on every `perf.mjs gpu` scene (RTX 4060, 1440×900), boot stays fast (texture generation is
  a few hundred ms at most; measure).
- **Touch preset:** same rebuilt geometry and instance counts as `full`, 128² textures, 2,400
  grass, DPR 1.25, no MSAA.
- If a budget is exceeded: cut pebbles/grass/flowers/far scatter and canopy blob counts first,
  never the hero silhouettes or the normal detail.

## Verification

- New `src/engine/textures.test.js`: deterministic output for a fixed seed, tileable edges, non-flat
  height/roughness statistics, valid RGBA ranges. All existing unit tests stay green (59 now).
- `npx vite build`; `node tests/smoke.mjs` 39/39; `node tests/movement.mjs` 71/71;
  `node tests/touch.mjs` 26/26 local; `node tests/capture.mjs` zero errors;
  `node tests/perf.mjs gpu` 60 fps on all scenes with numbers recorded; README performance table
  updated.
- Visual review of regenerated 1440×900 desktop screenshots (`15-*.png`) and the six phone
  screenshots: title, starter, Heartfield, Mirrormere/glide, combat, Frostspine, party, travel,
  revive. Check: textured ground close-up, smooth textured canopies/rocks/ruins, readable painted
  creatures, vivid lake and sky, no blown whites, no dark/inverted faces, HUD legible.
- After pushing to `main`: Pages workflow green, live `node tests/touch.mjs https://kentorredes.github.io/aetherwild/ --no-shots` 26/26, live spot-check.
- One fresh-context reviewer over the implementation diff; findings fixed before the final report.

## Risks and limits

- Genshin-level fidelity is not claimed: this is the closest procedural "open-world anime" look.
- Shader complexity vs. SwiftShader and phones: keep terrain/grass/water shaders compact; cloud
  cirrus and the heaviest detail are `full`-only.
- Triangles and overdraw will rise (grass star cards, canopy meshes, leaf clusters); the perf gate
  decides final counts.
- Real-phone frame rate remains deferred (as in the mobile-touch spec).

## What is left to the builder

Exact noise recipes and shader constants; module boundaries (`textures.js`, helpers, material
registry); number of canopy blobs, pine tiers, rock variants and scatter counts after measuring
`perf.mjs`; final palette hex values; whether the terrain grid goes to 256 on `full`; how touch
tiers reduce cost beyond texture size and grass count.

## Outcome

Shipped 2026-12-27 on `main`; live at <https://kentorredes.github.io/aetherwild/>. Everything added by
this milestone is procedural and deterministic (seeded `mulberry32` / `hash2` only); no bundled art, no
new runtime dependencies, no gameplay / physics / HUD layout changes, no SSAO or new post passes.

**What shipped**

- **Surface-texture foundry** (`src/engine/textures.js`): 13 seamless RGBA sets (grass, dirt, rock, sand,
  snow, bark, leaf, stone, wood, metal, fur, scale, wave) generated lazily as mipmapped
  `DataTexture`s, 256² on `full` / 128² on `touch`. `detail.js` was rewritten around
  `injectSurfaceDetail(material, mode, opts)`: world-/object-space triplanar sampling (no UVs),
  albedo/roughness modulation and gradient-perturbed normals, composing with a pre-existing
  `onBeforeCompile` such as wind sway, zero extra draw calls. It sets `normal` after
  `normal_fragment_maps`, so it is not combined with up-normal hooks (`normal_fragment_begin`); no
  material uses both today. The program cache key includes mode and the baked scale/strength/tint options.
  `ruin` aliases `stone`.
- **Terrain** (`terrain.js`): vertex colours re-authored per region plus `aLayer` / `aWet`
  attributes; the terrain material blends grass, dirt trail, rock-on-slope, snow grain, wet-shore
  gloss and sand with detail normals/roughness. Grid stays 192×192; `heightAt` and friends are
  unchanged.
- **World dressing** (`meshKit.js` + `props.js`): 211 trees — 101 broadleaf (tapered root-flared trunk,
  3 limbs, one merged 6-blob canopy), 68 pines (46 frost / 22 storm, 6 drooping tiers), 42 dead trees;
  410 rocks/pebbles — 225 boulders (106 base + 119 satellites from 3 displaced variants across three
  instanced batches) plus 185 pebbles (128 base + 57 chips in one lighter batch); fluted lathe ruins,
  beveled blocks, torus arch; smooth fresnel-rim crystals, animated lava, painted swaying reeds;
  grass as 3-plane star cards (4,500 `full` / 2,400 `touch`) and 3 painted flower variants. No
  `flatShading` left on hero meshes. Counts are fixed scatter targets, not enforced caps.
- **Creatures** (`creatureModel.js`): smooth, denser geometry; static-node merging unchanged; lit
  fur/scale/rock materials paint procedural patterns with ambient lift, warm/cool two-tone and a
  cool fresnel rim; glossy eyes with two catchlights; all 11 species, rigs, animations, API and
  per-species draw-call counts preserved.
- **Water** (`water.js`): vertex swell, three scrolling `wave` samples → finite-difference normals,
  depth absorption (turquoise → cobalt) with crest glow, fresnel sky reflection, two sun glints and
  noisy shore foam.
- **Sky, lighting, post** (`sky.js`, `regions.js`, `renderer.js`): 3-stop sky dome with horizon
  haze, sun disc/halo/scatter and `full`-only cirrus; 1024×512 painted cumulus (all cloud/cirrus/deck
  randomness via `mulberry32`), 18 billboards in two layers as one instanced mesh; six region sky/fog
  palettes; warm key sun 2.8, ±38 m 2048 shadow frustum, 1.0 hemisphere + 0.42 fill, fog 70 → 400;
  exposure 1.15, bloom 0.42/0.6/0.82, grade saturation 1.10, contrast 1.05, vignette 0.42, dither kept.
- **Beacons and chests** (`worldObjects.js`): smooth 12-segment lathe beacon spire with stepped plinth,
  entasis shaft, collar, carved cap and finial; 4 rune strips + 4 diamond inlays; textured stone;
  soft additive shader light shafts (procedural noise, no texture unit) with the same
  `syncBeaconVisual` hooks; beveled `RoundedBoxGeometry` chests with wood grain + painted gold
  trim and the same body/lid geometry, lid pivot and interaction radii as before. The 18 chest seeds
  (region, index, x, z, yaw, shard reward) are pinned to the table the pre-overhaul generator produced
  (commit `ffb4d53`), so prop-density changes can no longer move chests or change rewards;
  `worldObjects.test.js` pins all 18 and the collider registration.
- **Touch preset**: same rebuilt geometry and instance counts, 128² surfaces, 2,400 grass tufts,
  DPR cap 1.25, no composer MSAA; `view.quality`, `MAX_DPR` and `TOUCH_MAX_DPR` unchanged.

**Measured (Task 11, RTX 4060, 1440×900, DPR 1, `node tests/perf.mjs gpu`, 3 runs)**

- All 8 scenes at 60 fps (3-Sparkit scene averages 59.8); normal play ≤ 147 draw calls and ≤ 606k
  triangles; the documented 6-enemy stress case is 209–216 calls / 636,937–636,951 triangles at 60 fps.
  Details and the full table are in `README.md`.
- Boot (local preview, average of 3 loads): 1.70 s (2.9 s cold, ~1.1 s warm); all 13 256² surface sets
  generate in 429 ms. The T1 generator was optimized in T11 (numeric lattice keys, single-floor wrap;
  1.78 s → 0.45 s in Node, identical output) after profiling showed it dominated boot.
- The former 6-enemy dip to 58.2 fps was isolated to a looping opacity animation on the low-HP party
  bar fill (HUD compositor cost), not to scene geometry; it now uses a static warning gradient.
  No scatter reduction was needed.
- SwiftShader fallback: 1.5–2.6 fps in `perf.mjs sw`; shaders compile and the smoke test still
  passes 39/39.

**Post-review fixes (Task 13)**: chest seeds pinned (no prop-driven relocation or reward drift),
`injectSurfaceDetail` cache key covers baked options, cloud/cirrus randomness switched to
`mulberry32`, unused shader varyings/helpers removed, pine tier normals face outward, leaf wind
height reference re-tuned, README/Outcome population counts corrected (211 trees, 410 rocks/pebbles),
and screenshots regenerated after the sky RNG change.

**Verification**: `npx vitest run` 17 files / 93 tests; `npx vite build`; `node tests/smoke.mjs`
39/39; `node tests/movement.mjs` 71/71; `node tests/touch.mjs` 26/26 (local and live, 6 phone
screenshots inspected); `node tests/capture.mjs` zero errors with all 9 desktop `15-*.png`
screenshots inspected; `node tests/perf.mjs gpu` 60 fps; Pages workflow green and live URL HTTP 200.
