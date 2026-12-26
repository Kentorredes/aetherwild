import './styles/base.css';
import './styles/hud.css';
import './styles/screens.css';
import './styles/touch.css';
import * as THREE from 'three';
import { createRenderer } from './engine/renderer.js';
import { createSky } from './engine/sky.js';
import { createWater } from './engine/water.js';
import { createProps } from './engine/props.js';
import { createParticles } from './engine/particles.js';
import { buildTerrainMesh, heightAt } from './engine/terrain.js';
import { REGION_BY_ID, PLAY_RADIUS, SPAWN, LAKE } from './data/regions.js';
import { SPECIES_IDS, SPECIES } from './data/species.js';
import { ELEMENTS, elementColor } from './data/elements.js';
import { createInput } from './engine/input.js';
import { buildCreatureModel } from './game/creatureModel.js';
import { createInitialState, createStore, setMode, setActiveIndex, reviveParty, PARTY_MAX } from './game/state.js';
import { createPlayer } from './game/player.js';
import { createProjectiles } from './game/projectiles.js';
import { createEnemyManager } from './game/enemy.js';
import { createCombat } from './game/combat.js';
import { createPlayerCombat } from './game/playerCombat.js';
import { createCaptureSystem } from './game/captureSystem.js';
import { createWorldObjects } from './game/worldObjects.js';
import { createCreature, levelUpCreature, MAX_LEVEL } from './game/creature.js';
import { ENERGY } from './game/combatRules.js';
import { createWorldLabels } from './ui/worldLabels.js';
import { createHud } from './ui/hud.js';
import { createScreens } from './ui/screens.js';
import { createTouch } from './ui/touch.js';
import { createAudio } from './engine/audio.js';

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
let suppressLockPause = false;
let screens = null;

const ctx = {
  scene, camera, renderer: view.renderer, view, sky, water, props, fx, terrain, store,
  input: null, audio: null, hud: null, labels: null, projectiles: null, enemies: null,
  combat: null, player: null, playerCombat: null, capture: null, worldObjects: null,
  now: 0,
  get mode() { return store.get().mode; },
  hitstop(sec) { hitstopRemain = Math.max(hitstopRemain, Math.max(0, sec || 0)); },
  shake(strength) { shakeAmt = Math.min(1.1, Math.max(shakeAmt, strength || 0)); },
  after(seconds, fn) { timers.push({ at: ctx.now + seconds, fn }); },
  onRegionChange(regionId) {
    store.set({ region: regionId });
    sky.setMood(regionId);
    ctx.audio?.setRegion?.(regionId);
    ctx.audio?.playSfx?.('banner');
    // Each region has its own wild population. Walking or fast-travelling into a new
    // region retires the previous region's wilds and seeds this one's encounter table.
    // This runs on every region change regardless of mode: fast travel teleports while
    // the travel modal still owns the mode, and reviving can return you to a beacon in
    // another region. `wildRegion` makes it idempotent if the region was already seeded.
    if (ctx.enemies && ctx.enemies.wildRegion !== regionId) {
      ctx.enemies.spawnRegion(regionId);
    }
    store.emit('regionChanged', { regionId });
  },
  onOpenTravel(beaconId) { onOpenTravel(beaconId); },
  onPartyWiped() { onPartyWiped(); },
  goMode(mode) { return goMode(mode); },
  startJourney(speciesId) { return startJourney(speciesId); },
  resetJourney() { return resetJourney(); },
  reviveAtBeacon() { return reviveAtBeacon(); },
  toggleMute() { return ctx.audio?.toggleMute?.() ?? false; },
};

const input = createInput(canvas);
ctx.input = input;
ctx.audio = createAudio();
// Browsers only allow audio after a gesture: unlock on the very first click or key press.
const unlockAudio = () => { ctx.audio?.unlock?.(); };
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('keydown', unlockAudio, { capture: true });

ctx.player = createPlayer(ctx);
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
// Touch is created first so the HUD/screens can read ctx.touch.enabled while building
// (the phone controls column). Stacking is set by z-index in CSS, not DOM order.
ctx.touch = createTouch(ctx);
ctx.hud = createHud(ctx);
screens = createScreens(ctx);

