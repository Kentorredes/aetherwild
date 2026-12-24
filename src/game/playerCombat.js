// Player-side combat orchestration: LMB combos, E skill, Q burst, 1/2/3 swaps,
// targeting, attack VFX and the faint → auto-swap flow.
import * as THREE from 'three';
import { SPECIES } from '../data/species.js';
import { elementColor } from '../data/elements.js';
import { castLock } from './combatRules.js';
import { setActiveIndex } from './state.js';
import { executeSkill, executeBurst } from './skills.js';
import { heightAt } from '../engine/terrain.js';

const CONE = Math.cos((62 * Math.PI) / 180);

export function createPlayerCombat(ctx) {
  const cooldowns = new Map();
  const pc = {
    cooldowns,
    attackUntil: 0,
    swapUntil: 0,
    lastAttackAt: 0,
    lastHitAt: 0,
  };

  const now = () => ctx.now || 0;
  const active = () => { const st = ctx.store.get(); return st.party[st.activeIndex] || null; };
  const cdFor = (uid) => {
    let c = cooldowns.get(uid);
    if (!c) {
      c = { skillUntil: 0, comboStep: 0, comboUntil: 0, nextAttackAt: 0, burstUntil: 0, castUntil: 0 };
      cooldowns.set(uid, c);
    }
    return c;
  };

  function softTarget(maxDist = 9) {
    const p = ctx.player;
    const aim = p.getAimDir();
    let best = null, bestScore = Infinity;
    for (const e of ctx.enemies.list) {
      if (!e.alive) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist + (e.radius || 0)) continue;
      if (d > 3.2) {
        const dot = (dx * aim.x + dz * aim.z) / d;
        if (dot < CONE) continue;
      }
      const score = d - (d < 3.2 ? 2.5 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }
  pc.softTarget = softTarget;

  pc.tryAttack = function tryAttack() {
    const st = ctx.store.get();
    if (st.mode !== 'playing') return false;
    const p = ctx.player;
    const a = active();
    const t = now();
    if (!p || !a || !a.alive) return false;
    const cd = cdFor(a.uid);
    if (t < cd.castUntil || t < pc.attackUntil) return false;
    if (t < cd.nextAttackAt) return false;
    if (p.isLocked()) return false;

    const sp = SPECIES[a.speciesId];
    let step = 0;
    if (t <= cd.comboUntil) step = (cd.comboStep + 1) % 3;
    const mult = sp.attack.hits[step] ?? 1;

    const ranged = sp.attack.kind === 'ranged';
    const target = softTarget(ranged ? 18 : 9);
    const aim = p.getAimDir();
    let dirX = aim.x, dirZ = aim.z;
    if (target) {
      const dx = target.pos.x - p.pos.x, dz = target.pos.z - p.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      dirX = dx / l; dirZ = dz / l;
    }
    p.yaw = Math.atan2(-dirX, -dirZ);
    p.playAnim('attack', 0.28);
    const grant = { kind: 'normal', used: false };
    const col = sp.attack.proj?.color || elementColor(sp.element);

    if (!ranged) {
      const range = sp.attack.range;
      const arc = sp.attack.arc || 1.6;
      const arcHalf = arc / 2 + 0.32;
      ctx.fx?.slash(p.pos, p.yaw, { color: col, range: range + 0.5, arc, y: 0.9, life: 0.2 });
      const targets = [];
      for (const e of ctx.enemies.list) {
        if (!e.alive) continue;
        const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > range + (e.radius || 0.9) * 0.5) continue;
        if (Math.abs(e.pos.y - p.pos.y) > 3.4) continue;
        const dot = d > 0.05 ? (dx * dirX + dz * dirZ) / d : 1;
        if (dot < Math.cos(arcHalf) && d > 1.5) continue;
        targets.push({ e, d });
      }
      targets.sort((x, y) => x.d - y.d);
      const limit = step === 2 ? 4 : 3;
      for (const { e } of targets.slice(0, limit)) {
        ctx.combat.playerHit(e, { mult, element: sp.element, grant, from: p.pos });
        pc.lastHitAt = t;
      }
      // Short lunge into the nearest target so melee feels connected.
      if (target) {
        const dx = target.pos.x - p.pos.x, dz = target.pos.z - p.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        const want = Math.max(0, d - range * 0.7);
        const move = Math.min(1.25, want);
        if (move > 0.05) {
          const nx = p.pos.x + (dx / d) * move, nz = p.pos.z + (dz / d) * move;
          if (Math.hypot(nx, nz) < 168) {
            p.pos.x = nx; p.pos.z = nz;
            p.pos.y = Math.max(p.pos.y, heightAt(nx, nz));
          }
        }
      }
      ctx.audio?.playSfx('attack', { pitch: 1 - step * 0.06, heavy: step === 2 });
    } else {
      const origin = p.getFocusPoint();
      origin.y += 0.2;
      const proj = sp.attack.proj || { speed: 24, radius: 0.5 };
      ctx.projectiles.spawnPlayerProjectile({
        from: origin, dir: new THREE.Vector3(dirX, 0, dirZ), speed: proj.speed, radius: (proj.radius || 0.5) * 1.15,
        element: sp.element, color: col, target, range: 22, life: 2,
        onHit: (enemy) => {
          if (enemy) { ctx.combat.playerHit(enemy, { mult, element: sp.element, grant, from: p.pos }); pc.lastHitAt = now(); }
        },
      });
      ctx.audio?.playSfx('attack', { pitch: 1.12 + step * 0.05, ranged: true });
    }

    cd.comboStep = step;
    cd.comboUntil = step === 2 ? 0 : t + 0.82;
    cd.nextAttackAt = t + (step === 2 ? 0.46 : 0.3);
    pc.attackUntil = t + 0.14;
    pc.lastAttackAt = t;
    p.lockControl(0.12, 'attack');
    p.attackLockUntil = t + 0.16;
    return true;
  };

  pc.trySkill = function trySkill() {
    const st = ctx.store.get();
    if (st.mode !== 'playing') return false;
    const p = ctx.player;
    const a = active();
    const t = now();
    if (!p || !a || !a.alive) return false;
    const cd = cdFor(a.uid);
    if (t < cd.skillUntil) {
      ctx.hud?.toast?.('Skill is still recharging');
      return false;
    }
    if (t < cd.castUntil || t < pc.swapUntil || p.isLocked()) return false;
    const sp = SPECIES[a.speciesId];
    cd.skillUntil = t + sp.skill.cooldown;
    cd.castUntil = t + 0.32;
    pc.attackUntil = Math.max(pc.attackUntil, t + 0.22);
    const lock = castLock('skill');
    p.lockControl(lock, 'cast');
    p.attackLockUntil = t + lock;
    p.playAnim('attack', 0.36);
    ctx.audio?.playSfx('skill');
    ctx.store.emit('skillUsed', { speciesId: a.speciesId, skill: sp.skill.id });
    executeSkill(ctx, sp.skill.id, pc);
    return true;
  };

  pc.tryBurst = function tryBurst() {
    const st = ctx.store.get();
    if (st.mode !== 'playing') return false;
    const p = ctx.player;
    const a = active();
    const t = now();
    if (!p || !a || !a.alive) return false;
    const cd = cdFor(a.uid);
    if (a.energy < a.maxEnergy) {
      ctx.hud?.toast?.(`Burst not ready — ${Math.floor(a.energy)}/${a.maxEnergy} energy`);
      return false;
    }
    if (t < cd.castUntil || t < pc.swapUntil || p.isLocked()) return false;
    const sp = SPECIES[a.speciesId];
    a.energy = 0;
    ctx.store.emit('energyChanged', { creature: a, energy: 0, max: a.maxEnergy });
    const lock = castLock('burst');
    cd.castUntil = t + lock + 0.05;
    cd.burstUntil = t + lock + 0.05;
    cd.nextAttackAt = Math.max(cd.nextAttackAt, t + lock);
    pc.attackUntil = t + lock;
    p.lockControl(lock, 'cast');
    p.attackLockUntil = t + lock;
    p.playAnim('attack', 0.55);
    ctx.audio?.playSfx('burst');
    ctx.labels?.callout?.(p.getFocusPoint(), sp.burst.name, elementColor(sp.element));
    ctx.shake?.(0.3);
    ctx.store.emit('burstUsed', { speciesId: a.speciesId, burst: sp.burst.id });
    executeBurst(ctx, sp.burst.id, pc);
    return true;
  };

  function swapTo(index, force = false) {
    const st = ctx.store.get();
    const p = ctx.player;
    const t = now();
    if (!force && t < pc.swapUntil) return false;
    if (!force && index === st.activeIndex) return false;
    const target = st.party[index];
    if (!target || !target.alive) return false;
    if (!setActiveIndex(st, index)) return false;
    p.setActiveCreature(target);
    pc.swapUntil = t + (force ? 0.9 : 0.5);
    pc.attackUntil = Math.max(pc.attackUntil, t + 0.2);
    p.lockControl(force ? 0.7 : 0.25, 'cast');
    const sp = SPECIES[target.speciesId];
    const col = elementColor(sp.element);
    ctx.fx?.ring(p.pos, { color: col, radius: 2.5, life: 0.45 });
    ctx.fx?.burst(p.getFocusPoint(), { color: col, count: 16, speed: 5, size: 0.42, life: 0.45, gravity: 0 });
    ctx.audio?.playSfx('swap');
    ctx.labels?.callout?.(p.getFocusPoint(), sp.name, col);
    return true;
  }
  pc.swapTo = swapTo;

  pc.trySwap = function trySwap(index) {
    const st = ctx.store.get();
    if (st.mode !== 'playing') return false;
    const p = ctx.player;
    const t = now();
    if (t < pc.swapUntil || p.isLocked()) return false;
    if (index === st.activeIndex) return false;
    return swapTo(index, false);
  };

  pc.onFaint = function onFaint() {
    const st = ctx.store.get();
    const cur = st.activeIndex;
    const curCreature = st.party[cur];
    if (curCreature && curCreature.alive) return false; // not actually fainted
    let next = -1;
    for (let i = 1; i <= st.party.length; i++) {
      const idx = (cur + i) % st.party.length;
      const c = st.party[idx];
      if (c && c.alive && idx !== cur) { next = idx; break; }
    }
    if (next < 0) {
      ctx.onPartyWiped?.();
      return false;
    }
    const nextName = SPECIES[st.party[next].speciesId].name;
    const curName = SPECIES[curCreature.speciesId]?.name || 'Your companion';
    ctx.hud?.toast?.(`${curName} fainted! Go, ${nextName}!`);
    swapTo(next, true);
    return true;
  };

  pc.update = function update(dt) {
    // Nothing periodic yet; timers are absolute context-clock stamps.
  };

  return pc;
}
