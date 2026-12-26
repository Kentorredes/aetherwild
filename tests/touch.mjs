// Mobile touch-control probe (dev tool, not part of the unit suite).
// Run a dev server first, then: node tests/touch.mjs [url]
// Loads the game in a phone-emulated Chromium context (844x390, DPR 2, touch) and a plain
// desktop context, freezes the real-time loop, then drives real touches through CDP
// (Input.dispatchTouchEvent) against the touch layer: joystick, drag-look, buttons, menus.
// Pass --no-shots to skip the mobile screenshot capture at the end.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const argv = process.argv.slice(2);
const NO_SHOTS = argv.includes('--no-shots');
const url = argv.find((a) => !a.startsWith('--')) || 'http://localhost:5173/';
const args = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
const browser = await chromium.launch({ headless: true, args });

const results = [];
const errors = [];
function report(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

const DT = 1 / 60;
const MOBILE = { width: 844, height: 390 };
const mctx = await browser.newContext({ viewport: MOBILE, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await mctx.newPage();
page.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('mobile console: ' + m.text()); });
const failedResponses = [];
page.on('response', (r) => { if (r.status() >= 400) failedResponses.push(`${r.status()} ${r.url()}`); });
const cdp = await mctx.newCDPSession(page);
page.setDefaultTimeout(5000);

const step = (sec = DT) => page.evaluate((s) => window.__aetherwild.stepSeconds(s), sec);
const ev = (fn, arg) => page.evaluate(fn, arg);

async function touch(type, pts) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0, radiusX: 4, radiusY: 4, force: 1 })),
  });
}

