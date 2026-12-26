# Aetherwild Stylized-Realistic Visual Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Aetherwild's faceted low-poly look with a procedurally generated stylized-realistic "open-world anime" look (textured terrain, rebuilt smooth vegetation/rocks/ruins/beacons, painted smooth creatures, stylized water, vivid sky/clouds/lighting) while keeping every suite green and 60 fps on desktop.

**Architecture:** A new `src/engine/textures.js` foundry generates deterministic seamless RGBA surface sets (R height, G roughness, B pattern, A mask) once at boot; `src/engine/detail.js` injects them into `MeshStandardMaterial`s via `onBeforeCompile` with triplanar (props) or planar (terrain) gradient normals. Terrain, props, creatures, water, sky, beacons and post are then redesigned one workstream per task, each behind the existing `perf.mjs` / `smoke.mjs` / `capture.mjs` gates.

**Tech Stack:** Vite 8 + vanilla ES modules + Three.js 0.187; Vitest for pure tests; Playwright probes (`smoke`, `movement`, `touch`, `capture`, `perf`).

**Spec:** `docs/superpowers/specs/2026-12-26-aetherwild-visual-quality-design.md`

## Global Constraints

- Everything procedural and deterministic (seeded `mulberry32` only, no `Math.random()`); no bundled art assets, no new runtime dependencies; only Three.js addons already in use.
- `heightAt`, `regionAt`, `slopeAt`, `waterDepthAt`, `trailDistance`, spawn/beacon data and gameplay numbers stay identical; `REGIONS` palette/sky objects keep their shape and ids.
- No `flatShading: true` on hero meshes (trees, rocks, ruins, terrain, creatures, beacon spires, chests).
- Shaders must compile on SwiftShader (smoke) and WebGL2 hardware; no compute, no new post passes.
- Presets: `full` = `256` px surface textures, 4× MSAA on hardware, grass 4,500; `touch` = same rebuilt geometry and instance counts, `128` px textures, no composer MSAA, DPR cap 1.25, grass 2,400. `view.quality` stays `'full' | 'touch'`, `MAX_DPR = 1.75`, `TOUCH_MAX_DPR = 1.25`.
- Desktop budget: draw calls < 160 normal play, triangles ≤ 650k, 60 fps on every `perf.mjs gpu` scene (RTX 4060, 1440×900).
- Suites that must stay green after every task: `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` (39/39), `node tests/movement.mjs` (71/71); plus `node tests/touch.mjs` (26/26 local) when renderer/props/grass change, and `node tests/capture.mjs` (zero errors) when visuals change.
- Dev server for probes: `npx vite` on `http://localhost:5173/` (detached); smoke boots its own preview.
- Direct commits on `main`; push with `git -c http.postBuffer=524288000 -c http.version=HTTP/1.1 push origin main`; live URL `https://kentorredes.github.io/aetherwild/`.

## Review Focus

1. **SwiftShader shader compilation** — any new GLSL chunk (terrain, props, creatures, water, sky, beacon shaft) must compile on the software path the smoke test uses. Test: `node tests/smoke.mjs` (39/39) in every shader-touching task.
2. **Texture seams and world-space tiling** — generated tiles must wrap cleanly and keep a consistent texel density over 400 m of terrain and on rotated/scaled instances. Test: Task 1 `textures.test.js` seam test; screenshot review in Tasks 3–6, 12.
3. **Shared geometry cache vs per-instance dispose** — rebuilt creature/blob geometry caches must survive `disposeCreatureModel` and repeated spawns/despawns. Test: Task 7 `creatureModel.test.js` dispose + rebuild test; `node tests/smoke.mjs`.
4. **Denser scatter vs probes/colliders** — added trees/rocks add colliders and can break assumed walking paths, beacon/chest clearings or wild-mob paths. Test: `node tests/movement.mjs` (71/71) and `node tests/smoke.mjs` (39/39) in Tasks 4–6.
5. **Touch preset parity and memory** — rebuilt props/creatures must render on the phone preset with 128 px textures, 2,400 grass, MSAA off, DPR ≤ 1.25, and keep the renderer probe green. Test: `node tests/touch.mjs --no-shots` (26/26) in Tasks 6, 7, 11, 12; `bootMs` recorded in Task 12.

