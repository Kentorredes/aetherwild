# Mobile Touch Controls & Online Play — Design

Date: 2026-12-25 · Status: implemented (2026-12-26)
Turns Aetherwild from a desktop-only local build into something the user can hand to
people: playable on a phone browser with touch controls, served from a public URL.

## Intent and why

The user wants to let people try Aetherwild on their phones. Today the game needs a keyboard
and a pointer-lock mouse (`src/engine/input.js`), and it is only served from this PC. The
result is a public link — **https://kentorredes.github.io/aetherwild/** — that plays fully on
a phone in landscape, and updates automatically on every push to `main`.

## Goals

- **Full play with touch only, in landscape:** move, look, attack combo, jump / glide, dodge,
  sprint, elemental skill, burst, swap companion, interact / capture, pause, party menu, fast
  travel, revive. Multi-touch: moving and looking at the same time, or moving while attacking.
- **Menus usable by tapping** on a phone-sized landscape viewport (≈ 844 × 390 CSS px): title,
  starter select, pause, party & stable, travel, revive, controls help.
- **Touch controls only appear on touch devices.** Desktop keyboard + mouse behaviour, numbers
  and performance are unchanged; existing probes (`smoke`, `movement`, `perf`) pass as they are.
- **A public, permanent link** on GitHub Pages that auto-deploys from `main`.

## Non-goals

- No portrait gameplay (portrait shows a "rotate your phone" overlay).
- No analog walk speed: the joystick gives a direction past a deadzone at full movement speed.
- No PWA / offline install, no native wrapper, no gamepad support, no custom domain.
- No gameplay, balance, keybinding or audio changes for desktop.
- No new art or audio assets; icons come from the existing `src/ui/icons.js` set.

## Anti-goals

- Dragging to look must never fire an attack (the canvas synthesises no mouse clicks from touch).
- No stuck virtual input: lifting a finger outside a button, pausing, dying, opening a menu,
  switching apps or losing focus releases every virtual key, axis and look pointer.
- No second input owner: the touch layer only issues virtual input into the existing `input`
  object; gameplay keeps reading the same key codes.
- No regression in `npx vitest run`, `node tests/smoke.mjs`, `node tests/movement.mjs`,
  `node tests/perf.mjs gpu`.

## Constraints

- Vite + vanilla ES modules + Three.js. Static build only.
- GitHub Pages serves under the `/aetherwild/` subpath over HTTPS. `base: './'` is already in
  `vite.config.js` and the built `dist/` is fully relative (favicon, CSS font URLs, JS chunks were
  checked in a real build) — no base change is needed, but "served from a subpath" stays part of
  verification.
- `gh` CLI is authenticated as **Kentorredes** (scopes `repo`, `workflow`); no other deploy CLI
  or token exists on this machine. Free GitHub Pages needs a public repository (user agreed).
- No pointer lock on phones: look must not depend on `input.locked`.
- Desktop budgets unchanged (draw calls < 160, triangles < 350k, 60 fps). No new meshes,
  materials or textures. Mobile GPU cost is reduced only through renderer settings.

## Approaches considered

### Touch controls

- **A — Touch layer feeding the existing input (picked).** `input.js` gains virtual keys,
  virtual clicks, an analog move axis and look deltas; a new `src/ui/touch.js` owns the DOM
  overlay (joystick zone, look zone via the canvas, button cluster). `player.js` reads the same
  codes plus `input.axis`, and a dedicated `TouchDodge` virtual press triggers dodge so the
  Dodge button never rides the Shift tap heuristic. Gameplay, physics and the movement probe
  are untouched on the desktop path. Cost: touch-mode CSS so the cluster does not overlap the
  existing HUD.
- **B — Minimal (joystick + look + Attack/Jump).** Rejected: no sprint, dodge, skill, burst,
  swap, interact or pause on the phone — not actually playable.
- **C — Full mobile HUD redesign.** Rejected: large rework of every screen and HUD element with
  high desktop regression risk; not needed to let people try the game.

### Hosting

