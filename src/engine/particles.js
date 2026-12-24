// Pooled, additive VFX: sprite bursts/trails, expanding rings, attack slashes,
// beams and light pillars. Everything is pre-allocated; update() allocates nothing.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createParticles(scene) {
  const glowTex = makeGlowTexture();
  const v = new THREE.Vector3();

  // ---------- Sprite pool ----------
  const SPRITES = 260;
  const spritePool = [];
  for (let i = 0; i < SPRITES; i++) {
    const mat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.frustumCulled = false;
    scene.add(sprite);
    spritePool.push({ sprite, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1, gravity: 0, drag: 0, grow: 0, fadeIn: 0 });
  }
  let spriteCursor = 0;
  function takeSprite() {
    for (let i = 0; i < SPRITES; i++) {
      const p = spritePool[(spriteCursor + i) % SPRITES];
      if (!p.active) {
        spriteCursor = (spriteCursor + i + 1) % SPRITES;
        return p;
      }
    }
    const p = spritePool[spriteCursor];
    spriteCursor = (spriteCursor + 1) % SPRITES;
    return p;
  }

  function emit(pos, color, opts = {}) {
    const p = takeSprite();
    const { size = 0.4, life = 0.5, vel = null, gravity = 0, drag = 0.0, grow = 1.6, fadeIn = 0 } = opts;
    p.active = true;
    p.sprite.visible = true;
    p.sprite.position.set(pos.x, pos.y, pos.z);
    p.sprite.material.color.set(color);
    p.sprite.material.opacity = fadeIn > 0 ? 0 : 1;
    p.sprite.scale.setScalar(size);
    p.life = life;
    p.maxLife = life;
    p.size = size;
    p.gravity = gravity;
    p.drag = drag;
    p.grow = grow;
    p.fadeIn = fadeIn;
    if (vel) p.vel.copy(vel);
    else p.vel.set(0, 0, 0);
    return p;
  }

  function burst(pos, { color = '#ffffff', count = 14, speed = 6, size = 0.38, life = 0.5, gravity = 8, up = 0.35, drag = 1.6, grow = 1.5 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.3) * 1.5;
      const sp = speed * (0.4 + Math.random() * 0.8);
      v.set(Math.cos(a) * Math.cos(el) * sp, (Math.sin(el) + up) * sp, Math.sin(a) * Math.cos(el) * sp);
      emit(pos, color, { size: size * (0.6 + Math.random() * 0.8), life: life * (0.65 + Math.random() * 0.6), vel: v, gravity, drag, grow });
    }
  }

  function trail(pos, color, size = 0.3, life = 0.28, drift = 0.3) {
    v.set((Math.random() - 0.5) * drift, (Math.random() - 0.2) * drift, (Math.random() - 0.5) * drift);
    emit(pos, color, { size, life, vel: v, gravity: 0, drag: 2.2, grow: 0.4, fadeIn: 0.01 });
  }

  // ---------- Ring pool ----------
  const RINGS = 16;
  const ringGeo = new THREE.RingGeometry(0.8, 1.0, 40).rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < RINGS; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
    rings.push({ mesh, active: false, life: 0, maxLife: 0.45, radius: 3, from: 0.2 });
  }
  let ringCursor = 0;
  function ring(pos, { color = '#ffffff', radius = 3, life = 0.45, y = 0.1, from = 0.25, flat = true, thickness = 1, opacity = 0.95 } = {}) {
    const r = rings[ringCursor];
    ringCursor = (ringCursor + 1) % RINGS;
    r.active = true;
    r.mesh.visible = true;
    r.mesh.position.set(pos.x, pos.y + y, pos.z);
    r.mesh.rotation.set(flat ? 0 : Math.PI / 2, 0, 0);
    r.mesh.material.color.set(color);
    r.mesh.material.opacity = opacity;
    r.baseOpacity = opacity;
    r.life = life;
    r.maxLife = life;
    r.radius = radius;
    r.from = from;
    r.thick = thickness;
  }

  // ---------- Slash pool ----------
  const SLASHES = 8;
  const slashGeo = new THREE.RingGeometry(0.42, 1.0, 24, 1, -1, 2).rotateX(-Math.PI / 2);
  const slashes = [];
  for (let i = 0; i < SLASHES; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(slashGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    scene.add(mesh);
    slashes.push({ mesh, active: false, life: 0, maxLife: 0.2, range: 2.8, baseRot: 0 });
  }
  let slashCursor = 0;
  function slash(pos, yaw, { color = '#ffffff', range = 2.8, arc = 1.8, life = 0.2, y = 0.85, tilt = 0 } = {}) {
    const s = slashes[slashCursor];
    slashCursor = (slashCursor + 1) % SLASHES;
    s.active = true;
    s.mesh.visible = true;
    s.mesh.position.set(pos.x, pos.y + y, pos.z);
    s.mesh.material.color.set(color);
    s.mesh.material.opacity = 0.9;
    s.life = life;
    s.maxLife = life;
    s.range = range;
    s.arc = arc;
    s.baseRot = yaw + Math.PI / 2;
    s.mesh.rotation.set(tilt, s.baseRot, 0);
    s.mesh.scale.setScalar(range * 0.55);
  }

  // ---------- Beam pool ----------
  const BEAMS = 8;
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  const beams = [];
  for (let i = 0; i < BEAMS; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(beamGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    beams.push({ mesh, active: false, life: 0, maxLife: 0.2, width: 0.1 });
  }
  let beamCursor = 0;
  function beam(from, to, { color = '#ffffff', width = 0.1, life = 0.2 } = {}) {
    const b = beams[beamCursor];
    beamCursor = (beamCursor + 1) % BEAMS;
    const dir = v.set(to.x - from.x, to.y - from.y, to.z - from.z);
    const len = dir.length() || 0.01;
    b.active = true;
    b.mesh.visible = true;
    b.mesh.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    b.mesh.quaternion.setFromUnitVectors(UP, dir.multiplyScalar(1 / len));
    b.mesh.scale.set(width, len, width);
    b.mesh.material.color.set(color);
    b.mesh.material.opacity = 0.95;
    b.life = life;
    b.maxLife = life;
    b.width = width;
  }

  // ---------- Pillar pool (light columns for beacons) ----------
  const PILLARS = 8;
  const pillarGeo = new THREE.CylinderGeometry(1, 1.35, 1, 14, 1, true).translate(0, 0.5, 0);
  const pillars = [];
  for (let i = 0; i < PILLARS; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(pillarGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    pillars.push({ mesh, active: false, life: 0, maxLife: 2.5, height: 30, radius: 1.3 });
  }
  let pillarCursor = 0;
  function pillar(pos, { color = '#ffffff', height = 34, life = 2.8, radius = 1.4, y = 0 } = {}) {
    const p = pillars[pillarCursor];
    pillarCursor = (pillarCursor + 1) % PILLARS;
    p.active = true;
    p.mesh.visible = true;
    p.mesh.position.set(pos.x, pos.y + y, pos.z);
    p.mesh.material.color.set(color);
    p.mesh.material.opacity = 0.85;
    p.life = life;
    p.maxLife = life;
    p.height = height;
    p.radius = radius;
    p.mesh.scale.set(radius * 0.4, height, radius * 0.4);
  }

  function update(dt, camera) {
    if (dt <= 0) return;
    for (const p of spritePool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const k = p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      if (p.drag > 0) p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.sprite.position.addScaledVector(p.vel, dt);
      const sizeK = p.grow === 0.4 ? k : 1 + (1 - k) * p.grow;
      p.sprite.scale.setScalar(p.size * Math.max(0.05, sizeK));
      p.sprite.material.opacity = p.fadeIn > 0 && p.maxLife - p.life < p.fadeIn ? 0.6 * ((p.maxLife - p.life) / p.fadeIn) : Math.min(1, k * 1.8);
    }
    for (const r of rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) { r.active = false; r.mesh.visible = false; continue; }
      const t = 1 - r.life / r.maxLife;
      const e = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(r.from + (r.radius - r.from) * e);
      r.mesh.material.opacity = (r.baseOpacity ?? 0.95) * (1 - t) * (1 - t);
    }
    for (const s of slashes) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) { s.active = false; s.mesh.visible = false; continue; }
      const t = 1 - s.life / s.maxLife;
      s.mesh.scale.setScalar(s.range * (0.55 + 0.5 * t));
      s.mesh.rotation.y = s.baseRot + (t - 0.5) * 0.5;
      s.mesh.material.opacity = 0.9 * (1 - t);
    }
    for (const b of beams) {
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) { b.active = false; b.mesh.visible = false; continue; }
      const t = b.life / b.maxLife;
      b.mesh.material.opacity = 0.95 * t;
      b.mesh.scale.x = b.width * (0.6 + 0.6 * t);
      b.mesh.scale.z = b.width * (0.6 + 0.6 * t);
    }
    for (const p of pillars) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; p.mesh.visible = false; continue; }
      const t = 1 - p.life / p.maxLife;
      const grow = Math.min(1, t * 6);
      const fade = p.life < 0.8 ? p.life / 0.8 : 1;
      p.mesh.scale.set(p.radius * (0.35 + 0.65 * grow), p.height, p.radius * (0.35 + 0.65 * grow));
      p.mesh.material.opacity = 0.62 * Math.max(0, fade) * (0.75 + 0.25 * Math.sin(p.life * 6));
    }
  }

  function clear() {
    for (const p of spritePool) { p.active = false; p.sprite.visible = false; }
    for (const r of rings) { r.active = false; r.mesh.visible = false; }
    for (const s of slashes) { s.active = false; s.mesh.visible = false; }
    for (const b of beams) { b.active = false; b.mesh.visible = false; }
    for (const p of pillars) { p.active = false; p.mesh.visible = false; }
  }

  return { burst, trail, ring, slash, beam, pillar, emit, update, clear, glowTex };
}
