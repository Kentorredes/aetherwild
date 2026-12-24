import { describe, test, expect } from 'vitest';
import { isWeakened, captureChance, pickCaptureTarget, WEAKEN_THRESHOLD, ELITE_THRESHOLD, CAPTURE_RANGE, CAPTURE_CONE } from './capture.js';

describe('capture rules', () => {
  test('weaken thresholds are 35% normal and 20% elite', () => {
    expect(WEAKEN_THRESHOLD).toBe(0.35);
    expect(ELITE_THRESHOLD).toBe(0.2);
    expect(isWeakened(35, 100, false)).toBe(true);
    expect(isWeakened(36, 100, false)).toBe(false);
    expect(isWeakened(20, 100, true)).toBe(true);
    expect(isWeakened(21, 100, true)).toBe(false);
    expect(isWeakened(0, 100, false)).toBe(true);
  });
  test('capture chance follows the formula and is clamped to [0.05, 0.95]', () => {
    expect(CAPTURE_RANGE).toBe(18);
    expect(CAPTURE_CONE).toBeCloseTo(Math.cos((35 * Math.PI) / 180), 6);
    expect(captureChance(100, 100, false)).toBeCloseTo(0.15, 5);
    expect(captureChance(0, 100, false)).toBeCloseTo(0.9, 5);
    expect(captureChance(35, 100, false)).toBeCloseTo(0.6375, 4);
    expect(captureChance(20, 100, true)).toBeCloseTo(0.55, 4);
    expect(captureChance(100, 100, true)).toBe(0.05);
    expect(captureChance(-50, 100, false)).toBe(0.9);
    expect(captureChance(100, 100, true)).toBeGreaterThanOrEqual(0.05);
  });
  test('pickCaptureTarget needs a living, weakened target in range and in front, and prefers weakened', () => {
    const me = { x: 0, z: 0 };
    const fwd = { x: 0, z: -1 };
    const alive = { pos: { x: 0, z: -8 }, weakened: true, alive: true, id: 'a' };
    const behind = { pos: { x: 0, z: 8 }, weakened: true, alive: true, id: 'b' };
    const far = { pos: { x: 0, z: -30 }, weakened: true, alive: true, id: 'c' };
    const dead = { pos: { x: 0, z: -5 }, weakened: true, alive: false, id: 'd' };
    const strong = { pos: { x: 1, z: -4 }, weakened: false, alive: true, id: 'e' };
    expect(pickCaptureTarget(me, fwd, [behind, far, dead, strong, alive])?.id).toBe('a');
    expect(pickCaptureTarget(me, fwd, [strong])).toBeNull();
    expect(pickCaptureTarget(me, fwd, [])).toBeNull();
    // a weakened target further away beats a non-weakened one (none here) and dead is ignored
    const closeGood = { pos: { x: 0, z: -3 }, weakened: true, alive: true, id: 'f' };
    expect(pickCaptureTarget(me, fwd, [alive, closeGood])?.id).toBe('f');
  });
});
