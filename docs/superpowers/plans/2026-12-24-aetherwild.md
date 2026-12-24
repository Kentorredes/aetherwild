# Aetherwild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build *Aetherwild*, an original creature-collecting action game in the browser: a seamless third-person 3D world with gliding/climbing/swimming, real-time elemental combat with reactions and party swapping, and mid-fight orb capture.

**Architecture:** Vite + vanilla ES modules + Three.js. Pure logic (terrain functions, reaction table, creature math, capture rules, store) lives in dependency-free modules tested with Vitest; presentation (terrain mesh, sky, water, props, creature models, particles, audio, DOM HUD/screens) is layered on top and wired in `src/main.js` through one shared `ctx` object and an event-emitting store. All combat damage funnels through `CombatSystem`.

**Tech Stack:** Three.js (`three`), Vite, Vitest, `@fontsource/cinzel`, `@fontsource/outfit`; Playwright (dev-only) for browser smoke tests using the locally installed Chromium/Chrome. Node 24, npm 11.

**Spec:** `docs/superpowers/specs/2026-12-24-aetherwild-design.md`

## Global Constraints

- Original names and assets only: no Pokémon or Genshin Impact names, models, art, audio. Title "Aetherwild", tagline "Tame the Elements".
- No external runtime assets: all geometry/textures procedural, fonts bundled via `@fontsource`, audio synthesized with WebAudio.
- Stack: Vite + vanilla JS ES modules + Three.js only. No React/TypeScript/CSS frameworks. No save/load across reloads.
- Element colors (single source in `src/data/elements.js`, injected as CSS vars): Ember `#ff6b35`, Tide `#3fa9f5`, Frost `#8fe3ff`, Volt `#b57bff`, Gale `#5fe0c0`, Stone `#f0b545`.
- Reaction table values and rules exactly as spec §7.3: player→enemy only; only direct hits apply aura (6 s) and trigger reactions; persistent zones and reaction splash never apply aura/react; energy per landing action: normal +1, skill +2, hit taken +3, reaction +4, mote +10, burst +0.
- Capture: weakened at ≤35% HP (elites ≤20%); chance `clamp(0.15 + 0.75*(1-hp/maxHp) - (elite ? 0.2 : 0), 0.05, 0.95)`; fail → +10% HP, enrage 8 s.
- Progression: level cap 10; cost `2 × level` to go from level L to L+1; 18 chests × 2–4 shards, beacon +3 shards; per level +12% HP, +8% ATK; level-up heals.
- Stamina 100: sprint 15/s, glide 12/s, climb 10/s, swim 8/s, dodge 25; regen 25/s after 0.8 s. Dodge: Shift tap (<0.25 s), 0.35 s dash, 0.25 s i-frames. Glide: Space while airborne and falling.
- Desktop Chromium/Firefox keyboard+mouse only; screen-space UI is DOM/CSS over a full-viewport WebGL canvas.
- Loop: `dt = Math.min(delta, 0.05)`; simulate only in mode `playing` (and `revive` for ambient); overlay modes freeze gameplay.
- Performance budgets: terrain ~51k tris; trees ≤450, rocks ≤250, grass tufts ≤2500, crystals/ruins ≤80 instances; enemies ≤22; projectiles ≤40; particles ≤400; draw calls < 160; DPR capped at 1.75; no per-frame allocations in hot loops.
- UI fonts: Cinzel (display) + Outfit (body). Palette: white text on `rgba(12,18,30,.62)` glass, gold hairlines, element accents.
- Every task ends green: `npm test` and (from Task 4 on) `npm run build` pass, browser check has no console errors.

## Review Focus

1. **Losing pointer lock mid-fight (Esc, alt-tab, clicking outside)** — game must drop to `pause`, stop simulating, and Resume must re-lock and return to `playing` rather than leaving the player attacked while a menu is open. Test: `tests/smoke.mjs` pause/resume step (Task 13) plus `store.setMode` guard test (Task 3).
2. **Pressing F repeatedly while an orb is in flight, or on a non-weakened/dead/far target** — must never double-throw or roll a capture; must show a hint instead. Test: `pickCaptureTarget` + `CaptureSystem.canThrow` tests (Tasks 3, 9).
3. **Rowdy menu edits: capturing with a full party, leveling with too few shards, selecting the active/fainted slot** — active index must stay valid, extra captures go to the Stable, shards never go negative. Test: store tests in Task 3.
4. **Terrain edges: running into the world border, climbing/gliding/swimming to 0 stamina over deep water or on a cliff** — no falling through the world, no stuck states; swim exhaustion returns the player to last safe ground. Test: `clampToPlayArea` + traversal-rule tests (Tasks 2, 6).
5. **A long frame (tab-out, GC pause, debugger)** — dt clamp keeps the player on terrain, doesn't tunnel through cooldowns, and doesn't let a reaction expire mid-frame; `maxFrameDelta(5) === 0.05` and timers only advance through the clamped dt. Test: `math.test.js` + `traversal.test.js` (Tasks 2, 6).

---

### Task 1: Scaffold Vite + Three.js + Vitest + git

**Files:**
- Create: `package.json`, `vite.config.js`, `index.html`, `src/main.js`, `src/styles/base.css`, `.gitignore`

**Interfaces:**
- Consumes: nothing.
- Produces: npm scripts `dev`, `build`, `preview`, `test` (vitest run), `smoke` (node tests/smoke.mjs); `vite.config.js` with `test.include: ['src/**/*.test.js']`, `test.environment: 'node'`.

- [ ] **Step 1: Init repo and install deps**

```bash
git init
npm init -y   # then edit package.json (type: module, scripts)
npm i three @fontsource/cinzel @fontsource/outfit
npm i -D vite vitest playwright
```
`.gitignore`: `node_modules`, `dist`, `.vite`, `*.log`, `test-results`.

- [ ] **Step 2: `vite.config.js`, `index.html`, placeholder `src/main.js`**

`vite.config.js`: `defineConfig({ base: './', build: { chunkSizeWarningLimit: 1600 }, test: { environment: 'node', include: ['src/**/*.test.js'] } })`. `index.html`: `#app` wrapping `<canvas id="game">` and `<div id="ui">`, title "Aetherwild", module entry `/src/main.js`. `main.js` writes a "loading" placeholder into `#ui`.

- [ ] **Step 3: Verify build passes**

Run: `npm run build` → Expected: `dist/index.html` + JS chunk emitted, exit 0.

- [ ] **Step 4: Commit** — `chore: scaffold Aetherwild (Vite + Three.js + Vitest)`

---

### Task 2: Pure foundations — math, elements, regions, terrain, reactions

**Files:**
- Create: `src/engine/math.js` (+ `math.test.js`), `src/data/elements.js`, `src/data/regions.js`, `src/engine/terrain.js` (+ `terrain.test.js`), `src/game/reactions.js` (+ `reactions.test.js`)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `math.js`: `TAU, clamp(v,a,b), lerp(a,b,t), damp(a,b,lambda,dt), smoothstep(e0,e1,x), angleDelta(from,to), dampAngle(a,b,lambda,dt), mulberry32(seed), hash2(ix,iz,seed), valueNoise2(x,z,seed), fbm2(x,z,seed,octaves=4), maxFrameDelta(dt)` (= `Math.min(Math.max(dt,0), 0.05)`).
  - `elements.js`: `ELEMENT_IDS`, `ELEMENTS[id] = { id, name, color, glow, icon }`.
  - `regions.js`: `WORLD_SIZE=400`, `HALF=200`, `PLAY_RADIUS=170`, `WATER_LEVEL=0`, `LAKE = { x:-82, z:58, radius:44, shore:16, depth:9 }`, `REGIONS` (ids `heartfield, mirrormere, frostspine, cindercrag, stormreach, ruinhollow`, each `{ id, name, element, center:{x,z}, radius, beacon:{x,z}, palette:{grass:[r,g,b], rock:[r,g,b], fog:'#hex'}, sky:{top,horizon}, music:{root, mode, tempo} }`), `REGION_BY_ID`.
  - `terrain.js`: `heightAt(x,z) → number`, `slopeAt(x,z) → number` (0 flat … 1 vertical = `1 - normal.y`), `regionAt(x,z) → RegionId`, `waterDepthAt(x,z) → number` (`max(0, WATER_LEVEL - heightAt)`), `clampToPlayArea(pos{x,z}) → boolean` (mutates, true if clamped), `buildTerrainMesh(THREE) → THREE.Mesh` (vertex-colored, receives shadows).
  - `reactions.js`: `AURA_DURATION = 6`, `FROZEN_VULN = 0.2`, `resolveReaction(auraElement, hitElement) → ReactionResult | null`.

- [ ] **Step 1: Write failing tests**

