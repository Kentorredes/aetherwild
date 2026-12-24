import { describe, test, expect } from 'vitest';
import { clamp, lerp, damp, smoothstep, angleDelta, dampAngle, mulberry32, fbm2, maxFrameDelta, TAU } from './math.js';

describe('math', () => {
  test('maxFrameDelta clamps hitches to 0.05 and rejects negatives', () => {
    expect(maxFrameDelta(5)).toBe(0.05);
    expect(maxFrameDelta(-1)).toBe(0);
    expect(maxFrameDelta(0.016)).toBe(0.016);
  });
  test('mulberry32 is deterministic and fbm2 is stable', () => {
    expect(mulberry32(7)()).toBe(mulberry32(7)());
    expect(fbm2(3.2, -1.4, 11)).toBe(fbm2(3.2, -1.4, 11));
    expect(typeof fbm2(3.2, -1.4, 11)).toBe('number');
    expect(fbm2(3.2, -1.4, 11)).toBeGreaterThanOrEqual(-1.001);
    expect(fbm2(3.2, -1.4, 11)).toBeLessThanOrEqual(1.001);
  });
  test('angleDelta takes the short way round', () => {
    expect(angleDelta(3.0, -3.0)).toBeCloseTo(0.2832, 3);
    expect(angleDelta(0, Math.PI * 2)).toBeCloseTo(0, 5);
  });
  test('clamp, lerp, damp, smoothstep basics', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(lerp(2, 4, 0.25)).toBe(2.5);
    expect(smoothstep(0, 10, 5)).toBeCloseTo(0.5, 5);
    expect(damp(0, 10, 5, 1)).toBeCloseTo(9.93, 1);
    expect(dampAngle(0, 0.5, 200, 1)).toBeCloseTo(0.5, 5);
    expect(dampAngle(3.0, -3.0, 500, 1)).toBeCloseTo(3.0 + angleDelta(3.0, -3.0), 3);
    expect(TAU).toBeCloseTo(Math.PI * 2, 10);
  });
});
