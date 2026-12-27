// Procedural surface-texture foundry. Generates seamless tileable RGBA surface sets once at boot
// (deterministic, seeded): R = height, G = roughness variation, B = pattern/tint, A = mask/accent.
// Shaders sample these with world/object-space coordinates and derive gradient normals from R.
import * as THREE from 'three';
import { clamp, hash2 } from './math.js';
import { resolveTouchMode } from './touchMath.js';

export const SURFACE_NAMES = [
  'grass', 'dirt', 'rock', 'sand', 'snow', 'bark', 'leaf', 'stone', 'wood', 'metal', 'fur', 'scale', 'wave',
];

export function surfaceSize(quality) {
  return quality === 'touch' ? 128 : 256;
}

// ---------------------------------------------------------------------------
// Periodic noise primitives (all wrap on a unit torus so tiles are seamless)
// ---------------------------------------------------------------------------

const _lattices = new Map();

function lattice(px, py, seed) {
  // Numeric key (px/py stay well under 1024, seeds under 4096) avoids allocating and hashing a
  // template string on every noise sample — this lookup runs millions of times during boot.
  const key = (px * 1024 + py) * 4096 + seed;
  let l = _lattices.get(key);
  if (!l) {
    l = new Float32Array(px * py);
    for (let i = 0; i < l.length; i++) l[i] = hash2(i % px, (i / px) | 0, seed) * 0.5 + 0.5;
    _lattices.set(key, l);
  }
  return l;
}

/** Periodic value noise: px cells around u, py cells around v. Returns 0..1. */
function pnoise(px, py, seed, u, v) {
  const l = lattice(px, py, seed);
  const wu = u - Math.floor(u);
  const wv = v - Math.floor(v);
  const x = (wu < 0 ? wu + 1 : wu) * px;
  const y = (wv < 0 ? wv + 1 : wv) * py;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = xi % px;
  const y0 = yi % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = l[y0 * px + x0];
  const b = l[y0 * px + x1];
  const c = l[y1 * px + x0];
  const d = l[y1 * px + x1];
  const top = a + (b - a) * sx;
  return top + (c + (d - c) * sx - top) * sy;
}

/** Periodic fbm. Base cell counts grow with each octave. Returns 0..1. */
function pfbm(px, py, seed, u, v, octaves = 4, gain = 0.5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let cx = px;
  let cy = py;
  for (let o = 0; o < octaves; o++) {
    sum += pnoise(cx, cy, seed + o * 37, u, v) * amp;
    norm += amp;
    amp *= gain;
    cx *= 2;
    cy *= 2;
  }
  return sum / norm;
}

/** Periodic fbm exposed for data painters (lava, reeds). Wraps on u, v in [0, 1). Returns 0..1. */
export function periodicFbm(px, py, seed, u, v, octaves = 3) {
  return pfbm(px, py, seed, u, v, octaves);
}

/** Stretched fbm: px cells across u, py cells across v (anisotropic streaks). */
function streak(px, py, seed, u, v, octaves = 3, gain = 0.5) {
  return pfbm(px, py, seed, u, v, octaves, gain);
}

/** Periodic cellular (Worley) noise. Distances are in cell units. */
function worley(cells, seed, u, v) {
  const cu = ((u % 1) + 1) % 1 * cells;
  const cv = ((v % 1) + 1) % 1 * cells;
  const cx = Math.floor(cu);
  const cy = Math.floor(cv);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gx = ((cx + ox) % cells + cells) % cells;
      const gy = ((cy + oy) % cells + cells) % cells;
      const px = ox + 0.1 + (hash2(gx, gy, seed) * 0.5 + 0.5) * 0.8;
      const py = oy + 0.1 + (hash2(gx, gy, seed + 101) * 0.5 + 0.5) * 0.8;
      const dx = px - (cu - cx);
      const dy = py - (cv - cy);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash2(gx, gy, seed + 211) * 0.5 + 0.5;
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { f1: Math.min(f1, 1.5), f2: Math.min(f2, 1.5), id };
}

const contrast = (v, c) => clamp(0.5 + (v - 0.5) * c, 0, 1);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------
// Generator table: each returns [r, g, b, a] in 0..1 for a point (u, v)
// ---------------------------------------------------------------------------

