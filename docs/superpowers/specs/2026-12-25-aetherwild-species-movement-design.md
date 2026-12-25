# Aetherwild — Per-species movement & handling (design)

Date: 2026-12-25 · Status: implemented (2026-12-25; see Outcome)
Amends `2026-12-24-aetherwild-design.md` §7.6 Exploration and traversal (traversal numbers
become the Cindercub baseline) and adds movement profiles to the species data model.
Outcome and measured values are at the end of this document.

## Intent

The user picked **approach B** from the movement brainstorm: creatures should not only *look*
different while moving, they should **handle** differently and more realistically.

Today every controlled creature shares one controller:

- velocity is `damp(..., 12 s⁻¹)` on the ground and `4` in the air, so everything starts and
  stops almost instantly;
- facing follows input with one yaw rate (`11`), regardless of body size;
- sprint is a flat `10 m/s` for every creature (a Runewarden sprints as fast as a Sparkit);
- jump is always `v = 8.9 m/s` against `g = 22` (peak 1.80 m); glide is always 9 m/s forward
  and 2.4 m/s sink; climb is flat 3.0 m/s; swim is flat 3.5 m/s; dodge speed is flat 18.4 m/s;
- wild creatures move by teleport-stepping toward a target with a single yaw damping of `9`.

Result: a 1.6× Runewarden skids and spins like a Sparkit, a stone golem glides as well as a
moth, and nothing carries momentum. The change gives each of the eleven species a movement
profile so mass, body type and anatomy show up in how they move.

## Approaches considered

- **A — Feel pass, physics unchanged:** per-rig animation polish (gaits, glide/climb/swim poses,
  turn lean, signature flourishes), identical controller for all species. Purely visual.
- **B — Handling pass per species (chosen):** per-species physics profile for the controlled
  creature plus inertia and turn limits for wild creatures, with the small animation coupling
  needed so faster/slower motion reads correctly (continuous gait blend, turn lean, landing
  settle, footsteps in step with cadence).
- **C — Both in one go:** B plus A's species personality animations. Rejected for now: bigger,
  and the motion coupling added here is all that "realistic" needs; signature flourishes can
  be a later pass if wanted.

## Goals

- Heavy bodies feel heavy: slower to accelerate, wider turns, longer stopping distance, lower
  heavier jumps, harder landings, poorer glide/climb/swim, shorter dash.
- Light and aerial bodies feel nimble: quick response, tighter turns, floatier jumps, better
  glide, faster climb/swim, longer dash.
- Momentum and turning arcs are visible on the player creature *and* on wild creatures.
- All species stay playable and balanced: run speed still comes from the existing `speed` stat
  (5.4–7.2 m/s); every value stays inside the ranges below.

## Non-goals / anti-goals

- No change to stamina costs, dodge duration/i-frames, combat damage, attack ranges, AI timers,
  reaction rules or encounter tables.
- No new models, textures, sounds or draw calls; no change to the creature rigs' part layout.
- No full per-species signature animation pass (that was approach A) and no new player states.
- Do not make any creature feel unresponsive: even the heaviest (Runewarden) must turn around
  in under ~0.9 s and stop from run speed within ~2.5 m on flat ground.

## Constraints

- Stack stays Vite + vanilla JS + Three.js. All numbers live in one pure module,
  `src/game/handling.js`, so they are unit-testable without Three.js or the DOM.
- Determinism: wild-creature movement stays frame-rate-independent damped integration (no
  randomness added).
- Existing contracts preserved: `DODGE`/`STAMINA`/`SLOPE_CLIMB`/`SWIM_DEPTH` in `traversal.js`
  keep their values and tests; cindercub's profile equals the current spec baseline exactly
  (run 6.4 stat speed, sprint 10.0, jump peak 1.80 m with g = 22, glide 9 / 2.4, climb 3.0,
  swim 3.5, dash ≈ 5 m, accel 12, turn 11, air control 4).
- Performance budgets untouched (no new meshes/materials; same draw calls and triangles).

## The handling profile

`src/game/handling.js` exports `DEFAULT_HANDLING`, `HANDLING_BY_SPECIES`, `handlingFor(id)`
(falls back to the default), and pure helpers:

