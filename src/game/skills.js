// Skill and burst kits for all 11 species. Pure orchestration on top of
// ctx.combat / ctx.projectiles / ctx.fx; normal attacks live in playerCombat.js.
import * as THREE from 'three';
import { elementColor } from '../data/elements.js';
import { SPECIES } from '../data/species.js';
import { heightAt } from '../engine/terrain.js';

const _focus = new THREE.Vector3();

const now = (ctx) => ctx.now || 0;
const act = (ctx) => { const st = ctx.store.get(); return st.party[st.activeIndex]; };
const makeGrant = (kind) => ({ kind, used: false });
const alive = (ctx) => (ctx.enemies ? ctx.enemies.list.filter((e) => e.alive) : []);
const enemyFocus = (e) => ({ x: e.pos.x, y: e.pos.y + 1.0 + 0.7 * (e.radius || 0.9), z: e.pos.z });

function ring(ctx, pos, radius, color, life = 0.5, y = 0.1) {
  ctx.fx?.ring(pos, { color, radius, life, from: 0.3, y });
}
function burst(ctx, pos, color, opts = {}) {
  ctx.fx?.burst(pos, { color, count: 24, speed: 9, size: 0.55, life: 0.55, gravity: 4, up: 0.4, ...opts });
}

function softTarget(ctx, maxDist = 18) {
  const p = ctx.player;
  const dir = p.getAimDir();
  let best = null, bestScore = Infinity;
  for (const e of alive(ctx)) {
    const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > maxDist) continue;
    const dot = d > 0.01 ? (dx * dir.x + dz * dir.z) / d : 1;
    if (dot < 0.1) continue;
    const score = d - dot * 5;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  return best;
}

