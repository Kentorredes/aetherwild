# Per-species Movement & Handling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every creature species its own physically grounded movement profile — momentum, turn limits, jump/gravity, glide, climb, swim, dodge distance and footstep cadence — and make wild creatures carry velocity and turn at their own rate.

**Architecture:** One pure data+math module (`src/game/handling.js`) holds the 11 species profiles and formulas. `player.js` reads the active creature's profile fresh each frame; `enemy.js` stores a profile per wild creature and steers a horizontal velocity vector instead of teleport-stepping; `creatureModel.js` only gains shared root-level lean/landing coupling so inertia reads on screen.

**Tech Stack:** Vite + vanilla ES modules + Three.js; Vitest for pure tests; Playwright probe for browser-only verification.

**Spec:** `docs/superpowers/specs/2026-12-25-aetherwild-species-movement-design.md`

## Global Constraints

- Cindercub profile equals today's spec baseline exactly: accel 12, brake 12, turn 11, airControl 4, sprintFactor 1.5625 (6.4 × 1.5625 = 10.0 m/s), jumpPeak 1.80 m, gravity 22, glideSpeed 9, glideSink 2.4, climbSpeed 3.0, swimSpeed 3.5, dodgeSpeed 18.4 (≈5.0 m), stepInterval 0.32.
- Unchanged: `STAMINA`, `DODGE` (tapMax 0.25, duration 0.35, iframes 0.25, cost 25), `SLOPE_CLIMB`, `SWIM_DEPTH`; combat damage, attack ranges, AI timers, encounters, stamina costs.
- No new meshes/materials/textures/sounds; draw-call and triangle budgets untouched.
- Pure module `src/game/handling.js` must not import Three.js or touch the DOM.
- Every task ends green: `npx vitest run` and `npx vite build` pass.

## Review Focus

1. **Swapping the active creature mid-glide/air/dodge** — the controller must read the profile fresh from the active creature every frame, so after a swap the new species' glide sink/speed, gravity and dodge speed take effect immediately without changing state or teleporting. Test: Task 5 probe (`swaps handling mid-glide`).
2. **Heaviest species never feels unresponsive** — even Runewarden must reverse in under 0.9 s, reach 95 % speed in under 0.72 s and stop from run within 2.5 m. Tests: Task 1 `every species is responsive enough`.
3. **Wild inertia near water, props and the play-area edge** — a sliding wild creature must not cross water deeper than 0.75 m, get pushed through colliders or cross `PLAY_RADIUS`; blocked axes lose their velocity. Test: Task 5 probe (`bouldrin chase honours water` + `no jitter`).
4. **Lean and landing squash never stick** — root scale must return to species scale and rotation.x/z to the rig's own pose after landing, and faint must reset them. Test: Task 5 probe (`landing squash releases`, `faint resets root`).
5. **Frozen, staggered, captured or dead enemies must not drift** on leftover inertia. Code: Task 4 zeroes `e.vel` in every early-return branch; test: Task 5 probe (`frozen enemy does not drift`).

---

### Task 1: Handling module and tests

**Files:**
- Create: `src/game/handling.js`
- Test: `src/game/handling.test.js` (new)

**Interfaces:**
- Consumes: `DODGE` from `./traversal.js`; `clamp` from `../engine/math.js`; `SPECIES_IDS` from `../data/species.js` (test only).
- Produces: `DEFAULT_HANDLING`, `HANDLING_BY_SPECIES`, `handlingFor(speciesId) -> profile`, `jumpVelocity(h) -> number`, `dashDistance(h) -> number`, `sprintSpeed(runSpeed, h) -> number`, `glideTurn(h) -> number`, `wanderSpeed(h) -> number`. Profile fields: `accel, brake, turn, airControl, sprintFactor, jumpPeak, gravity, glideSpeed, glideSink, climbSpeed, swimSpeed, dodgeSpeed, stepInterval`.

- [ ] **Step 1: Write the failing test** in `src/game/handling.test.js`

