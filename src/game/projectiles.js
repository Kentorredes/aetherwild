// Runtime projectiles (enemy + player), ground telegraphs and timed zones.
// Everything is pooled; update() allocates nothing per frame.
import * as THREE from 'three';
import { heightAt } from '../engine/terrain.js';
import { ELEMENTS } from '../data/elements.js';

const _aim = new THREE.Vector3();
const _flat = new THREE.Vector3();

export function createProjectiles(ctx) {
  const scene = ctx.scene;
  const root = new THREE.Group();
  root.name = 'projectiles';
  scene.add(root);

  // ---------- Projectile pool ----------
  const SHOTS = 40;
  const shots = [];
  for (let i = 0; i < SHOTS; i++) {
    const mat = new THREE.SpriteMaterial({ map: ctx.fx.glowTex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 1, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.frustumCulled = false;
    root.add(sprite);
    shots.push({
      sprite, active: false, owner: 'enemy', pos: new THREE.Vector3(), dir: new THREE.Vector3(), speed: 0,
      damage: 0, element: 'ember', radius: 0.5, color: '#ffffff', life: 0, trail: 0, trailT: 0,
      onHit: null, target: null, range: 0, travelled: 0, spin: 0,
    });
  }
  let shotCursor = 0;
  function takeShot() {
    for (let i = 0; i < SHOTS; i++) {
      const s = shots[(shotCursor + i) % SHOTS];
      if (!s.active) { shotCursor = (shotCursor + i + 1) % SHOTS; return s; }
    }
    return null;
  }
  function killShot(s, burst = true) {
    if (!s.active) return;
    s.active = false;
    s.sprite.visible = false;
    if (burst) ctx.fx.burst(s.pos, { color: s.color, count: 5, speed: 3, size: 0.3, life: 0.3, gravity: 2, up: 0.2 });
  }

  function spawnEnemyProjectile({ from, dir, speed = 12, damage, element = 'ember', radius = 0.55, color, life = 3.4 }) {
    const s = takeShot();
    if (!s) return null;
    const col = color || ELEMENTS[element]?.color || '#ffffff';
    s.active = true; s.owner = 'enemy';
    s.sprite.visible = true;
    s.sprite.material.color.set(col);
    s.sprite.scale.setScalar(radius * 2.6);
    s.pos.copy(from); s.dir.copy(dir).normalize();
    s.speed = speed; s.damage = damage; s.element = element; s.radius = radius; s.color = col;
    s.life = life; s.trail = 0.03; s.trailT = 0; s.onHit = null; s.target = null; s.range = 0; s.travelled = 0; s.spin = 0;
    s.sprite.position.copy(s.pos);
    return s;
  }

  function spawnPlayerProjectile({ from, dir, speed = 28, radius = 0.45, element = 'ember', color, onHit, target = null, range = 22, life = 2.2 }) {
    const s = takeShot();
    if (!s) return null;
    const col = color || ELEMENTS[element]?.color || '#ffffff';
    s.active = true; s.owner = 'player';
    s.sprite.visible = true;
    s.sprite.material.color.set(col);
    s.sprite.scale.setScalar(radius * 2.6);
    s.pos.copy(from); s.dir.copy(dir).normalize();
    s.speed = speed; s.damage = 0; s.element = element; s.radius = radius; s.color = col;
    s.life = life; s.trail = 0.022; s.trailT = 0; s.onHit = onHit; s.target = target; s.range = range; s.travelled = 0; s.spin = 0;
    s.sprite.position.copy(s.pos);
    return s;
  }

  // ---------- Telegraph pools ----------
  const T_CIRCLES = 14;
  const circleGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const rimGeo = new THREE.RingGeometry(0.9, 1.0, 48).rotateX(-Math.PI / 2);
  const circles = [];
  for (let i = 0; i < T_CIRCLES; i++) {
    const g = new THREE.Group();
    const fillMat = new THREE.MeshBasicMaterial({ color: 0xff5533, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xff7755, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const fill = new THREE.Mesh(circleGeo, fillMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = 0.02;
    g.add(fill); g.add(rim);
    g.visible = false; g.renderOrder = 4;
    root.add(g);
    circles.push({ group: g, fillMat, rimMat, active: false, pos: new THREE.Vector3(), radius: 3, duration: 0.8, elapsed: 0, onDone: null, follow: null, color: '#ff5533' });
  }
  let circleCursor = 0;

  function telegraphCircle({ pos, radius = 3, duration = 0.8, color = '#ff5533', onDone = null, follow = null }) {
    const c = circles[circleCursor];
    circleCursor = (circleCursor + 1) % T_CIRCLES;
    c.active = true; c.elapsed = 0; c.radius = radius; c.duration = duration; c.onDone = onDone; c.follow = follow; c.color = color;
    c.pos.set(pos.x, pos.y, pos.z);
    c.fillMat.color.set(color); c.rimMat.color.set(color);
    c.group.visible = true;
    c.group.position.copy(c.pos);
    c.group.scale.setScalar(radius * 0.15);
    return c;
  }

  const T_LINES = 8;
  const lineGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  const lines = [];
  for (let i = 0; i < T_LINES; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5533, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xff7755, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(lineGeo, mat);
    const edge = new THREE.Mesh(lineGeo, edgeMat);
    edge.scale.set(1, 1, 1.0);
    const g = new THREE.Group();
    g.add(mesh);
    // two thin side rails
    const railGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
    const rl = new THREE.Mesh(railGeo, edgeMat);
    const rr = new THREE.Mesh(railGeo, edgeMat);
    rl.position.x = -0.5; rr.position.x = 0.5;
    rl.scale.x = 0.04; rr.scale.x = 0.04;
    rl.position.y = 0.01; rr.position.y = 0.01;
    g.add(rl); g.add(rr);
    g.visible = false; g.renderOrder = 4;
    root.add(g);
    lines.push({ group: g, mat, edgeMat, active: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), length: 10, width: 2, duration: 0.7, elapsed: 0, onDone: null, color: '#ff5533' });
  }
  let lineCursor = 0;

  function telegraphLine({ pos, dir, length = 10, width = 2, duration = 0.7, color = '#ff5533', onDone = null }) {
    const l = lines[lineCursor];
    lineCursor = (lineCursor + 1) % T_LINES;
    l.active = true; l.elapsed = 0; l.length = length; l.width = width; l.duration = duration; l.onDone = onDone; l.color = color;
    l.pos.set(pos.x, heightAt(pos.x, pos.z) + 0.12, pos.z);
    l.dir.set(dir.x, 0, dir.z).normalize();
    l.mat.color.set(color); l.edgeMat.color.set(color);
    l.group.visible = true;
    l.group.position.copy(l.pos);
    l.group.rotation.set(0, Math.atan2(-l.dir.x, -l.dir.z), 0);
    l.group.scale.set(width, 1, length * 0.1);
    return l;
  }

  // ---------- Zones ----------
  const ZONES = 10;
  const zoneGeo = new THREE.RingGeometry(0.86, 1.0, 56).rotateX(-Math.PI / 2);
  const zoneFillGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  const zones = [];
  for (let i = 0; i < ZONES; i++) {
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const fillMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    const g = new THREE.Group();
    const ring = new THREE.Mesh(zoneGeo, ringMat);
    const fill = new THREE.Mesh(zoneFillGeo, fillMat);
    g.add(fill); g.add(ring);
    g.visible = false; g.renderOrder = 3;
    root.add(g);
    zones.push({ group: g, ring, fill, mat: ringMat, fillMat, active: false, pos: new THREE.Vector3(), radius: 4, remaining: 0, duration: 1, tickEvery: 0.5, tickTimer: 0, onTick: null, color: '#ffffff', age: 0 });
  }
  let zoneCursor = 0;

  function zone({ pos, radius = 4, duration = 4, tickEvery = 0.5, color = '#ffffff', onTick = null, y = null }) {
    const z = zones[zoneCursor];
    zoneCursor = (zoneCursor + 1) % ZONES;
    z.active = true; z.radius = radius; z.remaining = duration; z.duration = duration; z.tickEvery = tickEvery; z.tickTimer = tickEvery; z.onTick = onTick; z.color = color; z.age = 0;
    z.pos.set(pos.x, y ?? heightAt(pos.x, pos.z), pos.z);
    z.group.position.set(z.pos.x, z.pos.y + 0.1, z.pos.z);
    z.group.scale.setScalar(radius);
    z.mat.color.set(color); z.fillMat.color.set(color);
    z.group.visible = true;
    return z;
  }

  function update(dt) {
    const player = ctx.player;
    const now = ctx.now || 0;

    // Shots
    for (const s of shots) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) { killShot(s, s.owner === 'player'); continue; }
      s.trailT -= dt;
      s.spin += dt * 9;

      if (s.owner === 'player') {
        if (s.target && s.target.alive) {
          _aim.set(s.target.pos.x, s.target.pos.y + 0.9, s.target.pos.z);
          _flat.subVectors(_aim, s.pos);
          const len = _flat.length() || 1;
          _flat.multiplyScalar(1 / len);
          const k = Math.min(1, dt * 11);
          s.dir.x += (_flat.x - s.dir.x) * k;
          s.dir.y += (_flat.y - s.dir.y) * k;
          s.dir.z += (_flat.z - s.dir.z) * k;
          s.dir.normalize();
        }
        const step = s.speed * dt;
        s.pos.addScaledVector(s.dir, step);
        s.travelled += step;
        s.sprite.position.copy(s.pos);
        const sc = 1 + 0.15 * Math.sin(s.spin);
        s.sprite.scale.setScalar(s.radius * 2.6 * sc);
        if (s.trailT <= 0) { s.trailT = s.trail; ctx.fx.trail(s.pos, s.color, s.radius * 1.5, 0.32, 0.2); }
        let hit = false;
        if (s.target && s.target.alive) {
          const dx = s.target.pos.x - s.pos.x, dy = (s.target.pos.y + 0.9) - s.pos.y, dz = s.target.pos.z - s.pos.z;
          const r = s.radius + (s.target.radius || 0.9) + 0.35;
          if (dx * dx + dz * dz < r * r && Math.abs(dy) < 2.2) {
            hit = true;
            const cb = s.onHit;
            s.active = false; s.sprite.visible = false;
            ctx.fx.burst(s.pos, { color: s.color, count: 8, speed: 4, size: 0.34, life: 0.32, gravity: 3 });
            cb?.(s.target);
          }
        }
        if (!hit && (s.travelled > s.range || s.pos.y < heightAt(s.pos.x, s.pos.z) + 0.05)) {
          s.onHit?.(null);
          killShot(s, true);
        }
      } else {
        const step = s.speed * dt;
        s.pos.addScaledVector(s.dir, step);
        s.sprite.position.copy(s.pos);
        s.sprite.scale.setScalar(s.radius * 2.6 * (1 + 0.12 * Math.sin(s.spin * 1.4)));
        if (s.trailT <= 0) { s.trailT = s.trail; ctx.fx.trail(s.pos, s.color, s.radius * 1.7, 0.36, 0.25); }
        // Player hit (horizontal cylinder check).
        if (player) {
          const px = player.pos.x - s.pos.x, pz = player.pos.z - s.pos.z;
          const py = (player.pos.y + 0.9) - s.pos.y;
          const r = s.radius + 0.55;
          if (px * px + pz * pz < r * r && Math.abs(py) < 1.5 && !player.isInvulnerable()) {
            const dmg = ctx.combat?.hurtPlayer(s.damage, { element: s.element, fromPos: s.pos }) ?? 0;
            if (dmg !== false && dmg > 0) { killShot(s, true); continue; }
          }
        }
        if (s.pos.y < heightAt(s.pos.x, s.pos.z) + 0.06) { killShot(s, true); continue; }
      }
    }

    // Telegraph circles
    for (const c of circles) {
      if (!c.active) continue;
      c.elapsed += dt;
      const t = Math.min(1, c.elapsed / c.duration);
      if (c.follow) { c.pos.set(c.follow.x, c.follow.y, c.follow.z); c.group.position.copy(c.pos); }
      c.group.scale.setScalar(c.radius * (0.15 + 0.85 * t));
      c.fillMat.opacity = 0.14 + 0.22 * t + 0.06 * Math.sin(now * 18);
      c.rimMat.opacity = 0.65 + 0.35 * Math.sin(now * 22);
      if (c.elapsed >= c.duration) {
        c.active = false; c.group.visible = false;
        c.onDone?.();
      }
    }
    // Telegraph lines
    for (const l of lines) {
      if (!l.active) continue;
      l.elapsed += dt;
      const t = Math.min(1, l.elapsed / l.duration);
      l.group.scale.set(l.width, 1, l.length * (0.1 + 0.9 * t));
      l.mat.opacity = 0.2 + 0.22 * t + 0.05 * Math.sin(now * 20);
      l.edgeMat.opacity = 0.6 + 0.4 * Math.sin(now * 24);
      if (l.elapsed >= l.duration) {
        l.active = false; l.group.visible = false;
        l.onDone?.();
      }
    }
    // Zones
    for (const z of zones) {
      if (!z.active) continue;
      z.age += dt;
      z.remaining -= dt;
      z.tickTimer -= dt;
      if (z.tickTimer <= 0 && z.remaining > -0.001) {
        z.tickTimer += z.tickEvery;
        z.onTick?.();
      }
      const fade = Math.min(1, z.remaining / 0.6);
      z.mat.opacity = (0.6 + 0.3 * Math.sin(z.age * 5)) * Math.max(0, fade);
      z.fillMat.opacity = 0.12 * Math.max(0, fade) + 0.04 * Math.sin(z.age * 7);
      z.ring.rotation.y = z.age * 0.35;
      if (z.remaining <= 0) { z.active = false; z.group.visible = false; }
    }
  }

  function clear() {
    for (const s of shots) { s.active = false; s.sprite.visible = false; }
    for (const c of circles) { c.active = false; c.group.visible = false; }
    for (const l of lines) { l.active = false; l.group.visible = false; }
    for (const z of zones) { z.active = false; z.group.visible = false; }
  }

  return {
    spawnEnemyProjectile, spawnPlayerProjectile,
    telegraphCircle, telegraphLine, zone, update, clear, shots,
    get activeCount() { return shots.reduce((n, s) => n + (s.active ? 1 : 0), 0) + zones.reduce((n, z) => n + (z.active ? 1 : 0), 0); },
    zones, circles, lines,
  };
}