- `jumpVelocity(h) = sqrt(2 · h.gravity · h.jumpPeak)` — impulse that reaches `jumpPeak`.
- `dashDistance(h) = h.dodgeSpeed · DODGE.duration · 0.775` — keeps the existing 1.0→0.55
  falloff over 0.35 s.

Fields (per species):

| Field | Meaning | Cindercub (baseline) | Range across species |
|---|---|---|---|
| `accel` | ground velocity response, s⁻¹ | 12 | 4.5 – 20 |
| `brake` | response when no input, s⁻¹ | 12 | 3.8 – 18 |
| `turn` | grounded facing response, s⁻¹ | 11 | 4.2 – 16 |
| `airControl` | velocity/yaw response in air, s⁻¹ | 4 | 2.2 – 6 |
| `sprintFactor` | sprint speed ÷ run speed | 1.5625 | 1.40 – 1.58 |
| `jumpPeak` / `gravity` | jump height m / gravity m/s² | 1.80 / 22 | 1.32–2.05 / 18.5–26 |
| `glideSpeed` / `glideSink` | m/s forward and down | 9.0 / 2.4 | 6.2–10.8 / 1.6–4.4 |
| `climbSpeed` | m/s along the slope | 3.0 | 2.0 – 3.6 |
| `swimSpeed` | m/s at the surface | 3.5 | 2.0 – 4.2 |
| `dodgeSpeed` | m/s at dash start | 18.4 (≈5.0 m) | 13.6–20.4 (≈3.7–5.5 m) |
| `stepInterval` | footstep cadence at run speed, s | 0.32 | 0.22 – 0.52 |

Per-species table (run speed stays `SPECIES[id].stats.speed`; sprint = run × `sprintFactor`):

| Species | accel / brake / turn / air | sprint (m/s) | jump peak / g | glide fwd / sink | climb | swim | dodge (m) | step s |
|---|---|---|---|---|---|---|---|---|
| Sparkit (jack) | 20 / 18 / 16 / 6 | 1.58 → 11.4 | 1.95 / 21 | 8.8 / 2.7 | 3.6 | 3.7 | 20.4 (5.5) | 0.22 |
| Mizzlet (sprite) | 18 / 15 / 15 / 6 | 1.58 → 9.8 | 2.00 / 19 | 9.8 / 1.7 | 3.2 | 4.2 | 19.4 (5.3) | 0.30 |
| Breezle (fox) | 15 / 13 / 13.5 / 5 | 1.58 → 10.9 | 2.00 / 20 | 10.6 / 1.8 | 3.4 | 3.6 | 19.6 (5.3) | 0.25 |
| Glimmoth (moth) | 17 / 15 / 14 / 6 | 1.56 → 10.3 | 2.05 / 18.5 | 10.2 / 1.6 | 3.1 | 3.2 | 18.8 (5.1) | 0.30 |
| Chillop (puffin) | 13 / 12 / 11 / 4.5 | 1.55 → 9.0 | 1.70 / 23 | 8.6 / 2.3 | 2.8 | 3.9 | 17.6 (4.8) | 0.28 |
| Cindercub (beast) | 12 / 12 / 11 / 4 | 1.5625 → 10.0 | 1.80 / 22 | 9.0 / 2.4 | 3.0 | 3.5 | 18.4 (5.0) | 0.32 |
| Glacierne (big puffin) | 9 / 8 / 7.5 / 3.5 | 1.48 → 8.6 | 1.62 / 23.5 | 9.6 / 2.0 | 2.7 | 3.3 | 16.8 (4.6) | 0.42 |
| Cinderox (big beast) | 7 / 6 / 6.5 / 3 | 1.50 → 9.0 | 1.50 / 24.5 | 8.0 / 3.2 | 2.4 | 3.0 | 16.0 (4.3) | 0.40 |
| Voltaroc (colossus) | 9 / 8 / 8 / 4 | 1.55 → 10.9 | 1.85 / 21 | 10.8 / 1.9 | 2.9 | 3.4 | 17.6 (4.8) | 0.36 |
| Bouldrin (golem) | 6 / 5 / 5.5 / 2.8 | 1.45 → 8.1 | 1.42 / 25 | 6.8 / 4.0 | 2.3 | 2.4 | 14.6 (4.0) | 0.46 |
| Runewarden (big golem) | 4.5 / 3.8 / 4.2 / 2.2 | 1.40 → 7.6 | 1.32 / 26 | 6.2 / 4.4 | 2.0 | 2.0 | 13.6 (3.7) | 0.52 |