```js
import { describe, test, expect } from 'vitest';
import { DEFAULT_HANDLING, HANDLING_BY_SPECIES, handlingFor, jumpVelocity, dashDistance, sprintSpeed, glideTurn, wanderSpeed } from './handling.js';
import { SPECIES_IDS, SPECIES } from '../data/species.js';

const FIELDS = ['accel', 'brake', 'turn', 'airControl', 'sprintFactor', 'jumpPeak', 'gravity', 'glideSpeed', 'glideSink', 'climbSpeed', 'swimSpeed', 'dodgeSpeed', 'stepInterval'];
const BOUNDS = {
  accel: [4.5, 20], brake: [3.8, 18], turn: [4.2, 16], airControl: [2.2, 6], sprintFactor: [1.4, 1.58],
  jumpPeak: [1.3, 2.1], gravity: [18.5, 26], glideSpeed: [6.2, 10.8], glideSink: [1.6, 4.4],
  climbSpeed: [2.0, 3.6], swimSpeed: [2.0, 4.2], dodgeSpeed: [13.6, 20.4], stepInterval: [0.22, 0.52],
};

describe('handling profiles', () => {
  test('every species has a complete profile inside the documented ranges', () => {
    for (const id of SPECIES_IDS) {
      const h = HANDLING_BY_SPECIES[id];
      expect(h, id).toBeTruthy();
      for (const f of FIELDS) {
        expect(Number.isFinite(h[f]), `${id}.${f}`).toBe(true);
        expect(h[f], `${id}.${f}`).toBeGreaterThanOrEqual(BOUNDS[f][0]);
        expect(h[f], `${id}.${f}`).toBeLessThanOrEqual(BOUNDS[f][1]);
      }
    }
    expect(handlingFor('nope')).toBe(DEFAULT_HANDLING);
  });

  test('cindercub equals the spec baseline', () => {
    const h = handlingFor('cindercub');
    expect(h).toMatchObject({ accel: 12, brake: 12, turn: 11, airControl: 4, sprintFactor: 1.5625, jumpPeak: 1.8, gravity: 22, glideSpeed: 9, glideSink: 2.4, climbSpeed: 3, swimSpeed: 3.5, dodgeSpeed: 18.4, stepInterval: 0.32 });
    expect(sprintSpeed(SPECIES.cindercub.stats.speed, h)).toBeCloseTo(10, 5);
    expect(jumpVelocity(h)).toBeCloseTo(8.9, 1);
    expect(dashDistance(h)).toBeGreaterThan(4.5);
    expect(dashDistance(h)).toBeLessThan(5.5);
    expect(glideTurn(h)).toBeCloseTo(2.64, 2);
  });

  test('heavy species are strictly heavier than light ones', () => {
    const light = ['sparkit', 'mizzlet', 'glimmoth'].map(handlingFor);
    for (const id of ['runewarden', 'bouldrin']) {
      const hv = handlingFor(id);
      for (const lv of light) {
        for (const f of ['accel', 'brake', 'turn', 'jumpPeak', 'glideSpeed', 'climbSpeed', 'swimSpeed', 'dodgeSpeed']) {
          expect(hv[f], `${id}.${f}`).toBeLessThan(lv[f]);
        }
        expect(hv.gravity).toBeGreaterThan(lv.gravity);
        expect(hv.stepInterval).toBeGreaterThan(lv.stepInterval);
      }
    }
    // Elites are heavier than their base archetype.
    expect(handlingFor('cinderox').accel).toBeLessThan(handlingFor('cindercub').accel);
    expect(handlingFor('glacierne').accel).toBeLessThan(handlingFor('chillop').accel);
    expect(handlingFor('runewarden').turn).toBeLessThan(handlingFor('bouldrin').turn);
  });

  test('every species is responsive enough', () => {
    for (const id of SPECIES_IDS) {
      const h = handlingFor(id);
      const run = SPECIES[id].stats.speed;
      expect(3 / h.turn, `${id} reverse time`).toBeLessThanOrEqual(0.9);
      expect(3 / h.accel, `${id} spin-up time`).toBeLessThanOrEqual(0.72);
      expect(run / h.brake, `${id} stop distance`).toBeLessThanOrEqual(2.5);
    }
  });

  test('jump peaks and dash distances stay inside their bands for every species', () => {
    for (const id of SPECIES_IDS) {
      const h = handlingFor(id);
      const v = jumpVelocity(h);
      expect((v * v) / (2 * h.gravity)).toBeCloseTo(h.jumpPeak, 6);
      expect(h.jumpPeak).toBeGreaterThanOrEqual(1.3);
      expect(h.jumpPeak).toBeLessThanOrEqual(2.1);
      expect(dashDistance(h), id).toBeGreaterThanOrEqual(3.5);
      expect(dashDistance(h), id).toBeLessThanOrEqual(6.0);
    }
    expect(wanderSpeed(handlingFor('sparkit'))).toBeGreaterThan(wanderSpeed(handlingFor('runewarden')));
  });
});
```