---

### Task 1: Procedural surface-texture foundry

**Files:**
- Create: `src/engine/textures.js`, `src/engine/textures.test.js`

**Interfaces:**
- Consumes: `mulberry32`, `clamp` from `src/engine/math.js`; `resolveTouchMode` from `src/engine/touchMath.js`.
- Produces:
  - `SURFACE_NAMES = ['grass','dirt','rock','sand','snow','bark','leaf','stone','wood','metal','fur','scale','wave']`
  - `surfaceSize(quality) -> 128 | 256` (`'touch' -> 128`, else `256`)
  - `generateSurfaceData(name, size) -> Uint8Array` (length `size*size*4`, RGBA: **R = height, G = roughness variation, B = pattern/tint, A = mask/accent**, all 0–255), throws `unknown surface: <name>` otherwise
  - `getSurface(name) -> THREE.DataTexture` (RGBA, `RepeatWrapping`, `LinearFilter` mag, `LinearMipmapLinearFilter` min, mipmaps, `NoColorSpace`, cached, size = `surfaceSize(resolveTouchMode() ? 'touch' : 'full')`)
  - `clearSurfaceCache()`

- [ ] **Step 1: Write failing tests** in `src/engine/textures.test.js`: determinism (`generateSurfaceData(name, 64)` equals a second call, for every name); length and channel statistics (every channel has range ≥ 24 for grass/bark/rock/stone/wave); seam test — mean |column 0 − column size−1| ≤ 2.2 × mean interior adjacent-column difference for every name; unknown name throws; `getSurface('bark')` returns the same instance on second call and `clearSurfaceCache()` makes a new one.
- [ ] **Step 2: Run** `npx vitest run src/engine/textures.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement `src/engine/textures.js`** — periodic value-noise fbm + Worley/cellular, directional streak and stroke helpers on typed arrays; one generator per name:
  - `grass`: fine clumpy blade mottle, low relief height, medium roughness; `dirt`: packed earth with pebbles (Worley dots) and cracks; `rock`: horizontal strata bands + angular cracks + speckle; `sand`: fine ripples + grain; `snow`: smooth low-frequency drifts + sparkle mask in A; `bark`: deep vertical furrows (anisotropic noise, stretched along V); `leaf`: clumped foliage speckle (leaf-sized blobs, strong height relief); `stone`: weathered block noise + cracks + moss mask in A; `wood`: plank grain streaks; `metal`: brushed streaks + scratches; `fur`: soft short diagonal strokes; `scale`: cellular scales (height per cell, borders low); `wave`: smooth low-frequency swell height.
- [ ] **Step 4: Run** `npx vitest run src/engine/textures.test.js` → PASS.
- [ ] **Step 5: Commit** `feat: procedural surface texture foundry`.

### Task 2: Detail material engine

**Files:**
- Modify: `src/engine/detail.js` (rewrite; keep `injectSurfaceDetail` name)
- Create: `src/engine/detail.test.js`

**Interfaces:**
- Consumes: `getSurface`, `SURFACE_NAMES` from `textures.js`.
- Produces: `injectSurfaceDetail(material, mode, opts = {}) -> material` with modes `'terrain' | 'bark' | 'leaf' | 'rock' | 'stone' | 'wood' | 'metal'` (`'ruin'` aliases `'stone'`); `opts = { scale = 1, strength = 1, tint = 1 }`. Injected shader adds world varyings (`vAwWorld`, `vAwWorldNormal`, object-space `vAwObjPos`/`vAwObjNormal` computed before instancing so creature patterns are stable), uniform `uAwSurf` (+ `uAwSurf2` for leaf/grass secondary tile where needed), helper `awTriGrad`/`awTriSample` (triplanar) and `awPlanarGrad` (terrain world-XZ), modifies diffuse after `#include <color_fragment>`, shading normal after `#include <normal_fragment_maps>` (`normal = normalize((viewMatrix * vec4(awNw, 0.0)).xyz)`), roughness after `#include <roughnessmap_fragment>`. Program cache key = `${prevKey}|aw-surf-${mode}`. `getDetailTexture` export removed only after Task 3–6 migrate callers; keep a deprecated re-export until then if any caller remains.

