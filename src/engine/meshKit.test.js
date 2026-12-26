import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { smooth, displace, shade, mergeParts, starPlanes, taperedTrunk } from './meshKit.js';

describe('meshKit geometry helpers', () => {
  it('smooth() merges shared vertices so normals interpolate smoothly', () => {
    const ico = new THREE.IcosahedronGeometry(1, 1);
    expect(ico.attributes.position.count).toBe(240);
    const s = smooth(ico);
    expect(s.index).toBeTruthy();
    expect(s.attributes.position.count).toBe(42);
    expect(s.attributes.normal.count).toBe(42);
    // Normals point radially outward (smooth sphere) and are unit length.
    const p = s.attributes.position;
    const n = s.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const len = Math.hypot(p.getX(i), p.getY(i), p.getZ(i));
      const dot = (p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i)) / len;
      expect(dot).toBeGreaterThan(0.99);
    }
  });

  it('displace() moves every vertex by fn(x, y, z) in place', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const before = box.attributes.position.getY(0);
    const out = displace(box, (x, y, z) => [0, z * 2, 0]);
    expect(out).toBe(box);
    const p = box.attributes.position;
    expect(p.getY(0)).toBeCloseTo(before + p.getZ(0) * 2, 6);
  });

  it('shade() writes vertex colours from fn(x, y, z, nx, ny, nz)', () => {
    const geo = new THREE.BoxGeometry(2, 2, 2);
    const out = shade(geo, (x, y, z) => [y * 0.5, 0.25, 1]);
    expect(out).toBe(geo);
    const c = geo.attributes.color;
    expect(c).toBeTruthy();
    for (let i = 0; i < c.count; i++) {
      const y = geo.attributes.position.getY(i);
      expect(c.getX(i)).toBeCloseTo(y * 0.5, 5);
      expect(c.getY(i)).toBe(0.25);
      expect(c.getZ(i)).toBe(1);
    }
  });

  it('mergeParts() merges coloured parts into one geometry and keeps the colour attribute', () => {
    const a = shade(new THREE.BoxGeometry(1, 1, 1), () => [1, 0, 0]);
    const b = shade(new THREE.SphereGeometry(0.5, 8, 6), () => [0, 1, 0]);
    const total = a.toNonIndexed().attributes.position.count + b.toNonIndexed().attributes.position.count;
    const merged = mergeParts([a, b]);
    expect(merged.attributes.position.count).toBe(total);
    expect(merged.attributes.color.count).toBe(total);
    expect(merged.attributes.normal.count).toBe(total);
    expect(merged.attributes.uv).toBeUndefined();
  });

  it('starPlanes() builds N crossed planes rotated around Y from the base', () => {
    const one = new THREE.PlaneGeometry(1, 1);
    const star = starPlanes(1, 1, 3);
    expect(star.attributes.position.count).toBe(one.attributes.position.count * 3);
    const nrm = star.attributes.normal;
    const dirs = new Set();
    for (let i = 0; i < nrm.count; i++) dirs.add(`${nrm.getX(i).toFixed(2)},${nrm.getZ(i).toFixed(2)}`);
    expect(dirs.size).toBe(3);
    const pos = star.attributes.position;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(minY).toBeCloseTo(0, 5);
    expect(maxY).toBeCloseTo(1, 5);
  });

  it('taperedTrunk() builds a smooth tapered column with a root flare', () => {
    const geo = taperedTrunk({ height: 3, rBottom: 0.4, rTop: 0.2, radial: 10, rings: 6, flare: 0.6 });
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    expect(bb.max.y - bb.min.y).toBeCloseTo(3, 4);
    expect(bb.min.y).toBeCloseTo(0, 4);
    const radiusAt = (y) => {
      const p = geo.attributes.position;
      let max = 0;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getY(i) - y) < 1e-4) max = Math.max(max, Math.hypot(p.getX(i), p.getZ(i)));
      }
      return max;
    };
    const r0 = radiusAt(0);
    const rTop = radiusAt(3);
    expect(r0).toBeGreaterThan(rTop * 1.5);
    expect(rTop).toBeGreaterThan(0.15);
    expect(geo.index).toBeTruthy();
    expect(geo.attributes.normal).toBeTruthy();
  });

  it('taperedTrunk() bend leans the top sideways', () => {
    const geo = taperedTrunk({ height: 4, rBottom: 0.3, rTop: 0.1, bend: 0.5 });
    const p = geo.attributes.position;
    let topX = 0;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 3.99) topX = Math.max(topX, Math.abs(p.getX(i)));
    expect(topX).toBeGreaterThan(1.0);
  });
});
