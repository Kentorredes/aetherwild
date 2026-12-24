import './styles/base.css';
import './styles/hud.css';
import * as THREE from 'three';
import { createRenderer } from './engine/renderer.js';
import { createSky } from './engine/sky.js';
import { createWater } from './engine/water.js';
import { createProps } from './engine/props.js';
import { createParticles } from './engine/particles.js';
import { buildTerrainMesh, heightAt } from './engine/terrain.js';
import { REGION_BY_ID, PLAY_RADIUS, SPAWN } from './data/regions.js';
import { SPECIES_IDS, SPECIES, STARTERS, ENCOUNTERS } from './data/species.js';
import { ELEMENTS, elementColor } from './data/elements.js';
import { createInput } from './engine/input.js';
import { buildCreatureModel } from './game/creatureModel.js';
import { createInitialState, createStore, setMode, PARTY_MAX } from './game/state.js';
import { createPlayer } from './game/player.js';
import { createProjectiles } from './game/projectiles.js';
import { createEnemyManager } from './game/enemy.js';
import { createCombat } from './game/combat.js';
import { createPlayerCombat } from './game/playerCombat.js';
import { createCaptureSystem } from './game/captureSystem.js';
import { createWorldObjects } from './game/worldObjects.js';
import { createCreature, creatureStats, MAX_LEVEL } from './game/creature.js';
import { ENERGY } from './game/combatRules.js';
import { isWeakened } from './game/capture.js';
import { clamp } from './engine/math.js';
import { createWorldLabels } from './ui/worldLabels.js';
import { createHud } from './ui/hud.js';

const canvas = document.getElementById('game');
const view = createRenderer(canvas);
const { scene, camera } = view;

const sky = createSky(scene, view.renderer);
const water = createWater(scene);
const props = createProps(scene);
const fx = createParticles(scene);
const terrain = buildTerrainMesh(THREE);
scene.add(terrain);

for (const [id, el] of Object.entries(ELEMENTS)) {
  document.documentElement.style.setProperty(`--el-${id}`, el.color);
}

// ---------- State ----------
const store = createStore(createInitialState());
store.get()._emit = store.emit;

// ---------- Context ----------
const timers = [];
let hitstopRemain = 0;
let shakeAmt = 0;

const ctx = {
  scene, camera, renderer: view.renderer, view, sky, water, props, fx, terrain, store,
  input: null, audio: null, hud: null, labels: null, projectiles: null, enemies: null,
  combat: null, player: null, playerCombat: null, capture: null, worldObjects: null,
  now: 0,
  get mode() { return store.get().mode; },
  hitstop(sec) { hitstopRemain = Math.max(hitstopRemain, sec || 0); },
  shake(strength) { shakeAmt = Math.min(1.1, Math.max(shakeAmt, strength || 0)); },
  after(seconds, fn) { timers.push({ at: ctx.now + seconds, fn }); },
  onRegionChange(regionId) {
    store.set({ region: regionId });
    sky.setMood(regionId);
    ctx.audio?.setRegion?.(regionId);
    store.emit('regionChanged', { regionId });
  },
  onOpenTravel(beaconId) { openTravel?.(); },
  onPartyWiped() { onPartyWiped(); },
};

const input = createInput(canvas);
ctx.input = input;

function stageWorld() {
  // journey state
  const st = store.get();
  st.party = [createCreature('cindercub', 3)];
  st.activeIndex = 0;
  st.flags.journeyStarted = true;
  store.set({ mode: 'playing' });
}
stageWorld();

ctx.player = createPlayer(ctx);
ctx.player.setActiveCreature(store.get().party[0]);
ctx.projectiles = createProjectiles(ctx);
ctx.enemies = createEnemyManager(ctx);
ctx.combat = createCombat(ctx);
ctx.playerCombat = createPlayerCombat(ctx);
ctx.capture = createCaptureSystem(ctx);
ctx.worldObjects = createWorldObjects(ctx);

// ---------- UI ----------
const uiRoot = document.getElementById('ui');
ctx.ui = uiRoot;
const labels = createWorldLabels(uiRoot, ctx);
labels.toast = (text, opts) => ctx.hud?.toast?.(text, opts);
ctx.labels = labels;
ctx.hud = createHud(ctx);
ctx.hud.setVisible(true);

ctx.enemies.spawnRegion('heartfield');
ctx.player.teleport(SPAWN.x, SPAWN.z);
store.emit('partyChanged', store.get());
ctx.hud.refresh();

// ---------- Flow stubs (UI tasks replace these) ----------
let openTravel = () => {};

function onPartyWiped() {
  const st = store.get();
  st.mode = 'revive';
}