- [ ] **Step 1: Write failing tests** in `src/engine/detail.test.js` using a fake shader `{ uniforms: {}, vertexShader: <three-like with #include <common> and #include <project_vertex>>, fragmentShader: <with #include <common>, <color_fragment>, <normal_fragment_maps>, <roughnessmap_fragment>> }`: unknown mode throws; after `injectSurfaceDetail` + `material.onBeforeCompile(shader)` the vertex shader contains `vAwWorld` and `vAwObjPos`, the fragment shader contains `uAwSurf` and the mode's normal update; cache key contains `aw-surf-terrain`; a pre-existing `onBeforeCompile` and cache key are composed (both run, keys concatenated); `'ruin'` and `'stone'` share the stone shader.
- [ ] **Step 2: Run** `npx vitest run src/engine/detail.test.js` → FAIL.
- [ ] **Step 3: Implement** the mode shaders and injection described in Interfaces. Modes: terrain (planar XZ weighted layers, uses `aLayer` attribute + vertex colours — see Task 3; without `aLayer` falls back to grass-only modulation), bark (vertical furrow triplanar, strong normal), leaf (triplanar clump mottle + normal, lighter roughness), rock (triplanar strata + speckle, strong normal), stone (triplanar streaks + moss tint in cracks/up-facing), wood (grain streaks), metal (brushed subtle).
- [ ] **Step 4: Run** `npx vitest run src/engine/detail.test.js` + `npx vitest run` + `npx vite build` + `node tests/smoke.mjs` → all green.
- [ ] **Step 5: Commit** `feat: surface-detail material engine with gradient normals`.

### Task 3: Terrain layers, palette and terrain shader

**Files:**
- Modify: `src/engine/terrain.js`, `src/data/regions.js`, `src/engine/terrain.test.js`