const GENERATORS = {
  grass(u, v) {
    const clump = pfbm(9, 9, 1101, u, v, 4);
    const blades = pfbm(46, 46, 1102, u, v, 3);
    const drift = pfbm(4, 4, 1103, u, v, 3);
    const tufts = sstep(0.52, 0.74, pfbm(14, 14, 1104, u, v, 3));
    return [contrast(clump * 0.6 + blades * 0.4, 1.9), contrast(drift, 1.6), contrast(blades, 2.1), tufts];
  },
  dirt(u, v) {
    const earth = pfbm(6, 6, 1201, u, v, 4);
    const w = worley(11, 1202, u, v);
    const pebble = sstep(0.42, 0.08, w.f1);
    const grain = pfbm(48, 48, 1203, u, v, 2);
    const cracks = 1 - sstep(0.0, 0.07, w.f2 - w.f1);
    return [contrast(earth, 1.5) * 0.72 + pebble * 0.28, contrast(pfbm(9, 9, 1204, u, v, 3), 1.5), contrast(grain, 1.9), clamp(cracks * 0.85 + w.id * 0.15, 0, 1)];
  },
  rock(u, v) {
    const warp = pfbm(4, 4, 1301, u, v, 3) - 0.5;
    const strata = pfbm(5, 18, 1302, u, (v + warp * 0.05 + 1) % 1, 4);
    const strata2 = pfbm(8, 30, 1303, u, (v + warp * 0.03 + 1) % 1, 3);
    const w = worley(6, 1304, u, v);
    const crack = 1 - sstep(0.0, 0.06, w.f2 - w.f1);
    const speck = pfbm(40, 40, 1305, u, v, 2);
    const h = clamp(contrast(strata, 2.0) * 0.7 + contrast(strata2, 1.8) * 0.3 - crack * 0.35, 0, 1);
    return [h, contrast(pfbm(7, 12, 1306, u, v, 3), 1.7), contrast(speck, 2.0), clamp(crack * 0.8 + strata2 * 0.2, 0, 1)];
  },
  sand(u, v) {
    const warp = pfbm(5, 5, 1401, u, v, 3) - 0.5;
    const ripple = 0.5 + 0.5 * Math.sin((v * 12 + warp * 0.9) * Math.PI * 2);
    const grain = pfbm(52, 52, 1402, u, v, 2);
    const w = worley(24, 1403, u, v);
    const glint = sstep(0.32, 0.06, w.f1) * (0.4 + 0.6 * pnoise(30, 30, 1404, u, v));
    return [clamp(contrast(ripple, 1.5) * 0.55 + contrast(grain, 1.8) * 0.45, 0, 1), contrast(pfbm(6, 6, 1405, u, v, 3), 1.5), contrast(grain, 2.0), clamp(glint, 0, 1)];
  },
  snow(u, v) {
    const drift = pfbm(4, 4, 1501, u, v, 4);
    const mid = pfbm(9, 9, 1502, u, v, 3);
    const grain = pfbm(42, 42, 1503, u, v, 2);
    const w = worley(26, 1504, u, v);
    const spark = sstep(0.3, 0.05, w.f1) * sstep(0.45, 0.7, pnoise(18, 18, 1505, u, v));
    return [contrast(drift, 1.4), contrast(mid, 1.4), contrast(grain, 1.7), clamp(spark, 0, 1)];
  },
  bark(u, v) {
    const furrow = streak(14, 3, 1601, u, v, 4);
    const warp = pfbm(5, 3, 1602, u, v, 2) - 0.5;
    const furrow2 = streak(20, 4, 1603, u, (v + warp * 0.06 + 1) % 1, 3);
    const ridge = streak(9, 2, 1604, u, v, 3);
    return [contrast(furrow * 0.65 + furrow2 * 0.35, 2.3), contrast(pfbm(10, 4, 1605, u, v, 3), 1.8), contrast(furrow2, 2.0), contrast(ridge, 1.8)];
  },
  leaf(u, v) {
    const w = worley(10, 1701, u, v);
    const clump = pfbm(7, 7, 1702, u, v, 4);
    const dots = pfbm(30, 30, 1703, u, v, 2);
    const blob = clamp(1 - w.f1 * 1.25, 0, 1);
    return [clamp(blob * 0.6 + contrast(clump, 1.8) * 0.4, 0, 1), contrast(pfbm(6, 6, 1704, u, v, 3), 1.6), contrast(dots, 2.1), clamp(w.id * 0.7 + clump * 0.3, 0, 1)];
  },
  stone(u, v) {
    const base = pfbm(7, 7, 1801, u, v, 4);
    const w = worley(5, 1802, u, v);
    const crack = 1 - sstep(0.0, 0.05, w.f2 - w.f1);
    const speck = pfbm(38, 38, 1803, u, v, 2);
    const moss = sstep(0.52, 0.76, pfbm(5, 5, 1804, u, v, 4)) * (0.55 + 0.45 * pnoise(20, 20, 1805, u, v));
    return [clamp(contrast(base, 1.7) - crack * 0.3, 0, 1), contrast(pfbm(11, 11, 1806, u, v, 3), 1.6), contrast(speck, 2.0), clamp(moss, 0, 1)];
  },
  wood(u, v) {
    const grain = streak(3, 22, 1901, u, v, 4);
    const rings = streak(2, 9, 1902, u, v, 3);
    const fine = streak(5, 40, 1903, u, v, 2);
    const gap = 1 - sstep(0.0, 0.04, Math.abs(((v * 4) % 1) - 0.5) * 2 - 0.94);
    const gapFade = sstep(0.47, 0.5, Math.abs((((v * 4 + 0.5) % 1)) - 0.5));
    return [clamp(contrast(grain, 2.1) * (1 - gapFade * 0.55), 0, 1), contrast(rings, 1.8), contrast(fine, 2.0), clamp(gap * 0.4 + rings * 0.6, 0, 1)];
  },
  metal(u, v) {
    const brush = streak(2, 54, 2001, u, v, 3);
    const brush2 = streak(3, 28, 2002, u, v, 2);
    const mottle = pfbm(20, 20, 2003, u, v, 2);
    const scratches = sstep(0.68, 0.86, streak(6, 40, 2004, u, v, 2));
    return [contrast(brush, 1.8), contrast(brush2, 1.7), contrast(mottle, 1.9), clamp(scratches, 0, 1)];
  },
  fur(u, v) {
    // Diagonal short strokes: shear u by v so the pattern stays periodic.
    const us = (u + v * 0.5) % 1;
    const strokes = streak(26, 9, 2101, us, v, 3);
    const clump = pfbm(6, 6, 2102, u, v, 3);
    const fine = streak(40, 16, 2103, us, v, 2);
    return [contrast(strokes, 2.1), contrast(clump, 1.6), contrast(fine, 2.0), clamp(sstep(0.45, 0.72, pfbm(5, 5, 2104, u, v, 3)), 0, 1)];
  },
  scale(u, v) {
    const w = worley(9, 2201, u, v);
    const dome = clamp(1 - w.f1 * 1.35, 0, 1);
    const border = sstep(0.02, 0.2, w.f2 - w.f1);
    const fine = pfbm(34, 34, 2202, u, v, 2);
    return [clamp(Math.sqrt(dome) * 0.75 + border * 0.25, 0, 1), clamp(w.id * 0.6 + contrast(fine, 1.8) * 0.4, 0, 1), clamp(border, 0, 1), clamp(w.id, 0, 1)];
  },
  wave(u, v) {
    const swell = pfbm(3, 3, 2301, u, v, 4);
    const chop = pfbm(6, 6, 2302, u, v, 3);
    const ripples = pfbm(12, 12, 2303, u, v, 3);
    const wind = pfbm(4, 4, 2304, u, v, 3);
    return [contrast(swell, 1.6), contrast(chop, 1.7), contrast(ripples, 1.9), contrast(wind, 1.8)];
  },
};