const rosterMode = new URLSearchParams(location.search).has('roster');

// =====================================================================
// Flow
// =====================================================================
const heartBeacon = ctx.worldObjects.beacons.find((b) => b.id === 'heartfield') || { x: 0, y: 5, z: 14 };

function syncActiveCreature() {
  const st = store.get();
  const c = st.party[st.activeIndex] || null;
  if (c && ctx.player.activeCreatureRef !== c) {
    ctx.player.setActiveCreature(c);
  } else if (!c && ctx.player.activeCreatureRef) {
    ctx.player.setActiveCreature(null);
  }
  const inWorld = st.mode !== 'title' && st.mode !== 'starterSelect';
  ctx.player.group.visible = inWorld && !!c;
}
ctx.player.syncActiveCreature = syncActiveCreature;

function requestGameLock() {
  suppressLockPause = false;
  input.clear();
  if (!input.touchLook) input.requestLock(); // phones look by dragging; no pointer lock there
}

function goMode(mode) {
  const cur = store.get().mode;
  if (cur === mode) return false;
  const ok = setMode(store, mode);
  return ok;
}

function onOpenTravel(beaconId) {
  // Rest at an awakened beacon: restore the party, then offer fast travel.
  ctx.worldObjects.restAt(beaconId);
  screens.openTravel(beaconId);
}

function onPartyWiped() {
  const st = store.get();
  if (st.mode !== 'playing') return;
  ctx.capture.clear();
  goMode('revive');
}

function startJourney(speciesId) {
  const st = store.get();
  if (st.mode !== 'starterSelect') return false;
  ctx.audio?.unlock?.();
  ctx.audio?.setRegion?.(st.region);
  const starter = createCreature(speciesId, 1);
  st.party = [starter];
  st.activeIndex = 0;
  st.stable = [];
  st.flags.journeyStarted = true;
  ctx.enemies.clear();
  ctx.enemies.spawnRegion('heartfield');
  ctx.player.teleport(SPAWN.x, SPAWN.z);
  ctx.player.cameraYaw = 0;
  ctx.player.cameraPitch = 0.28;
  ctx.player.stamina = 100;
  syncActiveCreature();
  store.emit('partyChanged', st);
  if (!goMode('playing')) return false;
  // First region discovery card for Heartfield.
  store.emit('regionChanged', { regionId: st.region });
  return true;
}

function resetJourney() {
  const cur = store.get().mode;
  if (cur === 'title') { resetForTitle(); return true; }
  if (cur === 'pause' || cur === 'starterSelect') setMode(store, 'title');
  else store.set({ mode: 'title' });
  return true;
}

function resetForTitle() {
  const st = store.get();
  const fresh = createInitialState();
  fresh._emit = store.emit;
  fresh.mode = 'title';
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, fresh);

  timers.length = 0;
  hitstopRemain = 0;
  shakeAmt = 0;
  ctx.now = 0;
  const p = ctx.player;
  p.lastRegion = 'heartfield';
  p.cameraYaw = 0;
  p.cameraPitch = 0.28;
  p._time = 0;
  p.lockUntil = 0;
  p.invulnUntil = 0;
  p.dodgeUntil = 0;
  p.attackLockUntil = 0;
  p.staminaSinceUse = 0;
  p.vel.set(0, 0, 0);
  p.teleport(SPAWN.x, SPAWN.z);
  p.stamina = 100;
  const pc = ctx.playerCombat;
  pc.cooldowns.clear();
  pc.attackUntil = 0;
  pc.swapUntil = 0;
  pc.lastHitAt = -10;
  pc.softTarget = null;
  syncActiveCreature();
  ctx.projectiles.clear();
  ctx.capture.clear();
  ctx.capture.forceRoll = null;
  ctx.enemies.clear();
  ctx.enemies.spawnRegion('heartfield');
  ctx.worldObjects.clearInteraction();
  ctx.worldObjects.syncAll();
  labels.clearAll();
  sky.setMood('heartfield');
  titleT = 0;
  store.emit('partyChanged', st);
  store.emit('shardsChanged', 0);
}

