// Sky dome, sun, clouds, fog and lighting. Region moods lerp smoothly.
import * as THREE from 'three';
import { REGION_BY_ID } from '../data/regions.js';
import { resolveTouchMode } from './touchMath.js';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // keep the dome at the far plane
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 topColor;
uniform vec3 midColor;
uniform vec3 horizonColor;
uniform vec3 sunColor;
uniform vec3 sunDir;
uniform float uDetail;
varying vec3 vDir;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float wisp(vec2 p) { return vnoise(p) * 0.62 + vnoise(p * 2.13 + 7.3) * 0.38; }

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float h = clamp(y, 0.0, 1.0);

  // Three-stop gradient: warm horizon -> mid sky -> zenith.
  vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.34, h));
  col = mix(col, topColor, smoothstep(0.2, 0.94, h));

  // Horizon haze band hugging the skyline.
  float haze = exp(-abs(y) * 11.0);
  col = mix(col, horizonColor * 1.04 + vec3(0.025, 0.018, 0.006), haze * 0.5);

  // Subtle high-altitude cirrus streaks (full quality only).
  if (uDetail > 0.5 && y > 0.02) {
    vec2 cp = d.xz / (y + 0.22);
    cp = vec2(cp.x * 0.55 + 0.6, cp.y * 1.9 - 0.3);
    float c1 = wisp(cp * vec2(0.9, 1.4) + vec2(1.7, 0.4));
    float c2 = wisp(cp * vec2(2.1, 3.1) + vec2(4.1, 2.2));
    float streak = smoothstep(0.5, 0.86, c1) * smoothstep(0.4, 0.8, c2);
    float mask = smoothstep(0.03, 0.22, y) * (1.0 - smoothstep(0.62, 0.95, y));
    col = mix(col, vec3(1.0, 0.97, 0.93), streak * mask * 0.2);
  }

  // Sun: tight core disc, warm halo and a wide soft scattering glow.
  float s = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 40.0) * 0.35 + pow(s, 6.0) * 0.12);

  // Below the horizon fade into a soft haze so the dome meets the fog colour.
  col = mix(horizonColor * 0.94, col, smoothstep(-0.10, 0.01, y));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Painted cumulus sheet: 1024x512, soft sunlit puffs, warm rim top-left, lavender shadowed bases. */