/** Generates one seamless RGBA surface set (R height, G roughness, B pattern, A mask). */
export function generateSurfaceData(name, size) {
  const gen = GENERATORS[name];
  if (!gen) throw new Error(`unknown surface: ${name}`);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const out = gen(u, v);
      const i = (y * size + x) * 4;
      data[i] = Math.round(clamp(out[0], 0, 1) * 255);
      data[i + 1] = Math.round(clamp(out[1], 0, 1) * 255);
      data[i + 2] = Math.round(clamp(out[2], 0, 1) * 255);
      data[i + 3] = Math.round(clamp(out[3], 0, 1) * 255);
    }
  }
  return data;
}

const _cache = new Map();

/** Returns a cached RepeatWrapping RGBA DataTexture for the current quality preset. */
export function getSurface(name) {
  const quality = resolveTouchMode() ? 'touch' : 'full';
  const key = `${name}:${quality}`;
  let tex = _cache.get(key);
  if (!tex) {
    const size = surfaceSize(quality);
    tex = new THREE.DataTexture(generateSurfaceData(name, size), size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    _cache.set(key, tex);
  }
  return tex;
}

export function clearSurfaceCache() {
  for (const tex of _cache.values()) tex.dispose();
  _cache.clear();
  _lattices.clear();
}