Rationale in one line each: Sparkit is a lightning hare (snappiest, long dash, no wings → sinks);
Mizzlet and Glimmoth are floaters (long floaty jumps: Glimmoth has the highest jump and slowest
sink, Mizzlet glides almost as well and is the best swimmer); Breezle is a fast glider (10.6 m/s
forward with a low 1.8 m/s sink, ribbon fox, lightweight); Chillop paddles well (water bird) but
jumps short; Glacierne and Cinderox are large and heavy; Voltaroc is a big flyer (fastest glide
at 10.8 m/s, slow on the ground); Bouldrin and Runewarden are stone: slow accel and turning,
short heavy hop, poor glide, slow swim/climb, short dodge.

## What changes

### `src/game/handling.js` (new)
As above: profiles + `jumpVelocity` + `dashDistance` + `handlingFor`.

### `src/game/player.js`
- `const H = handlingFor(active?.speciesId)`.
- Ground/air: velocity damping uses `moving ? H.accel : H.brake` on the ground and
  `H.airControl` in air; facing uses `H.turn` on the ground and `H.turn * 0.6` in air.
- Sprint target = `runSpeed × H.sprintFactor × buffed × lockFactor` (run stays
  `active.speed × buffed × lockFactor`).
- Jump uses `player.vel.y = jumpVelocity(H)`; gravity is `H.gravity`; glide uses `H.glideSpeed`
  (forward damp 3.2 as today, yaw damp `clamp(H.turn * 0.24, 1.6, 3.0)`), sink `H.glideSink`;
  climb uses `H.climbSpeed`; swim uses `H.swimSpeed`; dodge uses `H.dodgeSpeed`.
- Footstep timer: `H.stepInterval` at run speed, scaled by `runSpeed / currentSpeed`
  (sprint steps come faster); climb keeps its own soft 0.32 s cadence.
- Landing: track the largest recent touchdown impact (`_land`, decays ~8 s⁻¹); pass it to the
  model.

### `src/game/creatureModel.js` (animation coupling only)
- `animate(t, { state, move, lean, land })` keeps its current defaults, so existing callers
  work. In the shared wrapper (not per-rig): `lean` banks the root into turns (z) and pitches
  slightly with acceleration/sprint (x); `land` compresses the root (y squash, slight widen)
  and releases over ~0.2 s. Faint keeps its own pose.
- Rigs are untouched; their existing `move` factors now receive a continuous value.

### `src/game/enemy.js`
- Each wild creature gets a horizontal velocity (reused helper `moveToward` rewritten to steer:
  desired velocity = direction × speed; `e.vel.x/z` damped toward it with `H.accel` when
  moving and `H.brake` when idle; blocked axes zeroed; position integrated from velocity).
- Facing uses `H.turn` instead of the flat 9.
- Idle wander speed scales with mass: `1.25 × clamp(H.accel / 12, 0.5, 1.25)`.
- Animation call passes `move = clamp(currentSpeed / moveSpeed, 0, 1)` plus turn lean, so
  creatures lean into turns and their gait matches actual speed.
- Chase speed, flees, dashes, attack ranges and timers are unchanged.

### Tests
- New `src/game/handling.test.js`:
  - every species has a complete profile of finite numbers in the documented ranges;
  - cindercub equals the spec baseline (jump peak 1.80 m at g 22, glide 9/2.4, climb 3.0,
    swim 3.5, dash 4.5–5.5 m, run × sprintFactor = 10.0 m/s, accel 12, turn 11, air 4);
  - ordering checks: Runewarden/Bouldrin have lower accel, turn, jump peak, glide speed, climb,
    swim, dash than Sparkit/Mizzlet/Glimmoth;
  - `jumpVelocity(H)` actually reaches `jumpPeak` under `H.gravity`, peak band 1.3–2.1 m;
    dash distance band 3.5–6.0 m.
- `traversal.test.js` stays as is (stamina/dodge constants unchanged).

### Docs
- `2026-12-24-aetherwild-design.md` §7.6: note the base move/jump/glide/climb/swim/dodge numbers
  are the Cindercub baseline; each species overrides them via its handling profile (link to
  this doc).
