// CombatSystem — every point of damage in the game funnels through here.
// Owns: player→enemy hits, elemental reactions, splash/zone damage, energy,
// shields, healing and player damage / faint flow.
import * as THREE from 'three';
import { resolveReaction, AURA_DURATION, FROZEN_VULN } from './reactions.js';
import { ENERGY, energyFor, finalDamage } from './combatRules.js';
import { SPECIES } from '../data/species.js';
import { ELEMENTS, elementColor } from '../data/elements.js';
import { clamp } from '../engine/math.js';

const _focus = new THREE.Vector3();
const _from = new THREE.Vector3();

export function createCombat(ctx) {
  const ties = { damageDealt: 0, damageTaken: 0, reactions: 0, shields: 0, heals: 0 };

  const now = () => ctx.now || 0;
  const activeOf = () => {
    const st = ctx.store.get();
    return st.party[st.activeIndex] || null;
  };
  const focusOf = (enemy, out = _focus) => out.set(enemy.pos.x, enemy.pos.y + 0.9 + 0.75 * (enemy.radius || 0.9), enemy.pos.z);

  function emit(event, payload) {
    ctx.store.emit(event, payload);
  }

  function grantEnergy(creature, amount) {
    if (!creature || amount === 0) return;
    const max = creature.maxEnergy ?? SPECIES[creature.speciesId]?.burst.cost ?? 60;
    const before = creature.energy || 0;
    creature.energy = clamp(before + amount, 0, max);
    if (creature.energy !== before) emit('energyChanged', { creature, energy: creature.energy, max });
  }

  function grantShield(creature, pct, duration) {
    if (!creature) return;
    const amount = Math.round(creature.maxHp * pct);
    creature.shield = { amount, max: amount, until: now() + duration, pct };
    ties.shields++;
    const player = ctx.player;
    if (player && creature === activeOf()) {
      ctx.fx?.ring(player.pos, { color: '#ffe0a0', radius: 2.2, life: 0.45, y: 0.2 });
      ctx.fx?.burst(player.getFocusPoint(), { color: '#ffe0a0', count: 12, speed: 3.5, size: 0.4, life: 0.45, gravity: -1.5, up: 0.4 });
    }
    ctx.audio?.playSfx('shield');
    emit('partyChanged', ctx.store.get());
  }

  function healActive(amount) {
    const c = activeOf();
    if (!c || !c.alive) return 0;
    const before = c.hp;
    c.hp = Math.min(c.maxHp, c.hp + amount);
    const healed = c.hp - before;
    if (healed > 0) {
      ties.heals += healed;
      ctx.labels?.number(ctx.player?.getFocusPoint?.() || c, healed, { color: '#8ff0a0', text: `+${Math.round(healed)}`, plain: true });
      emit('partyChanged', ctx.store.get());
    }
    return healed;
  }

  function healParty(amount) {
    const st = ctx.store.get();
    let total = 0;
    for (const c of st.party) {
      if (!c.alive) continue;
      const before = c.hp;
      c.hp = Math.min(c.maxHp, c.hp + amount);
      total += c.hp - before;
    }
    ties.heals += total;
    if (total > 0) emit('partyChanged', st);
    return total;
  }

  function healPartyPercent(pct) {
    const st = ctx.store.get();
    let total = 0;
    for (const c of st.party) {
      if (!c.alive) continue;
      const before = c.hp;
      c.hp = Math.min(c.maxHp, c.hp + Math.round(c.maxHp * pct));
      total += c.hp - before;
    }
    ties.heals += total;
    if (total > 0) emit('partyChanged', st);
    return total;
  }

  /** Non-reactive area damage: no aura, no reaction. */
  function splashDamage(pos, radius, amount, element, opts = {}) {
    const { exclude = null, maxTargets = Infinity, from = null, color = null } = opts;
    const dmg = Math.round(amount);
    if (dmg <= 0 || !ctx.enemies) return 0;
    const targets = [];
    for (const e of ctx.enemies.list) {
      if (!e.alive || e === exclude) continue;
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
      if (d <= radius + (e.radius || 0.8) * 0.5) targets.push({ e, d });
    }
    targets.sort((a, b) => a.d - b.d);
    let dealt = 0;
    const col = color || elementColor(element);
    for (let i = 0; i < targets.length && i < maxTargets; i++) {
      const e = targets[i].e;
      e.takeDamage(dmg, { element, from: from || pos, splash: true });
      focusOf(e);
      ctx.fx?.burst(_focus, { color: col, count: 5, speed: 3.5, size: 0.3, life: 0.3, gravity: 3 });
      ctx.labels?.number(_focus, dmg, { element, small: true });
      emit('damage', { enemy: e, amount: dmg, element, splash: true });
      dealt += dmg;
      ties.damageDealt += dmg;
    }
    return dealt;
  }

  /** Persistent zone ticks: direct damage only, never applies aura or reactions. */
  function zoneTick(enemy, amount, element) {
    if (!enemy || !enemy.alive) return 0;
    const dmg = Math.round(amount);
    if (dmg <= 0) return 0;
    enemy.takeDamage(dmg, { element, splash: true });
    focusOf(enemy);
    ctx.labels?.number(_focus, dmg, { element, small: true });
    emit('damage', { enemy, amount: dmg, element, zone: true });
    ties.damageDealt += dmg;
    return dmg;
  }

  function playerHit(enemy, opts = {}) {
    const st = ctx.store.get();
    const active = st.party[st.activeIndex];
    if (!enemy || !enemy.alive || !active) return { damage: 0, reaction: null, died: false };
    const t = now();
    const {
      mult = 1, flat = 0, element = SPECIES[enemy.speciesId].element, direct = true,
      grant = null, knockback = 0, stagger = 0, canReact = true, from = null,
      hideNumber = false, baseOverride = null, stateOverride = null,
    } = opts;

    const base = baseOverride != null ? baseOverride : active.atk * mult + flat;

    // Live aura?
    let liveAura = enemy.aura && enemy.aura.until > t ? enemy.aura : null;
    if (enemy.aura && enemy.aura.until <= t) enemy.aura = null;

    let reaction = null;
    if (direct && canReact && liveAura && liveAura.element && element && liveAura.element !== element) {
      reaction = resolveReaction(liveAura.element, element);
    }

    const vuln = enemy.fracturedUntil > t ? 0.25 : 0;
    const frozenBonus = enemy.frozenUntil > t ? FROZEN_VULN : 0;
    const total = Math.max(1, Math.round(finalDamage(base, { reactionMult: reaction?.mult ?? 1, vuln, frozenBonus })));

    // Aura bookkeeping happens before effects so spread/arc see a clean primary.
    if (reaction) {
      if (reaction.consume) enemy.aura = null;
      else enemy.aura = { element: reaction.keepAuraElement || liveAura.element, until: t + AURA_DURATION };
    } else if (direct && element) {
      enemy.applyAura(element, AURA_DURATION);
    }

    const kb = reaction?.knockback || knockback;
    const extraStagger = stagger + (reaction?.id === 'blast' ? 0.4 : 0);
    _from.copy(from || ctx.player?.pos || enemy.pos);
    enemy.takeDamage(total, { element, from: _from, knockback: kb, stagger: extraStagger });
    ties.damageDealt += total;

    focusOf(enemy);

    // ---------- Reaction effects ----------
    let labelBig = !!reaction;
    if (reaction) {
      ties.reactions++;
      st.stats.reactions = (st.stats.reactions || 0) + 1;
      const col = reaction.color;
      emit('reaction', { id: reaction.id, name: reaction.name, pos: { x: enemy.pos.x, y: enemy.pos.y + 1.4, z: enemy.pos.z }, color: col });
      ctx.labels?.callout?.(_focus, reaction.name, col);
      // Restrained on purpose: one reaction already blooms hard against the dusk/noon
      // exposure, and two overlapping reactions used to white out the whole mid-screen.
      ctx.fx?.ring(enemy.pos, { color: col, radius: reaction.aoeRadius || 3.2, life: 0.5, from: 0.25, opacity: 0.5 });
      ctx.fx?.burst(_focus, { color: col, count: 14, speed: 8.5, size: 0.34, life: 0.5, gravity: 4, up: 0.35 });
      ctx.audio?.playSfx('reaction', { id: reaction.id });
      ctx.hitstop?.(0.07);
      ctx.shake?.(0.36);

      switch (reaction.id) {
        case 'bind': {
          enemy.frozenUntil = Math.max(enemy.frozenUntil, t + (enemy.elite ? reaction.freeze.elite : reaction.freeze.normal));
          ctx.audio?.playSfx('freeze');
          ctx.fx?.ring(enemy.pos, { color: '#c9f2ff', radius: 2.2, life: 0.5, from: 0.2, opacity: 0.45 });
          ctx.fx?.burst(_focus, { color: '#dff8ff', count: 8, speed: 4, size: 0.3, life: 0.55, gravity: 2 });
          break;
        }
        case 'fracture': {
          enemy.fracturedUntil = Math.max(enemy.fracturedUntil, t + reaction.fracture.duration);
          ctx.fx?.ring(enemy.pos, { color: '#e3ccff', radius: 2.6, life: 0.45, from: 0.2, opacity: 0.5 });
          break;
        }
        case 'crystal': {
          grantShield(active, reaction.shield.pct, reaction.shield.duration);
          ctx.fx?.ring(enemy.pos, { color: '#ffd67a', radius: 2.8, life: 0.5, from: 0.2, opacity: 0.5 });
          break;
        }
        case 'spread': {
          const el = reaction.spreadElement;
          ctx.fx?.ring(enemy.pos, { color: '#bff7e8', radius: reaction.spread.radius, life: 0.5, from: 0.4, opacity: 0.5 });
          for (const other of ctx.enemies.list) {
            if (!other.alive || other === enemy) continue;
            const d = Math.hypot(other.pos.x - enemy.pos.x, other.pos.z - enemy.pos.z);
            if (d <= reaction.spread.radius) {
              other.applyAura(el, AURA_DURATION);
              ctx.fx?.burst({ x: other.pos.x, y: other.pos.y + 1.2, z: other.pos.z }, { color: elementColor(el), count: 6, speed: 2.5, size: 0.34, life: 0.45, gravity: 0 });
            }
          }
          break;
        }
        case 'arc': {
          const hits = [];
          for (const other of ctx.enemies.list) {
            if (!other.alive || other === enemy) continue;
            const d = Math.hypot(other.pos.x - enemy.pos.x, other.pos.z - enemy.pos.z);
            if (d <= reaction.chain.radius) hits.push({ other, d });
          }
          hits.sort((a, b) => a.d - b.d);
          const chain = hits.slice(0, reaction.chain.count);
          for (const { other } of chain) {
            ctx.fx?.beam({ x: enemy.pos.x, y: enemy.pos.y + 1.2, z: enemy.pos.z }, { x: other.pos.x, y: other.pos.y + 1.2, z: other.pos.z }, { color: '#d9c8ff', width: 0.22, life: 0.28 });
          }
          splashDamage(enemy.pos, reaction.chain.radius, total * reaction.chain.mult, element, { exclude: enemy, maxTargets: reaction.chain.count, from: enemy.pos, color: '#c9b1ff' });
          break;
        }
        case 'blast': {
          ctx.fx?.ring(enemy.pos, { color: '#ff9a5e', radius: reaction.aoeRadius, life: 0.55, from: 0.3, opacity: 0.5 });
          ctx.fx?.burst(_focus, { color: '#ffc27a', count: 14, speed: 10, size: 0.38, life: 0.5, gravity: 3, up: 0.5 });
          splashDamage(enemy.pos, reaction.aoeRadius, total * 0.5, element, { exclude: enemy, from: enemy.pos, color: '#ffb27a' });
          ctx.shake?.(0.5);
          break;
        }
        case 'scald': {
          ctx.fx?.ring(enemy.pos, { color: '#ffd2a8', radius: reaction.aoeRadius, life: 0.5, from: 0.3, opacity: 0.5 });
          splashDamage(enemy.pos, reaction.aoeRadius, total * 0.5, element, { exclude: enemy, from: enemy.pos, color: '#ffcf9e' });
          break;
        }
        case 'shatter': {
          ctx.fx?.burst(_focus, { color: '#d9ecff', count: 10, speed: 11, size: 0.28, life: 0.42, gravity: 9, up: 0.5 });
          ctx.fx?.ring(enemy.pos, { color: '#ffe9dc', radius: 3, life: 0.45, from: 0.2, opacity: 0.45 });
          ctx.shake?.(0.5);
          break;
        }
        default: break;
      }
    } else {
      ctx.fx?.burst(_focus, { color: elementColor(element), count: 7, speed: 4.5, size: 0.32, life: 0.3, gravity: 3 });
      ctx.hitstop?.(0.04);
      ctx.shake?.(0.12);
    }

    if (!hideNumber) ctx.labels?.number(_focus, total, { element, big: labelBig, color: reaction?.color || null });

    // Energy: once per landing action, then reaction bonus once.
    if (grant && !grant.used) {
      grantEnergy(active, energyFor(grant.kind || 'normal'));
      grant.used = true;
    }
    if (reaction) grantEnergy(active, energyFor('reaction'));

    ctx.audio?.playSfx('hit', { reaction: !!reaction });
    emit('damage', { enemy, amount: total, element, reaction: reaction?.id || null, player: false, died: !enemy.alive });
    return { damage: total, reaction, died: !enemy.alive };
  }

  function hurtPlayer(amount, opts = {}) {
    const player = ctx.player;
    if (!player || player.isInvulnerable()) return false;
    const st = ctx.store.get();
    const active = st.party[st.activeIndex];
    if (!active || !active.alive) return false;
    const t = now();
    let dmg = Math.max(1, Math.round(amount));
    const { element = null, fromPos = null } = opts;

    // Shield absorbs first.
    if (active.shield && active.shield.until > t && active.shield.amount > 0) {
      const absorbed = Math.min(active.shield.amount, dmg);
      active.shield.amount -= absorbed;
      dmg -= absorbed;
      const fp = player.getFocusPoint();
      ctx.labels?.number(fp, absorbed, { color: '#ffe4ad', text: `-${Math.round(absorbed)}`, small: true });
      if (active.shield.amount <= 0) active.shield = null;
      if (dmg <= 0) {
        ctx.fx?.ring(player.pos, { color: '#ffe4ad', radius: 1.7, life: 0.3, y: 0.4 });
        ctx.audio?.playSfx('shield', { soft: true });
        player.invulnUntil = Math.max(player.invulnUntil, player._time + 0.2);
        emit('playerDamaged', { amount: absorbed, absorbed: true, element });
        emit('partyChanged', st);
        return absorbed;
      }
    }

    active.hp = Math.max(0, active.hp - dmg);
    ties.damageTaken += dmg;
    player.invulnUntil = player._time + 0.4;
    grantEnergy(active, energyFor('hitTaken'));

    ctx.hud?.hurtFlash?.();
    ctx.audio?.playSfx('hurt');
    ctx.shake?.(0.55);
    ctx.labels?.number(player.getFocusPoint(), dmg, { color: '#ff7a7a', text: `-${dmg}`, plain: true });
    ctx.fx?.burst(player.getFocusPoint(), { color: '#ff8a7a', count: 8, speed: 4, size: 0.34, life: 0.35, gravity: 4 });
    if (fromPos) {
      const dx = player.pos.x - fromPos.x, dz = player.pos.z - fromPos.z;
      const l = Math.hypot(dx, dz) || 1;
      player.vel.x += (dx / l) * 3.2;
      player.vel.z += (dz / l) * 3.2;
    }
    emit('playerDamaged', { amount: dmg, element });
    emit('damage', { player: true, amount: dmg, element });

    if (active.hp <= 0) {
      active.alive = false;
      active.hp = 0;
      active.energy = 0;
      active.shield = null;
      emit('partyChanged', st);
      ctx.audio?.playSfx('faint');
      ctx.playerCombat?.onFaint?.();
    } else {
      emit('partyChanged', st);
    }
    return dmg;
  }

  /** Expires timed shields; called every simulation step. */
  function update(dt) {
    const st = ctx.store.get();
    const t = now();
    for (const c of st.party) {
      if (c.shield && c.shield.until <= t) {
        c.shield = null;
        emit('partyChanged', st);
      }
    }
  }

  return {
    ties,
    playerHit, splashDamage, zoneTick, hurtPlayer,
    healActive, healParty, healPartyPercent,
    addEnergy: grantEnergy, grantEnergy, grantShield, update,
  };
}
