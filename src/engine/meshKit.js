// Shared geometry helpers for rebuilt smooth world props and creatures:
// vertex welding (smooth normals), seeded displacement, vertex-colour shading,
// merged coloured parts, crossed card stars and tapered/flared trunks.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Welds shared vertices and recomputes smooth vertex normals. Drops uv (surfaces are triplanar). */
export function smooth(geo, tolerance = 1e-4) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const merged = mergeVertices(geo, tolerance);
  merged.computeVertexNormals();
  if (geo !== merged) geo.dispose();
  return merged;
}

/** Moves every vertex by fn(x, y, z) -> [dx, dy, dz] in place. */
export function displace(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const d = fn(x, y, z);
    p.setXYZ(i, x + d[0], y + d[1], z + d[2]);
  }
  p.needsUpdate = true;
  return geo;
}

/** Computes/writes the `color` attribute from fn(x, y, z, nx, ny, nz) -> [r, g, b]. */
export function shade(geo, fn) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    arr[i * 3] = c[0];
    arr[i * 3 + 1] = c[1];
    arr[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Merges coloured parts into one non-indexed geometry (position, normal, color) and disposes the parts. */
export function mergeParts(geos) {
  const parts = geos.map((g) => {
    g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.color) {
      const count = g.attributes.position.count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    }
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) {
      g.dispose();
      out.deleteAttribute('uv');
    }
    return out;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** N upright planes rotated around Y, origin at the base. Keeps uv for alpha-card textures. */
export function starPlanes(w, h, planes = 3) {
  const parts = [];
  for (let i = 0; i < planes; i++) {
    const p = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
    p.rotateY((i / planes) * Math.PI);
    parts.push(p);
  }
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return geo;
}

/**
 * Smooth tapered column with root flare and optional sideways lean.
 * Returns indexed geometry (position, normal, no uv). Height spans y = 0..height.
 */
export function taperedTrunk({
  height = 3, rBottom = 0.4, rTop = 0.2, radial = 10, rings = 6, flare = 0.6, bend = 0,
} = {}) {
  const cols = radial;
  const rows = rings + 1;
  const positions = new Float32Array(rows * cols * 3);
  const indices = [];
  for (let r = 0; r < rows; r++) {
    const t = r / rings;
    const y = height * t;
    // Taper plus a root flare that fades out over the lower third.
    const taper = rBottom + (rTop - rBottom) * Math.pow(t, 0.85);
    const flareAmt = flare * rBottom * Math.pow(1 - t, 3);
    const rad = taper + flareAmt;
    const ox = bend * height * t * t;
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2;
      const i = (r * cols + c) * 3;
      // Slight lobed root buttresses near the base.
      const lobe = 1 + 0.14 * Math.pow(1 - t, 4) * Math.cos(a * 5 + r * 0.7);
      positions[i] = ox + Math.cos(a) * rad * lobe;
      positions[i + 1] = y;
      positions[i + 2] = Math.sin(a) * rad * lobe;
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c;
      const b = r * cols + ((c + 1) % cols);
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + ((c + 1) % cols);
      indices.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
