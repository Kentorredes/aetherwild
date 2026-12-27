// World objects: six elemental beacons (awaken / rest / fast travel),
// 18 shard chests (instanced bodies + lids) and 42 energy motes (one Points cloud).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { REGIONS, REGION_BY_ID, PLAY_RADIUS } from '../data/regions.js';
import { heightAt, regionAt, nearestDrySpot } from '../engine/terrain.js';
import { elementColor } from '../data/elements.js';
import { ENERGY } from './combatRules.js';
import { mulberry32, TAU } from '../engine/math.js';
import { injectSurfaceDetail } from '../engine/detail.js';

// 18 shard chests: 3 per region, pinned to the placements the procedural generator produced before
// the visual overhaul (see the table comment where the seeds are consumed).
const CHEST_TABLE = [
  { regionId: 'heartfield', index: 0, x: 6.8334783027101365, z: 33.227346652142536, yaw: 2.6789724835799413, shards: 3 },
  { regionId: 'heartfield', index: 1, x: 18.018238855414513, z: -15.979799579648283, yaw: 6.237755338587614, shards: 2 },
  { regionId: 'heartfield', index: 2, x: -36.918199055606, z: -8.403838969279125, yaw: 1.4324013228646213, shards: 2 },
  { regionId: 'mirrormere', index: 0, x: -85.0866283407432, z: 71.96305856811576, yaw: 3.9647238439878443, shards: 3 },
  { regionId: 'mirrormere', index: 1, x: -90.42084373554607, z: 70.65512762563665, yaw: 2.762016789702909, shards: 3 },
  { regionId: 'mirrormere', index: 2, x: -68.38185158153252, z: 52.52531440577403, yaw: 5.213647384289216, shards: 2 },
  { regionId: 'frostspine', index: 0, x: -36.12538653139173, z: -65.17075471513749, yaw: 0.5651844027246847, shards: 2 },
  { regionId: 'frostspine', index: 1, x: 16.825380488702365, z: -124.66774314452525, yaw: 0.4487573037429704, shards: 3 },
  { regionId: 'frostspine', index: 2, x: -16.263377043361572, z: -81.4929736438024, yaw: 2.850530307229056, shards: 4 },
  { regionId: 'cindercrag', index: 0, x: 61.28765688807229, z: 112.84108000556567, yaw: 1.8488929706592243, shards: 4 },
  { regionId: 'cindercrag', index: 1, x: 113.34617259630735, z: 84.25560969006399, yaw: 4.826234998871184, shards: 3 },
  { regionId: 'cindercrag', index: 2, x: 117.90690473968948, z: 83.0915038106082, yaw: 4.830122283809348, shards: 3 },
  { regionId: 'stormreach', index: 0, x: 60.470317829971115, z: -47.98946046482402, yaw: 2.4107130275311146, shards: 4 },
  { regionId: 'stormreach', index: 1, x: 135.35158861021188, z: -0.1314679764340667, yaw: 4.019123863018422, shards: 3 },
  { regionId: 'stormreach', index: 2, x: 69.4680311613721, z: -62.026758981954, yaw: 0.27095668931370454, shards: 3 },
  { regionId: 'ruinhollow', index: 0, x: 8.04908219578282, z: 143.35739571444725, yaw: 4.199535875457182, shards: 2 },
  { regionId: 'ruinhollow', index: 1, x: 12.156430431764939, z: 154.41565605326517, yaw: 3.7403953102268366, shards: 3 },
  { regionId: 'ruinhollow', index: 2, x: -5.6849437967247205, z: 123.18505687689616, yaw: 3.4307786246491103, shards: 2 },
];

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _dummy = new THREE.Object3D();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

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

/** Paints each vertex from fn(x, y, z, ny) -> THREE.Color. */
function paintBy(geo, fn) {
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), nrm ? nrm.getY(i) : 0);
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Merges parts into one non-indexed (position, normal, color) geometry and disposes them. */
function merge(parts) {
  const norm = parts.map((p) => {
    p.deleteAttribute('uv');
    if (!p.attributes.normal) p.computeVertexNormals();
    if (p.index) { const n = p.toNonIndexed(); p.dispose(); return n; }
    return p;
  });
  const g = mergeGeometries(norm, false);
  for (const p of norm) p.dispose();
  return g;
}