- **GitHub Pages via Actions (picked).** Public repo `Kentorredes/aetherwild`, `main` pushed,
  `.github/workflows/pages.yml` runs tests + build and deploys `dist/` with `actions/deploy-pages`.
  URL: `https://kentorredes.github.io/aetherwild/`. No new account, HTTPS, permanent, every push
  to `main` redeploys. Trade-off accepted by the user: the source is public.
- **Netlify / Vercel / Cloudflare.** Rejected: needs a new account and interactive login; no
  gain for a static site.
- **Tunnel from this PC** (`cloudflared` / `localtunnel`). Rejected as the deliverable: only
  alive while this PC and the tunnel run. Useful only for a private one-off look.

## Design

### 1. Input API additions (`src/engine/input.js`)

Pure additive changes; keyboard and mouse paths keep their current meaning.

- `virtualKeys` set. `setVirtualKey(code, down)` holds or releases a virtual key (a down
  transition also adds `code` to `pressed`). `tapVirtual(code)` pulses one `pressed` entry.
  `virtualClick(button = 0)` adds one `clicked` entry (attack path: `input.justClicked(0)`).
- `isDown(code)` is true when the physical `keysDown` **or** `virtualKeys` holds `code`. The
  existing `keys` set stays physical-only; `player.js` uses it for the Shift tap-dodge check so
  a virtual (toggled) Sprint never produces a dodge.
- `axis = { x: 0, y: 0 }` (+x right, +y forward, −1..1) with `setAxis(x, y)`.
- `addLook(dx, dy)` accumulates into `mouse.dx` / `mouse.dy`, so `endFrame()` still resets them.
  `touchLook` is a boolean the touch layer sets once active; `lookActive` is
  `locked || touchLook`. `player.js` applies mouse-style look when `lookActive`; the arrow-key
  fallback stays for "neither".
- `clear()` also clears `virtualKeys` and resets `axis`.
- The touch layer calls `input.clear()`-equivalent release of its own state on `blur`,
  `visibilitychange` → hidden, and whenever the store leaves `playing`; menu buttons release
  held input before changing mode.
- Canvas touches must never synthesise mouse clicks: the canvas gets `touch-action: none` and
  the touch layer calls `preventDefault()` on `touchstart` (or uses pointer events with touch
  capture). Requirement: a tap or drag on the canvas produces no `justClicked(0)`.

### 2. `player.js` changes (small)

- Look: `if (input?.lookActive) { …mouse.dx/dy… } else if (input && !input.touchLook) { arrows }`.
- Movement: `ix = (KeyD − KeyA) + axis.x`, `iz = (KeyW − KeyS) + axis.y`; direction is still
  normalised to unit length (no analog speed). With no touch input `axis` is zero, so the
  keyboard path and the movement probe are numerically identical.
- Dodge: after the physical Shift tap-dodge block, `if (input?.consumePressed('TouchDodge'))
  tryDodge(dirX, dirZ)`.
- Climb: the climb branch climbs while `iz > 0.35` (keyboard `KeyW` gives 1, joystick forward
  gives > 0.35) instead of only `isDown('KeyW')`.
- Sprint: unchanged — `SHIFT_CODES` via `isDown` now also sees the toggled virtual Shift.

### 3. Touch layer (`src/ui/touch.js`, `src/styles/touch.css`)

**Detection.** `isTouchDevice()` (pure, testable): `navigator.maxTouchPoints > 0 ||
matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window`. Overrides:
`?touch=1` forces on, `?touch=0` forces off. When on: `document.documentElement.classList.add('touch')`
and `input.touchLook = true`. When off, the layer is not created and nothing changes.

**Visibility.** Root `.touch-ui` lives inside `#ui` with `data-visible="true"` only while
`store.mode === 'playing'` (driven by the same `hud` visible flag / mode listener). In menus the
DOM screens take the touches.

**Zones (multi-touch, each tracks its own `pointerId`).**