**Interfaces:**
- Consumes: `injectSurfaceDetail(mat, 'terrain')` (Task 2); `getSurface` via detail.
- Produces: `terrainLayersAt(x, z, h = heightAt(x, z), slope = slopeAt(x, z)) -> { grass, rock, soft, snow, wet }` (grass+rock+soft+snow = 1; `soft` = sand/lakebed/trail granular layer; `wet` 0..1 shoreline wetness); terrain geometry adds attribute `aLayer` (`BufferAttribute`, itemSize 4: grass, rock, soft, snow) next to `color`; vertex colours baked from re-authored palettes; material has `vertexColors: true` and mode `'terrain'` with `getSurface('grass'|'rock'|'dirt'|'snow'|'sand')` usage inside the shader (grass, rock, dirt for trail+soft, snow; sand layer reuses dirt texture with sand tint or its own sampler — builder's call inside `detail.js` terrain mode).
- `regions.js` palettes re-authored (same keys, values in 0..1, more saturated): Heartfield grass ≈ `[0.30,0.56,0.18]` rock ≈ `[0.50,0.48,0.42]` sand ≈ `[0.80,0.72,0.50]`; Mirrormere teal-green grass/blue-grey rock/cream sand; Frostspine cool white grass/blue rock; Cinder Crag charred rust; Stormreach slate-violet; Ruinhollow warm olive/stone; fog colours matched to Task 9 skies.

- [ ] **Step 1: Add failing tests** in `terrain.test.js`: `terrainLayersAt` weights sum to 1 and are non-negative on a 25-point grid across the world; lake centre `soft === 1`; a steep Frostspine/Cinder slope has `rock > 0.5`; a trail waypoint `trailDistance < 0.5` has `soft > 0.25`; a high border ridge point has `snow > 0.3`; `REGIONS.every(r => r.palette.grass.length === 3 && r.sky.top && r.sky.horizon)`.
- [ ] **Step 2: Run** `npx vitest run src/engine/terrain.test.js` → FAIL.
- [ ] **Step 3: Implement** `terrainLayersAt`, rebuild vertex colour computation on top of the layers (richer grass drift from fbm, rock tint, wet band, snow caps, dirt trail), write `aLayer`; material change; update `detail.js` terrain mode to consume `aLayer` + five surface samplers with gradient normals (rock strong, grass soft, snow sparkle via noise, wet sand lower roughness).
- [ ] **Step 4: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71, `node tests/perf.mjs gpu` (60 fps, record triangles/calls), `node tests/capture.mjs` then read `docs/screenshots/15-heartfield.png`, `15-glide.png`, `15-frostspine.png` to check texture density, no seams, no dark patches. Restore desktop PNGs from HEAD afterwards unless they are intentionally kept for Task 12.
- [ ] **Step 5: Commit** `feat: layered textured terrain and richer region palettes`.

### Task 4: Smooth rebuilt trees, pines and dead trees

**Files:**
- Create: `src/engine/meshKit.js`, `src/engine/meshKit.test.js`
- Modify: `src/engine/props.js`

**Interfaces:**
- Produces (`meshKit.js`): `smooth(geo)` (mergeVertices so `computeVertexNormals` gives smooth normals), `displace(geo, fn)` (`fn(x,y,z) -> [dx,dy,dz]` in place), `shade(geo, fn)` (writes vertex colour `color` from `fn(x,y,z,nx,ny,nz) -> [r,g,b]`), `mergeParts(geos)` (merge with colour attr, dispose parts), `starPlanes(w, h, planes = 3)` (N planes rotated around Y at h/2), `taperedTrunk({ height, rBottom, rTop, radial = 10, rings = 6, flare = 0.6, bend = 0 })` (root flare via lathe-like radius profile, returns smooth indexed geometry with colour-ready attrs).
- `props.js`: broadleaf = trunk items + branch items + **one** merged canopy batch (`canopyGeo` = 6 displaced shaded blobs merged, `vertexColors: true` leafMat); pines = trunk batch + **one** merged foliage batch (5–6 drooping irregular tiers with baked top-light/bottom-dark vertex shade); dead trees = one merged trunk+3 kinked branches geometry; density: broadleaf `{heartfield:48, mirrormere:28, ruinhollow:18, stormreach:8}` (102), pines `{frostspine:64, stormreach:26}` (90), dead `{cindercrag:30, stormreach:12}` (42). Colliders: same radius rules.
- Materials: `barkMat` = `injectSurfaceDetail(MeshStandardMaterial({ color 0xffffff, roughness 0.9, vertexColors: true }), 'bark')`; `leafMat` = wind + `vertexColors: true` + `injectSurfaceDetail(..., 'leaf')`.

- [ ] **Step 1: Failing tests** in `meshKit.test.js`: `smooth` on an `IcosahedronGeometry(1, 1)` yields indexed geometry whose position count is 42 (unique verts) and non-indexed `displace` isn't required; `displace` moves vertex by `fn`; `shade` adds `color` with expected values; `starPlanes(1,1,3)` has 3× the vertices of one plane and 3 rotated normals; `taperedTrunk({height:3,rBottom:0.4,rTop:0.2})` bounding box height ≈ 3, bottom radius > top radius, min y ≈ 0.
- [ ] **Step 2: Run** `npx vitest run src/engine/meshKit.test.js` → FAIL.
- [ ] **Step 3: Implement** `meshKit.js`, then rebuild the three tree families in `props.js` with new counts/materials. Remove the old `IcosahedronGeometry(1.55,1)`/cone/`CylinderGeometry(...,6)` tree meshes.
- [ ] **Step 4: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71, `node tests/perf.mjs gpu` (≤ 650k tris, calls < 160, 60 fps), `node tests/capture.mjs` errors none + inspect `15-heartfield.png`, `15-frostspine.png` (smooth textured canopies, no dark backfaces, no floating trees).
- [ ] **Step 5: Commit** `feat: smooth textured broadleaf, pine and dead trees`.

### Task 5: Rocks, ruins, crystals, lava and reeds rebuild

**Files:**
- Modify: `src/engine/props.js`

**Interfaces:**
- Consumes: `meshKit.js` (Task 4), `detail.js` modes `'rock'`, `'stone'`, `'metal'`.
- Produces: 3 boulder variant geometries (`smooth(IcosahedronGeometry(1, 2))` displaced by seeded fbm, flattened base, `shade` with subtle top-light AO), each its own `InstancedMesh` with `rockMat = injectSurfaceDetail(MeshStandardMaterial({ vertexColors: true, roughness 0.95 }), 'rock')` and instance colours from palettes; ruin pillars as smooth 12–14-segment lathe columns with plinth/capital + broken variants (instanced), caps as beveled blocks, rubble as small boulders, arches `TorusGeometry(2.5, 0.42, 10, 28, Math.PI)` — all `stoneMat = injectSurfaceDetail(MeshStandardMaterial({ vertexColors: true, roughness 0.88 }), 'stone')`; crystals stay one instanced batch per element with emissive fresnel shader (`onBeforeCompile` adds view-space fresnel to `totalEmissiveRadiance` and facet band pattern) and `OctahedronGeometry(0.5, 1)`; lava uses a small animated noise shader (`uTime` shared with wind uniform or props.update); reeds become 3-plane star cards or keep tapered blades; remove `flatShading` everywhere and delete the `'ruin'` material.

- [ ] **Step 1: Implement** the rebuild in `props.js` (no new pure tests: geometry helpers already covered by `meshKit.test.js`; add a `props` smoke path via existing probes).
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71, `node tests/perf.mjs gpu` (record calls/tris), `node tests/capture.mjs` errors none + inspect `15-heartfield.png` (rocks), `15-travel.png`/Ruinhollow shot via a quick teleport screenshot or `15-combat.png`; check crystals in `15-frostspine.png`.
- [ ] **Step 3: Commit** `feat: smooth textured rocks, ruins, crystals, lava and reeds`.

### Task 6: Grass and flowers

**Files:**
- Modify: `src/engine/props.js`

**Interfaces:**
- Produces: `GRASS_COUNT = resolveTouchMode() ? 2400 : 4500`; grass geometry = `starPlanes(0.72, 0.78, 3)`; new 128×128 painted blade texture (11 blades, root darkening, lighter tips); grass material keeps `applyUpNormals` + `applyWind` and adds map + alphaTest 0.4; scatter radius / slope limits unchanged; per-region instance colours slightly brighter and more varied. Flowers: 3 painted textures (round petals, daisy, bell) each one instanced batch via `crossedPlanes`/`starPlanes(0.58, 0.58, 2)`, counts `{heartfield:170, mirrormere:80, ruinhollow:70, stormreach:70}` split across variants, wind sway enabled.

- [ ] **Step 1: Implement** grass/flowers in `props.js`.
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/touch.mjs --no-shots` 26/26 (touch grass count + renderer preset unaffected), `node tests/perf.mjs gpu` (≤ 650k tris, 60 fps), `node tests/capture.mjs` errors none + inspect `15-heartfield.png` (lush grass, visible flowers, no dark blades).
- [ ] **Step 3: Commit** `feat: lush star-card grass and three flower variants`.

### Task 7: Creatures — smooth geometry, painted shading, anime eyes

**Files:**
- Modify: `src/game/creatureModel.js`
- Create: `src/game/creatureModel.test.js`

**Interfaces:**
- Consumes: `getSurface` (`fur`, `scale`, `rock`), `meshKit.js` `smooth`/`displace` if useful.
- Produces: `GEO` smooth/high-res — `sphere(1, 28, 18)`, `cone(1,1,16)`, `cyl(1,1,1,14)`, `torus(1,0.09,10,32)`, `ring(1,0.04,8,32)`, `box` unchanged, `dodeca` → displaced `smooth(IcosahedronGeometry(1, 1))` boulder (kept under the same cache key), `octa` → `OctahedronGeometry(1, 1)` (smooth-ish crystal shards keep `flatShading` only if they are gems — no: smooth normals); `mat()` no `flatShading`; builders return `lit: 'fur' | 'scale' | 'rock'` (`beast`, `fox`, `jack` → fur; `sprite`, `puffin`, `moth`, `colossus` → scale; `golem` → rock); lit materials `LIT_MATS = { fur, scale, rock }` created by `makeLitMat(mode)`: `MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.02 })` with `onBeforeCompile` adding object-space pattern modulation (from `getSurface(mode)` via small helper), self-colour ambient lift `totalEmissiveRadiance += diffuseColor.rgb * 0.10;`, cool rim `+= vec3(0.50,0.58,0.72) * awRim * 0.80` and warm-white accent lift; `mergeStaticParts` buckets by resolved lit material; `eyePair` larger glossy eyes (`r*1.12`) with two catchlights (large + small secondary); animation code, `height = 1.9 * S`, `animate`, `setState`, `disposeCreatureModel` unchanged.
- `creatureModel.test.js` (Node-safe, import THREE): for every species id — model builds, `group.name === 'creature:<id>'`, traverses meshes with no `material.flatShading === true`, total triangles ≥ 3000 (smallest species; measure real number during implementation and set floor below it), `animate(t, {state})` for all states doesn't throw and leaves finite positions, merged lit mesh count per creature ≤ 2, `disposeCreatureModel(model)` removes group from parent and a second `buildCreatureModel(id)` still works with shared `GEO` intact.

- [ ] **Step 1: Write failing tests** in `creatureModel.test.js`.
- [ ] **Step 2: Run** `npx vitest run src/game/creatureModel.test.js` → FAIL.
- [ ] **Step 3: Implement** the geometry, materials, `eyePair`, builders' `lit` field, merging.
- [ ] **Step 4: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/touch.mjs --no-shots` 26/26, `node tests/capture.mjs` errors none + inspect `15-starter.png`, `15-heartfield.png`, `15-combat.png` (smooth painted creatures, glossy eyes, rim light, no dark parts), `node tests/perf.mjs gpu` (calls/tris/60 fps).
- [ ] **Step 5: Commit** `feat: smooth painted creatures with anime eyes`.

