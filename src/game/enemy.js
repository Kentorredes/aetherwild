// Wild creature enemy manager: spawning, AI state machine, telegraphed attacks,
// elites, status effects, death and respawn.
import * as THREE from 'three';
import { SPECIES, ENCOUNTERS, ELITE_STATS } from '../data/species.js';
import { REGION_BY_ID, PLAY_RADIUS } from '../data/regions.js';
import { heightAt, waterDepthAt, slopeAt, regionAt, clampToPlayArea } from '../engine/terrain.js';
import { buildCreatureModel, disposeCreatureModel } from './creatureModel.js';
import { isWeakened } from './capture.js';
import { ELEMENTS } from '../data/elements.js';
import { handlingFor, wanderSpeed } from './handling.js';
import { mulberry32, clamp, damp, dampAngle, angleDelta, TAU } from '../engine/math.js';

const MAX_ENEMIES = 22;
const _tmp = { x: 0, z: 0 };
const _focus = new THREE.Vector3();

function faceYaw(dx, dz) { return Math.atan2(-dx, -dz); }

export function createEnemyManager(ctx) {
  const scene = ctx.scene;
  const list = [];
  let nextId = 1;
  let wildRegion = null;
  let wildRng = mulberry32(12345);

  function spawn(speciesId, opts = {}) {
    const sp = SPECIES[speciesId];
    if (!sp) throw new Error(`Unknown species: ${speciesId}`);
    if (list.length >= MAX_ENEMIES) return null;
    const level = clamp(Math.round(opts.level ?? 3), 1, 10);
    const elite = !!(opts.elite ?? sp.elite);
    const region = regionAt(opts.x ?? 0, opts.z ?? 0);
    const x = opts.x ?? 0;
    const z = opts.z ?? 0;
    const maxHp = elite
      ? Math.round(ELITE_STATS.hpBase + ELITE_STATS.hpPerLevel * (level - 1))
      : Math.round(sp.stats.hp * 1.1 ** level);
    const atk = elite
      ? Math.round(ELITE_STATS.atk + (level - 8) * 1.2)
      : Math.round(sp.stats.atk * 0.8 * 1.06 ** (level - 1));

    const model = buildCreatureModel(speciesId);
    scene.add(model.group);

    const enemy = {
      id: nextId++,
      speciesId, species: sp, elite, name: sp.name, level,
      maxHp, hp: maxHp, atk,
      radius: elite ? 1.6 : 0.9,
      pos: new THREE.Vector3(x, heightAt(x, z), z),
      home: new THREE.Vector3(x, heightAt(x, z), z),
      yaw: opts.yaw ?? (faceYaw(-(opts.x ?? 0), -(opts.z ?? 0)) + Math.PI),
      alive: true,
      model, animT: Math.random() * 4,
      state: 'idle', stateUntil: 0,
      aura: null, frozenUntil: 0, fracturedUntil: 0, staggeredUntil: 0, enragedUntil: 0,
      weakened: false, fleeing: false, captureTarget: false,
      alert: false, alerted: false,
      moving: false, movingUntil: 0,
      wander: null, moveT: 1 + Math.random() * 2,
      nextAttackAt: 0,
      ward: 0, wardUntil: 0, bulwarkUsed: false, nextWardAt: 0,
      knock: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      handling: handlingFor(speciesId),
      _prevYaw: undefined,
      hitUntil: 0, _quickAttackAt: 0, plan: null, respawnAt: 0,
      moveSpeed: (elite ? 4.4 : sp.stats.speed * 0.72),
      region, wild: !!opts.wild, eliteRing: null,
      labelHandle: null,
    };

    if (opts.hpPct !== undefined) enemy.hp = Math.max(1, Math.round(maxHp * clamp(opts.hpPct, 0.5, 100) / 100));
    enemy.weakened = isWeakened(enemy.hp, enemy.maxHp, elite);

    // Aura + status shortcuts used by combat/capture/tests.
    enemy.applyAura = (element, duration = 6) => {
      if (!element || element === 'none') return;
      const until = (ctx.now || 0) + duration;
      enemy.aura = { element, until };
    };
    enemy.isFrozen = (t = ctx.now || 0) => t < enemy.frozenUntil;
    enemy.canAct = () => enemy.alive && (ctx.now || 0) >= enemy.frozenUntil && (ctx.now || 0) >= enemy.staggeredUntil;

    enemy.takeDamage = (amount, o = {}) => {
      if (!enemy.alive) return 0;
      const now = ctx.now || 0;
      let dmg = Math.max(0, amount);
      if (enemy.ward > 0 && now < enemy.wardUntil) {
        const absorbed = Math.min(enemy.ward, dmg);
        enemy.ward -= absorbed;
        dmg -= absorbed;
      }
      enemy.hp = Math.max(0, enemy.hp - dmg);
      enemy.hitUntil = now + 0.18;
      enemy.alerted = true;
      if (o.knockback && o.from) {
        const dx = enemy.pos.x - o.from.x, dz = enemy.pos.z - o.from.z;
        const l = Math.hypot(dx, dz) || 1;
        const k = o.knockback * 2.4;
        enemy.knock.x += (dx / l) * k;
        enemy.knock.z += (dz / l) * k;
      }
      if (o.stagger) enemy.staggeredUntil = Math.max(enemy.staggeredUntil, now + o.stagger);
      if (enemy.hp <= 0) die(enemy);
      else {
        enemy.weakened = isWeakened(enemy.hp, enemy.maxHp, enemy.elite);
        if (enemy.weakened && ['idle', 'alert', 'chase'].includes(enemy.state)) { cancelPlan(enemy); enemy.state = 'flee'; }
      }
      return dmg;
    };
    enemy.applyAura = enemy.applyAura;
    enemy.heal = (pct) => { if (enemy.alive) enemy.hp = Math.min(enemy.maxHp, enemy.hp + pct * enemy.maxHp); enemy.weakened = isWeakened(enemy.hp, enemy.maxHp, enemy.elite); };

    if (opts.aura) enemy.aura = { element: opts.aura, until: (ctx.now || 0) + 6 };

    // Elites get a glowing element ring at their feet so they read from afar.
    if (elite) {
      const ringMat = new THREE.MeshBasicMaterial({ color: ELEMENTS[sp.element]?.color || '#ffd27a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 40).rotateX(-Math.PI / 2), ringMat);
      ring.scale.setScalar(enemy.radius * 1.9);
      ring.position.y = 0.09;
      ring.renderOrder = 3;
      model.group.add(ring);
      enemy.eliteRing = ring;
    }

    model.group.position.copy(enemy.pos);
    model.group.rotation.y = enemy.yaw;
    model.animate(enemy.animT, { state: 'idle', move: 0 });
    enemy.labelHandle = ctx.labels?.nameplate?.(enemy) || null;

    list.push(enemy);
    return enemy;
  }

  function cancelPlan(e) {
    if (e.plan) { e.plan.cancelled = true; e.plan = null; }
  }

  function die(e) {
    if (!e.alive) return;
    e.alive = false;
    e.hp = 0;
    e.aura = null;
    e.captureTarget = false;
    e.weakened = false;
    zeroMotion(e);
    cancelPlan(e);
    e.state = 'faint';
    e.stateUntil = Infinity;
    e.respawnAt = (ctx.now || 0) + (e.elite ? 180 : 45);
    e.ward = 0;
    const col = ELEMENTS[e.species.element]?.color || '#ffffff';
    _focus.set(e.pos.x, e.pos.y + 0.9 * e.model.height, e.pos.z);
    ctx.fx?.burst(_focus, { color: col, count: e.elite ? 42 : 18, speed: e.elite ? 10 : 6, size: e.elite ? 0.6 : 0.4, life: 0.6, gravity: 5 });
    ctx.fx?.ring(e.pos, { color: col, radius: e.elite ? 6 : 2.6, life: 0.55 });
    ctx.audio?.playSfx('faint');
    e.model.group.rotation.z = 0;
  }

  function respawn(e) {
    e.alive = true;
    e.hp = e.maxHp;
    e.pos.copy(e.home);
    e.aura = null;
    e.frozenUntil = 0; e.fracturedUntil = 0; e.staggeredUntil = 0; e.enragedUntil = 0;
    e.weakened = false; e.fleeing = false; e.captureTarget = false;
    e.ward = 0; e.bulwarkUsed = false; e.nextWardAt = 0;
    e.state = 'idle'; e.stateUntil = 0; e.alert = false; e.alerted = false; e.plan = null;
    e.nextAttackAt = (ctx.now || 0) + 1;
    e.knock.set(0, 0, 0);
    zeroMotion(e);
    e.respawnAt = 0;
    e.animT = 0;
    e.model.group.rotation.set(0, e.yaw, 0);
    ctx.fx?.ring(e.pos, { color: ELEMENTS[e.species.element]?.color || '#ffffff', radius: e.elite ? 5 : 2.2, life: 0.6 });
  }

  function evict(e) {
    cancelPlan(e);
    e.pos.copy(e.home);
    e.hp = e.maxHp;
    e.aura = null;
    e.ward = 0;
    e.state = 'idle'; e.stateUntil = 0; e.alert = false; e.alerted = false;
    e.weakened = false; e.captureTarget = false;
    zeroMotion(e);
    e.nextAttackAt = (ctx.now || 0) + 1.5;
  }

  function remove(e) {
    const i = list.indexOf(e);
    if (i >= 0) list.splice(i, 1);
    e.alive = false;
    e.state = 'removed';
    cancelPlan(e);
    e.labelHandle?.remove?.();
    e.labelHandle = null;
    if (e.model) {
      e.model.group.removeFromParent();
      disposeCreatureModel(e.model);
    }
    e.eliteRing?.geometry?.dispose?.();
  }

  function clear() {
    for (const e of [...list]) remove(e);
  }

  function byId(id) { return list.find((e) => e.id === id) || null; }

  function nearest(pos, maxDist = Infinity, filter = null) {
    let best = null, bd = maxDist * maxDist;
    for (const e of list) {
      if (!e.alive) continue;
      if (filter && !filter(e)) continue;
      const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d <= bd) { bd = d; best = e; }
    }
    return best;
  }

  function resetLeashNear(pos, radius) {
    for (const e of list) {
      if (!e.alive) continue;
      if (Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) <= radius) {
        e.pos.copy(e.home);
        e.state = 'idle'; e.plan = null; e.alerted = false;
        e.wander = null;
        zeroMotion(e);
        e.pos.y = heightAt(e.pos.x, e.pos.z);
      }
    }
  }

  /** Removes wild spawns of the previous region and populates this one. */
  function spawnRegion(regionId) {
    for (const e of [...list]) if (e.wild) remove(e);
    wildRegion = regionId;
    const reg = REGION_BY_ID[regionId];
    const table = ENCOUNTERS[regionId] || [];
    if (!reg) return;
    let seed = 0;
    for (let i = 0; i < regionId.length; i++) seed = (seed * 31 + regionId.charCodeAt(i)) | 0;
    wildRng = mulberry32(0x9e3779b9 ^ seed);
    const player = ctx.player;
    for (const entry of table) {
      const sp = SPECIES[entry.species];
      let placed = null;
      for (let t = 0; t < 48; t++) {
        const a = wildRng() * TAU;
        const rr = 12 + wildRng() * (reg.radius * 0.78 - 12);
        const x = reg.center.x + Math.cos(a) * rr;
        const z = reg.center.z + Math.sin(a) * rr;
        if (Math.hypot(x, z) > PLAY_RADIUS - 12) continue;
        if (regionAt(x, z) !== regionId) continue;
        if (waterDepthAt(x, z) > 0.12) continue;
        if (slopeAt(x, z) > 0.42) continue;
        if (Math.hypot(x - reg.beacon.x, z - reg.beacon.z) < 9) continue;
        if (player && Math.hypot(x - player.pos.x, z - player.pos.z) < 18) continue;
        placed = { x, z };
        break;
      }
      if (!placed) {
        const a = wildRng() * TAU;
        const rr = Math.min(reg.radius * 0.5, 26);
        placed = { x: reg.center.x + Math.cos(a) * rr, z: reg.center.z + Math.sin(a) * rr };
      }
      spawn(entry.species, { x: placed.x, z: placed.z, level: entry.level, elite: !!entry.elite || sp.elite, wild: true });
    }
  }

  // ---------- Movement helpers ----------
  // Wild creatures steer a horizontal velocity vector instead of teleport-stepping, so heavy
  // species ramp up, coast and arc around turns. Collision rules (water depth 0.75, play
  // radius, prop resolution) are the same as before.
  function zeroMotion(e) {
    e.vel.set(0, 0, 0);
    e._prevYaw = undefined;
  }

  // Accepts a candidate position unless it is deep water, clamping to the play area and
  // sliding around props. Returns true when the position was taken.
  function tryStep(e, mx, mz) {
    if (waterDepthAt(mx, mz) > 0.75) return false;
    _tmp.x = mx; _tmp.z = mz;
    const lim = PLAY_RADIUS - 1;
    const l = Math.hypot(_tmp.x, _tmp.z);
    if (l > lim) { _tmp.x *= lim / l; _tmp.z *= lim / l; }
    ctx.props?.resolveCollisions(_tmp, e.radius * 0.65);
    e.pos.x = _tmp.x; e.pos.z = _tmp.z;
    return true;
  }

  // Integrates e.vel for one frame with axis-separated sliding. Blocked or clamped axes lose
  // their velocity, so a sliding creature cannot cross water, props or the play-area edge,
  // and does not jitter against them.
  function stepVelocity(e, dt) {
    const ox = e.pos.x, oz = e.pos.z;
    const nx = ox + e.vel.x * dt, nz = oz + e.vel.z * dt;
    let ok = tryStep(e, nx, nz);
    if (!ok) {
      e.pos.x = ox; e.pos.z = oz;
      ok = tryStep(e, nx, oz);
      if (!ok) {
        e.pos.x = ox; e.pos.z = oz;
        ok = tryStep(e, ox, nz);
      }
    }
    if (ok) {
      e.pos.y = heightAt(e.pos.x, e.pos.z);
      e.vel.x = (e.pos.x - ox) / dt;
      e.vel.z = (e.pos.z - oz) / dt;
    } else {
      e.vel.x = 0; e.vel.z = 0;
    }
    return ok;
  }

  function moveToward(e, tx, tz, speed, dt) {
    const H = e.handling;
    const dx = tx - e.pos.x, dz = tz - e.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      e.vel.x = damp(e.vel.x, 0, H.brake, dt);
      e.vel.z = damp(e.vel.z, 0, H.brake, dt);
      return false;
    }
    const ux = dx / d, uz = dz / d;
    // Ease off the throttle over the last 1.2 m so creatures settle onto their spot instead
    // of orbiting it.
    const arrive = Math.min(1, d / 1.2);
    e.vel.x = damp(e.vel.x, ux * speed * arrive, H.accel, dt);
    e.vel.z = damp(e.vel.z, uz * speed * arrive, H.accel, dt);
    const ok = stepVelocity(e, dt);
    if (ok) {
      // Turn toward the direction actually travelled, so momentum shows as a turning arc.
      const vl = Math.hypot(e.vel.x, e.vel.z);
      if (vl > 0.05) e.yaw = dampAngle(e.yaw, faceYaw(e.vel.x / vl, e.vel.z / vl), H.turn, dt);
      e.moving = true;
    }
    return ok;
  }

  // Brakes leftover momentum when the creature is not steering this frame (attacks, recover,
  // alert, idle pauses after wandering).
  function coast(e, dt) {
    const H = e.handling;
    e.vel.x = damp(e.vel.x, 0, H.brake, dt);
    e.vel.z = damp(e.vel.z, 0, H.brake, dt);
    if (Math.abs(e.vel.x) < 0.02) e.vel.x = 0;
    if (Math.abs(e.vel.z) < 0.02) e.vel.z = 0;
    if (e.vel.x !== 0 || e.vel.z !== 0) stepVelocity(e, dt);
  }

  // ---------- Attack resolution ----------
  function resolvePlan(e, plan) {
    if (!e.alive || e.plan !== plan || plan.cancelled) return;
    const now = ctx.now || 0;
    const player = ctx.player;
    const pdx = player.pos.x - e.pos.x, pdz = player.pos.z - e.pos.z;
    const pd = Math.hypot(pdx, pdz) || 1;
    const element = e.species.element;
    const atkNow = e.atk * (now < e.enragedUntil ? 1.15 : 1);
    const hit = (mult, fromPos = e.pos) => ctx.combat?.hurtPlayer(atkNow * mult, { element, fromPos });
    e.plan = null;
    switch (plan.type) {
      case 'melee': {
        e.state = 'attack';
        e.stateUntil = now + 0.28;
        e.yaw = faceYaw(pdx, pdz);
        const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
        const dot = (pdx * fx + pdz * fz) / pd;
        const reach = e.species.attack.range + 0.95;
        const halfArc = (e.species.attack.arc || 1.6) / 2 + 0.3;
        if (pd <= reach && dot > Math.cos(halfArc)) hit(plan.mult ?? 0.95);
        ctx.fx?.slash(e.pos, e.yaw, { color: ELEMENTS[element].color, range: reach, arc: 1.6, y: 0.9 });
        ctx.audio?.playSfx('attack', { pitch: 0.85, volume: 0.5 });
        e.nextAttackAt = now + (plan.recover ?? 1.0);
        break;
      }
      case 'shoot': {
        e.state = 'recover';
        e.stateUntil = now + 1.0;
        const from = new THREE.Vector3(e.pos.x + (pdx / pd) * 0.9, e.pos.y + 1.15, e.pos.z + (pdz / pd) * 0.9);
        const dir = new THREE.Vector3(player.pos.x - from.x, (player.pos.y + 0.9) - from.y, player.pos.z - from.z).normalize();
        const count = plan.count || 1;
        const spread = plan.spread || 0;
        const col = e.species.attack.proj?.color || ELEMENTS[element].color;
        const baseYaw = Math.atan2(dir.x, dir.z);
        for (let i = 0; i < count; i++) {
          const a = count === 1 ? 0 : -spread + (2 * spread) * (i / (count - 1));
          const ang = baseYaw + a;
          const hl = Math.hypot(dir.x, dir.z) || 1;
          const d2 = new THREE.Vector3(Math.sin(ang) * hl, dir.y, Math.cos(ang) * hl).normalize();
          ctx.projectiles.spawnEnemyProjectile({
            from: from.clone(), dir: d2, speed: plan.speed ?? 12, damage: atkNow * (plan.mult ?? 0.85),
            element, radius: plan.radius ?? 0.5, color: col,
          });
        }
        ctx.audio?.playSfx('attack', { pitch: 1.1, volume: 0.45 });
        e.nextAttackAt = now + (plan.recover ?? 1.45);
        break;
      }
      case 'stomp': {
        e.state = 'recover';
        e.stateUntil = now + 1.2;
        if (Math.hypot(pdx, pdz) <= plan.radius + 0.4) hit(plan.mult ?? 1.3);
        ctx.fx?.ring(e.pos, { color: '#ff7a2a', radius: plan.radius, life: 0.55, from: 0.3 });
        ctx.fx?.burst({ x: e.pos.x, y: e.pos.y + 0.4, z: e.pos.z }, { color: '#ff8a3a', count: 28, speed: 11, size: 0.6, life: 0.6, gravity: 4, up: 0.1 });
        ctx.audio?.playSfx('hit', { low: true });
        e.nextAttackAt = now + (plan.cooldown ?? 2.4);
        break;
      }
      case 'circle': {
        e.state = 'recover';
        e.stateUntil = now + (plan.recover ?? 1.4);
        const gy = heightAt(plan.x, plan.z);
        if (Math.hypot(player.pos.x - plan.x, player.pos.z - plan.z) <= plan.radius + 0.35) hit(plan.mult ?? 1.5, { x: plan.x, z: plan.z });
        ctx.fx?.ring({ x: plan.x, y: gy, z: plan.z }, { color: plan.color, radius: plan.radius, life: 0.55, from: 0.35 });
        ctx.fx?.burst({ x: plan.x, y: gy + 0.5, z: plan.z }, { color: plan.color, count: 24, speed: 9, size: 0.55, life: 0.55, gravity: 4, up: 0.3 });
        ctx.audio?.playSfx('reaction', { volume: 0.45 });
        e.nextAttackAt = now + (plan.cooldown ?? 2.6);
        break;
      }
      case 'charge': {
        e.state = 'dash';
        e.stateUntil = now + 0.42;
        plan.hit = false;
        e.yaw = faceYaw(plan.dir.x, plan.dir.z);
        ctx.audio?.playSfx('dodge', { volume: 0.5 });
        break;
      }
      default: break;
    }
  }

  function startAttack(e, now) {
    const player = ctx.player;
    const sp = e.species;
    // Attacks play out in place: clear leftover momentum so telegraphs stay where they were
    // drawn and a dash never inherits chase velocity.
    zeroMotion(e);
    const dx = player.pos.x - e.pos.x, dz = player.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const ux = dx / dist, uz = dz / dist;
    const col = ELEMENTS[sp.element]?.color || '#ff5533';

    const setPlan = (type, dur, extra = {}) => {
      const plan = { type, cancelled: false, ...extra };
      e.plan = plan;
      e.state = 'windup';
      e.stateUntil = now + dur;
      e.yaw = faceYaw(ux, uz);
      return plan;
    };

    if (!e.elite) {
      if (sp.attack.kind === 'melee') {
        const plan = setPlan('melee', 0.55, { mult: 0.95, recover: 0.95 });
        ctx.projectiles.telegraphLine({ pos: e.pos, dir: { x: ux, z: uz }, length: sp.attack.range + 1.3, width: 1.5, duration: 0.55, color: col, onDone: () => resolvePlan(e, plan) });
      } else {
        const plan = setPlan('shoot', 0.62, { mult: 0.85, speed: Math.max(10, (sp.attack.proj?.speed ?? 22) * 0.52), radius: sp.attack.proj?.radius ?? 0.5, recover: 1.45 });
        ctx.projectiles.telegraphLine({ pos: e.pos, dir: { x: ux, z: uz }, length: 9, width: 0.9, duration: 0.62, color: col, onDone: () => resolvePlan(e, plan) });
      }
      return;
    }

    if (e.speciesId === 'cinderox') {
      if (dist < 5.2 && Math.random() < 0.5) {
        const plan = setPlan('stomp', 0.85, { radius: 5.4, mult: 1.3, cooldown: 2.4 });
        ctx.projectiles.telegraphCircle({ pos: e.pos, radius: 5.4, duration: 0.85, color: '#ff7a2a', follow: e.pos, onDone: () => resolvePlan(e, plan) });
      } else {
        const plan = setPlan('charge', 0.85, { dir: { x: ux, z: uz } });
        ctx.projectiles.telegraphLine({ pos: e.pos, dir: { x: ux, z: uz }, length: 14, width: 2.6, duration: 0.85, color: '#ff5533', onDone: () => resolvePlan(e, plan) });
        ctx.audio?.playSfx('skill', { low: true, volume: 0.4 });
      }
    } else if (e.speciesId === 'glacierne') {
      if (dist < 6.5) {
        const plan = setPlan('circle', 1.0, { x: player.pos.x, z: player.pos.z, radius: 5.4, mult: 1.45, color: '#8fe3ff', recover: 1.5, cooldown: 2.8 });
        ctx.projectiles.telegraphCircle({ pos: player.pos, radius: 5.4, duration: 1.0, color: '#8fe3ff', onDone: () => resolvePlan(e, plan) });
      } else {
        const plan = setPlan('shoot', 0.85, { count: 5, spread: 0.5, mult: 0.72, speed: 11, radius: 0.6, recover: 1.55 });
        ctx.projectiles.telegraphLine({ pos: e.pos, dir: { x: ux, z: uz }, length: 12, width: 3, duration: 0.85, color: '#8fe3ff', onDone: () => resolvePlan(e, plan) });
      }
    } else if (e.speciesId === 'voltaroc') {
      if (dist < 12 && Math.random() < 0.6) {
        e.state = 'recover'; e.stateUntil = now + 1.25; e.nextAttackAt = now + 2.5;
        e.yaw = faceYaw(ux, uz);
        const pvx = player.vel?.x || 0, pvz = player.vel?.z || 0;
        for (let i = 0; i < 3; i++) {
          const ox = player.pos.x + pvx * 0.22 * i + (i === 1 ? -2.2 : i === 2 ? 2.2 : 0);
          const oz = player.pos.z + pvz * 0.22 * i + (i === 1 ? 1.8 : i === 2 ? -1.8 : 0);
          const spot = { x: ox, z: oz, y: heightAt(ox, oz) };
          ctx.projectiles.telegraphCircle({ pos: spot, radius: 2.5, duration: 0.9, color: '#b57bff', onDone: () => {
            if (!e.alive) return;
            if (Math.hypot(player.pos.x - spot.x, player.pos.z - spot.z) <= 2.85) ctx.combat?.hurtPlayer(e.atk * 1.15, { element: sp.element, fromPos: spot });
            ctx.fx?.ring(spot, { color: col, radius: 2.6, life: 0.42, from: 0.3 });
            ctx.fx?.burst({ x: spot.x, y: spot.y + 0.4, z: spot.z }, { color: col, count: 16, speed: 8, size: 0.5, life: 0.45, gravity: 3 });
            ctx.audio?.playSfx('reaction', { volume: 0.4 });
          } });
        }
        ctx.audio?.playSfx('skill', { pitch: 1.3, volume: 0.35 });
      } else {
        const plan = setPlan('shoot', 0.6, { count: 3, spread: 0.32, mult: 0.8, speed: 14, radius: 0.5, recover: 1.25 });
        ctx.projectiles.telegraphLine({ pos: e.pos, dir: { x: ux, z: uz }, length: 12, width: 1.6, duration: 0.6, color: col, onDone: () => resolvePlan(e, plan) });
      }
    } else {
      const plan = setPlan('circle', 1.0, { x: player.pos.x, z: player.pos.z, radius: 3.9, mult: 1.5, color: '#f0b545', recover: 1.45, cooldown: 2.7 });
      ctx.projectiles.telegraphCircle({ pos: player.pos, radius: 3.9, duration: 1.0, color: '#f0b545', onDone: () => resolvePlan(e, plan) });
    }
  }

  function attackRange(e) {
    if (!e.elite) return e.species.attack.kind === 'melee' ? e.species.attack.range + 0.25 : 10.5;
    switch (e.speciesId) {
      case 'cinderox': return 6.8;
      case 'glacierne': return 12.5;
      case 'voltaroc': return 12;
      default: return 4.4;
    }
  }

  // ---------- Per-enemy AI ----------
  function updateEnemy(e, dt, now) {
    const player = ctx.player;
    e.animT += dt;
    e.moving = false;

    if (!e.alive) {
      zeroMotion(e);
      if (now >= e.respawnAt) {
        const d = Math.hypot(player.pos.x - e.home.x, player.pos.z - e.home.z);
        if (d > 30 || now >= e.respawnAt + 25) respawn(e);
      }
      e.model.animate(e.animT, { state: 'faint', move: 0, lean: 0 });
      e.model.group.position.copy(e.pos);
      e.eliteRing && (e.eliteRing.visible = false);
      return;
    }

    // Aura expiry.
    if (e.aura && now >= e.aura.until) e.aura = null;

    // Knockback impulse.
    if (e.knock.x !== 0 || e.knock.z !== 0) {
      e.pos.x += e.knock.x * dt;
      e.pos.z += e.knock.z * dt;
      clampToPlayArea(e.pos);
      ctx.props?.resolveCollisions(e.pos, e.radius * 0.6);
      const k = Math.exp(-9 * dt);
      e.knock.x *= k; e.knock.z *= k;
      if (Math.abs(e.knock.x) < 0.05) e.knock.x = 0;
      if (Math.abs(e.knock.z) < 0.05) e.knock.z = 0;
      e.pos.y = heightAt(e.pos.x, e.pos.z);
    }

    // Frozen (Bind).
    if (now < e.frozenUntil) {
      if (e.state !== 'frozen') {
        if (e.state === 'windup') ctx.labels?.toast?.('Interrupted!');
        cancelPlan(e);
        e.state = 'frozen';
      }
      zeroMotion(e);
      e.model.animate(e.animT, { state: 'idle', move: 0, lean: 0 });
      e.model.group.position.copy(e.pos);
      e.model.group.rotation.y = e.yaw + Math.sin(now * 40) * 0.015;
      return;
    }
    if (e.state === 'frozen') { e.state = e.weakened ? 'flee' : 'chase'; e.model.group.rotation.y = e.yaw; }

    // Staggered.
    if (now < e.staggeredUntil) {
      if (e.state !== 'staggered') { cancelPlan(e); e.state = 'staggered'; }
      zeroMotion(e);
      e.model.animate(e.animT, { state: 'hit', move: 0, lean: 0 });
      e.model.group.position.copy(e.pos);
      e.model.group.rotation.y = e.yaw;
      return;
    }
    if (e.state === 'staggered') e.state = e.weakened ? 'flee' : 'chase';

    // Elites enrage briefly when an orb fails (capture fail adds enragedUntil).
    e.enraged = now < e.enragedUntil;
    e.weakened = isWeakened(e.hp, e.maxHp, e.elite);

    // Runewarden bulwark at half HP.
    if (e.speciesId === 'runewarden' && !e.bulwarkUsed && e.hp < e.maxHp * 0.55 && now >= e.nextWardAt) {
      e.bulwarkUsed = true;
      e.ward = e.maxHp * 0.3;
      e.wardUntil = now + 5;
      ctx.fx?.ring(e.pos, { color: '#f0b545', radius: e.radius * 2.6, life: 0.6 });
      ctx.labels?.callout?.(e.pos, 'Bulwark', '#f0b545');
      ctx.audio?.playSfx('shield', { volume: 0.6 });
    }

    const pdx = player.pos.x - e.pos.x, pdz = player.pos.z - e.pos.z;
    const pdist = Math.hypot(pdx, pdz) || 1;

    // A capture target stops acting while an orb is inbound.
    if (e.captureTarget && e.state !== 'faint') {
      zeroMotion(e);
      e.model.animate(e.animT, { state: 'idle', move: 0, lean: 0 });
      e.model.group.position.copy(e.pos);
      e.model.group.rotation.y = dampAngle(e.model.group.rotation.y, faceYaw(pdx, pdz), 6, dt);
      return;
    }

    switch (e.state) {
      case 'idle': {
        e.moveT -= dt;
        if (e.wander) {
          const wd = Math.hypot(e.wander.x - e.pos.x, e.wander.z - e.pos.z);
          if (wd < 0.7 || e.moveT <= 0) e.wander = null;
          else moveToward(e, e.wander.x, e.wander.z, wanderSpeed(e.handling), dt);
        }
        if (!e.wander && e.moveT <= 0) {
          e.moveT = 2.5 + Math.random() * 3.5;
          e.wander = { x: e.home.x + (Math.random() - 0.5) * 11, z: e.home.z + (Math.random() - 0.5) * 11 };
        }
        if (pdist < 10) e.yaw = dampAngle(e.yaw, faceYaw(pdx, pdz), 3, dt);
        if (pdist < 14 || e.alerted) {
          e.alerted = false;
          e.wander = null;
          e.state = 'alert';
          e.stateUntil = now + 0.35;
          e.yaw = faceYaw(pdx, pdz);
          e._prevYaw = undefined; // the alert snap is not a turn; don't bank for it
          ctx.audio?.playSfx('uiHover', { volume: 0.22 });
          ctx.labels?.callout?.(e.pos, '!', '#ffd27a');
        }
        break;
      }
      case 'alert': {
        e.yaw = faceYaw(pdx, pdz);
        if (now >= e.stateUntil) e.state = e.weakened ? 'flee' : 'chase';
        break;
      }
      case 'chase': {
        const dHome = Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z);
        if (dHome > 45) { evict(e); break; }
        if (e.weakened) { e.state = 'flee'; break; }
        const range = attackRange(e);
        e.yaw = dampAngle(e.yaw, faceYaw(pdx, pdz), e.handling.turn, dt);
        if (now >= e.nextAttackAt) {
          if (pdist <= range + 0.6) { startAttack(e, now); break; }
        }
        if (pdist > range * 0.86) moveToward(e, player.pos.x, player.pos.z, e.moveSpeed, dt);
        break;
      }
      case 'flee': {
        if (!e.weakened) { e.state = 'chase'; break; }
        const dHome = Math.hypot(e.pos.x - e.home.x, e.pos.z - e.home.z);
        if (dHome > 55) { // don't run forever: circle near home edge
          e.yaw = faceYaw(pdx, pdz);
        } else {
          const ax = -pdx / pdist, az = -pdz / pdist;
          // tangent bias keeps them skirting around the player instead of running into walls
          const tx = e.pos.x + (ax - az * 0.35) * 5, tz = e.pos.z + (az + ax * 0.35) * 5;
          const moved = moveToward(e, tx, tz, e.moveSpeed * 0.8, dt);
          if (!moved) moveToward(e, e.pos.x + (-az) * 5, e.pos.z + ax * 5, e.moveSpeed * 0.8, dt);
        }
        if (pdist < 2.5 && now >= e.nextAttackAt) {
          e.nextAttackAt = now + 1.7;
          e.yaw = faceYaw(pdx, pdz);
          ctx.combat?.hurtPlayer(e.atk * (now < e.enragedUntil ? 1.15 : 1) * 0.6, { element: e.species.element, fromPos: e.pos });
          ctx.fx?.slash(e.pos, e.yaw, { color: '#ffd27a', range: 2.2, arc: 1.4, y: 0.8 });
          e.hitUntil = 0; e._quickAttackAt = now;
        }
        break;
      }
      case 'windup': {
        if (e.plan?.type !== 'charge' && e.plan?.type !== 'circle') e.yaw = dampAngle(e.yaw, faceYaw(pdx, pdz), 4, dt);
        break;
      }
      case 'attack': {
        if (now >= e.stateUntil) { e.state = 'recover'; e.stateUntil = now + 0.25; }
        break;
      }
      case 'dash': {
        const plan = e.plan;
        if (!plan || plan.cancelled) { e.state = 'recover'; e.stateUntil = now + 0.9; e.nextAttackAt = now + 2.2; break; }
        const step = 30 * dt;
        e.pos.x += plan.dir.x * step;
        e.pos.z += plan.dir.z * step;
        clampToPlayArea(e.pos);
        ctx.props?.resolveCollisions(e.pos, e.radius * 0.6);
        e.pos.y = heightAt(e.pos.x, e.pos.z);
        e.yaw = faceYaw(plan.dir.x, plan.dir.z);
        e.moving = true;
        if (Math.random() < dt * 30) ctx.fx?.trail({ x: e.pos.x, y: e.pos.y + 1.0, z: e.pos.z }, '#ff8a4a', 0.9, 0.35, 0.35);
        if (!plan.hit) {
          const cdx = player.pos.x - e.pos.x, cdz = player.pos.z - e.pos.z;
          if (Math.hypot(cdx, cdz) < 2.2 && Math.abs(player.pos.y - e.pos.y) < 2.4) {
            plan.hit = true;
            ctx.combat?.hurtPlayer(e.atk * 1.35, { element: e.species.element, fromPos: e.pos });
          }
        }
        if (now >= e.stateUntil) {
          e.state = 'recover'; e.stateUntil = now + 1.0; e.nextAttackAt = now + 2.4; e.plan = null;
        }
        break;
      }
      case 'recover': {
        e.yaw = dampAngle(e.yaw, faceYaw(pdx, pdz), e.handling.turn, dt);
        if (now >= e.stateUntil) e.state = e.weakened ? 'flee' : 'chase';
        break;
      }
      default: {
        e.state = 'idle';
      }
    }

    // Brake and slide leftover momentum on frames where the creature did not steer.
    if (!e.moving) coast(e, dt);

    // Slow regen for non-elite stragglers out of combat keeps the world lively.
    if (e.state === 'idle' && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.03 * dt);

    // ---------- Presentation ----------
    const H = e.handling;
    const sp = Math.hypot(e.vel.x, e.vel.z);
    let ast = 'idle', move = 0;
    if (now < e.hitUntil || now < (e._quickAttackAt || 0) + 0.2) ast = 'hit';
    else if (e.state === 'windup') ast = 'cast';
    else if (e.state === 'attack' || e.state === 'dash') ast = 'attack';
    else if (sp > 0.25) { ast = 'run'; move = clamp(sp / Math.max(0.1, e.moveSpeed), 0, 1); }
    // Bank into turns: normalise the yaw rate by the species' own turn rate so a Runewarden
    // and a Sparkit both reach full lean at their own full turn speed.
    const yr = e._prevYaw === undefined ? 0 : angleDelta(e._prevYaw, e.yaw) / Math.max(dt, 1e-4);
    e._prevYaw = e.yaw;
    const lean = ast === 'run' ? clamp(yr / Math.max(H.turn, 1), -1, 1) * 0.24 : 0;
    e.model.animate(e.animT, { state: ast, move, lean });
    e.model.group.position.copy(e.pos);
    // Distance cull: nameplates already fade out at 48 m, so stop drawing the model a
    // little beyond that. Keeps a full regional population from blowing the draw-call
    // budget when the whole valley is in view; far creatures still simulate normally.
    if (ctx.camera) {
      const cdx = e.pos.x - ctx.camera.position.x, cdz = e.pos.z - ctx.camera.position.z;
      e.model.group.visible = cdx * cdx + cdz * cdz < 52 * 52;
    }
    // While attacking in place face the player smoothly; movement already turned us.
    if (!e.moving && e.state !== 'dash' && e.state !== 'frozen') e.model.group.rotation.y = e.yaw;
    else e.model.group.rotation.y = e.yaw;
    if (e.eliteRing) {
      e.eliteRing.visible = true;
      e.eliteRing.material.opacity = 0.45 + 0.25 * Math.sin(now * 3 + e.id);
      const s = e.radius * 1.9 * (1 + 0.04 * Math.sin(now * 4 + e.id));
      e.eliteRing.scale.setScalar(s);
    }
  }

  function update(dt) {
    if (dt <= 0) return;
    const now = ctx.now || 0;
    for (const e of list) updateEnemy(e, dt, now);

    // Soft separation so creatures never stack on top of each other.
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = ((min - d) / d) * 0.5;
          const wA = b.elite && !a.elite ? 0.15 : a.elite && !b.elite ? 0.85 : 0.5;
          a.pos.x -= dx * push * wA * 2; a.pos.z -= dz * push * wA * 2;
          b.pos.x += dx * push * (1 - wA) * 2; b.pos.z += dz * push * (1 - wA) * 2;
        }
      }
    }
  }

  return {
    spawn, spawnRegion, update, remove, resetLeashNear, nearest, byId, clear,
    list,
    get wildRegion() { return wildRegion; },
  };
}