- **Joystick** — a transparent `.touch-stick-zone` over the left 42 % of the viewport (its own
  element, so touches there never reach the canvas). Finger down anywhere in it sets the origin
  (clamped ≥ 72 px from every viewport edge so the stick stays on screen); drag gives
  `(dx, dy) / 56 px` clamped to the unit circle, deadzone 0.25 → `input.setAxis(x, −y)`
  (screen down is backward). Release/cancel resets the axis. Visual: a faint base ring at the
  origin plus a knob.
- **Look** — touches on the canvas outside the joystick zone (HUD buttons and zones take their
  own touches and do not reach it). Drag deltas feed `input.addLook(dx, dy)` scaled by
  `TOUCH_LOOK_GAIN = 0.0055 rad/px` (mouse is `0.0024`), giving about 570 px of drag for a
  180° turn; sign identical to the mouse (drag right → look right, drag down → look down).
  A tap with no drag does nothing. Clamping of `cameraPitch` stays in `player.js`.

**Buttons** (DOM `<button>`s with `aria-label`, ≥ 56 px hit targets, `touch-action: none`,
visible press state; pressing uses `pointerdown` to act immediately and `pointerup/cancel/leave`
to release):

| Button | Where (landscape) | Action |
|---|---|---|
| Attack (big, 88 px) | bottom-right corner | `input.virtualClick(0)` on press; holding repeats every 0.32 s (combo cadence; tap = one attack) |
| Jump | above Attack | `tapVirtual('Space')` (same key: jump, open glide in air, leave glide) |
| Dodge | left of Jump | `tapVirtual('TouchDodge')` |
| Sprint (toggle) | above Dodge | toggles `setVirtualKey('ShiftLeft', on)`; button shows an active ring while on; cleared with all virtual input when play stops |
| Skill (E), Burst (Q) | existing HUD `.act-btn` buttons, kept and moved into the cluster in touch mode | already call `trySkill()` / `tryBurst()` |
| Interact / Capture | existing prompt pill `.prompt-pill`, enlarged and made tappable in touch mode | `tapVirtual('KeyF')` when a prompt is showing |
| Party (3×) | tap the existing `.hud-party .pc` cards | `ctx.playerCombat.trySwap(index)` (also works with a mouse on desktop) |
| Pause | top-right corner | `ctx.goMode('pause')` |
| Party menu | top-right, left of Pause | `ctx.goMode('partyMenu')` |

Keycap labels (`.act-key`, `.pc-key`, `.prompt-key`, `.attack-hint`) are hidden in touch mode.
CSS moves `.hud-actions` (Skill/Burst) and `.hud-stamina` into the right-hand cluster so nothing
overlaps; `.hud-party` becomes a compact tappable column clear of the top-right buttons. Exact
offsets are settled against mobile screenshots.

Text sketch (844 × 390, landscape):

```
┌────────────────────────────────────────────────────────────────────┐
│ [minimap]             [toasts / banner]          [Party] [Pause]   │
│                                                                    │
│                                  [ party cards ]                   │
│   . touch-stick-zone                                             . │
│   . (drag = move)                canvas: drag = look             . │
│                                                                    │
│                       [prompt]   [E][Q] (stamina)  [Dodge][Jump]   │
│   (stick ring)                      [vitals]       [  ATTACK  ]     │
└────────────────────────────────────────────────────────────────────┘
```

**Portrait.** `html.touch` + `@media (orientation: portrait)` shows a full-screen `.touch-rotate`
overlay ("Rotate your phone — Aetherwild plays in landscape", rotate icon). If the phone is
rotated to portrait while `mode === 'playing'`, the layer calls `ctx.goMode('pause')` once so the
player is not hurt behind the overlay.

**Page and CSS hardening** (`index.html`, `src/styles/base.css`):

- viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1,
  user-scalable=no`; also `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `theme-color`
  already present.
- `html.touch` (and the canvas at all times): `touch-action: none`, `overscroll-behavior: none`,
  `-webkit-user-select: none`, `user-select: none`, `-webkit-touch-callout: none`; buttons get
  `touch-action: manipulation`; scrollable modals get `touch-action: pan-y` and momentum scroll.
- Safe-area padding via `env(safe-area-inset-*)` on the cluster and top-right buttons.
- Audio already unlocks on the first `pointerdown` (window capture listener), which covers touch.

