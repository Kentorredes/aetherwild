// Terrain is the source of truth for the world: a pure height function plus
// region lookup, slope, lake depth, play-area clamp and the Three.js mesh builder.
import { clamp, lerp, smoothstep, fbm2, mulberry32 } from './math.js';
import { REGIONS, REGION_BY_ID, LAKE, WATER_LEVEL, PLAY_RADIUS, WORLD_SIZE, HALF } from '../data/regions.js';
import { injectSurfaceDetail } from './detail.js';

export function regionAt(x, z) {
  let best = REGIONS[0].id;
  let bestScore = Infinity;
  for (const r of REGIONS) {
    const d = Math.hypot(x - r.center.x, z - r.center.z) / r.radius;
    if (d < bestScore) {
      bestScore = d;
      best = r.id;
    }
  }
  return best;
}

const ridge = (x, z, seed) => 1 - Math.abs(fbm2(x, z, seed, 3));

export function heightAt(x, z) {
  let h = 4.2 + fbm2(x * 0.016, z * 0.016, 101, 4) * 3.0 + fbm2(x * 0.06, z * 0.06, 202, 2) * 0.45;

  // Heartfield: a calm meadow plateau around the first beacon.
  const hd = Math.hypot(x, z - 14);
  const calm = smoothstep(74, 18, hd) * 0.85;
  h = lerp(h, 5.2 + fbm2(x * 0.05, z * 0.05, 111, 2) * 0.5, calm);

  // Mirrormere: a carved lake bowl with a dry shore ring.
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  const bowl = ld <= 38
    ? -1.3 - LAKE.depth * 0.91 * smoothstep(38, 6, ld)
    : -1.3 + 2.6 * smoothstep(38, LAKE.radius + LAKE.shore - 4, ld);
  const lw = smoothstep(LAKE.radius + LAKE.shore + 6, LAKE.radius + LAKE.shore - 8, ld);
  h = lerp(h, bowl, lw);

  // Frostspine: snowy peaks in the north.
  {
    const c = REGION_BY_ID.frostspine;
    const w = smoothstep(c.radius, 16, Math.hypot(x - c.center.x, z - c.center.z));
    if (w > 0) h = lerp(h, 5.5 + 17 * (0.5 + 0.5 * ridge(x * 0.035, z * 0.035, 301)), w);
  }
  // Cinder Crag: jagged rust-colored ridges in the south-east.
  {
    const c = REGION_BY_ID.cindercrag;
    const w = smoothstep(c.radius, 14, Math.hypot(x - c.center.x, z - c.center.z));
    if (w > 0) h = lerp(h, 6.0 + 8.5 * ridge(x * 0.05, z * 0.05, 311) + 1.6 * fbm2(x * 0.12, z * 0.12, 312, 2), w);
  }
  // Stormreach: a tall windswept ridge in the east.
  {
    const c = REGION_BY_ID.stormreach;
    const w = smoothstep(c.radius, 10, Math.hypot(x - c.center.x, z - c.center.z));
    if (w > 0) h = lerp(h, 6.5 + 12 * (0.45 + 0.55 * ridge(x * 0.03, z * 0.07, 321)), w);
  }
  // Ruinhollow: terraced stone plateaus in the south.
  {
    const c = REGION_BY_ID.ruinhollow;
    const w = smoothstep(c.radius, 12, Math.hypot(x - c.center.x, z - c.center.z));
    if (w > 0) {
      const raw = 5.5 + 6.0 * (fbm2(x * 0.04, z * 0.04, 331, 3) * 0.5 + 0.5);
      const terr = Math.round(raw / 1.9) * 1.9 + 0.2;
      h = lerp(h, lerp(raw, terr, 0.8), w);
    }
  }
  // Border mountains wall the playable disc.
  const bd = Math.hypot(x, z);
  if (bd > 154) {
    const b = smoothstep(155, 170, bd);
    h += b * (40 + 9 * fbm2(x * 0.07, z * 0.07, 404, 2));
  }
  return h;
}

export function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  const e = 0.35;
  const nx = heightAt(x - e, z) - heightAt(x + e, z);
  const nz = heightAt(x, z - e) - heightAt(x, z + e);
  const ny = 2 * e;
  const len = Math.hypot(nx, ny, nz) || 1;
  out.x = nx / len;
  out.y = ny / len;
  out.z = nz / len;
  return out;
}

/** Steepness: 0 = flat, 1 = vertical (= 1 - normal.y). */
export function slopeAt(x, z) {
  return 1 - normalAt(x, z).y;
}

export function waterDepthAt(x, z) {
  return Math.max(0, WATER_LEVEL - heightAt(x, z));
}

/** Keeps a position inside the playable disc. Returns true when it clamped. */
export function clampToPlayArea(pos) {
  const d = Math.hypot(pos.x, pos.z);
  if (d <= PLAY_RADIUS) return false;
  const s = PLAY_RADIUS / d;
  pos.x *= s;
  pos.z *= s;
  return true;
}