- [ ] **Step 2: Run tests to verify they fail** — `npx vitest run src/game/handling.test.js`; expect failure resolving `./handling.js`.

- [ ] **Step 3: Implement `src/game/handling.js`**

```js
// Per-species movement profiles: how each creature accelerates, turns, jumps, glides, climbs,
// swims and dodges. Pure data + math (no Three.js, no DOM) so it runs in unit tests.
import { DODGE } from './traversal.js';
import { clamp } from '../engine/math.js';

export const DEFAULT_HANDLING = Object.freeze({ ...cindercub values, dodgeSpeed: DODGE.speed });
// HANDLING_BY_SPECIES: frozen object, keys = the 11 species ids, values = the table in the
// design doc (src/game/handling.js is the single source; copy the numbers verbatim).
export function handlingFor(speciesId) { return HANDLING_BY_SPECIES[speciesId] || DEFAULT_HANDLING; }
export function jumpVelocity(h = DEFAULT_HANDLING) { return Math.sqrt(2 * h.gravity * h.jumpPeak); }
export function dashDistance(h = DEFAULT_HANDLING) { return h.dodgeSpeed * DODGE.duration * 0.775; }
export function sprintSpeed(runSpeed, h = DEFAULT_HANDLING) { return runSpeed * h.sprintFactor; }
export function glideTurn(h = DEFAULT_HANDLING) { return clamp(h.turn * 0.24, 1.6, 3.0); }
export function wanderSpeed(h = DEFAULT_HANDLING) { return 1.25 * clamp(h.accel / 12, 0.5, 1.25); }
```

Species values (accel, brake, turn, airControl, sprintFactor, jumpPeak, gravity, glideSpeed, glideSink, climbSpeed, swimSpeed, dodgeSpeed, stepInterval):