**Menus on a phone** (`src/styles/screens.css`, `screens.js`):

- A compact block for short landscape viewports (`@media (max-height: 520px)`) and `html.touch`:
  smaller title block, starter cards in a single compact row (scrollable if needed), pause /
  travel / revive / party panels tightened and scrollable with `pan-y`, primary buttons ≥ 44 px.
- Controls help gains a third column ("On a phone": drag left side to move, drag right side to
  look, buttons for Attack / Jump / Dodge / Sprint / Skill / Burst, tap prompt to interact, tap
  party cards to swap) shown only on touch devices.

### 4. Phone performance preset (`src/engine/renderer.js`)

On touch devices only: pixel-ratio cap `1.25` (desktop keeps `MAX_DPR = 1.75`) and composer
MSAA samples `0` (desktop keeps 4 on hardware GPUs). Shadows, bloom and the grade pass stay.
`createRenderer` returns the chosen quality (`'touch' | 'full'`) so the probe can assert it.
Desktop output is unchanged; `tests/perf.mjs gpu` is desktop and must show the same numbers.

### 5. Hosting: GitHub Pages

- Repository: public `Kentorredes/aetherwild`; the existing `main` history is pushed as-is
  (docs and 22 MB of screenshots included). `dist/`, `node_modules/`, `.superpowers/` stay ignored.
- `.github/workflows/pages.yml`:
  - triggers: `push` to `main`, `workflow_dispatch`;
  - permissions `contents: read`, `pages: write`, `id-token: write`; concurrency group `pages`;
  - job `build`: `actions/checkout`, `actions/setup-node` (Node 24, npm cache), `npm ci`,
    `npx vitest run`, `npm run build`, `actions/configure-pages`, `actions/upload-pages-artifact`
    with `path: dist`;
  - job `deploy` (`needs: build`, `environment: github-pages`): `actions/deploy-pages`.
- Enable Pages once via the API with `build_type: workflow`
  (`gh api --method POST repos/Kentorredes/aetherwild/pages -f build_type=workflow`).
- Live URL: **https://kentorredes.github.io/aetherwild/**.
- After each deploy, verify the live URL itself: HTTP 200, title screen renders, fonts load,
  a phone-emulated touch run starts a journey and moves/attacks, no console errors, one
  screenshot for review. Later changes ship by committing and pushing to `main`.
- README: "Play online" link at the top, touch controls in the Controls section, the touch
  probe in the Scripts table, and the deploy note in the Tech stack / project layout.

### 6. Tests

- **Vitest** (`src/engine/touchMath.test.js` or alongside the pure helpers): joystick vector
  mapping (deadzone, clamp to unit circle, screen-down = backward), look gain and pitch clamp,
  attack repeat cadence, `isTouchDevice` against fake environments, `input` virtual keys /
  axis / look / `clear()` behaviour (can be tested in Node with a stub canvas/doc if needed).
- **Mobile browser probe** `tests/touch.mjs` (Playwright, `hasTouch`, `isMobile`, viewport
  844 × 390, `deviceScaleFactor` 2, CDP `Input.dispatchTouchEvent` for real multi-touch):
  - touch UI appears; desktop context (no touch flags) shows none and keeps the old HUD;
  - joystick drag forward moves in camera-forward, release brakes; drag left strafes;
  - look drag rotates `cameraYaw` and tilts `cameraPitch` while the joystick is held
    (multi-touch), and a canvas tap does not attack;
  - Attack button attacks (combo on hold); Jump jumps and a second Jump in air opens the glide;
    Dodge enters and leaves `dodge` with stamina −25; Sprint toggle raises speed above run and
    drains stamina, toggling off returns to run speed;
  - Skill and Burst buttons fire; prompt pill tap interacts (beacon rest); party card tap swaps
    the active creature; Party and Pause buttons open the right menus and Resume returns;
  - leaving `playing` / blur clears the joystick, sprint and buttons (no stuck input);
  - portrait shows the rotate overlay and pauses play; landscape hides it;
  - title → starter select → playing works by tapping; renderer reports the touch quality preset;
  - no page errors.
