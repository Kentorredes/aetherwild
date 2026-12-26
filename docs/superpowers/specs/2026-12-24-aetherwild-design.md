# Aetherwild — Design Document

Date: 2026-12-24
Status: Draft for approval

## 1. Intent and why

Build an original creature-collecting action game that plays like Genshin Impact in the browser: a seamless 3D open world you run, glide and climb across freely, where wild creatures roam, you fight *as* your collected creatures in real time, their elements react with each other, and weakened wilds are captured by throwing an orb mid-fight.

The user picked **Approach A** (full third-person open world over a smaller fixed-camera arena) and named the two pillars they care about: **exploration/traversal** and **real-time elemental combat**. The gacha/quest/stamina-resin wrapper was explicitly not chosen and is out of scope.

All creatures, element names, reaction names, world names and UI are original. No Pokémon or Genshin Impact names, models, art or audio are used.

## 2. Goals

- Walk out of a starter choice into a continuous, good-looking stylized landscape with six readable regions, each tied to an element.
- Traversal that feels Genshin-like: sprint, jump, glide, auto-climb, swim, dodge — all governed by one stamina wheel.
- Real-time combat: you control the active creature directly (combo attack, elemental skill, burst, dodge), swap between three party members, and trigger visible elemental reactions by combining elements.
- Capture loop: weaken a wild creature → throw orb → chance-based capture → joins party or stable → can be swapped in and leveled.
- A cohesive, polished Genshin-flavored HUD and set of screens (title, starter select, HUD, party menu, pause, death/revive, discovery banners).
- Runs at 60 fps in a desktop browser, builds with `npm run build`, verified in a real browser.

## 3. Non-goals

- No gacha, wishes, quest log, NPC dialogue, shops, multiplayer, mobile/touch controls, or save/load across sessions (session lives in memory; a reload starts fresh). *Amended 2026-12-25:* touch controls and online play were added in a follow-up — the game is public at <https://kentorredes.github.io/aetherwild/> and fully playable on a phone in landscape; see `docs/superpowers/specs/2026-12-25-aetherwild-mobile-touch-design.md`.
- No external 3D models, textures, fonts-as-files-from-CDN, or audio files. Everything is procedural: Three.js geometry, canvas/generated textures, bundled web fonts, WebAudio synthesis.
- No hand-sculpted anime art. Creatures are stylized low-poly models assembled by a parameterized builder.
- No procedural infinite world — one hand-tuned landscape with seeded noise.

## 4. Anti-goals (would count as failure)

- A flat empty plane with a capsule and a health bar.
- Combat where elements are cosmetic and don't change how a fight plays out.
- Screens that look like default HTML; inconsistent element colors or fonts.
- Copying Pokémon/Genshin names or assets.

## 5. Constraints

- Workspace: `D:\AI Agent Files\GameDev` (empty, not a git repo). Stack per workspace rules: **Vite + vanilla JS (ES modules) + Three.js**. No React.
- Target: desktop Chromium/Firefox, keyboard + mouse, 16:9 and wider.
- Screen-space UI is DOM/CSS on top of a full-viewport WebGL canvas.

## 6. Approaches considered

- **A. Real third-person open world** (chosen): one seamless heightmap world, third-person orbit camera, traversal + real-time action combat + capture. Cost: procedural models look stylized low-poly; largest build.
- **B. Stylized open arena**: same combat in a small fixed-feel valley, no climb/glide. Faster but clearly less Genshin; rejected by user.
- **C. Asset-heavy (imported/downloaded models and textures)**: better-looking creatures but needs network, licensing care, and art pipeline; rejected because the project must be self-contained and reproducible.

## 7. Game design

### 7.1 Identity

- Title: **Aetherwild** — tagline "Tame the Elements".
- Premise (one line, shown on title/loading): the wilds of Aetheria have stirred; awaken the six Beacons, tame the creatures of each element, and restore balance.

### 7.2 Elements

