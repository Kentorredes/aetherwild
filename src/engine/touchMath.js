// Pure touch-control constants and mapping helpers. No DOM, no Three.js —
// unit-testable in Node and shared by the input layer, the touch UI and the renderer preset.

export const STICK_RADIUS = 56;
export const STICK_DEADZONE = 0.25;
export const TOUCH_LOOK_GAIN = 0.0055;
export const ATTACK_REPEAT = 0.32;
export const STICK_ORIGIN_MARGIN = 72;

/**
 * Decides whether touch controls are active: `?touch=1` forces on, `?touch=0` forces off,
 * otherwise any touch hardware signal counts. All inputs may be omitted; defaults read the
 * browser globals when they exist (so the function is safe to call in Node).
 */
export function resolveTouchMode(env = {}) {
  const hasWindow = typeof window !== 'undefined';
  const hasNavigator = typeof navigator !== 'undefined';
  const search = env.search ?? (hasWindow ? window.location?.search ?? '' : '');
  if (/(?:^|[?&])touch=1(?:&|$)/.test(search)) return true;
  if (/(?:^|[?&])touch=0(?:&|$)/.test(search)) return false;
  const maxTouchPoints = env.maxTouchPoints ?? (hasNavigator ? navigator.maxTouchPoints ?? 0 : 0);
  const coarse = env.coarse ?? (hasWindow && typeof window.matchMedia === 'function'
    ? !!window.matchMedia('(pointer: coarse)').matches
    : false);
  const ontouch = env.ontouch ?? (hasWindow ? 'ontouchstart' in window : false);
  return maxTouchPoints > 0 || coarse || ontouch;
}

/**
 * Maps a stick offset (screen px: +x right, +y down) to a movement axis (+x right, +y forward).
 * Zero inside the deadzone; otherwise the direction on the unit circle scaled by deflection
 * (capped at 1). `radius` is the full-deflection distance in px.
 */
export function stickAxis(dx, dy, radius = STICK_RADIUS, deadzone = STICK_DEADZONE) {
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  const mag = len / radius;
  if (mag < deadzone) return { x: 0, y: 0 };
  const m = Math.min(1, mag);
  // `+ 0` folds -0 into 0 so axis values compare cleanly and never leak a signed zero.
  return { x: (dx / len) * m + 0, y: (-dy / len) * m + 0 };
}

/** Clamps a floating stick origin so the stick stays `margin` px clear of every viewport edge. */
export function clampOrigin(x, y, width, height, margin = STICK_ORIGIN_MARGIN) {
  const cx = width >= margin * 2 ? Math.min(Math.max(x, margin), width - margin) : width / 2;
  const cy = height >= margin * 2 ? Math.min(Math.max(y, margin), height - margin) : height / 2;
  return { x: cx, y: cy };
}
