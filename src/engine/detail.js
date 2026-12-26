// Procedural surface-detail material engine. Wraps MeshStandardMaterials with generated surface
// sets from textures.js: samples height (R), roughness (G), pattern (B) and mask (A) in world /
// object space, modulates albedo and roughness, and perturbs the shading normal from the height
// gradient (triplanar for props, planar world-XZ for terrain). Composes with any existing
// onBeforeCompile (wind sway, up-facing normals) and adds no draw calls.
import { getSurface } from './textures.js';

const CANONICAL = { ruin: 'stone' };
const MODE_SURFACE = {
  terrain: 'grass',
  bark: 'bark',
  leaf: 'leaf',
  rock: 'rock',
  stone: 'stone',
  wood: 'wood',
  metal: 'metal',
};

const VERT_DECL_TERRAIN = `attribute vec4 aLayer;
attribute float aWet;
varying vec4 vAwLayer;
varying float vAwWet;
`;

const TERRAIN_BIND = `
    vAwLayer = aLayer;
    vAwWet = aWet;
`;

const VERT_DECL = `varying vec3 vAwWorld;
varying vec3 vAwWorldNormal;
varying vec3 vAwObjPos;
varying vec3 vAwObjNormal;
`;

const VERT_BODY = `
    vAwObjPos = transformed;
    vAwObjNormal = objectNormal;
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
    #include <project_vertex>`;

const FRAG_DECL = `uniform sampler2D uAwSurf;
varying vec3 vAwWorld;
varying vec3 vAwWorldNormal;
varying vec3 vAwObjPos;
varying vec3 vAwObjNormal;

vec3 awTriWeights( vec3 n ) {
  vec3 w = pow( abs( n ), vec3( 4.0 ) );
  return w / max( w.x + w.y + w.z, 1e-4 );
}
vec4 awTriSample( vec3 p, vec3 w ) {
  vec4 sx = texture2D( uAwSurf, p.zy );
  vec4 sy = texture2D( uAwSurf, p.xz );
  vec4 sz = texture2D( uAwSurf, p.xy );
  return sx * w.x + sy * w.y + sz * w.z;
}
vec3 awTriGrad( vec3 p, vec3 w, float eps ) {
  vec2 ux = p.zy;
  float hx = texture2D( uAwSurf, ux ).r;
  float hxz = texture2D( uAwSurf, ux + vec2( eps, 0.0 ) ).r - hx;
  float hxy = texture2D( uAwSurf, ux + vec2( 0.0, eps ) ).r - hx;
  vec2 uy = p.xz;
  float hy = texture2D( uAwSurf, uy ).r;
  float hyx = texture2D( uAwSurf, uy + vec2( eps, 0.0 ) ).r - hy;
  float hyz = texture2D( uAwSurf, uy + vec2( 0.0, eps ) ).r - hy;
  vec2 uz = p.xy;
  float hz = texture2D( uAwSurf, uz ).r;
  float hzx = texture2D( uAwSurf, uz + vec2( eps, 0.0 ) ).r - hz;
  float hzy = texture2D( uAwSurf, uz + vec2( 0.0, eps ) ).r - hz;
  return w.x * vec3( 0.0, hxy, hxz ) + w.y * vec3( hyx, 0.0, hyz ) + w.z * vec3( hzx, hzy, 0.0 );
}
vec3 awPlanarGrad( vec2 q, float eps ) {
  float h0 = texture2D( uAwSurf, q ).r;
  float hx = texture2D( uAwSurf, q + vec2( eps, 0.0 ) ).r;
  float hz = texture2D( uAwSurf, q + vec2( 0.0, eps ) ).r;
  return vec3( hx - h0, 0.0, hz - h0 );
}
`;

const FRAG_DECL_TERRAIN = `uniform sampler2D uAwRock;
uniform sampler2D uAwDirt;
uniform sampler2D uAwSnow;
uniform sampler2D uAwSand;
varying vec4 vAwLayer;
varying float vAwWet;
vec3 awTexGrad( sampler2D t, vec2 q, float eps ) {
  float h0 = texture2D( t, q ).r;
  float hx = texture2D( t, q + vec2( eps, 0.0 ) ).r;
  float hz = texture2D( t, q + vec2( 0.0, eps ) ).r;
  return vec3( hx - h0, 0.0, hz - h0 );
}
`;

const f = (v) => v.toFixed(4);