### Task 8: Stylized lake water

**Files:**
- Modify: `src/engine/water.js`

**Interfaces:**
- Consumes: `getSurface('wave')` as uniform `uWave` (or `uSurf`), sky uniforms (`topColor`, `horizonColor`, `sunDir`).
- Produces: new fragment shader: 3 scrolling wave-height samples (two diagonal directions, different scales/speeds) → normal via finite differences; depth absorption `mix(shallow, deep, smoothstep(0,6,depth))`; fresnel sky reflection mixing a mid colour (`mix(horizon, top, 0.55)` computed in `update` from sky uniforms); sun specular path (`pow(sd, 90)`) + twinkling glints; shoreline foam from `vDepth` with noisy froth and soft band; alpha `mix(0.78, 0.95, depthT)` max with foam. Uniforms/uniform names internal; `update(t, sky)` and returned API `{ mesh, update, uniforms, center, radius }` unchanged; vertex swell amplitude 0.05.

- [ ] **Step 1: Implement** the shader.
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71 (lake movement tests), `node tests/capture.mjs` errors none + inspect `15-glide.png` (Mirrormere: vivid depth colour, reflections, foam edge, no white-out), `node tests/perf.mjs gpu` (mirrormere 60 fps).
- [ ] **Step 3: Commit** `feat: stylized lake water shader`.