| Element | Color (hex) | Feel | Icon motif |
|---|---|---|---|
| Ember | `#ff6b35` | fire | flame |
| Tide | `#3fa9f5` | water | droplet/wave |
| Frost | `#8fe3ff` | ice | snowflake/crystal |
| Volt | `#b57bff` | lightning | bolt |
| Gale | `#5fe0c0` | wind | swirl |
| Stone | `#f0b545` | earth | diamond/rock |

One color per element, used everywhere: UI pips, skill icons, particles, beacons, minimap, aura rings. Colors are defined once in `src/data/elements.js` and injected into CSS as variables.

### 7.3 Reactions

Every attack from a creature carries its element and applies a 6-second **aura** to the target (visible colored ring + tint glow). Hitting an aura'd target with a *different* element triggers a reaction. Same element just refreshes the aura.

| Combination | Reaction | Effect | Aura after |
|---|---|---|---|
| Ember + Tide | **Scald** | 2.0× damage, small burst AoE (3 m) | consumed |
| Ember + Frost | **Shatter** | 2.6× damage to target, shard particles | consumed |
| Tide + Frost | **Bind** | 1.2× damage, freezes target 2.5 s (elites 1.2 s): cannot move or attack, takes +20% damage | kept (Frost) |
| Volt + Tide | **Arc** | 1.6× damage, chains to up to 3 enemies within 8 m for 60% | consumed |
| Volt + Ember | **Blast** | 2.0× damage, AoE 5 m, knockback | consumed |
| Volt + Frost | **Fracture** | 1.5× damage, target takes +25% damage for 6 s | consumed |
| Gale + any aura | **Spread** | 1.2× damage, swirls that element onto enemies within 6 m | consumed on primary |
| Stone + any aura | **Crystal** | 1.3× damage, grants active creature a shield of 15% max HP for 8 s | consumed |

Reaction name pops up as styled callout text at the hit location; reactions also grant bonus burst energy (+4).

**Reaction rules (settled during builder check):**

- **Player → enemy only.** Enemy attacks are tinted with their element in telegraphs and hit sparks for readability, but they never apply an aura to the player creature and cannot trigger reactions on the player. `reactions.js` has no player-as-target path.
- **Only direct hits apply aura and trigger reactions**: normal-attack hits, a skill's or burst's initial impact. Persistent effects (Pyre Roar burning ground, Cyclone vortex, Blizzard field, shockwaves over time) and reaction AoE splash deal elemental damage but never apply an aura and never trigger further reactions. Elements of persistent effects still show their color on damage numbers.
- **Energy is awarded per landing action, not per target or per tick**: +1 when a normal swing hits ≥1 enemy, +2 when a skill hits, +3 per hit taken, +4 per reaction triggered (once per reaction even if it hits several enemies). The burst itself never generates energy.

### 7.4 Creatures

Eleven species, all built by one parameterized low-poly builder (body, head, eyes, ears/horns/crests, limbs, tail, element ornament, palette, idle/animation personality). Three starters (each also spawns as a rare/uncommon wild in its home region, so every player can obtain all six elements whatever they pick), three common wilds, one rare wild (Glimmoth) and four elites.