function reviveAtBeacon() {
  const st = store.get();
  if (st.mode !== 'revive') return false;
  const r = st.respawn;
  ctx.player.teleport(r.x, r.z);
  ctx.player.stamina = 100;
  ctx.enemies.resetLeashNear({ x: r.x, z: r.z }, 30);
  reviveParty(st);
  ctx.fx.ring({ x: r.x, y: heightAt(r.x, r.z), z: r.z }, { color: '#ffe3a6', radius: 6, life: 0.9, from: 0.4 });
  ctx.fx.pillar({ x: r.x, y: heightAt(r.x, r.z), z: r.z }, { color: '#ffe3a6', height: 14, life: 1.4, radius: 1.4 });
  ctx.audio?.playSfx?.('beacon', { soft: true });
  syncActiveCreature();
  goMode('playing');
  ctx.hud.toast('Your party is restored.', { color: '#ffe3a6', icon: 'beacon' });
  return true;
}

function handleLockLost() {
  if (suppressLockPause) { suppressLockPause = false; return; }
  if (store.get().mode === 'playing') goMode('pause');
}
input.onLockLost(() => handleLockLost());
input.onLockChange((locked) => { if (locked) suppressLockPause = false; });

store.on('modeChanged', ({ mode, prev }) => {
  screens?.syncMode(mode);
  uiRoot.classList.toggle('ui-overlay', mode !== 'playing');
  ctx.hud.setVisible(mode === 'playing');
  ctx.touch?.setVisible(mode === 'playing');
  if (mode === 'title') resetForTitle();
  if (mode === 'playing') {
    syncActiveCreature();
    ctx.hud.refresh();
    requestGameLock();
  } else {
    suppressLockPause = true;
    input.exitLock();
    input.clear();
    ctx.hud.setPrompt('');
  }
  if (mode === 'revive') ctx.capture.clear();
});

store.on('partyChanged', () => {
  syncActiveCreature();
  if (store.get().mode === 'partyMenu') screens?.refresh();
});

// =====================================================================
// Input (menus — runs every frame regardless of mode)
// =====================================================================
function handleMenuInput() {
  const mode = store.get().mode;
  if (input.consumePressed('Tab')) {
    if (mode === 'playing') goMode('partyMenu');
    else if (mode === 'partyMenu') goMode('playing');
  }
  if (input.consumePressed('Escape')) {
    if (mode === 'playing') goMode('pause');
    else if (mode === 'pause' || mode === 'partyMenu' || mode === 'travel') goMode('playing');
    else if (mode === 'starterSelect') goMode('title');
  }
  if (input.consumePressed('KeyM')) {
    ctx.toggleMute();
    if (mode === 'pause') screens?.syncMode('pause');
  }
}

// =====================================================================
// Simulation step (only in mode "playing")
// =====================================================================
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

  // Combat actions and interaction.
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

// =====================================================================
// Frame loop
// =====================================================================
let last = performance.now();
let realTime = 0;
let titleT = 0;
let rosterModels = [];
const perf = { calls: 0, triangles: 0, points: 0, lines: 0, lastFrameMs: 0, samples: [] };

function titleCamera(dt) {
  const b = heartBeacon;
  titleT += dt;
  const ang = 0.62 + titleT * 0.05;
  const rad = 23 + Math.sin(titleT * 0.19) * 2.2;
  const cx = b.x + Math.sin(ang) * rad;
  const cz = b.z + Math.cos(ang) * rad;
  const ground = heightAt(cx, cz);
  const cy = Math.max(ground + 2.4, b.y + 6.0 + Math.sin(titleT * 0.13) * 1.3);
  camera.position.set(cx, cy, cz);
  camera.lookAt(b.x, b.y + 4.6, b.z);
  if (Math.abs(camera.fov - 50) > 0.05) {
    camera.fov += (50 - camera.fov) * Math.min(1, dt * 5);
    camera.updateProjectionMatrix();
  }
}