/** Finds a dry spot near (x, z) — used for beacons, chests, spawns. */
export function nearestDrySpot(x, z, minHeight = 0.6, maxRadius = 40) {
  if (heightAt(x, z) >= minHeight) return { x, z };
  for (let r = 2; r <= maxRadius; r += 2) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const px = x + Math.cos(ang) * r;
      const pz = z + Math.sin(ang) * r;
      if (heightAt(px, pz) >= minHeight) return { x: px, z: pz };
    }
  }
  return { x, z };
}

// Worn trail from the Heartfield beacon toward Mirrormere's east shore.
const TRAIL = [[0, 20], [-3, 32], [-13, 45], [-28, 54], [-40, 58]];
export function trailDistance(x, z) {
  let best = Infinity;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const ax = TRAIL[i][0], az = TRAIL[i][1], bx = TRAIL[i + 1][0], bz = TRAIL[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

/** Builds the vertex-colored terrain mesh. `THREE` is passed in so the pure
 *  functions above stay importable in Node tests. */
export function buildTerrainMesh(THREE) {
  const segs = 192;
  const n = segs + 1;
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  const indices = new Uint32Array(segs * segs * 6);
  const step = WORLD_SIZE / segs;

  const col = [0, 0, 0];
  const grass = [0, 0, 0];
  const rock = [0, 0, 0];
  const lakebed = [0.16, 0.32, 0.38];
  const deep = [0.06, 0.16, 0.24];
  const dirt = [0.6, 0.5, 0.34];

  let p = 0;
  for (let iz = 0; iz < n; iz++) {
    const z = -HALF + iz * step;
    for (let ix = 0; ix < n; ix++, p += 3) {
      const x = -HALF + ix * step;
      const h = heightAt(x, z);
      positions[p] = x;
      positions[p + 1] = h;
      positions[p + 2] = z;

      const reg = REGION_BY_ID[regionAt(x, z)];
      const pal = reg.palette;
      const slope = slopeAt(x, z);
      // Broad tonal drift + a finer mottle so grass never reads as one flat green.
      const variation = 0.88 + 0.24 * (fbm2(x * 0.09, z * 0.09, 777, 2) * 0.5 + 0.5)
        + 0.085 * fbm2(x * 0.42, z * 0.42, 781, 2);

      grass[0] = pal.grass[0] * variation;
      grass[1] = pal.grass[1] * variation;
      grass[2] = pal.grass[2] * variation;
      rock[0] = pal.rock[0];
      rock[1] = pal.rock[1];
      rock[2] = pal.rock[2];

      if (h < -0.6) {
        const t = clamp(-h / 7, 0, 1);
        col[0] = lerp(lakebed[0], deep[0], t);
        col[1] = lerp(lakebed[1], deep[1], t);
        col[2] = lerp(lakebed[2], deep[2], t);
      } else if (h < 0.55) {
        const t = smoothstep(-0.6, 0.55, h);
        col[0] = lerp(lakebed[0], pal.sand[0], t);
        col[1] = lerp(lakebed[1], pal.sand[1], t);
        col[2] = lerp(lakebed[2], pal.sand[2], t);
        // Wet shoreline: darker, richer sand right at the waterline.
        const wet = 1 - smoothstep(0.02, 0.36, h);
        const wk = 1 - 0.3 * wet;
        col[0] *= wk; col[1] *= wk; col[2] *= wk;
      } else {
        const rt = smoothstep(0.16 + 0.02 * variation, 0.4 + 0.02 * variation, slope + (h - 8) * 0.004);
        col[0] = lerp(grass[0], rock[0], rt);
        col[1] = lerp(grass[1], rock[1], rt);
        col[2] = lerp(grass[2], rock[2], rt);
        // Pale snow / dust caps on the high ridges and border mountains.
        const high = smoothstep(13, 23, h) * 0.5;
        if (high > 0.001) {
          col[0] = lerp(col[0], Math.min(1, rock[0] * 1.5 + 0.08), high);
          col[1] = lerp(col[1], Math.min(1, rock[1] * 1.5 + 0.08), high);
          col[2] = lerp(col[2], Math.min(1, rock[2] * 1.5 + 0.08), high);
        }
        // Trail: packed earth with a noisy, soft edge.
        if (x > -50 && x < 10 && z > 12 && z < 66) {
          const pd = trailDistance(x, z) + 0.55 * fbm2(x * 0.25, z * 0.25, 909, 2);
          const pm = smoothstep(2.4, 0.9, pd) * 0.66;
          if (pm > 0.001) {
            col[0] = lerp(col[0], dirt[0] * variation, pm);
            col[1] = lerp(col[1], dirt[1] * variation, pm);
            col[2] = lerp(col[2], dirt[2] * variation, pm);
          }
        }
      }
      colors[p] = col[0];
      colors[p + 1] = col[1];
      colors[p + 2] = col[2];
    }
  }

  let q = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[q++] = a; indices[q++] = c; indices[q++] = b;
      indices[q++] = b; indices[q++] = c; indices[q++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0 });
  injectSurfaceDetail(mat, 'terrain');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export { mulberry32 };
