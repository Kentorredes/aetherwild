// Procedural creature builder: one parameterized recipe per archetype, assembled from shared
// smooth primitives. Forward is -Z, origin sits on the ground. Each model exposes
// animate(t, anim) driving procedural idle/run/attack/cast/hit/faint motion.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPECIES } from '../data/species.js';
import { ELEMENTS } from '../data/elements.js';
import { clamp, fbm2 } from '../engine/math.js';
import { getSurface } from '../engine/textures.js';
import { smooth, displace } from '../engine/meshKit.js';

// ---------- shared geometry / materials ----------
function boulderGeo() {
  // Smooth displaced boulder for the stone golems (keeps the old `dodeca` cache key).
  const geo = smooth(new THREE.IcosahedronGeometry(1, 2));
  displace(geo, (x, y, z) => {
    const n = fbm2(x * 1.35 + 3.1, z * 1.35 + y * 0.9, 5, 2);
    const k = 0.2 * n;
    return [x * k, y * k * 0.72, z * k];
  });
  geo.computeVertexNormals();
  return geo;
}

const GEO = {
  sphere: () => new THREE.SphereGeometry(1, 28, 18),
  sphereLo: () => new THREE.SphereGeometry(1, 16, 10),
  sphereTiny: () => new THREE.SphereGeometry(1, 10, 7),
  cone: () => new THREE.ConeGeometry(1, 1, 16).translate(0, 0.5, 0),
  cyl: () => new THREE.CylinderGeometry(1, 1, 1, 14),
  box: () => new THREE.BoxGeometry(1, 1, 1),
  dodeca: boulderGeo,
  octa: () => smooth(new THREE.OctahedronGeometry(1, 1)),
  ico: () => smooth(new THREE.IcosahedronGeometry(1, 1)),
  torus: () => new THREE.TorusGeometry(1, 0.09, 10, 32),
  ring: () => new THREE.TorusGeometry(1, 0.04, 8, 32),
};
const GEO_CACHE = {};
function g(name) {
  if (!GEO_CACHE[name]) GEO_CACHE[name] = GEO[name]();
  return GEO_CACHE[name];
}

// Small blob parts (eyes, cheeks, paw pads, ear tips) use lighter spheres with the same
// silhouette so the high-res body mesh does not pay for invisible tessellation.
function sphereVariant(s) {
  const m = Math.max(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2]));
  if (m >= 0.3) return 'sphere';
  if (m >= 0.08) return 'sphereLo';
  return 'sphereTiny';
}

