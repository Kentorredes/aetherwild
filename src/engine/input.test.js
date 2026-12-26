import { describe, expect, it } from 'vitest';
import { createInput } from './input.js';

function fakeEnv() {
  const docListeners = {};
  const winListeners = {};
  const canvas = { addEventListener() {} };
  const doc = { pointerLockElement: null, addEventListener: (t, f) => { docListeners[t] = f; }, exitPointerLock() {} };
  const win = { addEventListener: (t, f) => { winListeners[t] = f; } };
  const input = createInput(canvas, doc, win);
  return { input, doc, docListeners, canvas };
}

describe('input virtual layer', () => {
  it('holds virtual keys without touching physical keys', () => {
    const { input } = fakeEnv();
    input.setVirtualKey('ShiftLeft', true);
    expect(input.isDown('ShiftLeft')).toBe(true);
    expect(input.keys.has('ShiftLeft')).toBe(false);
    expect(input.consumePressed('ShiftLeft')).toBe(true);
    input.setVirtualKey('ShiftLeft', true); // already held: no new press
    expect(input.justPressed('ShiftLeft')).toBe(false);
    input.setVirtualKey('ShiftLeft', false);
    expect(input.isDown('ShiftLeft')).toBe(false);
  });
  it('pulses taps and clicks once', () => {
    const { input } = fakeEnv();
    input.tapVirtual('Space');
    expect(input.consumePressed('Space')).toBe(true);
    expect(input.consumePressed('Space')).toBe(false);
    expect(input.isDown('Space')).toBe(false);
    input.virtualClick(0);
    expect(input.justClicked(0)).toBe(true);
    expect(input.justClicked(0)).toBe(false);
    expect(input.justClicked(1)).toBe(false);
  });
  it('accumulates touch look deltas in their own channel until endFrame and keeps the axis', () => {
    const { input } = fakeEnv();
    input.setAxis(0.5, 1);
    input.addLook(10, -4); input.addLook(10, -4);
    expect(input.touchLookDelta.dx).toBe(20); expect(input.touchLookDelta.dy).toBe(-8);
    // Touch drags must never leak into the mouse channel (mouse sensitivity is desktop-only).
    expect(input.mouse.dx).toBe(0); expect(input.mouse.dy).toBe(0);
    input.endFrame();
    expect(input.touchLookDelta.dx).toBe(0); expect(input.touchLookDelta.dy).toBe(0);
    expect(input.axis).toEqual({ x: 0.5, y: 1 });
  });
  it('clear drops pending touch look deltas too', () => {
    const { input } = fakeEnv();
    input.addLook(30, 12);
    input.clear();
    expect(input.touchLookDelta).toEqual({ dx: 0, dy: 0 });
  });
  it('lookActive is pointer lock or touchLook', () => {
    const { input, doc, docListeners, canvas } = fakeEnv();
    expect(input.lookActive).toBe(false);
    input.touchLook = true;
    expect(input.lookActive).toBe(true);
    input.touchLook = false;
    doc.pointerLockElement = canvas;
    docListeners.pointerlockchange();
    expect(input.locked).toBe(true);
    expect(input.lookActive).toBe(true);
  });
  it('clear releases virtual keys, axis, presses and clicks but keeps touchLook', () => {
    const { input } = fakeEnv();
    input.touchLook = true;
    input.setVirtualKey('ShiftLeft', true);
    input.setAxis(1, 0);
    input.tapVirtual('Space'); input.virtualClick(0);
    input.keys.add('KeyW');
    input.clear();
    expect(input.isDown('ShiftLeft')).toBe(false);
    expect(input.isDown('KeyW')).toBe(false);
    expect(input.axis).toEqual({ x: 0, y: 0 });
    expect(input.justPressed('Space')).toBe(false);
    expect(input.justClicked(0)).toBe(false);
    expect(input.touchLook).toBe(true);
  });
});