`math.test.js`:
```js
import { clamp, damp, maxFrameDelta, mulberry32, fbm2, angleDelta } from './math.js';
test('maxFrameDelta clamps hitches to 0.05', () => {
  expect(maxFrameDelta(5)).toBe(0.05); expect(maxFrameDelta(-1)).toBe(0); expect(maxFrameDelta(0.016)).toBe(0.016);
});
test('mulberry32 is deterministic and fbm2 is stable', () => {
  expect(mulberry32(7)()).toBe(mulberry32(7)()); expect(fbm2(3.2, -1.4, 11)).toBe(fbm2(3.2, -1.4, 11));
  expect(typeof fbm2(3.2, -1.4, 11)).toBe('number');
});
test('angleDelta takes the short way round', () => { expect(angleDelta(3.0, -3.0)).toBeCloseTo(0.2832, 3); expect(clamp(damp(0, 10, 5, 1), 0, 20)).toBeCloseTo(9.93, 1); });
```
`terrain.test.js`:
```js
import { heightAt, slopeAt, regionAt, waterDepthAt, clampToPlayArea } from './terrain.js';
import { REGIONS, LAKE, PLAY_RADIUS, ELEMENT_IDS } from '../data/regions.js'; // ELEMENT_IDS re-exported or from elements
test('every region centre maps to itself and is inside the play radius', () => {
  for (const r of REGIONS) { expect(regionAt(r.center.x, r.center.z)).toBe(r.id); expect(Math.hypot(r.center.x, r.center.z) + r.radius).toBeLessThanOrEqual(175); }
});
test('every point in the play disc maps to some region', () => {
  for (let a = 0; a < 6.28; a += 0.37) for (let d = 0; d < PLAY_RADIUS; d += 23) expect(regionAt(Math.cos(a)*d, Math.sin(a)*d)).toBeTruthy();
});
test('the lake bowl is under water and Heartfield start is dry land', () => {
  expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(-3); expect(waterDepthAt(LAKE.x, LAKE.z)).toBeGreaterThan(3);
  const h = REGIONS[0]; expect(heightAt(h.center.x, h.center.z)).toBeGreaterThan(2); expect(heightAt(h.center.x, h.center.z)).toBeLessThan(14);
});
test('clampToPlayArea pushes outliers back inside PLAY_RADIUS', () => {
  const p = { x: 300, z: 0 }; expect(clampToPlayArea(p)).toBe(true); expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(PLAY_RADIUS + 0.01);
  const q = { x: 5, z: 5 }; expect(clampToPlayArea(q)).toBe(false); expect(slopeAt(LAKE.x, LAKE.z)).toBeLessThan(0.5);
});
```
`reactions.test.js` (table-driven, both orders where symmetric):
```js
import { resolveReaction, AURA_DURATION, FROZEN_VULN } from './reactions.js';
const both = (a, b, id, extra) => { for (const [x, y] of [[a, b], [b, a]]) { const r = resolveReaction(x, y); expect(r?.id).toBe(id); expect(r).toMatchObject(extra); } };
test('reaction table matches the spec', () => {
  expect(AURA_DURATION).toBe(6); expect(FROZEN_VULN).toBe(0.2);
  both('ember', 'tide', 'scald', { mult: 2.0, aoeRadius: 3, consume: true });
  both('ember', 'frost', 'shatter', { mult: 2.6, consume: true });
  both('volt', 'tide', 'arc', { mult: 1.6, consume: true, chain: { count: 3, radius: 8, mult: 0.6 } });
  both('volt', 'ember', 'blast', { mult: 2.0, consume: true, aoeRadius: 5, knockback: 6 });
  both('volt', 'frost', 'fracture', { mult: 1.5, consume: true, fracture: { vuln: 0.25, duration: 6 } });
  for (const el of ['ember', 'tide', 'frost', 'volt']) both('gale', el, 'spread', { mult: 1.2, consume: true, spread: { radius: 6 } });
  for (const el of ['ember', 'tide', 'frost', 'volt', 'gale']) both('stone', el, 'crystal', { mult: 1.3, consume: true, shield: { pct: 0.15, duration: 8 } });
});
test('tide + frost binds and keeps a frost aura; same element is not a reaction', () => {
  const r = resolveReaction('tide', 'frost'); expect(r).toMatchObject({ id: 'bind', mult: 1.2, consume: false, keepAuraElement: 'frost', freeze: { normal: 2.5, elite: 1.2 } });
  expect(resolveReaction('volt', 'volt')).toBeNull(); expect(resolveReaction(null, 'ember')).toBeNull(); expect(resolveReaction('gale', 'gale')).toBeNull(); expect(resolveReaction('gale', 'stone')).toBeNull();
});
```

- [ ] **Step 2: Run tests → FAIL (modules missing)** — `npx vitest run`

- [ ] **Step 3: Implement**

`math.js` straightforward; seeded 2D value noise (`hash2` → bilinear → smoothstep) + fbm. `terrain.js`: `heightAt` = base fbm hills (amp ~5, centered on land height 5) blended with per-region shaping using smooth radial falloff `w = smoothstep(1.15, 0.55, d/radius)` so regions never hard-edge: Heartfield gentle (+0–3), Mirrormere bowl (`lerp` toward `WATER_LEVEL - LAKE.depth` at lake center, shoreline rises to +1.5 at `radius + shore`), Frostspine +18 with ridged noise, Cinder Crag +9 ridged, Stormreach +15 elongated along z, Ruinhollow terraced (quantize smooth hills to 4 m steps) ; border ring `d > 158` rises steeply (+28) to wall the world. `buildTerrainMesh` = 161×161 plane, vertex colors from region palette (grass/rock by slope, sand near water, snow in Frostspine, dark rock in Cinder Crag/lava tint), `flatShading: false`, `computeVertexNormals`. Water-level mesh handled in Task 4.

`reactions.js`: table as tested above; `color` from `ELEMENTS[hit]`/reaction accent; `spread` result also carries `spreadElement: auraElement`; `crystal` keeps no aura.

- [ ] **Step 4: Run tests → PASS; commit** — `feat: pure foundations (math, terrain, elements, reactions)`

---

### Task 3: Species data, creature math, capture rules, state store

**Files:**
- Create: `src/data/species.js` (+ `species.test.js`), `src/game/creature.js` (+ `creature.test.js`), `src/game/capture.js` (+ `capture.test.js`), `src/game/state.js` (+ `state.test.js`)

**Interfaces:**
- Consumes: `ELEMENTS`, `REGIONS`/`REGION_BY_ID`.
- Produces:
  - `species.js`: `SPECIES` keyed by the 11 ids `cindercub, mizzlet, breezle, sparkit, chillop, bouldrin, glimmoth, cinderox, glacierne, voltaroc, runewarden`; each `{ id, name, element, role, elite, starter, stats:{hp,atk,speed}, attack:{kind:'melee'|'ranged', range, arc?, hits:[1,1.1,1.5], proj?:{speed,radius,color}}, skill:{id,name,cooldown,mult,desc}, burst:{id,name,cost,mult,desc}, model:{archetype, colors:{primary,secondary,accent}, scale, features:[...]} }`; `SPECIES_IDS`, `STARTERS=['cindercub','mizzlet','breezle']`; `ENCOUNTERS = { [regionId]: [{ species, level, elite }] }` (Heartfield: sparkit ×4 lvl 1-2, breezle ×2 lvl 3; Mirrormere: mizzlet ×5 lvl 2-3, sparkit ×2 lvl 2, glimmoth ×1 lvl 4; Frostspine: chillop ×5 lvl 4-5, glacierne ×1 lvl 8; Cinder Crag: sparkit ×3 lvl 4, bouldrin ×3 lvl 4-5, cindercub ×1 lvl 5, cinderox ×1 lvl 8; Stormreach: sparkit ×3 lvl 4-5, breezle ×2 lvl 5, glimmoth ×1 lvl 5, voltaroc ×1 lvl 8; Ruinhollow: bouldrin ×5 lvl 5-6, runewarden ×1 lvl 8).
  - `creature.js`: `MAX_LEVEL=10`, `creatureStats(speciesId, level) → {hp, atk, speed}`, `levelCost(level) → number`, `createCreature(speciesId, level=1) → creature` (`{ uid, speciesId, level, maxHp, hp, atk, speed, energy:0, maxEnergy, alive, shield:null, speedBuffUntil:0 }`), `levelUpCreature(state, creature) → boolean` (searches `state.party` then `state.stable`; fails at max level or insufficient `state.shards`; deducts, recomputes via `creatureStats`, heals to full, emits `shardsChanged`/`partyChanged` via `state._emit?.(...)`).
  - `capture.js`: `WEAKEN_THRESHOLD=0.35`, `ELITE_THRESHOLD=0.20`, `isWeakened(hp, maxHp, elite) → boolean`, `captureChance(hp, maxHp, elite) → number`, `pickCaptureTarget(playerPos{x,z}, aimDir{x,z}, candidates[{pos{x,z}, weakened, alive, elite, id}]) → candidate|null` (range 18 m, forward cone dot ≥ cos 35°, prefer weakened, then nearest).
  - `state.js`: `createInitialState()` → `{ mode:'title', region:'heartfield', regionSeen:{}, party:[], stable:[], activeIndex:0, shards:0, beacons:{heartfield:true, others:false}, chests:{}, motes:{}, stats:{captures:0, reactions:0, chests:0}, flags:{journeyStarted:false} }`; `createStore(initial)` → `{ get, set(patch), on(event, fn) → off, emit(event, payload) }` (`set` emits `change` + `modeChanged` when mode changes); `setMode(store, mode) → boolean` (allowed transitions: title→starterSelect, starterSelect→title|playing, playing→partyMenu|pause|travel|revive, partyMenu→playing, pause→playing|title, travel→playing, revive→playing); `setActiveIndex(state, index) → boolean` (false if out of range, same index, or creature not alive); `addCapturedCreature(state, creature) → 'party'|'stable'`; `healParty(state)`; `reviveParty(state)` (alive = true, full HP, energy 0).

- [ ] **Step 1: Write failing tests**