const MATS = new Map();
function mat(color, opts = {}) {
  const { glow = false, rough = 0.62, opacity = 1, double = false, gloss = false } = opts;
  const key = `${color}|${glow ? 1 : 0}|${rough}|${opacity}|${double ? 1 : 0}|${gloss ? 1 : 0}`;
  let m = MATS.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, roughness: rough, metalness: gloss ? 0.08 : 0.03,
      emissive: glow ? color : 0x000000, emissiveIntensity: glow ? 0.78 : 0,
      transparent: opacity < 1, opacity, side: double ? THREE.DoubleSide : THREE.FrontSide,
    });
    if (glow) {
      // Emissive accents keep their glow and catch a fresnel edge so flames and gems read as light.
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float awGlowRim = pow( 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 ), 2.2 );
          totalEmissiveRadiance += mix( vec3( 1.0 ), diffuseColor.rgb, 0.25 ) * awGlowRim * 0.5;
        }`);
      };
      m.customProgramCacheKey = () => 'aw-creature-glow-v1';
    }
    if (gloss) m.userData.awGloss = true;
    MATS.set(key, m);
  }
  return m;
}
const EYE_DARK = () => mat('#141420', { rough: 0.12, gloss: true });
const EYE_WHITE = () => mat('#ffffff', { rough: 0.32 });

const toArr = (v, n = 3, fill = 1) => (Array.isArray(v) ? v : v === undefined ? Array(n).fill(fill) : [v, v, v]);

function node(parent, rawGeoName, colorMat, pos = [0, 0, 0], scale = 1, rot = [0, 0, 0], opts = {}) {
  const s = toArr(scale, 3, 1);
  const geoName = rawGeoName === 'sphere' && !opts.fullDetail ? sphereVariant(s) : rawGeoName;
  const m = new THREE.Mesh(g(geoName), typeof colorMat === 'string' ? mat(colorMat, opts) : colorMat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.scale.set(s[0], s[1], s[2]);
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  m.castShadow = opts.castShadow !== false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}
function group(parent, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const gp = new THREE.Group();
  gp.position.set(pos[0], pos[1], pos[2]);
  gp.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  parent.add(gp);
  return gp;
}
// Soft anime eyes: large glossy dark ovals with a big upper catchlight and a small secondary one.
function eyePair(parent, x, y, z, r = 0.08) {
  const rr = r * 1.12;
  for (const side of [-1, 1]) {
    node(parent, 'sphere', EYE_DARK(), [x * side, y, z], [rr, rr * 1.16, rr * 0.74], null, { castShadow: false });
    node(parent, 'sphere', EYE_WHITE(), [x * side - rr * 0.28, y + rr * 0.36, z - rr * 0.58], [rr * 0.36, rr * 0.4, rr * 0.26], null, { castShadow: false });
    node(parent, 'sphere', EYE_WHITE(), [x * side + rr * 0.3, y - rr * 0.32, z - rr * 0.56], [rr * 0.17, rr * 0.18, rr * 0.14], null, { castShadow: false });
  }
}

// ---------- archetype builders ----------
// Each returns { root, update(t, anim) }. `root` is scaled by model.scale later.

function buildBeast(c, f) {
  const root = new THREE.Group();
  const body = group(root, [0, 0.74, 0]);
  node(body, 'sphere', c.primary, [0, 0, 0], [0.64, 0.52, 0.6]);
  if (f.has('chestFluff')) node(body, 'sphere', c.secondary, [0, -0.08, -0.46], [0.36, 0.38, 0.3]);
  if (f.has('bigShoulders')) for (const s of [-1, 1]) node(body, 'sphere', c.primary, [0.5 * s, 0.22, -0.2], [0.34, 0.34, 0.36]);
  if (f.has('emberChest')) node(body, 'octa', c.accent, [0, 0.06, -0.6], [0.14, 0.2, 0.1], null, { glow: true });

  const head = group(body, [0, 0.52, -0.46]);
  node(head, 'sphere', c.primary, [0, 0.04, -0.04], [0.46, 0.41, 0.42]);
  node(head, 'sphere', c.secondary, [0, -0.06, -0.38], [0.22, 0.17, 0.2]);
  node(head, 'sphere', EYE_DARK(), [0, -0.01, -0.55], [0.075, 0.06, 0.05], null, { castShadow: false });
  eyePair(head, 0.2, 0.1, -0.38, 0.075);
  const ears = [];
  for (const s of [-1, 1]) {
    const ear = group(head, [0.28 * s, 0.34, 0.04], [0, 0, 0.32 * s]);
    node(ear, 'cone', c.primary, [0, 0, 0], [0.15, 0.34, 0.12]);
    node(ear, 'sphere', c.accent, [0, 0.36, 0], 0.085, null, { glow: f.has('emberChest') });
    ears.push(ear);
  }
  if (f.has('horns')) {
    for (const s of [-1, 1]) {
      node(head, 'cone', c.accent, [0.34 * s, 0.28, 0.02], [0.085, 0.5, 0.085], [-0.45, 0, 0.95 * s], { glow: true });
      node(head, 'cone', c.secondary, [0.62 * s, 0.6, -0.08], [0.06, 0.34, 0.06], [-0.8, 0, 0.2 * s]);
    }
  }

  const legs = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = group(root, [0.36 * sx, 0.46, 0.34 * sz - 0.04]);
    node(leg, 'cyl', c.primary, [0, -0.22, 0], [0.15, 0.44, 0.15]);
    node(leg, 'sphere', c.secondary, [0, -0.42, -0.04], [0.19, 0.11, 0.22]);
    legs.push(leg);
  }

  const tail = group(body, [0, 0.12, 0.52]);
  node(tail, 'sphere', c.primary, [0, 0.06, 0.14], [0.2, 0.2, 0.24]);
  const flame = node(tail, 'cone', c.accent, [0, 0.12, 0.26], [0.2, 0.5, 0.2], [-0.55, 0, 0], { glow: true });
  flame.userData.dynamic = true;
  node(tail, 'cone', c.accent, [0.12, 0.1, 0.36], [0.1, 0.3, 0.1], [-0.8, 0, -0.4], { glow: true });
  node(tail, 'cone', c.accent, [-0.12, 0.1, 0.36], [0.1, 0.3, 0.1], [-0.8, 0, 0.4], { glow: true });

  return {
    root,
    lit: 'fur',
    update(t, a) {
      const move = a.move ?? 0;
      const st = a.state || 'idle';
      const cyc = t * (9 + move * 4);
      root.position.y = Math.abs(Math.sin(cyc)) * 0.07 * move;
      body.rotation.x = 0.06 * move - (st === 'attack' ? 0.24 : 0) - (st === 'cast' ? 0.14 : 0);
      body.position.y = 0.74 + Math.sin(t * 2.3) * 0.025;
      head.rotation.x = Math.sin(t * 1.7) * 0.05 + (st === 'attack' ? -0.22 : 0) + (st === 'cast' ? -0.3 : 0);
      head.rotation.z = Math.sin(t * 0.9) * 0.04;
      ears[0].rotation.z = -0.32 + Math.sin(t * 3.1) * 0.08 + (st === 'attack' ? -0.25 : 0);
      ears[1].rotation.z = 0.32 - Math.sin(t * 3.1 + 1) * 0.08 + (st === 'attack' ? 0.25 : 0);
      legs.forEach((leg, i) => {
        const front = i < 2 ? 1 : -1;
        leg.rotation.x = Math.sin(cyc + (i % 2) * Math.PI + (front > 0 ? 0 : Math.PI)) * 0.65 * move + (st === 'attack' ? (front > 0 ? -0.5 : 0.3) : 0);
      });
      tail.rotation.x = (st === 'attack' ? 0.45 : 0) + Math.sin(t * 2.5) * 0.08;
      tail.rotation.z = Math.sin(t * 3.2) * 0.22;
      flame.scale.y = 0.5 + Math.sin(t * 11) * 0.06;
      if (st === 'hit') { root.position.x = Math.sin(t * 60) * 0.04; } else root.position.x = 0;
      if (st === 'faint') { body.rotation.z = 1.15; root.position.y = -0.1; } else body.rotation.z = 0;
    },
  };
}

function buildSprite(c, f) {
  const root = new THREE.Group();
  const float = group(root, [0, 1.15, 0]);
  node(float, 'sphere', c.primary, [0, 0, 0], [0.52, 0.56, 0.5]);
  node(float, 'sphere', c.secondary, [0, -0.1, -0.16], [0.42, 0.4, 0.4]);
  eyePair(float, 0.19, 0.04, -0.42, 0.085);
  node(float, 'sphere', EYE_DARK(), [0, -0.12, -0.56], [0.035, 0.045, 0.03], null, { castShadow: false });
  for (const s of [-1, 1]) {
    node(float, 'sphere', c.accent, [0.29 * s, -0.08, -0.42], [0.07, 0.05, 0.04], null, { glow: true });
    node(float, 'cone', c.secondary, [0.48 * s, 0.2, 0], [0.17, 0.44, 0.12], [0, 0, 1.15 * s]);
  }
  node(float, 'cone', c.primary, [0, -0.5, 0.04], [0.26, 0.72, 0.26], [Math.PI, 0, 0]);
  node(float, 'sphere', c.secondary, [0, -1.2, 0.04], 0.13);
  const crown = node(float, 'cone', c.accent, [0, 0.52, 0], [0.11, 0.3, 0.11], null, { glow: true });
  const ring = node(float, 'ring', mat(c.accent, { glow: true }), [0, -0.1, 0], [0.72, 0.72, 0.72], [1.15, 0, 0], { castShadow: false });
  const ring2 = node(float, 'ring', mat(c.secondary, { glow: true }), [0, 0.1, 0], [0.58, 0.58, 0.58], [1.15, 0, 0.4], { castShadow: false });
  crown.userData.dynamic = true; ring.userData.dynamic = true; ring2.userData.dynamic = true;

  return {
    root,
    lit: 'scale',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      float.position.y = 1.15 + Math.sin(t * 2.4) * 0.09 + (st === 'cast' ? 0.25 : 0) + (st === 'attack' ? -0.12 : 0);
      float.rotation.x = 0.22 * move + (st === 'attack' ? 0.25 : 0);
      float.rotation.z = Math.sin(t * 1.3) * 0.05;
      ring.rotation.z = t * 1.4;
      ring2.rotation.z = -t * 1.9;
      crown.rotation.y = t * 2;
      const sq = st === 'attack' ? 1 + Math.sin(t * 30) * 0.05 : 1;
      float.scale.set(sq, 1 / sq, sq);
      if (st === 'hit') float.position.x = Math.sin(t * 55) * 0.06; else float.position.x = 0;
      if (st === 'faint') { float.position.y = 0.5; float.rotation.z = 0.9; float.scale.setScalar(0.92); } else { float.rotation.z = Math.sin(t * 1.3) * 0.05; float.scale.set(sq, 1 / sq, sq); }
    },
  };
}

function buildFox(c, f) {
  const root = new THREE.Group();
  const body = group(root, [0, 0.86, 0]);
  node(body, 'sphere', c.primary, [0, 0, 0], [0.42, 0.4, 0.68]);
  node(body, 'sphere', c.secondary, [0, 0.02, -0.46], [0.31, 0.33, 0.28]);

  const head = group(body, [0, 0.44, -0.62]);
  node(head, 'sphere', c.primary, [0, 0.02, 0], [0.37, 0.34, 0.38]);
  node(head, 'cone', c.secondary, [0, -0.06, -0.3], [0.17, 0.4, 0.15], [-Math.PI / 2 + 0.12, 0, 0]);
  node(head, 'sphere', EYE_DARK(), [0, -0.05, -0.68], [0.06, 0.05, 0.045], null, { castShadow: false });
  eyePair(head, 0.17, 0.07, -0.31, 0.07);
  const ears = [];
  for (const s of [-1, 1]) {
    const ear = group(head, [0.23 * s, 0.26, 0.06], [-0.08, 0, 0.26 * s]);
    node(ear, 'cone', c.primary, [0, 0, 0], [0.14, 0.54, 0.1]);
    node(ear, 'cone', c.secondary, [0, 0.04, -0.05], [0.08, 0.36, 0.06]);
    node(ear, 'sphere', c.accent, [0, 0.56, 0], 0.07, null, { glow: true });
    ears.push(ear);
  }
  if (f.has('scarf')) {
    node(body, 'torus', c.accent, [0, 0.26, -0.44], [0.3, 0.3, 0.34], [1.35, 0, 0]);
    node(body, 'box', c.accent, [0.16, 0.1, -0.72], [0.1, 0.36, 0.05], [-0.25, 0, 0.15]);
  }

  const legs = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = group(root, [0.26 * sx, 0.6, 0.46 * sz - 0.04]);
    node(leg, 'cyl', c.primary, [0, -0.28, 0], [0.1, 0.56, 0.1]);
    node(leg, 'sphere', c.secondary, [0, -0.54, -0.04], [0.13, 0.085, 0.17]);
    legs.push(leg);
  }

  const tail = group(body, [0, 0.06, 0.56]);
  const t1 = node(tail, 'sphere', c.primary, [0, 0.12, 0.2], [0.25, 0.25, 0.3]);
  const t2 = node(tail, 'sphere', c.secondary, [0, 0.44, 0.44], [0.21, 0.24, 0.26]);
  const t3 = node(tail, 'sphere', c.accent, [0, 0.8, 0.56], [0.17, 0.22, 0.2], null, { glow: true });
  const t4 = node(tail, 'cone', c.accent, [0, 1.02, 0.62], [0.13, 0.34, 0.13], [-0.25, 0, 0], { glow: true });
  const _ = [t1, t2, t3, t4];

  return {
    root,
    lit: 'fur',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      const cyc = t * (10 + move * 4);
      root.position.y = Math.abs(Math.sin(cyc)) * 0.09 * move;
      body.rotation.x = 0.1 * move - (st === 'attack' ? 0.3 : 0) + (st === 'cast' ? -0.15 : 0);
      body.position.y = 0.86 + Math.sin(t * 2.2) * 0.02;
      head.rotation.x = Math.sin(t * 1.6) * 0.05 + (st === 'attack' ? -0.2 : 0);
      ears[0].rotation.z = -0.26 + Math.sin(t * 3.4) * 0.07;
      ears[1].rotation.z = 0.26 - Math.sin(t * 3.4 + 0.8) * 0.07;
      legs.forEach((leg, i) => {
        leg.rotation.x = Math.sin(cyc + (i % 2) * Math.PI + (i < 2 ? 0 : Math.PI)) * 0.7 * move + (st === 'attack' ? (i < 2 ? -0.55 : 0.35) : 0);
      });
      tail.rotation.x = Math.sin(t * 2.2) * 0.12 - 0.15 * move - (st === 'attack' ? 0.35 : 0);
      tail.rotation.z = Math.sin(t * 2.7) * 0.28;
      tail.rotation.y = Math.sin(t * 1.9) * 0.18;
      if (st === 'hit') root.position.x = Math.sin(t * 60) * 0.05; else root.position.x = 0;
      if (st === 'faint') { body.rotation.z = 1.15; } else body.rotation.z = 0;
    },
  };
}

function buildJack(c, f) {
  const root = new THREE.Group();
  const body = group(root, [0, 0.58, 0]);
  node(body, 'sphere', c.primary, [0, 0, 0], [0.43, 0.45, 0.4]);
  node(body, 'sphere', c.secondary, [0, -0.04, -0.24], [0.31, 0.32, 0.2]);

  const head = group(body, [0, 0.5, -0.08]);
  node(head, 'sphere', c.primary, [0, 0, 0], [0.37, 0.34, 0.35]);
  for (const s of [-1, 1]) {
    node(head, 'sphere', c.secondary, [0.2 * s, -0.08, -0.2], [0.2, 0.18, 0.16]);
    node(head, 'sphere', c.accent, [0.36 * s, -0.08, -0.22], [0.075, 0.075, 0.075], null, { glow: true });
  }
  eyePair(head, 0.15, 0.07, -0.3, 0.075);
  node(head, 'sphere', c.accent, [0, -0.05, -0.37], [0.055, 0.045, 0.04], null, { glow: true });
  const ears = [];
  for (const s of [-1, 1]) {
    const ear = group(head, [0.19 * s, 0.28, 0.04], [0, 0, 0.12 * s]);
    node(ear, 'cone', c.primary, [0, 0, 0], [0.11, 0.52, 0.09]);
    node(ear, 'cone', c.accent, [0.06 * s, 0.6, 0], [0.09, 0.58, 0.08], [0, 0, 0.32 * s], { glow: true });
    ears.push(ear);
  }

  for (const s of [-1, 1]) {
    node(root, 'sphere', c.secondary, [0.25 * s, 0.12, -0.14], [0.17, 0.1, 0.3]);
    node(body, 'sphere', c.primary, [0.42 * s, -0.08, -0.14], [0.13, 0.16, 0.13]);
  }
  const tail = group(body, [0, 0.06, 0.36]);
  node(tail, 'cone', c.primary, [0, 0, 0], [0.13, 0.42, 0.13], [2.3, 0, 0]);
  node(tail, 'cone', c.accent, [0, 0.35, 0.32], [0.11, 0.4, 0.11], [2.0, 0, 0], { glow: true });

  return {
    root,
    lit: 'fur',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      const hop = Math.abs(Math.sin(t * (8 + move * 6)));
      root.position.y = hop * (0.05 + 0.22 * move);
      body.rotation.x = 0.16 * move - (st === 'attack' ? 0.3 : 0) + (st === 'cast' ? -0.18 : 0);
      head.rotation.x = Math.sin(t * 2.1) * 0.05 - (st === 'cast' ? 0.3 : 0);
      head.rotation.z = Math.sin(t * 1.4) * 0.06;
      ears[0].rotation.z = -0.12 + Math.sin(t * 4.2) * 0.1 + (st === 'attack' ? -0.3 : 0);
      ears[1].rotation.z = 0.12 - Math.sin(t * 4.2 + 1.2) * 0.1 + (st === 'attack' ? 0.3 : 0);
      tail.rotation.z = Math.sin(t * 5) * 0.25;
      const sq = 1 + Math.sin(t * 6) * 0.02 + (st === 'attack' ? 0.08 : 0);
      body.scale.set(1 / sq, sq, 1 / sq);
      if (st === 'hit') root.position.x = Math.sin(t * 60) * 0.05; else root.position.x = 0;
      if (st === 'faint') body.rotation.z = 1.1; else body.rotation.z = 0;
    },
  };
}

function buildPuffin(c, f) {
  const root = new THREE.Group();
  const body = group(root, [0, 0.86, 0]);
  node(body, 'sphere', c.primary, [0, 0, 0], [0.56, 0.62, 0.53]);
  node(body, 'sphere', c.secondary, [0, -0.08, -0.26], [0.45, 0.5, 0.34]);
  const head = group(body, [0, 0.5, -0.06]);
  node(head, 'sphere', c.primary, [0, 0, 0], [0.4, 0.36, 0.38]);
  node(head, 'cone', c.accent, [0, -0.02, -0.3], [0.12, 0.32, 0.13], [-Math.PI / 2 + 0.1, 0, 0], { glow: true });
  eyePair(head, 0.19, 0.06, -0.31, 0.08);
  for (const s of [-1, 1]) node(head, 'sphere', c.accent, [0.3 * s, -0.06, -0.24], [0.085, 0.06, 0.05], null, { glow: true });

  // crest / crown / antlers
  if (f.has('crystalCrest') || f.has('crownCrest')) {
    const k = f.has('crownCrest') ? 1.5 : 1;
    node(head, 'octa', c.accent, [0, 0.36, 0.02], [0.12 * k, 0.36 * k, 0.12 * k], null, { glow: true });
    for (const s of [-1, 1]) node(head, 'octa', c.accent, [0.18 * s, 0.3, 0.04], [0.085 * k, 0.26 * k, 0.085 * k], [0, 0, -0.3 * s], { glow: true });
  }
  if (f.has('crystalAntlers')) {
    for (const s of [-1, 1]) {
      node(head, 'octa', c.accent, [0.28 * s, 0.55, 0.04], [0.1, 0.62, 0.1], [0, 0, -0.42 * s], { glow: true });
      node(head, 'octa', c.accent, [0.58 * s, 0.82, 0.06], [0.075, 0.44, 0.075], [0, 0, -1.0 * s], { glow: true });
    }
  }

  const wings = [];
  for (const s of [-1, 1]) {
    const wing = group(body, [0.52 * s, 0.12, 0.02], [0, 0, 0.18 * s]);
    node(wing, 'sphere', c.primary, [0.14 * s, -0.3, 0], [0.14, 0.5, 0.32], [0, 0, -0.2 * s]);
    node(wing, 'sphere', c.secondary, [0.18 * s, -0.58, 0.02], [0.11, 0.26, 0.26], [0, 0, -0.15 * s]);
    wings.push(wing);
  }
  for (const s of [-1, 1]) node(root, 'sphere', c.secondary, [0.23 * s, 0.09, -0.24], [0.17, 0.09, 0.25]);
  node(body, 'cone', c.primary, [0, -0.42, 0.42], [0.2, 0.36, 0.18], [1.1, 0, 0]);

  return {
    root,
    lit: 'scale',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      const cyc = t * (8 + move * 4);
      root.position.y = Math.abs(Math.sin(cyc)) * 0.06 * move;
      root.rotation.z = Math.sin(cyc) * 0.12 * move;
      body.rotation.x = 0.12 * move - (st === 'attack' ? 0.22 : 0) + (st === 'cast' ? -0.16 : 0);
      body.position.y = 0.86 + Math.sin(t * 2.1) * 0.02;
      head.rotation.x = Math.sin(t * 1.5) * 0.05 - (st === 'cast' ? 0.25 : 0);
      head.rotation.z = Math.sin(t * 1.1) * 0.05;
      const flap = st === 'cast' ? Math.sin(t * 22) * 0.35 : Math.sin(t * 2.6) * 0.08;
      wings[0].rotation.z = -0.18 + flap - 0.3 * move;
      wings[1].rotation.z = 0.18 - flap + 0.3 * move;
      if (st === 'hit') root.position.x = Math.sin(t * 60) * 0.05; else root.position.x = 0;
      if (st === 'faint') body.rotation.z = 1.1; else body.rotation.z = 0;
    },
  };
}

function buildGolem(c, f) {
  const root = new THREE.Group();
  for (const s of [-1, 1]) node(root, 'box', c.secondary, [0.3 * s, 0.3, 0], [0.44, 0.6, 0.5]);
  const torso = group(root, [0, 1.08, 0]);
  node(torso, 'dodeca', c.primary, [0, 0, 0], [0.72, 0.62, 0.52]);
  node(torso, 'octa', c.accent, [0, 0.04, -0.46], [0.15, 0.22, 0.1], null, { glow: true });
  if (f.has('runeInlays')) node(torso, 'ring', mat(c.accent, { glow: true }), [0, 0.04, -0.44], [0.3, 0.3, 0.3], [0, 0, 0], { castShadow: false });
  if (f.has('boulderBack')) node(torso, 'dodeca', c.secondary, [0, 0.36, 0.3], [0.36, 0.3, 0.3]);

  const head = group(torso, [0, 0.68, -0.08]);
  node(head, 'box', c.primary, [0, 0, 0], [0.52, 0.42, 0.46]);
  for (const s of [-1, 1]) node(head, 'box', mat(c.accent, { glow: true }), [0.12 * s, 0.03, -0.24], [0.11, 0.055, 0.04], null, { castShadow: false });
  node(head, 'box', c.secondary, [0, 0.2, -0.2], [0.56, 0.09, 0.12]);
  if (f.has('crownStone')) {
    for (const [x, h] of [[-0.18, 0.24], [0, 0.34], [0.18, 0.24]]) node(head, 'octa', c.accent, [x, 0.24 + h * 0.5, 0], [0.07, h * 0.8, 0.07], null, { glow: true });
  }

  const arms = [];
  for (const s of [-1, 1]) {
    const sr = f.has('bigShoulders') ? 0.42 : 0.34;
    node(torso, 'sphere', c.primary, [0.64 * s, 0.26, 0], [sr, sr * 0.9, sr], null, { fullDetail: true });
    if (f.has('mossShoulder') && s === 1) node(torso, 'sphere', c.accent, [0.64, 0.5, 0.02], [0.26, 0.12, 0.26]);
    const arm = group(torso, [0.68 * s, 0.2, 0]);
    node(arm, 'box', c.secondary, [0.04 * s, -0.28, 0], [0.22, 0.46, 0.26]);
    const fist = node(arm, 'dodeca', c.primary, [0.06 * s, -0.78, -0.06], [0.3, 0.3, 0.3]);
    fist.userData.dynamic = true;
    if (f.has('runeInlays')) node(arm, 'octa', c.accent, [0.06 * s, -0.78, -0.32], [0.08, 0.1, 0.06], null, { glow: true });
    arms.push({ arm, fist, side: s });
  }

  return {
    root,
    lit: 'rock',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      const cyc = t * (5 + move * 4);
      root.position.y = Math.abs(Math.sin(cyc)) * 0.07 * move;
      root.rotation.z = Math.sin(cyc) * 0.07 * move;
      torso.rotation.x = 0.08 * move - (st === 'attack' ? 0.2 : 0) + (st === 'cast' ? -0.12 : 0);
      torso.position.y = 1.08 + Math.sin(t * 1.6) * 0.025;
      head.rotation.y = Math.sin(t * 0.8) * 0.12;
      head.rotation.x = Math.sin(t * 1.2) * 0.04 + (st === 'cast' ? -0.2 : 0);
      for (const { arm, fist, side } of arms) {
        const swing = Math.sin(cyc + (side > 0 ? 0 : Math.PI)) * 0.45 * move;
        arm.rotation.x = swing + (st === 'attack' ? -1.35 : 0) + (st === 'cast' ? -2.2 : 0);
        arm.rotation.z = side * (st === 'cast' ? 0.35 : 0.08);
        fist.position.y = -0.78 + Math.sin(t * 2.8 + side) * 0.035;
      }
      if (st === 'hit') root.position.x = Math.sin(t * 60) * 0.04; else root.position.x = 0;
      if (st === 'faint') torso.rotation.z = 0.95; else torso.rotation.z = 0;
    },
  };
}

function buildMoth(c, f) {
  const root = new THREE.Group();
  const float = group(root, [0, 1.3, 0]);
  node(float, 'sphere', c.primary, [0, 0, 0.1], [0.23, 0.22, 0.42]);
  node(float, 'sphere', c.secondary, [0, 0.06, -0.26], [0.3, 0.24, 0.22]);
  const head = group(float, [0, 0.1, -0.4]);
  node(head, 'sphere', c.primary, [0, 0, 0], [0.24, 0.23, 0.23]);
  eyePair(head, 0.11, 0.03, -0.19, 0.065);
  const antennae = [];
  for (const s of [-1, 1]) {
    const ant = group(head, [0.09 * s, 0.2, -0.02], [0.2, 0, 0.45 * s]);
    node(ant, 'cone', c.secondary, [0, 0, 0], [0.035, 0.34, 0.035]);
    node(ant, 'sphere', c.accent, [0, 0.38, 0], 0.07, null, { glow: true });
    antennae.push(ant);
  }

  const wingL = group(float, [-0.16, 0.14, 0], [0, 0, 0.12]);
  const wingR = group(float, [0.16, 0.14, 0], [0, 0, -0.12]);
  for (const [wing, s] of [[wingL, -1], [wingR, 1]]) {
    node(wing, 'sphere', c.secondary, [0.6 * s, 0.08, -0.08], [0.66, 0.05, 0.5], [0.05, 0.25 * s, 0.16 * s], { double: true, opacity: 0.94 });
    node(wing, 'sphere', c.primary, [0.44 * s, -0.14, 0.22], [0.44, 0.045, 0.38], [-0.12, 0.5 * s, -0.22 * s], { double: true, opacity: 0.94 });
    node(wing, 'sphere', c.accent, [0.72 * s, 0.11, -0.1], [0.2, 0.055, 0.17], null, { glow: true, castShadow: false });
    node(wing, 'sphere', c.secondary, [1.12 * s, 0.1, -0.02], [0.2, 0.05, 0.24], [0.05, 0.4 * s, 0.1 * s], { double: true });
  }
  const tail = group(float, [0, -0.1, 0.42]);
  node(tail, 'cone', c.primary, [0, 0, 0], [0.13, 0.42, 0.12], [2.2, 0, 0]);
  const tailGlow = node(tail, 'sphere', c.accent, [0, 0.18, 0.36], 0.1, null, { glow: true });
  tailGlow.userData.dynamic = true;

  return {
    root,
    lit: 'scale',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      float.position.y = 1.3 + Math.sin(t * 3.1) * 0.09 + 0.18 * move;
      float.rotation.x = 0.12 * move + (st === 'attack' ? 0.22 : 0) + (st === 'cast' ? -0.2 : 0);
      const flap = Math.sin(t * (st === 'cast' ? 24 : 11 - 3 * move));
      wingL.rotation.z = 0.12 + flap * 0.42 + 0.2 * move;
      wingR.rotation.z = -0.12 - flap * 0.42 - 0.2 * move;
      wingL.rotation.x = 0.2 * move;
      wingR.rotation.x = 0.2 * move;
      antennae[0].rotation.z = 0.45 + Math.sin(t * 2.6) * 0.12;
      antennae[1].rotation.z = -0.45 + Math.sin(t * 2.6 + 1) * 0.12;
      tail.rotation.z = Math.sin(t * 2.2) * 0.2;
      tailGlow.scale.setScalar(0.1 + Math.sin(t * 5) * 0.02);
      if (st === 'hit') float.position.x = Math.sin(t * 55) * 0.06; else float.position.x = 0;
      if (st === 'faint') { float.position.y = 0.35; float.rotation.z = 0.8; } else float.rotation.z = Math.sin(t * 1.4) * 0.04;
    },
  };
}

function buildColossus(c, f) {
  const root = new THREE.Group();
  const float = group(root, [0, 0.18, 0]);
  const body = group(float, [0, 1.35, 0]);
  node(body, 'sphere', c.primary, [0, 0, 0], [0.52, 0.58, 0.7]);
  node(body, 'sphere', c.secondary, [0, -0.04, -0.34], [0.42, 0.46, 0.36]);
  const head = group(body, [0, 0.62, -0.42]);
  node(head, 'sphere', c.primary, [0, 0, 0], [0.35, 0.33, 0.35]);
  node(head, 'cone', c.accent, [0, -0.06, -0.28], [0.15, 0.46, 0.13], [-Math.PI / 2 + 0.28, 0, 0], { glow: true });
  eyePair(head, 0.17, 0.07, -0.28, 0.07);
  if (f.has('boltCrest')) {
    node(head, 'cone', c.accent, [0, 0.26, 0.06], [0.09, 0.56, 0.09], [0.55, 0, 0], { glow: true });
    for (const s of [-1, 1]) node(head, 'cone', c.accent, [0.13 * s, 0.22, 0.06], [0.075, 0.44, 0.075], [0.55, 0, -0.35 * s], { glow: true });
  }

  const wings = [];
  for (const s of [-1, 1]) {
    const wing = group(body, [0.3 * s, 0.3, -0.02], [0, 0, 0.18 * s]);
    node(wing, 'sphere', c.primary, [0.98 * s, 0.1, 0.06], [1.22, 0.075, 0.62], [0, 0.12 * s, 0.12 * s], { double: true });
    node(wing, 'sphere', c.secondary, [0.78 * s, 0.02, 0.42], [0.8, 0.06, 0.4], [0, 0.32 * s, 0.02], { double: true });
    node(wing, 'sphere', c.accent, [1.92 * s, 0.24, 0.12], [0.34, 0.06, 0.36], [0, 0.25 * s, 0.3 * s], { glow: true, opacity: 0.95, double: true, castShadow: false });
    wings.push(wing);
  }
  for (const s of [-1, 1]) {
    node(float, 'cyl', c.secondary, [0.2 * s, 0.44, -0.02], [0.075, 0.44, 0.075]);
    node(float, 'cone', c.accent, [0.2 * s, 0.16, -0.08], [0.09, 0.28, 0.07], [2.5, 0, 0], { glow: true });
  }
  const tail = group(body, [0, -0.2, 0.56]);
  for (const [x, r] of [[-0.3, -0.35], [0, 0], [0.3, 0.35]]) {
    node(tail, 'sphere', x === 0 ? c.secondary : c.primary, [x, 0, 0.4], [0.26, 0.055, 0.82], [-0.12, r, 0], { double: true });
  }
  node(tail, 'sphere', c.accent, [0, 0.02, 1.12], [0.16, 0.06, 0.2], [-0.12, 0, 0], { glow: true, castShadow: false });

  return {
    root,
    lit: 'scale',
    update(t, a) {
      const st = a.state || 'idle';
      const move = a.move ?? 0;
      float.position.y = 0.18 + Math.sin(t * 2.6) * 0.1;
      body.rotation.x = 0.16 * move - (st === 'attack' ? 0.35 : 0) + (st === 'cast' ? -0.2 : 0);
      head.rotation.x = Math.sin(t * 1.8) * 0.05 - (st === 'attack' ? -0.3 : 0);
      const flap = Math.sin(t * (st === 'cast' ? 16 : 3.4 + 4 * move));
      wings[0].rotation.z = 0.18 + flap * 0.5 + 0.25 * move;
      wings[1].rotation.z = -0.18 - flap * 0.5 - 0.25 * move;
      wings[0].rotation.y = -0.2 * move;
      wings[1].rotation.y = 0.2 * move;
      tail.rotation.z = Math.sin(t * 1.8) * 0.1;
      if (st === 'hit') float.position.x = Math.sin(t * 55) * 0.06; else float.position.x = 0;
      if (st === 'faint') { float.position.y = 0.2; float.rotation.z = 0.7; } else float.rotation.z = 0;
    },
  };
}

const BUILDERS = { beast: buildBeast, sprite: buildSprite, fox: buildFox, jack: buildJack, puffin: buildPuffin, golem: buildGolem, moth: buildMoth, colossus: buildColossus };

// ---------- shared lit materials (one per surface mode) ----------
// Every matte opaque part of a creature collapses into the lit material for its mode:
// vertex colour (baked part tint × soft top-light / underside shading) × object-space surface
// pattern (fur strokes / scale cells / rock strata), plus a coloured ambient lift and a cool rim.
const LIT_TUNING = {
  fur: { scale: 2.3, strength: 0.30, tint: 0.24 },
  scale: { scale: 3.1, strength: 0.36, tint: 0.30 },
  rock: { scale: 1.7, strength: 0.44, tint: 0.36 },
};

function makeLitMat(mode) {
  const surface = getSurface(mode);
  const T = LIT_TUNING[mode];
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, roughness: 0.58, metalness: 0.02 });
  m.userData.awLit = mode;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uAwPat = { value: surface };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAwObjPos;\nvarying vec3 vAwObjNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAwObjPos = position;\nvAwObjNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uAwPat;
        varying vec3 vAwObjPos;
        varying vec3 vAwObjNormal;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 awOn = normalize( vAwObjNormal );
          vec3 awW = pow( abs( awOn ), vec3( 3.0 ) );
          awW /= max( awW.x + awW.y + awW.z, 0.0001 );
          vec4 awP = texture2D( uAwPat, vAwObjPos.zy * ${T.scale.toFixed(2)} ) * awW.x
                   + texture2D( uAwPat, vAwObjPos.xz * ${T.scale.toFixed(2)} ) * awW.y
                   + texture2D( uAwPat, vAwObjPos.xy * ${T.scale.toFixed(2)} ) * awW.z;
          float awLum0 = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
          diffuseColor.rgb *= 1.0 + ( awP.r - 0.5 ) * ${T.strength.toFixed(2)};
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * ( 0.84 + 0.34 * awP.b ), ${T.tint.toFixed(2)} );
          // Warm the light-facing colours a touch while deep colours keep their saturation.
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.06, 1.02, 0.95 ), smoothstep( 0.28, 0.82, awLum0 ) * 0.65 );
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float awRim = pow( 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 ), 2.4 );
          float awLum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
          totalEmissiveRadiance += diffuseColor.rgb * 0.10;
          totalEmissiveRadiance += vec3( 0.50, 0.58, 0.72 ) * awRim * 0.80;
          totalEmissiveRadiance += vec3( 1.00, 0.94, 0.84 ) * awRim * 0.12 * smoothstep( 0.25, 0.85, awLum );
        }`);
  };
  m.customProgramCacheKey = () => `aw-lit-${mode}-v2`;
  return m;
}