| # | Species | Element | Role | Where | Notes |
|---|---|---|---|---|---|
| 1 | Cindercub | Ember | melee bruiser | starter; rare wild in Cinder Crag | 3-claw combo; Skill: Flame Pounce (dash + 220% AoE); Burst: Pyre Roar (360% cone, leaves burning ground 4 s) |
| 2 | Mizzlet | Tide | ranged support | starter; common wild in Mirrormere | water-bolt combo; Skill: Soothing Spring (heal active + party 20% max HP, 180% splash); Burst: Tidal Bloom (320% AoE at target, then heals party 15%) |
| 3 | Breezle | Gale | agile ranged | starter; uncommon wild on Stormreach ridge and Heartfield | wind-blade combo; Skill: Updraft (launch jump + 200% ring); Burst: Cyclone (260% persistent vortex 4 s, pulls enemies) |
| 4 | Sparkit | Volt | fast skirmisher | Stormreach, Heartfield edges, Cinder Crag, Mirrormere shore | Skill: Static Dash (250% line); Burst: Overload Chain (300% chain to 3 targets) |
| 5 | Chillop | Frost | ranged control | Frostspine | Skill: Ice Shards (3 shards, 90% each); Burst: Blizzard (280% AoE, slows 40% 4 s) |
| 6 | Bouldrin | Stone | tank | Ruinhollow, Cinder Crag | Skill: Stone Skin (shield 25% max HP 8 s); Burst: Quake (300% AoE, stuns 2 s) |
| 7 | Glimmoth | Gale | rare support | Heartfield/Stormreach border, Mirrormere edge | Skill: Tailwind (party speed +25% 8 s, 150% pulse); Burst: Moonsilk (heal party 30%, 200%) |
| 8 | Cinderox | Ember (elite) | bruiser | Cinder Crag | charge telegraph; Skill: Magma Stomp; Burst: Eruption (ring waves) |
| 9 | Glacierne | Frost (elite) | caster | Frostspine | Skill: Icicle Volley; Burst: Whiteout |
| 10 | Voltaroc | Volt (elite) | ranged | Stormreach | Skill: Storm Dive; Burst: Thunder Cage |
| 11 | Runewarden | Stone (elite) | tank | Ruinhollow | Skill: Bulwark; Burst: Judgment Pillars |

Elites reuse the same kit shapes with bigger numbers and a gold name plate; capturing one gives a strong ally.

**Wild encounters by region** (every region has a non-elite resident; elites are one per hostile region):

| Region | Non-elite wilds | Elite |
|---|---|---|
| Heartfield | Sparkit (common), Sparkit/Breezle (uncommon on edges), Glimmoth (rare) | — (safe starting region) |
| Mirrormere | Mizzlet (common), Sparkit (shore, uncommon), Glimmoth (rare) | — |
| Frostspine | Chillop (common) | Glacierne |
| Cinder Crag | Sparkit (common), Bouldrin (uncommon), Cindercub (rare) | Cinderox |
| Stormreach | Sparkit (common), Breezle (uncommon), Glimmoth (rare) | Voltaroc |
| Ruinhollow | Bouldrin (common) | Runewarden |

Base stats scale by role: HP 110–170, ATK 18–28, move speed 6.0–7.5 m/s. Level 1 start; each level +12% HP, +8% ATK, max level 10.

### 7.5 World — "Aetheria"

- Single heightmap terrain 400 m × 400 m (160×160 segments), playable disc radius ~170 m, surrounded by steep border mountains + soft invisible boundary that pushes the player back.
- One seeded noise source drives terrain and placement so the world is identical every load.
- Six regions distinguished by terrain shape and vertex-color palette:

| Region | Location | Terrain | Palette |
|---|---|---|---|
| Heartfield | centre | rolling meadow, start plateau | fresh greens, wildflowers |
| Mirrormere | south-west | carved lake bowl + shore | teal water, pale sand/dark reeds |
| Frostspine | north | high snowy peaks | white/blue-grey rock |
| Cinder Crag | south-east | red-black ridges, lava cracks (emissive) | rust, charcoal, ember glow |
| Stormreach | east | tall windswept ridge, floating stone spires | slate/violet grass, grey rock |
| Ruinhollow | south | flattened terraces with stone ruin pillars/arches | mossy stone, olive grass |

- Water: animated planar lake surface in Mirrormere (and a small pond in Heartfield) with fresnel tint, scrolling ripples and shoreline foam; deep water triggers swim.
- Sky: gradient sky dome (warm horizon → blue zenith) with sun disc, directional sunlight with shadows, distance fog matched to horizon color, drifting cloud planes.
- Vegetation/props placed by region rules: trees (broadleaf greens, pines in Frostspine, dead twisted trees in Cinder Crag), rocks, glowing crystal clusters in Frostspine, lava crack decals, ruin pillars/arches, grass tufts near the player. All static props are `InstancedMesh`; collision uses simple radius/cylinder checks against a spatial list.

### 7.6 Exploration and traversal