- **Mobile screenshots** for visual review (`docs/screenshots/mobile-*.png`, produced by the
  probe or a small companion script): title, starter select, playing HUD with the cluster,
  pause, party menu.
- **Existing suites unchanged and green:** `npx vitest run`, `npx vite build`,
  `node tests/smoke.mjs`, `node tests/perf.mjs gpu`, `node tests/movement.mjs`,
  `node tests/capture.mjs`.

## Calls made by the author (check these)

1. Landscape only; portrait shows a rotate overlay and pauses play.
2. Sprint is a tap-toggle button on phone; Dodge is its own button. Touch never uses the
   Shift-tap heuristic.
3. Attack fires on press and auto-repeats at 0.32 s while held.
4. Interact / Capture is the existing prompt pill made tappable, not an extra always-on button.
5. Swapping is done by tapping the party cards (works on desktop too; keys 1–3 unchanged).
6. Pause and Party buttons sit top-right; mute stays inside the pause menu.
7. Touch look gain 0.0055 rad/px; joystick radius 56 px, deadzone 0.25, full speed past deadzone.
8. Phone visual preset: pixel-ratio cap 1.25 and no composer MSAA; shadows and bloom stay.
9. Repo `Kentorredes/aetherwild` (public), Pages via GitHub Actions, tested and built in CI.

## What is left to the builder

Exact cluster offsets and icon choice (from the existing icon set), the CSS details of the
compact menu block, the compact-party-card layout in touch mode, wording of the rotate overlay,
and the structure of `touch.js` (helpers split so the pure math is unit-testable).

## Outcome (2026-12-26)

