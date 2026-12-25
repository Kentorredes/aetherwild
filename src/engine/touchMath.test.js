import { describe, expect, it } from 'vitest';
import { resolveTouchMode, stickAxis, clampOrigin, STICK_RADIUS } from './touchMath.js';

describe('resolveTouchMode', () => {
  it('honours ?touch=1 and ?touch=0 over hardware detection', () => {
    expect(resolveTouchMode({ search: '?touch=1', maxTouchPoints: 0, coarse: false, ontouch: false })).toBe(true);
    expect(resolveTouchMode({ search: '?touch=0', maxTouchPoints: 5, coarse: true, ontouch: true })).toBe(false);
    expect(resolveTouchMode({ search: '?roster', maxTouchPoints: 0, coarse: false, ontouch: false })).toBe(false);
  });
  it('detects a touch device from any signal', () => {
    expect(resolveTouchMode({ search: '', maxTouchPoints: 5, coarse: false, ontouch: false })).toBe(true);
    expect(resolveTouchMode({ search: '', maxTouchPoints: 0, coarse: true, ontouch: false })).toBe(true);
    expect(resolveTouchMode({ search: '', maxTouchPoints: 0, coarse: false, ontouch: true })).toBe(true);
  });
});

describe('stickAxis', () => {
  it('maps screen up to forward (+y) and right to +x', () => {
    expect(stickAxis(0, -STICK_RADIUS)).toEqual({ x: 0, y: 1 });
    expect(stickAxis(STICK_RADIUS, 0)).toEqual({ x: 1, y: 0 });
    expect(stickAxis(0, STICK_RADIUS)).toEqual({ x: 0, y: -1 });
  });
  it('keeps direction on diagonals and clamps to the unit circle', () => {
    const d = stickAxis(100, -100);
    expect(d.x).toBeCloseTo(Math.SQRT1_2, 3);
    expect(d.y).toBeCloseTo(Math.SQRT1_2, 3);
    expect(stickAxis(200, 0)).toEqual({ x: 1, y: 0 });
  });
  it('scales with deflection past the deadzone', () => {
    const p = stickAxis(28, -28); // 39.6 px of 56 = 0.707
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(0.707, 2);
  });
  it('returns zero inside the deadzone or at rest', () => {
    expect(stickAxis(8, -8)).toEqual({ x: 0, y: 0 }); // 11.3 px = 0.20 of radius, inside 0.25
    expect(stickAxis(0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('clampOrigin', () => {
  it('keeps the stick origin a margin inside the viewport', () => {
    expect(clampOrigin(10, 10, 800, 400)).toEqual({ x: 72, y: 72 });
    expect(clampOrigin(790, 390, 800, 400)).toEqual({ x: 728, y: 328 });
    expect(clampOrigin(300, 200, 800, 400)).toEqual({ x: 300, y: 200 });
  });
});
