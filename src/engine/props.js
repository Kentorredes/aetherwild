// Procedural, instanced world dressing: trees, pines, dead trees, rocks, reeds,
// crystals, lava cracks, ruin pillars and arches, plus alpha-card grass and flowers
// that follow the player. Also owns the simple cylinder collider list.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REGIONS, REGION_BY_ID, PLAY_RADIUS, SPAWN } from '../data/regions.js';
import { heightAt, regionAt, slopeAt, waterDepthAt } from './terrain.js';
import { mulberry32, TAU } from './math.js';
import { injectSurfaceDetail } from './detail.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

function makeInstanced(geo, mat, items, { castShadow = true, receiveShadow = false } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  mesh.count = items.length;
  items.forEach((it, i) => {
    if (it.q) _q.copy(it.q);
    else { _e.set(it.rx || 0, it.ry || 0, it.rz || 0); _q.setFromEuler(_e); }
    _p.set(it.x, it.y, it.z);
    _s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    _m.compose(_p, _q, _s);
    mesh.setMatrixAt(i, _m);
    if (it.color) {
      _c.set(it.color);
      mesh.setColorAt(i, _c);
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.computeBoundingSphere?.();
  return mesh;
}

const tint = (hex, rng, amount = 0.12) => {
  _c.set(hex);
  const k = 1 + (rng() - 0.5) * 2 * amount;
  return `rgb(${Math.round(Math.min(255, _c.r * 255 * k))},${Math.round(Math.min(255, _c.g * 255 * k))},${Math.round(Math.min(255, _c.b * 255 * k))})`;
};
const rgbFrom = (arr, k = 1) => `rgb(${Math.round(Math.min(1, arr[0] * k) * 255)},${Math.round(Math.min(1, arr[1] * k) * 255)},${Math.round(Math.min(1, arr[2] * k) * 255)})`;

// ---------- wind (shared by grass and foliage; one uniform, no per-frame CPU work) ----------
const windUniform = { value: 0 };

/** Adds a vertex-shader sway to any standard material. `heightRef` is the local height at which
 *  the sway reaches full amplitude; `strength` is the lateral offset there. */
function applyWind(material, { key, strength, speed, heightRef }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 awOrigin = instanceMatrix[3].xyz;
      #else
        vec3 awOrigin = vec3(0.0);
      #endif
      float awH = clamp(position.y / ${heightRef.toFixed(2)}, 0.0, 1.0);
      float awPhase = uWindTime * ${speed.toFixed(2)} + awOrigin.x * 0.35 + awOrigin.z * 0.27;
      float awGust = sin(awPhase) * 0.7 + sin(awPhase * 2.17 + 1.3) * 0.3;
      transformed.x += awGust * ${strength.toFixed(3)} * awH * awH;
      transformed.z += cos(awPhase * 0.83) * ${(strength * 0.55).toFixed(3)} * awH * awH;
    `);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** Crossed cards are lit as if flat on the ground: three flips the normal on back faces of
 *  double-sided materials, which would turn every second card dark. Force an up-facing light
 *  normal in view space after the standard normal chunk instead. */
function applyUpNormals(material) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n  normal = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );',
    );
  };
  material.customProgramCacheKey = function () { return `${prevKey.call(this)}|aw-up-normal`; };
  return material;
}

// ---------- painted card textures (canvas, generated once at boot) ----------
function makeBladeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  // A tuft of tapering blades fanning out from the root. Near-white so the instanced
  // grass colour tints them; slightly darker at the root for depth.
  const blades = [[7, 0.86], [16, 1.0], [25, 0.9], [33, 1.04], [41, 0.92], [50, 0.98], [58, 0.84]];
  for (const [bx, k] of blades) {
    const tipX = bx + (bx - 32) * 0.62;
    const tipY = 64 - 60 * k;
    const grad = g.createLinearGradient(0, 64, 0, tipY);
    grad.addColorStop(0, 'rgb(190,206,166)');
    grad.addColorStop(0.55, 'rgb(232,242,214)');
    grad.addColorStop(1, 'rgb(255,255,244)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(bx - 3.4, 66);
    g.quadraticCurveTo(bx - 2.2 + (tipX - bx) * 0.3, (64 + tipY) / 2, tipX, tipY);
    g.quadraticCurveTo(bx + 2.2 + (tipX - bx) * 0.3, (64 + tipY) / 2, bx + 3.4, 66);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFlowerTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgb(150,176,120)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(32, 64);
  g.quadraticCurveTo(30, 48, 32, 36);
  g.stroke();
  const cx = 32, cy = 25;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = cx + Math.cos(a) * 11;
    const py = cy + Math.sin(a) * 11;
    const grad = g.createRadialGradient(px, py, 0, px, py, 10);
    grad.addColorStop(0, 'rgb(255,255,255)');
    grad.addColorStop(0.7, 'rgb(246,246,246)');
    grad.addColorStop(1, 'rgba(244,244,244,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(px, py, 10, 7.5, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgb(255,212,104)';
  g.beginPath();
  g.arc(cx, cy, 5.4, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Two crossed upright quads, origin at the base, normals pointing straight up so the card is
 *  lit exactly like the ground it grows from instead of going dark on one side. */
function crossedPlanes(w, h, upNormals = true) {
  const a = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const geo = mergeGeometries([a, b], false);
  a.dispose();
  b.dispose();
  if (upNormals) {
    const nrm = geo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  }
  return geo;
}

export function createProps(scene) {
  const colliders = [];
  const clearings = [
    ...REGIONS.map((r) => ({ x: r.beacon.x, z: r.beacon.z, r: 5.5 })),
    { x: SPAWN.x, z: SPAWN.z, r: 5 },
  ];
  const isClear = (x, z, pad = 0) => clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + pad);

  const rng = mulberry32(20261224);

  function scatterInRegion(regionId, count, opts = {}) {
    const { maxSlope = 0.42, dry = true, minRadius = 6, radiusScale = 0.95, tries = 14 } = opts;
    const reg = REGION_BY_ID[regionId];
    const out = [];
    for (let i = 0; i < count; i++) {
      for (let t = 0; t < tries; t++) {
        const a = rng() * TAU;
        const rr = (minRadius + rng() * (reg.radius * radiusScale - minRadius));
        const x = reg.center.x + Math.cos(a) * rr;
        const z = reg.center.z + Math.sin(a) * rr;
        if (Math.hypot(x, z) > PLAY_RADIUS - 8) continue;
        if (regionAt(x, z) !== regionId) continue;
        if (dry && waterDepthAt(x, z) > 0.02) continue;
        if (slopeAt(x, z) > maxSlope) continue;
        if (isClear(x, z)) continue;
        out.push({ x, z, y: heightAt(x, z) });
        break;
      }
    }
    return out;
  }

  // ---------- Broadleaf trees ----------
  const broad = [];
  for (const reg of REGIONS) {
    const pal = reg.palette;
    const specs = { heartfield: [34, '#4f9a3c', '#5fae45'], mirrormere: [20, '#3f8f5a', '#57a86c'], ruinhollow: [12, '#6f8a48', '#88a055'], stormreach: [5, '#5d7f6e', '#729888'], frostspine: [0], cindercrag: [0] }[reg.id];
    for (const pt of scatterInRegion(reg.id, specs[0], { maxSlope: 0.36 })) {
      const scale = 0.85 + rng() * 0.6;
      broad.push({ pt, scale, leaf: specs[1 + Math.floor(rng() * 2)], bark: tint('#5f4630', rng, 0.15), ry: rng() * TAU, pal });
    }
  }
  const trunkItems = [];
  const canopyItems = [];
  const canopyItems2 = [];
  const canopyItems3 = [];
  const branchItems = [];
  for (const t of broad) {
    const trunkH = 2.6 * t.scale;
    trunkItems.push({ x: t.pt.x, y: t.pt.y - 0.15, z: t.pt.z, sx: t.scale, sy: t.scale, sz: t.scale, ry: t.ry, color: t.bark });
    const cs = t.scale * (0.95 + rng() * 0.25);
    canopyItems.push({ x: t.pt.x, y: t.pt.y + trunkH + 0.55 * t.scale, z: t.pt.z, sx: cs * 1.12, sy: cs * 0.82, sz: cs * 1.12, ry: t.ry, color: tint(t.leaf, rng, 0.1) });
    canopyItems2.push({ x: t.pt.x + 0.55 * t.scale, y: t.pt.y + trunkH + 0.05 * t.scale, z: t.pt.z + 0.35 * t.scale, sx: cs * 0.66, sy: cs * 0.56, sz: cs * 0.66, ry: t.ry + 1.3, color: tint(t.leaf, rng, 0.14) });
    canopyItems3.push({ x: t.pt.x - 0.52 * t.scale, y: t.pt.y + trunkH + 0.12 * t.scale, z: t.pt.z + 0.42 * t.scale, sx: cs * 0.56, sy: cs * 0.48, sz: cs * 0.56, ry: t.ry + 2.4, color: tint(t.leaf, rng, 0.17) });
    // Two forked branch stubs under the canopy: tilted around Z, then yawed outward.
    const baseY = t.pt.y + trunkH - 0.75 * t.scale;
    for (const side of [-1, 1]) {
      const yaw = t.ry + side * (0.95 + (rng() - 0.5) * 0.5);
      const tilt = 0.78 + (rng() - 0.5) * 0.22;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, tilt, 'YXZ'));
      branchItems.push({ x: t.pt.x, y: baseY, z: t.pt.z, sx: t.scale, sy: t.scale * (0.8 + rng() * 0.3), sz: t.scale, q, color: t.bark });
    }
    colliders.push({ x: t.pt.x, z: t.pt.z, r: 0.5 * t.scale });
  }

  // ---------- Pines (Frostspine, Stormreach) ----------
  const pines = [];
  for (const reg of REGIONS) {
    const count = { frostspine: 46, stormreach: 18 }[reg.id] || 0;
    if (!count) continue;
    const frost = reg.id === 'frostspine';
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.5 })) {
      pines.push({
        pt, scale: 0.8 + rng() * 0.7, ry: rng() * TAU,
        top: frost ? '#e2f0f3' : '#62858a', mid: frost ? '#8cbab6' : '#56777f', low: frost ? '#5f948f' : '#4a6a73',
      });
    }
  }
  const pineTrunkItems = pines.map((p) => ({ x: p.pt.x, y: p.pt.y - 0.15, z: p.pt.z, sx: p.scale, sy: p.scale * 1.1, sz: p.scale, ry: p.ry, color: tint('#4a382c', rng, 0.12) }));
  const pineLowItems = pines.map((p) => ({ x: p.pt.x, y: p.pt.y, z: p.pt.z, sx: p.scale, sy: p.scale, sz: p.scale, ry: p.ry, color: tint(p.low, rng, 0.1) }));
  const pineMidItems = pines.map((p) => ({ x: p.pt.x, y: p.pt.y, z: p.pt.z, sx: p.scale, sy: p.scale, sz: p.scale, ry: p.ry, color: tint(p.mid, rng, 0.1) }));
  const pineTopItems = pines.map((p) => ({ x: p.pt.x, y: p.pt.y, z: p.pt.z, sx: p.scale, sy: p.scale, sz: p.scale, ry: p.ry, color: tint(p.top, rng, 0.08) }));
  for (const p of pines) colliders.push({ x: p.pt.x, z: p.pt.z, r: 0.42 * p.scale });

  // ---------- Dead trees (Cinder Crag, Stormreach) ----------
  const dead = [];
  for (const reg of REGIONS) {
    const count = { cindercrag: 24, stormreach: 8 }[reg.id] || 0;
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.5 })) dead.push({ pt, scale: 0.8 + rng() * 0.7, ry: rng() * TAU, lean: (rng() - 0.5) * 0.22 });
  }
  const deadTrunkItems = dead.map((d) => ({ x: d.pt.x, y: d.pt.y - 0.1, z: d.pt.z, sx: d.scale, sy: d.scale, sz: d.scale, ry: d.ry, rz: d.lean, color: tint('#3a2a24', rng, 0.18) }));
  const deadTopItems = dead.map((d) => ({ x: d.pt.x, y: d.pt.y + 2.7 * d.scale, z: d.pt.z, sx: d.scale, sy: d.scale, sz: d.scale, ry: d.ry, rz: d.lean * 1.6, color: tint('#2a1e1b', rng, 0.15) }));
  for (const d of dead) colliders.push({ x: d.pt.x, z: d.pt.z, r: 0.38 * d.scale });

  // ---------- Rocks (+ pebbles folded into the same instanced batch; 234 total <= 250 cap) ----------
  const rocks = [];
  for (const reg of REGIONS) {
    const count = { heartfield: 8, mirrormere: 12, frostspine: 26, cindercrag: 26, stormreach: 20, ruinhollow: 14 }[reg.id] || 0;
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.75 })) {
      const scale = 0.45 + rng() * 1.25;
      const rc = reg.palette.rock;
      rocks.push({ pt, scale, sy: 0.65 + rng() * 0.5, rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5, ry: rng() * TAU, color: rgbFrom(rc, 0.82 + rng() * 0.4) });
      if (scale > 0.85) colliders.push({ x: pt.x, z: pt.z, r: 0.78 * scale });
    }
  }
  const rockItems = rocks.map((r) => ({ x: r.pt.x, y: r.pt.y + r.scale * 0.25, z: r.pt.z, sx: r.scale * 1.1, sy: r.scale * r.sy, sz: r.scale * 1.05, rx: r.rx, rz: r.rz, ry: r.ry, color: r.color }));
  for (const reg of REGIONS) {
    const count = { heartfield: 22, mirrormere: 26, frostspine: 24, cindercrag: 22, stormreach: 18, ruinhollow: 16 }[reg.id] || 0;
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.6 })) {
      const s = 0.1 + rng() * 0.2;
      rockItems.push({ x: pt.x, y: pt.y + s * 0.2, z: pt.z, sx: s * (0.9 + rng() * 0.5), sy: s * (0.6 + rng() * 0.4), sz: s * (0.9 + rng() * 0.5), rx: (rng() - 0.5) * 0.7, rz: (rng() - 0.5) * 0.7, ry: rng() * TAU, color: rgbFrom(reg.palette.rock, 0.84 + rng() * 0.4) });
    }
  }

  // ---------- Crystals (Frostspine, Stormreach, Cinder Crag) ----------
  const crystalDefs = [
    { region: 'frostspine', count: 26, mat: 'frost', geo: 'octa', color: '#aeefff' },
    { region: 'stormreach', count: 26, mat: 'volt', geo: 'octa', color: '#c9a6ff' },
    { region: 'cindercrag', count: 12, mat: 'ember', geo: 'octa', color: '#ffb07a' },
    { region: 'ruinhollow', count: 8, mat: 'stone', geo: 'shard', color: '#ffe0a0' },
  ];
  const crystalGroups = [];
  for (const def of crystalDefs) {
    const items = [];
    for (const pt of scatterInRegion(def.region, def.count, { maxSlope: 0.6 })) {
      const clusters = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < clusters; k++) {
        const ox = (rng() - 0.5) * 1.6;
        const oz = (rng() - 0.5) * 1.6;
        const sc = 0.7 + rng() * 1.1;
        const x = pt.x + ox;
        const z = pt.z + oz;
        items.push({ x, y: heightAt(x, z) - 0.15, z, sx: sc, sy: sc * (0.9 + rng() * 0.8), sz: sc, rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5, ry: rng() * TAU, color: def.color });
      }
      colliders.push({ x: pt.x, z: pt.z, r: 0.6 });
    }
    crystalGroups.push({ def, items });
  }

  // ---------- Lava cracks (Cinder Crag) ----------
  const lavaItems = [];
  for (const pt of scatterInRegion('cindercrag', 34, { maxSlope: 0.3 })) {
    lavaItems.push({ x: pt.x, y: pt.y + 0.07, z: pt.z, sx: 0.7 + rng() * 0.9, sy: 1, sz: 0.6 + rng() * 0.8, ry: rng() * TAU });
  }

  // ---------- Reeds around Mirrormere ----------
  const reedItems = [];
  {
    const c = REGION_BY_ID.mirrormere.center;
    let tries = 0;
    while (reedItems.length < 190 && tries < 2400) {
      tries++;
      const a = rng() * TAU;
      const rr = 43 + rng() * 7.5;
      const x = c.x + Math.cos(a) * rr;
      const z = c.z + Math.sin(a) * rr;
      const depth = waterDepthAt(x, z);
      if (depth < 0.04 || depth > 0.85) continue;
      const h = 0.7 + rng() * 0.8;
      reedItems.push({ x, y: Math.max(heightAt(x, z), 0) - 0.12, z, sx: 1, sy: h, sz: 1, rx: (rng() - 0.5) * 0.25, rz: (rng() - 0.5) * 0.25, color: tint(rng() > 0.5 ? '#6f9a4a' : '#8fae5a', rng, 0.12) });
    }
  }

  // ---------- Ruinhollow pillars + arches + fallen rubble ----------
  const pillarItems = [];
  const capItems = [];
  const archGroups = [];
  {
    const c = REGION_BY_ID.ruinhollow.center;
    const ringDefs = [
      { x: c.x + 15, z: c.z - 5, n: 7, r: 7.5 }, { x: c.x - 15, z: c.z - 12, n: 6, r: 6 }, { x: c.x - 2, z: c.z + 18, n: 6, r: 6.5 },
    ];
    for (const ring of ringDefs) {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * TAU + rng() * 0.25;
        const x = ring.x + Math.cos(a) * ring.r;
        const z = ring.z + Math.sin(a) * ring.r;
        if (waterDepthAt(x, z) > 0 || regionAt(x, z) !== 'ruinhollow') continue;
        const broken = rng() < 0.4;
        const h = broken ? 0.45 + rng() * 0.35 : 0.85 + rng() * 0.3;
        const y = heightAt(x, z) - 0.25;
        pillarItems.push({ x, y, z, sx: 0.9, sy: h, sz: 0.9, ry: a, color: tint('#b0a892', rng, 0.1) });
        if (!broken) capItems.push({ x, y: y + 4.4 * h, z, sx: 0.95, sy: 1, sz: 0.95, ry: a, color: tint('#c4bba2', rng, 0.08) });
        colliders.push({ x, z, r: 0.75 });
      }
    }
    const archSpots = [{ x: c.x + 2, z: c.z - 16, ry: 0.35 }, { x: c.x + 26, z: c.z + 9, ry: 1.2 }, { x: c.x - 26, z: c.z + 10, ry: -0.7 }];
    for (const s of archSpots) {
      const y = heightAt(s.x, s.z) - 0.2;
      for (const side of [-1, 1]) {
        const px = s.x + Math.cos(s.ry) * 2.5 * side;
        const pz = s.z - Math.sin(s.ry) * 2.5 * side;
        pillarItems.push({ x: px, y: heightAt(px, pz) - 0.3, z: pz, sx: 1.05, sy: 1.05, sz: 1.05, ry: s.ry, color: tint('#b8b09a', rng, 0.08) });
        colliders.push({ x: px, z: pz, r: 0.8 });
      }
      archGroups.push({ x: s.x, y, z: s.z, ry: s.ry });
    }
    // Fallen blocks and rubble chips reuse the cap geometry + ruin material (zero extra calls).
    for (const pt of scatterInRegion('ruinhollow', 24, { maxSlope: 0.4, minRadius: 5, radiusScale: 0.82 })) {
      capItems.push({
        x: pt.x, y: pt.y - 0.02, z: pt.z,
        sx: 0.26 + rng() * 0.34, sy: 0.26 + rng() * 0.34, sz: 0.3 + rng() * 0.42,
        rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5, ry: rng() * TAU,
        color: tint(rng() > 0.5 ? '#a79e88' : '#b8ae96', rng, 0.12),
      });
    }
  }

  // ---------- Materials & meshes ----------
  const barkMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true }), 'bark');
  const leafMat = injectSurfaceDetail(
    applyWind(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true }),
      { key: 'aw-leaf-wind', strength: 0.3, speed: 1.1, heightRef: 4.0 },
    ),
    'leaf',
  );
  const rockMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true }), 'rock');
  const ruinMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), 'ruin');
  const crystalMats = {
    frost: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05, flatShading: true, emissive: new THREE.Color('#3aa8d8'), emissiveIntensity: 0.55 }),
    volt: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05, flatShading: true, emissive: new THREE.Color('#7a45d8'), emissiveIntensity: 0.6 }),
    ember: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.05, flatShading: true, emissive: new THREE.Color('#d8541c'), emissiveIntensity: 0.7 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.1, flatShading: true, emissive: new THREE.Color('#c89030'), emissiveIntensity: 0.55 }),
  };

  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.36, 2.6, 6).translate(0, 1.3, 0);
  const branchGeo = new THREE.CylinderGeometry(0.045, 0.11, 1.6, 5).translate(0, 0.8, 0);
  const canopyGeo = new THREE.IcosahedronGeometry(1.55, 1).scale(1, 0.86, 1);
  const pineTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 1.8, 6).translate(0, 0.9, 0);
  const pineLowGeo = new THREE.ConeGeometry(1.5, 3.4, 7).translate(0, 2.75, 0);
  const pineMidGeo = new THREE.ConeGeometry(1.26, 3.0, 7).translate(0, 3.9, 0);
  const pineTopGeo = new THREE.ConeGeometry(1.0, 2.8, 7).translate(0, 4.75, 0);
  const deadTrunkGeo = new THREE.CylinderGeometry(0.16, 0.42, 3.2, 5).translate(0, 1.6, 0);
  const deadTopGeo = new THREE.ConeGeometry(0.5, 1.7, 4).translate(0, 0.85, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const octaGeo = new THREE.OctahedronGeometry(0.5, 0).scale(1, 2.5, 1).translate(0, 1.05, 0);
  const shardGeo = new THREE.ConeGeometry(0.42, 2.2, 5).translate(0, 1.1, 0);
  const lavaGeo = new THREE.PlaneGeometry(3.6, 0.62).rotateX(-Math.PI / 2);
  const reedGeo = new THREE.ConeGeometry(0.07, 1.15, 4).translate(0, 0.575, 0);
  const pillarGeo = new THREE.BoxGeometry(1.0, 4.4, 1.0).translate(0, 2.2, 0);
  const capGeo = new THREE.BoxGeometry(1.4, 0.34, 1.4).translate(0, 0.17, 0);
  const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, toneMapped: false, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });

  const add = (m) => { scene.add(m); return m; };

  if (trunkItems.length) add(makeInstanced(trunkGeo, barkMat, trunkItems));
  if (branchItems.length) add(makeInstanced(branchGeo, barkMat, branchItems));
  if (canopyItems.length) add(makeInstanced(canopyGeo, leafMat, canopyItems));
  if (canopyItems2.length) add(makeInstanced(canopyGeo, leafMat, canopyItems2));
  if (canopyItems3.length) add(makeInstanced(canopyGeo, leafMat, canopyItems3));
  if (pineTrunkItems.length) {
    add(makeInstanced(pineTrunkGeo, barkMat, pineTrunkItems));
    add(makeInstanced(pineLowGeo, leafMat, pineLowItems));
    add(makeInstanced(pineMidGeo, leafMat, pineMidItems));
    add(makeInstanced(pineTopGeo, leafMat, pineTopItems));
  }
  if (deadTrunkItems.length) {
    add(makeInstanced(deadTrunkGeo, barkMat, deadTrunkItems));
    add(makeInstanced(deadTopGeo, leafMat, deadTopItems));
  }
  if (rockItems.length) add(makeInstanced(rockGeo, rockMat, rockItems));
  for (const g of crystalGroups) {
    if (!g.items.length) continue;
    add(makeInstanced(g.def.geo === 'shard' ? shardGeo : octaGeo, crystalMats[g.def.mat], g.items, { receiveShadow: false }));
  }
  if (lavaItems.length) add(makeInstanced(lavaGeo, lavaMat, lavaItems, { castShadow: false }));
  if (reedItems.length) add(makeInstanced(reedGeo, leafMat, reedItems, { castShadow: false }));
  if (pillarItems.length) {
    add(makeInstanced(pillarGeo, ruinMat, pillarItems));
    add(makeInstanced(capGeo, ruinMat, capItems));
  }
  const archMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: '#b8b09a', roughness: 0.9, flatShading: true }), 'ruin');
  const archGeo = new THREE.TorusGeometry(2.5, 0.42, 6, 16, Math.PI);
  for (const a of archGroups) {
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.position.set(a.x, a.y + 4.35, a.z);
    arch.rotation.y = a.ry;
    arch.castShadow = true;
    arch.receiveShadow = true;
    scene.add(arch);
  }

  // ---------- Flowers (static, one instanced batch of crossed petal cards) ----------
  {
    const flowerTex = makeFlowerTexture();
    const flowerGeo = crossedPlanes(0.54, 0.54);
    const flowerMat = applyUpNormals(new THREE.MeshStandardMaterial({
      map: flowerTex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.95, metalness: 0, color: 0xffffff,
    }));
    const flowerItems = [];
    const florets = {
      heartfield: [130, ['#fff3d6', '#ffe08a', '#ffb9c9']],
      mirrormere: [58, ['#f4f7ff', '#bfe6ff', '#ffffff']],
      ruinhollow: [52, ['#ffe6a8', '#fff0d0', '#f6d089']],
      stormreach: [50, ['#d9c8ff', '#ffffff', '#c3b2ff']],
    };
    for (const [regionId, [count, colors]] of Object.entries(florets)) {
      for (const pt of scatterInRegion(regionId, count, { maxSlope: 0.3, minRadius: 4, radiusScale: 0.9 })) {
        const s = 0.7 + rng() * 0.75;
        flowerItems.push({ x: pt.x, y: pt.y - 0.02, z: pt.z, sx: s, sy: s, sz: s, ry: rng() * TAU, color: tint(colors[Math.floor(rng() * colors.length)], rng, 0.08) });
      }
    }
    if (flowerItems.length) add(makeInstanced(flowerGeo, flowerMat, flowerItems, { castShadow: false }));
  }

  // ---------- Grass: alpha-card tufts that follow the player and sway in the wind ----------
  const GRASS_COUNT = 2400;
  const grassGeo = crossedPlanes(0.62, 0.63);
  const grassMat = applyUpNormals(applyWind(
    new THREE.MeshStandardMaterial({
      map: makeBladeTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1, metalness: 0, color: 0xffffff,
    }),
    { key: 'aw-grass-wind', strength: 0.16, speed: 1.9, heightRef: 0.63 },
  ));
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
  grass.castShadow = false;
  grass.receiveShadow = false;
  grass.frustumCulled = false;
  scene.add(grass);
  const grassRng = mulberry32(4242);
  let grassCenter = { x: 1e9, z: 1e9 };
  const grassColor = new THREE.Color();

  function scatterGrass(cx, cz) {
    grassCenter = { x: cx, z: cz };
    let n = 0;
    let guard = 0;
    while (n < GRASS_COUNT && guard < GRASS_COUNT * 4) {
      guard++;
      const a = grassRng() * TAU;
      const rr = Math.sqrt(grassRng()) * 38;
      const x = cx + Math.cos(a) * rr;
      const z = cz + Math.sin(a) * rr;
      if (Math.hypot(x, z) > PLAY_RADIUS - 3) continue;
      if (waterDepthAt(x, z) > 0.04) continue;
      if (slopeAt(x, z) > 0.38) continue;
      const y = heightAt(x, z) - 0.035;
      const s = 0.72 + grassRng() * 0.85;
      _e.set((grassRng() - 0.5) * 0.22, grassRng() * TAU, (grassRng() - 0.5) * 0.22);
      _q.setFromEuler(_e);
      _p.set(x, y, z);
      _s.set(s, s * (0.8 + grassRng() * 0.55), s);
      _m.compose(_p, _q, _s);
      grass.setMatrixAt(n, _m);
      const reg = REGION_BY_ID[regionAt(x, z)];
      const pal = reg.palette.grass;
      // Patchiness: clumps of slightly lighter / darker grass break the uniform carpet.
      const patch = 0.86 + 0.24 * (Math.sin(x * 0.21 + z * 0.13) * 0.5 + 0.5);
      const k = (0.85 + grassRng() * 0.45) * patch;
      grassColor.setRGB(Math.min(1, pal[0] * k * 1.24), Math.min(1, pal[1] * k * 1.26), Math.min(1, pal[2] * k * 1.04));
      grass.setColorAt(n, grassColor);
      n++;
    }
    grass.count = n;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  }
  scatterGrass(SPAWN.x, SPAWN.z);

  function update(dt, playerPos, time = 0) {
    windUniform.value = time;
    if (Math.hypot(playerPos.x - grassCenter.x, playerPos.z - grassCenter.z) > 12) scatterGrass(playerPos.x, playerPos.z);
  }

  function resolveCollisions(pos, radius) {
    let hit = false;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = (min - d) / d;
        pos.x += dx * push;
        pos.z += dz * push;
        hit = true;
      }
    }
    return hit;
  }

  return { update, colliders, resolveCollisions, clearings, grass };
}
