// Touch controls for phones: floating joystick on the left, drag-to-look on the rest of the
// screen, action cluster on the right. The layer only feeds the existing input object
// (virtual keys, virtual clicks, an analog axis and look deltas) so gameplay code is shared
// with the keyboard/mouse path. Created only on touch devices; desktop is untouched.
import { el } from './dom.js';
import { svgIcon } from './icons.js';
import {
  resolveTouchMode, stickAxis, clampOrigin, STICK_RADIUS, STICK_ORIGIN_MARGIN, ATTACK_REPEAT,
} from '../engine/touchMath.js';

const STICK_TRAVEL = STICK_RADIUS - 20; // knob centre stays inside the 112 px base ring

export function createTouch(ctx) {
  const enabled = resolveTouchMode();
  if (!enabled) return { enabled: false, root: null, rotate: null, setVisible() {}, release() {} };

  const doc = document;
  const input = ctx.input;
  doc.documentElement.classList.add('touch');
  input.touchLook = true;

  const playing = () => ctx.store.get().mode === 'playing';
  const parent = ctx.ui || doc.getElementById('ui');

  // ----------------------------------------------------------------- DOM
  const root = el('div', { class: 'touch-ui', dataset: { visible: 'false' } });

  // Floating joystick (left 42% of the viewport).
  const knob = el('div', { class: 'touch-stick-knob' });
  const stickBase = el('div', { class: 'touch-stick-base' }, knob);
  const stickZone = el('div', { class: 'touch-stick-zone', 'aria-hidden': 'true' }, stickBase);

  // Action cluster (bottom right) + menu buttons (top right).
  let attackTimer = null;
  let sprintOn = false;

  function stopAttack() {
    if (attackTimer != null) { clearInterval(attackTimer); attackTimer = null; }
  }

  const attackBtn = makeButton('t-attack', 'attack', 'Attack', 'sword', 40, () => {
    stopAttack();
    input.virtualClick(0);
    attackTimer = setInterval(() => { if (playing()) input.virtualClick(0); }, ATTACK_REPEAT * 1000);
  }, () => stopAttack());
  const jumpBtn = makeButton('t-jump', 'jump', 'Jump / Glide', 'wing', 28, () => input.tapVirtual('Space'));
  const dodgeBtn = makeButton('t-dodge', 'dodge', 'Dodge', 'dash', 26, () => input.tapVirtual('TouchDodge'));
  const sprintBtn = makeButton('t-sprint', 'sprint', 'Sprint', 'wind', 24, () => setSprint(!sprintOn));
  const actions = el('div', { class: 'touch-actions' }, sprintBtn, dodgeBtn, jumpBtn, attackBtn);

  const partyBtn = makeButton('t-party', 'party', 'Party', 'party', 22, () => { release(); ctx.goMode('partyMenu'); });
  const pauseBtn = makeButton('t-pause', 'pause', 'Pause', 'pause', 22, () => { release(); ctx.goMode('pause'); });
  const menu = el('div', { class: 'touch-menu' }, partyBtn, pauseBtn);

  root.append(stickZone, actions, menu);
  parent.appendChild(root);

  // Portrait overlay lives outside .touch-ui so it stays up while play is paused.
  const rotate = el('div', { class: 'touch-rotate', role: 'status' },
    el('div', { class: 'touch-rotate-icon', html: svgIcon('swap', 34) }),
    el('p', {}, 'Rotate your phone — Aetherwild plays in landscape'),
  );
  parent.appendChild(rotate);

  // ----------------------------------------------------------------- Buttons
  function makeButton(cls, name, label, icon, size, onDown, onUp) {
    const btn = el('button', {
      type: 'button', class: `t-btn ${cls}`, 'data-touch': name, 'aria-label': label, html: svgIcon(icon, size),
    });
    let pid = null;
    const end = (e) => {
      if (pid == null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== pid) return;
      pid = null;
      btn.classList.remove('pressed');
      onUp?.(btn);
    };
    // Cancel the browser's compatibility mouse events for touches on the button. Without this a
    // tap that opens a menu on pointerdown (Party/Pause) would fire its synthetic click on the
    // screen that just appeared under the finger (e.g. Resume, same top-right spot) and close it.
    btn.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    btn.addEventListener('pointerdown', (e) => {
      if (pid != null || !playing()) return;
      e.preventDefault();
      pid = e.pointerId;
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      btn.classList.add('pressed');
      onDown?.(btn, e);
    });
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
    btn._touchEnd = () => end();
    return btn;
  }

  function setSprint(on) {
    sprintOn = !!on;
    input.setVirtualKey('ShiftLeft', sprintOn);
    sprintBtn.classList.toggle('on', sprintOn);
    sprintBtn.setAttribute('aria-pressed', sprintOn ? 'true' : 'false');
  }

  // ----------------------------------------------------------------- Joystick
  let stickId = null;
  let origin = { x: 0, y: 0 };

  function moveKnob(dx, dy) {
    const len = Math.hypot(dx, dy);
    const k = len > STICK_TRAVEL ? STICK_TRAVEL / len : 1;
    knob.style.transform = `translate(-50%, -50%) translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`;
  }

  function endStick() {
    if (stickId != null) {
      const id = stickId;
      stickId = null;
      try { if (stickZone.hasPointerCapture?.(id)) stickZone.releasePointerCapture(id); } catch { /* ignore */ }
    }
    input.setAxis(0, 0);
    stickZone.classList.remove('held');
  }

  stickZone.addEventListener('pointerdown', (e) => {
    if (stickId != null || !playing()) return;
    e.preventDefault();
    stickId = e.pointerId;
    try { stickZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    origin = clampOrigin(e.clientX, e.clientY, window.innerWidth, window.innerHeight, STICK_ORIGIN_MARGIN);
    stickBase.style.left = `${origin.x}px`;
    stickBase.style.top = `${origin.y}px`;
    moveKnob(0, 0);
    stickZone.classList.add('held');
    input.setAxis(0, 0);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    e.preventDefault();
    const dx = e.clientX - origin.x, dy = e.clientY - origin.y;
    const a = stickAxis(dx, dy);
    input.setAxis(a.x, a.y);
    moveKnob(dx, dy);
  });
  const stickUp = (e) => { if (e.pointerId === stickId) endStick(); };
  stickZone.addEventListener('pointerup', stickUp);
  stickZone.addEventListener('pointercancel', stickUp);
  stickZone.addEventListener('lostpointercapture', stickUp);

  // ----------------------------------------------------------------- Drag-to-look
  // Touches that start on the canvas (not on the joystick zone or a button) turn the camera.
  // preventDefault on touchstart also stops the browser from synthesising mouse clicks, so
  // a look drag can never fire an attack or request pointer lock.
  const canvas = ctx.view?.renderer?.domElement ?? doc.getElementById('game');
  const lookTouches = new Map();
  function onTouchStart(e) {
    e.preventDefault();
    if (!playing()) return;
    for (const t of e.changedTouches) lookTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
  }
  function onTouchMove(e) {
    e.preventDefault();
    if (!playing()) return;
    for (const t of e.changedTouches) {
      const prev = lookTouches.get(t.identifier);
      if (!prev) continue;
      input.addLook(t.clientX - prev.x, t.clientY - prev.y);
      prev.x = t.clientX;
      prev.y = t.clientY;
    }
  }
  function onTouchEnd(e) {
    e.preventDefault();
    for (const t of e.changedTouches) lookTouches.delete(t.identifier);
  }
  canvas?.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas?.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas?.addEventListener('touchend', onTouchEnd, { passive: false });
  canvas?.addEventListener('touchcancel', onTouchEnd, { passive: false });

  // ----------------------------------------------------------------- Release
  function release() {
    endStick();
    stopAttack();
    setSprint(false);
    lookTouches.clear();
    for (const b of root.querySelectorAll('.t-btn')) {
      b.classList.remove('pressed');
      b._touchEnd?.();
    }
  }

  function setVisible(v) {
    const on = !!v;
    root.dataset.visible = on ? 'true' : 'false';
    if (!on) release();
  }

  // Never leave virtual input stuck when the app loses focus or is backgrounded.
  window.addEventListener('blur', release);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') release(); });

  // Portrait is not playable: pause (once) so nothing hurts the player behind the overlay.
  const portrait = window.matchMedia('(orientation: portrait)');
  const onOrientation = () => {
    if (portrait.matches && playing()) {
      release();
      ctx.goMode('pause');
    }
  };
  if (portrait.addEventListener) portrait.addEventListener('change', onOrientation);
  else portrait.addListener?.(onOrientation);

  return { enabled: true, root, rotate, setVisible, release };
}