| species | accel | brake | turn | air | sprintF | peak | g | glide | sink | climb | swim | dodge | step |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| sparkit | 20 | 18 | 16 | 6 | 1.58 | 1.95 | 21 | 8.8 | 2.7 | 3.6 | 3.7 | 20.4 | 0.22 |
| mizzlet | 18 | 15 | 15 | 6 | 1.58 | 2.00 | 19 | 9.8 | 1.7 | 3.2 | 4.2 | 19.4 | 0.30 |
| breezle | 15 | 13 | 13.5 | 5 | 1.58 | 2.00 | 20 | 10.6 | 1.8 | 3.4 | 3.6 | 19.6 | 0.25 |
| glimmoth | 17 | 15 | 14 | 6 | 1.56 | 2.05 | 18.5 | 10.2 | 1.6 | 3.1 | 3.2 | 18.8 | 0.30 |
| chillop | 13 | 12 | 11 | 4.5 | 1.55 | 1.70 | 23 | 8.6 | 2.3 | 2.8 | 3.9 | 17.6 | 0.28 |
| cindercub | 12 | 12 | 11 | 4 | 1.5625 | 1.80 | 22 | 9.0 | 2.4 | 3.0 | 3.5 | 18.4 | 0.32 |
| glacierne | 9 | 8 | 7.5 | 3.5 | 1.48 | 1.62 | 23.5 | 9.6 | 2.0 | 2.7 | 3.3 | 16.8 | 0.42 |
| cinderox | 7 | 6 | 6.5 | 3 | 1.50 | 1.50 | 24.5 | 8.0 | 3.2 | 2.4 | 3.0 | 16.0 | 0.40 |
| voltaroc | 9 | 8 | 8 | 4 | 1.55 | 1.85 | 21 | 10.8 | 1.9 | 2.9 | 3.4 | 17.6 | 0.36 |
| bouldrin | 6 | 5 | 5.5 | 2.8 | 1.45 | 1.42 | 25 | 6.8 | 4.0 | 2.3 | 2.4 | 14.6 | 0.46 |
| runewarden | 4.5 | 3.8 | 4.2 | 2.2 | 1.40 | 1.32 | 26 | 6.2 | 4.4 | 2.0 |2.0 | 13.6 | 0.52 |

- [ ] **Step 4: Run tests to verify they pass** — `npx vitest run` all green (10 files).
- [ ] **Step 5: Commit** — `git add src/game/handling.js src/game/handling.test.js && git commit -m "feat: per-species handling profiles"`

---

### Task 2: Player controller uses the profile

**Files:**
- Modify: `src/game/player.js` (imports; state fields; `tryDodge`; `update` blocks DODGE/CLIMB/GLIDE/SWIM/GROUND+ воздух; landing; footsteps; presentation call)

**Interfaces:**
- Consumes: `handlingFor, jumpVelocity, sprintSpeed, glideTurn` from `./handling.js`.
- Produces: `player._squash` (0..1 landing compression, decays 5 s⁻¹), `player._lean` and `player._pitch` (root motion coupling), `player.update` calling `activeModel.animate(t, { state, move, lean, pitch, land })`. `player.snapshot` / debug hooks unchanged.

- [ ] **Step 1: Wire the profile** — in `update`, after `const active = ...`:
  - `const H = handlingFor(active?.speciesId);`
  - `const runSpeed = (active?.speed ?? 6.5) * buffed * lockFactor;` (replaces `baseSpeed`; remove the old `6.5 * (creatureSpeed / 6.5)` line).
  - DODGE block: `const sp = H.dodgeSpeed * (0.55 + 0.45 * k);`
  - CLIMB block: `const along = H.climbSpeed / Math.sqrt(1 + gGrad * gGrad);`
  - GLIDE block: yaw damp `glideTurn(H)`; horizontal targets `gx * H.glideSpeed`, `gz * H.glideSpeed`; vertical target `-H.glideSink`.
  - SWIM block: `const sp = H.swimSpeed * lockFactor;`
  - GROUND/AIR block: `if (wantSprint) { speed = sprintSpeed(active?.speed ?? 6.5, H) * buffed * lockFactor; drain = STAMINA.sprint; }`
  - Velocity damping: `const gLambda = moving ? H.accel : H.brake;` use `grounded ? gLambda : H.airControl` for both x and z.
  - Facing: `dampAngle(player.yaw, Math.atan2(-dirX, -dirZ), grounded ? H.turn : H.turn * 0.6, dt)`.
  - Jump: both places `player.vel.y = jumpVelocity(H);`. Gravity: `player.vel.y -= H.gravity * dt;`.
