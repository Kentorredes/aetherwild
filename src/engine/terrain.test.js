import { describe, test, expect } from 'vitest';
import { heightAt, slopeAt, regionAt, waterDepthAt, clampToPlayArea, terrainLayersAt, trailDistance } from './terrain.js';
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

describe('terrain layers', () => {
  test('layer weights are non-negative and sum to one across the world', () => {
    for (let z = -190; z <= 190; z += 38) {
      for (let x = -190; x <= 190; x += 38) {
        const L = terrainLayersAt(x, z);
        for (const k of ['grass', 'rock', 'soft', 'snow']) expect(L[k], `${k}@${x},${z}`).toBeGreaterThanOrEqual(0);
        const sum = L.grass + L.rock + L.soft + L.snow;
        expect(sum).toBeCloseTo(1, 5);
        expect(L.wet).toBeGreaterThanOrEqual(0);
        expect(L.wet).toBeLessThanOrEqual(1);
      }
    }
  });
  test('the lake bed is pure soft layer and the shoreline is wet', () => {
    const deep = terrainLayersAt(LAKE.x, LAKE.z);
    expect(deep.soft).toBe(1);
    expect(deep.wet).toBe(1);
    expect(terrainLayersAt(LAKE.x + LAKE.radius + LAKE.shore, LAKE.z).wet).toBeLessThan(0.2);
  });
  test('steep Cinder Crag slopes read as rock', () => {
    const L = terrainLayersAt(123.62, 108.74);
    expect(L.rock).toBeGreaterThan(0.5);
  });
  test('the worn trail reads as soft dirt even on flat meadow', () => {
    const L = terrainLayersAt(-13, 45);
    expect(trailDistance(-13, 45)).toBeLessThan(0.5);
    expect(L.soft).toBeGreaterThan(0.25);
  });
  test('high border ridges carry snow', () => {
    const L = terrainLayersAt(-60, -170);
    expect(heightAt(-60, -170)).toBeGreaterThan(20);
    expect(L.snow).toBeGreaterThan(0.3);
  });
  test('region palettes and sky colours keep their shape and stay in range', () => {
    for (const r of REGIONS) {
      for (const key of ['grass', 'rock', 'sand']) {
        expect(Array.isArray(r.palette[key])).toBe(true);
        expect(r.palette[key].length).toBe(3);
        for (const c of r.palette[key]) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
      }
      expect(r.sky.top).toMatch(/^#[0-9a-f]{6}$/i);
      expect(r.sky.horizon).toMatch(/^#[0-9a-f]{6}$/i);
      expect(r.palette.fog).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
