import { describe, it, expect } from 'vitest';
import {
  SURFACE_NAMES,
  surfaceSize,
  generateSurfaceData,
  getSurface,
  clearSurfaceCache,
  periodicFbm,
} from './textures.js';

const SIZE = 64;

describe('surface texture foundry', () => {
  it('lists the surface families', () => {
    expect(SURFACE_NAMES).toEqual([
      'grass', 'dirt', 'rock', 'sand', 'snow', 'bark', 'leaf', 'stone', 'wood', 'metal', 'fur', 'scale', 'wave',
    ]);
  });

  it('picks texture size by quality preset', () => {
    expect(surfaceSize('full')).toBe(256);
    expect(surfaceSize('touch')).toBe(128);
    expect(surfaceSize(undefined)).toBe(256);
  });

  it('is deterministic for a fixed name and size', () => {
    for (const name of SURFACE_NAMES) {
      const a = generateSurfaceData(name, SIZE);
      const b = generateSurfaceData(name, SIZE);
      expect(a.length).toBe(SIZE * SIZE * 4);
      expect(a).toEqual(b);
    }
  });

  it('throws for an unknown surface', () => {
    expect(() => generateSurfaceData('lava', SIZE)).toThrow(/unknown surface: lava/);
  });

  it('produces non-flat channels on the main families', () => {
    for (const name of ['grass', 'bark', 'rock', 'stone', 'wave']) {
      const data = generateSurfaceData(name, SIZE);
      for (let c = 0; c < 4; c++) {
        let lo = 255;
        let hi = 0;
        for (let i = c; i < data.length; i += 4) {
          if (data[i] < lo) lo = data[i];
          if (data[i] > hi) hi = data[i];
        }
        expect(hi - lo, `${name} channel ${c}`).toBeGreaterThanOrEqual(24);
      }
    }
  });

  it('tiles horizontally without a visible seam', () => {
    for (const name of SURFACE_NAMES) {
      const data = generateSurfaceData(name, SIZE);
      let seam = 0;
      let interior = 0;
      let count = 0;
      for (let y = 0; y < SIZE; y++) {
        const row = y * SIZE * 4;
        for (let c = 0; c < 4; c++) {
          seam += Math.abs(data[row + c] - data[row + (SIZE - 1) * 4 + c]);
          for (let x = 0; x < SIZE - 1; x++) {
            interior += Math.abs(data[row + x * 4 + c] - data[row + (x + 1) * 4 + c]);
            count++;
          }
        }
      }
      const meanSeam = seam / (SIZE * 4);
      const meanInterior = interior / count;
      expect(meanSeam, `${name} seam`).toBeLessThanOrEqual(2.2 * meanInterior + 0.5);
    }
  });

  it('tiles vertically without a visible seam', () => {
    for (const name of SURFACE_NAMES) {
      const data = generateSurfaceData(name, SIZE);
      let seam = 0;
      let interior = 0;
      let count = 0;
      for (let x = 0; x < SIZE; x++) {
        for (let c = 0; c < 4; c++) {
          seam += Math.abs(data[x * 4 + c] - data[((SIZE - 1) * SIZE + x) * 4 + c]);
          for (let y = 0; y < SIZE - 1; y++) {
            interior += Math.abs(data[(y * SIZE + x) * 4 + c] - data[((y + 1) * SIZE + x) * 4 + c]);
            count++;
          }
        }
      }
      const meanSeam = seam / (SIZE * 4);
      const meanInterior = interior / count;
      expect(meanSeam, `${name} seam`).toBeLessThanOrEqual(2.2 * meanInterior + 0.5);
    }
  });

  it('exports a periodic noise helper for data painters', () => {
    for (const v of [0.1, 0.35, 0.8]) {
      expect(periodicFbm(4, 4, 9, 0, v)).toBeCloseTo(periodicFbm(4, 4, 9, 1, v), 10);
      expect(periodicFbm(4, 6, 9, 0.3, 0)).toBeCloseTo(periodicFbm(4, 6, 9, 0.3, 1), 10);
    }
    const a = periodicFbm(5, 5, 3, 0.21, 0.63, 3);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(1);
  });

  it('caches DataTextures per name and clears on demand', () => {
    clearSurfaceCache();
    const a = getSurface('bark');
    const b = getSurface('bark');
    expect(a).toBe(b);
    expect(a.isDataTexture).toBe(true);
    expect(a.wrapS).toBe(1000); // THREE.RepeatWrapping
    expect(a.wrapT).toBe(1000);
    expect(a.colorSpace).toBe(''); // NoColorSpace
    const size = a.image.width;
    expect([128, 256]).toContain(size);
    expect(a.image.data.length).toBe(size * size * 4);
    clearSurfaceCache();
    const c = getSurface('bark');
    expect(c).not.toBe(a);
    clearSurfaceCache();
  });
});