export const LIT_MATS = { fur: makeLitMat('fur'), scale: makeLitMat('scale'), rock: makeLitMat('rock') };

// Plain matte opaque standard parts are folded into the creature's lit material. Glossy eyes
// (roughness 0.12) stay shiny; glow, double-sided and translucent parts keep their own materials.
function isLitMat(m) {
  return m && m.isMeshStandardMaterial && m.emissiveIntensity === 0 && !m.transparent
    && m.side === THREE.FrontSide && m.roughness >= 0.3;
}

// Collapses sibling meshes that never move on their own into one mesh per material bucket per
// rigid node: all matte parts become the creature's single lit material and every lit mesh
// carries vertex colours. A creature's ~20 parts drop to ~10-13 draw calls, which keeps a full
// regional population on screen under the 160-draw-call budget. Animated meshes are flagged
// userData.dynamic and skipped.
function mergeStaticParts(root, litMode) {
  const parents = [];
  root.traverse((o) => { if (!o.isMesh) parents.push(o); });
  const litMat = LIT_MATS[litMode] || LIT_MATS.fur;
  for (const parent of parents) {
    const buckets = new Map();
    for (const ch of parent.children) {
      if (!ch.isMesh || ch.userData.dynamic) continue;
      const lit = isLitMat(ch.material);
      const key = lit ? 'lit' : ch.material;
      const b = buckets.get(key);
      if (b) b.list.push(ch); else buckets.set(key, { lit, material: ch.material, list: [ch] });
    }
    for (const { lit, material, list } of buckets.values()) {
      const target = lit ? litMat : material;
      if (list.length === 1) {
        if (!lit) continue;
        // A lone matte part still switches to the lit material (pattern + rim) and needs a
        // colour attribute; clone so shared cached geometry is never mutated.
        const m = list[0];
        const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(geo.attributes)) {
          if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
        }
        const c = m.material.color;
        const n = geo.attributes.position.count;
        const arr = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
        geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        m.geometry = geo;
        m.material = target;
        continue;
      }
      const geos = list.map((m) => {
        m.updateMatrix();
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.applyMatrix4(m.matrix);
        for (const name of Object.keys(g.attributes)) {
          if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
        }
        if (lit) {
          // Bake base colour × soft painted shading (sunlit tops, deeper undersides).
          const c = m.material.color;
          const p = g.attributes.position;
          const nrm = g.attributes.normal;
          const arr = new Float32Array(p.count * 3);
          for (let i = 0; i < p.count; i++) {
            const ny = nrm ? nrm.getY(i) : 0;
            const k = clamp(0.92 + 0.12 * Math.max(0, ny) - 0.06 * Math.max(0, -ny), 0.8, 1.08);
            arr[i * 3] = clamp(c.r * k, 0, 1);
            arr[i * 3 + 1] = clamp(c.g * k, 0, 1);
            arr[i * 3 + 2] = clamp(c.b * k, 0, 1);
          }
          g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        }
        return g;
      });
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, target);
      mesh.castShadow = list.some((m) => m.castShadow);
      mesh.receiveShadow = false;
      for (const m of list) parent.remove(m);
      parent.add(mesh);
    }
  }
}