### Task 9: Sky, clouds, lighting, fog and post grade

**Files:**
- Modify: `src/engine/sky.js`, `src/engine/renderer.js`, `src/data/regions.js` (sky colours)

**Interfaces:**
- Consumes: `REGION_BY_ID`, `resolveTouchMode` (for cirrus toggle: `skyUniforms.uDetail` 1 on full, 0 on touch).
- Produces: `SKY_FRAG` 3-stop gradient (`horizonColor → midColor → topColor`, `midColor` = mix(horizon, top, 0.52) sent as uniform from `applyMood`), horizon haze band, sun disc `pow(s, 900)*3.0` + halo `pow(s, 40)*0.35` + scatter `pow(s, 6)*0.12`, cirrus wisps (2-octave fbm stretched horizontally, `uDetail` gated, subtle); `makeCloudTexture` 1024×512 canvas with soft sunlit puffs, warm rim top-left and lavender bases; 18 clouds in two layers (y ≈ 95–155), one InstancedMesh, drift 1.6; sun `DirectionalLight(0xfff0d8, 2.8)`, shadow frustum ±38, `bias -0.0005`, `normalBias 0.03`, 2048 map; hemisphere base intensity 1.0, fill 0.42; `scene.fog = new THREE.Fog(0xbcd9ea, 70, 400)`; `setMood` targets: hemi sky from horizon→top mix 0.35, ground from region grass, sun tint per region as today; `uniforms` still exposes `topColor, horizonColor, sunColor, sunDir` (+ `midColor`, `uDetail`). Region sky palettes: Heartfield top `#1f63c8` horizon `#ffe3c2`; Mirrormere top `#167a9c` horizon `#c8f0ec`; Frostspine top `#3f74c9` horizon `#eef4fb`; Cinder Crag top `#5b2f4f` horizon `#ffad6b`; Stormreach top `#3b3a94` horizon `#e0c9f5`; Ruinhollow top `#3e79b8` horizon `#ffe1ad`; fog values harmonised (`#d6e6f2`, `#c9ebe8`, `#dbe7f4`, `#e6a988`, `#c2b9e0`, `#efdcc0`).
- `renderer.js`: exposure `1.15`; bloom `(0.42, 0.6, 0.82)`; `GradeShader` defaults `uSaturation 1.10, uContrast 1.05, uVignette 0.42`, split-tone strengths ×1.6, dither kept. Everything else (samples logic, quality, caps) unchanged.

