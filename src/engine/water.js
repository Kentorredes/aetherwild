// Stylized lake surface for Mirrormere: scrolling generated wave normals, depth absorption
// (turquoise shallows -> azure -> deep blue), fresnel sky reflection, a sun glitter path,
// and noisy shoreline foam where the water meets the shore.
import * as THREE from 'three';
import { LAKE, WATER_LEVEL } from '../data/regions.js';
import { waterDepthAt } from './terrain.js';
import { getSurface } from './textures.js';

const VERT = /* glsl */ `
uniform float uTime;
attribute float aDepth;
varying vec2 vXZ;
varying float vDepth;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Gentle swell: stronger than before so the surface reads alive from the shore.
  wp.y += sin(wp.x * 0.25 + uTime * 1.3) * 0.05 + cos(wp.z * 0.21 + uTime * 1.1) * 0.05;
  vXZ = wp.xz;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uWave;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uZenith;
uniform vec3 uSunDir;
varying vec2 vXZ;
varying float vDepth;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Wave height from three scrolling samples of the generated wave tile: two broad swells
// crossing each other plus a fine wind chop.
float waveHeight(vec2 p, float t) {
  float h = texture2D(uWave, p * 0.050 + vec2(t * 0.016, t * 0.010)).r * 0.55;
  h += texture2D(uWave, p * 0.105 + vec2(-t * 0.022, t * 0.018)).r * 0.30;
  h += texture2D(uWave, p * 0.290 + vec2(t * 0.040, -t * 0.034)).r * 0.15;
  return h;
}

void main() {
  vec2 p = vXZ;
  float depth = max(vDepth, 0.0);
  float depthT = clamp(depth / 6.0, 0.0, 1.0);
  float depthS = smoothstep(0.0, 6.0, depth);

  // Surface normal from finite differences of the scrolling wave height.
  float e = 0.22;
  float h0 = waveHeight(p, uTime);
  float hx = waveHeight(p + vec2(e, 0.0), uTime);
  float hz = waveHeight(p + vec2(0.0, e), uTime);
  vec3 N = normalize(vec3(-(hx - h0) / e * 1.9, 1.0, -(hz - h0) / e * 1.9));

  vec3 V = normalize(cameraPosition - vec3(p.x, 0.0, p.y));
  vec3 R = reflect(-V, N);
  vec3 L = normalize(uSunDir);

  // Fresnel sky reflection: horizon haze at grazing angles through the mid sky to the zenith.
  vec3 skyRef = mix(uHorizon, uMid, smoothstep(0.0, 0.4, R.y));
  skyRef = mix(skyRef, uZenith, smoothstep(0.3, 0.9, R.y));
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = clamp(0.05 + pow(1.0 - ndv, 3.0) * 0.85, 0.0, 0.9);

  // Depth absorption: clear turquoise shallows -> azure -> deep blue.
  vec3 base = mix(uShallow, uDeep, depthS);
  // Sunlit crests glow from within (cheap subsurface scattering read).
  float crest = smoothstep(0.5, 0.72, h0);
  base += vec3(0.06, 0.24, 0.22) * crest * 0.4;
  vec3 col = mix(base, skyRef, fresnel);

  // Sun glitter: a tight specular path plus sparse glints twinkling across the ripples.
  float sd = max(dot(R, L), 0.0);
  float spec = pow(sd, 90.0) * 1.5;
  float glintNoise = noise(p * 1.45 + vec2(uTime * 0.85, -uTime * 0.62));
  float glint = smoothstep(0.64, 0.92, glintNoise) * pow(sd, 16.0) * 1.7;
  col += vec3(1.0, 0.95, 0.82) * (spec + glint);

  // Shoreline foam: soft lapping band with noisy froth and a thin bright waterline.
  float frothN = noise(p * 0.8 + vec2(uTime * 0.24, -uTime * 0.19)) * 0.6
               + noise(p * 2.05 - vec2(uTime * 0.3, uTime * 0.17)) * 0.4;
  float edge = 1.0 - smoothstep(0.0, 0.24 + frothN * 0.14, depth);
  float bandWave = 0.5 + 0.5 * sin(depth * 8.5 - uTime * 1.9 + frothN * 5.5);
  float band = (1.0 - smoothstep(0.35, 1.3, depth)) * smoothstep(0.4, 0.82, bandWave);
  float froth = smoothstep(0.42, 0.8, frothN);
  float foam = clamp(edge * (0.55 + 0.45 * froth) + band * (0.3 + 0.55 * froth), 0.0, 1.0) * 0.94;
  col = mix(col, uFoam, foam);

  float alpha = mix(0.78, 0.95, depthT);
  alpha = max(alpha, foam);
  gl_FragColor = vec4(col, alpha);
}`;

export function createWater(scene) {
  const size = (LAKE.radius + LAKE.shore + 12) * 2;
  const segs = 72;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const depths = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + LAKE.x;
    const wz = pos.getZ(i) + LAKE.z;
    depths[i] = waterDepthAt(wx, wz);
  }
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

  const uniforms = {
    uTime: { value: 0 },
    uWave: { value: getSurface('wave') },
    uShallow: { value: new THREE.Color('#5fd6d2') },
    uDeep: { value: new THREE.Color('#0f4c9c') },
    uFoam: { value: new THREE.Color('#f4fbff') },
    uHorizon: { value: new THREE.Color('#cfe6f5') },
    uMid: { value: new THREE.Color('#7fb6e4') },
    uZenith: { value: new THREE.Color('#2f6fc4') },
    uSunDir: { value: new THREE.Vector3(0.42, 0.72, 0.55).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(LAKE.x, WATER_LEVEL, LAKE.z);
  mesh.renderOrder = 2;
  mesh.name = 'lake';
  scene.add(mesh);

  function update(t, sky) {
    uniforms.uTime.value = t;
    if (sky) {
      const r = sky.uniforms;
      uniforms.uHorizon.value.copy(r.horizonColor.value);
      uniforms.uZenith.value.copy(r.topColor.value);
      if (r.midColor) uniforms.uMid.value.copy(r.midColor.value);
      else uniforms.uMid.value.copy(r.horizonColor.value).lerp(r.topColor.value, 0.55);
      if (r.sunDir) uniforms.uSunDir.value.copy(r.sunDir.value);
    }
  }

  return { mesh, update, uniforms, center: { x: LAKE.x, z: LAKE.z }, radius: size * 0.5 };
}