`creature.test.js`:
```js
import { creatureStats, levelCost, createCreature, levelUpCreature, MAX_LEVEL } from './creature.js';
import { SPECIES } from '../data/species.js';
test('stats scale +12% HP and +8% ATK per level, speed is flat', () => {
  const b = SPECIES.cindercub.stats;
  expect(creatureStats('cindercub', 1)).toEqual({ hp: b.hp, atk: b.atk, speed: b.speed });
  expect(creatureStats('cindercub', 3)).toEqual({ hp: Math.round(b.hp * 1.12 ** 2), atk: Math.round(b.atk * 1.08 ** 2), speed: b.speed });
});
test('level cost curve totals 90 from 1 to 10 and is 0 at cap', () => {
  let total = 0; for (let l = 1; l < MAX_LEVEL; l++) { expect(levelCost(l)).toBe(2 * l); total += levelCost(l); }
  expect(total).toBe(90); expect(levelCost(10)).toBe(0); expect(MAX_LEVEL).toBe(10);
});
test('levelUp deducts shards, heals, and refuses when poor or capped', () => {
  const c = createCreature('sparkit', 1); c.hp = 5;
  const state = { party: [c], stable: [], shards: 1, _events: [] };
  expect(levelUpCreature(state, c)).toBe(false); expect(state.shards).toBe(1);
  state.shards = 2; expect(levelUpCreature(state, c)).toBe(true);
  expect(state.shards).toBe(0); expect(c.level).toBe(2); expect(c.hp).toBe(c.maxHp); expect(c.maxHp).toBe(creatureStats('sparkit', 2).hp);
  state.shards = 99; state.party[0].level = 10; expect(levelUpCreature(state, state.party[0])).toBe(false);
});
```
`capture.test.js`:
```js
import { isWeakened, captureChance, pickCaptureTarget } from './capture.js';
test('weaken thresholds and chance formula', () => {
  expect(isWeakened(35, 100, false)).toBe(true); expect(isWeakened(36, 100, false)).toBe(false);
  expect(isWeakened(20, 100, true)).toBe(true); expect(isWeakened(21, 100, true)).toBe(false);
  expect(captureChance(100, 100, false)).toBeCloseTo(0.15, 5); expect(captureChance(0, 100, false)).toBeCloseTo(0.9, 5);
  expect(captureChance(35, 100, false)).toBeCloseTo(0.6375, 4); expect(captureChance(20, 100, true)).toBeCloseTo(0.55, 4);
  expect(captureChance(100, 100, true)).toBe(0.05); // clamped
});
test('pickCaptureTarget needs a living, weakened target in range and in front, and prefers weakened', () => {
  const me = { x: 0, z: 0 }, fwd = { x: 0, z: -1 };
  const alive = { pos: { x: 0, z: -8 }, weakened: true, alive: true, id: 'a' };
  const behind = { pos: { x: 0, z: 8 }, weakened: true, alive: true, id: 'b' };
  const far = { pos: { x: 0, z: -30 }, weakened: true, alive: true, id: 'c' };
  const dead = { pos: { x: 0, z: -5 }, weakened: true, alive: false, id: 'd' };
  const strong = { pos: { x: 1, z: -4 }, weakened: false, alive: true, id: 'e' };
  expect(pickCaptureTarget(me, fwd, [behind, far, dead, strong, alive])?.id).toBe('a');
  expect(pickCaptureTarget(me, fwd, [strong])).toBeNull(); // not weakened → cannot throw
  expect(pickCaptureTarget(me, fwd, [])).toBeNull();
});
```
`state.test.js`:
```js
import { createInitialState, createStore, setMode, setActiveIndex, addCapturedCreature, reviveParty } from './state.js';
import { createCreature } from './creature.js';
test('mode transitions accept only the documented graph', () => {
  const s = createStore(createInitialState());
  expect(setMode(s, 'playing')).toBe(false); expect(s.get().mode).toBe('title');
  expect(setMode(s, 'starterSelect')).toBe(true); expect(setMode(s, 'playing')).toBe(true);
  expect(setMode(s, 'pause')).toBe(true); expect(setMode(s, 'revive')).toBe(false); expect(setMode(s, 'playing')).toBe(true);
});
test('captures fill the party (max 3) then the stable', () => {
  const st = createInitialState(); const made = [];
  for (let i = 0; i < 5; i++) { const c = createCreature('sparkit', 1); made.push(c); expect(addCapturedCreature(st, c)).toBe(i < 2 ? 'party' : 'stable'); }
  expect(st.party.length).toBe(3); expect(st.stable.length).toBe(2);
});
test('setActiveIndex rejects bad, dead, and current slots; reviveParty restores everyone', () => {
  const st = createInitialState(); st.party = [createCreature('cindercub'), createCreature('mizzlet'), createCreature('breezle')];
  expect(setActiveIndex(st, 1)).toBe(true); expect(setActiveIndex(st, 1)).toBe(false); expect(setActiveIndex(st, 5)).toBe(false);
  st.party[2].alive = false; st.party[2].hp = 0; expect(setActiveIndex(st, 2)).toBe(false);
  st.party[0].alive = false; st.party[0].hp = 0; st.party[1].hp = 1; reviveParty(st);
  expect(st.party.every(c => c.alive && c.hp === c.maxHp && c.energy === 0)).toBe(true);
});
```
`species.test.js`: table completeness (11 species), 3 starters, every species has `skill.id`, `skill.cooldown` 6–10, `burst.cost` 60–80, `model.archetype` and 3 colors; every `ENCOUNTERS` species exists; every region has ≥1 non-elite encounter; starters' home regions have them as non-elite wilds; every element appears among non-elite wilds.

- [ ] **Step 2: Run tests → FAIL**
- [ ] **Step 3: Implement** data per spec §7.4 (skill/burst ids as in the doc: flamePounce/pyreRoar, soothingSpring/tidalBloom, updraft/cyclone, staticDash/overloadChain, iceShards/blizzard, stoneSkin/quake, tailwind/moonsilk, magmaStomp/eruption, icicleVolley/whiteout, stormDive/thunderCage, bulwark/judgmentPillars). Model recipes: 8 archetypes (`beast`, `sprite`, `fox`, `jack`, `puffin`, `golem`, `moth`, `colossus`), elites are scaled-up recolored variants of the same archetypes (Cinderox = beast, Glacierne = puffin? no — see Task 5). `levelUpCreature` calls `state._emit?.('partyChanged')` / `('shardsChanged')` if present; the store's `get()` state is wired with `state._emit = store.emit` by `main.js`.
- [ ] **Step 4: Run tests → PASS; commit** — `feat: species, creature math, capture rules, state store`

---

### Task 4: Renderer and environment (terrain mesh, sky, water, props)

**Files:**
- Create: `src/engine/renderer.js`, `src/engine/sky.js`, `src/engine/water.js`, `src/engine/props.js`, `src/engine/particles.js` (skeleton with pooled API), `tests/shot.mjs`
- Modify: `src/main.js`, `src/engine/terrain.js` (only if `buildTerrainMesh` not done)

**Interfaces:**
- Consumes: Task 2 modules.
- Produces:
  - `renderer.js`: `createRenderer(canvas) → { renderer, scene, camera, composer, render(), resize(), camera }`. Renderer: antialias, `ACESFilmicToneMapping`, exposure 1.05, shadows PCFSoft, DPR `min(devicePixelRatio, 1.75)`. Composer: RenderPass + UnrealBloomPass(strength 0.42, radius 0.6, threshold 0.82); if composer creation throws, `composer = null` and `render()` calls `renderer.render`. Camera: `PerspectiveCamera(62, aspect, 0.1, 900)`.
  - `sky.js`: `createSky(scene, renderer) → { update(dt, playerPos), setMood(region, immediate=false), sun }`. Gradient sky dome (BackSide sphere shader: horizon → zenith, sun glow), sun disc sprite, 10 drifting translucent cloud planes at y≈90, `HemisphereLight`, `DirectionalLight` (warm white, castShadow, 2048 map, ortho shadow camera ±45 m following playerPos), fog (exp2 or linear 60→330) tinted from region `palette.fog`; `setMood` lerps fog/hemi tints over ~2.5 s.
  - `water.js`: `createWater(scene) → { mesh, update(t) }` — lake plane sized to cover `LAKE.radius + shore + 6` at `y = WATER_LEVEL` using `ShaderMaterial` (uniforms: time, shallowColor, deepColor, foam, sunDir): stylized ripples via layered `sin`/noise in the fragment, fresnel toward sky color, soft white foam near shore using a `shoreMask` (computed in JS per-vertex from `waterDepthAt` → varying), slight vertex bob.
  - `props.js`: `createProps(scene) → { update(dt, playerPos, regionId), colliders: [{x,z,r}], resolveCollisions(pos, radius) }`. Seeded scatter with `mulberry32`: trees (broadleaf 3 variants in Heartfield/Mirrormere/Ruinhollow edges), pines (Frostspine), dead twisted trees (Cinder Crag), rocks everywhere, crystal clusters (Frostspine, Stormreach; emissive), lava crack planes with emissive orange in Cinder Crag, ruin pillars + 3 arches in Ruinhollow, reeds around the lake. All `InstancedMesh` with per-instance color; excluded from water (`waterDepthAt > 0.1`), region centers, beacon clearings (4 m) and the start plateau. Grass tufts: one `InstancedMesh` (≤2500) re-scattered around the player when they move > 12 m (biome-colored, wind sway via `onBeforeCompile` or skip sway). `resolveCollisions` pushes `pos` out of colliders (used by player and enemies).
  - `particles.js`: `createParticles(scene) → { burst(pos, {color, count=14, speed=6, size=0.35, life=0.5, gravity=8, spread=1}), ring(pos, {color, radius=3, life=0.45, y=0.08}), slash(pos, yaw, {color, range=2.6, arc=1.6, life=0.18}), pillar(pos, {color, height=30, life=2.5}), beam(from, to, {color, life=0.2}), update(dt, camera) }`. Pool of 400 additive `Sprite`s (shared generated radial-gradient texture per color via tint) + pooled ring/slash meshes; zero allocations per frame.
  - `tests/shot.mjs`: `node tests/shot.mjs <url> <out.png> [waitMs]` — launches Playwright Chromium (`channel: 'chrome'`, headless, args `['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']`), 1440×900 viewport, collects console errors, waits, screenshots, prints errors, exits non-zero on page errors.