/** Mode body: runs after color_fragment with awN (world normal), awNw, awRough in scope. */
function triplanarBody(mode, { scale, strength, tint }) {
  const s = f(scale);
  switch (mode) {
    case 'bark':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 0.62 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.012 );
    float awFine = awTriSample( awP * 2.7 + vec3( 0.31, 0.17, 0.53 ), awW ).b;
    float awK = mix( 0.62, 1.22, awS.r ) * ( 0.92 + 0.16 * awFine );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( awK * ( 0.95 + 0.12 * awS.b ), awK, awK * ( 0.92 + 0.10 * awS.b ) ), ${f(tint)} );
    awRough += ( 0.5 - awS.r ) * 0.22;
    awNw = normalize( awN - awG * ${f(strength * 5.5)} );
  }`;
    case 'leaf':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 0.42 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.016 );
    float awFine = awTriSample( awP * 2.9 + vec3( 0.37, 0.11, 0.71 ), awW ).b;
    float awK = mix( 0.68, 1.25, awS.r ) * ( 0.92 + 0.16 * awFine );
    vec3 awCol = awK * mix( vec3( 0.93, 1.0, 0.90 ), vec3( 1.06, 1.08, 0.94 ), awS.a );
    diffuseColor.rgb *= mix( vec3( 1.0 ), awCol, ${f(tint)} );
    awRough += ( 0.5 - awS.r ) * 0.25;
    awNw = normalize( awN - awG * ${f(strength * 3.4)} );
  }`;
    case 'rock':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 0.36 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.014 );
    float awFine = awTriSample( awP * 3.1 + vec3( 0.13, 0.47, 0.29 ), awW ).b;
    float awK = mix( 0.66, 1.20, awS.r ) * ( 0.88 + 0.24 * awFine );
    awK *= 1.0 - 0.42 * awS.a;
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( awK, awK * 0.985, awK * 0.955 ), ${f(tint)} );
    awRough += ( 0.5 - awFine ) * 0.22;
    awNw = normalize( awN - awG * ${f(strength * 6.0)} );
  }`;
    case 'stone':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 0.34 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.013 );
    float awFine = awTriSample( awP * 3.3 + vec3( 0.41, 0.23, 0.59 ), awW ).b;
    float awK = mix( 0.72, 1.16, awS.r ) * ( 0.90 + 0.20 * awFine );
    awK *= 1.0 - 0.38 * smoothstep( 0.25, 0.75, awS.a ) * ( 1.0 - smoothstep( 0.62, 0.9, awS.a ) );
    vec3 awBase = diffuseColor.rgb * awK;
    float awMoss = smoothstep( 0.62, 0.88, awS.a ) * smoothstep( 0.15, 0.8, awN.y );
    vec3 awMossCol = awBase * vec3( 0.52, 0.78, 0.36 );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( awBase, awMossCol, awMoss * ${f(tint)} ), ${f(tint)} );
    awRough += ( 0.5 - awFine ) * 0.2;
    awNw = normalize( awN - awG * ${f(strength * 4.6)} );
  }`;
    case 'wood':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 1.05 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.018 );
    float awFine = awTriSample( awP * 2.7 + vec3( 0.19, 0.61, 0.43 ), awW ).b;
    float awK = mix( 0.74, 1.16, awS.r ) * ( 0.90 + 0.20 * awFine );
    awK *= 1.0 - 0.28 * smoothstep( 0.55, 0.92, awS.a );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( awK * 1.02, awK * 0.98, awK * 0.94 ), ${f(tint)} );
    awRough += ( 0.5 - awFine ) * 0.18;
    awNw = normalize( awN - awG * ${f(strength * 2.2)} );
  }`;
    case 'metal':
      return `
  {
    vec3 awW = awTriWeights( awN );
    vec3 awP = vAwWorld * ( ${s} * 1.5 );
    vec4 awS = awTriSample( awP, awW );
    vec3 awG = awTriGrad( awP, awW, 0.02 );
    float awK = 0.86 + 0.24 * awS.r + 0.14 * ( awS.b - 0.5 );
    awK *= 1.0 - 0.22 * smoothstep( 0.5, 0.9, awS.a );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( awK ), ${f(tint)} );
    awRough += ( awS.b - 0.5 ) * 0.22;
    awNw = normalize( awN - awG * ${f(strength * 0.8)} );
  }`;
    default:
      return '';
  }
}

/** Terrain body: planar world-XZ layers (grass, rock, soft dirt/sand, snow) blended by aLayer. */
function terrainBody({ scale, strength, tint }) {
  const s = f(scale);
  return `
  {
    vec2 awQ = vAwWorld.xz * ${s};
    vec4 awL = vAwLayer;
    // Grass: fine blade mottle with a sunlit yellow-green drift.
    vec4 awG1 = texture2D( uAwSurf, awQ * 0.36 );
    vec4 awG2 = texture2D( uAwSurf, awQ * 1.55 + vec2( 0.21, 0.47 ) );
    float awGk = 0.78 + 0.30 * awG1.r + 0.16 * ( awG2.b - 0.5 );
    vec3 awKg = vec3( awGk * ( 0.93 + 0.12 * awG1.b ), awGk * ( 0.97 + 0.06 * awG1.b ), awGk * ( 0.84 + 0.06 * awG2.r ) );
    // Rock: strata + cracks from the rock surface set.
    vec4 awR1 = texture2D( uAwRock, awQ * 0.22 );
    vec4 awR2 = texture2D( uAwRock, awQ * 0.86 + vec2( 0.31, 0.13 ) );
    float awRk = 0.70 + 0.36 * awR1.r + 0.22 * ( awR2.b - 0.5 );
    awRk *= 1.0 - 0.38 * awR1.a * ( 1.0 - awR2.r );
    vec3 awKr = vec3( awRk, awRk * 0.985, awRk * 0.965 );
    // Soft: gritty sand/soil blend.
    vec4 awD1 = texture2D( uAwDirt, awQ * 0.55 );
    vec4 awD2 = texture2D( uAwSand, awQ * 0.95 + vec2( 0.17, 0.61 ) );
    float awDk = 0.78 + 0.26 * awD1.r + 0.20 * ( awD2.b - 0.5 );
    vec3 awKd = vec3( awDk * ( 0.96 + 0.08 * awD1.b ), awDk * ( 0.95 + 0.06 * awD2.b ), awDk * 0.90 );
    // Snow: soft drifts with bright sparkle speckles.
    vec4 awS1 = texture2D( uAwSnow, awQ * 0.20 );
    vec4 awS2 = texture2D( uAwSnow, awQ * 0.95 + vec2( 0.13, 0.29 ) );
    float awSk = 0.86 + 0.20 * awS1.r + 0.10 * ( awS2.b - 0.5 );
    vec3 awKs = vec3( awSk, awSk, awSk * 1.02 ) + vec3( 0.32, 0.34, 0.38 ) * awS2.a;
    vec3 awMul = awKg * awL.x + awKr * awL.y + awKd * awL.z + awKs * awL.w;
    // Wet shoreline: darker and glossier.
    awMul *= 1.0 - 0.24 * vAwWet;
    diffuseColor.rgb *= mix( vec3( 1.0 ), awMul, ${f(tint)} );
    awRough += ( 0.5 - awG1.r ) * 0.18 * awL.x + ( 0.5 - awR2.b ) * 0.22 * awL.y - 0.38 * vAwWet;
    vec3 awGrad = awTexGrad( uAwSurf, awQ * 1.55, 0.013 ) * ( awL.x * 2.8 )
      + awTexGrad( uAwRock, awQ * 0.86, 0.011 ) * ( awL.y * 9.0 * ( 1.0 - 0.45 * vAwWet ) )
      + awTexGrad( uAwDirt, awQ * 0.95, 0.013 ) * ( awL.z * 3.2 )
      + awTexGrad( uAwSnow, awQ * 0.95, 0.013 ) * ( awL.w * 2.0 );
    awNw = normalize( awN - awGrad * ${f(strength)} );
  }`;
}

function buildMode(mode, opts) {
  if (mode === 'terrain') return terrainBody(opts);
  return triplanarBody(mode, opts);
}

const TERRAIN_SURFACES = ['grass', 'rock', 'dirt', 'snow', 'sand'];
const TERRAIN_UNIFORMS = ['uAwSurf', 'uAwRock', 'uAwDirt', 'uAwSnow', 'uAwSand'];

function applyDetail(shader, mode, body, surfName) {
  const isTerrain = mode === 'terrain';
  if (isTerrain) {
    TERRAIN_SURFACES.forEach((name, i) => {
      shader.uniforms[TERRAIN_UNIFORMS[i]] = { value: getSurface(name) };
    });
  } else {
    shader.uniforms.uAwSurf = { value: getSurface(surfName) };
  }
  const vertDecl = isTerrain ? VERT_DECL_TERRAIN + VERT_DECL : VERT_DECL;
  const vertBody = isTerrain ? TERRAIN_BIND + VERT_BODY : VERT_BODY;
  const fragDecl = isTerrain ? FRAG_DECL + FRAG_DECL_TERRAIN : FRAG_DECL;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${vertDecl}`)
    .replace('#include <project_vertex>', vertBody);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${fragDecl}`)
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>\nfloat awRough = 0.0;\nvec3 awN = normalize( vAwWorldNormal );\nvec3 awNw = awN;\n${body}`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
  #ifdef DOUBLE_SIDED
    awNw *= ( gl_FrontFacing ? 1.0 : -1.0 );
  #endif
  normal = normalize( ( viewMatrix * vec4( awNw, 0.0 ) ).xyz );`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor = clamp( roughnessFactor + awRough, 0.0, 1.0 );',
    );
}

/**
 * Adds procedural surface detail to a MeshStandardMaterial.
 * mode: 'terrain' | 'bark' | 'leaf' | 'rock' | 'stone' | 'wood' | 'metal' ('ruin' aliases 'stone').
 * opts: { scale = 1, strength = 1, tint = 1 }.
 * Composes with an existing onBeforeCompile and keeps a distinct program cache key per mode.
 */
export function injectSurfaceDetail(material, mode, opts = {}) {
  const canonical = CANONICAL[mode] || mode;
  if (!MODE_SURFACE[canonical]) throw new Error(`unknown detail mode: ${mode}`);
  const options = {
    scale: opts.scale ?? 1,
    strength: opts.strength ?? 1,
    tint: opts.tint ?? 1,
  };
  const body = buildMode(canonical, options);
  const surfName = MODE_SURFACE[canonical];
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = function onBeforeCompile(shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    applyDetail(shader, canonical, body, surfName);
  };
  material.customProgramCacheKey = function customProgramCacheKey() {
    return `${prevKey.call(this)}|aw-surf-${canonical}`;
  };
  material.needsUpdate = true;
  return material;
}
