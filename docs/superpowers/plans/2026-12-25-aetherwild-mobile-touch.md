# Mobile Touch Controls & Online Play Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Make Aetherwild fully playable on a phone browser with touch controls and publish it at a public GitHub Pages URL.

**Architecture:** A DOM touch layer (`src/ui/touch.js`) issues virtual keys, clicks, an analog move axis and touch-look deltas into the existing `input` object; `player.js` reads those along the same code paths the keyboard uses. Desktop behaviour is untouched when touch is not detected. A GitHub Actions workflow tests, builds and deploys `dist/` to GitHub Pages.

**Tech Stack:** Vite 8 + vanilla ES modules + Three.js 0.187; Vitest for pure tests; Playwright (CDP `Input.dispatchTouchEvent`) for the mobile probe; GitHub Actions + `actions/deploy-pages`.

**Spec:** `docs/superpowers/specs/2026-12-25-aetherwild-mobile-touch-design.md`

## Global Constraints

- Vite + vanilla ES modules + Three.js only; no new runtime dependencies; no new external assets (icons are inline SVG in `src/ui/icons.js`).
- No new meshes, materials or textures. Desktop performance unchanged: draw calls < 160, triangles < 350k, `node tests/perf.mjs gpu` 60 fps.
- Touch code appears only when touch is detected (`?touch=1` forces on, `?touch=0` forces off); desktop keyboard + mouse path stays numerically identical.
- Touch constants: stick radius 56 px, deadzone 0.25, look gain `0.0055 rad/px`, attack repeat 0.32 s, stick origin clamp margin 72 px, hit targets ≥ 56 px (Attack 88 px), phone pixel-ratio cap 1.25.
- `base: './'` stays; the built site must work under the `/aetherwild/` subpath.
- Live URL: `https://kentorredes.github.io/aetherwild/`; repo `Kentorredes/aetherwild` (public); deploy on every push to `main`.
- Existing suites must stay green: `npx vitest run`, `npx vite build`, `node tests/smoke.mjs` (39/39), `node tests/movement.mjs` (71/71), `node tests/perf.mjs gpu`, `node tests/capture.mjs`.
- No gameplay, balance, keybinding or audio changes for desktop.

## Review Focus

1. **Multi-touch finger identity** — moving and looking (and attacking) at the same time must work; lifting the look finger must leave the joystick held, and lifting the joystick finger anywhere (even outside the zone) must leave axis at 0. Test: Task 3 probe (`multi-touch: move and look together`, `releasing the joystick stops the player`).
2. **No stuck virtual input** — pausing, dying/revive, opening party/travel, window blur or switching apps must release the joystick, sprint toggle, held attack repeat and look fingers; resuming must not make the player drift. Test: Task 3 probe (`leaving play releases every touch input`, `window blur releases touch input`); Task 4 probe (`pause / party menus open and resume`).
3. **Touch never synthesises mouse clicks** — a tap or drag on the canvas must not attack or request pointer lock; touches on buttons/zones must not leak to the look handler and a look drag must not start an attack. Test: Task 3 probe (`canvas tap does not attack`, `look drag does not attack`).
4. **Menus usable on a phone landscape viewport** — title, starter select, pause, party, travel, revive, controls help all fit or scroll with tappable buttons; portrait shows the rotate overlay and pauses play. Test: Task 3 probe (`portrait shows the rotate overlay and pauses`, tap-through title → starter → playing), Task 4 probe (menus), Task 5 mobile screenshots reviewed.
5. **Subpath hosting** — the site served from `/aetherwild/` loads every asset (fonts, favicon, JS, CSS) with no 404, and the touch probe passes against the live URL; desktop quality/perf unchanged when touch is off. Test: Task 6 probe (`renderer reports the touch preset` / desktop `full`), Task 7 live probe with font check.

---

### Task 1: Virtual input primitives and stick math

**Files:**
- Create: `src/engine/touchMath.js`, `src/engine/touchMath.test.js`, `src/engine/input.test.js`
- Modify: `src/engine/input.js`

**Interfaces:**
- Consumes: existing `createInput(canvas, doc)` in `src/engine/input.js`.
- Produces:
  - `src/engine/touchMath.js`: `STICK_RADIUS = 56`, `STICK_DEADZONE = 0.25`, `TOUCH_LOOK_GAIN = 0.0055`, `ATTACK_REPEAT = 0.32`, `resolveTouchMode(env = {}) -> boolean`, `stickAxis(dx, dy, radius = STICK_RADIUS, deadzone = STICK_DEADZONE) -> { x, y }`, `clampOrigin(x, y, width, height, margin = 72) -> { x, y }`.
  - `input`: `setVirtualKey(code, down)`, `tapVirtual(code)`, `virtualClick(button = 0)`, `setAxis(x, y)`, `axis` (`{ x, y }`, never replaced), `addLook(dx, dy)`, `touchLook` (boolean property, default `false`), `get lookActive()`. `isDown(code)` includes virtual keys; `keys` stays physical-only. `clear()` also clears virtual keys and resets axis.

