import { describe, test, expect } from 'vitest';
import { DEFAULT_HANDLING, HANDLING_BY_SPECIES, handlingFor, jumpVelocity, dashDistance, sprintSpeed, glideTurn, wanderSpeed } from './handling.js';
import { SPECIES_IDS, SPECIES } from '../data/species.js';

const FIELDS = ['accel', 'brake', 'turn', 'airControl', 'sprintFactor', 'jumpPeak', 'gravity', 'glideSpeed', 'glideSink', 'climbSpeed', 'swimSpeed', 'dodgeSpeed', 'stepInterval'];
const BOUNDS = {
  accel: [4.5, 20], brake: [3.8, 18], turn: [4.2, 16], airControl: [2.2, 6], sprintFactor: [1.4, 1.58],
  jumpPeak: [1.3, 2.1], gravity: [18.5, 26], glideSpeed: [6.2, 10.8], glideSink: [1.6, 4.4],
  climbSpeed: [2.0, 3.6], swimSpeed: [2.0, 4.2], dodgeSpeed: [13.6, 20.4], stepInterval: [0.22, 0.52],
};

describe('handling profiles', () => {
  test('every species has a complete profile inside the documented ranges', () => {
    for (const id of SPECIES_IDS) {
      const h = HANDLING_BY_SPECIES[id];
      expect(h, id).toBeTruthy();
      for (const f of FIELDS) {
        expect(Number.isFinite(h[f]), `${id}.${f}`).toBe(true);
        expect(h[f], `${id}.${f}`).toBeGreaterThanOrEqual(BOUNDS[f][0]);
        expect(h[f], `${id}.${f}`).toBeLessThanOrEqual(BOUNDS[f][1]);
      }
    }
    expect(handlingFor('nope')).toBe(DEFAULT_HANDLING);
  });

  test('cindercub equals the spec baseline', () => {
    const h = handlingFor('cindercub');
    expect(h).toMatchObject({ accel: 12, brake: 12, turn: 11, airControl: 4, sprintFactor: 1.5625, jumpPeak: 1.8, gravity: 22, glideSpeed: 9, glideSink: 2.4, climbSpeed: 3, swimSpeed: 3.5, dodgeSpeed: 18.4, stepInterval: 0.32 });
    expect(sprintSpeed(SPECIES.cindercub.stats.speed, h)).toBeCloseTo(10, 5);
    expect(jumpVelocity(h)).toBeCloseTo(8.9, 1);
    expect(dashDistance(h)).toBeGreaterThan(4.5);
    expect(dashDistance(h)).toBeLessThan(5.5);
    expect(glideTurn(h)).toBeCloseTo(2.64, 2);
  });

  test('heavy species are strictly heavier than light ones', () => {
    const light = ['sparkit', 'mizzlet', 'glimmoth'].map(handlingFor);
    for (const id of ['runewarden', 'bouldrin']) {
      const hv = handlingFor(id);
      for (const lv of light) {
        for (const f of ['accel', 'brake', 'turn', 'jumpPeak', 'glideSpeed', 'climbSpeed', 'swimSpeed', 'dodgeSpeed']) {
          expect(hv[f], `${id}.${f}`).toBeLessThan(lv[f]);
        }
        expect(hv.gravity).toBeGreaterThan(lv.gravity);
        expect(hv.stepInterval).toBeGreaterThan(lv.stepInterval);
      }
    }
    // Elites are heavier than their base archetype.
    expect(handlingFor('cinderox').accel).toBeLessThan(handlingFor('cindercub').accel);
    expect(handlingFor('glacierne').accel).toBeLessThan(handlingFor('chillop').accel);
    expect(handlingFor('runewarden').turn).toBeLessThan(handlingFor('bouldrin').turn);
  });

  test('every species is responsive enough', () => {
    for (const id of SPECIES_IDS) {
      const h = handlingFor(id);
      const run = SPECIES[id].stats.speed;
      expect(3 / h.turn, `${id} reverse time`).toBeLessThanOrEqual(0.9);
      expect(3 / h.accel, `${id} spin-up time`).toBeLessThanOrEqual(0.72);
      expect(run / h.brake, `${id} stop distance`).toBeLessThanOrEqual(2.5);
    }
  });

  test('jump peaks and dash distances stay inside their bands for every species', () => {
    for (const id of SPECIES_IDS) {
      const h = handlingFor(id);
      const v = jumpVelocity(h);
      expect((v * v) / (2 * h.gravity)).toBeCloseTo(h.jumpPeak, 6);
      expect(h.jumpPeak).toBeGreaterThanOrEqual(1.3);
      expect(h.jumpPeak).toBeLessThanOrEqual(2.1);
      expect(dashDistance(h), id).toBeGreaterThanOrEqual(3.5);
      expect(dashDistance(h), id).toBeLessThanOrEqual(6.0);
    }
    expect(wanderSpeed(handlingFor('sparkit'))).toBeGreaterThan(wanderSpeed(handlingFor('runewarden')));
  });
});