- [ ] **Step 2: Landing, footsteps, motion coupling**
  - Landing (the `impact > 4` branch and any air/glide → ground touchdown): `player._squash = Math.max(player._squash, clamp((impact - 2.5) / 9, 0, 1));`; glide→ground landing sets `player._squash = Math.max(player._squash, 0.35)`.
  - Each frame before presentation: `player._squash = Math.max(0, player._squash - dt * 5);`
  - Footsteps: when `state === 'ground' && moving` and `sp > 2`, on step fire `player._stepTimer = H.stepInterval * clamp(runSpeed / Math.max(1, sp), 0.6, 1.3)`; keep sfx `step` with `{ sprint: drain === STAMINA.sprint }`.
  - Presentation: compute `sp = Math.hypot(player.vel.x, player.vel.z)`; rebuild `astate/move`:
    - override active → keep `astate = player.animOverride; move = astate === 'idle' ? 0 : 1`
    - glide/climb/swim/air → as today (move 1 / 0.5)
    - dodge → `astate = 'run'; move = 1.4;`
    - ground → if `sp > 0.25` → `astate = 'run'; move = clamp(sp / Math.max(0.1, runSpeed), 0, 1.6);` else idle, move 0.
  - Motion coupling: track `player._yawRate = damp(player._yawRate || 0, angleDelta(prevYaw, player.yaw) / dt, 10, dt)` (store `prevYaw` at top of presentation), `player._lean = clamp(player._yawRate * 0.035, -0.26, 0.26)` (only when astate === 'run' or 'glide', else 0), `player._pitch = clamp((sp - (player._prevSpeed || 0)) / dt * 0.01, -0.08, 0.1)` when running (decays to 0 when idle), `player._prevSpeed = sp`.
  - Call `player.activeModel.animate(player._animT, { state: astate, move, lean: player._lean, pitch: player._pitch, land: player._squash });` (add `_squash: 0, _lean: 0, _pitch: 0, _yawRate: 0, _prevSpeed: 0` to the player object; reset `_squash` in `teleport`).
- [ ] **Step 3: Verify** — `npx vite build` ✓, `npx vitest run` ✓. Browser check (dev server 5173 running): capture a glide + run screenshot and confirm no console errors (`node tests/capture.mjs` at the end of Task 5).
- [ ] **Step 4: Commit** — `git add src/game/player.js && git commit -m "feat: apply per-species handling to player traversal"`

---

### Task 3: Creature model lean and landing coupling

**Files:**
- Modify: `src/game/creatureModel.js` (`buildCreatureModel` model object, lines ~599–629)

**Interfaces:**
- Consumes: `animate(t, { state, move, lean, pitch, land })` from player (Task 2) and enemy (Task 4); all new fields optional, default 0.
- Produces: `model._anim` now also holds `lean, pitch, land`.

- [ ] **Step 1: Implement the wrapper** (no rig changes):
  - In `animate`, resolve `lean/pitch/land` with `?? this._anim.<field> ?? 0`.
  - Call `built.update(t, a)` after saving `const baseZ = a.state === 'faint' ? 0 : 0;` — concretely:
    - before `built.update`: `if (a.state !== 'faint') built.root.rotation.z = 0;` (replaces the old post-update reset so rigs like puffin/golem keep their own rotation.z);
    - after `built.update`:
      - if faint: `built.root.rotation.x = 0; built.root.scale.setScalar(this.scale); built.root.position.y = -0.35 * this.scale;` (existing faint poses already set rig offsets; keep only `rotation.x = 0` and scale reset; do not fight rig position).
      - else: `built.root.rotation.z += a.lean; built.root.rotation.x = -a.pitch; const comp = clamp(a.land, 0, 1); built.root.scale.set(this.scale * (1 + 0.08 * comp), this.scale * (1 - 0.16 * comp), this.scale * (1 + 0.08 * comp)); if (comp > 0) built.root.position.y -= 0.3 * this.scale * comp;`
  - Import `clamp` from `../engine/math.js` in `creatureModel.js`.
- [ ] **Step 2: Verify** — `npx vite build` ✓; capture probe via Task 5.
- [ ] **Step 3: Commit** — `git add src/game/creatureModel.js && git commit -m "feat: lean and landing compression on creature models"`

---

### Task 4: Wild creatures carry momentum and turn at their own rate

