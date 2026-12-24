import { describe, test, expect } from 'vitest';
import { heightAt, slopeAt, regionAt, waterDepthAt, clampToPlayArea } from './terrain.js';
import { REGIONS, LAKE, PLAY_RADIUS, WATER_LEVEL } from '../data/regions.js';

describe('terrain contract', () => {
  test('every region centre maps to itself and sits inside the play radius', () => {
    for (const r of REGIONS) {
      expect(regionAt(r.center.x, r.center.z)).toBe(r.id);
      expect(Math.hypot(r.center.x, r.center.z) + r.radius).toBeLessThanOrEqual(175);
      expect(regionAt(r.beacon.x, r.beacon.z)).toBe(r.id);
    }
  });
  test('every point in the play disc maps to some region', () => {
    for (let a = 0; a < 6.28; a += 0.37) {
      for (let d = 0; d < PLAY_RADIUS; d += 23) {
        const id = regionAt(Math.cos(a) * d, Math.sin(a) * d);
        expect(REGIONS.some((r) => r.id === id)).toBe(true);
      }
    }
  });
  test('the lake bowl is under water and Heartfield start is dry land', () => {
    expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(-3);
    expect(waterDepthAt(LAKE.x, LAKE.z)).toBeGreaterThan(3);
    expect(WATER_LEVEL).toBe(0);
    const h = REGIONS[0];
    const y = heightAt(h.center.x, h.center.z);
    expect(y).toBeGreaterThan(2);
    expect(y).toBeLessThan(14);
    expect(slopeAt(h.center.x, h.center.z)).toBeLessThan(0.3);
  });
  test('heightAt is deterministic and lake centre is flatter than border mountains', () => {
    expect(heightAt(12.5, -7.25)).toBe(heightAt(12.5, -7.25));
    expect(slopeAt(LAKE.x, LAKE.z)).toBeLessThan(0.5);
    expect(heightAt(0, -196)).toBeGreaterThan(14);
  });
  test('clampToPlayArea pushes outliers back inside PLAY_RADIUS', () => {
    const p = { x: 300, z: 0 };
    expect(clampToPlayArea(p)).toBe(true);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(PLAY_RADIUS + 0.01);
    const q = { x: 5, z: 5 };
    expect(clampToPlayArea(q)).toBe(false);
    expect(q).toEqual({ x: 5, z: 5 });
  });
});