// Soft light shaft shader: additive, brighter down the core, fading with height, with scrolling
// vertical drift so the column reads as rising light instead of a flat translucent slab.
const PILLAR_VERT = /* glsl */ `
uniform float uTime;
varying vec3 vN;
varying vec3 vV;
varying vec2 vUv;
varying float vH;
void main() {
  vUv = uv;
  vH = position.y / 38.0;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const PILLAR_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;
varying vec3 vN;
varying vec3 vV;
varying vec2 vUv;
varying float vH;
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.7);
  float h = clamp(vH, 0.0, 1.0);
  float rise = smoothstep(0.0, 0.035, h);
  float fall = pow(1.0 - h, 1.35) * (1.0 - smoothstep(0.86, 1.0, h));
  float n1 = vnoise(vec2(vUv.x * 7.0, h * 9.0 - uTime * 0.55));
  float n2 = vnoise(vec2(vUv.x * 19.0 + 4.3, h * 22.0 - uTime * 1.05));
  float streak = 0.55 + 0.45 * n1 * (0.7 + 0.3 * n2);
  float a = clamp(edge * rise * fall * streak * uIntensity, 0.0, 1.0);
  vec3 col = uColor * (0.82 + 0.4 * n2);
  gl_FragColor = vec4(col, a);
}`;

/** Smooth 12-segment beacon spire: stepped plinth, tapered entasis shaft, collar, cap and finial. */
const SPIRE_Y0 = 0.78, SPIRE_Y1 = 4.5, SPIRE_R0 = 1.04, SPIRE_R1 = 0.56, SPIRE_BULGE = 0.11;
const SPIRE_SEGMENTS = 12;
const SPIRE_FACE = Math.cos(Math.PI / SPIRE_SEGMENTS);
function spireRadius(y) {
  const t = Math.min(1, Math.max(0, (y - SPIRE_Y0) / (SPIRE_Y1 - SPIRE_Y0)));
  return SPIRE_R0 * (1 - t) + SPIRE_R1 * t + SPIRE_BULGE * Math.sin(Math.PI * t);
}
function beaconSpireProfile() {
  const pts = [];
  const push = (r, y) => pts.push(new THREE.Vector2(r, y));
  // Stepped plinth rings.
  push(0, 0); push(1.95, 0); push(1.95, 0.2); push(1.84, 0.28); push(1.84, 0.34);
  push(1.62, 0.42); push(1.62, 0.52); push(1.5, 0.6); push(1.16, 0.66); push(1.08, 0.78);
  // Tapered shaft with entasis.
  for (let i = 1; i <= 14; i++) {
    const y = SPIRE_Y0 + (SPIRE_Y1 - SPIRE_Y0) * (i / 14);
    push(spireRadius(y), y);
  }
  // Collar, carved cap and finial.
  push(0.7, 4.56); push(0.7, 4.64); push(0.9, 4.7); push(0.9, 4.86); push(0.76, 4.94);
  push(0.82, 5.04); push(0.62, 5.2); push(0.4, 5.32);
  push(0.18, 5.38); push(0.26, 5.48); push(0.24, 5.6); push(0.12, 5.74); push(0.05, 5.86); push(0, 5.92);
  return pts;
}
function makeBeaconSpireGeo() {
  const C = (hex) => new THREE.Color(hex);
  const cBase = C('#6c665b'), cPlinth1 = C('#89837a'), cPlinth2 = C('#9c9585');
  const cShaftLo = C('#9f9885'), cShaftHi = C('#c6bca4');
  const cCollar = C('#b7ab90'), cCap = C('#d9caa4'), cFinial = C('#ecdfb8');
  const geo = new THREE.LatheGeometry(beaconSpireProfile(), SPIRE_SEGMENTS, Math.PI / SPIRE_SEGMENTS);
  paintBy(geo, (x, y) => {
    _c.copy(cBase).lerp(cPlinth1, Math.min(1, y / 0.26));
    if (y >= 0.26) _c.copy(cPlinth1).lerp(cPlinth2, Math.min(1, (y - 0.26) / 0.4));
    if (y >= 0.66) _c.copy(cPlinth2).lerp(cShaftLo, Math.min(1, (y - 0.66) / 0.3));
    if (y >= SPIRE_Y0) _c.copy(cShaftLo).lerp(cShaftHi, Math.min(1, (y - SPIRE_Y0) / (SPIRE_Y1 - SPIRE_Y0)));
    if (y >= SPIRE_Y1) _c.copy(cShaftHi).lerp(cCollar, Math.min(1, (y - SPIRE_Y1) / 0.14));
    if (y >= 4.9) _c.copy(cCollar).lerp(cCap, Math.min(1, (y - 4.9) / 0.2));
    if (y >= 5.34) _c.copy(cCap).lerp(cFinial, Math.min(1, (y - 5.34) / 0.3));
    // Warm sun-bleached top faces, slightly deeper undersides on the profiled moldings.
    const k = 0.94 + 0.08 * Math.max(0, Math.min(1, (y - 0.2) / 5.4));
    return _c2.copy(_c).multiplyScalar(k);
  });
  return geo;
}

