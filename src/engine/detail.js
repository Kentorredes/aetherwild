// Procedural painted-surface layer. One seamless RGBA noise tile (periodic value-noise fbm,
// 128x128) sampled in world space: planar XZ for the terrain, triplanar for props. Materials
// opt in with injectSurfaceDetail(); it wraps any existing onBeforeCompile (e.g. wind sway),
// adds no draw calls and no per-material textures.
import * as THREE from 'three';
import { mulberry32, clamp } from './math.js';

const TEX_SIZE = 128;
let _tex = null;

function buildTile() {
  const size = TEX_SIZE;
  const data = new Uint8Array(size * size * 4);
  const lattices = new Map();
  function lattice(period, seed) {
    const key = period * 1000 + seed;
    let l = lattices.get(key);
    if (!l) {
      const rng = mulberry32(seed * 7919 + period);
      l = new Float32Array(period * period);
      for (let i = 0; i < l.length; i++) l[i] = rng();
      lattices.set(key, l);
    }
    return l;
  }
  function sample(period, seed, u, v) {
    const l = lattice(period, seed);
    const x = u * period;
    const y = v * period;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y0 = ((yi % period) + period) % period;
    const y1 = (y0 + 1) % period;
    const a = l[y0 * period + x0];
    const b = l[y0 * period + x1];
    const c = l[y1 * period + x0];
    const d = l[y1 * period + x1];
    const top = a + (b - a) * sx;
    return top + (c + (d - c) * sx - top) * sy;
  }
  function fbm(u, v, period, octaves, seed, contrast) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let p = period;
    for (let o = 0; o < octaves; o++) {
      sum += sample(p, seed + o * 13, u, v) * amp;
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return clamp(0.5 + ((sum / norm) - 0.5) * contrast, 0, 1);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 4;
      data[i] = Math.round(fbm(u, v, 4, 4, 11, 1.6) * 255); // R macro drift
      data[i + 1] = Math.round(fbm(u, v, 8, 3, 29, 1.7) * 255); // G mid mottle / streaks
      data[i + 2] = Math.round(fbm(u, v, 32, 2, 47, 1.5) * 255); // B fine grain
      data[i + 3] = Math.round(fbm(u, v, 6, 3, 61, 1.7) * 255); // A uncorrelated mid
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getDetailTexture() {
  if (!_tex) _tex = buildTile();
  return _tex;
}

const VERT_DECL = 'varying vec3 vAwWorld;\nvarying vec3 vAwWorldNormal;\n';
const FRAG_DECL = 'uniform sampler2D uAwDetail;\nvarying vec3 vAwWorld;\nvarying vec3 vAwWorldNormal;\n';

const TRIPLANAR = `
  vec3 awN = normalize( vAwWorldNormal );
  vec3 awW = pow( abs( awN ), vec3( 4.0 ) );
  awW /= ( awW.x + awW.y + awW.z );
  vec3 awP = vAwWorld;
`;

// Each mode multiplies diffuseColor and sets awRough (roughness offset, clamped later).
const MODES = {
  terrain: `
  vec2 awQ = vAwWorld.xz;
  float awMacro = texture2D( uAwDetail, awQ * 0.011 ).r;
  float awMid = texture2D( uAwDetail, awQ * 0.043 ).g;
  float awFine = texture2D( uAwDetail, awQ * 0.17 ).b;
  float awPatch = texture2D( uAwDetail, awQ * 0.071 ).a;
  float awK = 0.84 + 0.18 * awMacro + 0.16 * ( awMid - 0.5 ) + 0.13 * ( awFine - 0.5 ) + 0.09 * ( awPatch - 0.5 );
  diffuseColor.rgb *= vec3( awK * ( 0.985 + 0.06 * awPatch ), awK, awK * ( 1.0 - 0.05 * awPatch ) );
  awRough = 0.07 * ( awMid - 0.5 ) + 0.06 * ( awFine - 0.5 );
  `,
  bark: `
  ${TRIPLANAR}
  float awSx = texture2D( uAwDetail, vec2( awP.z * 0.9, awP.y * 0.16 ) ).g;
  float awSz = texture2D( uAwDetail, vec2( awP.x * 0.9, awP.y * 0.16 ) ).g;
  float awSy = texture2D( uAwDetail, awP.xz * 0.8 ).g;
  float awBark = awSx * awW.x + awSz * awW.z + awSy * awW.y;
  float awGrain = texture2D( uAwDetail, awP.xz * 1.6 + awP.y * 0.55 ).b;
  diffuseColor.rgb *= 0.74 + 0.52 * awBark + 0.10 * ( awGrain - 0.5 );
  awRough = 0.08 * ( awBark - 0.5 );
  `,
  leaf: `
  ${TRIPLANAR}
  float awLx = texture2D( uAwDetail, awP.zy * 0.23 ).g;
  float awLy = texture2D( uAwDetail, awP.xz * 0.23 ).g;
  float awLz = texture2D( uAwDetail, awP.xy * 0.23 ).g;
  float awLeaf = awLx * awW.x + awLy * awW.y + awLz * awW.z;
  float awFine = texture2D( uAwDetail, awP.xz * 0.9 + awP.y * 0.37 ).b;
  float awK = 0.80 + 0.40 * awLeaf + 0.12 * ( awFine - 0.5 );
  diffuseColor.rgb *= vec3( awK * 0.98, awK, awK * 0.94 );
  awRough = 0.06 * ( awLeaf - 0.5 );
  `,
  rock: `
  ${TRIPLANAR}
  float awSx = texture2D( uAwDetail, vec2( awP.z * 0.21, awP.y * 0.72 ) ).g;
  float awSz = texture2D( uAwDetail, vec2( awP.x * 0.21, awP.y * 0.72 ) ).g;
  float awSy = texture2D( uAwDetail, awP.xz * 0.27 ).g;
  float awStrata = awSx * awW.x + awSz * awW.z + awSy * awW.y;
  float awSpeck = texture2D( uAwDetail, awP.xz * 1.1 + awP.y * 0.9 ).b;
  diffuseColor.rgb *= 0.80 + 0.40 * awStrata + 0.14 * ( awSpeck - 0.5 );
  awRough = 0.08 * ( awSpeck - 0.5 );
  `,
  ruin: `
  ${TRIPLANAR}
  float awSx = texture2D( uAwDetail, vec2( awP.z * 0.5, awP.y * 0.12 ) ).a;
  float awSz = texture2D( uAwDetail, vec2( awP.x * 0.5, awP.y * 0.12 ) ).a;
  float awSy = texture2D( uAwDetail, awP.xz * 0.45 ).a;
  float awStreak = awSx * awW.x + awSz * awW.z + awSy * awW.y;
  float awFine = texture2D( uAwDetail, awP.xz * 1.4 + awP.y * 0.8 ).b;
  diffuseColor.rgb *= 0.82 + 0.34 * awStreak + 0.12 * ( awFine - 0.5 );
  awRough = 0.06 * ( awStreak - 0.5 );
  `,
};

function applyDetail(shader, mode, tex) {
  shader.uniforms.uAwDetail = { value: tex };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
    .replace('#include <project_vertex>', `
    vec4 awWp = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      awWp = instanceMatrix * awWp;
    #endif
    awWp = modelMatrix * awWp;
    vAwWorld = awWp.xyz;
    vec3 awWn = objectNormal;
    #ifdef USE_INSTANCING
      awWn = mat3( instanceMatrix ) * awWn;
    #endif
    vAwWorldNormal = normalize( mat3( modelMatrix ) * awWn );
    #include <project_vertex>`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\nfloat awRough = 0.0;\n${MODES[mode]}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp( roughnessFactor + awRough, 0.0, 1.0 );');
}

/** Adds world-space surface detail to a MeshStandardMaterial (mode: terrain|bark|leaf|rock|ruin).
 *  Composes with an existing onBeforeCompile and keeps a distinct program cache key per mode. */
export function injectSurfaceDetail(material, mode) {
  if (!MODES[mode]) throw new Error(`unknown detail mode: ${mode}`);
  const tex = getDetailTexture();
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = function onBeforeCompile(shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    applyDetail(shader, mode, tex);
  };
  material.customProgramCacheKey = function customProgramCacheKey() {
    return `${prevKey.call(this)}|aw-detail-${mode}`;
  };
  material.needsUpdate = true;
  return material;
}