- [x] **Step 1: Write the failing unit tests for `touchMath.js`**

```js
// src/engine/touchMath.test.js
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
    expect(stickAxis(10, -10)).toEqual({ x: 0, y: 0 });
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
```

- [x] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/engine/touchMath.test.js`
Expected: FAIL — cannot resolve `./touchMath.js`.

- [x] **Step 3: Write `src/engine/touchMath.js`**

`resolveTouchMode(env)` reads `env.search` (default `location.search`), `env.maxTouchPoints` (default `navigator.maxTouchPoints`), `env.coarse` (default `matchMedia('(pointer: coarse)').matches`), `env.ontouch` (default `'ontouchstart' in window`), all guarded for non-browser environments; `?touch=0` → false, `?touch=1` → true, else any signal → true.
`stickAxis(dx, dy, radius, deadzone)`: `mag = hypot(dx, dy) / radius`; below `deadzone` or zero → `{ x: 0, y: 0 }`; else `m = min(1, mag)` and `{ x: (dx / len) * m, y: (-dy / len) * m }` where `len = hypot(dx, dy)` (screen y is down, forward is +y).
`clampOrigin` clamps both coordinates into `[margin, size - margin]`.

- [x] **Step 4: Write the failing `input.js` tests**

```js
// src/engine/input.test.js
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
  it('accumulates look deltas until endFrame and keeps the axis', () => {
    const { input } = fakeEnv();
    input.setAxis(0.5, 1);
    input.addLook(10, -4); input.addLook(10, -4);
    expect(input.mouse.dx).toBe(20); expect(input.mouse.dy).toBe(-8);
    input.endFrame();
    expect(input.mouse.dx).toBe(0); expect(input.mouse.dy).toBe(0);
    expect(input.axis).toEqual({ x: 0.5, y: 1 });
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
```

- [x] **Step 5: Run it and confirm it fails**

Run: `npx vitest run src/engine/input.test.js`
Expected: FAIL — `setVirtualKey is not a function` (and `window is not defined`, because `createInput` has no `win` parameter yet).

- [x] **Step 6: Implement in `src/engine/input.js`**

- Signature `createInput(canvas, doc = document, win = window)`; replace `window.addEventListener` with `win.addEventListener` (lines 64, 65, 66, 69).
- Add `const virtualKeys = new Set(); const axis = { x: 0, y: 0 };` and `touchLook: false` on the returned object.
- `isDown: (code) => keysDown.has(code) || virtualKeys.has(code)`.
- `setVirtualKey(code, down)`: on `down && !virtualKeys.has(code)` add to `pressed`, then add/delete in `virtualKeys`.
- `tapVirtual(code)`: `pressed.add(code)`.
- `virtualClick(button = 0)`: `clicked.add(button)`.
- `setAxis(x, y)`: assign `axis.x`, `axis.y`.
- `addLook(dx, dy)`: `mouse.dx += dx; mouse.dy += dy`.
- `get lookActive() { return locked || api.touchLook; }` (use the returned object reference).
- `clear()`: also `virtualKeys.clear(); axis.x = 0; axis.y = 0;`.
- `endFrame()` unchanged.

- [x] **Step 7: Run the tests**

Run: `npx vitest run` → Expected: 12 files, all pass (46 existing + new).

- [x] **Step 8: Commit**

```bash
git add src/engine/touchMath.js src/engine/touchMath.test.js src/engine/input.test.js src/engine/input.js
git commit -m "feat: virtual touch input primitives and stick math"
```

---

### Task 2: Player reads touch axis, look and dodge

**Files:**
- Modify: `src/game/player.js` (camera look ~184–193, movement input ~196–207, shift/dodge ~209–217, climb ~250, `updateCamera` ~521)

**Interfaces:**
- Consumes: `input.axis`, `input.lookActive`, `input.touchLook`, `input.keys` (physical), `input.consumePressed('TouchDodge')`.
- Produces: nothing new; keyboard path numerically identical.

- [x] **Step 1: Apply the edits**

- Camera look: `if (input?.lookActive) { …mouse.dx/dy as today… } else if (input && !input.touchLook) { …arrow keys… }`.
- Movement: `const ix = (KeyD ? 1 : 0) - (KeyA ? 1 : 0) + (input?.axis?.x || 0);` and the same for `iz` with `KeyW/KeyS` plus `input?.axis?.y || 0`.
- Shift / dodge block becomes:

```js
const shiftHeld = SHIFT_CODES.some((c) => input?.isDown(c));      // physical or virtual: sprint
const shiftPhys = SHIFT_CODES.some((c) => input?.keys?.has(c));   // physical only: tap-dodge
if (shiftPhys && !player._shiftWasDown) player._shiftDownAt = now;
if (!shiftPhys && player._shiftWasDown) {
  const dur = now - player._shiftDownAt;
  if (dur < DODGE.tapMax) tryDodge(dirX, dirZ);
}
player._shiftWasDown = shiftPhys;
if (input?.consumePressed('TouchDodge')) tryDodge(dirX, dirZ);
```

  (`shiftHeld` is still what feeds the sprint block below.)
- Climb branch: `const climbing = iz > 0.35;` (replaces `input?.isDown('KeyW')`; `iz` is in scope).
- `updateCamera` auto-follow: `if (!ctx.input?.locked && !ctx.input?.touchLook && player.state !== 'idle')`.

- [x] **Step 2: Regression gate**

Run: `npx vitest run` (12 files green) and `node tests/movement.mjs` against the dev server (needs `http://localhost:5173` running) → Expected: **71/71**, numbers identical to the Outcome table in `docs/superpowers/specs/2026-12-25-aetherwild-species-movement-design.md`.

- [x] **Step 3: Commit**

```bash
git add src/game/player.js
git commit -m "feat: player reads touch axis, touch look and dodge button"
```

---

### Task 3: Touch layer core + mobile probe (part 1)

**Files:**
- Create: `src/ui/touch.js`, `src/styles/touch.css`, `tests/touch.mjs`
- Modify: `src/ui/icons.js` (add `pause`, `party`), `src/main.js`, `index.html`, `src/styles/base.css`

**Interfaces:**
- Consumes: `ctx.input` (Task 1 API), `ctx.store`, `ctx.goMode`, `ctx.ui`, `ctx.player`; DOM helper `el` from `src/ui/dom.js` (`el(tag, attrs, ...children)`, the `html` attr sets `innerHTML`), `svgIcon(name, size)` from `src/ui/icons.js`.
- Produces: `createTouch(ctx) -> { enabled, root, setVisible(v), release() }`; `ctx.touch`; `window.__aetherwild.touch`. DOM contract for CSS and probe: root `.touch-ui` inside `#ui`; `.touch-stick-zone` (left 42 %), `.touch-stick-base` + `.touch-stick-knob` (shown while held), buttons with `data-touch="attack|jump|dodge|sprint|pause|party"`, portrait overlay `.touch-rotate`.

- [x] **Step 1: Write `tests/touch.mjs` (part 1) and confirm it fails**

Boilerplate follows `tests/movement.mjs` (Playwright chromium, GPU args, collect `pageerror` / console errors, `--` URL argument defaulting to `http://localhost:5173/`). Structure:

- Two contexts: **mobile** `{ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }` and **desktop** `{ viewport: { width: 1280, height: 720 } }`.
- Mobile page: `cdp = await ctx.newCDPSession(page)`; helpers
  - `async function touch(type, pts) { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0, radiusX: 4, radiusY: 4, force: 1 })) }); }`
  - `const center = async (sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };`
  - `async function dragPts(from, to, steps = 8)` — linear interpolation of one finger with `touchMove` between.
  - Partial release in CDP: the `touchPoints` array is the set of currently active points; to lift one finger send `touchEnd` with the remaining points (verify this on the first run — the `multi-touch` check below fails loudly otherwise; record the final semantics as a ledger ruling).
- Wait for `window.__aetherwild`, wait 2 s, then freeze the real-time loop: `await page.evaluate(() => { window.requestAnimationFrame = () => 0; }); await page.waitForTimeout(250);`. All simulation advances via `await page.evaluate(() => window.__aetherwild.stepSeconds(1 / 60))` or `stepSeconds(0.6)`; DOM events (touches, clicks) and `setInterval` still run in real time. `aw.stepSeconds` runs `step()` only (not `handleMenuInput`), which is enough for gameplay checks.
- Clear-area coordinates on 844×390 used by the probe: stick start `(150, 250)`; look start `(500, 120)`; re-verify they miss the HUD in Task 5 screenshots (adjust if needed).
- Checks (each pushes `{ name, ok, detail }`; print PASS/FAIL lines and `touch checks passed: n/m`; exit code 1 if any fail):
  1. `mobile: touch layer present and hidden on the title` — `html.touch` set, `.touch-ui` exists with `data-visible="false"`.
  2. `desktop: no touch layer, no html.touch` — on the desktop context `.touch-ui` absent and `html.touch` false.
  3. `tap-through: title → starter select → playing` — `await page.locator('[data-action="begin-journey"]').tap()`, then `await page.locator('.starter-choose').first().tap()`, then `aw.snapshot().mode === 'playing'` and `.touch-ui[data-visible="true"]`.
  4. `joystick drag forward moves the player` — `aw.start('cindercub')`, `aw.teleport(0, 22)` (spawn), set `ctx.player.cameraYaw = 0`, step 2 frames; `touch('touchStart', [{ x: 150, y: 250, id: 1 }])`, `touch('touchMove', [{ x: 150, y: 190, id: 1 }])`, read `aw.input.axis` (`y > 0.9`, `x` ≈ 0), `stepSeconds(0.6)`, displacement > 1.2 m and heading within 25° of camera forward `(−sin cy, −cos cy)`; `.touch-stick-base` visible.
  5. `releasing the joystick stops the player` — `touch('touchEnd', [])`, `stepSeconds(1.0)` → horizontal speed < 0.1 and `aw.input.axis` is `{0,0}`; stick ring hidden.
  6. `look drag rotates camera yaw and pitch` — `aw.start('cindercub')`; record `cameraYaw`/`cameraPitch`; drag one finger from `(500, 120)` right by 120 px (`cameraYaw` decreases by `120 * 0.0055 = 0.66` ± 0.08); then drag down 60 px (`cameraPitch` increases by `0.33` ± 0.06, clamped to 1.15).
  7. `multi-touch: move and look together` — hold stick at `(150, 250) → (150, 190)` while a second finger drags from `(500, 120)` to `(620, 120)`; both `axis.y > 0.9` and `cameraYaw` changed by > 0.5; lift only the look finger, `stepSeconds(0.4)` → player still moving (speed > 4).
  8. `canvas tap does not attack` and `look drag does not attack` — spy on `aw.playerCombat.lastAttackAt` (stays unchanged) after a canvas tap at `(500, 120)` and after a 20 px drag.
  9. `attack button fires once per tap and repeats while held` — spy `aw.ctx.audio.playSfx` counting `'attack'`; tap center of `[data-touch="attack"]` (touchStart + touchEnd) then `stepSeconds(1/60)` → exactly 1; then hold (touchStart, wait 1050 ms real time without lifting, `stepSeconds` once) → sfx count increases by 3–4; lift → after waiting 700 ms no further calls.
  10. `jump button jumps and a second tap in air opens the glide` — tap `[data-touch="jump"]`, `stepSeconds(0.05)` → state `air`; `stepSeconds(0.55)` (past apex, `vel.y < 0`), tap Jump again, `stepSeconds(1/60)` → state `glide`.
  11. `dodge button dodges and ends on the ground` — `stamina` 100; tap `[data-touch="dodge"]`, `stepSeconds(1/60)` → state `dodge`, stamina ≈ 75; `stepSeconds(0.45)` → state `ground`.
  12. `sprint toggle sprints and drains stamina` — hold stick forward, tap `[data-touch="sprint"]` → `aw.input.isDown('ShiftLeft')` true and button has class `on`; after `stepSeconds(1.4)` horizontal speed > 8.5 (Cindercub run 6.4, sprint 10.0) and stamina < 95; tap Sprint again → `isDown` false, class removed; after `stepSeconds(1.0)` speed back near run (6.2–6.6).
  13. `leaving play releases every touch input` — with stick held and sprint on: `aw.setMode('pause')` → `axis` `{0,0}`, `isDown('ShiftLeft')` false, sprint button without `on`; `aw.setMode('playing')`, `stepSeconds(0.5)` → player drifted < 0.05 m.
  14. `window blur releases touch input` — hold stick + sprint, dispatch `window.dispatchEvent(new Event('blur'))` → axis 0 and sprint off.
  15. `portrait shows the rotate overlay and pauses play` — `page.setViewportSize({ width: 390, height: 844 })`, wait 150 ms: `.touch-rotate` visible (`getComputedStyle(...).display !== 'none'`), mode `'pause'`; back to `844 × 390` → overlay hidden, mode still `'pause'` until `aw.setMode('playing')`.
  16. `no page errors` — errors array empty.

  Run: `node tests/touch.mjs` → Expected: FAIL/red (no `.touch-ui`, no `html.touch`).

- [x] **Step 2: Add icons (`src/ui/icons.js`)**

Add two glyph paths to the icon map: `pause: '<path d="M8 5v14M16 5v14"/>'` and `party: '<circle cx="9" cy="8" r="3"/><path d="M3.5 20c.6-3.4 2.8-5 5.5-5s4.9 1.6 5.5 5"/><circle cx="17" cy="9" r="2.2"/><path d="M16 15.2c2.3.1 4 1.5 4.5 4.4"/>'`.

- [x] **Step 3: Implement `src/ui/touch.js`**

`export function createTouch(ctx)`: `const enabled = resolveTouchMode();` when false return `{ enabled: false, root: null, setVisible() {}, release() {} }`.

When enabled: add `document.documentElement.classList.add('touch')`; `ctx.input.touchLook = true`; build `.touch-ui` inside `ctx.ui`:

- **Stick zone** `.touch-stick-zone` containing `.touch-stick-base` + `.touch-stick-knob`: on `pointerdown` accept one pointer (`setPointerCapture`), origin = `clampOrigin(e.clientX, e.clientY, innerWidth, innerHeight)`, position the base there, show it; `pointermove` → `const a = stickAxis(e.clientX - origin.x, e.clientY - origin.y); ctx.input.setAxis(a.x, a.y)` and move the knob; `pointerup` / `pointercancel` / `lostpointercapture` → `endStick()` sets `setAxis(0, 0)` and hides the base.
- **Look** on `ctx.view?.renderer?.domElement ?? document.getElementById('game')` with `touchstart/touchmove/touchend/touchcancel`, `{ passive: false }`, `preventDefault()` in each, active only when `ctx.store.get().mode === 'playing'`. Track a `Map` of `identifier → { x, y }`; on move, for each changed touch already in the map add `ctx.input.addLook((x − prev.x) * TOUCH_LOOK_GAIN, (y − prev.y) * TOUCH_LOOK_GAIN)`; delete on end/cancel. Because this is `preventDefault`-ed `touchstart`, the canvas produces no synthetic mousedown/click (check 8).
- **Buttons** (helper that creates a `<button type="button" class="t-btn ..." data-touch="…" aria-label="…">` with `svgIcon` content, acts on `pointerdown` with `e.preventDefault()`, and releases on `pointerup/pointercancel/pointerleave`):
  - `attack` (`.t-attack`, `sword`, 88 px): `pointerdown` → `input.virtualClick(0)` then `setInterval(() => input.virtualClick(0), ATTACK_REPEAT * 1000)`; any release clears the interval.
  - `jump` (`.t-jump`, `wing`, label "Jump / Glide"): `tapVirtual('Space')`.
  - `dodge` (`.t-dodge`, `dash`): `tapVirtual('TouchDodge')`.
  - `sprint` (`.t-sprint`, `wind`, toggles class `on`): toggles `sprintOn` → `input.setVirtualKey('ShiftLeft', sprintOn)`.
  - `pause` (`.t-pause`, `pause`): `release(); ctx.goMode('pause')`.
  - `party` (`.t-party`, `party`): `release(); ctx.goMode('partyMenu')`.
- **Portrait overlay** `.touch-rotate` with a rotate glyph and the text "Rotate your phone — Aetherwild plays in landscape". Orientation listener on `matchMedia('(orientation: portrait)')`: on portrait while mode is `playing`, `release(); ctx.goMode('pause')`. (CSS in Step 5 shows the overlay only under `html.touch` + portrait.)
- **`release()`**: `endStick()`, sprint off + class removed, clear the attack interval and any pressed state, `lookTouches.clear()`. Called from `blur`, `visibilitychange` (hidden), and `setVisible(false)`.
- **`setVisible(v)`**: `root.dataset.visible = v ? 'true' : 'false'`; when `!v` call `release()`.

- [x] **Step 4: Wire into `src/main.js`**

- `import './styles/touch.css';` after the other CSS imports.
- `import { createTouch } from './ui/touch.js';`
- After `screens = createScreens(ctx);`: `ctx.touch = createTouch(ctx);`
- In the `modeChanged` listener next to `ctx.hud.setVisible(mode === 'playing')`: `ctx.touch?.setVisible(mode === 'playing');`
- In boot (`ctx.hud.setVisible(false);`): `ctx.touch?.setVisible(false);`
- In `hooks.start` after `ctx.hud.setVisible(true)`: `ctx.touch?.setVisible(true);` and in `hooks` add `touch: ctx.touch,` so the probe can read it.

- [x] **Step 5: Add `src/styles/touch.css` (basic layout), `index.html`, `src/styles/base.css`**

- `index.html` viewport: `content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no"`; add `<meta name="mobile-web-app-capable" content="yes" />` and `<meta name="apple-mobile-web-app-capable" content="yes" />`.
- `base.css`: `html.touch, html.touch body { overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; } html.touch #game { touch-action: none; }` (non-touch pages unchanged).
- `touch.css`: `.touch-ui { position: absolute; inset: 0; pointer-events: none; } .touch-ui[data-visible="false"] { display: none; } .touch-stick-zone { position: absolute; left: 0; top: 0; bottom: 0; width: 42%; pointer-events: auto; touch-action: none; }` — stick base/knob hidden until `.held`; buttons `.t-btn { pointer-events: auto; touch-action: none; ... }` with absolute positions for a first working cluster in the bottom-right (exact offsets finished in Task 5), `.t-btn.on` active ring for sprint, `.touch-rotate { display: none; ... }` plus `@media (orientation: portrait) { html.touch .touch-rotate { display: flex; } }`. Ensure the `.touch-rotate` overlay has `pointer-events: auto` and covers the screen when shown.

- [x] **Step 6: Run the probe and the regression gate**

`node tests/touch.mjs` → Expected: 16/16 PASS (adjust the probe's CDP partial-release helper if Chrome's multi-touch semantics differ from the note in Step 1; the check itself must pass for real).
`npx vite build`, `npx vitest run`, `node tests/smoke.mjs` → Expected: build clean, 12 files green, smoke 39/39 (desktop context shows no touch UI).

- [x] **Step 7: Commit**

```bash
git add src/ui/touch.js src/styles/touch.css src/ui/icons.js src/main.js index.html src/styles/base.css tests/touch.mjs
git commit -m "feat: touch layer with joystick, drag look and action buttons"
```

---

### Task 4: Interact pill, party swap, phone controls help + probe (part 2)

**Files:**
- Modify: `src/ui/hud.js`, `src/ui/screens.js`, `src/styles/hud.css`, `src/styles/touch.css`, `tests/touch.mjs`

**Interfaces:**
- Consumes: `input.tapVirtual('KeyF')` (Task 1), `ctx.playerCombat.trySwap(i)`, `ctx.touch.enabled`.
- Produces: `.prompt-pill.interactive` (click → virtual F when a prompt is showing), `.pc` cards clickable (click → `trySwap(index)`), `CONTROLS` phone column when `ctx.touch?.enabled`.

- [x] **Step 1: Extend `tests/touch.mjs` with part 2 checks (RED) and run**

  17. `skill and burst HUD buttons fire from touch` — tap center of `.act-skill` and `.act-burst`; spy on `ctx.audio.playSfx` for the skill/burst cue or assert `playerCombat` cooldown timestamps (`ctx.playerCombat` exposes `lastSkillAt` / `lastBurstAt` if present; otherwise assert the energy/cooldown DOM class changes). Use `aw.start('cindercub')`, `stepSeconds(1/60)` after each tap.
  18. `prompt pill tap interacts (beacon rest)` — teleport next to the Heartfield beacon (`aw.teleportToBeacon('heartfield')`), `stepSeconds(2)`, assert `ctx.hud` prompt visible (`.prompt-pill.show`); tap its center; `stepSeconds(0.1)` → either travel modal opens (`aw.snapshot().mode === 'travel'`) or the beacon response fired with no page error. Close the modal with `aw.setMode('playing')`.
  19. `party card tap swaps the active creature` — give the party a second creature through the in-game capture/store path available on the hooks (`aw.ctx.store.get().party` push of a `createCreature`-shaped entry is acceptable only if no hook exists; prefer `aw.grantShards` + a real capture if feasible; record the choice as a ledger ruling); tap the second `.hud-party .pc`; `aw.snapshot().activeIndex === 1`.
  20. `Party and Pause buttons open their menus and Resume returns` — tap `[data-touch="party"]` → mode `partyMenu`; tap `.party-close` → `playing`; tap `[data-touch="pause"]` → `pause`; tap `[data-action="resume"]` → `playing`; touch layer visible again.
  21. `controls help shows the phone column on touch` — open title → controls (`[data-action="controls"]`) → text contains "On a phone" (or the chosen heading) and the desktop context does not.
  22. `no page errors`.

  Run: `node tests/touch.mjs` → Expected: checks 17–21 FAIL.

- [x] **Step 2: `src/ui/hud.js` and `src/styles/hud.css`**

- `promptPill`: add classes `prompt-pill interactive`, `role="button"`, `tabindex="0"`; click listener → `if (promptStr) ctx.input?.tapVirtual?.('KeyF')`. Return `promptPill` or keep internal (not needed by probe).
- `buildParty`: on each `.pc` node add `role="button"`, `tabindex="0"` and `node.addEventListener('click', () => ctx.playerCombat?.trySwap(i))`.
- `hud.css`: `.hud[data-visible="true"] .pc, .hud[data-visible="true"] .prompt-pill.show { pointer-events: auto; cursor: pointer; }` and `.hud[data-visible="true"] .pc:active { transform: translateY(-50%) scale(0.98); }`-style press feedback consistent with existing transitions (keep it subtle).

- [x] **Step 3: `src/ui/screens.js`**

`CONTROLS` gains a third entry `{ title: 'On a phone', touch: true, rows: [[['Left side drag'], 'Move'], [['Right side drag'], 'Look around'], [['Attack / Jump / Dodge'], 'Buttons bottom-right'], [['Sprint'], 'Tap to toggle'], [['Prompt pill'], 'Interact · Capture'], [['Party cards'], 'Tap to swap']] }`; `controlsBlock` filters out entries with `touch: true` unless `ctx.touch?.enabled` (read `controlsBlock(cls, ctx)` and update its two call sites).

- [x] **Step 4: Run the probe and commit**

`node tests/touch.mjs` → Expected: 22/22 PASS; `node tests/smoke.mjs` → 39/39; `npx vitest run` green.

```bash
git add src/ui/hud.js src/ui/icons.js src/ui/screens.js src/styles/hud.css src/styles/touch.css tests/touch.mjs
git commit -m "feat: tappable prompt, party swap and phone controls help"
```

---

### Task 5: Touch cluster layout and compact phone menus

**Files:**
- Modify: `src/styles/touch.css` (HUD + screens overrides), optionally `src/styles/screens.css` for shared rules
- Modify: `tests/touch.mjs` (mobile screenshots at the end)

**Interfaces:**
- Consumes: the DOM contract from Tasks 3–4.
- Produces: `docs/screenshots/mobile-01-title.png`, `mobile-02-starter.png`, `mobile-03-playing.png`, `mobile-04-pause.png`, `mobile-05-party.png`, `mobile-06-portrait.png`.

- [x] **Step 1: HUD cluster in touch mode (`src/styles/touch.css`)**

Under `html.touch` in landscape:
- Bottom-right cluster `.touch-actions`: Attack 88 px at the corner (safe-area inset), Jump 64 px above it, Dodge 56 px left of Jump, Sprint 56 px above Dodge with an active ring when `.on`.
- Move the existing HUD actions next to it: `html.touch .hud-actions { right: <clear of cluster>; bottom: …; gap: …; }` with Skill 60 px and Burst 76 px; `html.touch .hud-stamina { … }` clear of both; hide `.attack-hint`, `.act-key`, `.act-name` in touch mode (or shrink); `.hud-party` compact and tappable (`width ≈ 150px`) clear of the top-right Party/Pause buttons; top-right `.t-menu` buttons 48 px with safe-area padding; `.prompt-pill` enlarged (≥ 44 px tall) and only `pointer-events: auto` while `.show`.
- `.touch-stick-base`/`knob` styling: faint gold ring + dot, visible only while held; stick zone remains transparent.
- Verify no overlaps at 844×390 and 667×375.

- [x] **Step 2: Phone menu block**

`@media (max-height: 520px)` rules scoped to `html.touch` (plus `html.touch .screen-*` overrides):
- title: emblem + title scaled down so the Begin button is above the fold at 390 px height;
- starter select: three cards in one compact row (scrollable horizontally or fitted) with the Choose buttons visible;
- pause / travel / revive panels: tighter padding, `max-height: 94vh`, internal scroll with `touch-action: pan-y; -webkit-overflow-scrolling: touch`;
- party menu: columns scroll, tap targets ≥ 44 px; `.col-hint` hidden.
Keep the desktop CSS untouched.

- [x] **Step 3: Screenshots in the probe**

At the end of `tests/touch.mjs` (after the checks, real-time loop allowed to run: `page.reload()` is acceptable for this section so the game renders live), capture `docs/screenshots/mobile-01-title.png` … `mobile-06-portrait.png` at 844×390 (portrait 390×844 for 06). Also keep the real-time checks independent of the frozen-rAF section.

- [x] **Step 4: Review the screenshots**

Read each `docs/screenshots/mobile-*.png`; check: nothing overlaps (vitals, stamina, Skill/Burst, Attack/Jump/Dodge/Sprint, party cards, top-right buttons), every menu button is on screen or reachable by scrolling, the joystick ring reads clearly, text is not clipped. Fix CSS and re-shoot until clean. Re-run `node tests/touch.mjs` → all checks PASS, 0 page errors.

- [x] **Step 5: Verify desktop looks unchanged**

`node tests/smoke.mjs` (39/39) and `node tests/capture.mjs` (errors none) — desktop screenshots regenerated; confirm with `git status` that desktop `15-*.png` did not change in any unexpected way.

- [x] **Step 6: Commit**

```bash
git add src/styles/touch.css src/styles/screens.css tests/touch.mjs docs/screenshots/mobile-*.png docs/screenshots/smoke-*.png docs/screenshots/15-*.png
git commit -m "feat: phone HUD cluster, compact menus and mobile screenshots"
```

---

### Task 6: Phone renderer preset

**Files:**
- Modify: `src/engine/renderer.js`, `tests/touch.mjs`

**Interfaces:**
- Consumes: `resolveTouchMode()` from `src/engine/touchMath.js`.
- Produces: `export const TOUCH_MAX_DPR = 1.25`; `createRenderer(canvas)` returns `quality: 'touch' | 'full'`.

- [x] **Step 1: Add the probe check (RED)**

Check 23: `renderer reports the touch preset` — on the mobile page `aw.ctx.view.quality === 'touch'` and `aw.ctx.renderer.getPixelRatio() <= 1.25` (context `deviceScaleFactor` is 2); on the desktop context `quality === 'full'`; loading the mobile context with `?touch=0` gives `quality === 'full'` and no `.touch-ui`. Run `node tests/touch.mjs` → FAIL.

- [x] **Step 2: Implement in `src/engine/renderer.js`**

`const touch = resolveTouchMode();` and `const dprCap = touch ? TOUCH_MAX_DPR : MAX_DPR;` used in both `setPixelRatio` calls (init and `resize`); `const samples = touch ? 0 : hardwareSamples(renderer);`; return `quality: touch ? 'touch' : 'full'` in the view object. Nothing else changes (shadows, bloom, grade stay).

- [x] **Step 3: Verify**

`node tests/touch.mjs` → all PASS; `node tests/perf.mjs gpu` → 60 fps, same numbers as the README table (desktop = full quality); `npx vite build` clean; `npx vitest run` green.

- [x] **Step 4: Commit**

```bash
git add src/engine/renderer.js tests/touch.mjs
git commit -m "feat: lighter renderer preset on touch devices"
```

---

### Task 7: Hosting — public repo, GitHub Actions, GitHub Pages

**Files:**
- Create: `.github/workflows/pages.yml`
- Modify: `README.md` (Play online link — full docs in Task 8)

**Interfaces:**
- Consumes: `package-lock.json` (`npm ci`), `npm run build` → `dist/`.
- Produces: public repo `Kentorredes/aetherwild`, remote `origin`, workflow "Deploy to GitHub Pages", live `https://kentorredes.github.io/aetherwild/`.

- [x] **Step 1: Write `.github/workflows/pages.yml`**

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npx vitest run
      - run: npm run build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [x] **Step 2: Commit**

```bash
git add .github/workflows/pages.yml
git commit -m "ci: deploy the game to GitHub Pages"
```

- [x] **Step 3: Create the public repo and push `main`**

`gh repo view Kentorredes/aetherwild` (must not exist) →
`gh repo create Kentorredes/aetherwild --public --source . --remote origin --push`
Expected: push succeeds; `git remote -v` shows `origin https://github.com/Kentorredes/aetherwild.git`.

- [x] **Step 4: Enable Pages with the workflow build type**

`gh api --method POST repos/Kentorredes/aetherwild/pages -f build_type=workflow` (if it already exists, `--method PUT`). If the initial push ran before Pages was enabled, trigger the workflow: `gh workflow run pages.yml --repo Kentorredes/aetherwild --ref main`. Watch it: `gh run list --repo Kentorredes/aetherwild --limit 3` then `gh run watch <id> --repo Kentorredes/aetherwild --exit-status` → success.

- [x] **Step 5: Verify the live site**

- `gh api repos/Kentorredes/aetherwild/pages --jq .html_url` → `https://kentorredes.github.io/aetherwild/`.
- `Invoke-WebRequest https://kentorredes.github.io/aetherwild/ -UseBasicParsing` → HTTP 200.
- `node tests/touch.mjs https://kentorredes.github.io/aetherwild/` → all checks PASS against production (includes the font check below), no console errors, and re-shoot mobile screenshots from the live URL or keep local ones as reference.
- Add to the probe (check 24): `fonts load on the live build` — after `document.fonts.ready`, `document.fonts.check('600 16px Cinzel')` and `document.fonts.check('400 16px Outfit')` are true and no failed responses (`page.on('response')` with status ≥ 400 is empty; ignore favicon if absent and note it).

If any live check fails, fix, push to `main`, wait for the new run and re-verify before moving on.

---

### Task 8: Docs, full verification and fresh-context review

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-12-25-aetherwild-mobile-touch-design.md`, `docs/superpowers/specs/2026-12-24-aetherwild-design.md`, `docs/superpowers/plans/2026-12-25-aetherwild-mobile-touch.md`
- Screenshots: `docs/screenshots/mobile-*.png`, regenerated `smoke-*.png` / `15-*.png`

- [x] **Step 1: README**

- Top of the README: "**Play online:** https://kentorredes.github.io/aetherwild/".
- Controls section: a phone paragraph (left thumb joystick, right drag to look, Attack / Jump / Dodge / Sprint buttons, Skill / Burst buttons, tap the prompt pill to interact or capture, tap party cards to swap, Party and Pause top-right; landscape only).
- Scripts table: `node tests/touch.mjs [url]` — mobile touch probe (Playwright, touch emulation).
- Tech stack / layout: touch layer (`src/ui/touch.js`, `src/styles/touch.css`, `src/engine/touchMath.js`), phone renderer preset, deployment note (push to `main` → GitHub Actions tests, builds and deploys to GitHub Pages; repo `Kentorredes/aetherwild`).
- Performance table: re-run `node tests/perf.mjs gpu` on the final desktop build and refresh only if numbers moved (they should not).

- [x] **Step 2: Spec Outcome + design doc note**

- Mobile-touch spec: status → implemented; add an Outcome section with the measured probe results (turns, speeds, all check counts), the screenshots list, the live URL, deviations/rulings (CDP multi-touch semantics, layout offsets, any probe adjustments).
- `2026-12-24-aetherwild-design.md`: one bullet noting touch controls and the public URL, pointing at the mobile-touch spec.
- Tick the plan checkboxes in `docs/superpowers/plans/2026-12-25-aetherwild-mobile-touch.md`.

- [x] **Step 3: Full verification on the final tree**

Run and record: `npx vite build`; `npx vitest run`; `node tests/smoke.mjs` (39/39); `node tests/perf.mjs gpu` (60 fps all scenes); `node tests/movement.mjs` (71/71); `node tests/touch.mjs` (local, all checks); `node tests/capture.mjs` (errors none); live: `node tests/touch.mjs https://kentorredes.github.io/aetherwild/` (all checks). Review `docs/screenshots/mobile-*.png` once more.

- [x] **Step 4: Commit docs and push**

```bash
git add -A
git commit -m "docs: mobile touch controls, online play link and mobile screenshots"
git push origin main
```

Then wait for the Pages workflow to finish and confirm the live site serves the docs commit (`gh run watch <id>`; fetch the URL once more).

- [x] **Step 5: Fresh-context review**

Dispatch a fresh reviewer subagent (`agent: "general"`) over `git diff 88101b8..HEAD` (code, probe, workflow, docs) with the Review Focus list and the design spec, read-only. Fix Critical/Important findings with a failing probe/unit check first, commit, push, re-verify live. Record rulings and deferred minors in `.superpowers/sdd/2026-12-25-aetherwild-mobile-touch/progress.md`.

- [x] **Step 6: Final report**

Summarize for the user: live link, how to play on a phone, what was verified, ledger rulings and deferred minors, commits.