- README: controls paragraph notes per-species handling; add a compact "Movement traits" table
  (species / feel / sprint / jump / glide / dash) so players know what each creature does.

## Verification
- `npx vitest run` (existing 41 + new handling tests), `node tests/smoke.mjs` (smoke plays
  Mizzlet: sprint must still cover > 0.5 m, drain stamina, swim/respawn), `npx vite build`.
- `node tests/perf.mjs gpu` unchanged (no visual additions).
- Browser probe on the RTX 4060 dev server: for Mizzlet, Cindercub, Sparkit, Bouldrin and
  Runewarden, measure 0→run time, stop distance, turn-around time, jump peak, glide sink and
  dash distance in-engine and confirm they match the table ordering; capture fresh 15-*.png
  and review that run/glide poses still look right.

## Outcome (2026-12-25)

Implemented as specified. `tests/movement.mjs` drives the dev build at a fixed 60 Hz step
through `window.__aetherwild` and passes **71/71** checks (page errors: none); `npx vitest run`
is 10 files / 46 tests green; `npx vite build` is clean; smoke 39/39 and `perf.mjs gpu` are
unchanged (no new meshes, materials, textures or sounds).

Controlled creature, measured in-engine (m/s, m, s):

| Species | Run | v @ 0.25 s | v @ 0.72 s | Stop | Jump peak | Reversal | Sprint | Dodge |
|---|---|---|---|---|---|---|---|---|
| Mizzlet | 6.20 | 6.13 | 6.20 | 0.36 | 1.93 (ideal 2.00) | 0.22 | 9.80 | 5.51 |
| Cindercub | 6.40 | 6.08 | 6.40 | 0.48 | 1.73 (1.80) | 0.28 | 10.00 | 5.40 |
| Sparkit | 7.20 | 7.15 | 7.20 | 0.34 | 1.87 (1.95) | 0.20 | 11.38 | 5.98 |
| Chillop | 5.80 | 5.58 | 5.80 | 0.43 | 1.63 (1.70) | 0.28 | 8.99 | 5.16 |
| Bouldrin | 5.60 | 4.35 | 5.52 | 1.06 | 1.35 (1.42) | 0.57 | 8.12 | 4.28 |
| Runewarden | 5.38 | 3.65 | 5.19 | 1.36 | 1.25 (1.32) | 0.75 | 7.56 | 3.99 |

- **Weight reads as intended**: 0.25 s after pressing forward Runewarden is at 3.65 m/s where
  Sparkit is at 7.15 m/s; stop distances span 0.34 m (Sparkit) to 1.36 m (Runewarden); reversals
  span 0.20 s to 0.75 s (limit 0.9 s); the heaviest body still reaches 96.5 % of run speed by
  0.72 s (Bouldrin 98.7 %, Sparkit and Mizzlet 100 %).
- **Jump peaks** land 0.07 m under the nominal `jumpPeak` because the 60 Hz semi-implicit Euler
  step loses `v·dt/2` of height; the probe compares against a discrete simulation of the same
  integrator, so the profile ordering and the integrator agree.
- **Dodge** at 60 Hz lands 0.25–0.45 m above `dashDistance()` (e.g. Cindercub 5.40 vs 4.99,
  Sparkit 5.98 vs 5.53; the 0.35 s falloff spans 22 frames plus, depending on accumulated float
  time, one extra frame at the 0.55 tail factor). The probe targets the discrete figure with that
  one-frame tolerance. No profile number changed.
- **Glide swap**: Mizzlet sinks 1.70 m/s at 9.58 m/s forward; swapping the active creature to
  Bouldrin mid-glide keeps `state === 'glide'` and the sink moves to 4.0 m/s (3.70 m/s measured
  over the 0.5 s window after a 0.2 s settle) while forward speed decays from 9.58 toward 6.2 m/s
  (7.10 m/s at the end of the window).
- **Wild creatures**: an idle-to-chase Bouldrin closes 9.00 → 1.88 m at a peak 4.03 m/s against a
  4.03 m/s chase speed and settles with 0.000 m jitter facing its target (0.00 rad error). Frozen
  mid-chase at 3.98 m/s it drifts 0.000 m over 1 s with zero velocity. On the Mirrormere shore
  chasing a swimming player it walks 7.16 m to the waterline, never enters terrain below −0.750 m
  (water depth 0.750 m, the 0.75 m limit) and settles with no jitter. A Sparkit killed while
  banking into a turn (0.176 rad of lean on the frame before the kill) has root scale, pitch
  and roll restored exactly once fainted.