**Files:**
- Modify: `src/game/enemy.js` (imports; spawn object fields; `moveToward`; chase/flee/idle yaw and speed; presentation block; zero velocity in frozen/staggered/captureTarget/faint/stagger branches)

**Interfaces:**
- Consumes: `handlingFor, wanderSpeed` from `./handling.js`; `damp`, `angleDelta` from `../engine/math.js` (already imported where needed).
- Produces: `e.vel` (`THREE.Vector3`, horizontal only), `e.handling` (profile), `e._prevYaw`; `moveToward(e, tx, tz, speed, dt)` reads `e.handling` itself (signature unchanged).

- [ ] **Step 1: Steer velocity in `moveToward`**
  - Spawn: add `vel: new THREE.Vector3(), handling: handlingFor(speciesId), _prevYaw: undefined`.
  - Rewrite `moveToward`:
    - if `d < 0.05`: damp `e.vel.x/z` to 0 with `H.brake`, return false.
    - `const arrive = Math.min(1, d / 1.2); const tvx = ux * speed * arrive, tvz = uz * speed * arrive;`
    - `e.vel.x = damp(e.vel.x, tvx, H.accel, dt); e.vel.z = damp(e.vel.z, tvz, H.accel, dt);`
    - remember `ox, oz`; attempt `tryMove(ox + e.vel.x * dt, oz + e.vel.z * dt)`, else axis-separated moves exactly like today (water depth > 0.75 blocked, play-radius clamp, `resolveCollisions`).
    - after moving: `e.pos.y = heightAt(e.pos.x, e.pos.z);` and set `e.vel.x = (e.pos.x - ox) / dt; e.vel.z = (e.pos.z - oz) / dt;` so blocked/slid axes lose velocity.
    - if `ok`: `e.moving = true; e.yaw = dampAngle(e.yaw, faceYaw(ux, uz), H.turn, dt);`
  - Idle wander: `moveToward(e, e.wander.x, e.wander.z, wanderSpeed(e.handling), dt)`.
  - Chase: `e.yaw = dampAngle(e.yaw, faceYaw(pdx, pdz), e.handling.turn, dt)` (line ~575); same for recover-state facing (line ~636) — leave windup's `4` and other attack-aiming damps alone.
- [ ] **Step 2: Zero inertia in non-moving branches** — add `e.vel.set(0, 0, 0)` in the frozen, staggered, captureTarget, faint and respawn early-return blocks, and when `state === 'idle'` while not wandering let velocity brake to zero (`e.vel.x = damp(e.vel.x, 0, e.handling.brake, dt)` etc. and integrate nothing). Ensure any per-frame `e.moving = false` reset happens before `moveToward` (locate the existing reset at the top of the per-enemy update; if absent add `e.moving = false` there).
- [ ] **Step 3: Presentation** — replace the `ast`/`move` block:
  - `const sp = Math.hypot(e.vel.x, e.vel.z);`
  - hit → hit; windup → cast; attack/dash → attack; else if `sp > 0.25` → `ast = 'run'; move = clamp(sp / Math.max(0.1, e.moveSpeed), 0, 1);` else idle.
  - Turn lean: `const yr = e._prevYaw === undefined ? 0 : angleDelta(e._prevYaw, e.yaw) / Math.max(dt, 1e-4); e._prevYaw = e.yaw; const H = e.handling; const lean = clamp(yr / Math.max(H.turn, 1), -1, 1) * 0.24 * (ast === 'run' ? 1 : 0);`
  - `e.model.animate(e.animT, { state: ast, move, lean });` — note the frozen branch (line ~500) returns before this and must also pass `lean: 0`.
  - Reset `e._prevYaw = undefined` whenever velocity is zeroed by a state change so no stale lean pops on resume.
- [ ] **Step 4: Verify** — `npx vite build` ✓, `npx vitest run` ✓.
- [ ] **Step 5: Commit** — `git add src/game/enemy.js && git commit -m "feat: wild creatures move with inertia and per-species turn rate"`

---

### Task 5: Movement probe, docs, final verification

