import { describe, test, expect } from 'vitest';
import { canGlide, canClimb, shouldSwimRespawn, staminaTick, STAMINA, DODGE } from './traversal.js';

describe('traversal rules', () => {
  test('canGlide requires airborne, not climbing/swimming, and falling', () => {
    expect(canGlide({ grounded: false, climbing: false, swimming: false, vy: -2 })).toBe(true);
    expect(canGlide({ grounded: true, climbing: false, swimming: false, vy: -2 })).toBe(false);
    expect(canGlide({ grounded: false, climbing: true, swimming: false, vy: -2 })).toBe(false);
    expect(canGlide({ grounded: false, climbing: false, swimming: true, vy: -2 })).toBe(false);
    expect(canGlide({ grounded: false, climbing: false, swimming: false, vy: 3 })).toBe(false);
  });

  test('canClimb needs a steep slope, moving into it, and stamina', () => {
    expect(canClimb({ grounded: true, slope: 0.7, movingIntoSlope: true, stamina: 5 })).toBe(true);
    expect(canClimb({ grounded: true, slope: 0.6, movingIntoSlope: true, stamina: 5 })).toBe(false);
    expect(canClimb({ grounded: true, slope: 0.9, movingIntoSlope: true, stamina: 0 })).toBe(false);
    expect(canClimb({ grounded: true, slope: 0.9, movingIntoSlope: false, stamina: 5 })).toBe(false);
    expect(canClimb({ grounded: false, slope: 0.9, movingIntoSlope: true, stamina: 5 })).toBe(false);
  });

  test('swim respawn only when out of stamina over deep water', () => {
    expect(shouldSwimRespawn({ stamina: 0, waterDepth: 2 })).toBe(true);
    expect(shouldSwimRespawn({ stamina: 0, waterDepth: 0.5 })).toBe(false);
    expect(shouldSwimRespawn({ stamina: 12, waterDepth: 3 })).toBe(false);
  });
});

describe('stamina', () => {
  test('constants match spec', () => {
    expect(STAMINA).toMatchObject({ max: 100, sprint: 15, glide: 12, climb: 10, swim: 8, dodge: 25, regen: 25, regenDelay: 0.8 });
    expect(DODGE).toMatchObject({ tapMax: 0.25, duration: 0.35, iframes: 0.25, cost: 25 });
    // 0.35 s dash with a 1.0 -> 0.55 speed falloff averages 0.775: ~5 m per spec.
    const dashDistance = DODGE.speed * DODGE.duration * 0.775;
    expect(dashDistance).toBeGreaterThan(4.5);
    expect(dashDistance).toBeLessThan(5.5);
  });

  test('drains linearly, waits 0.8 s after use, then regenerates 25/s up to 100', () => {
    expect(STAMINA.sprint).toBe(15);
    let r = staminaTick(50, 15, 1, 0);
    expect(r.stamina).toBe(35);
    r = staminaTick(35, 0, 0.5, 0.2); // only 0.3 s since use: still in delay
    expect(r.stamina).toBe(35);
    r = staminaTick(35, 0, 0.3, 0.5); // within delay
    expect(r.stamina).toBe(35);
    r = staminaTick(0, 0, 0.8, 0); // exactly the delay: no regen yet
    expect(r.stamina).toBe(0);
    r = staminaTick(0, 0, 1.0, 0); // 0.8 s delay + 0.2 s regen
    expect(r.stamina).toBeCloseTo(5, 5);
    r = staminaTick(99, 0, 1, 5);
    expect(r.stamina).toBe(100);
    r = staminaTick(20, 25, 1, 0); // dodge-style burst drain clamps at 0
    expect(r.stamina).toBe(0);
  });
});