- [ ] **Step 1: Implement renderer, sky, water, props, particles; wire a temporary flyover in `main.js`** (camera at `(0, 26, 52)` looking at the Heartfield beacon with the lake in the distance; `__aetherwild` debug hook exposed).
- [ ] **Step 2: Browser check** — `npm run dev` in background, `node tests/shot.mjs http://localhost:5173 docs/screenshots/04-world.png 4000`: expect the landscape with grass hills, lake, snow peaks, trees, sky gradient, zero console errors; view the PNG and fix any obviously wrong visuals (black terrain, misplaced water, props in lake).
- [ ] **Step 3: `npm run build` + `npm test` → PASS; commit** — `feat: renderer, sky, water, terrain mesh, props, particle pool`

---

### Task 5: Creature model builder (all 11 species)

**Files:**
- Create: `src/game/creatureModel.js` (+ optional `creatureModel.test.js` for recipe coverage), extend `src/main.js` debug hook

**Interfaces:**
- Consumes: `SPECIES`, `ELEMENTS`, `math.js`.
- Produces: `buildCreatureModel(speciesId) → { group: THREE.Group, height: number, animate(t, anim) }` where `anim = { state:'idle'|'run'|'attack'|'skill'|'burst'|'cast'|'hit'|'faint'|'glide'|'climb'|'swim'|'float', speed: number, time: number, facing?: number }`. Group origin at ground contact; forward = −Z. Also `disposeCreatureModel(model)`. Materials are `MeshStandardMaterial` (`flatShading: true`, roughness ~0.6) cached per species color; emissive accents for element ornaments; eyes as dark glossy spheres with white glint so creatures read as friendly.

- [ ] **Step 1: Implement archetypes** (primitives only: spheres, capsules, cones, cylinders, boxes, lathe/tube for tails):
  - `beast` (Cindercub; Cinderox = larger, horns + ember antlers, dark red): round quadruped cub, large head, ear cones, flame-tip tail, ember chest tuft (emissive).
  - `sprite` (Mizzlet): floating droplet-jelly (teardrop lathe body, translucent-ish secondary color, fin ears, trailing ribbon tail, orbiting water ring, hover bob).
  - `fox` (Breezle): slim quadruped/biped fox with big ribbon tail and wind-swept ear tufts, teal scarf, leaps while running.
  - `jack` (Sparkit): rabbit-like spark creature, tall lightning-bolt ears (emissive tips), round body, zigzag tail, hops.
  - `puffin` (Chillop): round snowball bird, crystal crest (icosahedron spikes, emissive cyan), stubby wings, waddle; Glacierne = huge version, long crystal antlers, white-blue.
  - `golem` (Bouldrin; Runewarden = taller, gold rune inlays, floating shoulder stones): blocky torso/arms/legs from boxes/dodecahedrons, floating fists, moss shoulder.
  - `moth` (Glimmoth): floating moth, fuzzy body, 4 wide wing planes (double-sided, accent pattern), feathery antennae, glow trail.
  - `colossus` (Voltaroc): raptor/roc with spread wings, lightning crest, tail fan; hovers slightly.
  - `animate` drives per-archetype procedural motion: idle bob/breathe, run limb swing & body tilt, attack wind-up lunge, cast raise, hit squash, faint tip-over, glide arms/wings out, float hover. Use a per-frame `phase += dt * speed`-style accumulator passed via `t`.
