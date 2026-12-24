// Stylized lake surface for Mirrormere: fresnel tint, animated ripples,
// sparkles, and foam where the water meets the shore.
import * as THREE from 'three';
import { LAKE, WATER_LEVEL } from '../data/regions.js';
import { waterDepthAt } from './terrain.js';

const VERT = /* glsl */ `
uniform float uTime;
attribute float aDepth;
varying vec2 vXZ;
varying float vDepth;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += sin(wp.x * 0.25 + uTime * 1.3) * 0.035 + cos(wp.z * 0.21 + uTime * 1.1) * 0.035;
  vXZ = wp.xz;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uHorizon;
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

void main() {
  vec2 p = vXZ;
  vec2 w1 = vec2(uTime * 0.22, uTime * 0.15);
  vec2 w2 = vec2(uTime * 0.31, uTime * 0.11);
  float n1 = noise(p * 0.075 + w1);
  float n2 = noise(p * 0.19 - w2);
  float n = n1 * 0.62 + n2 * 0.38;
  float depthT = clamp(vDepth / 4.2, 0.0, 1.0);

  // Perturbed surface normal from the two swell layers: gives reflections and glitter something to bend on.
  float ex = 0.45;
  float nx = noise((p + vec2(ex, 0.0)) * 0.075 + w1) - n1;
  float nz = noise((p + vec2(0.0, ex)) * 0.075 + w1) - n1;
  float mx = noise((p + vec2(ex, 0.0)) * 0.19 - w2) - n2;
  float mz = noise((p + vec2(0.0, ex)) * 0.19 - w2) - n2;
  vec3 N = normalize(vec3(-(nx * 3.2 + mx * 2.6), 1.0, -(nz * 3.2 + mz * 2.6)));

  vec3 V = normalize(cameraPosition - vec3(p.x, 0.0, p.y));
  vec3 R = reflect(-V, N);
  vec3 L = normalize(uSunDir);

  // Reflected sky gradient: horizon at grazing angles, zenith when looking down into the lake.
  vec3 skyRef = mix(uHorizon, uZenith, smoothstep(0.02, 0.72, R.y));
  float fresnel = pow(1.0 - clamp(dot(V, N), 0.0, 1.0), 2.6);
  vec3 base = mix(uShallow, uDeep, depthT);
  vec3 col = mix(base, skyRef, clamp(0.10 + fresnel * 0.6 + n * 0.05, 0.0, 0.74));

  // Sun glitter: a broad path under the sun plus sparse sharp glints that twinkle with the noise.
  float sd = max(dot(R, L), 0.0);
  float path = pow(sd, 24.0) * 0.6;
  float glint = smoothstep(0.58, 0.92, noise(p * 0.85 + vec2(uTime * 0.9, -uTime * 0.6))) * pow(sd, 10.0);
  col += vec3(1.0, 0.94, 0.8) * (path + glint * 1.3);

  // Caustic-like sparkles.
  float sp = noise(p * 0.34 + vec2(uTime * 0.5, -uTime * 0.37));
  float sparkle = smoothstep(0.78, 0.95, sp) * (0.4 + 0.6 * n2);
  col += vec3(1.0, 0.95, 0.82) * sparkle * 0.42;

  // Soft ripple bands.
  float ripple = smoothstep(0.55, 0.8, sin(p.x * 0.35 + n * 5.0 + uTime * 1.4) * 0.5 + 0.5) * 0.05;
  col += ripple;

  // Shore foam: bands that pulse with the waterline.
  float edge = 1.0 - smoothstep(0.0, 0.14, vDepth);
  float band = 1.0 - smoothstep(0.0, 0.75, vDepth);
  float wave = 0.5 + 0.5 * sin(vDepth * 22.0 - uTime * 2.1 + n * 5.0);
  float foam = clamp(edge * 0.9 + band * smoothstep(0.45, 0.8, wave) * 0.8, 0.0, 1.0);
  col = mix(col, uFoam, foam);

  float alpha = mix(0.72, 0.93, depthT);
  alpha = max(alpha, foam * 0.95);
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
    uShallow: { value: new THREE.Color('#58c6d8') },
    uDeep: { value: new THREE.Color('#1b5fa6') },
    uFoam: { value: new THREE.Color('#ffffff') },
    uHorizon: { value: new THREE.Color('#cfe6f5') },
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
      if (r.sunDir) uniforms.uSunDir.value.copy(r.sunDir.value);
    }
  }

  return { mesh, update, uniforms, center: { x: LAKE.x, z: LAKE.z }, radius: size * 0.5 };
}