// ---------- Simulation step ----------
const _shakeOff = new THREE.Vector3();
function step(dt) {
  const st = store.get();
  if (st.mode !== 'playing') return;
  if (hitstopRemain > 0) { hitstopRemain = Math.max(0, hitstopRemain - dt); return; }
  ctx.now += dt;

  // Scheduled callbacks (staggered bursts / pillars).
  for (let i = timers.length - 1; i >= 0; i--) {
    if (timers[i].at <= ctx.now) {
      const fn = timers[i].fn;
      timers.splice(i, 1);
      try { fn(); } catch (err) { console.warn('[aetherwild] timer callback failed', err); }
    }
  }

  // Input: combat actions and interaction.
  if (input.consumePressed('Tab')) { /* party menu (Task 11) */ }
  if (input.consumePressed('KeyE')) ctx.playerCombat.trySkill();
  if (input.consumePressed('KeyQ')) ctx.playerCombat.tryBurst();
  if (input.consumePressed('Digit1')) ctx.playerCombat.trySwap(0);
  if (input.consumePressed('Digit2')) ctx.playerCombat.trySwap(1);
  if (input.consumePressed('Digit3')) ctx.playerCombat.trySwap(2);
  if (input.consumePressed('KeyF')) {
    const inter = ctx.worldObjects.getInteraction();
    if (inter) inter.run();
    else ctx.capture.tryCapture();
  }
  if (input.justClicked(0)) ctx.playerCombat.tryAttack();

  ctx.player.update(dt);
  ctx.projectiles.update(dt);
  ctx.enemies.update(dt);
  ctx.worldObjects.update(dt);
  ctx.capture.update(dt);
  ctx.combat.update(dt);
  ctx.playerCombat.update(dt);

  // HUD prompt priority: interaction pill > capture prompt.
  const inter = ctx.worldObjects.getInteraction();
  const capPrompt = ctx.capture.getPrompt?.();
  ctx.hud.setPrompt(inter ? inter.label : (capPrompt || ''));

  // Camera shake.
  if (shakeAmt > 0.002) {
    _shakeOff.set((Math.random() - 0.5) * shakeAmt, (Math.random() - 0.5) * shakeAmt, (Math.random() - 0.5) * shakeAmt);
    camera.position.add(_shakeOff.multiplyScalar(0.6));
    shakeAmt *= Math.exp(-7 * dt);
  }
}

// ---------- Frame loop ----------
let last = performance.now();
let realTime = 0;
let rosterMode = new URLSearchParams(location.search).has('roster');
let rosterModels = [];
function previewRoster() {
  rosterMode = true;
  if (!rosterModels.length) {
    for (const c of [...scene.children]) {
      if (c.isLight || c === sky.dome) continue;
      c.visible = false;
    }
    const pad = new THREE.Mesh(new THREE.CircleGeometry(30, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#7fa86a', roughness: 1 }));
    pad.receiveShadow = true;
    pad.position.y = -0.01;
    scene.add(pad);
    SPECIES_IDS.forEach((id, i) => {
      const row = i < 6 ? 0 : 1;
      const col = row === 0 ? i : i - 6;
      const x = row === 0 ? -7.6 + col * 3.05 : -9.4 + col * 4.7;
      const z = row === 0 ? 2.2 : -4.2;
      const m = buildCreatureModel(id);
      m.group.position.set(x, 0, z);
      m.group.rotation.y = 0;
      scene.add(m.group);
      rosterModels.push(m);
    });
  }
}

function frame(nowMs) {
  const dt = Math.min((nowMs - last) / 1000, 0.05);
  last = nowMs;
  realTime += dt;
  if (rosterMode) {
    camera.position.set(0, 6.2, 18.5);
    camera.lookAt(0, 2.0, -1.6);
    for (const m of rosterModels) m.animate(realTime, { state: 'idle', move: 0 });
  } else {
    step(dt);
  }
  sky.update(dt, ctx.player.pos, realTime);
  water.update(realTime, sky);
  props.update(dt, ctx.player.pos);
  fx.update(dt, camera);
  view.render(dt);
  labels.update(dt);
  ctx.hud.update(dt);
  input.endFrame();
  requestAnimationFrame(frame);
}

// ---------- Debug hook (expanded in Task 13) ----------
function snapshot() {
  const st = store.get();
  const p = ctx.player;
  return {
    mode: st.mode, region: st.region,
    party: st.party.map((c) => ({ speciesId: c.speciesId, level: c.level, hp: c.hp, maxHp: c.maxHp, energy: c.energy, alive: c.alive })),
    stable: st.stable.map((c) => ({ speciesId: c.speciesId, level: c.level })),
    shards: st.shards, activeIndex: st.activeIndex, beacons: { ...st.beacons },
    player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, state: p.state, stamina: p.stamina, grounded: p.state === 'ground' },
    enemies: ctx.enemies.list.map((e) => ({ id: e.id, speciesId: e.speciesId, hp: e.hp, maxHp: e.maxHp, state: e.state, aura: e.aura?.element || null, weakened: e.weakened, alive: e.alive })),
    orbInFlight: ctx.capture.orbInFlight, captureCount: st.stats.captures,
    reactions: st.stats.reactions || 0,
    drawCalls: view.renderer.info.render.calls, triangles: view.renderer.info.render.triangles,
  };
}

window.__aetherwild = {
  ctx, store, input, snapshot,
  start(speciesId = 'cindercub') {
    const s = store.get();
    s.party = [createCreature(speciesId, 3)];
    s.activeIndex = 0;
    s.mode = 'playing';
    ctx.player.setActiveCreature(s.party[0]);
  },
  teleport(x, z, y) { ctx.player.teleport(x, z, y); },
  spawn(speciesId, opts = {}) {
    const p = ctx.player;
    const x = opts.x ?? p.pos.x;
    const z = opts.z ?? p.pos.z - 4;
    const e = ctx.enemies.spawn(speciesId, { ...opts, x, z });
    return e ? e.id : null;
  },
  clearEnemies() { ctx.enemies.clear(); },
  debugHit(enemyId, element, mult = 1) {
    const e = ctx.enemies.byId(enemyId);
    if (!e) return null;
    const r = ctx.combat.playerHit(e, { mult, element, grant: { kind: 'skill', used: false }, from: ctx.player.pos });
    return { damage: r.damage, reaction: r.reaction?.id || null, died: r.died, hp: e.hp, aura: e.aura?.element || null };
  },
  stepSeconds(seconds) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) step(1 / 60); },
  forceRoll(v) { ctx.capture.forceRoll = v; },
  tryCapture() { return ctx.capture.tryCapture(); },
};

if (rosterMode) previewRoster();
requestAnimationFrame(frame);
console.log('[aetherwild] world ready');
