// Per-species movement profiles: how each creature accelerates, turns, jumps, glides,
// climbs, swims and dodges. Pure data + math (no Three.js, no DOM) so it runs in unit tests.
// Cindercub's profile is the spec baseline (design doc 2026-12-24 §7.4).
import { DODGE } from './traversal.js';
import { clamp } from '../engine/math.js';

export const HANDLING_BY_SPECIES = Object.freeze({
  sparkit: Object.freeze({ accel: 20, brake: 18, turn: 16, airControl: 6, sprintFactor: 1.58, jumpPeak: 1.95, gravity: 21, glideSpeed: 8.8, glideSink: 2.7, climbSpeed: 3.6, swimSpeed: 3.7, dodgeSpeed: 20.4, stepInterval: 0.22 }),
  mizzlet: Object.freeze({ accel: 18, brake: 15, turn: 15, airControl: 6, sprintFactor: 1.58, jumpPeak: 2.0, gravity: 19, glideSpeed: 9.8, glideSink: 1.7, climbSpeed: 3.2, swimSpeed: 4.2, dodgeSpeed: 19.4, stepInterval: 0.30 }),
  breezle: Object.freeze({ accel: 15, brake: 13, turn: 13.5, airControl: 5, sprintFactor: 1.58, jumpPeak: 2.0, gravity: 20, glideSpeed: 10.6, glideSink: 1.8, climbSpeed: 3.4, swimSpeed: 3.6, dodgeSpeed: 19.6, stepInterval: 0.25 }),
  glimmoth: Object.freeze({ accel: 17, brake: 15, turn: 14, airControl: 6, sprintFactor: 1.56, jumpPeak: 2.05, gravity: 18.5, glideSpeed: 10.2, glideSink: 1.6, climbSpeed: 3.1, swimSpeed: 3.2, dodgeSpeed: 18.8, stepInterval: 0.30 }),
  chillop: Object.freeze({ accel: 13, brake: 12, turn: 11, airControl: 4.5, sprintFactor: 1.55, jumpPeak: 1.7, gravity: 23, glideSpeed: 8.6, glideSink: 2.3, climbSpeed: 2.8, swimSpeed: 3.9, dodgeSpeed: 17.6, stepInterval: 0.28 }),
  cindercub: Object.freeze({ accel: 12, brake: 12, turn: 11, airControl: 4, sprintFactor: 1.5625, jumpPeak: 1.8, gravity: 22, glideSpeed: 9, glideSink: 2.4, climbSpeed: 3.0, swimSpeed: 3.5, dodgeSpeed: 18.4, stepInterval: 0.32 }),
  glacierne: Object.freeze({ accel: 9, brake: 8, turn: 7.5, airControl: 3.5, sprintFactor: 1.48, jumpPeak: 1.62, gravity: 23.5, glideSpeed: 9.6, glideSink: 2.0, climbSpeed: 2.7, swimSpeed: 3.3, dodgeSpeed: 16.8, stepInterval: 0.42 }),
  cinderox: Object.freeze({ accel: 7, brake: 6, turn: 6.5, airControl: 3, sprintFactor: 1.5, jumpPeak: 1.5, gravity: 24.5, glideSpeed: 8.0, glideSink: 3.2, climbSpeed: 2.4, swimSpeed: 3.0, dodgeSpeed: 16.0, stepInterval: 0.40 }),
  voltaroc: Object.freeze({ accel: 9, brake: 8, turn: 8, airControl: 4, sprintFactor: 1.55, jumpPeak: 1.85, gravity: 21, glideSpeed: 10.8, glideSink: 1.9, climbSpeed: 2.9, swimSpeed: 3.4, dodgeSpeed: 17.6, stepInterval: 0.36 }),
  bouldrin: Object.freeze({ accel: 6, brake: 5, turn: 5.5, airControl: 2.8, sprintFactor: 1.45, jumpPeak: 1.42, gravity: 25, glideSpeed: 6.8, glideSink: 4.0, climbSpeed: 2.3, swimSpeed: 2.4, dodgeSpeed: 14.6, stepInterval: 0.46 }),
  runewarden: Object.freeze({ accel: 4.5, brake: 3.8, turn: 4.2, airControl: 2.2, sprintFactor: 1.40, jumpPeak: 1.32, gravity: 26, glideSpeed: 6.2, glideSink: 4.4, climbSpeed: 2.0, swimSpeed: 2.0, dodgeSpeed: 13.6, stepInterval: 0.52 }),
});

export const DEFAULT_HANDLING = HANDLING_BY_SPECIES.cindercub;

export function handlingFor(speciesId) {
  return HANDLING_BY_SPECIES[speciesId] || DEFAULT_HANDLING;
}

/** Upward impulse that reaches h.jumpPeak under h.gravity. */
export function jumpVelocity(h = DEFAULT_HANDLING) {
  return Math.sqrt(2 * h.gravity * h.jumpPeak);
}

/** Ground distance covered by a dodge (1.0 -> 0.55 falloff over DODGE.duration). */
export function dashDistance(h = DEFAULT_HANDLING) {
  return h.dodgeSpeed * DODGE.duration * 0.775;
}

export function sprintSpeed(runSpeed, h = DEFAULT_HANDLING) {
  return runSpeed * h.sprintFactor;
}

export function glideTurn(h = DEFAULT_HANDLING) {
  return clamp(h.turn * 0.24, 1.6, 3.0);
}

/** Idle wander speed for wild creatures, scaled with how sprightly the species is. */
export function wanderSpeed(h = DEFAULT_HANDLING) {
  return 1.25 * clamp(h.accel / 12, 0.5, 1.25);
}