- **Per-species handling** (2026-12-25, `2026-12-25-aetherwild-species-movement-design.md`): the numbers below are the Cindercub baseline. Each species overrides them through its movement profile in `src/game/handling.js` — run speed × `sprintFactor`, acceleration/braking/turn rate/air control, jump peak and gravity, glide forward/sink, climb, swim, dodge speed and footstep cadence — and wild creatures move with per-species inertia and turn rates instead of teleport-stepping.
- **Camera**: third-person orbit; pointer-locked mouse look (yaw/pitch), camera collides with terrain, distance 6.5 m, FOV 60→68 while gliding/sprinting.
- **Move**: WASD relative to camera, 6.5 m/s run, 10 m/s sprint (hold Shift, 15 stamina/s).
- **Jump**: Space, ~1.8 m height, coyote time 0.12 s.
- **Glide**: press Space while airborne and falling → glider (original kite/wing canopy, element-tinted for the active creature) opens; forward 9 m/s, sink 2.4 m/s, 12 stamina/s; closes on landing or on Space again. FOV widens slightly.
- **Climb**: moving into terrain steeper than ~50° enters climb; move along the surface at 3 m/s, 10 stamina/s; Space jumps off; 0 stamina → slides down.
- **Swim**: in water deeper than 1.2 m; move at 3.5 m/s at surface, 8 stamina/s; 0 stamina → respawn on last safe ground.
- **Dodge**: Shift tap (<0.25 s) → 0.35 s dash (~5 m) in input direction with 0.25 s i-frames, 25 stamina. (Shift held > 0.25 s = sprint; the dash fires on release only if it was a tap. Space tap = jump; while airborne Space = glide toggle.)
- **Stamina**: 100 max; regen 25/s after 0.8 s without spending; shown as an arc gauge right of screen centre that only appears while spending or regenerating.
- **Fall damage**: none (keeps traversal relaxed); landing from >12 m plays a heavy landing (no damage).
- **Safe ground tracking**: last grounded position for swim-out respawns.

### 7.7 World objects and progression