async function center(sel) {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`no bounding box for ${sel}`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

// CDP touch semantics (verified in tests/_dbg.mjs, ledger Task 3 ruling): touchStart/touchMove
// carry every active point; touchEnd carries the LIFTED points (empty lifts everything).
// The touchPoint `id` is not the DOM pointerId (Chromium offsets it), so tests match by point.
async function tapAt(pt, holdMs = 30, held = []) {
  await touch('touchStart', [...held, { x: pt.x, y: pt.y, id: 9 }]);
  await page.waitForTimeout(holdMs);
  await touch('touchEnd', [{ x: pt.x, y: pt.y, id: 9 }]);
  await page.waitForTimeout(30);
}
const tap = async (sel) => tapAt(await center(sel));
const STICK_HELD = [{ x: 150, y: 190, id: 1 }];

async function dragAt(x0, y0, x1, y1, id = 4, steps = 8) {
  const pt = (i) => ({ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps, id });
  await touch('touchStart', [pt(0)]);
  for (let i = 1; i <= steps; i++) await touch('touchMove', [pt(i)]);
  await page.waitForTimeout(30);
  await touch('touchEnd', [pt(steps)]);
  await page.waitForTimeout(30);
}

async function visible(sel) {
  return ev((s) => {
    const n = document.querySelector(s);
    if (!n) return false;
    const cs = getComputedStyle(n);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.01 && n.getClientRects().length > 0;
  }, sel);
}

async function startAt(cy) {
  await ev((yaw) => {
    const aw = window.__aetherwild;
    const p = aw.ctx.player;
    p.cameraYaw = yaw;
    p.cameraPitch = 0.28;
  }, cy);
  await step(2 * DT);
}

// A heading from the spawn with a clear, flat runway (same idea as tests/movement.mjs).
async function pickRunway() {
  return ev(() => {
    const aw = window.__aetherwild;
    const ctx = aw.ctx;
    const x = aw.SPAWN.x, z = aw.SPAWN.z;
    const h0 = aw.heightAt(x, z);
    let best = null;
    for (let k = 0; k < 72; k++) {
      const cy = (k / 72) * Math.PI * 2;
      const dx = -Math.sin(cy), dz = -Math.cos(cy);
      let violation = 0, minClear = 99;
      for (let s = -3; s <= 16.5; s += 0.25) {
        const px = x + dx * s, pz = z + dz * s;
        const h = aw.heightAt(px, pz);
        if (h < 0.25 || Math.abs(h - h0) > 0.85) violation += 1 + Math.abs(h - h0);
        for (const c of ctx.props.colliders) {
          const clear = Math.hypot(px - c.x, pz - c.z) - c.r;
          if (clear < 1.55) violation += (1.55 - clear) * 10;
          if (clear < minClear) minClear = clear;
        }
      }
      const score = -violation * 100 + Math.min(minClear, 4);
      if (!best || score > best.score) best = { cy, dx, dz, score, violation, minClear };
    }
    return best;
  });
}

async function reset(species = 'cindercub') {
  await touch('touchEnd', []).catch(() => {});
  await page.waitForTimeout(20);
  await ev((sp) => {
    const aw = window.__aetherwild;
    aw.ctx.touch?.release?.();
    aw.start(sp);
    aw.input.setAxis(0, 0);
    aw.input.setVirtualKey('ShiftLeft', false);
    const p = aw.ctx.player;
    p.stamina = 100;
    p.cameraPitch = 0.28;
    p.cameraYaw = 0;
  }, species);
  await page.waitForTimeout(20);
}

const axis = () => ev(() => ({ ...window.__aetherwild.input.axis }));
const playerSnap = () => ev(() => {
  const p = window.__aetherwild.ctx.player;
  return {
    x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: p.vel.x, vy: p.vel.y, vz: p.vel.z,
    state: p.state, stamina: p.stamina, yaw: p.yaw, cameraYaw: p.cameraYaw, cameraPitch: p.cameraPitch,
  };
});
const sfxCount = (name) => ev((n) => (window.__sfx || []).filter((x) => x === n).length, name);

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
  await page.waitForTimeout(3000);

  // Spy on sound effects so we can count attacks/skills without touching gameplay code.
  await ev(() => {
    const a = window.__aetherwild.ctx.audio;
    if (!a || a.__sfxSpy) return;
    const orig = a.playSfx.bind(a);
    window.__sfx = [];
    a.playSfx = (name, opts) => { window.__sfx.push(name); return orig(name, opts); };
    a.__sfxSpy = true;
  });

  // ------------------------------------------------------------------ check 1
  const s1 = await ev(() => ({
    htmlTouch: document.documentElement.classList.contains('touch'),
    ui: !!document.querySelector('.touch-ui'),
    vis: document.querySelector('.touch-ui')?.dataset.visible ?? null,
    mode: window.__aetherwild.snapshot().mode,
    rotateHidden: (() => { const n = document.querySelector('.touch-rotate'); return !n || getComputedStyle(n).display === 'none'; })(),
  }));
  report('mobile: touch layer present and hidden on the title',
    s1.htmlTouch && s1.ui && s1.vis === 'false' && s1.mode === 'title' && s1.rotateHidden, JSON.stringify(s1));

  // Freeze the real-time frame loop; from here on only stepSeconds() advances the game.
  await ev(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(250);

  // ------------------------------------------------------------------ check 2 (desktop)
  let desktopControlsText = null;
  let desktopQuality = null;
  {
    const dctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const dpage = await dctx.newPage();
    dpage.on('pageerror', (e) => errors.push('desktop pageerror: ' + e.message));
    dpage.on('console', (m) => { if (m.type() === 'error') errors.push('desktop console: ' + m.text()); });
    await dpage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await dpage.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
    await dpage.waitForTimeout(600);
    const d = await dpage.evaluate(() => ({
      htmlTouch: document.documentElement.classList.contains('touch'),
      ui: !!document.querySelector('.touch-ui'),
      rotate: !!document.querySelector('.touch-rotate'),
      lookActive: window.__aetherwild.input.lookActive,
      touchLook: window.__aetherwild.input.touchLook,
      quality: window.__aetherwild.ctx.view.quality,
    }));
    desktopQuality = d.quality;
    report('desktop: no touch layer, no html.touch', !d.htmlTouch && !d.ui && !d.rotate && !d.touchLook && !d.lookActive, JSON.stringify(d));
    // Desktop controls help (compared against the phone column in check 21).
    await dpage.evaluate(() => document.querySelector('[data-action="controls"]')?.click());
    await dpage.waitForTimeout(120);
    desktopControlsText = await dpage.evaluate(() => document.querySelector('.title-controls')?.textContent ?? '');
    await dctx.close();
  }

  // ------------------------------------------------------------------ check 3
  // Real taps are sent through our own CDP helper rather than locator.tap(): Playwright's tap
  // fires touchStart and touchEnd in parallel, which leaves Chromium's gesture recognizer in a
  // state where later two-finger drags arrive non-cancelable (a probe artifact, not a game bug).
  // The DOM still receives a genuine touch sequence and synthesizes the click.
  try {
    await tapAt(await center('[data-action="begin-journey"]'));
    await page.waitForTimeout(250);
    const mid = await ev(() => window.__aetherwild.snapshot().mode);
    await tapAt(await center('.starter-choose'));
    await page.waitForTimeout(400);
    const after = await ev(() => ({
      mode: window.__aetherwild.snapshot().mode,
      vis: document.querySelector('.touch-ui')?.dataset.visible ?? null,
      htmlTouch: document.documentElement.classList.contains('touch'),
    }));
    report('tap-through: title → starter select → playing', mid === 'starterSelect' && after.mode === 'playing' && after.vis === 'true', `mid=${mid} after=${JSON.stringify(after)}`);
  } catch (e) {
    report('tap-through: title → starter select → playing', false, 'threw: ' + e.message);
  }

  const runway = await pickRunway();

  // ------------------------------------------------------------------ check 4
  try {
    await reset();
    await startAt(runway.cy);
    const p0 = await playerSnap();
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await page.waitForTimeout(40);
    const a = await axis();
    const ring = await visible('.touch-stick-base');
    await step(0.6);
    const p1 = await playerSnap();
    const dx = p1.x - p0.x, dz = p1.z - p0.z;
    const dist = Math.hypot(dx, dz);
    const heading = Math.atan2(-dx, -dz);
    const err = Math.abs(Math.atan2(Math.sin(heading - p1.cameraYaw), Math.cos(heading - p1.cameraYaw)));
    const ok = a.y > 0.9 && Math.abs(a.x) < 0.05 && dist > 1.2 && err < (25 * Math.PI) / 180 && ring;
    report('joystick drag forward moves the player', ok,
      `axis=(${a.x.toFixed(2)},${a.y.toFixed(2)}) moved=${dist.toFixed(2)} m headingErr=${((err * 180) / Math.PI).toFixed(1)}° ring=${ring}`);
  } catch (e) { report('joystick drag forward moves the player', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 5
  try {
    await touch('touchEnd', []);
    await page.waitForTimeout(40);
    const a = await axis();
    const ring = await visible('.touch-stick-base');
    await step(1.0);
    const p = await playerSnap();
    const speed = Math.hypot(p.vx, p.vz);
    report('releasing the joystick stops the player', a.x === 0 && a.y === 0 && speed < 0.1 && !ring,
      `axis=(${a.x},${a.y}) speed=${speed.toFixed(3)} m/s ring=${ring}`);
  } catch (e) { report('releasing the joystick stops the player', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 6
  try {
    await reset();
    await startAt(runway.cy);
    const b = await playerSnap();
    await dragAt(500, 120, 620, 120, 4, 8);
    await step(DT);
    const m = await playerSnap();
    const dyaw = m.cameraYaw - b.cameraYaw;
    await dragAt(500, 120, 500, 180, 4, 6);
    await step(DT);
    const e2 = await playerSnap();
    const dpitch = e2.cameraPitch - m.cameraPitch;
    const ok = Math.abs(dyaw + 120 * 0.0055) <= 0.08 && Math.abs(dpitch - 60 * 0.0055) <= 0.06;
    report('look drag rotates camera yaw and pitch', ok,
      `yawΔ=${dyaw.toFixed(3)} rad (expect -0.660) pitchΔ=${dpitch.toFixed(3)} rad (expect +0.330)`);
  } catch (e) { report('look drag rotates camera yaw and pitch', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 7
  try {
    await reset();
    await startAt(runway.cy);
    const b = await playerSnap();
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await touch('touchStart', [{ x: 150, y: 190, id: 1 }, { x: 500, y: 120, id: 2 }]);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [{ x: 150, y: 190, id: 1 }, { x: 500 + i * 15, y: 120, id: 2 }]);
    }
    await page.waitForTimeout(60);
    const a1 = await axis();
    await step(DT);
    const m = await playerSnap();
    await step(0.4);
    const m2 = await playerSnap();
    const yawDelta = m.cameraYaw - b.cameraYaw;
    // Lift only the look finger: touchEnd carries the points that are lifted; the stick stays.
    await touch('touchEnd', [{ x: 620, y: 120, id: 2 }]);
    await page.waitForTimeout(60);
    const a2 = await axis();
    await step(0.3);
    const m3 = await playerSnap();
    const speedAfterLookLift = Math.hypot(m3.vx, m3.vz);
    const ok = a1.y > 0.9 && Math.abs(yawDelta) > 0.5 && Math.hypot(m2.vx, m2.vz) > 4
      && a2.y > 0.9 && speedAfterLookLift > 4;
    report('multi-touch: move and look together', ok,
      `axis while both=${a1.y.toFixed(2)} yawΔ=${yawDelta.toFixed(2)} speed=${Math.hypot(m2.vx, m2.vz).toFixed(2)} after lifting look finger: axis=${a2.y.toFixed(2)} speed=${speedAfterLookLift.toFixed(2)}`);
  } catch (e) { report('multi-touch: move and look together', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 8
  try {
    await reset();
    await step(0.05);
    const a0 = await ev(() => window.__aetherwild.ctx.playerCombat.lastAttackAt);
    await tapAt({ x: 500, y: 120 });
    await step(DT);
    const a1 = await ev(() => window.__aetherwild.ctx.playerCombat.lastAttackAt);
    await dragAt(500, 120, 520, 120, 4, 4);
    await step(DT);
    const a2 = await ev(() => window.__aetherwild.ctx.playerCombat.lastAttackAt);
    report('canvas tap does not attack, look drag does not attack', a1 === a0 && a2 === a0, `lastAttackAt ${a0} → ${a1} → ${a2}`);
  } catch (e) { report('canvas tap does not attack, look drag does not attack', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 9
  try {
    await reset();
    await step(0.05);
    const c0 = await sfxCount('attack');
    await tapAt(await center('[data-touch="attack"]'));
    await step(DT);
    const c1 = await sfxCount('attack');
    const c = await center('[data-touch="attack"]');
    await touch('touchStart', [{ x: c.x, y: c.y, id: 5 }]);
    // Hold for ~1.44 s of real time while the game time advances with it.
    for (let i = 0; i < 24; i++) { await page.waitForTimeout(60); await step(0.06); }
    const c2 = await sfxCount('attack');
    await touch('touchEnd', [{ x: c.x, y: c.y, id: 5 }]);
    // A repeat tick that fired in the last milliseconds before the lift may still be sitting in
    // input.clicked waiting for the next step; let at most that one queued click land.
    await page.waitForTimeout(40);
    await step(0.05);
    const cQuiet = await sfxCount('attack');
    await page.waitForTimeout(700);
    await step(0.1);
    const c3 = await sfxCount('attack');
    const extra = c2 - c1;
    report('attack button fires once per tap and repeats while held', c1 - c0 === 1 && extra >= 2 && extra <= 4 && cQuiet - c2 <= 1 && c3 === cQuiet,
      `tap +${c1 - c0}, hold +${extra}, after release +${cQuiet - c2} then +${c3 - cQuiet}`);
  } catch (e) { report('attack button fires once per tap and repeats while held', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 10
  try {
    await reset();
    await step(0.1);
    const jump = await center('[data-touch="jump"]');
    await tapAt(jump);
    await page.waitForTimeout(30);
    await step(0.05);
    const s1a = await playerSnap();
    await step(0.55);
    const s1b = await playerSnap();
    await tapAt(jump);
    await step(DT);
    const s2 = await playerSnap();
    report('jump button jumps and a second tap in air opens the glide', s1a.state === 'air' && s1b.state === 'air' && s1b.vy < 0 && s2.state === 'glide',
      `after tap=${s1a.state} (+0.55s: ${s1b.state}, vy=${s1b.vy.toFixed(2)}) second tap=${s2.state}`);
  } catch (e) { report('jump button jumps and a second tap in air opens the glide', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 11
  try {
    await reset();
    await step(0.1);
    await tapAt(await center('[data-touch="dodge"]'));
    await step(DT);
    const s1 = await playerSnap();
    await step(0.45);
    const s2 = await playerSnap();
    report('dodge button dodges and ends on the ground', s1.state === 'dodge' && Math.abs(s1.stamina - 75) <= 1 && s2.state === 'ground',
      `state=${s1.state} stamina=${s1.stamina.toFixed(1)} then ${s2.state}`);
  } catch (e) { report('dodge button dodges and ends on the ground', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 12
  try {
    await reset();
    await startAt(runway.cy);
    const p0 = await playerSnap();
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await page.waitForTimeout(30);
    const sprintC = await center('[data-touch="sprint"]');
    await tapAt(sprintC, 30, STICK_HELD);
    const on = await ev(() => ({
      down: window.__aetherwild.input.isDown('ShiftLeft'),
      cls: document.querySelector('[data-touch="sprint"]').classList.contains('on'),
    }));
    await step(0.9);
    const p1 = await playerSnap();
    const sprintSpeed = Math.hypot(p1.vx, p1.vz);
    await tapAt(sprintC, 30, STICK_HELD);
    const off = await ev(() => ({
      down: window.__aetherwild.input.isDown('ShiftLeft'),
      cls: document.querySelector('[data-touch="sprint"]').classList.contains('on'),
    }));
    await step(0.5);
    const p2 = await playerSnap();
    const runSpeed = Math.hypot(p2.vx, p2.vz);
    const ok = on.down && on.cls && sprintSpeed > 8.5 && p1.stamina < 95 && !off.down && !off.cls && runSpeed >= 6.2 && runSpeed <= 6.6;
    report('sprint toggle sprints and drains stamina', ok,
      `sprint=${sprintSpeed.toFixed(2)} m/s stamina=${p1.stamina.toFixed(1)} → run=${runSpeed.toFixed(2)} m/s (from ${p0.z.toFixed(1)} to ${p2.z.toFixed(1)})`);
  } catch (e) { report('sprint toggle sprints and drains stamina', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 13
  try {
    await reset();
    await startAt(runway.cy);
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await page.waitForTimeout(30);
    await tapAt(await center('[data-touch="sprint"]'), 30, STICK_HELD);
    await page.waitForTimeout(30);
    // At rest with stick + sprint held: pause must release both, resume must not move the player.
    await ev(() => window.__aetherwild.setMode('pause'));
    await page.waitForTimeout(60);
    const rel = await ev(() => ({
      axis: { ...window.__aetherwild.input.axis },
      shift: window.__aetherwild.input.isDown('ShiftLeft'),
      cls: document.querySelector('[data-touch="sprint"]').classList.contains('on'),
      vis: document.querySelector('.touch-ui')?.dataset.visible ?? null,
      mode: window.__aetherwild.snapshot().mode,
    }));
    const r0 = await playerSnap();
    await ev(() => window.__aetherwild.setMode('playing'));
    await page.waitForTimeout(60);
    await step(0.5);
    const r1 = await playerSnap();
    const drift = Math.hypot(r1.x - r0.x, r1.z - r0.z);
    // Moving phase: pause while sprinting, resume -> must coast to a stop, not keep sprinting.
    await reset();
    await startAt(runway.cy);
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await page.waitForTimeout(30);
    await tapAt(await center('[data-touch="sprint"]'), 30, STICK_HELD);
    await step(0.3);
    const m0 = await playerSnap();
    await ev(() => window.__aetherwild.setMode('pause'));
    await page.waitForTimeout(60);
    await ev(() => window.__aetherwild.setMode('playing'));
    await page.waitForTimeout(60);
    await step(1.0);
    const m1 = await playerSnap();
    const coastSpeed = Math.hypot(m1.vx, m1.vz);
    const coastDist = Math.hypot(m1.x - m0.x, m1.z - m0.z);
    const ok = rel.mode === 'pause' && rel.axis.x === 0 && rel.axis.y === 0 && !rel.shift && !rel.cls && rel.vis === 'false'
      && drift < 0.05 && coastSpeed < 0.1 && coastDist < 1.5;
    report('leaving play releases every touch input', ok,
      `paused: axis=(${rel.axis.x},${rel.axis.y}) shift=${rel.shift} cls=${rel.cls}; drift=${drift.toFixed(3)} m; moving coast=${coastDist.toFixed(2)} m, end speed=${coastSpeed.toFixed(3)}`);
  } catch (e) { report('leaving play releases every touch input', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 14
  try {
    await reset();
    await startAt(runway.cy);
    await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
    await touch('touchMove', [{ x: 150, y: 190, id: 1 }]);
    await page.waitForTimeout(30);
    await tapAt(await center('[data-touch="sprint"]'), 30, STICK_HELD);
    await page.waitForTimeout(30);
    const before = await ev(() => ({
      axis: { ...window.__aetherwild.input.axis },
      shift: window.__aetherwild.input.isDown('ShiftLeft'),
    }));
    await ev(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(60);
    const after = await ev(() => ({
      axis: { ...window.__aetherwild.input.axis },
      shift: window.__aetherwild.input.isDown('ShiftLeft'),
      cls: document.querySelector('[data-touch="sprint"]').classList.contains('on'),
      ring: getComputedStyle(document.querySelector('.touch-stick-base')).display !== 'none',
    }));
    report('window blur releases touch input', before.axis.y > 0.9 && before.shift && after.axis.x === 0 && after.axis.y === 0 && !after.shift && !after.cls && !after.ring,
      `before axis.y=${before.axis.y.toFixed(2)} shift=${before.shift}; after axis=(${after.axis.x},${after.axis.y}) shift=${after.shift} cls=${after.cls}`);
  } catch (e) { report('window blur releases touch input', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 15
  try {
    await touch('touchEnd', []).catch(() => {});
    await reset();
    await startAt(runway.cy);
    const before = await ev(() => window.__aetherwild.snapshot().mode);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(220);
    const port = await ev(() => ({
      mode: window.__aetherwild.snapshot().mode,
      display: getComputedStyle(document.querySelector('.touch-rotate')).display,
      vis: (() => { const n = document.querySelector('.touch-rotate'); const r = n.getBoundingClientRect(); return r.width >= 380 && r.height >= 800; })(),
    }));
    await page.setViewportSize(MOBILE);
    await page.waitForTimeout(220);
    const land = await ev(() => ({
      mode: window.__aetherwild.snapshot().mode,
      display: getComputedStyle(document.querySelector('.touch-rotate')).display,
    }));
    await ev(() => window.__aetherwild.setMode('playing'));
    await page.waitForTimeout(60);
    const back = await ev(() => ({ mode: window.__aetherwild.snapshot().mode, vis: document.querySelector('.touch-ui').dataset.visible }));
    const ok = before === 'playing' && port.mode === 'pause' && port.display !== 'none' && port.vis
      && land.mode === 'pause' && land.display === 'none' && back.mode === 'playing' && back.vis === 'true';
    report('portrait shows the rotate overlay and pauses play', ok,
      `portrait: mode=${port.mode} display=${port.display}; landscape: mode=${land.mode} display=${land.display}; resume=${back.mode}`);
  } catch (e) { report('portrait shows the rotate overlay and pauses play', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 17
  try {
    await reset();
    await ev(() => { window.__sfx.length = 0; });
    await tap('.act-skill');
    await step(1 / 60);
    const sk = await ev(() => {
      const aw = window.__aetherwild;
      aw.ctx.hud.update(1 / 60);
      const a = aw.ctx.store.get().party[0];
      return {
        sfx: (window.__sfx || []).filter((x) => x === 'skill').length,
        cooling: document.querySelector('.act-skill').classList.contains('cooling'),
        cd: (aw.ctx.playerCombat.cooldowns.get(a.uid)?.skillUntil || 0) > aw.ctx.now,
      };
    });
    await step(1.8);
    await ev(() => {
      const aw = window.__aetherwild;
      const a = aw.ctx.store.get().party[0];
      a.energy = a.maxEnergy;
      aw.store.emit('energyChanged', { creature: a, energy: a.maxEnergy, max: a.maxEnergy });
    });
    await step(1 / 60);
    await tap('.act-burst');
    await step(1 / 60);
    const bu = await ev(() => {
      const aw = window.__aetherwild;
      const a = aw.ctx.store.get().party[0];
      return {
        sfx: (window.__sfx || []).filter((x) => x === 'burst').length,
        energy: a.energy, max: a.maxEnergy,
      };
    });
    // Burst spends the energy bar (it refills slowly, so allow a step of regen).
    report('skill and burst HUD buttons fire from touch', sk.sfx === 1 && sk.cooling && sk.cd && bu.sfx === 1 && bu.max > 0 && bu.energy < bu.max * 0.2,
      `skill=${JSON.stringify(sk)} burst=${JSON.stringify(bu)}`);
  } catch (e) { report('skill and burst HUD buttons fire from touch', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 18
  try {
    await reset();
    await ev(() => { window.__aetherwild.teleportToBeacon('heartfield'); });
    await step(2);
    const pill = await ev(() => {
      const aw = window.__aetherwild;
      aw.ctx.hud.update(1 / 60);
      const n = document.querySelector('.prompt-pill');
      return {
        show: n.classList.contains('show'),
        interactive: n.classList.contains('interactive'),
        role: n.getAttribute('role'),
        text: n.textContent.trim(),
        pe: getComputedStyle(n).pointerEvents,
        mode: aw.snapshot().mode,
      };
    });
    await page.waitForTimeout(260);
    await tap('.prompt-pill');
    await step(0.1);
    const after = await ev(() => ({ mode: window.__aetherwild.snapshot().mode, screen: window.__aetherwild.ui().activeScreen() }));
    await ev(() => window.__aetherwild.setMode('playing'));
    await page.waitForTimeout(60);
    const closed = await ev(() => window.__aetherwild.snapshot().mode);
    const ok = pill.show && pill.interactive && pill.role === 'button' && pill.pe === 'auto' && pill.mode === 'playing'
      && after.mode === 'travel' && after.screen === 'travel' && closed === 'playing';
    report('prompt pill tap interacts (beacon rest)', ok, `pill=${JSON.stringify(pill)} after=${JSON.stringify(after)} closed=${closed}`);
  } catch (e) { report('prompt pill tap interacts (beacon rest)', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 19
  try {
    await reset();
    const cap = await ev(() => {
      const aw = window.__aetherwild;
      const p = aw.ctx.player;
      aw.clearEnemies();
      p.yaw = 0; p.cameraYaw = 0;
      const pos = aw.snapshot().player;
      aw.spawn('sparkit', { x: pos.x + 2, z: pos.z - 4, hpPct: 20, level: 3 });
      aw.forceRoll(true);
      const first = aw.tryCapture();
      return { first, party: aw.snapshot().party.length };
    });
    await step(1.4);
    await ev(() => window.__aetherwild.forceRoll(null));
    await step(0.4);
    const before = await ev(() => {
      const aw = window.__aetherwild;
      const nodes = [...document.querySelectorAll('.hud-party .pc')];
      const b = nodes[1]?.getBoundingClientRect();
      return {
        party: aw.snapshot().party.length, active: aw.snapshot().activeIndex, cards: nodes.length,
        pe: nodes[1] ? getComputedStyle(nodes[1]).pointerEvents : null,
        role: nodes[1]?.getAttribute('role') ?? null,
        pt: b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null,
      };
    });
    if (before.pt) await tapAt(before.pt);
    await step(2 / 60);
    const after = await ev(() => ({ active: window.__aetherwild.snapshot().activeIndex, mode: window.__aetherwild.snapshot().mode }));
    const ok = cap.first && cap.party === 1 && before.party === 2 && before.cards === 2 && before.active === 0
      && before.pe === 'auto' && before.role === 'button' && before.pt && after.active === 1 && after.mode === 'playing';
    report('party card tap swaps the active creature', ok, `capture=${JSON.stringify(cap)} before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  } catch (e) { report('party card tap swaps the active creature', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 20
  try {
    await reset();
    const state = () => ev(() => ({
      mode: window.__aetherwild.snapshot().mode,
      screen: window.__aetherwild.ui().activeScreen(),
      vis: document.querySelector('.touch-ui').dataset.visible,
    }));
    await tap('[data-touch="party"]');
    await page.waitForTimeout(120);
    const m1 = await state();
    await tap('.party-close');
    await page.waitForTimeout(120);
    const m2 = await state();
    await tap('[data-touch="pause"]');
    await page.waitForTimeout(120);
    const m3 = await state();
    await tap('[data-action="resume"]');
    await page.waitForTimeout(120);
    const m4 = await state();
    const ok = m1.mode === 'partyMenu' && m1.screen === 'party' && m1.vis === 'false'
      && m2.mode === 'playing' && m2.vis === 'true'
      && m3.mode === 'pause' && m3.screen === 'pause' && m3.vis === 'false'
      && m4.mode === 'playing' && m4.screen === null && m4.vis === 'true';
    report('party and pause buttons open their menus and resume returns', ok,
      `party=${JSON.stringify(m1)} close=${JSON.stringify(m2)} pause=${JSON.stringify(m3)} resume=${JSON.stringify(m4)}`);
  } catch (e) { report('party and pause buttons open their menus and resume returns', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 21
  try {
    await ev(() => window.__aetherwild.toTitle());
    await page.waitForTimeout(300);
    await tap('[data-action="controls"]');
    await page.waitForTimeout(200);
    const info = await ev(() => {
      const n = document.querySelector('.title-controls');
      const cs = n ? getComputedStyle(n) : null;
      return { text: n?.textContent || '', shown: !!n && cs.display !== 'none' && n.getBoundingClientRect().height > 0 };
    });
    const hasPhone = info.text.includes('On a phone');
    const ok = info.shown && hasPhone && desktopControlsText !== null && !desktopControlsText.includes('On a phone');
    report('controls help shows the phone column on touch only', ok, `mobilePhone=${hasPhone} shown=${info.shown} desktopPhone=${desktopControlsText?.includes('On a phone') ?? null}`);
  } catch (e) { report('controls help shows the phone column on touch only', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 23 (renderer preset)
  try {
    const mob = await ev(() => ({
      quality: window.__aetherwild.ctx.view.quality,
      dpr: window.__aetherwild.ctx.renderer.getPixelRatio(),
      shadows: window.__aetherwild.ctx.renderer.shadowMap.enabled,
      composer: !!window.__aetherwild.ctx.view.composer,
      bloom: !!window.__aetherwild.ctx.view.bloom,
      samples: window.__aetherwild.ctx.view.composer?.renderTarget1?.samples ?? 0,
      deviceDpr: window.devicePixelRatio,
    }));
    // A touch phone that explicitly opts out with ?touch=0 gets the full desktop preset and no touch layer.
    let forced = null;
    {
      const fctx = await browser.newContext({ viewport: MOBILE, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      const fpage = await fctx.newPage();
      fpage.on('pageerror', (e) => errors.push('touch=0 pageerror: ' + e.message));
      await fpage.goto(url + (url.includes('?') ? '&' : '?') + 'touch=0', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await fpage.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
      await fpage.waitForTimeout(300);
      forced = await fpage.evaluate(() => ({
        quality: window.__aetherwild.ctx.view.quality,
        dpr: window.__aetherwild.ctx.renderer.getPixelRatio(),
        ui: !!document.querySelector('.touch-ui'),
        htmlTouch: document.documentElement.classList.contains('touch'),
      }));
      await fctx.close();
    }
    const ok = mob.quality === 'touch' && mob.dpr <= 1.25 && mob.deviceDpr === 2 && mob.shadows && mob.composer && mob.bloom && mob.samples === 0
      && desktopQuality === 'full' && forced.quality === 'full' && forced.dpr > 1.25 && !forced.ui && !forced.htmlTouch;
    report('renderer reports the touch preset', ok, `mobile=${JSON.stringify(mob)} desktop=${desktopQuality} touch0=${JSON.stringify(forced)}`);
  } catch (e) { report('renderer reports the touch preset', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ check 24 (fonts + failed requests)
  try {
    const fonts = await ev(async () => {
      await document.fonts.ready;
      const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.weight}`);
      const files = performance.getEntriesByType('resource').filter((r) => /fonts\//.test(r.name)).map((r) => r.name.split('/').pop());
      return {
        cinzel: document.fonts.check('600 16px Cinzel'),
        outfit: document.fonts.check('400 16px Outfit'),
        set: document.fonts.size, loaded, files,
      };
    });
    // A missing favicon.ico is ignored (the page declares favicon.svg); any other failed request counts.
    const bad = failedResponses.filter((x) => !/\/favicon\.ico$/.test(x));
    const ok = fonts.cinzel && fonts.outfit && fonts.loaded.length >= 2 && fonts.files.length >= 2 && bad.length === 0;
    report('fonts load on the live build', ok, `check=${fonts.cinzel}/${fonts.outfit} loaded=${fonts.loaded.length}/${fonts.set} files=${fonts.files.length} failed=${bad.length ? JSON.stringify(bad.slice(0, 4)) : 'none'}`);
  } catch (e) { report('fonts load on the live build', false, 'threw: ' + e.message); }

  // ------------------------------------------------------------------ mobile screenshots (real-time)
  // Reload so the real frame loop runs again (the checks above froze rAF and stepped manually).
  if (!NO_SHOTS) {
    try {
      mkdirSync(SHOTS, { recursive: true });
      const shot = async (name) => {
        const file = `mobile-${name}`;
        await page.screenshot({ path: join(SHOTS, file) });
        console.log('shot', file);
      };
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
      await page.waitForTimeout(2800);
      await shot('01-title.png');

      // Starter select (tap through like a player).
      await tap('[data-action="begin-journey"]');
      await page.waitForSelector('.starter-card', { timeout: 5000 });
      await page.waitForTimeout(800);
      await shot('02-starter.png');

      // Playing: stand at the Heartfield beacon with a wild neighbour, Burst charged, prompt pill up
      // and the joystick held so its ring is visible.
      await tap('[data-action="choose"][data-species="cindercub"]');
      await page.waitForTimeout(1500);
      await ev(() => { window.__aetherwild.teleportToBeacon('heartfield'); });
      await page.waitForTimeout(4200); // let the region discovery card finish
      await ev(() => {
        const aw = window.__aetherwild;
        const { ctx } = aw;
        aw.clearEnemies();
        const p = ctx.player;
        const a = aw.store.get().party[0];
        a.energy = a.maxEnergy;
        aw.store.emit('energyChanged', { creature: a, energy: a.maxEnergy, max: a.maxEnergy });
        const fx = -Math.sin(p.cameraYaw), fz = -Math.cos(p.cameraYaw);
        const sx = p.pos.x + fx * 5.2 - fz * 1.4, sz = p.pos.z + fz * 5.2 + fx * 1.4;
        aw.spawn('sparkit', { x: sx, z: sz, level: 3, hpPct: 80 });
        p.stamina = 100;
      });
      await page.waitForTimeout(700);
      await touch('touchStart', [{ x: 150, y: 250, id: 1 }]);
      await page.waitForTimeout(200);
      await touch('touchMove', [{ x: 180, y: 224, id: 1 }]);
      await page.waitForTimeout(500);
      await shot('03-playing.png');
      await touch('touchEnd', [{ x: 180, y: 224, id: 1 }]);
      await page.waitForTimeout(250);

      // Pause.
      await tap('[data-touch="pause"]');
      await page.waitForTimeout(700);
      await shot('04-pause.png');
      await tap('[data-action="resume"]');
      await page.waitForTimeout(450);

      // Party: catch two more so cards and stable are populated, then open the party menu.
      await ev(() => {
        const aw = window.__aetherwild;
        const p = aw.snapshot().player;
        for (const sp of ['sparkit', 'chillop']) {
          aw.spawn(sp, { x: p.x + 1.2, z: p.z - 4.5, level: 3, hpPct: 18 });
          aw.forceRoll(true);
          aw.tryCapture();
          aw.stepSeconds(1.3);
        }
        aw.forceRoll(null);
        aw.grantShards(10);
      });
      await page.waitForTimeout(500);
      await tap('[data-touch="party"]');
      await page.waitForTimeout(800);
      await shot('05-party.png');
      await tap('.party-close');
      await page.waitForTimeout(500);

      // Portrait: rotate overlay shown and play paused.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(900);
      await shot('06-portrait.png');
      await page.setViewportSize(MOBILE);
      await page.waitForTimeout(300);
    } catch (e) {
      errors.push('mobile screenshots: ' + e.message);
    }
  }

  // ------------------------------------------------------------------ check 22
  report('no page errors', errors.length === 0, errors.length ? errors.slice(0, 4).join(' | ') : 'none');
} catch (e) {
  report('probe crashed', false, e.message);
}

const passed = results.filter((r) => r.ok).length;
console.log(`\ntouch checks passed: ${passed}/${results.length}`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
