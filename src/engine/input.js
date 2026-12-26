// Keyboard + mouse + pointer-lock input. Uses KeyboardEvent.code throughout.
export function createInput(canvas, doc = document, win = window) {
  const keysDown = new Set();
  const virtualKeys = new Set();
  const axis = { x: 0, y: 0 };
  const pressed = new Set();
  const clicked = new Set();
  const mouse = { dx: 0, dy: 0, wheel: 0, x: 0, y: 0, buttons: 0 };
  // Touch drag-to-look keeps its own delta channel so pointer-locked mouse look on a
  // touch-capable laptop keeps the desktop sensitivity while finger drags use the touch gain.
  const touchLookDelta = { dx: 0, dy: 0 };
  const lockCbs = [];
  const lockLostCbs = [];
  let locked = false;
  let lockRequested = false;

  const PREVENT = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyF', 'KeyE', 'KeyQ']);

  function onKeyDown(e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (PREVENT.has(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey) e.preventDefault();
    if (e.repeat) return;
    keysDown.add(e.code);
    pressed.add(e.code);
  }
  function onKeyUp(e) {
    keysDown.delete(e.code);
  }
  function onBlur() {
    keysDown.clear();
    mouse.buttons = 0;
  }
  function onMouseMove(e) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    if (locked) {
      mouse.dx += e.movementX || 0;
      mouse.dy += e.movementY || 0;
    }
  }
  function onMouseDown(e) {
    mouse.buttons = e.buttons;
    clicked.add(e.button);
    if (e.target === canvas && !locked) requestLock();
  }
  function onMouseUp(e) {
    mouse.buttons = e.buttons;
  }
  function onWheel(e) {
    mouse.wheel += Math.sign(e.deltaY);
  }
  function onContext(e) {
    if (e.target === canvas) e.preventDefault();
  }
  function onPointerLockChange() {
    const nowLocked = doc.pointerLockElement === canvas;
    if (nowLocked === locked) return;
    const was = locked;
    locked = nowLocked;
    if (!locked) mouse.buttons = 0;
    for (const cb of lockCbs) cb(locked);
    if (was && !locked) for (const cb of lockLostCbs) cb();
  }
  function onPointerLockError() {
    lockRequested = false;
  }

  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);
  doc.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  win.addEventListener('mouseup', onMouseUp);
  win.addEventListener('wheel', onWheel, { passive: true });
  canvas.addEventListener('contextmenu', onContext);
  doc.addEventListener('pointerlockchange', onPointerLockChange);
  doc.addEventListener('pointerlockerror', onPointerLockError);

  function requestLock() {
    if (locked || lockRequested) return;
    lockRequested = true;
    try {
      const p = canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => { lockRequested = false; });
    } catch {
      lockRequested = false;
    }
  }
  function exitLock() {
    lockRequested = false;
    try {
      if (doc.pointerLockElement) doc.exitPointerLock?.();
    } catch { /* ignore */ }
  }

  const api = {
    keys: keysDown,
    mouse,
    touchLookDelta,
    axis,
    virtualKeys,
    touchLook: false,
    get locked() { return locked; },
    get lookActive() { return locked || api.touchLook; },
    isDown: (code) => keysDown.has(code) || virtualKeys.has(code),
    // Virtual (touch) input: same codes and events the keyboard and mouse would produce.
    setVirtualKey(code, down) {
      if (down) {
        if (!virtualKeys.has(code)) pressed.add(code);
        virtualKeys.add(code);
      } else {
        virtualKeys.delete(code);
      }
    },
    tapVirtual(code) { pressed.add(code); },
    virtualClick(button = 0) { clicked.add(button); },
    setAxis(x, y) { axis.x = x; axis.y = y; },
    addLook(dx, dy) { touchLookDelta.dx += dx; touchLookDelta.dy += dy; },
    justPressed: (code) => pressed.has(code),
    consumePressed(code) {
      if (!pressed.has(code)) return false;
      pressed.delete(code);
      return true;
    },
    justClicked(button = 0) {
      if (!clicked.has(button)) return false;
      clicked.delete(button);
      return true;
    },
    pressedKeys: pressed,
    requestLock,
    exitLock,
    onLockChange(cb) { lockCbs.push(cb); },
    onLockLost(cb) { lockLostCbs.push(cb); },
    endFrame() {
      pressed.clear();
      clicked.clear();
      mouse.dx = 0;
      mouse.dy = 0;
      mouse.wheel = 0;
      touchLookDelta.dx = 0;
      touchLookDelta.dy = 0;
      lockRequested = locked;
    },
    clear() {
      keysDown.clear();
      virtualKeys.clear();
      axis.x = 0;
      axis.y = 0;
      pressed.clear();
      clicked.clear();
      touchLookDelta.dx = 0;
      touchLookDelta.dy = 0;
    },
  };
  return api;
}
