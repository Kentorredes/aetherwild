// Third-person player controller: movement, orbit camera, Genshin-style
// traversal (sprint, jump, glide, climb, swim, dodge) and one stamina wheel.
import * as THREE from 'three';
import { heightAt, slopeAt, waterDepthAt, clampToPlayArea, regionAt } from '../engine/terrain.js';
import { WATER_LEVEL, SPAWN } from '../data/regions.js';
import { canGlide, shouldSwimRespawn, staminaTick, STAMINA, DODGE, SWIM_DEPTH } from './traversal.js';
import { handlingFor, jumpVelocity, sprintSpeed, glideTurn } from './handling.js';
import { buildCreatureModel, disposeCreatureModel } from './creatureModel.js';
import { damp, dampAngle, clamp, angleDelta } from '../engine/math.js';
import { TOUCH_LOOK_GAIN } from '../engine/touchMath.js';

const SENS = 0.0024;
const CAM_DIST = 6.5;
const SHIFT_CODES = ['ShiftLeft', 'ShiftRight'];

const _target = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _focus = new THREE.Vector3();

export function createPlayer(ctx) {
  const group = new THREE.Group();
  group.name = 'player';
  ctx.scene.add(group);

  const player = {
    group,
    pos: new THREE.Vector3(SPAWN.x, heightAt(SPAWN.x, SPAWN.z), SPAWN.z),
    vel: new THREE.Vector3(),
    yaw: Math.PI, // facing -Z... heading north toward the Heartfield beacon
    state: 'ground',
    stamina: STAMINA.max,
    staminaSinceUse: 99,
    staminaVisibleUntil: 0,
    safePos: { x: SPAWN.x, z: SPAWN.z },
    cameraYaw: 0,
    cameraPitch: 0.28,
    camDist: CAM_DIST,
    dodgeUntil: 0,
    invulnUntil: 0,
    attackLockUntil: 0,
    lockUntil: 0,
    lockKind: null,
    animOverride: null,
    animOverrideUntil: 0,
    activeModel: null,
    activeCreature: null,
    dodgeDir: new THREE.Vector3(0, 0, -1),
    lastRegion: regionAt(SPAWN.x, SPAWN.z),
    _time: 0,
    _animT: 0,
    _coyote: 0,
    _shiftWasDown: false,
    _shiftDownAt: -10,
    _stepTimer: 0,
    _safeTimer: 0,
    _squash: 0,
    _lean: 0,
    _pitch: 0,
    _yawRate: 0,
    _yawPrev: null,
    _prevSpeed: 0,
    _snapCamera: true,
    _gliding: false,
    _fov: 62,
    _activateCbs: [],
    _spaceBuf: 0,
    _jumpHeld: false,
  };

  player.activeCreature = function () {
    const st = ctx.store.get();
    return st.party[st.activeIndex] || null;
  };

  player.onActivate = (cb) => { player._activateCbs.push(cb); return () => { const i = player._activateCbs.indexOf(cb); if (i >= 0) player._activateCbs.splice(i, 1); }; };

  player.setActiveCreature = function (creature) {
    if (player.activeModel) {
      group.remove(player.activeModel.group);
      disposeCreatureModel(player.activeModel);
      player.activeModel = null;
    }
    player.activeCreatureRef = creature;
    if (!creature) return;
    const model = buildCreatureModel(creature.speciesId);
    model.group.position.set(0, 0, 0);
    group.add(model.group);
    player.activeModel = model;
    player._animT = 0;
    for (const cb of player._activateCbs) cb(creature);
  };

  player.teleport = function (x, z, y) {
    const px = x;
    const pz = z;
    const py = y ?? Math.max(heightAt(px, pz), waterDepthAt(px, pz) > SWIM_DEPTH ? WATER_LEVEL - 0.55 : -Infinity);
    player.pos.set(px, py, pz);
    player.vel.set(0, 0, 0);
    clampToPlayArea(player.pos);
    const depth = waterDepthAt(player.pos.x, player.pos.z);
    player.state = depth > SWIM_DEPTH ? 'swim' : 'ground';
    if (player.state === 'ground') player.pos.y = heightAt(player.pos.x, player.pos.z);
    player._coyote = 0;
    player._snapCamera = true;
    player._squash = 0; player._lean = 0; player._pitch = 0; player._yawRate = 0; player._prevSpeed = 0;
    player._yawPrev = player.yaw;
    if (depth <= 0.2 && slopeAt(px, pz) < 0.5) player.safePos = { x: player.pos.x, z: player.pos.z };
    player._checkRegion();
  };

  player.isInvulnerable = () => player._time < player.invulnUntil;
  player.isLocked = () => player._time < player.lockUntil;
  player.getAimDir = () => new THREE.Vector3(-Math.sin(player.cameraYaw), 0, -Math.cos(player.cameraYaw));
  player.getFacingDir = () => new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  player.getFocusPoint = (out = new THREE.Vector3()) => out.set(player.pos.x, player.pos.y + 1.35, player.pos.z).clone();
  player.lockControl = (seconds, kind = 'cast') => {
    player.lockUntil = Math.max(player.lockUntil, player._time + seconds);
    player.lockKind = kind;
  };
  player.playAnim = (state, seconds = 0.3) => {
    player.animOverride = state;
    player.animOverrideUntil = player._time + seconds;
  };

  player._checkRegion = function () {
    const reg = regionAt(player.pos.x, player.pos.z);
    if (reg !== player.lastRegion) {
      player.lastRegion = reg;
      ctx.onRegionChange?.(reg);
    }
  };

  function respawnFromWater() {
    const s = player.safePos;
    player.pos.set(s.x, heightAt(s.x, s.z), s.z);
    player.vel.set(0, 0, 0);
    player.stamina = 35;
    player.staminaSinceUse = 0;
    player.state = 'ground';
    player._snapCamera = true;
    ctx.fx?.ring(player.pos, { color: '#bfe8ff', radius: 2.4, life: 0.5 });
    ctx.hud?.toast?.('You were pulled back to safe ground');
  }

  function tryDodge(dx, dz) {
    if (player.state === 'dodge' || player.state === 'climb' || player.state === 'swim') return false;
    if (player.stamina < DODGE.cost) return false;
    player.stamina -= DODGE.cost;
    player.staminaSinceUse = 0;
    player.staminaVisibleUntil = player._time + 1.6;
    let ux = dx, uz = dz;
    const len = Math.hypot(ux, uz);
    if (len > 0.01) { ux /= len; uz /= len; } else { ux = -Math.sin(player.yaw); uz = -Math.cos(player.yaw); }
    player.dodgeDir.set(ux, 0, uz);
    player.state = 'dodge';
    player.dodgeUntil = player._time + DODGE.duration;
    player.invulnUntil = Math.max(player.invulnUntil, player._time + DODGE.iframes);
    player.yaw = Math.atan2(-ux, -uz);
    ctx.audio?.playSfx('dodge');
    ctx.fx?.ring(player.pos, { color: '#dff3ff', radius: 1.5, life: 0.25, y: 0.4 });
    return true;
  }

  // Leaves the dodge carrying the dash's tail speed along the dodge direction, so momentum
  // continues smoothly into the normal controller and then brakes — no stale pre-dodge run or
  // mid-air velocity resumes when the dodge ends.
  function endDodgeGround(H) {
    const gh = heightAt(player.pos.x, player.pos.z);
    const depth = Math.max(0, WATER_LEVEL - gh);
    if (depth > SWIM_DEPTH) { player.vel.set(0, 0, 0); player.state = 'swim'; return; }
    const tail = (H?.dodgeSpeed ?? DODGE.speed) * 0.55;
    player.vel.set(player.dodgeDir.x * tail, 0, player.dodgeDir.z * tail);
    if (player.pos.y <= gh + 0.25) { player.pos.y = gh; player.state = 'ground'; }
    else { player.vel.y = -9; player.state = 'air'; } // keep the dodge's 9 m/s descent into free fall
  }

  player.update = function (dt) {
    if (dt <= 0) return;
    player._time += dt;
    const now = player._time;
    const input = ctx.input;
    const st = ctx.store.get();

    // ---------- Camera look ----------
    // Pointer-locked mouse look and touch drag-to-look use separate delta channels and gains:
    // the mouse keeps the desktop sensitivity even when touch mode is on (touchscreen laptop),
    // while finger drags use their own gain so a 180° turn fits a phone screen.
    if (input?.locked) {
      player.cameraYaw -= (input.mouse.dx || 0) * SENS;
      player.cameraPitch = clamp(player.cameraPitch + (input.mouse.dy || 0) * SENS, -0.55, 1.15);
    }
    if (input?.touchLook) {
      const td = input.touchLookDelta;
      player.cameraYaw -= (td?.dx || 0) * TOUCH_LOOK_GAIN;
      player.cameraPitch = clamp(player.cameraPitch + (td?.dy || 0) * TOUCH_LOOK_GAIN, -0.55, 1.15);
    } else if (input && !input.lookActive) {
      // Keyboard camera fallback when pointer lock is not active (Q/E are skills, so use arrows).
      if (input.isDown('ArrowLeft')) player.cameraYaw += 1.8 * dt;
      if (input.isDown('ArrowRight')) player.cameraYaw -= 1.8 * dt;
      if (input.isDown('ArrowUp')) player.cameraPitch = clamp(player.cameraPitch - 1.2 * dt, -0.55, 1.15);
      if (input.isDown('ArrowDown')) player.cameraPitch = clamp(player.cameraPitch + 1.2 * dt, -0.55, 1.15);
    }

    // ---------- Input direction ----------
    const ix = (input?.isDown('KeyD') ? 1 : 0) - (input?.isDown('KeyA') ? 1 : 0) + (input?.axis?.x || 0);
    const iz = (input?.isDown('KeyW') ? 1 : 0) - (input?.isDown('KeyS') ? 1 : 0) + (input?.axis?.y || 0);
    const moving = ix !== 0 || iz !== 0;
    let dirX = 0, dirZ = 0;
    if (moving) {
      const fx = -Math.sin(player.cameraYaw), fz = -Math.cos(player.cameraYaw);
      const rx = Math.cos(player.cameraYaw), rz = -Math.sin(player.cameraYaw);
      dirX = fx * iz + rx * ix;
      dirZ = fz * iz + rz * ix;
      const l = Math.hypot(dirX, dirZ) || 1;
      dirX /= l; dirZ /= l;
    }

    const shiftHeld = SHIFT_CODES.some((c) => input?.isDown(c));      // physical or virtual: sprint
    const shiftPhys = SHIFT_CODES.some((c) => input?.keys?.has(c));   // physical only: tap-dodge
    if (shiftPhys && !player._shiftWasDown) player._shiftDownAt = now;
    if (!shiftPhys && player._shiftWasDown) {
      const dur = now - player._shiftDownAt;
      if (dur < DODGE.tapMax) tryDodge(dirX, dirZ);
    }
    player._shiftWasDown = shiftPhys;
    if (input?.consumePressed('TouchDodge')) tryDodge(dirX, dirZ);

    const spacePressed = input?.consumePressed('Space') || false;
    if (spacePressed) player._spaceBuf = 0.14;
    else player._spaceBuf = Math.max(0, player._spaceBuf - dt);

    const active = player.activeCreatureRef || player.activeCreature();
    const H = handlingFor(active?.speciesId);
    const buffed = active && active.speedBuffUntil > (ctx.now || 0) ? 1.25 : 1;
    const lockFactor = player.isLocked() ? 0.3 : 1;
    const runSpeed = (active?.speed ?? 6.5) * buffed * lockFactor;

    let drain = 0;
    let grounded = player.state === 'ground';
    let state = player.state;

    // ---------- DODGE ----------
    if (state === 'dodge') {
      const remain = Math.max(0, player.dodgeUntil - now);
      const k = remain / DODGE.duration;
      const sp = H.dodgeSpeed * (0.55 + 0.45 * k);
      player.pos.x += player.dodgeDir.x * sp * dt;
      player.pos.z += player.dodgeDir.z * sp * dt;
      clampToPlayArea(player.pos);
      ctx.props?.resolveCollisions(player.pos, 0.5);
      const gh = heightAt(player.pos.x, player.pos.z);
      if (player.pos.y <= gh + 0.3) { player.pos.y = gh; player.vel.y = 0; } else { player.pos.y = Math.max(gh, player.pos.y - 9 * dt); }
      if (now >= player.dodgeUntil) { endDodgeGround(H); state = player.state; }
      player._checkRegion();
      if (player.stamina <= 0.001) drain = 0;
    }

    // ---------- CLIMB ----------
    else if (state === 'climb') {
      const gx = -Math.sin(player.yaw), gz = -Math.cos(player.yaw);
      const climbing = iz > 0.35; // keyboard W (1) or joystick pushed forward
      if (climbing && player.stamina > 0) {
        const g0 = heightAt(player.pos.x, player.pos.z);
        const ghAhead = heightAt(player.pos.x + gx * 0.8, player.pos.z + gz * 0.8);
        const gGrad = Math.max(0.4, (ghAhead - g0) / 0.8);
        const along = H.climbSpeed / Math.sqrt(1 + gGrad * gGrad);
        player.pos.x += gx * along * dt;
        player.pos.z += gz * along * dt;
        drain = STAMINA.climb;
        player._stepTimer -= dt;
        if (player._stepTimer <= 0) { player._stepTimer = 0.32; ctx.audio?.playSfx('step', { soft: true }); }
      }
      clampToPlayArea(player.pos);
      player.pos.y = heightAt(player.pos.x, player.pos.z);
      player.vel.set(0, 0, 0);
      const ghNow = heightAt(player.pos.x, player.pos.z);
      const gAhead = (heightAt(player.pos.x + gx * 0.9, player.pos.z + gz * 0.9) - ghNow) / 0.9;
      if (spacePressed) {
        state = 'air';
        player.vel.set(-gx * 4.5, 5.4, -gz * 4.5);
        ctx.audio?.playSfx('jump');
      } else if (player.stamina <= 0) {
        state = 'air';
        player.vel.set(0, -0.5, 0);
        ctx.audio?.playSfx('land');
      } else if (gAhead < 0.75 && slopeAt(player.pos.x, player.pos.z) < 0.5) {
        state = 'ground';
      }
    }

    // ---------- GLIDE ----------
    else if (state === 'glide') {
      drain = STAMINA.glide;
      if (moving) player.yaw = dampAngle(player.yaw, Math.atan2(-dirX, -dirZ), glideTurn(H), dt);
      const gx = -Math.sin(player.yaw), gz = -Math.cos(player.yaw);
      player.vel.x = damp(player.vel.x, gx * H.glideSpeed, 3.2, dt);
      player.vel.z = damp(player.vel.z, gz * H.glideSpeed, 3.2, dt);
      player.vel.y = damp(player.vel.y, -H.glideSink, 5, dt);
      player.pos.x += player.vel.x * dt;
      player.pos.z += player.vel.z * dt;
      player.pos.y += player.vel.y * dt;
      clampToPlayArea(player.pos);
      const gh = heightAt(player.pos.x, player.pos.z);
      if (player.pos.y <= gh) {
        player.pos.y = gh; player.vel.set(0, 0, 0); state = 'ground';
        player._squash = Math.max(player._squash, 0.35);
        ctx.audio?.playSfx('land');
      } else if (waterDepthAt(player.pos.x, player.pos.z) > SWIM_DEPTH && player.pos.y <= WATER_LEVEL - 0.4) {
        state = 'swim';
      } else if (player.stamina <= 0) {
        state = 'air'; ctx.audio?.playSfx('glideClose');
      } else if (spacePressed) {
        state = 'air'; ctx.audio?.playSfx('glideClose');
      }
      player._checkRegion();
    }

    // ---------- SWIM ----------
    else if (state === 'swim') {
      const gh = heightAt(player.pos.x, player.pos.z);
      const depth = Math.max(0, WATER_LEVEL - gh);
      if (depth < 0.95) {
        // Reached the shallows — stand up and walk out.
        state = 'ground';
        player.pos.y = gh;
        player.vel.set(0, 0, 0);
      } else {
        if (moving) {
          const sp = H.swimSpeed * lockFactor;
          player.vel.x = damp(player.vel.x, dirX * sp, 6, dt);
          player.vel.z = damp(player.vel.z, dirZ * sp, 6, dt);
          player.yaw = dampAngle(player.yaw, Math.atan2(-dirX, -dirZ), 10, dt);
        } else {
          player.vel.x = damp(player.vel.x, 0, 5, dt);
          player.vel.z = damp(player.vel.z, 0, 5, dt);
        }
        player.pos.x += player.vel.x * dt;
        player.pos.z += player.vel.z * dt;
        clampToPlayArea(player.pos);
        player.pos.y = damp(player.pos.y, WATER_LEVEL - 0.55, 6, dt);
        player.vel.y = 0;
        drain = STAMINA.swim;
        if (Math.random() < dt * 6) ctx.fx?.trail({ x: player.pos.x + (Math.random() - 0.5) * 0.8, y: WATER_LEVEL + 0.05, z: player.pos.z + (Math.random() - 0.5) * 0.8 }, '#ffffff', 0.22, 0.4, 0.2);
      }
      player._checkRegion();
    }

    // ---------- GROUND / AIR ----------
    else {
      grounded = state === 'ground';
      const wantSprint = shiftHeld && moving && grounded && player.stamina > 0 && now - player._shiftDownAt > 0.09;
      let speed = runSpeed;
      if (wantSprint) { speed = sprintSpeed(active?.speed ?? 6.5, H) * buffed * lockFactor; drain = STAMINA.sprint; }
      if (!grounded) speed *= 0.82;

      let tx = moving ? dirX * speed : 0;
      let tz = moving ? dirZ * speed : 0;

      // Steep walls: climb them with stamina, or get blocked.
      if (moving) {
        const probe = 0.8;
        const px = player.pos.x + dirX * probe, pz = player.pos.z + dirZ * probe;
        const ghHere = heightAt(player.pos.x, player.pos.z);
        const ghAhead = heightAt(px, pz);
        const grad = (ghAhead - ghHere) / probe;
        if (grounded && player.pos.y <= ghAhead + 0.4 && grad > 1.45 && slopeAt(px, pz) >= 0.42) {
          if (player.stamina > 0) {
            state = 'climb';
            player.yaw = Math.atan2(-dirX, -dirZ);
            player.vel.set(0, 0, 0);
            drain = STAMINA.climb;
            tx = 0; tz = 0;
            ctx.audio?.playSfx('land', { soft: true });
          } else {
            tx = 0; tz = 0;
          }
        }
      }

      if (state !== 'climb') {
        const gLambda = moving ? H.accel : H.brake;
        player.vel.x = damp(player.vel.x, tx, grounded ? gLambda : H.airControl, dt);
        player.vel.z = damp(player.vel.z, tz, grounded ? gLambda : H.airControl, dt);
        player.pos.x += player.vel.x * dt;
        player.pos.z += player.vel.z * dt;
        clampToPlayArea(player.pos);
        ctx.props?.resolveCollisions(player.pos, 0.5);

        if (moving) player.yaw = dampAngle(player.yaw, Math.atan2(-dirX, -dirZ), grounded ? H.turn : H.turn * 0.6, dt);

        const gh = heightAt(player.pos.x, player.pos.z);
        if (grounded) {
          if (gh < player.pos.y - 0.5) { grounded = false; state = 'air'; player.vel.y = 0; }
          else { player.pos.y = gh; player.vel.y = 0; player._coyote = 0.12; }
        }

        if (grounded) {
          if (player._spaceBuf > 0) {
            player.vel.y = jumpVelocity(H); // reaches H.jumpPeak under H.gravity (Cindercub: 1.8 m at 22)

            grounded = false; state = 'air'; player._spaceBuf = 0; player._coyote = 0;
            ctx.audio?.playSfx('jump');
          }
        } else {
          if (state !== 'air') state = 'air';
          player._coyote = Math.max(0, player._coyote - dt);
          if (player._spaceBuf > 0 && player._coyote > 0 && player.vel.y <= 0.1) {
            player.vel.y = jumpVelocity(H); player._spaceBuf = 0; player._coyote = 0;
            ctx.audio?.playSfx('jump');
          } else {
            player.vel.y -= H.gravity * dt;
          }
          player.pos.y += player.vel.y * dt;
          const gh2 = heightAt(player.pos.x, player.pos.z);
          if (player.pos.y <= gh2) {
            const impact = -player.vel.y;
            player.pos.y = gh2; player.vel.y = 0; grounded = true; state = 'ground';
            player._coyote = 0.12;
            player._squash = Math.max(player._squash, clamp((impact - 2.5) / 9, 0, 1));
            if (impact > 4) {
              ctx.audio?.playSfx('land');
              if (impact > 12) ctx.fx?.burst(player.pos, { color: '#e8dcc0', count: 6, speed: 2.5, size: 0.3, life: 0.35, gravity: 3, up: 0.1 });
            }
          } else if (player._spaceBuf > 0 && canGlide({ grounded: false, climbing: false, swimming: false, vy: player.vel.y }) && player.stamina > 0) {
            state = 'glide'; player._spaceBuf = 0;
            ctx.audio?.playSfx('glideOpen');
            ctx.fx?.ring(player.pos, { color: '#dff6ff', radius: 2.2, life: 0.35, y: 0.3 });
          }
        }

        // Splash into deep water.
        const depth = waterDepthAt(player.pos.x, player.pos.z);
        if (state !== 'climb' && depth > SWIM_DEPTH && player.pos.y <= WATER_LEVEL - 0.15) {
          state = 'swim';
          player.vel.y = 0;
          ctx.fx?.ring({ x: player.pos.x, y: WATER_LEVEL, z: player.pos.z }, { color: '#dff6ff', radius: 2.2, life: 0.55 });
          ctx.audio?.playSfx('land', { soft: true });
        } else if (state === 'ground' && depth > 0.55 && player.pos.y <= WATER_LEVEL - 0.5) {
          // wading in the shallows costs nothing; just slow down a touch
          player.vel.x *= 0.86; player.vel.z *= 0.86;
        }
      }
      player._checkRegion();
    }

    // ---------- Finalize state ----------
    if (state === 'swim') {
      if (shouldSwimRespawn({ stamina: player.stamina, waterDepth: waterDepthAt(player.pos.x, player.pos.z) })) {
        respawnFromWater();
        state = 'ground';
        drain = 0;
      }
    }
    player.state = state;

    // ---------- Stamina ----------
    const sinceUse = player.staminaSinceUse;
    if (drain > 0) {
      player.stamina = Math.max(0, player.stamina - drain * dt);
      player.staminaSinceUse = 0;
      player.staminaVisibleUntil = now + 1.4;
    } else {
      const res = staminaTick(player.stamina, 0, dt, sinceUse);
      player.stamina = res.stamina;
      player.staminaSinceUse = sinceUse + dt;
      if (res.rejoined) player.staminaSinceUse = 99;
      if (player.stamina < STAMINA.max - 0.01) player.staminaVisibleUntil = Math.max(player.staminaVisibleUntil, now + 0.6);
    }

    // ---------- Safe ground + footsteps ----------
    player._safeTimer -= dt;
    if (state === 'ground' && player._safeTimer <= 0) {
      player._safeTimer = 0.35;
      if (waterDepthAt(player.pos.x, player.pos.z) <= 0.15 && slopeAt(player.pos.x, player.pos.z) < 0.55) {
        player.safePos.x = player.pos.x; player.safePos.z = player.pos.z;
      }
    }
    if (state === 'ground' && moving) {
      const sp = Math.hypot(player.vel.x, player.vel.z);
      if (sp > 2) {
        player._stepTimer -= dt;
        if (player._stepTimer <= 0) {
          // Cadence is set at run speed; sprinting (sp > runSpeed) shortens the interval.
          player._stepTimer = H.stepInterval * clamp(runSpeed / Math.max(1, sp), 0.6, 1.3);
          ctx.audio?.playSfx('step', { sprint: drain === STAMINA.sprint });
        }
      }
    }

    // ---------- Group + model animation ----------
    group.position.copy(player.pos);
    group.rotation.y = player.yaw;
    const groundSp = Math.hypot(player.vel.x, player.vel.z);
    player._animT += dt * (state === 'dodge' ? 1.8 : drain === STAMINA.sprint ? 1.35 : 1);

    // Motion coupling: yaw rate banks the body into turns, speed change pitches it, landings squash it.
    const prevYaw = player._yawPrev ?? player.yaw;
    player._yawPrev = player.yaw;
    const yawRate = clamp(angleDelta(prevYaw, player.yaw) / dt, -H.turn * 1.5, H.turn * 1.5);
    player._yawRate = damp(player._yawRate, yawRate, 10, dt);
    player._squash = Math.max(0, player._squash - dt * 5);

    if (player.activeModel) {
      let astate = 'idle', move = 0;
      if (now < player.animOverrideUntil && player.animOverride) {
        astate = player.animOverride; move = astate === 'idle' ? 0 : 1;
      } else if (state === 'glide') { astate = 'glide'; move = 1; }
      else if (state === 'climb') { astate = 'climb'; move = 1; }
      else if (state === 'swim') { astate = 'swim'; move = 1; }
      else if (state === 'air') { astate = 'glide'; move = 0.5; }
      else if (state === 'dodge') { astate = 'run'; move = 1.4; }
      else if (state === 'ground' && groundSp > 0.25) { astate = 'run'; move = clamp(groundSp / Math.max(0.1, runSpeed), 0, 1.6); }
      if (state === 'climb' && now >= player.animOverrideUntil) astate = 'climb';

      const turning = astate === 'run' || astate === 'glide';
      player._lean = turning ? clamp(player._yawRate * 0.035, -0.26, 0.26) : 0;
      const pitchTarget = astate === 'run' ? clamp(((groundSp - player._prevSpeed) / dt) * 0.01, -0.08, 0.1) : 0;
      player._pitch = damp(player._pitch, pitchTarget, 8, dt);
      player._prevSpeed = groundSp;

      player.activeModel.animate(player._animT, { state: astate, move, lean: player._lean, pitch: player._pitch, land: player._squash });
    }

    player.updateCamera(dt);
  };

  player.updateCamera = function (dt) {
    const cam = ctx.camera;
    if (!cam) return;
    let yaw = player.cameraYaw;
    // Soft auto-follow while not pointer-locked and moving forward.
    if (!ctx.input?.locked && !ctx.input?.touchLook && player.state !== 'idle') {
      const ix = (ctx.input?.isDown('KeyD') ? 1 : 0) - (ctx.input?.isDown('KeyA') ? 1 : 0);
      const iz = (ctx.input?.isDown('KeyW') ? 1 : 0) - (ctx.input?.isDown('KeyS') ? 1 : 0);
      if (iz !== 0 && Math.abs(ix + iz) === 1) yaw = dampAngle(yaw, player.yaw, 2.0, dt);
    }
    const cp = Math.cos(player.cameraPitch), sp = Math.sin(player.cameraPitch);
    const ox = Math.sin(yaw) * cp, oy = sp, oz = Math.cos(yaw) * cp;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    _target.set(player.pos.x, player.pos.y + 1.55, player.pos.z);

    // Terrain occlusion along the boom.
    let dist = CAM_DIST;
    for (let i = 1; i <= 6; i++) {
      const f = i / 6;
      const sx = _target.x + ox * CAM_DIST * f;
      const sz = _target.z + oz * CAM_DIST * f;
      const sy = _target.y + oy * CAM_DIST * f;
      if (sy < heightAt(sx, sz) + 0.55) { dist = Math.max(1.4, CAM_DIST * f * 0.86); break; }
    }
    player.camDist = damp(player.camDist, dist, 12, dt);
    _desired.set(_target.x + ox * player.camDist + rx * 0.85, _target.y + oy * player.camDist + 0.25, _target.z + oz * player.camDist + rz * 0.85);
    const floor = heightAt(_desired.x, _desired.z) + 0.55;
    if (_desired.y < floor) _desired.y = floor;

    if (player._snapCamera) {
      cam.position.copy(_desired);
      player._snapCamera = false;
    } else {
      const k = 1 - Math.exp(-16 * dt);
      cam.position.x += (_desired.x - cam.position.x) * k;
      cam.position.y += (_desired.y - cam.position.y) * k;
      cam.position.z += (_desired.z - cam.position.z) * k;
    }
    _focus.set(_target.x + rx * 0.35, _target.y + 0.15, _target.z + rz * 0.35);
    cam.lookAt(_focus);

    const targetFov = player.state === 'glide' ? 68 : player.state === 'dodge' ? 65 : 62;
    player._fov = damp(player._fov, targetFov, 6, dt);
    if (Math.abs(cam.fov - player._fov) > 0.01) {
      cam.fov = player._fov;
      cam.updateProjectionMatrix();
    }
  };

  player.tryDodge = tryDodge;

  // Initial placement.
  player.teleport(SPAWN.x, SPAWN.z);
  return player;
}