- **Dodge end-state fix (pre-existing bug found by the probe)**: `endDodgeGround()` wrote
  `player.state`, but `player.update` then wrote its stale local `state` ('dodge') back, so the
  dodge never ended — the player stayed in the dodge state at the 0.55 tail factor (and the
  old build would crawl at 0.55 × 18.4 m/s until blocked). Fixed by syncing the local state
  after `endDodgeGround(H)` (commit `18daf20`, plus the exit-velocity fix under final review
  below). The start-distance and speed of the dodge are unchanged.
- **Tuning deviations from the plan text**:
  - `animate(t, { state, move, lean, pitch, land })` also takes `pitch`, damping the speed-change
    pitch toward a clamped target (run state only) rather than an instant tilt.
  - The faint branch resets `root.rotation.x` and the root scale; `root.position.y`, roll and
    pitch are handled by the wrapper's reset before each rig update (see the final-review fix on
    faint lean below), so landing compression on floating rigs (sprite, moth, colossus) cannot
    drift downward and a leaning creature cannot stay banked after fainting. Rigs keep their own
    faint root pose (e.g. the beast's `position.y = -0.1`) because they write it after the reset.
  - `moveToward` turns yaw toward the creature's actual velocity direction (not the desired
    target direction) at `H.turn`, so momentum reads as a turning arc; the alert facing snap
    clears the previous yaw so the instant snap does not flash a one-frame bank.
  - `startAttack` (and the frozen, staggered, captured, dead, respawn, evict and leash-reset
    branches) zero the creature's velocity so windups and telegraphed dashes play in place.
  - Player yaw-rate sampling is clamped to ±1.5 × `H.turn` before damping so a teleport or snap
    cannot spike the bank.
  - `_squash` decays at 5 s⁻¹ (the plan's value), not the ~8 s⁻¹ mentioned earlier in this
    document; at touchdown it peaks at 0.55–0.62 and the root compresses to ≈0.92 scaleY before
    springing back to exactly the species scale within 40 frames.
  - Footstep cadence is `H.stepInterval × clamp(runSpeed / speed, 0.6, 1.3)` (0.32 s at Cindercub
    run speed, 0.205 s at sprint), so sprint steps come faster than run steps.
- **Final review fixes (fresh-context review after the first docs commit; commit `1571568`,
  probe 64 → 71 checks, follow-up review approved)**:
  - *Faint kept the last bank.* The pre-update reset of `root.rotation.z` / `root.position.y` in
    `creatureModel.js` was skipped for `state === 'faint'`, and the rigs that never write
    `root.rotation.z` themselves (beast, sprite, fox, jack, moth, colossus) kept their last
    leaning frame for the whole faint (probe measured 0.176 rad on a Sparkit killed mid-turn).
    The reset now runs unconditionally before the rig update; rigs with their own faint root
    pose (beast's `position.y = -0.1`) still apply it afterwards. The probe now kills a leaning
    Sparkit mid-chase and asserts scale, pitch **and** roll are cleared.
  - *Dodge exit velocity.* With the dodge now ending (see above), the stale pre-dodge velocity
    resumed on the frame after the dash — a backward or sideways dodge out of a run slid along
    the old run direction, and an air dodge resumed stale vertical speed. `endDodgeGround(H)`
    now writes the dash's tail velocity (`0.55 × H.dodgeSpeed` along the dodge direction, zero
    vertical, or the dodge's −9 m/s descent when exiting into air), so momentum continues into
    the normal controller and brakes at `H.brake`. The probe dodges backward out of a full run
    for every species and checks the exit velocity, lateral component and slide distance
    (e.g. Cindercub exits at 10.12 m/s with 0.00 m/s lateral and slides 0.76 m).
  - *Sprint footsteps.* The first implementation compared sprint speed against the sprint target
    (`cadence / sp ≈ 1`), so sprint steps were no faster than run steps. Restored the planned
    `runSpeed / sp` ratio; the probe counts the synthesised `step` cues over 2 s and measures
    6 steps at run vs 9 at sprint (Cindercub).
