// Capture runtime: aim an orb at a weakened wild creature, lob it along an arc,
// then roll captureChance on arrival. One orb in flight at a time.
import * as THREE from 'three';
import { captureChance, isWeakened, pickCaptureTarget, CAPTURE_RANGE } from './capture.js';
import { createCreature } from './creature.js';
import { addCapturedCreature } from './state.js';
import { SPECIES } from '../data/species.js';
import { elementColor } from '../data/elements.js';

const _flat = new THREE.Vector3();

export function createCaptureSystem(ctx) {
  const orb = new THREE.Group();
  orb.name = 'capture-orb';
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffe9b8', toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), coreMat);
  const haloMat = new THREE.SpriteMaterial({ map: ctx.fx.glowTex, color: '#ffd27a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(1.7);
  const shellMat = new THREE.MeshBasicMaterial({ color: '#fff6dd', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const shell = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 24), shellMat);
  shell.rotation.x = Math.PI / 2;
  orb.add(core, halo, shell);
  orb.visible = false;
  orb.frustumCulled = false;
  ctx.scene.add(orb);

  let orbInFlight = false;
  let flight = null; // { target, t, dur, from, to, arc }
  let trailT = 0;

  const api = {
    forceRoll: null,
    get orbInFlight() { return orbInFlight; },
    get target() { return flight?.target || null; },
    tryCapture, update, canThrow, getPrompt, clear,
    getChance,
  };

  function aimFlat() {
    const d = ctx.player.getAimDir();
    _flat.set(d.x, 0, d.z);
    return _flat;
  }

  function findTarget() {
    const p = ctx.player;
    if (!p || !ctx.enemies) return null;
    return pickCaptureTarget(p.pos, aimFlat(), ctx.enemies.list);
  }

  function getChance(enemy) {
    return enemy ? captureChance(enemy.hp, enemy.maxHp, enemy.elite) : 0;
  }

  function canThrow() {
    if (orbInFlight) return { ok: false, reason: 'An orb is already in flight' };
    const t = findTarget();
    if (!t) return { ok: false, reason: 'No weakened creature in range' };
    return { ok: true, target: t };
  }

  function getPrompt() {
    if (orbInFlight) return null;
    const t = findTarget();
    // Only offer the orb prompt when the target is reasonably close, so the
    // pill does not flicker from a creature 18 m away across the horizon.
    if (!t) return null;
    const d = Math.hypot(t.pos.x - ctx.player.pos.x, t.pos.z - ctx.player.pos.z);
    if (d > CAPTURE_RANGE) return null;
    return `Throw Orb — ${t.name}`;
  }

  function tryCapture() {
    const st = ctx.store.get();
    if (st.mode !== 'playing') return false;
    if (orbInFlight) return false;
    const p = ctx.player;
    if (!p) return false;
    const target = findTarget();
    if (!target) {
      ctx.hud?.toast?.(target === null && ctx.enemies?.list.some((e) => e.alive && e.weakened) ? 'Face a weakened creature within range' : 'Weaken a wild creature first');
      return false;
    }
    const from = p.getFocusPoint();
    from.y += 0.4;
    flight = {
      target, t: 0, dur: 0.6, from,
      to: new THREE.Vector3(target.pos.x, target.pos.y + 0.8 + 0.4 * (target.radius || 0.9), target.pos.z),
      arc: 1.6 + Math.min(3.4, Math.hypot(target.pos.x - p.pos.x, target.pos.z - p.pos.z) * 0.16),
      wobble: 0.14,
    };
    target.captureTarget = true;
    orbInFlight = true;
    orb.visible = true;
    orb.position.copy(from);
    p.playAnim('cast', 0.35);
    ctx.audio?.playSfx('orbThrow');
    ctx.fx?.ring(p.pos, { color: '#ffd27a', radius: 1.3, life: 0.3, y: 0.9 });
    return true;
  }

  function endFlight() {
    flight = null;
    orbInFlight = false;
    orb.visible = false;
  }

  function resolveArc() {
    const f = flight;
    if (!f) return;
    const e = f.target;
    orb.position.copy(f.to);
    if (!e || !e.alive) {
      endFlight();
      return;
    }
    const now = ctx.now || 0;
    const st = ctx.store.get();
    const chance = captureChance(e.hp, e.maxHp, e.elite);
    const roll = api.forceRoll != null ? !!api.forceRoll : Math.random() < chance;
    const focus = new THREE.Vector3(e.pos.x, e.pos.y + 0.9 + 0.5 * (e.radius || 0.9), e.pos.z);

    if (roll) {
      const col = elementColor(e.species.element);
      const name = e.name;
      const speciesId = e.speciesId;
      const level = e.level;
      const elite = e.elite;
      const where2 = { x: e.pos.x, z: e.pos.z };

      // Swirl / absorb FX.
      ctx.fx?.ring(e.pos, { color: '#ffe9b8', radius: 2.4, life: 0.55, from: 0.2 });
      ctx.fx?.ring(e.pos, { color: col, radius: 3.2, life: 0.65, from: 0.2 });
      ctx.fx?.burst(focus, { color: '#fff1cc', count: 26, speed: 5.5, size: 0.42, life: 0.6, gravity: -1.8, up: 0.4 });
      ctx.fx?.pillar({ x: e.pos.x, y: e.pos.y, z: e.pos.z }, { color: col, height: 7, life: 1.1, radius: 0.9 });
      ctx.fx?.trail(focus, col, 0.55, 0.6, 0.1);

      const creature = createCreature(speciesId, Math.max(1, level - 1));
      const where = addCapturedCreature(st, creature);
      st.stats.captures = (st.stats.captures || 0) + 1;

      ctx.enemies.remove(e);
      endFlight();

      ctx.audio?.playSfx('capture');
      ctx.store.emit('capture', { creature, where, name, speciesId, element: SPECIES[speciesId].element, elite, pos: where2 });
    } else {
      const col = elementColor(e.species.element);
      ctx.fx?.ring(e.pos, { color: '#ffb27a', radius: 2.0, life: 0.4, from: 0.3 });
      ctx.fx?.burst(focus, { color: '#ffd0a0', count: 20, speed: 8, size: 0.42, life: 0.5, gravity: 7, up: 0.4 });
      e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * 0.1));
      e.enragedUntil = now + 8;
      e.weakened = isWeakened(e.hp, e.maxHp, e.elite);
      e.captureTarget = false;
      e.alerted = true;
      endFlight();
      ctx.audio?.playSfx('orbFail');
      ctx.labels?.callout?.(focus, 'Enraged!', col);
      ctx.hud?.toast?.(`It broke free! ${e.name} is enraged for 8 s.`);
    }
  }

  function update(dt) {
    if (!orbInFlight || !flight) return;
    const f = flight;
    f.t += dt;
    const u = Math.min(1, f.t / f.dur);
    // Keep homing onto a moving target during flight.
    if (f.target && f.target.alive) {
      f.to.set(f.target.pos.x, f.target.pos.y + 0.8 + 0.4 * (f.target.radius || 0.9), f.target.pos.z);
    }
    const e = u * u * (3 - 2 * u);
    orb.position.lerpVectors(f.from, f.to, e);
    orb.position.y += Math.sin(Math.PI * u) * f.arc;
    orb.rotation.y += dt * 9;
    shell.rotation.z += dt * 5;
    // Soft wobble ticks while the orb travels, matching the spec's throw + wobble cues.
    f.wobble -= dt;
    if (f.wobble <= 0) { f.wobble = 0.16; ctx.audio?.playSfx?.('orbWobble', { volume: 0.35 }); }
    halo.scale.setScalar(1.5 + 0.25 * Math.sin(u * Math.PI * 5));
    trailT -= dt;
    if (trailT <= 0) {
      trailT = 0.035;
      ctx.fx?.trail(orb.position, '#ffe9b8', 0.38, 0.3, 0);
    }
    if (u >= 1) resolveArc();
  }

  function clear() {
    if (flight?.target) flight.target.captureTarget = false;
    endFlight();
    flight = null;
  }

  return api;
}