function nearestTo(ctx, pos, maxDist, exclude = null) {
  let best = null, bd = maxDist;
  for (const e of alive(ctx)) {
    if (e === exclude) continue;
    const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function hitAround(ctx, radius, mult, element, grant, opts = {}, center = null) {
  const c = center || ctx.player.pos;
  const { stagger = 0, knockback = 0 } = opts;
  let hits = 0;
  for (const e of alive(ctx)) {
    const d = Math.hypot(e.pos.x - c.x, e.pos.z - c.z);
    if (d <= radius + (e.radius || 0.9) * 0.45) {
      ctx.combat.playerHit(e, { mult, element, grant, from: ctx.player.pos, stagger, knockback });
      hits++;
    }
  }
  return hits;
}

function dashPlayer(ctx, dist) {
  const p = ctx.player;
  const dir = p.getAimDir();
  const obj = { x: p.pos.x + dir.x * dist, z: p.pos.z + dir.z * dist };
  const l = Math.hypot(obj.x, obj.z);
  const lim = 167;
  if (l > lim) { obj.x *= lim / l; obj.z *= lim / l; }
  ctx.props?.resolveCollisions(obj, 0.5);
  p.pos.x = obj.x; p.pos.z = obj.z;
  const gh = heightAt(obj.x, obj.z);
  if (p.pos.y < gh) p.pos.y = gh;
  if (p.state !== 'glide') { p.state = 'air'; p.vel.y = Math.max(p.vel.y, 1.4); }
  return obj;
}

function fan(ctx, count, spread, mult, element, grant, opts = {}) {
  const p = ctx.player;
  const dir = p.getAimDir();
  const target = softTarget(ctx, opts.targetDist ?? 20);
  const origin = p.getFocusPoint();
  origin.y += 0.15;
  const baseYaw = Math.atan2(dir.x, dir.z);
  const col = elementColor(element);
  for (let i = 0; i < count; i++) {
    const a = count === 1 ? 0 : -spread + (2 * spread) * (i / (count - 1));
    const ang = baseYaw + a;
    const d = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
    ctx.projectiles.spawnPlayerProjectile({
      from: origin.clone(), dir: d, speed: opts.speed ?? 27, radius: opts.radius ?? 0.45,
      element, color: col, target, range: opts.range ?? 24,
      onHit: (enemy) => {
        if (enemy) ctx.combat.playerHit(enemy, { mult, element, grant, from: p.pos });
      },
    });
  }
}

// =====================================================================
// SKILLS (E) — each cast shares ONE grant token across all of its hits.
// =====================================================================
const SKILLS = {
  flamePounce(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    const before = p.pos.clone();
    const after = dashPlayer(ctx, 3.7);
    const col = elementColor('ember');
    ctx.fx?.slash(before, p.yaw, { color: col, range: 3.6, arc: 1.9, life: 0.28 });
    ctx.fx?.beam({ x: before.x, y: before.y + 0.8, z: before.z }, { x: after.x, y: after.y + 0.8, z: after.z }, { color: col, width: 0.7, life: 0.22 });
    ring(ctx, p.pos, 3.9, col, 0.45);
    burst(ctx, p.pos, '#ffb347', { count: 22 });
    hitAround(ctx, 3.9, 2.2, 'ember', g);
    p.playAnim('attack', 0.35);
  },
  soothingSpring(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    ring(ctx, p.pos, 4.6, '#3fa9f5', 0.55);
    burst(ctx, p.pos, '#bfe8ff', { count: 22, gravity: -1.5, up: 0.7 });
    hitAround(ctx, 4.6, 1.8, 'tide', g);
    const healed = ctx.combat.healPartyPercent(0.2);
    if (healed > 0) ctx.labels?.number(p.getFocusPoint(), 0, { color: '#8ff0a0', text: `+${Math.round(healed)} party`, plain: true });
    ctx.audio?.playSfx('heal');
  },
  updraft(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    ring(ctx, p.pos, 4.4, '#5fe0c0', 0.5);
    ring(ctx, p.pos, 2.6, '#c2f7ea', 0.35);
    burst(ctx, p.pos, '#c2f7ea', { count: 22, gravity: -2.5, up: 0.8 });
    hitAround(ctx, 4.4, 2.0, 'gale', g);
    p.vel.y = 9.5;
    p.state = 'air';
    p._coyote = 0;
    ctx.audio?.playSfx('glideOpen');
  },
  staticDash(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    const a = p.pos.clone();
    const b = dashPlayer(ctx, 5.8);
    const col = elementColor('volt');
    const bv = new THREE.Vector3(b.x, heightAt(b.x, b.z) + 0.9, b.z);
    ctx.fx?.beam({ x: a.x, y: a.y + 0.9, z: a.z }, bv, { color: col, width: 0.55, life: 0.3 });
    ring(ctx, { x: b.x, z: b.z }, 2.4, col, 0.4);
    burst(ctx, { x: b.x, y: bv.y, z: b.z }, col, { count: 24, speed: 10 });
    // Everything along the dash line is shocked.
    const ax = a.x, az = a.z, bx = b.x, bz = b.z;
    const vx = bx - ax, vz = bz - az;
    const len2 = vx * vx + vz * vz || 1;
    for (const e of alive(ctx)) {
      const t = Math.max(0, Math.min(1, ((e.pos.x - ax) * vx + (e.pos.z - az) * vz) / len2));
      const px = ax + vx * t, pz = az + vz * t;
      if (Math.hypot(e.pos.x - px, e.pos.z - pz) <= 2.2 + (e.radius || 0.9) * 0.4) {
        ctx.combat.playerHit(e, { mult: 2.5, element: 'volt', grant: g, from: p.pos });
      }
    }
    p.playAnim('attack', 0.32);
  },
  iceShards(ctx) {
    fan(ctx, 3, 0.2, 0.9, 'frost', makeGrant('skill'), { speed: 28 });
    const p = ctx.player;
    ring(ctx, p.pos, 1.8, '#8fe3ff', 0.3);
    burst(ctx, p.getFocusPoint(), '#c9f2ff', { count: 10, speed: 4, gravity: 0.5, size: 0.35 });
  },
  stoneSkin(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    ctx.combat.grantShield(act(ctx), 0.25, 8);
    ring(ctx, p.pos, 3.4, '#f0b545', 0.5);
    burst(ctx, p.pos, '#ffe0a0', { count: 18, speed: 5, gravity: 2 });
    hitAround(ctx, 3.4, 0.8, 'stone', g);
  },
  tailwind(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    const st = ctx.store.get();
    const until = now(ctx) + 8;
    for (const c of st.party) c.speedBuffUntil = until;
    ring(ctx, p.pos, 5.2, '#5fe0c0', 0.55);
    burst(ctx, p.pos, '#c2f7ea', { count: 26, speed: 11, gravity: 0, size: 0.45 });
    hitAround(ctx, 5.2, 1.5, 'gale', g);
    ctx.labels?.callout?.(p.getFocusPoint(), 'Tailwind', '#5fe0c0');
    ctx.store.emit('partyChanged', st);
  },
  magmaStomp(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    const col = elementColor('ember');
    ring(ctx, p.pos, 5.2, col, 0.55);
    ring(ctx, p.pos, 3.4, '#ffd27a', 0.4);
    burst(ctx, { x: p.pos.x, y: p.pos.y + 0.3, z: p.pos.z }, '#ff8a3a', { count: 34, speed: 12, gravity: 5, up: 0.25 });
    ctx.shake?.(0.5);
    hitAround(ctx, 5.2, 2.4, 'ember', g, { knockback: 2 });
  },
  icicleVolley(ctx) {
    fan(ctx, 5, 0.36, 0.7, 'frost', makeGrant('skill'), { speed: 26, radius: 0.5 });
    ring(ctx, ctx.player.pos, 2.2, '#8fe3ff', 0.35);
  },
  stormDive(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    const before = p.pos.clone();
    const after = dashPlayer(ctx, 6.6);
    const col = elementColor('volt');
    ctx.fx?.beam({ x: before.x, y: before.y + 1.2, z: before.z }, { x: after.x, y: after.y + 1.0, z: after.z }, { color: col, width: 0.8, life: 0.28 });
    ring(ctx, p.pos, 4.0, col, 0.5);
    burst(ctx, p.pos, '#e2ccff', { count: 30, speed: 11 });
    ctx.shake?.(0.4);
    hitAround(ctx, 4.0, 2.6, 'volt', g, { knockback: 1.5 });
    p.playAnim('attack', 0.35);
  },
  bulwark(ctx) {
    const p = ctx.player;
    const g = makeGrant('skill');
    ctx.combat.grantShield(act(ctx), 0.25, 8);
    ring(ctx, p.pos, 4.6, '#f0b545', 0.55);
    burst(ctx, p.pos, '#ffe0a0', { count: 22, speed: 6, gravity: 2 });
    hitAround(ctx, 4.6, 1.8, 'stone', g, { knockback: 2 });
  },
};

// =====================================================================
// BURSTS (Q) — consume all energy, grant no energy.
// =====================================================================
const BURSTS = {
  pyreRoar(ctx) {
    const p = ctx.player;
    const a = act(ctx);
    const g = makeGrant('burst');
    const dir = p.getAimDir();
    const col = elementColor('ember');
    ring(ctx, p.pos, 7.2, col, 0.6);
    burst(ctx, { x: p.pos.x + dir.x * 2, y: p.pos.y + 1.0, z: p.pos.z + dir.z * 2 }, '#ffb347', { count: 40, speed: 13, up: 0.35 });
    ctx.shake?.(0.4);
    for (const e of alive(ctx)) {
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 7.2 + (e.radius || 0.9) * 0.5) continue;
      const dot = d < 0.5 ? 1 : (dx * dir.x + dz * dir.z) / d;
      if (dot > 0.2) ctx.combat.playerHit(e, { mult: 3.6, element: 'ember', grant: g, from: p.pos, knockback: 2 });
    }
    const cx = p.pos.x + dir.x * 3.2, cz = p.pos.z + dir.z * 3.2;
    const center = { x: cx, z: cz, y: heightAt(cx, cz) };
    ctx.fx?.ring(center, { color: col, radius: 3.5, life: 0.6, from: 0.2 });
    const atk = a.atk;
    ctx.projectiles.zone({
      pos: center, radius: 3.5, duration: 4, tickEvery: 0.5, color: col,
      onTick: () => {
        for (const e of alive(ctx)) {
          if (Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= 3.5 + (e.radius || 0.9) * 0.4) ctx.combat.zoneTick(e, atk * 0.35, 'ember');
        }
      },
    });
  },
  tidalBloom(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    ring(ctx, p.pos, 6.5, '#3fa9f5', 0.6);
    ring(ctx, p.pos, 4.2, '#bfe8ff', 0.45);
    burst(ctx, p.pos, '#bfe8ff', { count: 40, speed: 11, gravity: 3, up: 0.5 });
    hitAround(ctx, 6.5, 3.2, 'tide', g);
    const healed = ctx.combat.healPartyPercent(0.15);
    if (healed > 0) ctx.labels?.number(p.getFocusPoint(), 0, { color: '#8ff0a0', text: `+${Math.round(healed)} party`, plain: true });
    ctx.audio?.playSfx('heal');
  },
  cyclone(ctx) {
    const p = ctx.player;
    const a = act(ctx);
    const g = makeGrant('burst');
    const dir = p.getAimDir();
    const cx = p.pos.x + dir.x * 4, cz = p.pos.z + dir.z * 4;
    const center = { x: cx, z: cz, y: heightAt(cx, cz) };
    const col = elementColor('gale');
    ring(ctx, center, 5.2, col, 0.6);
    hitAround(ctx, 5.2, 2.6, 'gale', g, {}, center);
    const atk = a.atk;
    ctx.projectiles.zone({
      pos: center, radius: 5, duration: 4, tickEvery: 0.5, color: col,
      onTick: () => {
        for (const e of alive(ctx)) {
          const dx = center.x - e.pos.x, dz = center.z - e.pos.z;
          const d = Math.hypot(dx, dz) || 0.001;
          if (d <= 7 && d > 0.7 && !e.elite) {
            const step = Math.min(d - 0.5, 1.25);
            e.pos.x += (dx / d) * step;
            e.pos.z += (dz / d) * step;
            e.pos.y = heightAt(e.pos.x, e.pos.z);
            ctx.fx?.trail({ x: e.pos.x, y: e.pos.y + 0.8, z: e.pos.z }, col, 0.3, 0.3, 0.2);
          }
          if (d <= 5 + (e.radius || 0.9) * 0.4) ctx.combat.zoneTick(e, atk * 0.26, 'gale');
        }
      },
    });
  },
  overloadChain(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    const first = softTarget(ctx, 22) || nearestTo(ctx, p.pos, 14);
    const col = elementColor('volt');
    if (!first) { ring(ctx, p.pos, 4, col, 0.5); burst(ctx, p.pos, col, { count: 24, speed: 10 }); return; }
    const fp = p.getFocusPoint();
    ctx.fx?.beam(fp, enemyFocus(first), { color: col, width: 0.45, life: 0.3 });
    ring(ctx, first.pos, 2.6, col, 0.45);
    burst(ctx, enemyFocus(first), col, { count: 26, speed: 11 });
    ctx.shake?.(0.4);
    ctx.combat.playerHit(first, { mult: 3.0, element: 'volt', grant: g, from: p.pos });
    let cur = first;
    for (let i = 0; i < 2; i++) {
      const next = nearestTo(ctx, cur.pos, 8.5, cur);
      if (!next || next === first) break;
      ctx.fx?.beam(enemyFocus(cur), enemyFocus(next), { color: '#e2ccff', width: 0.36, life: 0.28 });
      ctx.fx?.ring(next.pos, { color: col, radius: 2.2, life: 0.4 });
      ctx.combat.playerHit(next, { mult: 0.8, element: 'volt', grant: g, from: cur.pos });
      cur = next;
    }
  },
  blizzard(ctx) {
    const p = ctx.player;
    const a = act(ctx);
    const g = makeGrant('burst');
    const col = elementColor('frost');
    ring(ctx, p.pos, 7.2, col, 0.65);
    ring(ctx, p.pos, 4.8, '#e2f8ff', 0.5);
    burst(ctx, p.pos, '#dff8ff', { count: 44, speed: 12, gravity: 1.5, up: 0.5, size: 0.5 });
    hitAround(ctx, 7.2, 2.8, 'frost', g);
    const atk = a.atk;
    const center = { x: p.pos.x, z: p.pos.z, y: heightAt(p.pos.x, p.pos.z) };
    ctx.projectiles.zone({
      pos: center, radius: 6.2, duration: 4, tickEvery: 0.5, color: col,
      onTick: () => {
        for (const e of alive(ctx)) {
          if (Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= 6.2 + (e.radius || 0.9) * 0.4) {
            ctx.combat.zoneTick(e, atk * 0.3, 'frost');
            ctx.fx?.trail({ x: e.pos.x + (Math.random() - 0.5) * 1.4, y: e.pos.y + 1.5 + Math.random(), z: e.pos.z + (Math.random() - 0.5) * 1.4 }, '#dff8ff', 0.28, 0.5, 2.2);
          }
        }
      },
    });
  },
  quake(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    const col = elementColor('stone');
    ring(ctx, p.pos, 7.8, col, 0.65);
    ring(ctx, p.pos, 5.2, '#ffe0a0', 0.5);
    burst(ctx, { x: p.pos.x, y: p.pos.y + 0.3, z: p.pos.z }, '#e8c98a', { count: 44, speed: 13, gravity: 7, up: 0.3, size: 0.6 });
    ctx.shake?.(0.85);
    hitAround(ctx, 7.8, 3.0, 'stone', g, { stagger: 2, knockback: 2.5 });
  },
  moonsilk(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    ring(ctx, p.pos, 6.6, '#fff3c4', 0.6);
    burst(ctx, p.pos, '#fff3c4', { count: 36, speed: 8, gravity: -1.2, up: 0.7, size: 0.5 });
    hitAround(ctx, 6.6, 2.0, 'gale', g);
    const healed = ctx.combat.healPartyPercent(0.3);
    if (healed > 0) ctx.labels?.number(p.getFocusPoint(), 0, { color: '#8ff0a0', text: `+${Math.round(healed)} party`, plain: true });
    ctx.audio?.playSfx('heal');
  },
  eruption(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    const col = elementColor('ember');
    ring(ctx, p.pos, 5.0, col, 0.5);
    burst(ctx, { x: p.pos.x, y: p.pos.y + 0.4, z: p.pos.z }, '#ff8a3a', { count: 36, speed: 12, gravity: 5, up: 0.3 });
    ctx.shake?.(0.55);
    hitAround(ctx, 5.0, 3.2, 'ember', g, { knockback: 3 });
    const second = () => {
      if (!p || !ctx.player) return;
      ring(ctx, p.pos, 6.4, '#ffb347', 0.55);
      burst(ctx, { x: p.pos.x, y: p.pos.y + 0.4, z: p.pos.z }, '#ffd27a', { count: 38, speed: 13, gravity: 5, up: 0.35 });
      ctx.shake?.(0.7);
      hitAround(ctx, 6.4, 3.2, 'ember', g, { knockback: 4 });
    };
    if (ctx.after) ctx.after(0.55, second); else second();
  },
  whiteout(ctx) {
    const p = ctx.player;
    const a = act(ctx);
    const g = makeGrant('burst');
    const col = elementColor('frost');
    ring(ctx, p.pos, 6.6, col, 0.65);
    burst(ctx, p.pos, '#e2f8ff', { count: 44, speed: 10, gravity: 1, up: 0.5, size: 0.55 });
    for (const e of alive(ctx)) {
      if (Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) <= 6.6 + (e.radius || 0.9) * 0.4) {
        ctx.combat.playerHit(e, { mult: 2.8, element: 'frost', grant: g, from: p.pos });
        if (e.alive) e.frozenUntil = Math.max(e.frozenUntil, now(ctx) + 1.0);
      }
    }
    const atk = a.atk;
    const center = { x: p.pos.x, z: p.pos.z, y: heightAt(p.pos.x, p.pos.z) };
    ctx.projectiles.zone({
      pos: center, radius: 6, duration: 3.5, tickEvery: 0.5, color: col,
      onTick: () => {
        for (const e of alive(ctx)) {
          if (Math.hypot(e.pos.x - center.x, e.pos.z - center.z) <= 6 + (e.radius || 0.9) * 0.4) ctx.combat.zoneTick(e, atk * 0.25, 'frost');
        }
      },
    });
  },
  thunderCage(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    const col = elementColor('volt');
    const first = softTarget(ctx, 22) || nearestTo(ctx, p.pos, 14);
    if (!first) { ring(ctx, p.pos, 4.5, col, 0.5); burst(ctx, p.pos, col, { count: 26, speed: 10 }); return; }
    const chain = [first];
    let cur = first;
    for (let i = 0; i < 3; i++) {
      const next = nearestTo(ctx, cur.pos, 9.5, cur);
      if (!next || chain.includes(next)) break;
      chain.push(next);
      cur = next;
    }
    const fp = p.getFocusPoint();
    let prevPos = fp;
    chain.forEach((e, i) => {
      const delay = i * 0.08;
      const strike = () => {
        ctx.fx?.beam(prevPos, enemyFocus(e), { color: i === 0 ? col : '#e2ccff', width: i === 0 ? 0.5 : 0.36, life: 0.3 });
        ctx.fx?.pillar({ x: e.pos.x, y: e.pos.y, z: e.pos.z }, { color: col, height: 10, life: 0.4, radius: 0.6 });
        ring(ctx, e.pos, 2.4, col, 0.45);
        burst(ctx, enemyFocus(e), col, { count: 16, speed: 9, size: 0.45 });
        ctx.combat.playerHit(e, { mult: i === 0 ? 3.0 : 3.0 * 0.72, element: 'volt', grant: g, from: p.pos });
      };
      if (ctx.after && delay > 0) ctx.after(delay, strike); else strike();
      prevPos = enemyFocus(e);
    });
    ctx.shake?.(0.45);
  },
  judgmentPillars(ctx) {
    const p = ctx.player;
    const g = makeGrant('burst');
    const col = elementColor('stone');
    const target = softTarget(ctx, 16);
    const dir = p.getAimDir();
    const bx = target ? target.pos.x : p.pos.x + dir.x * 5.5;
    const bz = target ? target.pos.z : p.pos.z + dir.z * 5.5;
    const spots = [{ x: bx, z: bz }];
    for (let i = 1; i <= 2; i++) {
      const ang = i * 2.2 + Math.atan2(bz - p.pos.z, bx - p.pos.x);
      spots.push({ x: bx + Math.cos(ang) * 3.4, z: bz + Math.sin(ang) * 3.4 });
    }
    ctx.shake?.(0.35);
    spots.forEach((s, i) => {
      const strike = () => {
        const gy = heightAt(s.x, s.z);
        for (const [ox, oz] of [[0, 0], [0.9, 0.5], [-0.8, 0.4]]) {
          ctx.fx?.pillar({ x: s.x + ox, y: gy, z: s.z + oz }, { color: '#f0b545', height: 13 + i * 2, life: 0.7, radius: 0.9 });
        }
        ctx.fx?.ring({ x: s.x, y: gy, z: s.z }, { color: col, radius: 3.3, life: 0.55, from: 0.25 });
        ctx.fx?.burst({ x: s.x, y: gy + 0.6, z: s.z }, { color: '#ffe0a0', count: 26, speed: 9, size: 0.55, life: 0.55, gravity: 6, up: 0.35 });
        ctx.shake?.(0.5);
        for (const e of alive(ctx)) {
          if (Math.hypot(e.pos.x - s.x, e.pos.z - s.z) <= 3.3 + (e.radius || 0.9) * 0.4) {
            ctx.combat.playerHit(e, { mult: 3.4, element: 'stone', grant: g, from: { x: s.x, z: s.z }, stagger: 0.6, knockback: 2 });
          }
        }
      };
      if (ctx.after && i > 0) ctx.after(i * 0.28, strike); else strike();
    });
  },
};

export function executeSkill(ctx, id, pc) {
  const fn = SKILLS[id];
  if (!fn) { console.warn('[aetherwild] unknown skill kit', id); return false; }
  fn(ctx, pc);
  return true;
}

export function executeBurst(ctx, id, pc) {
  const fn = BURSTS[id];
  if (!fn) { console.warn('[aetherwild] unknown burst kit', id); return false; }
  fn(ctx, pc);
  return true;
}

export const SKILL_KITS = Object.keys(SKILLS);
export const BURST_KITS = Object.keys(BURSTS);