- [ ] **Step 2: Preview hook** — `__aetherwild.previewRoster()` lines all 11 up on a flat test pad in front of the camera with names above; screenshot `docs/screenshots/05-roster.png`; inspect and refine proportions/colors until each species is recognizably distinct and cute (no overlapping geometry, feet on ground, consistent scale ~0.9–2.4 m).
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: procedural low-poly creature builder for 11 species`

---

### Task 6: Player controller — input, camera rig, traversal, stamina

**Files:**
- Create: `src/engine/input.js`, `src/game/traversal.js` (+ `traversal.test.js`), `src/game/player.js`
- Modify: `src/main.js` (replace flyover with player when mode `playing`; keep title orbit)

**Interfaces:**
- Consumes: `terrain.js`, `traversal.js`, `creatureModel.js`, `props.resolveCollisions`, `state.js`.
- Produces:
  - `input.js`: `createInput(canvas) → { keys, isDown(code), justPressed(code), consumePressed(code), mouse: {dx, dy, wheel}, justClicked(button), requestLock(), exitLock(), locked, onLockChange(cb), onLockLost(cb), endFrame() }` (pointer lock on canvas click; `Escape` handled by browser). Also `isDown('ShiftLeft')` etc.
  - `traversal.js` (pure): `canGlide({grounded, climbing, swimming, vy}) → boolean` (not grounded/climbing/swimming and `vy < 0`), `canClimb({grounded, slope, movingIntoSlope, stamina}) → boolean` (slope ≥ 0.66 i.e. ~>48° and stamina > 0), `shouldSwimRespawn({stamina, waterDepth}) → boolean` (stamina ≤ 0 && depth > 1.2), `STAMINA = { max:100, sprint:15, glide:12, climb:10, swim:8, dodge:25, regen:25, regenDelay:0.8 }`, `staminaTick(stamina, drainPerSec, dt, sinceUse) → { stamina, rejoined }`, `DODGE = { tapMax:0.25, duration:0.35, speed:14, iframes:0.25, cost:25 }`.
  - `player.js`: `createPlayer(ctx) → player` with `pos: Vector3`, `vel`, `yaw` (facing), `state` (`'ground'|'air'|'glide'|'climb'|'swim'|'dodge'`), `stamina`, `safePos`, `group`, `activeModel`, `activeCreature`, `cameraYaw`, `cameraPitch`, `staminaVisibleUntil`, `dodgeUntil`, `invulnUntil`, `attackLockUntil`, `update(dt)`, `setActiveCreature(creature)` (rebuilds model, plays swap FX), `teleport(x,z,y?)`, `isInvulnerable()`, `getAimDir() → Vector3`, `lockControl(seconds, kind)`, `getFocusPoint() → Vector3`, `onActivate()` callbacks. Movement: run 6.5 m/s (speed × creature speed / 6.5 × buffs), sprint 10 m/s, accel damp 12; jump 7.2 m/s, gravity 22; coyote 0.12 s; glide forward 9, sink 2.4, Space toggles while airborne & falling, closes on ground/climb/water/0 stamina, FOV +6; climb 3 m/s along slope, Space jumps off, 0 stamina slips; swim at surface 3.5 m/s in `waterDepth > 1.2`; Shift tap = dodge (direction input or facing) with i-frames, Shift hold = sprint; Shift release within 0.25 s triggers dodge (if stamina ≥ 25 and not already dodging). Camera: third-person orbit (`cameraYaw/Pitch` driven by locked mouse with sensitivity 0.0024, pitch clamp [−0.55, 1.15] rad), distance 6.5, shoulder offset 0.9, raycast-less terrain collision by sampling `heightAt` along the boom (keep camera ≥ terrain + 0.6), look at creature head (+1.2 m). Soft auto-follow only while not locked. `lastRegion` → on change call `ctx.onRegionChange(regionId)`. Footstep timing → `ctx.audio.playSfx('step')` every 0.32 s running / 0.26 sprinting. `lockControl(seconds, 'attack'|'cast')` slows movement to 30% and blocks new actions (used by combat).
- [ ] **Step 1: Write failing `traversal.test.js`**:
```js
import { canGlide, canClimb, shouldSwimRespawn, staminaTick, STAMINA, DODGE } from './traversal.js';
test('traversal rules', () => {
  expect(canGlide({ grounded: false, climbing: false, swimming: false, vy: -2 })).toBe(true);
  expect(canGlide({ grounded: true, climbing: false, swimming: false, vy: -2 })).toBe(false);
  expect(canGlide({ grounded: false, climbing: false, swimming: false, vy: 3 })).toBe(false);
  expect(canClimb({ grounded: true, slope: 0.7, movingIntoSlope: true, stamina: 5 })).toBe(true);
  expect(canClimb({ grounded: true, slope: 0.6, movingIntoSlope: true, stamina: 5 })).toBe(false);
  expect(canClimb({ grounded: true, slope: 0.9, movingIntoSlope: true, stamina: 0 })).toBe(false);
  expect(shouldSwimRespawn({ stamina: 0, waterDepth: 2 })).toBe(true); expect(shouldSwimRespawn({ stamina: 0, waterDepth: 0.5 })).toBe(false);
});
test('stamina drains, waits 0.8s, then regens 25/s; constants match spec', () => {
  expect(STAMINA).toMatchObject({ max: 100, sprint: 15, glide: 12, climb: 10, swim: 8, dodge: 25, regen: 25, regenDelay: 0.8 });
  expect(DODGE).toMatchObject({ tapMax: 0.25, duration: 0.35, iframes: 0.25, cost: 25 });
  let r = staminaTick(50, 15, 1, 0); expect(r.stamina).toBe(35);
  r = staminaTick(35, 0, 0.5, 0); expect(r.stamina).toBe(35);
  r = staminaTick(35, 0, 0.3, 0.5); expect(r.stamina).toBe(35);
  r = staminaTick(35, 0, 1.0, 0.9); expect(r.stamina).toBeCloseTo(40, 5); // 0.1s delay left, 0.9s*25 regen... clamp to 100
  r = staminaTick(99, 0, 1, 5); expect(r.stamina).toBe(100);
});
```
(Implement `staminaTick(stamina, drainPerSec, dt, sinceUse)`: if drain>0 → `max(0, stamina - drain*dt)`, returns `rejoined=false`; else if `dt <= max(0, regenDelay - sinceUse)` → unchanged; else add `regen * (dt - max(0, regenDelay - sinceUse))` clamped to 100 — the test line above uses `sinceUse=0.9` so the full 1.0 s regens; write the test accordingly: `expect(r.stamina).toBeCloseTo(60, 5)` for input 0.9, and a separate case for the delay.)
- [ ] **Step 2: Run → FAIL; implement `traversal.js` → PASS.**
- [ ] **Step 3: Implement `input.js` and `player.js`; wire into `main.js`** (start the game directly in `playing` with a Cindercub for this task only; Task 11 adds the title/starter flow).
- [ ] **Step 4: Browser check** — Playwright script (`tests/shot.mjs` with an `--eval` option or a temporary `tests/play-check.mjs`) that: waits, screenshots the third-person view; uses `page.keyboard.down('KeyW')` for 1 s and asserts via `__aetherwild.snapshot().player` that the player moved, stamina dropped while holding Shift, and after releasing W the player is grounded on `heightAt`. Review screenshot: model visible, camera behind, terrain framing right.
- [ ] **Step 5: `npm run build` + `npm test`; commit** — `feat: player controller with Genshin-style traversal and orbit camera`

---

### Task 7: Enemies — spawning, AI state machine, telegraph attacks

**Files:**
- Create: `src/game/enemy.js`, `src/game/projectiles.js` (telegraphs + projectiles + zones; runtime)

**Interfaces:**
- Consumes: `species.js`, `ENCOUNTERS`, `creatureModel.js`, `terrain.js`, `props.resolveCollisions`, `particles.js`, `input` not needed.
- Produces:
  - `projectiles.js`: `createProjectiles(ctx) → { update(dt), spawnEnemyProjectile({from:Vector3, dir:Vector3, speed, damage, element, radius=0.55, color, owner}), telegraphCircle({pos:Vector3, radius, duration, color, onDone}), telegraphLine({pos:Vector3, dir:Vector3, length, width, duration, color, onDone}), zone({pos:Vector3, radius, duration, tickEvery, damage, element, color, owner:'player', hit(e)}), clear(), activeCount }` (telegraphs draw additive ground rings/quads growing to full size; on completion call `onDone`; enemy projectiles are pooled glowing spheres with trails, home not at all, hit the player if within radius and `!player.isInvulnerable()`, then call `ctx.combat.hurtPlayer`). Note: `zone` for player effects takes `onTick(target)` callback provided by `playerCombat.js` instead of `hit` to keep ownership clear (`zone({pos, radius, duration, tickEvery, color, onTick})`).
  - `enemy.js`: `createEnemyManager(ctx) → { spawn(speciesId, {x, z, level, elite}), spawnRegion(regionId), list, update(dt), remove(enemy), resetLeashNear(pos, radius), nearest(pos, maxDist, filter), byId(id) }` and enemy record `{ id, speciesId, species, elite, name, level, maxHp, hp, atk, pos:Vector3, home:Vector3, yaw, radius, alive, model, state, stateUntil, aura:{element, until}|null, frozenUntil, fracturedUntil, staggeredUntil, enragedUntil, weakened, fleeing, spawnLevel, takeDamage(amount, opts), applyAura(element, duration), canAct(), isFrozen(t) }`.
  - Archetypes from species `role`/`elite`: normal melee/ranged (HP 120–220, ATK 12–20 per species), elites (HP 600–800, ATK 24, `elite: true`, radius ~1.6, gold name): `cinderox` charger (line telegraph 14 m dash, AoE stomp ring), `glacierne` caster (icicle volley 5 projectiles fan, whiteout circle), `voltaroc` ranged dive + cage (telegraph circles under player), `runewarden` tank (slow heavy slam circles, shields itself +30% for 5 s at half HP).
  - AI FSM: `idle` (wander ≤6 m of home; face player when near) → `alert` (0.35 s) on player within 14 m (or damaged) → `chase` (move toward player, stop at attack range; leash >45 m → evict back to home and heal) → `windup` (telegraph; 0.55–0.8 s) → `attack` (resolve melee arc / projectile / dash) → `recover` → `chase`. `weakened` → `flee` (move away from player at 0.8 × speed, only quick attacks, reduced attack damage ×0.6). Frozen: skip FSM until `frozenUntil`. Staggered: can't act 1 s. Enraged: ATK ×1.15. Dead: play faint anim, drop aura, respawn after 45 s (elites 180 s) at home with full HP (only when player > 30 m away or timer elapsed). Movement respects terrain height, `props.resolveCollisions`, and stays inside `PLAY_RADIUS`; no walking into deep water (`waterDepthAt > 0.8` avoided by steering back to home).
- [ ] **Step 1: Implement `projectiles.js` and `enemy.js`; `spawnRegion` at journey start; make enemies call `ctx.combat.hurtPlayer(...)` (Task 8 provides it; until then stub with a no-op guard `ctx.combat?.hurtPlayer`).**
- [ ] **Step 2: Browser check** — debug hook `__aetherwild.spawn('sparkit', {x, z, hpPct})`; walk near a Sparkit, screenshot the nameplate-less 3D enemy + idle/run animation; verify via hook that state leaves `idle` when player is within 14 m and that `hp` drops when `dealDamage` is invoked. View screenshot.
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: enemies with AI state machine, telegraphs, projectiles, zones`

---

### Task 8: Combat — funnel, player attacks/skills/bursts, reactions runtime

**Files:**
- Create: `src/game/combat.js`, `src/game/combatRules.js` (+ `combatRules.test.js`), `src/game/playerCombat.js`, `src/game/skills.js`
- Modify: `src/main.js` (wire combat + playerCombat; inputs LMB/E/Q/1-3), `src/engine/particles.js` (fill any FX helpers needed)

