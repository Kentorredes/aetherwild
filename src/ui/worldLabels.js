// World-space DOM layer: damage numbers, reaction callouts, enemy nameplates and
// markers, all projected from 3D to screen coordinates every frame (pooled nodes).
import * as THREE from 'three';
import { ELEMENTS } from '../data/elements.js';
import { elementIcon } from './icons.js';

const _v = new THREE.Vector3();
const NUM_POOL = 28;
const CALLOUT_POOL = 6;
const PLATE_POOL = 24;
const MARKER_POOL = 8;

export function createWorldLabels(container, ctx) {
  const camera = ctx.camera;
  const root = container;

  // ---------- project helper ----------
  let W = 1440, H = 900;
  function measure() {
    W = root.clientWidth || window.innerWidth || 1440;
    H = root.clientHeight || window.innerHeight || 900;
  }
  measure();
  window.addEventListener('resize', measure);

  function project(pos, out) {
    _v.set(pos.x, pos.y, pos.z).project(camera);
    out.x = (_v.x * 0.5 + 0.5) * W;
    out.y = (-_v.y * 0.5 + 0.5) * H;
    out.behind = _v.z > 1 || _v.z < -1;
    return out;
  }
  const _p = { x: 0, y: 0, behind: false };

  // ---------- damage numbers ----------
  const numbersLayer = document.createElement('div');
  numbersLayer.className = 'wl-layer wl-numbers';
  const calloutLayer = document.createElement('div');
  calloutLayer.className = 'wl-layer wl-callouts';
  const plateLayer = document.createElement('div');
  plateLayer.className = 'wl-layer wl-plates';
  const markerLayer = document.createElement('div');
  markerLayer.className = 'wl-layer wl-markers';
  root.append(numbersLayer, plateLayer, markerLayer, calloutLayer);

  const numbers = [];
  for (let i = 0; i < NUM_POOL; i++) {
    const node = document.createElement('div');
    node.className = 'wl-number';
    node.style.display = 'none';
    numbersLayer.appendChild(node);
    numbers.push({ node, active: false, life: 0, maxLife: 0.85, pos: new THREE.Vector3(), rise: 36, drift: 0, big: false, small: false, isText: false });
  }
  let numCursor = 0;

  function number(worldPos, amount, opts = {}) {
    const { element = null, big = false, small = false, text = null, color = null, plain = false } = opts;
    let slot = null;
    for (let i = 0; i < NUM_POOL; i++) {
      const n = numbers[(numCursor + i) % NUM_POOL];
      if (!n.active) { slot = n; numCursor = (numCursor + i + 1) % NUM_POOL; break; }
    }
    if (!slot) return;
    slot.active = true;
    slot.isText = text != null;
    slot.life = slot.maxLife = big ? 1.05 : small ? 0.7 : 0.85;
    slot.big = !!big;
    slot.small = !!small && !big;
    slot.pos.set(worldPos.x + (Math.random() - 0.5) * 0.5, worldPos.y + 0.2, worldPos.z);
    slot.rise = big ? 46 : small ? 24 : 38;
    slot.drift = (Math.random() - 0.5) * (big ? 22 : 28);
    const col = color || (small && element ? ELEMENTS[element]?.color : null) || (plain && element ? ELEMENTS[element]?.color : null) || '#fff6e8';
    slot.node.classList.toggle('big', slot.big);
    slot.node.classList.toggle('small', slot.small);
    slot.node.style.setProperty('--c', col);
    slot.node.textContent = text != null ? String(text) : String(Math.round(amount || 0));
    slot.node.style.display = 'block';
    slot.node.style.opacity = '0';
  }

  // ---------- reaction callouts ----------
  const callouts = [];
  for (let i = 0; i < CALLOUT_POOL; i++) {
    const node = document.createElement('div');
    node.className = 'wl-callout';
    node.style.display = 'none';
    calloutLayer.appendChild(node);
    callouts.push({ node, active: false, life: 0, maxLife: 1.2, pos: new THREE.Vector3(), drift: 0 });
  }
  let calloutCursor = 0;

  function callout(worldPos, text, color = '#ffe3a6') {
    const slot = callouts[calloutCursor];
    calloutCursor = (calloutCursor + 1) % CALLOUT_POOL;
    slot.active = true;
    slot.life = slot.maxLife = 1.2;
    slot.pos.set(worldPos.x, worldPos.y + 0.35, worldPos.z);
    slot.drift = (Math.random() - 0.5) * 18;
    slot.node.textContent = text;
    slot.node.style.setProperty('--c', color);
    slot.node.style.display = 'block';
  }

  // ---------- enemy nameplates ----------
  const plates = [];
  for (let i = 0; i < PLATE_POOL; i++) {
    const node = document.createElement('div');
    node.className = 'wl-plate';
    node.style.display = 'none';
    node.innerHTML = `
      <div class="wl-plate-row">
        <span class="wl-pip"></span>
        <span class="wl-name"></span>
        <span class="wl-lv"></span>
        <span class="wl-elite-tag">Elite</span>
      </div>
      <div class="wl-hp"><i class="wl-hp-fill"></i><i class="wl-hp-ward"></i></div>
      <div class="wl-orb"><span class="wl-orb-key">F</span><span>Throw Orb</span></div>`;
    plateLayer.appendChild(node);
    plates.push({
      node, inUse: false, enemy: null,
      pip: node.querySelector('.wl-pip'), name: node.querySelector('.wl-name'), lv: node.querySelector('.wl-lv'),
      hpFill: node.querySelector('.wl-hp-fill'), hpWard: node.querySelector('.wl-hp-ward'), orb: node.querySelector('.wl-orb'),
      cache: { hp: -1, maxHp: -1, ward: -1, aura: '', weakened: null, elite: null },
    });
  }

  function nameplate(enemy) {
    let slot = plates.find((p) => !p.inUse) || null;
    if (!slot) {
      // Recycle the plate whose enemy is dead or farthest away.
      slot = plates.find((p) => !p.enemy || !p.enemy.alive) || plates[0];
      if (slot.enemy && slot.enemy.labelHandle === slot.handle) slot.enemy.labelHandle = null;
    }
    slot.inUse = true;
    slot.enemy = enemy;
    const el = ELEMENTS[enemy.species.element] || { color: '#ffffff', name: '' };
    const isElite = !!enemy.elite;
    slot.node.classList.toggle('elite', isElite);
    slot.node.style.setProperty('--el', el.color);
    slot.pip.style.background = el.color;
    slot.pip.style.boxShadow = `0 0 8px ${el.color}`;
    slot.pip.title = el.name || '';
    slot.pip.innerHTML = elementIcon(enemy.species.element, 11);
    slot.name.textContent = enemy.name;
    slot.lv.textContent = `Lv ${enemy.level}`;
    slot.eliteTag = slot.node.querySelector('.wl-elite-tag');
    slot.cache = { hp: -1, maxHp: -1, ward: -1, aura: '', weakened: null, elite: isElite, dead: null, dim: null };
    slot.node.style.display = 'none';
    const handle = {
      slot,
      update() { /* refreshed every frame by labels.update */ },
      remove() {
        if (slot.enemy === enemy) slot.enemy = null;
        slot.inUse = false;
        slot.handle = null;
        slot.node.style.display = 'none';
        if (enemy.labelHandle === handle) enemy.labelHandle = null;
      },
    };
    slot.handle = handle;
    return handle;
  }

  function updatePlate(slot, dt) {
    const e = slot.enemy;
    const node = slot.node;
    if (!e) { node.style.display = 'none'; return; }
    if (!e.alive) { node.style.display = 'none'; return; }
    const dist = Math.hypot(e.pos.x - camera.position.x, e.pos.z - camera.position.z, e.pos.y - camera.position.y);
    const topY = e.pos.y + (e.model?.height ?? 2.1) * 0.94 + 0.42;
    project({ x: e.pos.x, y: topY, z: e.pos.z }, _p);
    if (_p.behind || dist > 48 || _p.x < -80 || _p.x > W + 80 || _p.y < -40 || _p.y > H + 40) {
      if (slot.cache.dim !== true) { node.style.display = 'none'; slot.cache.dim = true; }
      return;
    }
    if (slot.cache.dim !== false) { node.style.display = 'block'; slot.cache.dim = false; }
    const s = Math.max(0.72, Math.min(1.02, 1.08 - dist / 90));
    node.style.transform = `translate3d(${_p.x.toFixed(1)}px, ${_p.y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${s.toFixed(3)})`;
    node.style.opacity = dist > 40 ? String(Math.max(0.25, 1 - (dist - 40) / 8)) : '1';

    const c = slot.cache;
    if (c.hp !== e.hp || c.maxHp !== e.maxHp) {
      c.hp = e.hp; c.maxHp = e.maxHp;
      const pct = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
      slot.hpFill.style.width = `${(pct * 100).toFixed(1)}%`;
      slot.hpFill.style.background = pct <= 0.35 ? 'linear-gradient(90deg, #ffcf6a, #ff9a4a)' : '';
    }
    const ward = (e.ward > 0 && (ctx.now || 0) < e.wardUntil) ? e.ward / Math.max(1, e.maxHp) : 0;
    if (c.ward !== ward) {
      c.ward = ward;
      slot.hpWard.style.display = ward > 0 ? 'block' : 'none';
      slot.hpWard.style.width = `${Math.min(100, ward * 100).toFixed(1)}%`;
    }
    const auraEl = e.aura && e.aura.until > (ctx.now || 0) ? e.aura.element : '';
    if (c.aura !== auraEl) {
      c.aura = auraEl;
      const col = auraEl ? ELEMENTS[auraEl]?.color : '';
      node.style.setProperty('--aura', col || 'transparent');
      node.classList.toggle('has-aura', !!auraEl);
    }
    const weak = !!e.weakened;
    if (c.weakened !== weak) {
      c.weakened = weak;
      node.classList.toggle('weakened', weak);
      slot.orb.style.display = weak ? 'flex' : 'none';
    }
    const frozen = (ctx.now || 0) < e.frozenUntil;
    node.classList.toggle('frozen', frozen);
    node.classList.toggle('enraged', (ctx.now || 0) < e.enragedUntil);
  }

  // ---------- markers (interaction pings) ----------
  const markers = [];
  for (let i = 0; i < MARKER_POOL; i++) {
    const node = document.createElement('div');
    node.className = 'wl-marker';
    node.style.display = 'none';
    node.innerHTML = '<span class="wl-marker-diamond"></span><span class="wl-marker-label"></span>';
    markerLayer.appendChild(node);
    markers.push({ node, active: false, pos: new THREE.Vector3(), label: '', color: '#ffe3a6', labelEl: node.querySelector('.wl-marker-label') });
  }
  let markerCursor = 0;
  function marker(worldPos, opts = {}) {
    const m = markers[markerCursor];
    markerCursor = (markerCursor + 1) % MARKER_POOL;
    m.active = true;
    m.pos.set(worldPos.x, worldPos.y, worldPos.z);
    m.label = opts.label || '';
    m.color = opts.color || '#ffe3a6';
    m.labelEl.textContent = m.label;
    m.node.style.setProperty('--c', m.color);
    m.node.style.display = m.label ? 'flex' : 'none';
    return {
      setPos(pos) { m.pos.set(pos.x, pos.y, pos.z); },
      remove() { m.active = false; m.node.style.display = 'none'; },
    };
  }

  // ---------- per-frame ----------
  function update(dt) {
    // numbers
    for (const n of numbers) {
      if (!n.active) continue;
      n.life -= dt;
      if (n.life <= 0) { n.active = false; n.node.style.display = 'none'; continue; }
      project(n.pos, _p);
      if (_p.behind) { n.node.style.opacity = '0'; continue; }
      const t = 1 - n.life / n.maxLife;
      const ease = 1 - (1 - t) * (1 - t);
      const y = _p.y - ease * n.rise;
      const x = _p.x + n.drift * ease;
      let scale = n.big ? 1.18 : n.small ? 0.92 : 0.98;
      if (t < 0.16) {
        const k = t / 0.16;
        scale *= n.big ? 0.7 + 0.62 * k : 0.82 + 0.3 * k;
      } else if (t > 0.82) {
        scale *= 1 - 0.12 * ((t - 0.82) / 0.18);
      }
      const op = t > 0.62 ? Math.max(0, 1 - (t - 0.62) / 0.34) : 1;
      n.node.style.opacity = op.toFixed(3);
      n.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }
    // callouts
    for (const c of callouts) {
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) { c.active = false; c.node.style.display = 'none'; continue; }
      project(c.pos, _p);
      if (_p.behind) { c.node.style.opacity = '0'; continue; }
      const t = 1 - c.life / c.maxLife;
      let scale = 1;
      if (t < 0.2) {
        const k = t / 0.2;
        scale = 0.55 + 0.52 * (1 - Math.pow(1 - k, 3));
      } else if (t < 0.34) {
        scale = 1.07 - 0.07 * ((t - 0.2) / 0.14);
      }
      const y = _p.y - (1 - Math.pow(1 - t, 2.2)) * 34;
      const x = _p.x + c.drift * t;
      const op = t < 0.08 ? t / 0.08 : t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
      c.node.style.opacity = op.toFixed(3);
      c.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }
    // nameplates
    for (const slot of plates) {
      if (!slot.inUse) continue;
      updatePlate(slot, dt);
    }
    // markers
    for (const m of markers) {
      if (!m.active) continue;
      project(m.pos, _p);
      if (_p.behind) { m.node.style.opacity = '0'; continue; }
      m.node.style.opacity = '1';
      m.node.style.transform = `translate3d(${_p.x.toFixed(1)}px, ${_p.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  function clearAll() {
    for (const n of numbers) { n.active = false; n.node.style.display = 'none'; }
    for (const c of callouts) { c.active = false; c.node.style.display = 'none'; }
    for (const m of markers) { m.active = false; m.node.style.display = 'none'; }
    for (const p of plates) { p.inUse = false; p.enemy = null; p.node.style.display = 'none'; }
  }

  return { number, callout, nameplate, marker, update, clearAll, root };
}
