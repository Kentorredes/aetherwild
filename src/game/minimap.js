// Circular north-up minimap: terrain rendered once into an offscreen canvas,
// then live overlays (beacons, chests, creatures, player arrow) at ~12 Hz.
import { REGIONS } from '../data/regions.js';
import { heightAt } from '../engine/terrain.js';
import { ELEMENTS } from '../data/elements.js';

const SIZE = 168;
const VIEW_R = 170;          // world units mapped to the circle radius
const CX = SIZE / 2, CY = SIZE / 2;
const R = 80;                // circle radius in CSS px
const K = R / VIEW_R;
const BASE_PX = 196;

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function buildBaseMap() {
  const base = document.createElement('canvas');
  base.width = BASE_PX; base.height = BASE_PX;
  const bctx = base.getContext('2d');
  const img = bctx.createImageData(BASE_PX, BASE_PX);
  const data = img.data;
  const grassCols = REGIONS.map((r) => r.palette.grass);
  const rockCols = REGIONS.map((r) => r.palette.rock);
  const sandCols = REGIONS.map((r) => r.palette.sand);
  const centers = REGIONS.map((r) => ({ x: r.center.x, z: r.center.z, w: 1 / (r.radius * r.radius) }));
  for (let j = 0; j < BASE_PX; j++) {
    const wz = ((j + 0.5) / BASE_PX * 2 - 1) * VIEW_R;
    for (let i = 0; i < BASE_PX; i++) {
      const wx = ((i + 0.5) / BASE_PX * 2 - 1) * VIEW_R;
      const rr = Math.hypot(wx, wz);
      const idx = (j * BASE_PX + i) * 4;
      if (rr > VIEW_R + 4) { data[idx + 3] = 0; continue; }
      const h = heightAt(wx, wz);
      let r, g, b, a = 255;
      if (h < -0.05) {
        const depth = Math.min(1, Math.max(0, (0 - h) / 8));
        r = 0.42 - 0.26 * depth; g = 0.79 - 0.44 * depth; b = 0.86 - 0.34 * depth;
      } else {
        // Smooth region palette blend by squared distance weights.
        let wsum = 0, gr = 0, gg = 0, gb = 0, rk = [0, 0, 0];
        for (let k = 0; k < REGIONS.length; k++) {
          const dx = wx - centers[k].x, dz = wz - centers[k].z;
          const w = centers[k].w / (1 + (dx * dx + dz * dz) / 900);
          wsum += w;
          gr += grassCols[k][0] * w; gg += grassCols[k][1] * w; gb += grassCols[k][2] * w;
          rk[0] += rockCols[k][0] * w; rk[1] += rockCols[k][1] * w; rk[2] += rockCols[k][2] * w;
        }
        gr /= wsum; gg /= wsum; gb /= wsum;
        rk[0] /= wsum; rk[1] /= wsum; rk[2] /= wsum;
        const t = Math.min(1, Math.max(0, (h - 5) / 24));
        r = gr + (rk[0] - gr) * t; g = gg + (rk[1] - gg) * t; b = gb + (rk[2] - gb) * t;
        // Beaches near water and snow on peaks.
        if (h < 0.9) {
          const s = 1 - h / 0.9;
          r += (0.78 - r) * s * 0.8; g += (0.73 - g) * s * 0.8; b += (0.56 - b) * s * 0.8;
        }
        if (h > 21) {
          const sn = Math.min(1, (h - 21) / 9);
          r += (0.93 - r) * sn; g += (0.95 - g) * sn; b += (0.98 - b) * sn;
        }
        const sh = Math.max(0.74, Math.min(1.22, 1 + (heightAt(wx - 1.6, wz) - h) * 0.055));
        r *= sh; g *= sh; b *= sh;
      }
      // Soft circular edge fade.
      const edge = Math.min(1, Math.max(0, (VIEW_R + 4 - rr) / 18));
      data[idx] = Math.max(0, Math.min(255, r * 255));
      data[idx + 1] = Math.max(0, Math.min(255, g * 255));
      data[idx + 2] = Math.max(0, Math.min(255, b * 255));
      data[idx + 3] = Math.round(a * (rr <= VIEW_R ? 1 : edge));
    }
  }
  bctx.putImageData(img, 0, 0);
  return base;
}