**Files:**
- Create: `tests/movement.mjs` (dev tool, modelled on `tests/perf.mjs`: boots dev URL, uses `window.__aetherwild`, prints a table)
- Modify: `README.md` (Scripts table, Tech notes, "Movement traits" table)
- Modify: `docs/superpowers/specs/2026-12-24-aetherwild-design.md` §7.4 (baseline-is-Cindercub note + link)
- Modify: `docs/superpowers/specs/2026-12-25-aetherwild-species-movement-design.md` (status → implemented, outcome)
- Screenshots: `docs/screenshots/15-*.png` refreshed via `node tests/capture.mjs` (smoke regenerates `smoke-*.png`)

**Interfaces:**
- Consumes: debug hooks `start(speciesId)`, `stepSeconds(n)`, `teleport`, `spawn`, `clearEnemies`, `ctx.input.keys` (a Set), `ctx.player`, `ctx.enemies`; all existing.

- [ ] **Step 1: Write `tests/movement.mjs`** — for `['mizzlet', 'cindercub', 'sparkit', 'chillop', 'bouldrin', 'runewarden']`:
  - `aw.start(id)` (wait until mode playing), hold `KeyW` in `input.keys`, `aw.stepSeconds(1.2)`; record run speed (expect ≈ species speed ±2 %), time to 95 % (sample every `1/60` via a loop of `aw.stepSeconds(1/60)` — 0.72 s max, skip exact sampling and instead measure speed after 0.72 s and after 0.25 s as accel proof).
  - release W, step in 1/60 increments until speed < 0.05, sum distance → stop distance; assert ordering heavy > light and ≤ 2.5 m.
  - jump: press Space via `input.pressedKeys.add('Space')`, step 1/60 up to 1.2 s tracking max `player.pos.y - heightAt(x,z)` → peak; print (expect ≈ jumpPeak ± 0.08).
  - reversal: from run forward, release W + press S, count steps until forward velocity < 0 (reversal time; expect ≤ 0.9 s + a bit).
  - sprint: Shift+W for 1.5 s → speed ≈ sprintSpeed (cindercub 10.0).
  - dodge: Shift down 1 frame, Shift up, step 0.5 s, sum displacement → dash distance; expect ≈ `dashDistance(H)` ± 0.4.
  - glide swap test: teleport to a high point (e.g. `aw.teleport(-40, 56, 30)`), set glider (same recipe as `tests/capture.mjs`: `p._coyote = 0; p._spaceBuf = 0; p.vel.set(0, -1.5, 0); input.pressedKeys.add('Space');`), step 0.6 s, record sink over 0.5 s; then set active creature to `bouldrin` via party manipulation (`aw.grantShards`, catch? simpler: `aw.start('mizzlet')`, then push a `bouldrin` into party through `ctx.store` — or spawn and capture; easiest: call `aw.spawn('bouldrin')`?) — if swapping is hard via hooks, use the party store directly: `const st = aw.store.get(); st.party[0] = {...}` is not allowed without full creature object; instead use `aw.start('mizzlet')` then add a bouldrin via `createCreature` through `aw.ctx`? Probe may import nothing; acceptable hook: `aw.debugSwap(speciesId)` does not exist. Call `const c = {...st.party[0], speciesId:'bouldrin'}; st.party[0] = c; aw.ctx.player.setActiveCreature(c);` — the model rebuilds from speciesId and attributes needed are present; then step 0.8 s and assert sink is within 15 % of `bouldrin.glideSink` (4.4) and state still `glide`.
  - enemy checks: on heartfield, `aw.spawn('bouldrin', { x: player.x + 8, z: player.z })`, set enemy `hp` low? Not needed: step 2 s, check it moved toward player and speed ≤ moveSpeed*1.05; freeze it (`enemy.frozenUntil = ctx.now + 1.5`), record pos, step 1 s, assert displacement < 0.02 m; water check: teleport player near lake edge and spawn bouldrin just inland chasing; step 3 s, assert `waterDepthAt(enemy.x, enemy.z) <= 0.76` (sample each 1/60 step: expose `aw.ctx.terrain?.waterDepthAt` — if unavailable use `aw.heightAt(e.pos.x,e.pos.z) < 0` → assert height >= -0.76... simpler: assert `aw.heightAt(e.pos.x, e.pos.z) > -0.76`).
  - landing squash / faint reset: after a ground jump landing, step 0.5 s and assert `player.activeModel.root.scale.x ≈ model.scale` and `rotation.x ≈ 0`; `ctx.enemies.list[0]`? call `aw.debugHit(...)` after weakening? For faint reset use enemy: `aw.weaken(enemyId, 0.5); aw.debugHit(enemyId, 'ember', 50)` → faint; step 0.3 s; assert `enemy.model.root.scale.x ≈ enemy.model.scale` and `rotation.x === 0`.
  - exit code 1 if any assertion fails; log `PASS`/`FAIL` lines.