function makeBeaconRuneGeo() {
  const parts = [];
  const stripY = 3.3;
  const stripR = spireRadius(stripY) * SPIRE_FACE;
  const tilt = -Math.atan(0.17);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    parts.push(
      new THREE.BoxGeometry(0.15, 0.98, 0.09)
        .rotateX(tilt)
        .translate(0, stripY, stripR - 0.015)
        .rotateY(a),
    );
    // Carved diamond inlay on the same face near the base of the shaft.
    const dy = 1.62;
    const dr = spireRadius(dy) * SPIRE_FACE;
    parts.push(
      new THREE.BoxGeometry(0.24, 0.24, 0.12)
        .rotateZ(Math.PI / 4)
        .translate(0, dy, dr - 0.02)
        .rotateY(a),
    );
  }
  return merge(parts);
}

export function createWorldObjects(ctx) {
  const scene = ctx.scene;
  const root = new THREE.Group();
  root.name = 'world-objects';
  scene.add(root);

  const st = () => ctx.store.get();

  // =====================================================================
  // BEACONS
  // =====================================================================
  const stoneMat = injectSurfaceDetail(
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86, metalness: 0.04 }),
    'stone',
  );

  // Shared smooth stone body: stepped plinth + tapered lathe shaft + collar + carved cap + finial.
  const beaconBodyGeo = makeBeaconSpireGeo();
  // Element runes: a vertical strip on each of the four faces, plus a diamond inlay near the base.
  const beaconRuneGeo = makeBeaconRuneGeo();
  // Twin floating rings around the spire.
  const beaconRingGeo = merge([
    new THREE.TorusGeometry(1.55, 0.055, 8, 40).rotateX(Math.PI / 2),
    new THREE.TorusGeometry(1.05, 0.045, 6, 32).rotateX(Math.PI / 2 + 0.42).translate(0, 0.36, 0),
  ]);
  // Light column that stays on once awakened.
  const pillarGeo = new THREE.CylinderGeometry(0.78, 1.62, 38, 24, 1, true).translate(0, 19, 0);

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

    const pillarMat = new THREE.ShaderMaterial({
      vertexShader: PILLAR_VERT, fragmentShader: PILLAR_FRAG,
      uniforms: { uColor: { value: new THREE.Color(col) }, uTime: { value: 0 }, uIntensity: { value: 0 } },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
    });
    // Keep the old `pillarMat.opacity` hooks: opacity is an exposure multiplier over the shaft shader.
    Object.defineProperty(pillarMat, 'opacity', {
      get() { return this.uniforms.uIntensity.value / 9; },
      set(v) { this.uniforms.uIntensity.value = Math.max(0, v) * 9; },
    });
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
  const chestMat = injectSurfaceDetail(
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, metalness: 0.15, emissive: '#3a2408', emissiveIntensity: 0.35 }),
    'wood',
  );
  // Body: beveled wooden chest, three gold bands, lock plate and base molding.
  // Rounded boxes: 2 segments on the two hero volumes, 1 segment (smooth bevel normals) on trim.
  const chestBodyGeo = merge([
    paint(new RoundedBoxGeometry(1.22, 0.66, 0.8, 2, 0.07).translate(0, 0.41, 0), '#7a4a26'),
    paint(new RoundedBoxGeometry(1.3, 0.12, 0.88, 1, 0.045).translate(0, 0.08, 0), '#5a3419'),
    paint(new RoundedBoxGeometry(0.14, 0.7, 0.86, 1, 0.03).translate(-0.44, 0.41, 0), '#e0b04e'),
    paint(new RoundedBoxGeometry(0.14, 0.7, 0.86, 1, 0.03).translate(0.44, 0.41, 0), '#e0b04e'),
    paint(new RoundedBoxGeometry(0.12, 0.7, 0.86, 1, 0.03).translate(0, 0.41, 0), '#b98c3a'),
    paint(new RoundedBoxGeometry(0.24, 0.26, 0.1, 1, 0.03).translate(0, 0.6, 0.41), '#ffd97a'),
    paint(new RoundedBoxGeometry(1.3, 0.07, 0.86, 1, 0.025).translate(0, 0.675, 0), '#5a3419'),
  ]);
  // Lid, built around the hinge at (y = 0.7, z = -0.4): beveled rim, domed crown and gold bands.
  const lidParts = [
    paint(new RoundedBoxGeometry(1.3, 0.26, 0.88, 2, 0.07).translate(0, 0.13, 0.44), '#8a5730'),
    paint(new RoundedBoxGeometry(1.2, 0.18, 0.74, 1, 0.075).translate(0, 0.31, 0.44), '#9a6538'),
    paint(new RoundedBoxGeometry(0.14, 0.36, 0.9, 1, 0.03).translate(-0.44, 0.17, 0.44), '#e8bc5c'),
    paint(new RoundedBoxGeometry(0.14, 0.36, 0.9, 1, 0.03).translate(0.44, 0.17, 0.44), '#e8bc5c'),
    paint(new RoundedBoxGeometry(0.12, 0.34, 0.9, 1, 0.03).translate(0, 0.17, 0.44), '#c49a44'),
  ];
  const chestLidGeo = merge(lidParts).translate(0, 0.7, -0.4);

  const chests = [];
  // Pinned chest placements from the pre-overhaul world (ffb4d53): region, index, x, z, yaw and shard
  // reward. They used to be derived from a shared RNG stream rejected against prop colliders, so any
  // prop-density change silently teleported chests and changed rewards. Keeping the 18 seeds as a
  // table preserves the design baseline numerically; y is still derived from the unchanged heightAt().
  // The middle chest of each region (index 1) is ornate.
  const chestSeeds = CHEST_TABLE.map((c) => {
    ctx.props.colliders?.push({ x: c.x, z: c.z, r: 0.85 });
    return {
      id: `chest_${c.regionId}_${c.index}`, regionId: c.regionId, index: c.index,
      x: c.x, z: c.z, y: heightAt(c.x, c.z), yaw: c.yaw, shards: c.shards, ornate: c.index === 1,
    };
  });

  const chestBodyMesh = new THREE.InstancedMesh(chestBodyGeo, chestMat, chestSeeds.length);
  const chestLidMesh = new THREE.InstancedMesh(chestLidGeo, chestMat, chestSeeds.length);
  chestBodyMesh.castShadow = true; chestBodyMesh.receiveShadow = true;
  chestLidMesh.castShadow = false;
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
      if (b.pillarMat.uniforms) b.pillarMat.uniforms.uTime.value = now;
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