**Interfaces:**
- Consumes: `reactions.js`, `enemy.js`, `projectiles.js`, `player.js`, `capture`-independent.
- Produces:
  - `combatRules.js` (pure): `ENERGY = { normal:1, skill:2, hitTaken:3, reaction:4, mote:10, burst:0 }`, `energyFor(kind) → number`, `finalDamage(base, { reactionMult=1, vuln=0, frozenBonus=0 }) → number` (`base * reactionMult * (1+vuln) * (1+frozenBonus)`), `castLock(kind) → number` (normal recovery 0.18, skill 0.25, burst 0.5), `BURST_ENERGY_RULE`. Tests: energy table values; `finalDamage(100, {reactionMult:2.6})===260`; `finalDamage(100,{vuln:0.25})===125`; `finalDamage(100,{reactionMult:1.2,vuln:0.25,frozenBonus:0.2})===180`; normal swing energy is 1 regardless of number of targets hit (helper `swingEnergy(hits)` returns `hits>0 ? ENERGY.normal : 0`).
  - `combat.js`: `createCombat(ctx) → combat` with:
    - `playerHit(enemy, { mult=1, flat=0, element, direct=true, energyKind='normal', energyGranted=false, knockback=0, stagger=0, canReact=true, from }) → { damage, reaction, died }`. Flow: if enemy dead → `{damage:0}`. `base = active.atk * mult + flat`; modifiers from `enemy.fracturedUntil` (vuln 0.25), `enemy.frozenUntil` (frozenBonus 0.2), freeze immunity for elites already encoded in freeze durations. If `direct && canReact`: existing live aura & different element → `resolveReaction(aura.element, element)` (increment `state.stats.reactions`, emit `reaction` event with `{id, name, pos, color}` for callout, `audio.playSfx('reaction')`, `particles.ring/burst`), apply effects (`bind` → `enemy.frozenUntil = now + (elite ? 1.2 : 2.5)`; `fracture` → `fracturedUntil = now + 6` and refresh `enemy.aura`; `crystal` → `grantShield(active, 0.15, 8)`; `spread` → set aura of `spreadElement` on enemies within 6 m of enemy (no reactions), ring FX; `arc` → `splashDamage` 3 nearest others within 8 m at 0.6 × damage (no aura/react, colored callout not repeated); `blast`/`scald` → `splashDamage` within 5 m / 3 m at 50% damage excluding primary; `blast` → knockback 6; `shatter` → shard burst FX). Set `enemy.aura = reaction.consume ? null : { element: reaction.keepAuraElement, until: now + AURA_DURATION }`, or if no reaction & direct → `enemy.applyAura(element, AURA_DURATION)`. Final damage via `finalDamage`. `enemy.takeDamage(total, { element, from, knockback, stagger })`. Hit FX: element-colored burst, hitstop (`ctx.hitstop(0.04)` or 0.07 on reaction), camera shake scaled, damage number via `ctx.labels.number(pos, total, {element, big: !!reaction})`. Energy: `if (energyKind && !energyGranted) addEnergy(active, energyFor(energyKind))`; reaction adds `energyFor('reaction')` once. `state.stats` updates; emits `damage`.

      Wait — energy per landing action: caller (playerCombat/skills/projectiles) tracks "first hit of this swing/cast" and passes `energyKind` only when the hit should award (e.g. first target hit for melee AoE, first hit per projectile volley cast via a token object `{ granted:false }`). Contract: `energyKind` is passed as an object `grant: { kind:'normal'|'skill', used:false }` or null; `playerHit` sets `grant.used = true` after awarding once. `combat.grantEnergy(creature, amount)`.
    - `splashDamage(pos, radius, amount, element, { exclude, color, from })` → damages each living enemy within radius (no aura, no reaction, `enemy.takeDamage(amount, {element, splash:true, from})`), small colored number + FX.
    - `zoneTick(enemy, amount, element)` → direct `takeDamage` with no aura/react, colored number (used by zone `onTick`).
    - `hurtPlayer(amount, { element, fromPos, knockback=0 })` → if `player.isInvulnerable()` return false; apply `amount * (1 - 0.4)`? — the 40% reduction is already baked into enemy ATK/damage numbers in `enemy.js`; `active = player.activeCreature`; shield absorbs first (`active.shield.amount`), remainder to `hp`; emit `damage` (player flag), red vignette flash via `ctx.hud?.hurtFlash()`, audio 'hurt', camera shake, `addEnergy(active, ENERGY.hitTaken)` once per hit; if `hp <= 0` → faint flow: `active.alive=false, hp=0`, `playerCombat.onFaint()` auto-swaps to next alive creature (0.7 s swap lock), if none → `ctx.onPartyWiped()` → mode `revive`. Short 0.4 s invulnerability after being hit (`player.invulnUntil = now + 0.4`).
    - `healActive(amount)`, `healParty(amount)`, `addEnergy(creature, amount)` (clamped to `maxEnergy`, emits `energyChanged`), `grantShield(creature, pct, duration)`, `ties`.
  - `playerCombat.js`: `createPlayerCombat(ctx) → pc` with `update(dt)`, `tryAttack()`, `trySkill()`, `tryBurst()`, `trySwap(index)` (uses `setActiveIndex`; 0.5 s swap cooldown; plays swap FX; `player.setActiveCreature`; dead/current rejected), `onFaint()`, `cooldowns` (`Map uid → { skillUntil, comboStep, comboUntil, nextAttackAt, burstUntil, castUntil }`). Attack: LMB → if in menu/locked → ignore; combo step 0..2 with 0.32 s window, each hit → if `species.attack.kind === 'melee'`: `combat.playerHit` on nearest living enemy in range × camera aim arc (soft lock: nearest within 8 m & 60° cone for targeting; melee AoE within `attack.range` arc 1.5 rad of aim, using the facing/lunge toward target), slash FX + audio 'attack'/'hit'; ranged: `projectiles.spawnPlayerProjectile({ from, dir (homing to soft target), speed, radius, element, onHit(enemy) → combat.playerHit(enemy, {mult, element, grant: {kind:'normal', used:false}}) })`. After step 2, 0.45 s recovery unless moving. `trySkill`: if cooldown ready and not locked → set cooldown (`skill.cooldown`), lock `castLock('skill')`, call `skills.executeSkill(ctx, species.skill.id, pc)`; `tryBurst`: if `energy >= maxEnergy` → consume all energy, lock `castLock('burst')`, 0.35 s burst cinematic-free window (slow-mo not needed), call `skills.executeBurst(...)`; emits `burstUsed`.
  - `skills.js`: `executeSkill(ctx, id, pc)` and `executeBurst(ctx, id, pc)` — one switch with a handler per kit id. All direct-damage parts go through `combat.playerHit(..., { grant: { kind:'skill'|'burst', used:false } })`; each cast uses ONE shared grant object across all its hits. Persistent zones (pyreRoar fire ground 4 s radius 3.5 at 35% ATK per 0.5 s tick; cyclone vortex 4 s radius 5 pulling enemies within 7 m toward center at 2.5 m/s + 26% ATK per 0.5 s; blizzard slow 40% 4 s + 30% ATK per 0.5 s) call `combat.zoneTick`. Numbers: skill mults 1.8–3.0 and burst mults 2.6–3.6 per spec §7.4; Mizzlet soothingSpring heals active+party 20% & splash 1.8; breezle updraft launches `player.vel.y = 9.5` + ring 2.0; tailwind party speedBuff 8 s ×1.25 + 1.5 pulse; stoneSkin shield 25% 8 s; bouldrin quake stuns 2 s (`staggeredUntil`); elites' kits for captured use are simplified versions: cinderox `magmaStomp` (2.4 AoE ring), `eruption` (3.2 AoE ×2 waves), glacierne `icicleVolley` (5 shards 0.7 each), `whiteout` (2.8 AoE slow+freeze 1 s), voltaroc `stormDive` (dash AoE 2.6), `thunderCage` (3.0 chain to 4), runewarden `bulwark` (shield 25% + pulse 1.8), `judgmentPillars` (3.4 AoE 3 pillars).
  - `hitstop(seconds)` on ctx, camera shake on ctx, `labels.number(...)` on ctx (Task 10 provides real impl; Task 8 may stub no-op via optional chaining).
- [ ] **Step 1: Write `combatRules.test.js` → FAIL; implement `combatRules.js` → PASS.**
- [ ] **Step 2: Implement `combat.js`, `playerCombat.js`, `skills.js`; wire input in `main.js` (LMB attack, E skill, Q burst, 1/2/3 swap) and enemy `hurtPlayer` wiring.**
- [ ] **Step 3: Browser check (debug-driven)** — `__aetherwild.spawn('chillop', {x,z,hpPct:100})` in front of a Cindercub; via `__aetherwild.debugHit('ember')` (calls `combat.playerHit` with a synthetic skill grant) then `debugHit('ember')` again after setting aura to `'frost'` → expect reaction `shatter` and damage ≈ 2.6×; a Sparkit aura `'tide'` + `'volt'` hit → `'arc'`; screenshots of reaction burst + bloom. No console errors.
- [ ] **Step 4: `npm run build` + `npm test`; commit** — `feat: real-time combat, skills, bursts, elemental reactions`

---

### Task 9: Capture runtime and world objects (beacons, chests, motes, travel)

**Files:**
- Create: `src/game/captureSystem.js`, `src/game/worldObjects.js`