export function createMinimap(canvas, ctx) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(SIZE * dpr);
  canvas.height = Math.round(SIZE * dpr);
  canvas.style.width = `${SIZE}px`;
  canvas.style.height = `${SIZE}px`;
  const g = canvas.getContext('2d');
  const base = buildBaseMap();
  let lastDraw = -1;

  const toX = (x) => CX + x * K;
  const toY = (z) => CY + z * K;

  function diamond(x, y, r) {
    g.beginPath();
    g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y);
    g.closePath();
  }

  function draw(nowMs = performance.now(), force = false) {
    if (!force && nowMs - lastDraw < 80) return;
    lastDraw = nowMs;
    const player = ctx.player;
    const state = ctx.store.get();
    const t = nowMs / 1000;

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    g.save();
    g.beginPath();
    g.arc(CX, CY, R, 0, Math.PI * 2);
    g.clip();

    // Terrain
    g.imageSmoothingEnabled = true;
    g.drawImage(base, CX - R, CY - R, R * 2, R * 2);

    // Subtle inner vignette so overlays read clearly.
    const vg = g.createRadialGradient(CX, CY, R * 0.55, CX, CY, R);
    vg.addColorStop(0, 'rgba(6,10,20,0)');
    vg.addColorStop(1, 'rgba(6,10,20,0.5)');
    g.fillStyle = vg;
    g.fillRect(0, 0, SIZE, SIZE);

    // Unopened chests within 40 m
    const wo = ctx.worldObjects;
    if (wo && player) {
      for (const c of wo.chests) {
        if (c.opened) continue;
        if (Math.hypot(c.x - player.pos.x, c.z - player.pos.z) > 40) continue;
        const x = toX(c.x), y = toY(c.z);
        g.fillStyle = c.ornate ? '#ffe08a' : '#f2c66a';
        g.strokeStyle = 'rgba(20,12,4,0.8)';
        g.lineWidth = 1;
        g.beginPath();
        g.rect(x - 2.1, y - 1.8, 4.2, 3.6);
        g.fill(); g.stroke();
      }
    }

    // Creatures
    const en = ctx.enemies;
    if (en) {
      for (const e of en.list) {
        if (!e.alive) continue;
        const x = toX(e.pos.x), y = toY(e.pos.z);
        if (e.weakened) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 6);
          g.fillStyle = `rgba(255, 214, 120, ${0.25 + 0.3 * pulse})`;
          g.beginPath(); g.arc(x, y, 5.5 + pulse * 2.2, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#ffd873';
          g.beginPath(); g.arc(x, y, e.elite ? 3.4 : 2.6, 0, Math.PI * 2); g.fill();
        } else {
          g.fillStyle = e.elite ? '#ff8a5a' : '#ff5a4a';
          g.strokeStyle = 'rgba(30,6,6,0.75)';
          g.lineWidth = 1;
          g.beginPath(); g.arc(x, y, e.elite ? 3.6 : 2.2, 0, Math.PI * 2); g.fill(); g.stroke();
        }
      }
    }

    // Beacons
    if (wo) {
      for (const b of wo.beacons) {
        const x = toX(b.x), y = toY(b.z);
        const awake = !!state.beacons[b.id];
        const col = ELEMENTS[b.element]?.color || '#ffd27a';
        if (awake) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + b.x);
          g.globalAlpha = 0.28 + 0.18 * pulse;
          g.fillStyle = col;
          g.beginPath(); g.arc(x, y, 8 + pulse * 2, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 1;
          diamond(x, y, 4.6);
          g.fillStyle = col; g.fill();
          g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,250,235,0.92)'; g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.85)';
          g.beginPath(); g.arc(x, y, 1.4, 0, Math.PI * 2); g.fill();
        } else {
          diamond(x, y, 4.2);
          g.fillStyle = 'rgba(14,20,32,0.75)'; g.fill();
          g.lineWidth = 1.2; g.strokeStyle = 'rgba(210,214,222,0.62)'; g.stroke();
        }
      }
    }

    // Player view cone + arrow
    if (player) {
      const x = toX(player.pos.x), y = toY(player.pos.z);
      const yaw = player.cameraYaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const ang = Math.atan2(fx, -fz); // rotation from "up" for canvas space
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      const cone = g.createLinearGradient(0, 0, 0, -30);
      cone.addColorStop(0, 'rgba(255,248,225,0.34)');
      cone.addColorStop(1, 'rgba(255,248,225,0)');
      g.fillStyle = cone;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 30, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52); g.closePath(); g.fill();
      g.fillStyle = '#fff8e6';
      g.strokeStyle = 'rgba(24,18,8,0.85)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3.2); g.lineTo(-5, 6);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    g.restore();

    // Top "N" tick marker on the rim.
    g.fillStyle = 'rgba(255,236,190,0.9)';
    g.beginPath(); g.moveTo(CX, CY - R + 1.5); g.lineTo(CX + 3.4, CY - R + 8); g.lineTo(CX - 3.4, CY - R + 8); g.closePath(); g.fill();
  }

  return { draw, redraw() { draw(performance.now(), true); } };
}
