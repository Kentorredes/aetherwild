// World objects: six elemental beacons (awaken / rest / fast travel),
// 18 shard chests (instanced bodies + lids) and 42 energy motes (one Points cloud).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REGIONS, REGION_BY_ID, PLAY_RADIUS, WATER_LEVEL } from '../data/regions.js';
import { heightAt, slopeAt, waterDepthAt, regionAt, nearestDrySpot } from '../engine/terrain.js';
import { elementColor } from '../data/elements.js';
import { ENERGY } from './combatRules.js';
import { mulberry32, TAU } from '../engine/math.js';

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _dummy = new THREE.Object3D();
const _c = new THREE.Color();

/** Adds a flat vertex color attribute to an indexed geometry. */
function paint(geo, color) {
  const col = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function merge(parts) {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

export function createWorldObjects(ctx) {
  const scene = ctx.scene;
  const root = new THREE.Group();
  root.name = 'world-objects';
  scene.add(root);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const M = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const RX = (a) => new THREE.Matrix4().makeRotationX(a);
  const RY = (a) => new THREE.Matrix4().makeRotationY(a);
  const mul = (a, b) => new THREE.Matrix4().multiplyMatrices(a, b);

  const st = () => ctx.store.get();

  // =====================================================================
  // BEACONS
  // =====================================================================
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.86, metalness: 0.04, flatShading: true });

  // Shared stone body: stepped plinth + four-sided obelisk + cap.
  const beaconBodyGeo = merge([
    paint(new THREE.BoxGeometry(2.9, 0.42, 2.9).translate(0, 0.21, 0), '#7d786c'),
    paint(new THREE.BoxGeometry(2.1, 0.34, 2.1).translate(0, 0.58, 0), '#938d7e'),
    paint(new THREE.CylinderGeometry(0.42, 0.78, 3.3, 4, 1).rotateY(Math.PI / 4).translate(0, 2.4, 0), '#a39c8b'),
    paint(new THREE.ConeGeometry(0.5, 0.62, 4, 1).rotateY(Math.PI / 4).translate(0, 4.36, 0), '#c9bd9c'),
    paint(new THREE.BoxGeometry(1.9, 0.16, 0.32).translate(0, 0.84, 1.06), '#8a8476'),
    paint(new THREE.BoxGeometry(0.32, 0.16, 1.9).translate(1.06, 0.84, 0), '#8a8476'),
  ]);
  // Element runes: a vertical strip on each face near the top, plus a diamond near the base.
  const beaconRuneGeo = merge([
    new THREE.BoxGeometry(0.15, 0.9, 0.06).translate(0, 3.05, 0.585),
    new THREE.BoxGeometry(0.06, 0.9, 0.15).translate(0.585, 3.05, 0),
    new THREE.BoxGeometry(0.22, 0.22, 0.08).rotateZ(Math.PI / 4).translate(0, 1.55, 0.68),
    new THREE.BoxGeometry(0.08, 0.22, 0.22).rotateX(Math.PI / 4).translate(0.68, 1.55, 0),
  ]);
  // Twin floating rings around the spire.
  const beaconRingGeo = merge([
    new THREE.TorusGeometry(1.55, 0.065, 6, 44).rotateX(Math.PI / 2),
    new THREE.TorusGeometry(1.05, 0.05, 6, 36).rotateX(Math.PI / 2 + 0.42).translate(0, 0.36, 0),
  ]);
  // Light column that stays on once awakened.
  const pillarGeo = new THREE.CylinderGeometry(0.85, 1.9, 38, 16, 1, true).translate(0, 19, 0);

  const beacons = [];
  REGIONS.forEach((reg, i) => {
    const spot = nearestDrySpot(reg.beacon.x, reg.beacon.z, 0.9, 70);
    const x = spot.x, z = spot.z;
    const y = heightAt(x, z);
    const col = elementColor(reg.element);

    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = i * 1.1 + 0.3;

    const body = new THREE.Mesh(beaconBodyGeo, stoneMat);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const runeMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, toneMapped: false });
    const runes = new THREE.Mesh(beaconRuneGeo, runeMat);
    group.add(runes);

    const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(beaconRingGeo, ringMat);
    ring.position.y = 3.2;
    ring.renderOrder = 3;
    group.add(ring);

    const glowMat = new THREE.SpriteMaterial({ map: ctx.fx.glowTex, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0, toneMapped: false });
    const glow = new THREE.Sprite(glowMat);
    glow.position.set(0, 4.75, 0);
    glow.scale.setScalar(3.4);
    group.add(glow);

    const pillarMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 3.4;
    pillar.visible = false;
    pillar.renderOrder = 2;
    group.add(pillar);

    root.add(group);
    ctx.props.colliders?.push({ x, z, r: 1.75 });
    beacons.push({
      id: reg.id, regionId: reg.id, name: reg.name, element: reg.element, color: col,
      x, y, z, group, body, runeMat, ring, ringMat, glow, glowMat, pillar, pillarMat,
      awake: !!st().beacons[reg.id], spin: i * 0.7, awakeMix: st().beacons[reg.id] ? 1 : 0,
    });
  });

  // One shared point light roams to the nearest awakened beacon.
  const beaconLight = new THREE.PointLight(0xffe2b0, 0, 26, 1.6);
  beaconLight.position.set(0, 5.2, 0);
  scene.add(beaconLight);

  function syncBeaconVisual(b, instant = false) {
    b.awake = !!st().beacons[b.id];
    if (instant) b.awakeMix = b.awake ? 1 : 0;
    const m = b.awakeMix;
    b.runeMat.opacity = 0.28 + 0.5 * m;
    b.ringMat.opacity = 0.26 + 0.36 * m;
    b.glowMat.opacity = 0.46 * m;
    b.pillar.visible = m > 0.02;
    b.pillarMat.opacity = 0.075 * m;
    b.ring.scale.setScalar(0.72 + 0.28 * m);
  }
  beacons.forEach((b) => syncBeaconVisual(b, true));

  // =====================================================================
  // CHESTS (instanced)
  // =====================================================================
  const chestMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.62, metalness: 0.18, emissive: '#3a2408', emissiveIntensity: 0.35 });
  // Body: wooden box, three gold bands, lock plate, feet.
  const chestBodyGeo = merge([
    paint(new THREE.BoxGeometry(1.22, 0.66, 0.8).translate(0, 0.41, 0), '#7a4a26'),
    paint(new THREE.BoxGeometry(1.3, 0.12, 0.88).translate(0, 0.08, 0), '#5a3419'),
    paint(new THREE.BoxGeometry(0.14, 0.7, 0.86).translate(-0.44, 0.41, 0), '#e0b04e'),
    paint(new THREE.BoxGeometry(0.14, 0.7, 0.86).translate(0.44, 0.41, 0), '#e0b04e'),
    paint(new THREE.BoxGeometry(0.12, 0.7, 0.86).translate(0, 0.41, 0), '#b98c3a'),
    paint(new THREE.BoxGeometry(0.24, 0.26, 0.09).translate(0, 0.6, 0.42), '#ffd97a'),
    paint(new THREE.BoxGeometry(1.3, 0.07, 0.86).translate(0, 0.675, 0), '#5a3419'),
  ]);
  // Lid, built around the hinge at (y = 0.7, z = -0.4).
  const lidParts = [
    paint(new THREE.BoxGeometry(1.3, 0.26, 0.88).translate(0, 0.13, 0.44), '#8a5730'),
    paint(new THREE.BoxGeometry(1.2, 0.16, 0.74).translate(0, 0.32, 0.44), '#9a6538'),
    paint(new THREE.BoxGeometry(0.14, 0.34, 0.9).translate(-0.44, 0.17, 0.44), '#e8bc5c'),
    paint(new THREE.BoxGeometry(0.14, 0.34, 0.9).translate(0.44, 0.17, 0.44), '#e8bc5c'),
    paint(new THREE.BoxGeometry(0.12, 0.34, 0.9).translate(0, 0.17, 0.44), '#c49a44'),
  ];
  const chestLidGeo = merge(lidParts).translate(0, 0.7, -0.4);

  const chests = [];
  function findSpot(rng, reg, minR, maxR, keep, minCenter = 11) {
    const b = beacons.find((bb) => bb.regionId === reg.id);
    for (let t = 0; t < 160; t++) {
      const relaxed = t > 90;
      const a = rng() * TAU;
      const r = minR + rng() * (maxR - minR);
      const x = reg.center.x + Math.cos(a) * r;
      const z = reg.center.z + Math.sin(a) * r;
      if (Math.hypot(x, z) > PLAY_RADIUS - 9) continue;
      if (heightAt(x, z) < 0.75 || waterDepthAt(x, z) > 0) continue;
      if (Math.hypot(x - reg.center.x, z - reg.center.z) < minCenter && !relaxed) continue;
      if (regionAt(x, z) !== reg.id && !relaxed) continue;
      if (slopeAt(x, z) > 0.34 && !relaxed) continue;
      if (b && Math.hypot(x - b.x, z - b.z) < 8.5) continue;
      if (ctx.props.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.9)) continue;
      if (keep.some((k) => Math.hypot(k.x - x, k.z - z) < 4.6)) continue;
      return { x, z };
    }
    const a = rng() * TAU;
    return { x: reg.center.x + Math.cos(a) * minR, z: reg.center.z + Math.sin(a) * minR };
  }

  const chestSeeds = [];
  REGIONS.forEach((reg, ri) => {
    const rng = mulberry32(0xc4e57 + ri * 7919);
    const placed = beacons.filter((b) => b.regionId === reg.id).map((b) => ({ x: b.x, z: b.z }));
    for (let k = 0; k < 3; k++) {
      const spot = findSpot(rng, reg, 16, Math.max(20, reg.radius * 0.84), placed);
      placed.push(spot);
      ctx.props.colliders?.push({ x: spot.x, z: spot.z, r: 0.85 });
      const seed = Math.floor(rng() * 1e6);
      const id = `chest_${reg.id}_${k}`;
      const ornate = k === 1; // middle chest of each region is ornate
      chestSeeds.push({ id, regionId: reg.id, index: k, x: spot.x, z: spot.z, y: heightAt(spot.x, spot.z), yaw: rng() * TAU, shards: 2 + (seed % 3), ornate });
    }
  });

  const chestBodyMesh = new THREE.InstancedMesh(chestBodyGeo, chestMat, chestSeeds.length);
  const chestLidMesh = new THREE.InstancedMesh(chestLidGeo, chestMat, chestSeeds.length);
  chestBodyMesh.castShadow = true; chestBodyMesh.receiveShadow = true;
  chestLidMesh.castShadow = true;
  chestBodyMesh.name = 'chest-bodies';
  chestLidMesh.name = 'chest-lids';
  root.add(chestBodyMesh, chestLidMesh);

  let chestsDirty = true;
  chestSeeds.forEach((c, i) => {
    const opened = !!st().chests[c.id];
    const chest = {
      ...c, opened, openT: opened ? 1 : 0, shakeT: 0, scale: c.ornate ? 1.15 : 1,
    };
    chests.push(chest);
    _dummy.position.set(c.x, c.y, c.z);
    _dummy.rotation.set(0, c.yaw, 0);
    _dummy.scale.setScalar(chest.scale);
    _dummy.updateMatrix();
    chestBodyMesh.setMatrixAt(i, _dummy.matrix);
    chestLidMesh.setMatrixAt(i, _dummy.matrix);
    _c.set(c.ornate ? '#ffe1b0' : '#ffffff');
    chestBodyMesh.setColorAt(i, _c);
    chestLidMesh.setColorAt(i, _c);
  });
  chestBodyMesh.instanceMatrix.needsUpdate = true;
  chestLidMesh.instanceMatrix.needsUpdate = true;
  if (chestBodyMesh.instanceColor) chestBodyMesh.instanceColor.needsUpdate = true;
  if (chestLidMesh.instanceColor) chestLidMesh.instanceColor.needsUpdate = true;

  function updateChestLids() {
    for (let i = 0; i < chests.length; i++) {
      const c = chests[i];
      _m.makeTranslation(c.x, c.y, c.z);
      _m2.makeRotationY(c.yaw);
      _m.multiply(_m2);
      _m2.makeScale(c.scale, c.scale, c.scale);
      _m.multiply(_m2);
      const open = c.openT * c.openT * (3 - 2 * c.openT);
      let rot = -1.92 * open;
      if (c.shakeT > 0) rot += Math.sin(c.shakeT * 46) * 0.07 * Math.min(1, c.shakeT * 4);
      _m2.makeRotationX(rot);
      _m.multiply(_m2);
      chestLidMesh.setMatrixAt(i, _m);
    }
    chestLidMesh.instanceMatrix.needsUpdate = true;
  }

  // =====================================================================
  // MOTES (single Points cloud)
  // =====================================================================
  const MOTES_PER_REGION = 7;
  const motes = [];
  const motePos = new Float32Array(REGIONS.length * MOTES_PER_REGION * 3);
  const moteCol = new Float32Array(REGIONS.length * MOTES_PER_REGION * 3);
  REGIONS.forEach((reg, ri) => {
    const rng = mulberry32(0x307e5 + ri * 104729);
    const col = new THREE.Color(elementColor(reg.element));
    for (let k = 0; k < MOTES_PER_REGION; k++) {
      const idx = ri * MOTES_PER_REGION + k;
      const id = `mote_${reg.id}_${k}`;
      let x = reg.center.x, z = reg.center.z;
      for (let t = 0; t < 40; t++) {
        const a = rng() * TAU;
        const r = 7 + rng() * Math.max(10, reg.radius * 0.82 - 7);
        const px = reg.center.x + Math.cos(a) * r, pz = reg.center.z + Math.sin(a) * r;
        if (Math.hypot(px, pz) > PLAY_RADIUS - 8) continue;
        if (heightAt(px, pz) < 0.7) continue;
        if (regionAt(px, pz) !== reg.id && t < 26) continue;
        x = px; z = pz;
        break;
      }
      const gy = heightAt(x, z);
      const baseY = gy + 1.5 + rng() * 0.7;
      const collected = !!st().motes[id];
      motes.push({ id, regionId: reg.id, index: idx, x, z, baseY, amp: 0.16 + rng() * 0.12, speed: 1.3 + rng() * 0.9, phase: rng() * TAU, collected, y: baseY });
      motePos[idx * 3] = x;
      motePos[idx * 3 + 1] = collected ? -999 : baseY;
      motePos[idx * 3 + 2] = z;
      moteCol[idx * 3] = col.r; moteCol[idx * 3 + 1] = col.g; moteCol[idx * 3 + 2] = col.b;
    }
  });
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
  const moteMat = new THREE.PointsMaterial({
    map: ctx.fx.glowTex, size: 1.0, sizeAttenuation: true, transparent: true, opacity: 0.95,
    vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.name = 'motes';
  motePoints.frustumCulled = false;
  root.add(motePoints);

  // =====================================================================
  // Gameplay API
  // =====================================================================
  function emit(event, payload) { ctx.store.emit(event, payload); }

  function healAll(revive = true) {
    const s = st();
    let changed = false;
    for (const c of s.party) {
      if (revive && !c.alive) { c.alive = true; changed = true; }
      if (c.alive && c.hp < c.maxHp) { c.hp = c.maxHp; changed = true; }
      if (c.shield) { c.shield = null; changed = true; }
    }
    if (changed) emit('partyChanged', s);
    return changed;
  }

  function awakenBeacon(id) {
    const b = beacons.find((x) => x.id === id);
    const s = st();
    if (!b || s.beacons[id]) return false;
    s.beacons[id] = true;
    s.shards += 3;
    s.respawn = { x: b.x, z: b.z + 2.6 };
    const wasDown = s.party.some((c) => !c.alive);
    healAll(true);
    syncBeaconVisual(b, false);
    ctx.fx?.pillar({ x: b.x, y: b.y, z: b.z }, { color: b.color, height: 42, life: 2.6, radius: 1.7 });
    ctx.fx?.ring({ x: b.x, y: b.y, z: b.z }, { color: b.color, radius: 9, life: 0.9, from: 0.4 });
    ctx.fx?.burst({ x: b.x, y: b.y + 2.5, z: b.z }, { color: b.color, count: 36, speed: 9, size: 0.5, life: 0.9, gravity: -2, up: 0.6 });
    ctx.audio?.playSfx('beacon');
    emit('shardsChanged', s.shards);
    emit('beaconAwakened', { id, regionId: b.regionId, name: b.name, element: b.element, color: b.color, shards: 3, pos: { x: b.x, y: b.y, z: b.z } });
    return true;
  }

  function restAt(id) {
    const b = beacons.find((x) => x.id === id);
    const s = st();
    if (!b || !s.beacons[id]) return false;
    healAll(true);
    ctx.fx?.ring({ x: b.x, y: b.y, z: b.z }, { color: b.color, radius: 5, life: 0.7, from: 0.3 });
    ctx.fx?.burst({ x: b.x, y: b.y + 1.6, z: b.z }, { color: '#dff8ff', count: 18, speed: 3.5, size: 0.4, life: 0.8, gravity: -1.6, up: 0.5 });
    ctx.audio?.playSfx('heal');
    ctx.hud?.toast?.('Your party is fully rested.');
    return true;
  }

  function travelTo(id) {
    const b = beacons.find((x) => x.id === id);
    const s = st();
    const p = ctx.player;
    if (!b || !s.beacons[id] || !p) return false;
    const tx = b.x, tz = b.z + 2.6;
    p.teleport(tx, tz);
    s.respawn = { x: tx, z: tz };
    healAll(true);
    ctx.enemies?.resetLeashNear({ x: tx, z: tz }, 22);
    ctx.fx?.pillar({ x: b.x, y: b.y, z: b.z }, { color: b.color, height: 22, life: 1.4, radius: 1.3 });
    ctx.fx?.ring({ x: tx, y: heightAt(tx, tz), z: tz }, { color: b.color, radius: 3.4, life: 0.6, from: 0.3 });
    ctx.audio?.playSfx('beacon', { soft: true });
    return true;
  }

  function openChest(chest) {
    if (!chest || chest.opened) return false;
    const s = st();
    chest.opened = true;
    chest.shakeT = 0.42;
    chest.openT = 0.0001;
    chestsDirty = true;
    s.chests[chest.id] = true;
    s.shards += chest.shards;
    s.stats.chests = (s.stats.chests || 0) + 1;
    ctx.audio?.playSfx('chest');
    ctx.fx?.burst({ x: chest.x, y: chest.y + 0.9, z: chest.z }, { color: chest.ornate ? '#ffe6a8' : '#ffd27a', count: chest.ornate ? 26 : 16, speed: 5.5, size: 0.42, life: 0.7, gravity: -2.5, up: 0.6 });
    ctx.fx?.ring({ x: chest.x, y: chest.y + 0.05, z: chest.z }, { color: '#ffd27a', radius: 2.4, life: 0.55, from: 0.2 });
    emit('shardsChanged', s.shards);
    emit('chestOpened', { id: chest.id, regionId: chest.regionId, shards: chest.shards, ornate: chest.ornate, pos: { x: chest.x, y: chest.y, z: chest.z } });
    return true;
  }

  function openTravel(id) {
    if (ctx.onOpenTravel) return ctx.onOpenTravel(id);
    return restAt(id);
  }

  let current = null;
  function getInteraction() {
    const p = ctx.player;
    if (!p) { current = null; return null; }
    let best = null, bestD = Infinity;
    for (const c of chests) {
      if (c.opened) continue;
      const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
      if (d <= 2.6 && d < bestD) {
        bestD = d;
        best = { type: 'chest', id: c.id, label: c.ornate ? 'Open Ornate Chest' : 'Open Chest', pos: { x: c.x, y: c.y, z: c.z }, run: () => openChest(c) };
      }
    }
    for (const b of beacons) {
      const d = Math.hypot(b.x - p.pos.x, b.z - p.pos.z);
      if (d <= 3.4 && d < bestD) {
        bestD = d;
        const awake = !!st().beacons[b.id];
        best = {
          type: 'beacon', id: b.id, label: awake ? 'Rest at Beacon' : 'Awaken Beacon',
          pos: { x: b.x, y: b.y, z: b.z },
          run: () => (awake ? openTravel(b.id) : awakenBeacon(b.id)),
        };
      }
    }
    current = best;
    return best;
  }

  function clearInteraction() { current = null; }

  // =====================================================================
  // Per-frame update
  // =====================================================================
  const _p = new THREE.Vector3();
  let chatterT = 0;

  function update(dt) {
    const now = ctx.now || 0;
    const p = ctx.player;
    const s = st();

    // Beacons
    let nearBeacon = null, nearDist = 48;
    for (const b of beacons) {
      const want = s.beacons[b.id] ? 1 : 0;
      if (b.awakeMix !== want) {
        b.awakeMix += (want - b.awakeMix) * Math.min(1, dt * 2.2);
        if (Math.abs(want - b.awakeMix) < 0.01) b.awakeMix = want;
        syncBeaconVisual(b);
      }
      b.spin += dt * (0.25 + 1.15 * b.awakeMix);
      b.ring.rotation.y = b.spin;
      b.ring.position.y = 3.25 + Math.sin(now * 1.1 + b.x) * 0.12;
      if (b.awakeMix > 0.02) {
        b.pillarMat.opacity = (0.065 + 0.022 * Math.sin(now * 2.3 + b.z)) * b.awakeMix;
        b.glowMat.opacity = (0.4 + 0.12 * Math.sin(now * 3 + b.x)) * b.awakeMix;
        b.glow.scale.setScalar(2.5 + 0.35 * Math.sin(now * 2.6 + b.z));
        if (p) {
          const d = Math.hypot(b.x - p.pos.x, b.z - p.pos.z);
          if (d < nearDist) { nearDist = d; nearBeacon = b; }
        }
      }
      // Occasional rising sparkles from awakened beacons near the player.
      if (b.awakeMix > 0.6 && p && Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < 34) {
        if (Math.random() < dt * 2.2) {
          ctx.fx?.trail({ x: b.x + (Math.random() - 0.5) * 1.6, y: b.y + 0.6 + Math.random() * 2.6, z: b.z + (Math.random() - 0.5) * 1.6 }, b.color, 0.26, 0.9, -1.6);
        }
      }
    }
    if (nearBeacon) {
      beaconLight.position.set(nearBeacon.x, nearBeacon.y + 5.0, nearBeacon.z);
      beaconLight.color.set(nearBeacon.color);
      const fade = Math.max(0, 1 - nearDist / 48);
      beaconLight.intensity = 42 * fade * nearBeacon.awakeMix;
    } else {
      beaconLight.intensity = Math.max(0, beaconLight.intensity - dt * 80);
    }

    // Chests
    let lidsAnimating = false;
    for (const c of chests) {
      const want = s.chests[c.id] ? true : false;
      if (want && !c.opened) { c.opened = true; c.openT = 1; c.shakeT = 0; chestsDirty = true; }
      else if (!want && c.opened) { c.opened = false; c.openT = 0; c.shakeT = 0; chestsDirty = true; }
      if (c.opened && c.openT < 1) { c.openT = Math.min(1, c.openT + dt * 2.8); lidsAnimating = true; }
      if (c.shakeT > 0) { c.shakeT = Math.max(0, c.shakeT - dt); lidsAnimating = true; }
      if (c.opened && c.openT >= 1 && c.shakeT <= 0) {
        // gentle glint so opened chests read as looted, not bugged
        if (p && Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 26 && Math.random() < dt * 0.7) {
          ctx.fx?.trail({ x: c.x + (Math.random() - 0.5) * 0.6, y: c.y + 0.5, z: c.z + (Math.random() - 0.5) * 0.4 }, '#ffd27a', 0.2, 0.5, -0.6);
        }
      }
    }
    if (lidsAnimating || chestsDirty) {
      updateChestLids();
      chestsDirty = false;
    }

    // Motes
    let motesMoved = false;
    const active = s.party[s.activeIndex];
    for (const m of motes) {
      if (m.collected) {
        if (s.motes[m.id] === undefined) {
          // state was externally reset (new journey) — restore the mote.
          m.collected = false;
          motePos[m.index * 3 + 1] = m.y;
          motesMoved = true;
        } else continue;
      }
      if (s.motes[m.id]) {
        m.collected = true;
        motePos[m.index * 3 + 1] = -999;
        motesMoved = true;
        continue;
      }
      const y = m.baseY + Math.sin(now * m.speed + m.phase) * m.amp;
      if (Math.abs(m.y - y) > 0.002) motesMoved = true;
      m.y = y;
      motePos[m.index * 3 + 1] = y;
      if (p && active && active.alive && active.energy < active.maxEnergy) {
        const dx = m.x - p.pos.x, dz = m.z - p.pos.z;
        if (dx * dx + dz * dz < 1.8 * 1.8 && Math.abs(y - (p.pos.y + 1.0)) < 2.6) {
          m.collected = true;
          s.motes[m.id] = true;
          motePos[m.index * 3 + 1] = -999;
          motesMoved = true;
          ctx.combat?.addEnergy(active, ENERGY.mote);
          ctx.audio?.playSfx('mote');
          ctx.fx?.burst({ x: m.x, y, z: m.z }, { color: elementColor(REGION_BY_ID[m.regionId].element), count: 10, speed: 3, size: 0.34, life: 0.45, gravity: -1.5, up: 0.4 });
          ctx.fx?.ring({ x: p.pos.x, y: p.pos.y + 0.1, z: p.pos.z }, { color: elementColor(REGION_BY_ID[m.regionId].element), radius: 1.5, life: 0.35, from: 0.2 });
          emit('moteCollected', { id: m.id, energy: ENERGY.mote });
        }
      }
    }
    if (motesMoved) moteGeo.attributes.position.needsUpdate = true;

    // Keep the HUD prompt's current reference fresh.
    void _p; void _dummy; void RY; void V; void WATER_LEVEL; void chatterT;
  }

  const api = {
    update, getInteraction, clearInteraction,
    awakenBeacon, restAt, travelTo, openTravel,
    openChest,
    chests, motes, beacons,
    get current() { return current; },
    get awakeCount() { return beacons.filter((b) => st().beacons[b.id]).length; },
    syncAll() { beacons.forEach((b) => syncBeaconVisual(b, true)); },
  };
  return api;
}