/** Builds a creature model for a species id. Returns { group, height, animate, speciesId, element, elite }. */
export function buildCreatureModel(speciesId) {
  const sp = SPECIES[speciesId];
  if (!sp) throw new Error(`Unknown species: ${speciesId}`);
  const c = { ...sp.model.colors };
  const f = new Set(sp.model.features || []);
  const builder = BUILDERS[sp.model.archetype] || buildBeast;
  const built = builder(c, f);
  mergeStaticParts(built.root, built.lit);
  // Shadow budget: only the largest body piece casts a shadow. The rest of the ~20 parts
  // still render normally, they just skip the shadow-map pass (keeps draw calls low with
  // several creatures on screen).
  {
    let best = null, bestR = -1;
    built.root.traverse((o) => {
      if (!o.isMesh || !o.castShadow) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const r = (o.geometry.boundingSphere?.radius || 0.5) * Math.max(Math.abs(o.scale.x), Math.abs(o.scale.y), Math.abs(o.scale.z));
      if (r > bestR) { bestR = r; best = o; }
    });
    built.root.traverse((o) => { if (o.isMesh) o.castShadow = o === best; });
  }
  const group = new THREE.Group();
  group.name = `creature:${speciesId}`;
  group.add(built.root);
  const S = sp.model.scale || 1;
  const rootBaseY = built.root.position.y;
  built.root.scale.setScalar(S);
  built.root.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });

  const model = {
    group,
    root: built.root,
    speciesId,
    element: sp.element,
    elite: sp.elite,
    lit: built.lit,
    scale: S,
    height: 1.9 * S,
    baseY: 0,
    _anim: { state: 'idle', move: 0, speed: 1, lean: 0, pitch: 0, land: 0 },
    _t: 0,
    animate(t, anim = {}) {
      const a = {
        state: anim.state ?? this._anim.state,
        move: anim.move ?? this._anim.move,
        speed: anim.speed ?? this._anim.speed,
        lean: anim.lean ?? this._anim.lean ?? 0,
        pitch: anim.pitch ?? this._anim.pitch ?? 0,
        land: anim.land ?? this._anim.land ?? 0,
      };
      this._anim = a;
      this._t = t;
      // Rigs may set their own root roll (waddle, stomp sway) and bob; reset before they run so
      // the lean and landing compression below stack on top of whatever pose the rig chose.
      // This also runs on faint: rigs that never write root.rotation.z (beast, sprite, fox, jack,
      // moth, colossus) would otherwise keep the last leaning frame, and rigs that do write it
      // (puffin, golem) assign it after this reset, as does the beast's faint root.position.y.
      built.root.rotation.z = 0;
      built.root.position.y = rootBaseY;
      built.update(t, a);
      if (a.state === 'faint') {
        // Faint poses live on inner nodes; only undo the shared coupling so nothing sticks.
        built.root.rotation.x = 0;
        built.root.scale.setScalar(S);
      } else {
        built.root.rotation.z += a.lean;
        built.root.rotation.x = -a.pitch;
        const comp = clamp(a.land, 0, 1);
        built.root.scale.set(S * (1 + 0.08 * comp), S * (1 - 0.16 * comp), S * (1 + 0.08 * comp));
        if (comp > 0) built.root.position.y -= 0.3 * S * comp;
      }
    },
    setState(state, move = 0) {
      this._anim = { ...this._anim, state, move };
    },
  };
  return model;
}

/** Frees per-instance GPU resources (geometry/materials are shared and kept). */
export function disposeCreatureModel(model) {
  if (!model?.group) return;
  model.group.removeFromParent();
  model.group.traverse((o) => { if (o.isMesh && o.geometry && !Object.values(GEO_CACHE).includes(o.geometry)) o.geometry.dispose(); });
}

export { ELEMENTS };
