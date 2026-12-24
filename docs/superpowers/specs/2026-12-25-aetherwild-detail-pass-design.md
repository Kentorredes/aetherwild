# Aetherwild — Visual Detail Pass (design)

Date: 2026-12-25 · Status: implemented (see "Outcome" at the end)

## Intent

The world currently has **no surface textures at all** (only a particle glow sprite and a cloud
sheet); every surface is vertex-coloured or flat-shaded primitives. Draw calls are the scarce
budget (74–132 of 160), triangles are nearly free (115k–141k of 350k). This pass raises visual
density and material richness while staying fully procedural and inside the existing budgets.

## Approaches considered

- **A — Painted-surface pass:** procedural noise tiles injected via `onBeforeCompile`
  (triplanar/world-space detail on terrain, bark, rock, ruins). No extra draw calls; subtle.
- **B — World-detail pass:** more geometry & motion — blade-card grass with wind, flowers,
  pebbles, dirt path, richer canopies/branches, pine tiers, ruin rubble, foliage sway.
  Biggest visible jump; costs a few instanced batches and ~30–50k triangles.
- **C — Look-dev pass:** post grade (vignette/contrast/saturation/dither), MSAA on hardware,
  creature rim light, water sun-glitter + reflected sky gradient, cloud instancing.

Chosen order: **C-lite → B → A**, because C and B deliver the largest visible change against the
current screenshots, and A fills the close-up flatness afterwards. If only one was wanted, B.

## What changes

### C — look-dev
- `src/engine/renderer.js`: grade `ShaderPass` after `OutputPass` (static dither, gentle
  contrast/saturation, soft vignette); 4× MSAA on the composer render targets when the GPU is
  not a software rasteriser (SwiftShader smoke stays MSAA-free).
- `src/game/creatureModel.js`: cool rim-light term on the shared `LIT_MAT` (view-space Fresnel).
- `src/engine/water.js`: reflected-sky gradient driven by a noise-perturbed normal, sun glitter
  path, vertical ripples; `uSunDir` follows the sky.
- `src/engine/sky.js`: clouds become one `InstancedMesh` (11 draw calls → 1) with a richer
  canvas texture.

### B — world detail
- `src/engine/terrain.js`: 192×192 grid (~2.1 m), mottled grass, snow/dust on high ground, wet
  shoreline band, worn path from spawn to the Heartfield beacon, slight ambient darkening in
  dips. Terrain stays one mesh / one material.
- `src/engine/props.js`:
  - grass → alpha-tested crossed blade cards (2,400 tufts ≤ spec cap 2,500) with wind sway and
    per-region palette; painted blade-tuft canvas texture.
  - new flower batch (crossed quads, painted petals, instance-tinted) in Heartfield, Mirrormere,
    Ruinhollow and Stormreach.
  - pebbles appended to the existing rock batch, rubble blocks appended to the ruin batch (0 new
    calls); third canopy blob + branch stubs for broadleaf trees; a mid tier for pines.
  - gentle wind sway on the leaf material (canopies, pines, reeds).
- `src/main.js`: pass `realTime` to `props.update`.

### A — painted surfaces
- `src/engine/detail.js`: one seamless multi-channel noise `DataTexture` + `injectSurfaceDetail`
  (world-space triplanar-style sampling in `onBeforeCompile`) applied to terrain, bark, leaf,
  rock and ruin materials: breaks up flat colour, adds bark streaks / rock strata / grass
  grain, varies roughness. No new draw calls or textures per material.

## Constraints
- Budgets unchanged: <160 draws, <350k tris, DPR ≤1.75, grass tufts ≤2,500, no per-frame
  allocations in hot loops (cloud matrices and uniforms reuse preallocated objects).
- Everything procedural; no external art assets; original IP unchanged.
- SwiftShader smoke test must keep passing; MSAA/grade additions must not break it.

## Verification
- `npm run build`, `npm test`, `npm run smoke` green.
- Fresh 1440×900 GPU screenshots (`tests/capture.mjs` → `docs/screenshots/15-*.png`) reviewed:
  title, starter, Heartfield, glide/Mirrormere, combat, Frostspine, party, travel, revive.
- `node tests/perf.mjs gpu`: draw calls / triangles / frame time re-measured and README table
  updated if numbers move.

## Outcome

All three stages shipped procedurally, inside budget (87–140 draw calls in normal play, 168k–195k
triangles, 60 fps on the RTX 4060; the artificial 6-enemy pile-up is 209 calls / 58 fps and is
documented as the known limit).

- **C:** `GradeShader` after `OutputPass` (saturation 1.07, contrast 1.035, split-tone, soft
  elliptical vignette, static dither); 4× MSAA on composer targets on hardware GPUs only; cool
  Fresnel rim on the shared creature material `LIT_MAT`; water rebuild (perturbed normal,
  reflected sky gradient, sun glitter path, sparser sparkles, softer reflection); 512×256
  cumulus cluster cloud texture on one `InstancedMesh` of 12 sheets (10 fewer draw calls).
- **B:** terrain 192×192 with fine mottle, wet shoreline band, pale high-ridge caps and a worn
  dirt trail from the Heartfield beacon toward Mirrormere (`TRAIL`, `trailDistance`); broadleaf
  trees gained a third canopy blob and two forked branch stubs; pines gained a middle tier;
  pebbles folded into the rock batch and 24 fallen blocks/rubble chips into the ruin cap batch;
  flowers are one instanced batch of crossed alpha-tested petal cards (290 in four regions);
  grass is 2,400 crossed blade-card tufts with a painted tuft texture and wind sway; leaf,
  grass and reed materials sway in the vertex shader from one shared time uniform; frost /
  storm pine palettes lightened so they read in overcast light.
- **A:** `src/engine/detail.js` — one seamless 128×128 RGBA periodic-fbm `DataTexture` shared by
  all materials, sampled in world space (planar XZ on terrain, triplanar on props) via wrapped
  `onBeforeCompile` with per-mode program cache keys: terrain mottle/grain with warm-cool drift,
  vertical bark fibres, foliage mottling, horizontal rock strata, ruin streaks; all modes also
  modulate `roughnessFactor`.
- **Found during QA:** double-sided crossed cards had every back face lit with a downward normal
  (three flips the normal by `faceDirection`), which turned half the grass blades and pink
  flowers dark/maroon; `applyUpNormals` replaces the view-space normal with world-up after
  `<normal_fragment_begin>` for the grass and flower materials.
- Fresh screenshots: `docs/screenshots/15-*.png` (`node tests/capture.mjs`), smoke screenshots
  regenerated; README performance table and tech notes updated.