**Interfaces:**
- Consumes: `capture.js`, `state.js`, `terrain.js`, `particles.js`, `player.js`, `enemy.js`.
- Produces:
  - `captureSystem.js`: `createCaptureSystem(ctx) → { update(dt), canThrow() → { ok, reason? }, tryCapture() → boolean, getPrompt() → string|null, orbInFlight }`. Rules: `tryCapture` picks target via `pickCaptureTarget(player.pos, flatten(player.getAimDir()), enemies.list)`; if `orbInFlight` → return false (no double-throw); if no target → emit toast hint ("Weaken a wild creature first") and return false; otherwise mark enemy `captureTarget`, spawn orb mesh (glowing sphere + trail, arc from player to enemy over 0.6 s), `state.stats.orbsThrown`? (unused), `orbInFlight = true`. On arrival: `roll = Math.random() < captureChance(enemy.hp, enemy.maxHp, enemy.elite)`; success → swirl FX, absorb, `remove(enemy)`, creature = `createCreature(enemy.speciesId, Math.max(1, enemy.level - 1))`, `where = addCapturedCreature(state, creature)`, `state.stats.captures++`, emit `capture` (`{ creature, where }`), banner + jingle, `audio.playSfx('capture')`; fail → orb bounces off with shatter FX, enemy hp = min(maxHp, hp + 0.1*maxHp), `enragedUntil = now + 8`, toast "It broke free!", `audio.playSfx('orbFail')`. Debug: `captureSystem.forceRoll = null | true | false` for deterministic smoke tests.
  - `worldObjects.js`: `createWorldObjects(ctx) → { update(dt), getInteraction() → { type:'beacon'|'chest', id, label, pos, run() } | null, awakenBeacon(id), restAt(id), travelTo(id), chests, motes, beacons, clearInteraction() }`. Beacons at `REGIONS[i].beacon` (positioned on terrain; if under water near the lake, offset to nearest dry shore point at build time): stone obelisk + floating element ring + base runes; awakened → ring spins faster, emissive element color, light pillar (additive cylinder `pillar` FX persistent), PointLight. Heartfield starts awake. `awakenBeacon`: set state flag, `healParty`+ revive, `state.shards += 3` (emit `shardsChanged`), banner "Beacon of <Region> awakened", `audio.playSfx('beacon')`, set `state.respawn = {x,z}` to this beacon; debug bypass allowed. Chests: 18 deterministic positions (3 per region, ≥12 m from region center, on dry land, seeded by region index), wooden (1) / ornate (elites' regions) chest model from boxes + gold bands + glow; opened → lid flips, shards 2–4 (`2 + (seed % 3)`), audio 'chest', toast, emit `chestOpened`. Motes: 42 deterministic drifting glowing motes (7 per region) at 1.4–2.2 m above ground, bobbing; within 1.8 m → collected (state.motes[id] = true), `combat.addEnergy(active, ENERGY.mote)`, small SFX. `getInteraction()` returns the nearest beacon (within 3.2 m) or chest (within 2.4 m, unopened); beacons: unopened → label `Awaken Beacon`, opened → `Rest at Beacon` (calls `onOpenTravel(beaconId)` → main sets mode `travel`); resting heals party. `travelTo(id)` teleports player to beacon pos + 2 m in front, heals, sets `state.respawn`.
- [ ] **Step 1: Implement `captureSystem.js` and `worldObjects.js`; wire F interaction and capture in `main.js` (F → `worldObjects.getInteraction()?.run()` else `captureSystem.tryCapture()`).**
- [ ] **Step 2: Browser check via debug hooks** — `__aetherwild.spawn('sparkit', {x,z,hpPct:20})`, set `captureSystem.forceRoll = true`, call `tryCapture()` twice in the same frame → only one orb; advance 1 s → `snapshot().party.length === 2`; second capture with full party → goes to `stable`; repeat with `forceRoll=false` → enemy hp up 10%, `enragedUntil` set. Teleport to Frostspine beacon, `getInteraction()` → label "Awaken Beacon", `run()` → shards +3, `beacons.frostspine === true`. Screenshots: beacon with light pillar, chest.
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: capture system, beacons, chests, motes, travel`

---

### Task 10: UI foundation — icons, HUD, world labels, minimap

**Files:**
- Create: `src/ui/dom.js`, `src/ui/icons.js`, `src/ui/hud.js`, `src/ui/worldLabels.js`, `src/game/minimap.js`, `src/styles/base.css` (tokens/fonts), `src/styles/hud.css`
- Modify: `src/main.js` (create HUD/labels/minimap; call `hud.update(dt)` + `labels.update(dt)` each frame)

**Interfaces:**
- Consumes: store events (`change`, `modeChanged`, `shardsChanged`, `partyChanged`, `energyChanged`, `toast`, `banner`, `reaction`, `capture`, `chestOpened`, `beaconAwakened`, `regionChanged`, `playerDamaged`), `ELEMENTS`, `icons.js`.
- Produces:
  - `dom.js`: `el(tag, attrs, ...children) → HTMLElement` (supports `class`, `style` object, `dataset`, `on*` handlers, html children), `clear(node)`, `setText(node, text)` (no-op when unchanged).
  - `icons.js`: `svgIcon(name, size=24) → string` with an internal path map: elements (`flame, droplet, snowflake, bolt, swirl, diamond`), UI (`heart, shield, sword, orb, map, key, star, close, check`), skill glyphs (one per kit id, simple original line glyphs), burst glyphs. `elementIcon(element, size)`.
  - `worldLabels.js`: `createWorldLabels(container, ctx) → { number(worldPos, amount, {element, big, text, color}), nameplate(enemy) → handle{update(html-ish state)|remove()}, marker(worldPos) → handle, callout(pos, text, color), update(dt), clearAll() }` — DOM pooled nodes positioned by projecting `Vector3` through the camera (`(x/w*0.5+0.5)*W`); hidden if behind camera; damage numbers fade/rise 0.8 s, callouts 1.1 s (large Cinzel italic text with element/reaction gradient), nameplates show name + level + HP bar (+ element pip; gold frame and "Elite" tag for elites; gold pulsing orb prompt "F" when weakened). Pool sizes: numbers 24, callouts 6, nameplates 24.
  - `hud.js`: `createHud(ctx) → { update(dt), setVisible(bool), banner(title, subtitle?, opts), toast(text, opts), regionCard(region), hurtFlash(), refresh() }`. DOM structure per spec §7.11: top-left minimap (`<canvas>` 168×168 from `minimap.js`) + region label; right-middle party list (3 cards: key cap 1/2/3, element ring/pip, name, HP bar, low-HP red pulse, burst-ready glow when energy full, active widened with gold bracket, fainted greyed); bottom-centre active HP bar with name + Lv + shield overlay segment and numeric HP; bottom-right skill button (E, radial cooldown overlay via conic-gradient, hover/cooldown seconds) + burst button (Q, conic energy ring, ready pulse) + "LMB Attack" hint; centre-right stamina arc (SVG circle arc, opacity by `player.staminaVisibleUntil`); prompt pill above HP bar ("F · Open Chest" etc.); toast stack top-centre. Subscribe to store events; per-frame sync of values with change checks.
  - `minimap.js`: `createMinimap(canvas, ctx) → { draw() }` — pre-render 160×160 terrain map once (region palette, lake blue, playable disc), draw at 12 Hz; rotate? No — fixed north-up; overlays: beacon icons (element color, awake bright / asleep grey), chests within 40 m (small gold dots if unopened), enemies (red dots; weakened gold pulsing), player arrow (rotated by camera yaw), circular clip, thin gold ring + N tick.
  - `base.css`: `@import '@fontsource/cinzel/600.css'` etc. in JS instead (Vite resolves), CSS variables `--el-ember: #ff6b35` … injected from `ELEMENTS` in `main.js` on `:root`; font stacks `--font-display: 'Cinzel', serif`, `--font-body: 'Outfit', sans-serif`; reset; `#game` full-viewport canvas; `#ui` overlay `pointer-events:none` with interactive children `pointer-events:auto`.
- [ ] **Step 1: Implement `dom.js`, `icons.js`, `minimap.js`, `worldLabels.js`, `hud.js` and both CSS files; wire into `main.js`.**
- [ ] **Step 2: Browser check** — start a run via debug hook, screenshot `docs/screenshots/10-hud.png`; inspect at 1440×900: HUD legible, nothing overlapping, party list, minimap, HP/energy/skill/burst/stamina visible, enemy nameplates and damage numbers when hitting. Fix until it looks like a deliberate Genshin-flavored HUD.
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: Genshin-style HUD, world labels, icon set, minimap`

---

### Task 11: Screens and flow — title, starter select, party menu, pause, revive, travel

**Files:**
- Create: `src/ui/screens.js`, `src/styles/screens.css`
- Modify: `src/main.js` (boot flow, mode handling, pointer-lock wiring, Tab/Esc/F, pause on lock loss, title orbit camera)

**Interfaces:**
- Consumes: `dom.js`, `icons.js`, `state.js` (`setMode`, `setActiveIndex`, `reviveParty`), `creature.js` (`levelUpCreature`, `levelCost`, `creatureStats`, `MAX_LEVEL`), `worldObjects.js` (`travelTo`, `restAt`), `ELEMENTS`, `SPECIES`.
- Produces: `createScreens(ctx) → { syncMode(mode), showBanner?..., openTravel(beaconId), closeTravel(), refresh() }` rendering into `#ui` overlays with `data-screen` attributes (`title`, `starter`, `party`, `pause`, `revive`, `travel`), hidden unless active. `title` shows the live world (orbit camera around Heartfield beacon, slow dolly); `starter` shows three vertical cards (Cindercub/Tide... names, element header + icon, role tag, lore line, stat bars HP/ATK/Speed normalized across starters, Skill + Burst name + description, "Choose" button → `ctx.startJourney(speciesId)`; hover lifts + element glow). `party` (Tab, pauses): left three party cards (stats, HP, energy, skill/burst, "Set Active" calls `setActiveIndex`, "Level Up" shows `levelCost(level)` shards, disabled when unaffordable/capped, calls `levelUpCreature(store.get(), c)` then refresh + toast + 'levelUp' sfx); right Stable grid (empty state text "No companions yet — weaken a wild creature and throw an orb"), selecting a stable creature enables "Add to Party": if party < 3 push+remove from stable, else replaces the selected party slot (old one to stable; if it was active, active index moves to the new creature). Close with Tab/Esc/button → mode `playing` + re-lock. `pause` (Esc/pointer-lock loss while `playing`): Resume, Controls list (two-column key caps from spec §7.6/7.8), Mute toggle, Return to Title (confirm-free; resets state to initial and mode `title`). `revive`: dark overlay "Your bond falters…", button "Revive at last Beacon" → `reviveParty`, teleport to `state.respawn` (defaults to Heartfield beacon), mode `playing` + lock. `travel` modal: list of awakened beacons with element icon + region name + "Travel" button; Cancel.
- Pointer-lock policy in `main.js`: clicking the canvas while `mode === 'playing'` requests lock; `onLockLost` → if `mode === 'playing'` and not suppressed (set `suppressLockPause = true` before programmatic exit for Tab/travel/revive/title), `setMode(store, 'pause')`. Tab toggles party menu only in `playing`/`partyMenu`; all transitions go through `setMode`.
- [ ] **Step 1: Implement `screens.js` + CSS + `main.js` flow.**
- [ ] **Step 2: Browser check** — screenshots of title, starter select (1440×900), party menu with 3 party + 2 stable creatures and some shards, pause, travel modal, revive; click-through each path with Playwright (Begin Journey → pick Mizzlet → playing; Tab → menu → Esc; etc.) and assert modes via hooks. Fix visual issues until every screen matches the design language (glass panels, gold hairlines, Cinzel headers, element accents, hover states).
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: title, starter select, party menu, pause, travel, revive screens`

---

### Task 12: Audio — generative region music and synthesized SFX

**Files:**
- Create: `src/engine/audio.js`
- Modify: `src/main.js`, call sites in `player.js`, `playerCombat.js`, `combat.js`, `captureSystem.js`, `worldObjects.js`, `screens.js` (all via `ctx.audio.playSfx(name, opts)`)

**Interfaces:**
- Consumes: `REGION_BY_ID[id].music` (`{ root, mode, tempo }`).
- Produces: `createAudio() → { unlock(), setRegion(regionId), setMuted(bool), toggleMute() → boolean, playSfx(name, opts), update(dt), muted }`. `unlock()` creates/resumes `AudioContext` on first user gesture (Start button). Music: master → compressor → gain (0.22); pad layer (3 detuned saw/triangle oscillators through lowpass 900 Hz, slow attack 1.8 s) on a 4-chord loop built from `music.root` + mode intervals; pluck layer (triangle+sine with 1.4 s decay, pentatonic subset, random sparse timing seeded per region); region change crossfades over 2 s and shifts root/timbre (Frostspine bell-like higher, Cinder Crag low + noise rumble, Stormreach 3/4 pulse, Ruinhollow slow, Mirrormere flowing arps, Heartfield warm). SFX names: `attack, hit, skill, burst, reaction, freeze, shield, heal, jump, land, dodge, glideOpen, glideClose, step, hurt, faint, swap, orbThrow, orbWobble, capture, orbFail, chest, mote, beacon, levelUp, uiHover, uiClick, banner`. Each is a small synth recipe (osc type, pitch envelope, filtered noise burst, duration) — implement compact table-driven. All calls safe when context is locked/absent (no-op).
- [ ] **Step 1: Implement `audio.js`, wire call sites and title/party buttons hover+click sounds.**
- [ ] **Step 2: Verify** — headless with autoplay locked must produce zero errors (`tests/shot.mjs` console clean); in headed Chrome manually confirm audio plays after Begin Journey (note in commit message what was heard); `__aetherwild.audio.toggleMute()` works and `M` key toggles.
- [ ] **Step 3: `npm run build` + `npm test`; commit** — `feat: synthesized generative music and SFX`

---

### Task 13: Integration, balance pass, Playwright smoke test

**Files:**
- Create: `tests/smoke.mjs`; Modify: `src/main.js` (debug hooks), tuning values in data files; `README.md` (controls + scripts)

**Interfaces:**
- Consumes: everything; debug object `window.__aetherwild` with: `snapshot()` → `{ mode, region, party:[{speciesId, level, hp, maxHp, energy, alive}], stable, shards, activeIndex, beacons, player:{x,y,z,state,stamina,grounded}, enemies:[{id, speciesId, hp, maxHp, state, aura, weakened, alive}], orbInFlight, captureCount }`; `start(speciesId)`, `toTitle()`, `setMode(mode)`, `teleport(x,z)`, `teleportToBeacon(regionId)`, `spawn(speciesId, {x,z,level,hpPct,elite,aura}) → id`, `clearEnemies()`, `debugHit(enemyId, element, mult=1)`, `weaken(enemyId)`, `tryCapture()`, `forceRoll(v)`, `grantShards(n)`, `stepSeconds(seconds)` (advances gameplay deterministically by calling the update loop N times with fixed dt 1/60 — real-time independent), `ui()` helpers to click real DOM buttons.
- Produces: `npm run smoke` (starts `vite preview` or expects `http://localhost:4173` running; script boots its own preview on port 4173 if `BASE_URL` not set, uses Playwright chromium `channel:'chrome'`, args for SwiftShader WebGL, 1440×900).

- [ ] **Step 1: Write `tests/smoke.mjs` covering, in order:**
  1. Boot: title screen visible, no console errors, no page errors.
  2. Click "Begin Journey" → starter cards visible; click Mizzlet's "Choose" → mode `playing`, party[0] = mizzlet, region heartfield, HUD visible.
  3. Movement/traversal via keyboard: hold W+Shift 0.8 s → player x/z changed and stamina < 100; release; `stepSeconds(1.5)` → stamina regenerating. `teleport(LAKE.x, LAKE.z)` → wait → player state `swim`; set stamina 0 via hook or wait until drained → player respawns at last safe ground within 3 s.
  4. Border clamp: `teleport(168, 0)`, hold W facing outward... simpler hook: call `teleport(400, 0)` → position clamped within `PLAY_RADIUS+0.5`.
  5. Reactions: `clearEnemies(); spawn('chillop', {x: player.x, z: player.z - 4, hpPct: 100, aura: 'frost'})`; `debugHit(id, 'ember', 1.5)` → snapshot enemy aura cleared, `stats.reactions` incremented, alive, hp dropped by ≈ 2.6×; then `spawn('sparkit', {..., aura:'tide'})`, `debugHit(id,'volt')` → arc; `spawn('sparkit',{aura:'tide'})`, `debugHit(id,'frost')` → bind (frozen); verify `reactions` count ≥ 4 and no errors. Also verify a `zoneTick` doesn't apply aura: enemy with no aura → zone tick → aura still null.
  6. Capture double-throw guard: `spawn('sparkit', {x: player.x+2, z: player.z-4, hpPct: 20})`; `forceRoll(true)`; `tryCapture()` called twice synchronously → second returns false; `stepSeconds(1.2)` → party.length === 2 (or stable if full), mode still `playing`.
  7. Party full: spawn+capture two more → third goes to stable.
  8. Party menu: press Tab → mode `partyMenu` (screenshot); click first creature's "Level Up" after `grantShards(10)` → level 2, shards reduced by 2; click "Set Active" on slot 2 → activeIndex 2; press Tab → mode `playing`.
  9. Beacon: `teleportToBeacon('cindercrag')`; wait; press F → beacon awake, shards +3, party HP full; press F again → travel modal visible; click Heartfield → mode `playing`, player near Heartfield beacon.
  10. Pause/lock: dispatch Escape or call `ui().loseLock()` (hook that calls the same handler as `onLockLost`) → mode `pause`, game frozen (player position unchanged after 0.5 s real time), click Resume → mode `playing`. Also verify Tab while paused does nothing.
  11. Revive: hook `wipeParty()` → mode `revive`; click "Revive at last Beacon" → mode `playing`, all party alive at full HP.
  12. Reload → fresh state (no persistence), no errors. Save screenshots of key steps to `docs/screenshots/smoke-*.png`.
- [ ] **Step 2: Run smoke; fix issues until it passes cleanly.** Balance pass: play ~2 minutes via scripted key presses (walk to Sparkits, attack with LMB, cast E/Q) — confirm damage numbers/kill times feel reasonable (normal wild dies in ~6–10 hits, player survives a 3v1), adjust ATK/HP tables if trivial or brutal.
- [ ] **Step 3: `npm run build`, `npm test`, `npm run smoke` → PASS; commit** — `test: end-to-end smoke, balance pass, README`

---

### Task 14: Final polish, visual QA, docs

**Files:**
- Create: `docs/screenshots/*.png`, `README.md` (if not done); Modify: anything the visual review flags.

**Interfaces:**
- Consumes: everything.
- Produces: final, verified build.

- [ ] **Step 1: Visual QA sweep** — capture 1440×900 screenshots: title, starter select, HUD exploring Heartfield, gliding over Mirrormere, combat with a reaction callout + damage numbers, Frostspine vista, party menu, travel modal, revive. Review each against the spec's anti-goals (flat world, cosmetic elements, default-looking UI); fix the top issues found (lighting, fog, props density, HUD spacing, bloom level).
- [ ] **Step 2: Performance check** — log `renderer.info.render` (calls/triangles) via hook; confirm draw calls < 160, triangles < 350k; sample average frame time over 5 s in `playing` and record it in README.
- [ ] **Step 3: Full verification** — `npm run build` ✓, `npm test` ✓, `npm run smoke` ✓, no console errors in any screenshot run.
- [ ] **Step 4: Commit** — `docs: screenshots, README, final polish`

---

## Self-review notes (done while writing)

- Spec §7.1–7.13 coverage: identity (Task 11 title), elements/reactions (Tasks 2, 8), species/encounters (Task 3), world/regions (Tasks 2, 4), traversal (Task 6), beacons/chests/motes/minimap/discovery (Tasks 9, 10), combat/catching/party (Tasks 8, 9, 11), UI (Tasks 10, 11), audio (Task 12), verification (Tasks 13, 14). World-space labels and enemy telegraphs are owned by Tasks 10 and 7.
- Review Focus items map to: (1) smoke step 10 + `state.test.js`; (2) `capture.test.js` + smoke step 6; (3) `state.test.js` + smoke steps 7–8; (4) `terrain.test.js`/`traversal.test.js` + smoke steps 3–4; (5) `math.test.js` (`maxFrameDelta`) + `staminaTick` tests + `stepSeconds` using fixed dt.
- Names used consistently: `playerHit(enemy, opts)`, `grant: { kind, used }`, `hurtPlayer(amount, opts)`, `zoneTick`, `grantEnergy`, `setActiveIndex`, `addCapturedCreature`, `levelUpCreature`, `pickCaptureTarget`, `captureChance`, `isWeakened`, `setMode`, `resolveReaction`, `buildCreatureModel(speciesId)`, `createWorldObjects(ctx)`, `createCaptureSystem(ctx)`, `createHud(ctx)`, `createWorldLabels(container, ctx)`, `createScreens(ctx)`.