- [ ] **Step 1: Implement** sky, renderer, palettes.
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/touch.mjs --no-shots` 26/26, `node tests/capture.mjs` errors none + inspect `15-title.png`, `15-heartfield.png`, `15-frostspine.png`, `15-travel.png` (vivid sky, lit clouds, balanced exposure, no blown highlights), `node tests/perf.mjs gpu` (60 fps).
- [ ] **Step 3: Commit** `feat: vivid sky, clouds, lighting and grade`.

### Task 10: Beacons and chests rebuild

**Files:**
- Modify: `src/game/worldObjects.js`

**Interfaces:**
- Consumes: `meshKit.js` helpers, `injectSurfaceDetail` modes `'stone'`, `'wood'`, `'metal'`.
- Produces: `stoneMat = injectSurfaceDetail(new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }), 'stone')` no flatShading; beacon body merged geometry: smooth 12-segment lathe spire (stepped plinth rings, tapered shaft with entasis, carved cap + finial) + keep `paint`ed vertex colours; rune strips sized to the new spire radius (same 4 rune strips, glowing `runeMat` unchanged); beacon light shaft `pillarMat` → `ShaderMaterial` (or injected `MeshBasicMaterial`) with vertical fade, soft radial edge (uv.x edges → 0), scrolling noise, additive, transparent; exposure multiplier `opacity` still driven through `pillarMat.uniforms.uIntensity` (or opacity via color alpha) — keep the same update hooks (`syncBeaconVisual` stays behaviourally same: runes/ring/glow/pillar visibility & intensity); chest geometry: beveled body/lid via smooth lathe/extruded-ish boxes with `chestMat = injectSurfaceDetail(new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness 0.55, metalness 0.15, emissive '#3a2408', emissiveIntensity 0.35 }), 'wood')`; gold bands and lock plate stay painted in vertex colours and read through the wood grain; lid hinge pivot `(0, 0.7, -0.4)` and all chest interact positions/radii unchanged.

- [ ] **Step 1: Implement** beacon and chest rebuild.
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39 (beacon/chest interactions), `node tests/touch.mjs --no-shots` 26/26 (prompt pill / interact checks), `node tests/capture.mjs` errors none + inspect `15-title.png` and `15-heartfield.png` (smooth textured beacon spire, soft light shaft), `node tests/perf.mjs gpu`.
- [ ] **Step 3: Commit** `feat: smooth textured beacon spires, soft light shafts and chests`.

### Task 11: Performance tuning and touch preset pass

**Files:**
- Modify: `src/engine/props.js`, `src/engine/textures.js`, `src/engine/detail.js` (only if measured over budget)

**Interfaces:**
- No API changes; parameters tuned to meet the Global Constraints budgets: run `node tests/perf.mjs gpu` three times and record calls/triangles/fps per scene; if any scene < 59.5 fps or triangles > 650k or calls ≥ 160, reduce scatter (pebbles/flowers/grass density, canopy blob count on distant-only batches) before touching hero silhouettes. Run touch probe and a `bootMs` measure (time from navigation start to `window.__aetherwild` ready, average of 3 loads on local preview; record in ledger).

- [ ] **Step 1: Measure and tune** if needed; record numbers.
- [ ] **Step 2: Verify** `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71, `node tests/touch.mjs` 26/26 (with shots), `node tests/perf.mjs gpu` (60 fps all scenes), `node tests/capture.mjs` errors none.
- [ ] **Step 3: Commit** any tuning `perf: tune prop scatter for budget`.

