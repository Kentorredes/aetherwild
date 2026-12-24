// Sky dome, sun, clouds, fog and lighting. Region moods lerp smoothly.
import * as THREE from 'three';
import { REGION_BY_ID } from '../data/regions.js';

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
uniform vec3 horizonColor;
uniform vec3 sunColor;
uniform vec3 sunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y * 1.55 + 0.03, 0.0, 1.0);
  vec3 col = mix(horizonColor, topColor, pow(h, 0.5));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * (pow(s, 220.0) * 2.4 + pow(s, 10.0) * 0.22);
  // below the horizon fade into a soft haze
  col = mix(horizonColor * 0.92, col, smoothstep(-0.12, 0.02, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

function makeCloudTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 256);
  const rnd = (() => { let s = 1337; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  // Cumulus clusters: a wide flat base of soft puffs, billowing tops, and a warm-lit underside.
  const clusters = 7;
  for (let k = 0; k < clusters; k++) {
    const cx = 60 + rnd() * 392;
    const cy = 128 + (rnd() - 0.5) * 44;
    const cw = 46 + rnd() * 58;
    const puffs = 12 + Math.floor(rnd() * 8);
    for (let i = 0; i < puffs; i++) {
      const u = (i / (puffs - 1)) * 2 - 1;
      const x = cx + u * cw + (rnd() - 0.5) * 18;
      const dome = Math.max(0, 1 - u * u);
      const y = cy - dome * (14 + rnd() * 26) + (rnd() - 0.5) * 12;
      const r = 14 + dome * 22 + rnd() * 16;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.42)');
      grad.addColorStop(0.5, 'rgba(250,252,255,0.2)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Flattened base so the cluster reads as resting on a cloud deck.
    const base = g.createLinearGradient(0, cy - 6, 0, cy + 30);
    base.addColorStop(0, 'rgba(255,255,255,0)');
    base.addColorStop(0.45, 'rgba(214,226,242,0.16)');
    base.addColorStop(1, 'rgba(214,226,242,0)');
    g.fillStyle = base;
    g.fillRect(cx - cw - 30, cy - 6, cw * 2 + 60, 36);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSky(scene, renderer) {
  const sunDir = new THREE.Vector3(0.42, 0.72, 0.55).normalize();

  const skyUniforms = {
    topColor: { value: new THREE.Color('#2f6fc4') },
    horizonColor: { value: new THREE.Color('#cfe6f5') },
    sunColor: { value: new THREE.Color('#fff2d0') },
    sunDir: { value: sunDir.clone() },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyUniforms,
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), skyMat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x4d5a3a, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 190;
  sun.shadow.camera.left = -46;
  sun.shadow.camera.right = 46;
  sun.shadow.camera.top = 46;
  sun.shadow.camera.bottom = -46;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(0xa9c4ff, 0.35);
  fill.position.set(-30, 22, -24);
  scene.add(fill);

  scene.fog = new THREE.Fog(0xbcd9ea, 80, 420);

  // Drifting cloud deck: all 11 sheets share one instanced draw call.
  const cloudTex = makeCloudTexture();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex, transparent: true, opacity: 0.8, depthWrite: false, fog: false, toneMapped: false,
  });
  const cloudGeo = new THREE.PlaneGeometry(130, 65);
  const clouds = [];
  let seed = 91;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 12; i++) {
    clouds.push({
      x: (rnd() - 0.5) * 700, y: 95 + rnd() * 55, z: (rnd() - 0.5) * 700,
      s: 0.8 + rnd() * 1.1, rz: rnd() * Math.PI * 2,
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
      if (c.x > 380) c.x = -380;
    }
    writeClouds();
  }

  return { update, setMood, sun, hemi, sunDir, dome, clouds, uniforms: skyUniforms };
}