function previewRoster() {
  screens.root.style.display = 'none';
  ctx.hud.root.style.display = 'none';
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

function frame(nowMs) {
  const rawDt = Math.max(0, (nowMs - last) / 1000);
  const dt = Math.min(rawDt, 0.05);
  last = nowMs;
  realTime += dt;
  const mode = store.get().mode;
  if (rosterMode) {
    camera.position.set(0, 6.2, 18.5);
    camera.lookAt(0, 2.0, -1.6);
    for (const m of rosterModels) m.animate(realTime, { state: 'idle', move: 0 });
  } else {
    handleMenuInput();
    if (mode === 'playing') step(dt);
    if (mode === 'title' || mode === 'starterSelect') titleCamera(dt);
  }
  ctx.audio.update(dt);
  sky.update(dt, ctx.player.pos, realTime);
  water.update(realTime, sky);
  props.update(dt, ctx.player.pos, realTime);
  fx.update(dt, camera);
  view.render(dt);
  const info = view.renderer.info.render;
  perf.calls = info.calls;
  perf.triangles = info.triangles;
  perf.points = info.points || 0;
  perf.lines = info.lines || 0;
  perf.lastFrameMs = rawDt * 1000;
  perf.samples.push(rawDt * 1000);
  if (perf.samples.length > 600) perf.samples.shift();
  labels.update(dt);
  ctx.hud.update(dt);
  input.endFrame();
  requestAnimationFrame(frame);
}

// =====================================================================
// Boot
// =====================================================================
if (rosterMode) previewRoster();
else {
  uiRoot.classList.toggle('ui-overlay', store.get().mode !== 'playing');
  screens.syncMode(store.get().mode);
  ctx.hud.setVisible(false);
  ctx.touch?.setVisible(false);
  titleT = 3.2;
  titleCamera(0.016);
}
requestAnimationFrame(frame);

// WebGL context loss (spec 8.5): show a reload message instead of a frozen canvas.
{
  const canvasEl = view.renderer.domElement;
  let lostEl = null;
  canvasEl.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (lostEl) return;
    if (store.get().mode === 'playing') goMode('pause');
    lostEl = document.createElement('div');
    lostEl.className = 'context-lost';
    lostEl.setAttribute('role', 'alert');
    lostEl.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:rgba(8,10,16,0.92);color:#f3ead8;font-family:Outfit,system-ui,sans-serif';
    const title = document.createElement('strong');
    title.textContent = 'Graphics context lost';
    title.style.cssText = 'font-size:22px;letter-spacing:0.04em';
    const note = document.createElement('span');
    note.textContent = 'The world paused. Reload the page to keep playing.';
    note.style.cssText = 'opacity:0.8;max-width:36ch';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Reload';
    btn.style.cssText = 'margin-top:6px;padding:10px 22px;border-radius:999px;border:1px solid rgba(255,227,166,0.6);background:#ffd27a;color:#1c1a17;font:inherit;font-weight:600;cursor:pointer';
    btn.addEventListener('click', () => location.reload());
    lostEl.append(title, note, btn);
    document.body.appendChild(lostEl);
  });
  canvasEl.addEventListener('webglcontextrestored', () => {
    if (lostEl) { lostEl.remove(); lostEl = null; }
  });
}

// =====================================================================
// Debug hook (expanded by the smoke test)
// =====================================================================
function snapshot() {
  const st = store.get();
  const p = ctx.player;
  return {
    mode: st.mode, region: st.region,
    party: st.party.map((c) => ({ speciesId: c.speciesId, level: c.level, hp: c.hp, maxHp: c.maxHp, energy: c.energy, alive: c.alive })),
    stable: st.stable.map((c) => ({ speciesId: c.speciesId, level: c.level })),
    shards: st.shards, activeIndex: st.activeIndex, beacons: { ...st.beacons },
    player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, state: p.state, stamina: p.stamina, grounded: p.state === 'ground' },
    enemies: ctx.enemies.list.map((e) => ({
      id: e.id, speciesId: e.speciesId, hp: e.hp, maxHp: e.maxHp, state: e.state, aura: e.aura?.element || null,
      weakened: e.weakened, alive: e.alive, elite: !!e.elite, level: e.level, wild: !!e.wild,
      frozen: (e.frozenUntil || 0) > ctx.now, fractured: (e.fracturedUntil || 0) > ctx.now,
    })),
    orbInFlight: ctx.capture.orbInFlight, captureCount: st.stats.captures,
    reactions: st.stats.reactions || 0,
    chests: st.stats.chests || 0,
  };
}