**Live:** <https://kentorredes.github.io/aetherwild/> — public repo
[`Kentorredes/aetherwild`](https://github.com/Kentorredes/aetherwild), deployed by
`.github/workflows/pages.yml` on every push to `main` (vitest + build, then `deploy-pages`).

### What shipped

- **Input primitives** (`src/engine/input.js`): `virtualKeys` / `setVirtualKey` / `tapVirtual`,
  `virtualClick`, analog `axis` / `setAxis`, `addLook` (writes its own `touchLookDelta` channel,
  reset in `endFrame()` and `clear()`), `touchLook` / `lookActive`; `clear()` releases all of it.
  `isDown` sees virtual keys, `keys` stays physical-only (Shift tap-dodge
  never triggers from the toggled Sprint). Pure stick / look / attack-repeat constants and
  `resolveTouchMode` live in `src/engine/touchMath.js` with unit tests.
- **Player** (`src/game/player.js`): movement adds `axis`; look applies `SENS` (0.0024) to
  pointer-locked mouse deltas and `TOUCH_LOOK_GAIN` (0.0055 rad/px) to `touchLookDelta`, so a
  touchscreen laptop in touch mode keeps desktop mouse sensitivity while finger drags use the
  touch gain. `TouchDodge` press triggers the dodge, climb uses `iz > 0.35`. No touch input →
  numerically identical desktop path.
- **Touch layer** (`src/ui/touch.js`, `src/styles/touch.css`): left-42% floating joystick
  (radius 56 px, deadzone 0.25, origin clamped 72 px from edges), canvas look drag, button
  cluster Attack 88 / Jump 64 / Dodge 56 / Sprint 56 toggle, existing Skill 60 / Burst 76 moved
  into the right-hand cluster, tappable prompt pill (`KeyF`), tappable party cards (also works
  with a mouse on desktop), Party + Pause 48 px top-right, portrait `.touch-rotate` overlay that
  pauses play, release-everything on blur / visibility hidden / leaving `playing`.
- **Menus on a phone** (compact block in `src/styles/touch.css`, `screens.js` phone controls
  column): title, starter select (3 cards in one row), pause (2-column phone help, scrollable),
  travel, revive, party & stable all fit 844 × 390 and 667 × 375 without scrolling the page;
  primary buttons ≥ 44 px. Every touch screen pours its content inside `env(safe-area-inset-*)`
  (cutout + home indicator), not just the HUD. Controls help shows the third "On a phone" column
  on touch only.
- **Phone renderer preset** (`src/engine/renderer.js`): `TOUCH_MAX_DPR = 1.25`, composer MSAA
  samples `0` on touch (desktop keeps 1.75 / 4×); shadows, bloom and grade stay. `createRenderer`
  returns `quality: 'touch' | 'full'`.
- **Hosting**: `.github/workflows/pages.yml`, Pages enabled with `build_type: workflow`.

### Measured probe results (`node tests/touch.mjs`, 26/26 local and live; 0 page errors)

| Check | Measured |
|---|---|
| Touch layer / desktop | mobile `html.touch` + `.touch-ui` hidden on title; desktop no touch layer, `quality: "full"` |
| Tap-through | title → starter select → playing by tapping |
| Joystick forward | axis (0.00, 1.00), moved 3.36 m, heading error 0.0°, ring visible; release → speed 0.000 m/s |
| Look drag | 120 px × 0.0055 → yaw −0.660 rad; 60 px × 0.0055 → pitch +0.330 rad |
| Mouse look in touch mode | 100 px × 0.0024 → yaw −0.240, pitch −0.120; finger drag still −0.660 / +0.330 |
| Multi-touch | move + look together: axis 1.00, yaw −0.66, speed 6.36 → 6.40 m/s after lifting the look finger |
| Canvas tap / drag | `lastAttackAt` 0 → 0 → 0 (no attack) |
| Attack | tap +1 click / +1 attack; hold ≈ 5 clicks (1 + floor(hold ms / 320) ± 1) accepted as attacks; +0 clicks / +0 attacks after release |
| Jump / glide | tap → air, +0.55 s vy −3.93; second tap in air → glide |
| Dodge | state dodge, stamina 75.0 (−25), ends on ground |
| Sprint toggle | 10.00 m/s (vs 6.41 run), stamina drains, toggles off back to run |
| Stuck input | pause releases axis/shift/ring; drift 0.000 m; blur releases all |
| Portrait | overlay `display:flex` + mode pause; landscape hides it; Resume → playing |
| Skill / Burst | 1 sfx each, cooldown set, energy 0/70, `touch-action: manipulation` |
| Prompt pill | shown: role button, tabindex 0, aria-hidden false, pointer-events auto; tap opens travel and Enter on the focused pill opens it too; closes to playing |
| Hidden prompt pill | not shown: pointer-events none, tabindex −1, aria-hidden true, `elementFromPoint` at its centre hits the canvas, not focused |
| Party card tap | active 0 → 1, mode playing, `touch-action: manipulation` |
| Party / Pause | open correct screen, close / Resume → playing |
| Phone controls help | 1 of 3 columns visible (the 7-row phone column) on touch; desktop has no phone column node |
| Safe-area insets | cutout 47 px left/right + 21 px bottom (CDP `Emulation.setSafeAreaInsetsOverride`): title, starter, pause, party, travel, revive screens pad ≥ 47/47/21 and their panels stay inside the inset rect |
| Renderer preset | touch: dpr 1.25, samples 0, composer + bloom + shadows on, device DPR 2; `?touch=0`: quality full, dpr 1.75, no touch layer |
| Fonts | Cinzel + Outfit loaded; all 7 declared faces loaded, 7 font requests, 0 failed responses |

Suites on the final tree: `npx vitest run` 59/59, `npx vite build` ok, `node tests/smoke.mjs`
39/39, `node tests/movement.mjs` 71/71, `node tests/perf.mjs gpu` 60 fps desktop (numbers
unchanged), `node tests/capture.mjs` errors none, `node tests/touch.mjs` 26/26 local and
`node tests/touch.mjs https://kentorredes.github.io/aetherwild/` 26/26 live.

### Screenshots (`docs/screenshots/`)

`mobile-01-title.png`, `mobile-02-starter.png`, `mobile-03-playing.png` (beacon, wild Sparkit,
prompt pill, held joystick ring, full Burst, party cards, minimap, Party/Pause, orbs),
`mobile-04-pause.png`, `mobile-05-party.png`, `mobile-06-portrait.png` — 844 × 390 at DPR 2
(390 × 844 for portrait), regenerated by the probe on every run (`--no-shots` skips).
Desktop `15-*.png` / `smoke-*.png` were diffed against the pre-change set: party identical, the
rest differ only by live scene / animation timing (desktop UI unchanged).

### Deviations and rulings

- **HUD cluster shipped early (Task 4):** probe checks for the prompt pill, party swap and
  Skill/Burst taps needed the final cluster and HUD z-order (`html.touch .hud { z-index: 16 }`),
  so the cluster layout moved ahead of the compact menus.
- **Touch buttons cancel the compatibility click:** `touchstart` calls `preventDefault()` on
  every touch button so the browser's synthetic mouse click cannot land on the screen that just
  opened under the finger (Pause/Party → Resume at the same top-right spot).
- **Fading screens no longer catch taps:** `#ui button { pointer-events: auto }` beat
  `.screen { pointer-events: none }`; `#ui .screen[data-active="false"] button / .interactive`
  are now `pointer-events: none` (`src/styles/base.css`), for desktop and touch.
- **Compact phone CSS lives in `touch.css`, `screens.css` untouched:** every phone rule is
  scoped `html.touch` + `@media (max-height: 520px)`, so desktop styles cannot regress.
- **Phone controls help** renders as a single column on touch and as a 2-column grid at
  ≤ 520 px height so all 7 rows fit the pause panel; the title toggle clears inline `display`
  so the `.controls` grid applies.
- **Probe multi-touch uses CDP `Input.dispatchTouchEvent` directly:** `touchEnd` carries the
  lifted points (an empty array lifts everything), CDP touch ids are not DOM pointerIds, and the
  probe's own `tapAt` replaces `locator.tap()` (which poisoned later multi-touch gestures).
- **Attack repeat check:** a repeat tick that fires in the last milliseconds before the lift may
  already be queued in `input.clicked`; the probe lets at most that one queued click land
  (+0 → +0 expected) before asserting nothing fires while released.
- **Screenshots are part of the probe** (after `page.reload()` restores the real frame loop;
  `--no-shots` skips), so probe failures are counted before the "no page errors" check.
- A missing `/favicon.ico` is ignored by the font / failed-request check; any other HTTP ≥ 400
  fails it.

### Fresh-context review fixes (Task 8)

- **Prompt pill hit area / accessibility:** the pill no longer carries `interactive` (whose
  `#ui .interactive { pointer-events: auto }` made the faded-out pill a permanent hit target and
  tab stop). It is only clickable through `.hud[data-visible="true"] .prompt-pill.show`, starts
  `tabindex="-1" aria-hidden="true"`, and `syncPromptA11y()` flips both (and blurs a focused pill)
  when it hides or the HUD is hidden. Enter/Space on the focused pill and on party cards
  activates them; the event stops propagating so Space is not also read as Jump.
- **Per-source look deltas:** `input.addLook(dx, dy)` writes `touchLookDelta` (reset in
  `endFrame()` and `clear()`), `mouse.dx/dy` stays mouse-only. `player.js` applies `SENS` to
  the mouse only while `input.locked` and `TOUCH_LOOK_GAIN` to `touchLookDelta` while
  `input.touchLook`. A touchscreen laptop therefore gets the touch layout and preset (mode
  detection stays `maxTouchPoints > 0`, `?touch=0` opts out) but its pointer-locked mouse keeps
  desktop sensitivity.
- **Safe areas on every screen:** `html.touch .screen` pads by
  `max(<floor>, env(safe-area-inset-*))`; the compact phone overrides in `touch.css` use `max()`
  floors too, and the pause / travel / party panels use `max-height: 100%` / `height: 100%`
  instead of `96vh` so they stay inside the bottom inset. Verified with
  `Emulation.setSafeAreaInsetsOverride`.
- **Tap polish:** `.act-btn` and `.pc` get `touch-action: manipulation` and a transparent tap
  highlight on touch.
- **CI permissions:** `pages: write` / `id-token: write` moved from top-level to the `deploy`
  job; the `build` job only has `contents: read`.
