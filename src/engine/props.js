// Procedural, instanced world dressing: trees, pines, dead trees, rocks, reeds,
// crystals, lava cracks, ruin pillars and arches, plus alpha-card grass and flowers
// that follow the player. Also owns the simple cylinder collider list.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REGIONS, REGION_BY_ID, PLAY_RADIUS, SPAWN } from '../data/regions.js';
import { heightAt, regionAt, slopeAt, waterDepthAt } from './terrain.js';
import { mulberry32, TAU, clamp, fbm2 } from './math.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { injectSurfaceDetail } from './detail.js';
import { periodicFbm } from './textures.js';
import { smooth, displace, shade, mergeParts, starPlanes, taperedTrunk } from './meshKit.js';
import { resolveTouchMode } from './touchMath.js';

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
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  // Eleven tapering blades fanning out from the root: dark at the base for depth,
  // brightening to pale tips. Near-white so the instanced grass colour tints them.
  const blades = [
    [14, 0.62, -0.34, 3.0], [24, 0.8, -0.22, 3.4], [34, 0.92, -0.12, 3.8],
    [44, 1.0, -0.04, 4.0], [54, 0.94, 0.06, 4.0], [64, 1.06, 0.0, 4.2],
    [74, 0.9, -0.06, 4.0], [84, 0.98, 0.08, 3.8], [94, 0.86, 0.2, 3.4],
    [104, 0.78, 0.28, 3.2], [114, 0.6, 0.36, 2.8],
  ];
  g.lineCap = 'round';
  for (const [bx, k, bend, w] of blades) {
    const baseX = 64 + (bx - 64) * 0.22;
    const tipX = bx + (bx - 64) * 0.72;
    const tipY = S - (S - 6) * k;
    const grad = g.createLinearGradient(0, S, 0, tipY);
    grad.addColorStop(0, 'rgb(96,116,82)');
    grad.addColorStop(0.34, 'rgb(168,190,140)');
    grad.addColorStop(0.68, 'rgb(214,234,178)');
    grad.addColorStop(1, 'rgb(244,250,214)');
    g.strokeStyle = grad;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(baseX, S + 4);
    g.quadraticCurveTo(baseX + (tipX - baseX) * 0.38, S - (S - tipY) * 0.56, tipX, tipY);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Painted flower card: 'round' cup petals, 'daisy' thin ray petals, 'bell' hanging blooms. */
function makeFlowerTexture(kind = 'round') {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const stem = (x0, y0, cx, cy, x1, y1, w = 2.6, col = 'rgb(132,164,104)') => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(cx, cy, x1, y1);
    g.stroke();
  };
  const leaf = (x, y, rot, len = 9) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    const lg = g.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, 'rgb(116,150,92)');
    lg.addColorStop(1, 'rgb(176,204,140)');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.5, -3.6, len, 0);
    g.quadraticCurveTo(len * 0.5, 3.6, 0, 0);
    g.fill();
    g.restore();
  };
  const petals = (cx, cy, n, rx, ry, dist, offset = 0, inner = 'rgb(255,255,255)', outer = 'rgb(236,238,242)') => {
    for (let i = 0; i < n; i++) {
      const a = offset + (i / n) * Math.PI * 2;
      const px = cx + Math.cos(a) * dist;
      const py = cy + Math.sin(a) * dist;
      const pg = g.createRadialGradient(px, py, 0, px, py, Math.max(rx, ry) * 1.15);
      pg.addColorStop(0, inner);
      pg.addColorStop(0.68, outer);
      pg.addColorStop(1, 'rgba(230,232,236,0)');
      g.fillStyle = pg;
      g.beginPath();
      g.ellipse(px, py, rx, ry, a, 0, Math.PI * 2);
      g.fill();
    }
  };
  if (kind === 'daisy') {
    // Three airy daisies on branching stems, small and bright.
    const heads = [[22, 24, 1.0], [42, 16, 0.88], [36, 38, 0.72]];
    stem(32, 64, 30, 46, 22, 26, 2.4);
    stem(32, 64, 38, 44, 42, 18, 2.2);
    stem(30, 52, 36, 46, 36, 40, 1.8);
    leaf(24, 54, -0.5, 8);
    leaf(38, 56, 2.3, 8);
    leaf(34, 44, -2.4, 6);
    for (const [cx, cy, k] of heads) {
      petals(cx, cy, 12, 7.2 * k, 2.6 * k, 5.6 * k, 0.2, 'rgb(255,255,255)', 'rgb(238,240,246)');
      const cg = g.createRadialGradient(cx - 1, cy - 1, 0, cx, cy, 4.6 * k);
      cg.addColorStop(0, 'rgb(255,236,150)');
      cg.addColorStop(0.7, 'rgb(255,196,74)');
      cg.addColorStop(1, 'rgb(214,140,40)');
      g.fillStyle = cg;
      g.beginPath();
      g.arc(cx, cy, 4.2 * k, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'bell') {
    // Arching stem with three drooping bell blooms and small leaves.
    stem(30, 64, 20, 40, 14, 20, 2.6);
    stem(14, 20, 22, 8, 34, 12, 2.2);
    stem(28, 36, 32, 26, 30, 22, 2.0);
    leaf(26, 54, 0.4, 9);
    leaf(22, 44, 2.7, 8);
    const bell = (x, y, k, tilt = 0) => {
      g.save();
      g.translate(x, y);
      g.rotate(tilt);
      const bg = g.createLinearGradient(0, 0, 0, 16 * k);
      bg.addColorStop(0, 'rgb(250,250,255)');
      bg.addColorStop(0.55, 'rgb(236,238,246)');
      bg.addColorStop(1, 'rgb(204,210,226)');
      g.fillStyle = bg;
      g.beginPath();
      g.moveTo(-2.4 * k, 0);
      g.quadraticCurveTo(-8.4 * k, 7 * k, -7.2 * k, 15 * k);
      g.quadraticCurveTo(-3.4 * k, 11.4 * k, 0, 15.6 * k);
      g.quadraticCurveTo(3.4 * k, 11.4 * k, 7.2 * k, 15 * k);
      g.quadraticCurveTo(8.4 * k, 7 * k, 2.4 * k, 0);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgb(232,204,120)';
      g.beginPath();
      g.arc(0, 15.4 * k, 1.7 * k, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    bell(14, 20, 1.05, 0.35);
    bell(34, 12, 0.95, -0.3);
    bell(30, 22, 0.78, -0.5);
  } else {
    // 'round': one lush five-petal cup bloom with a smaller bud beside it.
    stem(32, 64, 31, 48, 32, 32, 3.0);
    stem(30, 54, 40, 44, 44, 36, 2.0);
    leaf(26, 56, -0.35, 10);
    leaf(36, 50, 2.7, 9);
    const budG = g.createRadialGradient(43, 35, 0, 44, 35, 6.5);
    budG.addColorStop(0, 'rgb(255,255,255)');
    budG.addColorStop(0.75, 'rgb(238,240,244)');
    budG.addColorStop(1, 'rgba(232,234,240,0)');
    g.fillStyle = budG;
    g.beginPath();
    g.ellipse(44, 35, 6.2, 5.2, -0.5, 0, Math.PI * 2);
    g.fill();
    petals(32, 24, 6, 12.5, 9.2, 9.2, 0.26, 'rgb(255,255,255)', 'rgb(240,240,246)');
    petals(32, 24, 6, 8.2, 6.2, 3.4, 0.0, 'rgb(255,252,248)', 'rgb(246,238,232)');
    const cg = g.createRadialGradient(31, 23, 0, 32, 24, 6);
    cg.addColorStop(0, 'rgb(255,244,180)');
    cg.addColorStop(0.65, 'rgb(255,206,92)');
    cg.addColorStop(1, 'rgb(220,150,48)');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(32, 24, 5.4, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------- smooth rebuilt tree geometry builders ----------
const shadeBark = (geo, height) => shade(geo, (x, y, z, nx, ny, nz) => {
  const t = clamp(y / height, 0, 1);
  const k = 0.66 + 0.24 * t + 0.14 * (ny * 0.5 + 0.5) + 0.05 * Math.sin(y * 3.1 + x * 2.0);
  return [k, k * 0.985, k * 0.955];
});

/** One displaced, smooth leaf mass of radius ~`radius`, centred on the origin. */
function leafBlob(radius, detail, seed, squashY = 0.84) {
  const geo = smooth(new THREE.IcosahedronGeometry(radius, detail));
  displace(geo, (x, y, z) => {
    const n = fbm2(x * 1.35 + seed * 1.7, z * 1.35 + y * 0.9 - seed, seed, 2);
    const k = 0.22 * n;
    return [x * k, y * k * 0.7, z * k];
  });
  geo.scale(1, squashY, 1);
  geo.computeVertexNormals();
  return geo;
}

/** Broadleaf canopy: one big smooth mass plus five smaller lobes merged into one geometry. */
function makeCanopyGeo(rng) {
  const parts = [];
  const add = (radius, detail, x, y, z, seed) => {
    const g = leafBlob(radius, detail, seed, 0.8 + rng() * 0.12);
    g.translate(x, y, z);
    parts.push(g);
  };
  add(1.5, 2, 0, 0.42, 0, 11);
  const lobes = 5;
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * TAU + rng() * 0.6;
    const d = 1.05 + rng() * 0.42;
    const r = 0.86 + rng() * 0.34;
    const y = -0.12 + rng() * 0.62 + (i === 0 ? 0.35 : 0) * (rng() > 0.5 ? 1 : -0.4);
    add(r, 1, Math.cos(a) * d, y, Math.sin(a) * d, 21 + i * 7);
  }
  const merged = mergeParts(parts);
  return shade(merged, (x, y, z, nx, ny, nz) => {
    const up = ny * 0.5 + 0.5;
    const hT = clamp((y + 0.9) / 2.9, 0, 1);
    const k = 0.56 + 0.38 * up + 0.20 * hT;
    return [k, k * 1.03, k * 0.93];
  });
}

/** Tapered limb that starts at the origin and points up +Y. */
function makeLimbGeo() {
  const g = taperedTrunk({ height: 1.9, rBottom: 0.12, rTop: 0.04, radial: 6, rings: 4, flare: 0.15, bend: 0.22 });
  return shadeBark(g, 1.9);
}

/** One drooping, irregular-rim pine tier. Rows run from the top (small ring, r = 0) down to the rim;
 *  triangle winding faces outward/up so `computeVertexNormals()` yields outward, upward-facing normals. */
function makePineTier({ radius, topY, rimY, radial = 10, rows = 4, seed = 1 }) {
  const positions = new Float32Array(rows * radial * 3);
  for (let r = 0; r < rows; r++) {
    const u = 1 - r / (rows - 1); // 1 at the rim, 0 at the top
    for (let c = 0; c < radial; c++) {
      const a = (c / radial) * TAU;
      const cap = 1 - u;
      let rr = radius * (0.05 + 0.95 * Math.pow(cap, 0.85));
      let y = topY + (rimY - topY) * Math.pow(cap, 0.7);
      const w = cap * cap;
      rr *= 1 + 0.16 * fbm2(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3 - seed, seed, 2) * w;
      y += 0.17 * fbm2(Math.sin(a) * 1.6 + seed * 0.7, Math.cos(a) * 1.6, seed + 5, 2) * w;
      const i = (r * radial + c) * 3;
      positions[i] = Math.cos(a) * rr;
      positions[i + 1] = y;
      positions[i + 2] = Math.sin(a) * rr;
    }
  }
  const indices = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < radial; c++) {
      const a = r * radial + c;
      const b = r * radial + ((c + 1) % radial);
      const d = (r + 1) * radial + c;
      const e = (r + 1) * radial + ((c + 1) % radial);
      indices.push(a, b, d, b, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const PINE_THEMES = {
  frost: { low: [0.20, 0.42, 0.46], mid: [0.46, 0.70, 0.72], top: [0.95, 0.98, 1.0] },
  storm: { low: [0.16, 0.26, 0.35], mid: [0.26, 0.42, 0.48], top: [0.50, 0.66, 0.70] },
};
const PINE_TIERS = [
  { radius: 1.42, topY: 2.80, rimY: 1.86 },
  { radius: 1.25, topY: 3.62, rimY: 2.78 },
  { radius: 1.06, topY: 4.42, rimY: 3.62 },
  { radius: 0.88, topY: 5.18, rimY: 4.46 },
  { radius: 0.70, topY: 5.88, rimY: 5.22 },
  { radius: 0.48, topY: 6.58, rimY: 5.92 },
];

/** Pine foliage: six stacked drooping tiers merged into one shaded geometry. */
function makePineGeo(theme, rng) {
  const pal = PINE_THEMES[theme];
  const parts = [];
  const n = PINE_TIERS.length;
  PINE_TIERS.forEach((tier, i) => {
    const t = i / (n - 1);
    const base = t < 0.5
      ? pal.low.map((v, k) => v + (pal.mid[k] - v) * (t / 0.5))
      : pal.mid.map((v, k) => v + (pal.top[k] - v) * ((t - 0.5) / 0.5));
    const g = makePineTier({ ...tier, radial: 12, rows: 5, seed: 31 + i * 13 });
    g.rotateY(rng() * TAU);
    // Inner/upper parts catch the sun; the drooping rim is darker.
    const p = g.attributes.position;
    const cols = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v);
      const cap = clamp((y - tier.rimY) / Math.max(0.01, tier.topY - tier.rimY), 0, 1);
      const k = 0.74 + 0.34 * cap + 0.08 * t;
      cols[v * 3] = Math.min(1.15, base[0] * k);
      cols[v * 3 + 1] = Math.min(1.15, base[1] * k);
      cols[v * 3 + 2] = Math.min(1.15, base[2] * k);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  });
  return mergeParts(parts);
}

// ---------- smooth rebuilt rock / ruin builders ----------
/** Displaced smooth boulder with a flattened base and baked top-light + moss AO. */
function makeBoulderGeo(seed, detail = 2) {
  const geo = smooth(new THREE.IcosahedronGeometry(1, detail));
  displace(geo, (x, y, z) => {
    const n1 = fbm2(x * 1.25 + seed * 1.3, z * 1.25 - seed, seed, 3);
    const n2 = fbm2(y * 1.9 + seed * 2.1, x * 1.9 + z * 1.1, seed + 9, 2);
    const k = 0.28 * n1 + 0.11 * n2;
    return [x * k, y * k * 0.8, z * k];
  });
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < -0.52) p.setY(i, -0.52 + (y + 0.52) * 0.22);
  }
  geo.scale(1, 0.84, 1);
  geo.computeVertexNormals();
  return shade(geo, (x, y, z, nx, ny, nz) => {
    const up = ny * 0.5 + 0.5;
    const k = 0.60 + 0.36 * up + 0.10 * clamp((y + 0.7) / 1.5, 0, 1) + 0.05 * fbm2(x * 2.6, z * 2.6 + y, seed + 3, 2);
    const moss = clamp((ny - 0.38) / 0.42, 0, 1) * 0.5;
    const r = k * (1 - moss * 0.30);
    const g = k * (1 + moss * 0.10);
    const b = k * (1 - moss * 0.42);
    return [r, g, b];
  });
}

const stoneShade = (geo, height, seed) => shade(geo, (x, y, z, nx, ny, nz) => {
  const k = 0.68 + 0.16 * clamp(y / height, 0, 1) + 0.16 * (ny * 0.5 + 0.5)
    + 0.05 * fbm2(x * 1.7 + seed, z * 1.7 + y, seed, 2);
  return [k, k * 0.99, k * 0.955];
});

/**
 * Smooth fluted ruin column (lathe profile with plinth, entasis shaft, capital).
 * `broken: true` cuts the shaft at a jagged weathered top.
 */
function makeColumnGeo({ broken = false, seed = 1 } = {}) {
  const cut = broken ? 2.25 + (seed % 3) * 0.32 : 4.4;
  const profile = [
    [0.66, 0.0], [0.66, 0.2], [0.57, 0.3], [0.54, 0.46],
    [0.47, 0.58], [0.45, 1.5], [0.42, 2.6], [0.40, 3.4], [0.385, 4.0],
    [0.47, 4.1], [0.57, 4.22], [0.60, 4.4],
  ];
  const pts = [];
  for (const [r, y] of profile) {
    if (y <= cut) pts.push(new THREE.Vector2(r, y));
  }
  if (broken) {
    const last = pts[pts.length - 1];
    if (last.y < cut - 0.05) pts.push(new THREE.Vector2(last.x - 0.01, cut));
  }
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.deleteAttribute('uv');
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const rr = Math.hypot(x, z);
    if (rr > 0.3 && y > 0.62 && y < cut - 0.2) {
      // Fluting: eight soft lobes carved into the shaft.
      const ang = Math.atan2(z, x);
      const k = 1 + 0.045 * Math.cos(ang * 8);
      p.setX(i, x * k);
      p.setZ(i, z * k);
    }
    if (broken && y >= cut - 0.02 && rr > 0.2) {
      const ang = Math.atan2(z, x);
      p.setY(i, y + 0.42 * fbm2(Math.cos(ang) * 1.8 + seed, Math.sin(ang) * 1.8, seed, 2) - 0.16);
    }
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return stoneShade(geo, broken ? cut + 0.4 : 4.4, seed);
}

/** Beveled ruin cap / fallen block. */
function makeCapGeo() {
  const geo = new RoundedBoxGeometry(1.4, 0.34, 1.4, 2, 0.07);
  geo.translate(0, 0.17, 0);
  geo.deleteAttribute('uv');
  return stoneShade(geo, 0.34, 5);
}

const _crystalMats = new Map();
/** Smooth glossy crystal material with a strong element-neutral fresnel emissive rim. */
function makeCrystalMat(hex, roughness, metalness, emissiveIntensity) {
  const key = `${hex}:${roughness}:${metalness}:${emissiveIntensity}`;
  if (_crystalMats.has(key)) return _crystalMats.get(key);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness, metalness, emissive: new THREE.Color(hex), emissiveIntensity,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      vec3 awVd = normalize( vViewPosition );
      float awFres = pow( 1.0 - clamp( dot( awVd, normal ), 0.0, 1.0 ), 2.3 );
      totalEmissiveRadiance += vec3( 0.78, 0.90, 1.0 ) * awFres * 0.75;`,
    );
  };
  mat.customProgramCacheKey = () => 'aw-crystal-fresnel';
  _crystalMats.set(key, mat);
  return mat;
}

/** Seamless glowing magma-crack tile for lava planes (animated by scrolling map offset). */
function makeLavaTexture() {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const m = periodicFbm(3, 4, 7001, u, v, 4);
      const hot = periodicFbm(8, 8, 7002, u, v, 3);
      const vein = clamp((m - 0.46) / 0.2, 0, 1);
      const core = clamp((hot - 0.42) / 0.3, 0, 1);
      const a = Math.min(1, vein * (0.5 + 0.6 * core));
      const r = Math.min(1, 0.95 * vein);
      const g = Math.min(1, (0.28 + 0.6 * core) * vein);
      const b = Math.min(1, (0.04 + 0.3 * core * core) * vein);
      const i = (y * size + x) * 4;
      data[i] = Math.round(r * 255);
      data[i + 1] = Math.round(g * 255);
      data[i + 2] = Math.round(b * 255);
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Painted reed stalks (white-ish so instance colour tints them). */
function makeReedTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 128);
  const stalks = [[10, 0.8, 0.3], [20, 1.0, -0.2], [30, 0.86, 0.18], [40, 1.04, -0.3], [50, 0.9, 0.26], [56, 0.74, -0.14]];
  for (const [sx, k, bend] of stalks) {
    const tipX = sx + bend * 34;
    const tipY = 128 - 116 * k;
    const grad = g.createLinearGradient(0, 128, 0, tipY);
    grad.addColorStop(0, 'rgb(150,170,132)');
    grad.addColorStop(0.5, 'rgb(214,232,190)');
    grad.addColorStop(1, 'rgb(246,252,226)');
    g.strokeStyle = grad;
    g.lineWidth = 3.4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(sx, 130);
    g.quadraticCurveTo(sx + bend * 8, 70, tipX, tipY);
    g.stroke();
    if (k > 0.84) {
      // Cattail seed head near the tip.
      g.strokeStyle = 'rgb(150,112,84)';
      g.lineWidth = 6.5;
      g.beginPath();
      g.moveTo(tipX - bend * 3, tipY + 16);
      g.lineTo(tipX - bend * 1.5, tipY + 36);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Dead tree: gnarled leaning trunk plus three kinked limbs merged into one geometry. */
function makeDeadGeo(rng) {
  const trunk = shadeBark(taperedTrunk({ height: 3.5, rBottom: 0.42, rTop: 0.09, radial: 8, rings: 7, flare: 0.55, bend: 0.28 }), 3.5);
  const parts = [trunk];
  const limbs = [
    { y: 1.75, tilt: 0.95, yaw: 0.4, len: 1.7 },
    { y: 2.35, tilt: -1.0, yaw: 2.1, len: 1.55 },
    { y: 2.9, tilt: 0.62, yaw: 4.0, len: 1.35 },
  ];
  for (const l of limbs) {
    const g = taperedTrunk({ height: l.len, rBottom: 0.11, rTop: 0.025, radial: 6, rings: 4, flare: 0.1, bend: 0.34 });
    shadeBark(g, l.len);
    g.rotateZ(l.tilt);
    g.rotateY(l.yaw + rng() * 0.3);
    g.translate(0.05, l.y, 0);
    parts.push(g);
  }
  return mergeParts(parts);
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
    const specs = { heartfield: [48, '#4f9a3c', '#5fae45'], mirrormere: [28, '#3f8f5a', '#57a86c'], ruinhollow: [18, '#6f8a48', '#88a055'], stormreach: [8, '#5d7f6e', '#729888'], frostspine: [0], cindercrag: [0] }[reg.id];
    for (const pt of scatterInRegion(reg.id, specs[0], { maxSlope: 0.36 })) {
      const scale = 0.85 + rng() * 0.6;
      broad.push({ pt, scale, leaf: specs[1 + Math.floor(rng() * 2)], bark: tint('#72573d', rng, 0.15), ry: rng() * TAU, pal });
    }
  }
  const trunkItems = [];
  const canopyItems = [];
  const branchItems = [];
  for (const t of broad) {
    const trunkH = 2.6 * t.scale;
    trunkItems.push({ x: t.pt.x, y: t.pt.y - 0.15, z: t.pt.z, sx: t.scale, sy: t.scale, sz: t.scale, ry: t.ry, color: t.bark });
    const cs = t.scale * (0.95 + rng() * 0.25);
    canopyItems.push({ x: t.pt.x, y: t.pt.y + trunkH + 0.5 * t.scale, z: t.pt.z, sx: cs * 1.12, sy: cs * 0.95, sz: cs * 1.12, ry: t.ry, color: tint(t.leaf, rng, 0.1) });
    // Three real limbs under the canopy: tilted around Z, then yawed outward.
    const baseY = t.pt.y + trunkH - 0.8 * t.scale;
    const limbs = [-1, 1, 2];
    for (const side of limbs) {
      const yaw = t.ry + side * (0.95 + (rng() - 0.5) * 0.5) + (side === 2 ? Math.PI : 0);
      const tilt = side === 2 ? 0.62 : 0.84 + (rng() - 0.5) * 0.22;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, tilt, 'YXZ'));
      branchItems.push({ x: t.pt.x, y: baseY, z: t.pt.z, sx: t.scale, sy: t.scale * (0.8 + rng() * 0.3), sz: t.scale, q, color: t.bark });
    }
    colliders.push({ x: t.pt.x, z: t.pt.z, r: 0.5 * t.scale });
  }

  // ---------- Pines (Frostspine, Stormreach) ----------
  const pines = [];
  for (const reg of REGIONS) {
    const count = { frostspine: 46, stormreach: 22 }[reg.id] || 0;
    if (!count) continue;
    const theme = reg.id === 'frostspine' ? 'frost' : 'storm';
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.5, minRadius: 9 })) {
      pines.push({ pt, theme, scale: 0.72 + rng() * 0.55, ry: rng() * TAU });
    }
  }
  const pineTrunkItems = pines.map((p) => ({ x: p.pt.x, y: p.pt.y - 0.15, z: p.pt.z, sx: p.scale, sy: p.scale * 1.05, sz: p.scale, ry: p.ry, color: tint('#6e5642', rng, 0.12) }));
  const gray = (k) => `rgb(${Math.round(255 * k)},${Math.round(255 * k)},${Math.round(255 * k)})`;
  const pineItemsByTheme = { frost: [], storm: [] };
  for (const p of pines) {
    const k = 0.9 + rng() * 0.2;
    pineItemsByTheme[p.theme].push({ x: p.pt.x, y: p.pt.y, z: p.pt.z, sx: p.scale, sy: p.scale, sz: p.scale, ry: p.ry, color: gray(k) });
  }
  for (const p of pines) colliders.push({ x: p.pt.x, z: p.pt.z, r: 0.42 * p.scale });

  // ---------- Dead trees (Cinder Crag, Stormreach) ----------
  const dead = [];
  for (const reg of REGIONS) {
    const count = { cindercrag: 30, stormreach: 12 }[reg.id] || 0;
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.5 })) dead.push({ pt, scale: 0.8 + rng() * 0.7, ry: rng() * TAU, lean: (rng() - 0.5) * 0.22 });
  }
  const deadItems = dead.map((d) => ({ x: d.pt.x, y: d.pt.y - 0.1, z: d.pt.z, sx: d.scale, sy: d.scale, sz: d.scale, ry: d.ry, rz: d.lean, color: tint('#74574a', rng, 0.18) }));
  for (const d of dead) colliders.push({ x: d.pt.x, z: d.pt.z, r: 0.38 * d.scale });

  // ---------- Rocks: 106 base boulders + 119 satellites = 225 across three instanced batches;
  // pebbles add 128 base + 57 chips = 185 in one lighter batch (410 rocks/pebbles in total) ----------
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
  // Three smooth boulder variants in separate instanced batches; small satellite rocks and
  // pebbles share one lighter pebble variant so the triangle budget stays lean.
  const boulderItems = [[], [], []];
  rocks.forEach((r, i) => {
    const vi = i % 3;
    boulderItems[vi].push({ x: r.pt.x, y: r.pt.y + r.scale * 0.2, z: r.pt.z, sx: r.scale * 1.1, sy: r.scale * r.sy, sz: r.scale * 1.05, rx: r.rx, rz: r.rz, ry: r.ry, color: r.color });
    if (r.scale > 0.8) {
      const extra = 1 + Math.floor(rng() * 2);
      for (let k = 0; k < extra; k++) {
        const a = rng() * TAU;
        const d = r.scale * (0.85 + rng() * 0.45);
        const x = r.pt.x + Math.cos(a) * d;
        const z = r.pt.z + Math.sin(a) * d;
        if (waterDepthAt(x, z) > 0.05) continue;
        const ss = r.scale * (0.3 + rng() * 0.24);
        const reg = REGION_BY_ID[regionAt(x, z)];
        boulderItems[(vi + 1 + k) % 3].push({
          x, y: heightAt(x, z) + ss * 0.16, z,
          sx: ss * (0.9 + rng() * 0.4), sy: ss * (0.62 + rng() * 0.4), sz: ss * (0.9 + rng() * 0.4),
          rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5, ry: rng() * TAU,
          color: rgbFrom(reg.palette.rock, 0.82 + rng() * 0.4),
        });
      }
    }
  });
  const pebbleItems = [];
  for (const reg of REGIONS) {
    const count = { heartfield: 22, mirrormere: 26, frostspine: 24, cindercrag: 22, stormreach: 18, ruinhollow: 16 }[reg.id] || 0;
    for (const pt of scatterInRegion(reg.id, count, { maxSlope: 0.6 })) {
      const s = 0.1 + rng() * 0.2;
      pebbleItems.push({ x: pt.x, y: pt.y + s * 0.16, z: pt.z, sx: s * (0.9 + rng() * 0.5), sy: s * (0.6 + rng() * 0.4), sz: s * (0.9 + rng() * 0.5), rx: (rng() - 0.5) * 0.7, rz: (rng() - 0.5) * 0.7, ry: rng() * TAU, color: rgbFrom(reg.palette.rock, 0.84 + rng() * 0.4) });
      // A second, smaller chip beside some pebbles.
      if (rng() < 0.55) {
        const off = s * (1.1 + rng() * 0.5);
        const ang = rng() * TAU;
        const x = pt.x + Math.cos(ang) * off;
        const z = pt.z + Math.sin(ang) * off;
        if (waterDepthAt(x, z) <= 0.04 && slopeAt(x, z) <= 0.6) {
          const s2 = s * (0.55 + rng() * 0.3);
          pebbleItems.push({ x, y: heightAt(x, z) + s2 * 0.15, z, sx: s2, sy: s2 * 0.8, sz: s2, rx: (rng() - 0.5) * 0.7, rz: (rng() - 0.5) * 0.7, ry: rng() * TAU, color: rgbFrom(reg.palette.rock, 0.84 + rng() * 0.4) });
        }
      }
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
  const brokenPillarItems = [];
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
        const h = 0.85 + rng() * 0.3;
        const y = heightAt(x, z) - 0.25;
        if (broken) {
          brokenPillarItems.push({ x, y: y + 0.1, z, sx: 0.9, sy: 0.82 + rng() * 0.24, sz: 0.9, ry: a, color: tint('#aaa28c', rng, 0.1) });
        } else {
          pillarItems.push({ x, y, z, sx: 0.9, sy: h, sz: 0.9, ry: a, color: tint('#b6ad95', rng, 0.1) });
          capItems.push({ x, y: y + 4.4 * h, z, sx: 0.95, sy: 1, sz: 0.95, ry: a, color: tint('#c9c0a6', rng, 0.08) });
        }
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
  const barkMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }), 'bark');
  const leafMat = injectSurfaceDetail(
    applyWind(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, vertexColors: true, side: THREE.DoubleSide }),
      // Canopy geometry spans local y -1.1..1.9; 2.4 lets its crown reach ~63% of the 0.3 sway (pines
      // extend to y 6.6 and reach full amplitude, as before).
      { key: 'aw-leaf-wind', strength: 0.3, speed: 1.1, heightRef: 2.4 },
    ),
    'leaf',
  );
  const rockMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }), 'rock');
  const stoneMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, vertexColors: true }), 'stone');
  const crystalMats = {
    frost: makeCrystalMat('#3ab4ea', 0.22, 0.06, 0.62),
    volt: makeCrystalMat('#8a52ee', 0.22, 0.06, 0.66),
    ember: makeCrystalMat('#ec6422', 0.26, 0.06, 0.74),
    stone: makeCrystalMat('#d8a03a', 0.24, 0.1, 0.6),
  };

  const trunkGeo = shadeBark(taperedTrunk({ height: 3.0, rBottom: 0.34, rTop: 0.19, radial: 10, rings: 6, flare: 0.7 }), 3.0);
  const branchGeo = makeLimbGeo();
  const canopyGeo = makeCanopyGeo(rng);
  const pineTrunkGeo = shadeBark(taperedTrunk({ height: 2.6, rBottom: 0.25, rTop: 0.11, radial: 8, rings: 5, flare: 0.5, bend: 0.03 }), 2.6);
  const pineGeos = { frost: makePineGeo('frost', rng), storm: makePineGeo('storm', rng) };
  const deadGeo = makeDeadGeo(rng);
  const boulderGeos = [makeBoulderGeo(3), makeBoulderGeo(17), makeBoulderGeo(41)];
  const pebbleGeo = makeBoulderGeo(73, 1);
  const octaGeo = smooth(new THREE.OctahedronGeometry(0.5, 1)).scale(1, 2.4, 1).translate(0, 1.05, 0);
  const shardGeo = smooth(new THREE.OctahedronGeometry(0.44, 1)).scale(0.85, 3.1, 0.85).translate(0, 1.25, 0);
  const lavaGeo = new THREE.PlaneGeometry(3.6, 0.62).rotateX(-Math.PI / 2);
  const lavaTex = makeLavaTexture();
  const lavaMat = new THREE.MeshBasicMaterial({ map: lavaTex, transparent: true, opacity: 0.96, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
  const reedGeo = starPlanes(0.52, 1.25, 3);
  const reedMat = applyUpNormals(applyWind(
    new THREE.MeshStandardMaterial({ map: makeReedTexture(), alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, color: 0xffffff }),
    { key: 'aw-reed-wind', strength: 0.14, speed: 1.4, heightRef: 1.25 },
  ));
  const pillarGeo = makeColumnGeo({ broken: false });
  const brokenPillarGeo = makeColumnGeo({ broken: true, seed: 3 });
  const capGeo = makeCapGeo();

  const add = (m) => { scene.add(m); return m; };

  if (trunkItems.length) add(makeInstanced(trunkGeo, barkMat, trunkItems));
  if (branchItems.length) add(makeInstanced(branchGeo, barkMat, branchItems));
  if (canopyItems.length) add(makeInstanced(canopyGeo, leafMat, canopyItems));
  if (pineTrunkItems.length) {
    add(makeInstanced(pineTrunkGeo, barkMat, pineTrunkItems));
    for (const theme of ['frost', 'storm']) {
      if (pineItemsByTheme[theme].length) add(makeInstanced(pineGeos[theme], leafMat, pineItemsByTheme[theme]));
    }
  }
  if (deadItems.length) add(makeInstanced(deadGeo, barkMat, deadItems));
  for (let i = 0; i < 3; i++) {
    if (boulderItems[i].length) add(makeInstanced(boulderGeos[i], rockMat, boulderItems[i]));
  }
  if (pebbleItems.length) add(makeInstanced(pebbleGeo, rockMat, pebbleItems));
  for (const g of crystalGroups) {
    if (!g.items.length) continue;
    add(makeInstanced(g.def.geo === 'shard' ? shardGeo : octaGeo, crystalMats[g.def.mat], g.items, { receiveShadow: false }));
  }
  if (lavaItems.length) add(makeInstanced(lavaGeo, lavaMat, lavaItems, { castShadow: false }));
  if (reedItems.length) add(makeInstanced(reedGeo, reedMat, reedItems, { castShadow: false }));
  if (pillarItems.length) add(makeInstanced(pillarGeo, stoneMat, pillarItems));
  if (brokenPillarItems.length) add(makeInstanced(brokenPillarGeo, stoneMat, brokenPillarItems));
  if (capItems.length) add(makeInstanced(capGeo, stoneMat, capItems));
  const archMat = injectSurfaceDetail(new THREE.MeshStandardMaterial({ color: '#c6bca2', roughness: 0.88 }), 'stone');
  const archGeo = new THREE.TorusGeometry(2.5, 0.42, 10, 28, Math.PI);
  for (const a of archGroups) {
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.position.set(a.x, a.y + 4.35, a.z);
    arch.rotation.y = a.ry;
    arch.castShadow = true;
    arch.receiveShadow = true;
    scene.add(arch);
  }

  // ---------- Flowers: three painted variants, one instanced star-card batch each ----------
  {
    const variants = ['round', 'daisy', 'bell'];
    const flowerGeos = variants.map(() => {
      const g = starPlanes(0.62, 0.62, 2);
      const nrm = g.attributes.normal;
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      return g;
    });
    const flowerMats = variants.map((kind, i) => applyUpNormals(applyWind(
      new THREE.MeshStandardMaterial({
        map: makeFlowerTexture(kind), alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.92, metalness: 0, color: 0xffffff,
      }),
      { key: `aw-flower-wind-${i}`, strength: 0.075, speed: 1.55 + i * 0.12, heightRef: 0.62 },
    )));
    const flowerItems = [[], [], []];
    const florets = {
      heartfield: [170, ['#fff3d6', '#ffe08a', '#ffb9c9', '#ffffff', '#ffd6e4']],
      mirrormere: [80, ['#f4f7ff', '#bfe6ff', '#ffffff', '#d8ecff']],
      ruinhollow: [70, ['#ffe6a8', '#fff0d0', '#f6d089']],
      stormreach: [70, ['#d9c8ff', '#ffffff', '#c3b2ff']],
    };
    for (const [regionId, [count, colors]] of Object.entries(florets)) {
      for (const pt of scatterInRegion(regionId, count, { maxSlope: 0.3, minRadius: 4, radiusScale: 0.9 })) {
        const s = 0.72 + rng() * 0.72;
        const vi = Math.floor(rng() * variants.length);
        flowerItems[vi].push({
          x: pt.x, y: pt.y - 0.02, z: pt.z, sx: s, sy: s, sz: s, ry: rng() * TAU,
          color: tint(colors[Math.floor(rng() * colors.length)], rng, 0.08),
        });
      }
    }
    flowerItems.forEach((items, i) => {
      if (items.length) add(makeInstanced(flowerGeos[i], flowerMats[i], items, { castShadow: false }));
    });
  }

  // ---------- Grass: alpha-card star tufts that follow the player and sway in the wind ----------
  const GRASS_COUNT = resolveTouchMode() ? 2400 : 4500;
  const grassGeo = starPlanes(0.72, 0.78, 3);
  const grassMat = applyUpNormals(applyWind(
    new THREE.MeshStandardMaterial({
      map: makeBladeTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, metalness: 0, color: 0xffffff,
    }),
    { key: 'aw-grass-wind', strength: 0.17, speed: 1.9, heightRef: 0.78 },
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
      // Patchiness: clumps of slightly lighter / darker grass break the uniform carpet,
      // and a small warm/cool hue drift keeps neighbouring tufts from matching exactly.
      const patch = 0.84 + 0.28 * (Math.sin(x * 0.21 + z * 0.13) * 0.5 + 0.5);
      const k = (0.82 + grassRng() * 0.46) * patch;
      const warm = 0.93 + grassRng() * 0.16;
      const cool = 1.09 - (warm - 0.93) * 0.9;
      grassColor.setRGB(Math.min(1, pal[0] * k * 1.28 * warm), Math.min(1, pal[1] * k * 1.30), Math.min(1, pal[2] * k * 1.06 * cool));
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
    lavaTex.offset.set(time * 0.11, time * 0.035);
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