- **Elemental Beacons** (6, one per region; Heartfield's is pre-activated at spawn): tall stone spire with floating element ring. `F` when near:
  - First time: **awakens** it — heals and revives the whole party, becomes respawn point, light pillar + region name banner "Beacon of Tides awakened", +3 Aether Shards, reveals region name on the minimap.
  - Afterwards: `F` opens "Rest at Beacon" → heal + choose any awakened beacon to travel to.
- **Aether Shards** (currency): from chests (18 chests across regions, 2–4 shards each; wooden → ornate based on region danger) and +3 per beacon (total available in a full clear: 54–90). Spent in the party menu to level creatures: cost to go from level L to L+1 is 2 × L (so 90 shards to take one creature from 1 to 10, which a thorough explorer can just afford), max level 10. Level-up heals to full. Maxing several creatures is intentionally out of reach in one run — investing is a choice.
- **Aether motes**: small floating particles near paths/chests that drift to the player and give +10 burst energy for the active creature (a gentle reward for exploring).
- **Capture Orbs**: unlimited (no shop); UI shows ∞. Thrown with `F` when a wild creature is targeted/weakened.
- **Minimap**: top-left circular canvas 2D map showing biome tint, lake, activated beacons (element icons), chests (faint dots when within 40 m), wild creatures (red dots), weakened creatures (pulsing gold dots), player arrow. No full-screen map screen.
- **Region discovery**: crossing into a region the first time shows a Genshin-style italic region title card ("Mirrormere") that fades after 3 s.

### 7.8 Combat

- **Active creature control**: player moves the active creature directly. Attacks aim along camera yaw with soft target lock: nearest enemy within 8 m and 60° cone takes the hit; attacks are melee arcs or homing projectiles depending on species.
- **Normal attack** (LMB): 3-hit combo, 100% / 110% / 150% ATK, 0.32 s input window, 0.45 s recovery; moving cancels recovery after the third hit. Each hit applies the creature's element aura.
- **Elemental skill** (E): per-species, cooldown 6–10 s, 180–300% ATK or utility. Instant cast with a 0.25 s animation lock.
- **Burst** (Q): per-species, needs 60–80 energy (shown as ring around the burst icon). Energy is awarded per landing action (see 7.3): +1 per normal swing that hits, +2 per skill that hits, +3 per hit taken, +4 per reaction, +10 per mote. Big flashy effect, 300–400% ATK or party heal; casting a burst does not generate energy.
- **Swap** (1/2/3): 0.5 s swap cooldown; outgoing creature keeps its HP, burst energy is shared per creature; swapping is allowed while attacking (cancels recovery) and in the air. Dead creatures can't be swapped in.
- **Enemy archetypes**: melee (approach → windup telegraph 0.6 s with red ground ring/glow → lunge), ranged (keep 9–12 m, fire dodgeable projectile), charger (elite; line telegraph → dash), caster (elite; AoE circle telegraphs). All: stagger meter (3 heavy hits = 1 s stagger for normal enemies; elites immune), frozen state, knockback.
- **Enemy stats**: wild creatures HP 120–220, ATK 12–20, damage to player reduced by 40% (so fights last); elites HP 600–800, ATK 24, gold name plate, 3 m aura ring; catching an elite is possible only when weakened (≤20% HP).
- **AI states**: idle/wander (within 6 m of spawn) → alert → chase (aggro 14 m, leash 45 m) → telegraph → attack → recover → (weakened) flee → dead → respawn after 45 s (elites 180 s). Frozen pauses the state machine.
- **Death/revive**: creature at 0 HP faints; auto-swap to next alive. If all faint → fade to revive screen → "Revive at last Beacon" (full heal, respawn there, enemies near beacon de-aggroed). No game-over.
- **Hit feedback**: hit-stop 40–70 ms on heavy/reaction hits, camera shake scaled by strength, damage numbers (normal white, crit/reaction larger in reaction color), enemy flash, knockback, particles, procedural SFX. Player i-frames during dodge; brief 0.4 s invulnerability after swap-in and after being knocked down.

### 7.9 Catching

- Wild creatures (not elites) with HP ≤ 35% become **Weakened**: name plate shows a gold orb prompt, they try to flee from the player (speed 0.8× run) and their attacks weaken.
- Elites become weakenable at ≤ 20% HP and do not flee.
- Press `F` with a weakened creature within 18 m (auto-targets nearest in camera forward cone): orb arcs to target in 0.6 s.
- Success chance = `0.15 + 0.75 × (1 − hp/maxHp)` − 0.20 if elite. On failure the creature recovers 10% HP, gets a short enrage (ATK +15% for 8 s) and continues fleeing.
- On success: orb sucks the creature in with a swirl effect, capture banner shows species, element, and whether it went to the party or the Stable. Party max 3; if the party is full the creature goes to the Stable (unlimited) and can be swapped in from the party menu.
- Starters cannot be released; no release feature at all in v1 (stable just grows).

### 7.10 Party menu (Tab, pauses game)

Frosted dark glass panel, Genshin-style:
- Left: three party cards (element-colored header, creature name, level, HP, role, skill/burst summary, buttons: **Make Active** when in field, **Details/Level Up**).
- Right: **Stable** grid of captured creatures as cards; select one to see stats and "Add to Party" (replaces the selected slot if full).
- Level-up button shows shard cost; disabled when unaffordable or max level.
- Party order = swap keys 1/2/3.

### 7.11 UI / visual direction

- **Type**: `Cinzel` (display serif, titles/names, wide tracking, gold-tinted) + `Outfit` (UI body) via bundled `@fontsource` packages.
- **Language**: white text on translucent deep-navy glass panels (`rgba(12,18,30,.62)`, blur), hairline gold borders, element colors as glowing accents, soft drop shadows, 12–16 px radii, thin-line inline SVG icons. Subtle animated flourishes (title underline sweep, card hover lift, banner fade).
- **Screens**: Title (live 3D world behind, logo, Begin Journey, Controls), Starter Select (three element cards), HUD, Party Menu, Pause, Revive, Beacon Travel menu (small modal list), Banner/toast layer.
- **HUD layout**:
  - Top-left: circular minimap + region name + "Aetherwild" small compass tick.
  - Top-centre: discovery / capture / reaction toasts (stacking, auto-dismiss).
  - Right-middle: party list (up to 3): key cap, element ring, name, HP bar, burst-ready glow; active is widened.
  - Bottom-centre: active creature name + level + long HP bar with shield overlay.
  - Bottom-right: skill button (E) with radial cooldown + name, burst button (Q) with energy ring + name, tiny attack hint (LMB).
  - Centre-right: stamina arc gauge (only while relevant).
  - Bottom-centre above HP: contextual prompt pill ("F · Open Chest", "F · Awaken Beacon", "F · Throw Orb").
  - World-space labels: enemy name/HP bars, damage numbers, reaction callouts, interact markers (DOM elements projected from 3D each frame; pooled).
  - Enemy off-screen indicator: none (keep scope tight).
- **Controls overlay** (title + pause): a compact two-column key list.

### 7.12 Audio (WebAudio, all synthesized)

- Ambient generative music: slow pad chords (detuned saw/triangle through lowpass + long attack) on a gentle 4-chord loop, sparse pentatonic plucks, region-dependent transposition/timbre (Frostspine brighter/bell-like, Cinder Crag lower/darker, Stormreach pulsing, etc.), low master volume, crossfade when changing region.
- SFX: attack whoosh, hit thump (element-tinted), reaction booms (per reaction), jump, glide wind loop, footstep ticks, orb throw + wobble + capture jingle, chest open chime, beacon activation swell, UI hover/click, level-up, faint, revive. Master mute `M`.

## 8. Technical design

### 8.1 Stack

- `three` (latest), `vite` (latest), `@fontsource/cinzel`, `@fontsource/outfit`. No other runtime deps.
- Post-processing: `EffectComposer` + `RenderPass` + `UnrealBloomPass` (subtle, threshold ~0.8) for elements/beacons/water glints; falls back to plain rendering if composer creation fails. DPR capped at 1.75.

### 8.2 Module layout

```
index.html
src/
  main.js                 boot, canvas, resize, main loop wiring
  styles/                 base.css, hud.css, screens.css
  data/
    elements.js           colors, names, icons, reaction table
    species.js            species defs (model params, stats, kit, AI type, spawn rules)
    regions.js            region centers/radii, palettes, fog/sky tints, music key
  engine/
    renderer.js           renderer, composer, resize, camera
    terrain.js            height function, geometry, vertex colors, region lookup, slope
    water.js              lake/pond mesh + shader
    sky.js                dome, sun, clouds, fog, lighting
    props.js              instanced trees/rocks/crystals/ruins/grass, collision list
    particles.js          pooled GPU sprites (burst, ring, aura, trail, shockwave)
    audio.js              music + sfx synth
    input.js              keyboard/mouse/pointer-lock state, tap vs hold detection
    math.js               helpers, seeded rng, noise, damp, lerp, clamp
  game/
    state.js              central game state (mode, party, stable, shards, beacons, chests, flags) + events
    player.js             character controller (traversal state machine) + camera rig
    creatureModel.js      species → THREE.Group builder + procedural animation drivers
    creature.js           runtime creature instance (stats, HP, aura, status, movement)
    playerCombat.js       attack combo, skills, bursts, energy, swap, dodge, i-frames
    enemy.js              enemy runtime + AI state machine + attack telegraphs
    projectiles.js        enemy + player projectiles, AoE telegraphs, hit detection
    reactions.js          aura application + reaction resolution + FX/SFX hooks
    capture.js            weakened logic, orb throw, capture roll, party/stable placement
    worldObjects.js       beacons, chests, motes, interaction prompts, travel
    minimap.js            canvas 2D minimap renderer
  ui/
    dom.js                tiny h/el helpers, pooling
    icons.js              inline SVG icon set (elements, skills, controls)
    hud.js                HUD binding, world-space labels, prompts, toasts, banners
    screens.js            title, starter select, party menu, pause, revive, travel modal
    worldLabels.js        projection + pooling for damage numbers/nameplates/reaction text
```

### 8.3 Key technical decisions

- **Terrain is the source of truth**: a pure `heightAt(x,z)` and `regionAt(x,z)` in `terrain.js` used by mesh generation, player grounding, prop placement, AI movement, water level and minimap. A `groundInfo(x,z)` helper returns height, normal, slope.
- **Creature builder**: `buildCreatureModel(speciesDef)` composes primitives (spheres, capsules, cones, boxes, lathe/extrude shapes) from a compact param object; returns `{ group, parts, animate(t, state) }` where `animate` drives bob, squash/stretch, limb swing, tail sway, ear twitch, hover offset from the species' personality. One builder covers all 11 species.
- **Animation is procedural** everywhere (no baked clips): player creature bob/lean per state, enemy idles, telegraph pulse, reaction squash, glider deploy scale.
- **Combat is stateless-ish**: attacks create transient "hit events" processed by `reactions.js` against enemies in an arc/circle; all damage flows through one `applyDamage(target, amount, element, source)` function so auras, reactions, shields, damage numbers, hit-stop and death all happen in one place.
- **State store** (`game/state.js`): single object with a tiny event emitter (`on('partyChanged')`, `on('shardsChanged')`, `on('beaconAwakened')`…) that UI subscribes to. Modes: `title`, `starterSelect`, `playing`, `partyMenu`, `pause`, `travel`, `revive`. The game loop only simulates in `playing`; overlays freeze time (dt = 0) but render.
- **Pointer lock**: clicking the canvas in `playing` requests pointer lock; losing lock opens the pause screen. All menus are usable with mouse without lock. Debug hooks on `window.__aetherwild` for E2E testing (teleport, grant shards, spawn species, force weakened, etc.).
- **Particles** are CPU-simulated pooled sprites (additive `Sprite` or one `Points` cloud with per-particle attributes), cap ~400 alive, zero allocations in the update loop.

### 8.4 Numbers to hit

- Terrain 161×161 vertices (~51k tris); trees ≤ 450 instances, rocks ≤ 250, grass tufts ≤ 2500 (only within ~40 m of player, re-scattered), crystals/ruins ≤ 80; creatures ≤ 22 active; projectiles ≤ 40; particles ≤ 400.
- Draw calls target < 160 (instancing + shared materials); shadow map 2048, shadow camera follows player.
- 60 fps @ 1080p on a mid-range GPU; DPR clamp 1.75. No per-frame allocations in hot loops.

### 8.5 Performance and robustness

- Fixed-ish loop: `dt = min(clock.getDelta(), 0.05)`, pause-aware.
- WebGL context loss: show a reload message.
- Audio starts on first user gesture (Begin Journey click).
- Handle window blur → pause when pointer-locked.

## 9. Verification

- `npm run build` passes; `npm run dev` served and driven in a real browser (Playwright/Chrome via the browser tooling): title renders, start flow works, player moves/sprints/glides/climbs/swims, a fight triggers at least three different reactions, capture succeeds, party menu swaps and levels up, beacon awakens and travels, no console errors, screenshots of title/hud/combat/party/menu reviewed for visual quality.
- Automated smoke script (`tests/smoke.mjs`, optional dev dependency `playwright`) using `window.__aetherwild` hooks to assert state transitions deterministically; screenshots saved under `docs/screenshots/`.

## 10. What is left to the builder

- Exact terrain tuning (region centers, heights, lake depth, start plateau position), prop counts and placements.
- Concrete low-poly model recipes per species (primitives, proportions, colors) and their animation personalities.
- Exact skill/burst implementations per species within the stated shapes and number ranges; enemy attack patterns and projectiles; particle recipes; shader details for water/sky.
- CSS styling details for every screen; icon drawing; minimap look.
- Audio synthesis specifics (chord voicings, rhythms, sound envelopes).
- File-level breakdown and build order (next step: implementation plan).
- Balance passes after playtesting (numbers above are targets, not contracts).