- [ ] **Step 2: Run the probe** — `node tests/movement.mjs` against dev server 5173; fix any tuning/sign issues it uncovers (e.g. lean direction, overshoot) and re-run until all checks pass.
- [ ] **Step 3: Docs**
  - README Scripts: `node tests/movement.mjs` dev tool (per-species handling probe). Tech notes: creatures handle per species, list module `src/game/handling.js`. Project layout: add `handling.js` under `game/` and `movement.mjs` under `tests/`. Add a "Movement traits" table (Species | Feel | Sprint m/s | Jump m | Glide fwd/sink | Dash m | Swim m/s). Controls paragraph: replace "6.5 m/s run, 10 m/s sprint" with "run speed is the creature's Speed stat, sprint = run × its sprint factor (Cindercub baseline 6.5 / 10 m/s)".
  - `2026-12-24-aetherwild-design.md` lines 147–152: prepend one line: "Per-species handling (2026-12-25, `2026-12-25-aetherwild-species-movement-design.md`): the numbers below are the Cindercub baseline; each species overrides run × sprintFactor, accel/brake/turn, jump peak/gravity, glide, climb, swim, dodge speed and footstep cadence."
  - Update the species-movement design status to implemented with an Outcome paragraph (final measured values from the probe, any tuning deviations).
- [ ] **Step 4: Final verification** — `npx vite build` ✓; `npx vitest run` (10 files, all green) ✓; `node tests/smoke.mjs` 39/39 ✓; `node tests/perf.mjs gpu` unchanged 60 fps; `node tests/capture.mjs` → refresh `15-*.png`, review `15-heartfield.png`, `15-glide.png`, `15-combat.png`, `15-starter.png`; restart dev server if HMR is stale.
- [ ] **Step 5: Append ledger & commit** — append a dated entry to `.superpowers/sdd/2026-12-24-aetherwild/progress.md` (ignored) and `git add -A && git commit -m "docs: species handling probe, movement traits and spec amendments"`. Working tree clean.

## Self-Review

- Spec coverage: handling module (Task 1), player traversal + landing/footsteps/motion coupling (Task 2), animation coupling (Task 3), wild inertia/turn/wander/lean + zero-drift branches (Task 4), tests/probe/docs/spec/README/screenshots/verification (Task 5, Task 1 tests). Non-goals respected (no stamina/combat/AI-timer changes, no new assets).
- Type consistency: `animate(t, { state, move, lean, pitch, land })` used identically in player (Task 2) and enemy (Task 4); `handlingFor`, `jumpVelocity`, `dashDistance`, `sprintSpeed`, `glideTurn`, `wanderSpeed` defined once in Task 1 and consumed with those names.
- Review Focus coverage: 1 → Task 5 glide-swap probe; 2 → Task 1 responsiveness test; 3 → Task 4 velocity-after-displacement clamp + Task 5 water/jitter probe; 4 → Task 3 faint/landing reset + Task 5 probe; 5 → Task 4 zeroing + Task 5 frozen-drift probe.