### Task 12: Screenshots, docs, push, live verification

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-12-26-aetherwild-visual-quality-design.md` (Outcome section),
- Regenerate: `docs/screenshots/15-*.png` (desktop, via `capture.mjs`), `docs/screenshots/mobile-01..06.png` (via `touch.mjs` with shots and inspected).

- [ ] **Step 1: Screenshots** — run `node tests/capture.mjs` and `node tests/touch.mjs` on the final tree; visually inspect all 9 desktop + 6 mobile screenshots; fix any visual defect found (then rerun affected verification).
- [ ] **Step 2: Docs** — README: tech notes (surface-texture foundry, smooth assets, creatures, water, sky), performance table from the Task 11 run, budgets (triangles ≤ 650k, grass 4,500 full / 2,400 touch, draw calls < 160), test/probe notes if counts changed. Spec: add `## Outcome` section with what shipped and measured numbers.
- [ ] **Step 3: Full verification on final tree** — `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` 39/39, `node tests/movement.mjs` 71/71, `node tests/touch.mjs` 26/26, `node tests/perf.mjs gpu`, `node tests/capture.mjs` errors none.
- [ ] **Step 4: Commit and push** docs + screenshots; push `git -c http.postBuffer=524288000 -c http.version=HTTP/1.1 push origin main`; wait for `.github/workflows/pages.yml` run success; live checks: `https://kentorredes.github.io/aetherwild/` HTTP 200, `node tests/touch.mjs https://kentorredes.github.io/aetherwild/ --no-shots` 26/26.
- [ ] **Step 5: Commit** `docs: visual overhaul outcome, performance and screenshots`.

### Task 13: Fresh-context review and fixes

**Files:** findings-dependent.

- [ ] **Step 1:** Dispatch a fresh reviewer subagent over `git diff ffb4d53..HEAD` against the spec + plan + ledger (verdict APPROVE / WITH FIXES / REJECT; Critical/Important/Minor).
- [ ] **Step 2:** Fix every Critical/Important and feasible Minor with failing-test-first where testable; log each as a `Ruling:` in the ledger; re-run full verification, regenerate screenshots if visuals changed, push, re-verify live.
- [ ] **Step 3: Commit** `fix: review findings - <summary>` and report to the user with all `Ruling:` and `minor (deferred)` lines.