const hooks = {
  ctx, store, input, audio: ctx.audio, touch: ctx.touch, snapshot,
  LAKE, PLAY_RADIUS, SPAWN, heightAt,
  perf() {
    const s = perf.samples;
    const avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
    const sorted = [...s].sort((a, b) => a - b);
    return {
      calls: perf.calls, triangles: perf.triangles, points: perf.points, lines: perf.lines,
      lastFrameMs: +perf.lastFrameMs.toFixed(2), avgFrameMs: +avg.toFixed(2), medianFrameMs: +(sorted[Math.floor(sorted.length / 2)] || 0).toFixed(2),
      fps: avg > 0 ? +(1000 / avg).toFixed(1) : 0, samples: s.length,
      drawBuffers: view.renderer.info.memory.geometries, textures: view.renderer.info.memory.textures,
    };
  },
  resetPerf() { perf.samples.length = 0; },
  start(speciesId = 'cindercub') {
    const s = store.get();
    const fresh = createInitialState();
    fresh.mode = 'playing';
    fresh._emit = store.emit;
    fresh.party = [createCreature(speciesId, 1)];
    fresh.activeIndex = 0;
    fresh.flags.journeyStarted = true;
    fresh.regionSeen = { heartfield: true };
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, fresh);
    ctx.player.lastRegion = 'heartfield';
    ctx.player.teleport(SPAWN.x, SPAWN.z);
    syncActiveCreature();
    store.emit('partyChanged', s);
    screens.syncMode('playing');
    ctx.hud.setVisible(true);
    ctx.touch?.setVisible(true);
    ctx.hud.refresh();
    return true;
  },
  toTitle() {
    resetJourney();
    return store.get().mode;
  },
  setMode(mode) { return goMode(mode); },
  teleport(x, z, y) { ctx.player.teleport(x, z, y); },
  teleportToBeacon(regionId) {
    const b = ctx.worldObjects.beacons.find((x) => x.regionId === regionId || x.id === regionId);
    if (!b) return false;
    ctx.player.teleport(b.x, b.z + 2.9);
    return true;
  },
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
  weaken(enemyId, pct = 0.15) {
    const e = ctx.enemies.byId(enemyId);
    if (!e) return false;
    e.hp = Math.max(1, Math.round(e.maxHp * pct));
    e.weakened = true;
    return true;
  },
  zoneTick(enemyId, amount, element) {
    const e = ctx.enemies.byId(enemyId);
    if (!e) return null;
    ctx.combat.zoneTick(e, amount, element);
    return { hp: e.hp, aura: e.aura?.element || null };
  },
  tryCapture() { return ctx.capture.tryCapture(); },
  forceRoll(v) { ctx.capture.forceRoll = v ?? null; },
  grantShards(n = 5) {
    const s = store.get();
    s.shards += n;
    store.emit('shardsChanged', s.shards);
    if (s.mode === 'partyMenu') screens.refresh();
    return s.shards;
  },
  stepSeconds(seconds) {
    const n = Math.round(seconds * 60);
    // Mirror frame(): one input frame boundary per simulated step so accumulated look/clicks
    // are consumed exactly once, like they are in real play.
    for (let i = 0; i < n; i++) { step(1 / 60); input.endFrame(); }
  },
  loseLock() { handleLockLost(); },
  wipeParty() {
    const s = store.get();
    for (const c of s.party) { c.hp = 0; c.alive = false; }
    store.emit('partyChanged', s);
    onPartyWiped();
    return s.mode;
  },
  ui() {
    const q = (sel) => document.querySelector(sel);
    return {
      click(sel) {
        const node = typeof sel === 'string' ? q(sel) : sel;
        if (!node) return false;
        node.click();
        return true;
      },
      exists(sel) { return !!q(sel); },
      text(sel) { const n = q(sel); return n ? n.textContent.trim() : null; },
      activeScreen() { const n = q('.screen[data-active="true"]'); return n ? n.dataset.screen : null; },
      loseLock() { handleLockLost(); },
      wipeParty() { return hooks.wipeParty(); },
    };
  },
};

window.__aetherwild = hooks;
console.log('[aetherwild] world ready');