function makeCloudTexture() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const rnd = (() => { let s = 1337; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const puff = (x, y, r, stops) => {
    const grad = g.createRadialGradient(x - r * 0.18, y - r * 0.22, r * 0.05, x, y, r);
    for (const [o, col] of stops) grad.addColorStop(o, col);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  const clusters = 6;
  for (let k = 0; k < clusters; k++) {
    const cx = 95 + (k + 0.5) * ((W - 190) / clusters) + (rnd() - 0.5) * 40;
    const cy = 255 + (rnd() - 0.5) * 56;
    const cw = 72 + rnd() * 54;
    const baseY = cy + 34 + rnd() * 14;
    // Lavender shadowed base layer, shifted down and to the right.
    for (let i = 0; i < 10; i++) {
      const u = (i / 9) * 2 - 1;
      const dome = Math.max(0, 1 - u * u);
      const x = cx + u * cw * 0.92 + (rnd() - 0.5) * 24;
      const y = baseY - dome * 22 + (rnd() - 0.5) * 10;
      const r = 38 + dome * 28 + rnd() * 20;
      puff(x + 10, y + 16, r, [
        [0, 'rgba(158,152,210,0.34)'],
        [0.55, 'rgba(170,166,220,0.2)'],
        [1, 'rgba(182,182,228,0)'],
      ]);
    }
    // Sunlit body puffs billowing up into a dome.
    const puffs = 18 + Math.floor(rnd() * 8);
    for (let i = 0; i < puffs; i++) {
      const u = (i / (puffs - 1)) * 2 - 1;
      const dome = Math.max(0, 1 - u * u);
      const x = cx + u * cw + (rnd() - 0.5) * 32;
      const y = baseY - 22 - dome * (40 + rnd() * 54) + (rnd() - 0.5) * 20;
      const r = 36 + dome * 42 + rnd() * 24;
      puff(x, y, r, [
        [0, 'rgba(255,255,255,0.52)'],
        [0.52, 'rgba(246,249,255,0.27)'],
        [1, 'rgba(240,246,255,0)'],
      ]);
    }
    // Warm sunlit rim on the upper-left faces.
    const rimN = 9 + Math.floor(rnd() * 5);
    for (let i = 0; i < rimN; i++) {
      const u = -0.85 + (i / (rimN - 1)) * 1.4;
      const dome = Math.max(0, 1 - u * u);
      const x = cx + u * cw * 0.86 + (rnd() - 0.5) * 20;
      const y = baseY - 40 - dome * (50 + rnd() * 28);
      const r = 20 + dome * 26 + rnd() * 14;
      puff(x, y, r, [
        [0, 'rgba(255,245,226,0.5)'],
        [0.55, 'rgba(255,238,216,0.22)'],
        [1, 'rgba(255,236,210,0)'],
      ]);
    }
    // Flattened lavender underside so each cluster rests on the cloud deck.
    const base = g.createLinearGradient(0, baseY - 4, 0, baseY + 54);
    base.addColorStop(0, 'rgba(188,184,232,0)');
    base.addColorStop(0.45, 'rgba(148,142,202,0.3)');
    base.addColorStop(1, 'rgba(168,168,220,0)');
    g.fillStyle = base;
    g.beginPath();
    g.ellipse(cx, baseY + 18, cw * 1.05, 34, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createSky(scene, renderer) {
  const sunDir = new THREE.Vector3(0.42, 0.72, 0.55).normalize();

  const skyUniforms = {
    topColor: { value: new THREE.Color('#1f63c8') },
    midColor: { value: new THREE.Color('#8fa6e2') },
    horizonColor: { value: new THREE.Color('#ffe3c2') },
    sunColor: { value: new THREE.Color('#fff2d8') },
    sunDir: { value: sunDir.clone() },
    uDetail: { value: resolveTouchMode() ? 0 : 1 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyUniforms,
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), skyMat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x4d5a3a, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 190;
  sun.shadow.camera.left = -38;
  sun.shadow.camera.right = 38;
  sun.shadow.camera.top = 38;
  sun.shadow.camera.bottom = -38;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(0xa9c4ff, 0.42);
  fill.position.set(-30, 22, -24);
  scene.add(fill);

  scene.fog = new THREE.Fog(0xbcd9ea, 70, 400);

  // Drifting cloud deck: 18 painted billboards in two altitude layers, one instanced draw call.
  const cloudTex = makeCloudTexture();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex, transparent: true, opacity: 0.86, depthWrite: false, fog: false, toneMapped: false,
  });
  const cloudGeo = new THREE.PlaneGeometry(150, 75);
  const clouds = [];
  let seed = 91;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 18; i++) {
    const high = i >= 9;
    clouds.push({
      x: (rnd() - 0.5) * 760, z: (rnd() - 0.5) * 760,
      y: high ? 130 + rnd() * 25 : 95 + rnd() * 22,
      s: high ? 1.25 + rnd() * 0.65 : 0.85 + rnd() * 0.55,
      rz: rnd() * Math.PI * 2,
    });
  }
  const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, clouds.length);
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = -5;
  cloudMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(cloudMesh);
  const cloudM = new THREE.Matrix4();
  const cloudQ = new THREE.Quaternion();
  const cloudE = new THREE.Euler();
  const cloudP = new THREE.Vector3();
  const cloudS = new THREE.Vector3();
  function writeClouds() {
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      cloudE.set(-Math.PI / 2, 0, c.rz);
      cloudQ.setFromEuler(cloudE);
      cloudP.set(c.x, c.y, c.z);
      cloudS.set(c.s, c.s, c.s);
      cloudM.compose(cloudP, cloudQ, cloudS);
      cloudMesh.setMatrixAt(i, cloudM);
    }
    cloudMesh.instanceMatrix.needsUpdate = true;
  }
  writeClouds();

  const target = {
    top: new THREE.Color(), horizon: new THREE.Color(), fog: new THREE.Color(),
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), sun: new THREE.Color(0xfff0d8),
  };
  const cur = {
    top: new THREE.Color(), horizon: new THREE.Color(), fog: new THREE.Color(),
    hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), sun: new THREE.Color(0xfff0d8),
  };
  let moodLerp = 1;

  function applyMood() {
    skyUniforms.topColor.value.copy(cur.top);
    skyUniforms.horizonColor.value.copy(cur.horizon);
    skyUniforms.midColor.value.copy(cur.horizon).lerp(cur.top, 0.52);
    scene.fog.color.copy(cur.fog);
    hemi.color.copy(cur.hemiSky);
    hemi.groundColor.copy(cur.hemiGround);
    sun.color.copy(cur.sun);
  }

  function setMood(regionId, immediate = false) {
    const r = REGION_BY_ID[regionId] || REGION_BY_ID.heartfield;
    target.top.set(r.sky.top);
    target.horizon.set(r.sky.horizon);
    target.fog.set(r.palette.fog);
    target.hemiSky.set(r.sky.horizon).lerp(new THREE.Color(r.sky.top), 0.35);
    target.hemiGround.set('#4d5a3a').lerp(new THREE.Color(r.palette.grass), 0.55);
    if (regionId === 'cindercrag') { target.sun.set('#ffd9b8'); target.hemiGround.set('#5a3a30'); }
    else if (regionId === 'frostspine') { target.sun.set('#eaf3ff'); }
    else if (regionId === 'stormreach') { target.sun.set('#e6dcff'); }
    else { target.sun.set('#fff0d8'); }
    if (immediate) {
      cur.top.copy(target.top); cur.horizon.copy(target.horizon); cur.fog.copy(target.fog);
      cur.hemiSky.copy(target.hemiSky); cur.hemiGround.copy(target.hemiGround); cur.sun.copy(target.sun);
      applyMood();
      moodLerp = 1;
    } else {
      moodLerp = 0;
    }
  }
  setMood('heartfield', true);

  function update(dt, playerPos, time = 0) {
    if (moodLerp < 1) {
      moodLerp = Math.min(1, moodLerp + dt / 2.5);
      const k = moodLerp * moodLerp * (3 - 2 * moodLerp);
      cur.top.lerp(target.top, k * 0.25 + 0.02);
      cur.horizon.lerp(target.horizon, k * 0.25 + 0.02);
      cur.fog.lerp(target.fog, k * 0.25 + 0.02);
      cur.hemiSky.lerp(target.hemiSky, k * 0.25 + 0.02);
      cur.hemiGround.lerp(target.hemiGround, k * 0.25 + 0.02);
      cur.sun.lerp(target.sun, k * 0.25 + 0.02);
      applyMood();
    }
    // Sky dome + sun follow the player so the horizon never gets closer.
    dome.position.set(playerPos.x, playerPos.y - 10, playerPos.z);
    sun.target.position.set(playerPos.x, playerPos.y, playerPos.z);
    sun.position.set(playerPos.x + sunDir.x * 70, playerPos.y + sunDir.y * 70, playerPos.z + sunDir.z * 70);
    sun.target.updateMatrixWorld();
    for (const c of clouds) {
      c.x += dt * 1.6;
      if (c.x > 420) c.x = -420;
    }
    writeClouds();
  }

  return { update, setMood, sun, hemi, sunDir, dome, clouds, uniforms: skyUniforms };
}
