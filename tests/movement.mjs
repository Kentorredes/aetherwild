// Per-species movement probe (dev tool, not part of the test suite).
// Run a dev server first, then: node tests/movement.mjs [url]
// Freezes the page's rAF loop, then drives the simulation deterministically with
// aw.stepSeconds(1/60) to measure acceleration, top speed, stopping distance, jump peak,
// reversal time, sprint, dodge distance, glide sink and mid-glide profile swap for the
// controlled creature, plus wild-creature inertia / water / frozen / faint checks.
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:5173/';
const args = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
const browser = await chromium.launch({ headless: true, args });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
await page.waitForTimeout(2500);

// Stop the real-time frame loop; from here on only stepSeconds() advances the game.
await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
await page.waitForTimeout(250);

const result = await page.evaluate(() => {
  const aw = window.__aetherwild;
  const { ctx, input } = aw;
  const p = ctx.player;
  const DT = 1 / 60;
  const step = () => aw.stepSeconds(DT);
  const speed = () => Math.hypot(p.vel.x, p.vel.z);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const checks = [];
  const rows = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); };

  // Profile numbers mirrored from src/game/handling.js (pinned there by unit tests) so this
  // probe can assert in-engine results against the documented design table.
  const PROFILE = {
    mizzlet:    { run: 6.2, accel: 18, brake: 15, turn: 15,   peak: 2.00, gravity: 19,   sprintF: 1.58,   sink: 1.7, dodge: 19.4 },
    cindercub:  { run: 6.4, accel: 12, brake: 12, turn: 11,   peak: 1.80, gravity: 22,   sprintF: 1.5625, sink: 2.4, dodge: 18.4 },
    sparkit:    { run: 7.2, accel: 20, brake: 18, turn: 16,   peak: 1.95, gravity: 21,   sprintF: 1.58,   sink: 2.7, dodge: 20.4 },
    chillop:    { run: 5.8, accel: 13, brake: 12, turn: 11,   peak: 1.70, gravity: 23,   sprintF: 1.55,   sink: 2.3, dodge: 17.6 },
    bouldrin:   { run: 5.6, accel: 6,  brake: 5,  turn: 5.5,  peak: 1.42, gravity: 25,   sprintF: 1.45,   sink: 4.0, dodge: 14.6 },
    runewarden: { run: 5.4, accel: 4.5, brake: 3.8, turn: 4.2, peak: 1.32, gravity: 26,   sprintF: 1.40,   sink: 4.4, dodge: 13.6 },
  };
  // A dodge covers 22 fixed 60 Hz frames (k = 1 -> 0, sum of the 0.55 + 0.45k falloff = 17.05);
  // accumulated float time can let one extra frame at the 0.55 tail factor slip in.
  const dashDist = (id) => (PROFILE[id].dodge / 60) * 17.05;
  const dashTol = (id) => (PROFILE[id].dodge * 0.55) / 60 + 0.04;
  const sprintSpeed = (id) => PROFILE[id].run * PROFILE[id].sprintF;
  // Semi-implicit Euler loses v0*dt/2 of height compared to v0^2/(2g); simulate the discrete
  // peak so the probe checks the engine against what its integrator can actually produce.
  function simJumpPeak(id) {
    const { peak, gravity: g } = PROFILE[id];
    let v = Math.sqrt(2 * g * peak), y = 0, best = 0;
    for (let i = 0; i < 400; i++) { v -= g * DT; y += v * DT; if (y > best) best = y; }
    return best;
  }

  // Pick a straight, flat, collider-free runway from a start point, so runs, reversals,
  // sprints and dashes never touch the Heartfield beacon collider at (0, 14) or a prop.
  // Returns the camera yaw that makes W run along it, plus the forward unit vector.
  function pickRunway(x, z) {
    const h0 = aw.heightAt(x, z);
    let best = null;
    for (let k = 0; k < 36; k++) {
      const cy = (k / 36) * Math.PI * 2;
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
  }

  let runway = pickRunway(0, 22);
  function fresh(id) {
    input.clear();
    aw.clearEnemies();
    aw.start(id);
    aw.clearEnemies();
  }
  function place(id) {
    const cy = runway.cy;
    aw.teleport(0, 22);
    p.yaw = cy; p.cameraYaw = cy; p.cameraPitch = 0.2;
    p.stamina = 100; p._spaceBuf = 0; p._coyote = 0;
    step(); step();
    p.stamina = 100;
    input.clear();
  }

  // ---------- controlled creature: per-species handling ----------
  const SPECIES = ['mizzlet', 'cindercub', 'sparkit', 'chillop', 'bouldrin', 'runewarden'];
  for (const id of SPECIES) {
    try {
      const P = PROFILE[id];
      fresh(id);
      const model = p.activeModel;

      // A. acceleration + top speed (hold W from rest at the start of the runway).
      place(id);
      input.keys.add('KeyW');
      for (let i = 0; i < 15; i++) step(); // 0.25 s
      const v25 = speed();
      for (let i = 15; i < 43; i++) step(); // 0.7167 s
      const v072 = speed();
      for (let i = 43; i < 72; i++) step(); // 1.2 s
      const vRun = speed();

      // B. stop distance from run (release W).
      input.keys.delete('KeyW');
      let stopDist = 0, frames = 0, sx = p.pos.x, sz = p.pos.z;
      while (frames < 180) {
        step(); frames++;
        stopDist += Math.hypot(p.pos.x - sx, p.pos.z - sz);
        sx = p.pos.x; sz = p.pos.z;
        if (speed() < 0.05) break;
      }

      // C. jump peak, landing squash, and release of the shared root coupling.
      place(id);
      input.pressedKeys.add('Space');
      let peak = 0, landSquash = 0, landed = false, jf = 0;
      for (; jf < 120; jf++) {
        step();
        const rise = p.pos.y - aw.heightAt(p.pos.x, p.pos.z);
        if (rise > peak) peak = rise;
        if (jf > 3 && p.state === 'ground') { landed = true; landSquash = p._squash; break; }
      }
      const jumpPeakAtLanding = peak;
      // Root must be visibly compressed during the landing frames, then spring back (scale,
      // pitch and lean all released).
      let minScaleY = 9;
      for (let i = 0; i < 40; i++) {
        step();
        minScaleY = Math.min(minScaleY, model.root.scale.y / model.scale);
      }
      const rootAfterLand = { sx: model.root.scale.x / model.scale, sy: model.root.scale.y / model.scale, rx: model.root.rotation.x, rz: model.root.rotation.z };

      // D. reversal: from run forward, press S and time until facing and moving backward.
      place(id);
      input.keys.add('KeyW');
      for (let i = 0; i < 72; i++) step();
      input.keys.delete('KeyW'); input.keys.add('KeyS');
      const targetYaw = Math.atan2(runway.dx, runway.dz); // facing -dir
      let rev = -1;
      for (let i = 0; i < 120; i++) {
        step();
        const backSp = -(p.vel.x * runway.dx + p.vel.z * runway.dz);
        if (backSp > 0 && Math.abs(wrap(targetYaw - p.yaw)) < 0.14) { rev = (i + 1) * DT; break; }
      }
      input.keys.delete('KeyS');
      for (let i = 0; i < 60; i++) step();

      // E. sprint (Shift + W for 2 s; even Runewarden's accel 4.5 reaches >99% by then).
      place(id);
      input.keys.add('KeyW'); input.keys.add('ShiftLeft');
      for (let i = 0; i < 120; i++) step();
      const vSprint = speed();
      input.keys.delete('ShiftLeft');
      for (let i = 0; i < 30; i++) step();
      input.keys.delete('KeyW');
      for (let i = 0; i < 120; i++) step();

      // F. dodge (tap Shift) distance.
      place(id);
      input.keys.add('ShiftLeft'); step(); input.keys.delete('ShiftLeft');
      let dash = 0, guard = 0;
      do {
        const x0 = p.pos.x, z0 = p.pos.z;
        step();
        dash += Math.hypot(p.pos.x - x0, p.pos.z - z0);
        guard++;
      } while (p.state === 'dodge' && guard < 40);
      const dodgeEndState = p.state;
      for (let i = 0; i < 30; i++) step();

      // G. dodge out of a forward run (back along the runway): the dodge must exit carrying the
      // dash's tail speed along the dodge direction, not the stale forward run velocity.
      place(id);
      aw.teleport(runway.dx * 6, 22 + runway.dz * 6); // start 6 m along the runway so the backward dodge + slide stay on it
      p.stamina = 100; step(); input.clear();
      input.keys.add('KeyW');
      for (let i = 0; i < 72; i++) step();
      const vBeforeDodge = speed();
      input.keys.delete('KeyW');
      input.keys.add('KeyS'); input.keys.add('ShiftLeft');
      step();
      input.keys.delete('ShiftLeft');
      let gGuard = 0;
      while (p.state !== 'dodge' && gGuard < 12) { step(); gGuard++; }
      input.clear();
      let dGuard = 0;
      while (p.state === 'dodge' && dGuard < 80) { step(); dGuard++; }
      const dodgeRushEndState = p.state;
      const tail = P.dodge * 0.55;
      const vBack = -(p.vel.x * runway.dx + p.vel.z * runway.dz);
      const vLat = Math.abs(-p.vel.x * runway.dz + p.vel.z * runway.dx);
      let slide = 0, restFrames = 0;
      sx = p.pos.x; sz = p.pos.z;
      for (; restFrames < 240; restFrames++) {
        step();
        slide += Math.hypot(p.pos.x - sx, p.pos.z - sz);
        sx = p.pos.x; sz = p.pos.z;
        if (speed() < 0.05) break;
      }
      const restSpeed = speed();
      rows.push({ id, runTarget: P.run, v25, v072, vRun, stopDist, peak, jumpTarget: P.peak, jumpSim: simJumpPeak(id), rev, vSprint, dash, landSquash });

      check(`${id}: reaches run speed ${P.run}`, Math.abs(vRun - P.run) / P.run < 0.02, `vRun=${vRun.toFixed(2)}`);
      check(`${id}: spins up (reaches 95% within 0.72 s)`, v072 >= vRun * 0.945 && v072 > v25, `v@0.25=${v25.toFixed(2)} v@0.72=${v072.toFixed(2)} (${(100 * v072 / vRun).toFixed(1)}%)`);
      check(`${id}: stops from run within 2.5 m (no pinning)`, stopDist <= 2.5 && stopDist > 0.25, `stop=${stopDist.toFixed(2)} m (v/brake=${(P.run / P.brake).toFixed(2)} m + 1-frame tail)`);
      check(`${id}: jump reaches the profile peak`, landed && Math.abs(peak - simJumpPeak(id)) <= 0.04 && peak <= P.peak + 0.01, `peak=${peak.toFixed(2)} m (ideal ${P.peak} m, discrete ${simJumpPeak(id).toFixed(2)} m)`);
      check(`${id}: reversal under 0.9 s`, rev > 0 && rev <= 0.9 + DT, `rev=${rev > 0 ? rev.toFixed(2) : 'n/a'} s`);
      check(`${id}: sprint matches profile`, Math.abs(vSprint - sprintSpeed(id)) / sprintSpeed(id) < 0.02, `vSprint=${vSprint.toFixed(2)} target=${sprintSpeed(id).toFixed(2)}`);
      check(`${id}: dodge ends on the ground and matches profile distance`, dodgeEndState === 'ground' && Math.abs(dash - dashDist(id)) <= dashTol(id), `dash=${dash.toFixed(2)} m target=${dashDist(id).toFixed(2)} m (±${dashTol(id).toFixed(2)}), end state=${dodgeEndState}`);
      check(`${id}: landing squash compresses then releases`, landed && landSquash > 0.1 && minScaleY < 0.94 && Math.abs(rootAfterLand.sx - 1) < 0.01 && Math.abs(rootAfterLand.sy - 1) < 0.01 && Math.abs(rootAfterLand.rx) < 0.005 && Math.abs(rootAfterLand.rz) < 0.005, `squash@land=${landSquash.toFixed(2)} minScaleY=${minScaleY.toFixed(3)} scale after=${rootAfterLand.sx.toFixed(3)} rotX=${rootAfterLand.rx.toFixed(4)} rotZ=${rootAfterLand.rz.toFixed(4)}`);
      check(`${id}: dodge out of a run exits along the dodge direction with tail speed`, dodgeRushEndState === 'ground' && Math.abs(vBack - tail) <= 0.6 && vLat <= 0.4 && restSpeed < 0.05 && slide <= tail / P.brake + 0.3, `ran at ${vBeforeDodge.toFixed(2)} m/s, exit back=${vBack.toFixed(2)} lateral=${vLat.toFixed(2)} (tail=${tail.toFixed(2)}), slide ${slide.toFixed(2)} m (v/brake=${(tail / P.brake).toFixed(2)} m), rest=${restSpeed.toFixed(3)}`);
    } catch (err) {
      check(`${id}: probe ran`, false, String(err && err.message || err));
    }
  }

  // ---------- footstep cadence: sprint steps come faster than run steps ----------
  // Spy on the synthesised 'step' cue (shared rule: stepInterval * clamp(runSpeed / speed)).
  const footsteps = {};
  try {
    const sfx = ctx.audio;
    const origSfx = sfx && typeof sfx.playSfx === 'function' ? sfx.playSfx : null;
    let stepCalls = 0, sprintStepCalls = 0;
    if (origSfx) sfx.playSfx = function (name, opts) { if (name === 'step') { stepCalls++; if (opts && opts.sprint) sprintStepCalls++; } return origSfx.call(this, name, opts); };
    try {
      fresh('cindercub'); place('cindercub');
      input.keys.add('KeyW');
      for (let i = 0; i < 72; i++) step(); // settle at run speed
      stepCalls = 0; sprintStepCalls = 0;
      for (let i = 0; i < 120; i++) step(); // 2 s at run
      footsteps.runSteps = stepCalls;
      input.keys.add('ShiftLeft');
      for (let i = 0; i < 100; i++) step(); // reach sprint speed
      stepCalls = 0; sprintStepCalls = 0;
      for (let i = 0; i < 120; i++) step(); // 2 s at sprint
      footsteps.sprintSteps = sprintStepCalls;
      footsteps.staminaLeft = p.stamina;
      input.keys.delete('ShiftLeft'); input.keys.delete('KeyW');
      for (let i = 0; i < 60; i++) step();
    } finally {
      if (origSfx) sfx.playSfx = origSfx;
    }
  } catch (err) {
    footsteps.error = String(err && err.message || err);
  }
  check('footsteps: sprint steps come faster than run steps (Cindercub, 2 s)', !footsteps.error && footsteps.runSteps >= 5 && footsteps.runSteps <= 7 && footsteps.sprintSteps >= footsteps.runSteps + 3 && footsteps.sprintSteps <= 12, footsteps.error || `run=${footsteps.runSteps} steps/2 s (interval 0.32 s), sprint=${footsteps.sprintSteps} steps/2 s (interval 0.32 × 6.4/10.0 = 0.205 s)`);

  // Ordering: weight shows up in how the creatures move.
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  if (byId.runewarden && byId.sparkit && byId.bouldrin && byId.mizzlet) {
    check('handling ordering: heavies stop later than lights', byId.runewarden.stopDist > byId.sparkit.stopDist && byId.bouldrin.stopDist > byId.mizzlet.stopDist, `runewarden=${byId.runewarden.stopDist.toFixed(2)} sparkit=${byId.sparkit.stopDist.toFixed(2)} bouldrin=${byId.bouldrin.stopDist.toFixed(2)} mizzlet=${byId.mizzlet.stopDist.toFixed(2)}`);
    check('handling ordering: heavies accelerate slower', byId.runewarden.v25 < byId.bouldrin.v25 && byId.bouldrin.v25 < byId.sparkit.v25 && byId.runewarden.v25 < byId.mizzlet.v25, `v@0.25 runewarden=${byId.runewarden.v25.toFixed(2)} bouldrin=${byId.bouldrin.v25.toFixed(2)} sparkit=${byId.sparkit.v25.toFixed(2)}`);
    check('handling ordering: heavies reverse slower', byId.runewarden.rev > byId.bouldrin.rev && byId.bouldrin.rev > byId.sparkit.rev, `runewarden=${byId.runewarden.rev.toFixed(2)} bouldrin=${byId.bouldrin.rev.toFixed(2)} sparkit=${byId.sparkit.rev.toFixed(2)}`);
    check('handling ordering: heavies sprint and dash shorter', byId.runewarden.vSprint < byId.sparkit.vSprint && byId.bouldrin.dash < byId.sparkit.dash && byId.runewarden.dash < byId.bouldrin.dash, `sprint runewarden=${byId.runewarden.vSprint.toFixed(2)} sparkit=${byId.sparkit.vSprint.toFixed(2)}; dash bouldrin=${byId.bouldrin.dash.toFixed(2)} runewarden=${byId.runewarden.dash.toFixed(2)}`);
    check('handling ordering: light jumper beats heavy jumper', byId.sparkit.peak > byId.bouldrin.peak && byId.mizzlet.peak > byId.runewarden.peak, `sparkit=${byId.sparkit.peak.toFixed(2)} bouldrin=${byId.bouldrin.peak.toFixed(2)} mizzlet=${byId.mizzlet.peak.toFixed(2)} runewarden=${byId.runewarden.peak.toFixed(2)}`);
  }

  // ---------- glide + mid-glide profile swap ----------
  const glide = {};
  try {
    input.clear();
    aw.start('mizzlet');
    aw.clearEnemies();
    aw.teleport(-132, 50);
    step();
    aw.clearEnemies();
    p.pos.y = aw.heightAt(-132, 50) + 20;
    p.state = 'air';
    p._coyote = 0; p._spaceBuf = 0; p.vel.set(0, -1.5, 0);
    p.yaw = 0; p.cameraYaw = 0; p.cameraPitch = 0.14; p.stamina = 100;
    input.keys.add('KeyW'); input.pressedKeys.add('Space');
    step();
    glide.stateAfterOpen = p.state;
    for (let i = 0; i < 40; i++) step();
    let y0 = p.pos.y;
    for (let i = 0; i < 30; i++) step();
    glide.mizzletSink = (y0 - p.pos.y) / 0.5;
    glide.mizzletFwd = Math.hypot(p.vel.x, p.vel.z);
    // Swap the active creature mid-glide through the same path the party swap uses.
    const st = aw.store.get();
    const nb = { ...st.party[0], speciesId: 'bouldrin', speed: 5.6 };
    st.party[0] = nb; st.activeIndex = 0;
    p.setActiveCreature(nb);
    glide.stateAfterSwap = p.state;
    glide.creatureAfterSwap = p.activeModel.speciesId;
    for (let i = 0; i < 12; i++) step();
    y0 = p.pos.y;
    for (let i = 0; i < 30; i++) step();
    glide.bouldrinSink = (y0 - p.pos.y) / 0.5;
    glide.bouldrinFwd = Math.hypot(p.vel.x, p.vel.z);
    glide.stateAtEnd = p.state;
    glide.staminaLeft = p.stamina;
    glide.heightLeft = p.pos.y - aw.heightAt(p.pos.x, p.pos.z);
  } catch (err) {
    glide.error = String(err && err.message || err);
  }
  input.keys.delete('KeyW');
  check('glide: opens from falling with Space', glide.stateAfterOpen === 'glide', `state=${glide.stateAfterOpen}`);
  check('glide: mizzlet sink matches profile (1.7 m/s)', Math.abs((glide.mizzletSink ?? 0) - 1.7) <= 0.15, `sink=${(glide.mizzletSink ?? NaN).toFixed(2)} m/s fwd=${(glide.mizzletFwd ?? NaN).toFixed(2)} m/s`);
  check('glide: stays gliding after swapping to bouldrin', glide.stateAfterSwap === 'glide' && glide.creatureAfterSwap === 'bouldrin', `state=${glide.stateAfterSwap} model=${glide.creatureAfterSwap}`);
  check('glide: bouldrin sink (4.0 m/s) applies mid-glide', Math.abs((glide.bouldrinSink ?? 0) - 4.0) <= 0.6 && glide.bouldrinSink > glide.mizzletSink + 1.5, `sink=${(glide.bouldrinSink ?? NaN).toFixed(2)} m/s (mizzlet was ${(glide.mizzletSink ?? NaN).toFixed(2)})`);
  check('glide: bouldrin forward speed drops toward 6.2 m/s', glide.stateAtEnd === 'glide' && glide.bouldrinFwd < glide.mizzletFwd - 1.5 && glide.bouldrinFwd > 5.2, `fwd=${(glide.bouldrinFwd ?? NaN).toFixed(2)} m/s (was ${(glide.mizzletFwd ?? NaN).toFixed(2)})`);

  // ---------- wild creatures ----------
  const wild = {};
  try {
    // Heartfield chase: spawn 9 m up the clear runway so nothing pushes it out of a collider.
    fresh('cindercub');
    place('cindercub');
    const ex = p.pos.x + runway.dx * 9, ez = p.pos.z + runway.dz * 9;
    const eid = aw.spawn('bouldrin', { x: ex, z: ez, level: 3 }); // inside the 10 m alert radius
    const e = ctx.enemies.byId(eid);
    e.nextAttackAt = 1e9; // chase only: never attacks during the probe
    const d0 = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    let maxSp = 0, path = 0, lx = e.pos.x, lz = e.pos.z;
    for (let i = 0; i < 180; i++) {
      step();
      maxSp = Math.max(maxSp, Math.hypot(e.vel.x, e.vel.z));
      path += Math.hypot(e.pos.x - lx, e.pos.z - lz);
      lx = e.pos.x; lz = e.pos.z;
    }
    // Let it settle inside attack range, then watch for jitter.
    for (let i = 0; i < 45; i++) step();
    let jitter = 0; lx = e.pos.x; lz = e.pos.z;
    for (let i = 0; i < 60; i++) { step(); jitter = Math.max(jitter, Math.hypot(e.pos.x - lx, e.pos.z - lz)); lx = e.pos.x; lz = e.pos.z; }
    const d1 = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    const wantYaw = Math.atan2(-(p.pos.x - e.pos.x), -(p.pos.z - e.pos.z));
    wild.chase = { d0, d1, path, maxSp, moveSpeed: e.moveSpeed, jitter, facingErr: Math.abs(wrap(wantYaw - e.yaw)), state: e.state };

    // Frozen enemy must not drift on leftover inertia: fresh target, let it accelerate for
    // ~1.1 s (still ~4 m away at bouldrin's 4.03 m/s chase speed), freeze mid-chase, then
    // hold it frozen for 1 s and confirm it neither drifts nor keeps velocity.
    fresh('cindercub');
    place('cindercub');
    const fex = p.pos.x + runway.dx * 9, fez = p.pos.z + runway.dz * 9;
    const feid = aw.spawn('bouldrin', { x: fex, z: fez, level: 3 });
    const fe = ctx.enemies.byId(feid);
    fe.nextAttackAt = 1e9;
    for (let i = 0; i < 66; i++) step(); // 0.35 s alert + 0.75 s chase
    const spBeforeFreeze = Math.hypot(fe.vel.x, fe.vel.z);
    fe.frozenUntil = ctx.now + 1.5;
    step(); step();
    const fx = fe.pos.x, fz = fe.pos.z;
    for (let i = 0; i < 60; i++) step();
    wild.frozen = { spBeforeFreeze, drift: Math.hypot(fe.pos.x - fx, fe.pos.z - fz), state: fe.state, vel: Math.hypot(fe.vel.x, fe.vel.z) };

    // Faint must clear the shared root coupling (scale, pitch and lean): kill a Sparkit while it
    // is leaning into a turn. Its jack rig never writes root.rotation.z itself, so a leftover
    // bank would stay on the root for the whole faint unless the wrapper resets it.
    fresh('cindercub');
    place('cindercub');
    const kex = p.pos.x + runway.dx * 9, kez = p.pos.z + runway.dz * 9;
    const keid = aw.spawn('sparkit', { x: kex, z: kez, level: 3 });
    const ke = ctx.enemies.byId(keid);
    ke.nextAttackAt = 1e9;
    for (let i = 0; i < 40; i++) step(); // 0.35 s alert + start of chase, straight at the player
    // Sidestep the player so the chaser has to carve a turn and banks into it.
    aw.teleport(p.pos.x + runway.dz * 8, p.pos.z - runway.dx * 8);
    let leanSeen = 0;
    for (let i = 0; i < 90; i++) {
      step();
      leanSeen = Math.max(leanSeen, Math.abs(ke.model.root.rotation.z));
      if (Math.abs(ke.model.root.rotation.z) > 0.08) break;
    }
    const leanAtKill = ke.model.root.rotation.z;
    aw.weaken(keid, 0.5);
    aw.debugHit(keid, 'ember', 9999);
    for (let i = 0; i < 6; i++) step();
    wild.faint = {
      species: 'sparkit', alive: ke.alive, state: ke.state, leanSeen, leanAtKill,
      scaleErr: Math.abs(ke.model.root.scale.x - ke.model.scale),
      pitch: Math.abs(ke.model.root.rotation.x),
      roll: Math.abs(ke.model.root.rotation.z),
    };
  } catch (err) {
    wild.error = String(err && err.message || err);
  }

  // Water: a bouldrin on the Mirrormere shore chasing a swimming player must stop at the waterline.
  try {
    input.clear();
    aw.start('cindercub'); aw.clearEnemies();
    const L = aw.LAKE;
    aw.teleport(L.x, L.z);
    p.stamina = 100;
    step();
    aw.clearEnemies();
    let sx = L.x + 30, sz = L.z;
    for (let r = 20; r < 70; r += 0.5) {
      if (aw.heightAt(L.x + r, L.z) > 0.05) { sx = L.x + r + 3; sz = L.z; break; }
    }
    const wid = aw.spawn('bouldrin', { x: sx, z: sz, level: 3 });
    const we = ctx.enemies.byId(wid);
    we.alerted = true; we.nextAttackAt = 1e9;
    let minH = aw.heightAt(sx, sz), moved = 0, wl = { x: sx, z: sz }, settleMax = 0, startDistW = Math.hypot(p.pos.x - sx, p.pos.z - sz);
    for (let i = 0; i < 300; i++) {
      step();
      const h = aw.heightAt(we.pos.x, we.pos.z);
      if (h < minH) minH = h;
      const d = Math.hypot(we.pos.x - wl.x, we.pos.z - wl.z);
      moved += d;
      if (i >= 270 && d > settleMax) settleMax = d;
      wl.x = we.pos.x; wl.z = we.pos.z;
    }
    wild.water = { shoreX: sx, shoreZ: sz, startDist: startDistW, minH, moved, settleMax, state: we.state, playerState: p.state };
  } catch (err) {
    wild.waterError = String(err && err.message || err);
  }

  return { rows, checks, glide, wild, footsteps, runway: { cy: runway.cy, dx: runway.dx, dz: runway.dz, violation: runway.violation } };
});

// ---------- report ----------
const f = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : String(v));
console.log('runway:', JSON.stringify({ cy: +result.runway.cy.toFixed(3), dx: +result.runway.dx.toFixed(2), dz: +result.runway.dz.toFixed(2), violation: +result.runway.violation.toFixed(2) }));
console.log('\nControlled creature handling (measured in-engine)');
console.log(['species', 'run', 'v@.25', 'v@.72', 'stop m', 'jump m', 'ideal', 'reverse s', 'sprint', 'dash m'].join('\t'));
for (const r of result.rows) {
  console.log([r.id, f(r.vRun), f(r.v25), f(r.v072), f(r.stopDist), f(r.peak), f(r.jumpTarget), f(r.rev), f(r.vSprint), f(r.dash)].join('\t'));
}
const g = result.glide;
console.log('\nFootsteps:', JSON.stringify(result.footsteps));
console.log('Glide:', JSON.stringify(g, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
console.log('Wild:', JSON.stringify(result.wild, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));

// Wild-creature checks are appended here so they print with the rest.
const push = (name, ok, detail = '') => result.checks.push({ name, ok: !!ok, detail });
if (result.wild.error) push('wild: probe ran', false, result.wild.error);
else if (result.wild.chase) {
  const w = result.wild.chase;
  push('wild: bouldrin chases with smooth inertia and no jitter', w.d1 < w.d0 - 4 && w.maxSp <= w.moveSpeed * 1.05 && w.maxSp > w.moveSpeed * 0.6 && w.jitter < 0.02, `dist ${f(w.d0)}→${f(w.d1)} m, max speed ${f(w.maxSp)}/${f(w.moveSpeed)} m/s, settle jitter ${f(w.jitter, 3)} m`);
  push('wild: bouldrin faces its target at rest', w.facingErr < 0.35 && w.state === 'chase', `facing error ${f(w.facingErr)} rad, state=${w.state}`);
  if (result.wild.frozen) {
    const z = result.wild.frozen;
    push('wild: frozen enemy holds still with zero velocity', z.spBeforeFreeze > 0.5 && z.drift < 0.02 && z.vel < 0.001, `speed before freeze ${f(z.spBeforeFreeze)} m/s, drift ${f(z.drift, 3)} m over 1 s, state=${z.state}`);
  } else push('wild: frozen probe produced data', false, 'no data');
  if (result.wild.faint) {
    const fa = result.wild.faint;
    push('wild: faint clears root scale, pitch and lean (killed while banking)', !fa.alive && fa.state === 'faint' && fa.leanSeen > 0.08 && Math.abs(fa.leanAtKill) > 0.05 && fa.scaleErr < 1e-6 && fa.pitch < 1e-6 && fa.roll < 1e-6, `alive=${fa.alive} state=${fa.state} lean before kill=${f(fa.leanAtKill, 3)} rad, after: scaleErr=${fa.scaleErr} pitch=${fa.pitch} roll=${f(fa.roll, 6)}`);
  } else push('wild: faint probe produced data', false, 'no data');
} else push('wild: chase probe produced data', false, 'no data');
if (result.wild.waterError) push('wild: water probe ran', false, result.wild.waterError);
else if (result.wild.water) {
  const w = result.wild.water;
  push('wild: sliding bouldrin never enters water deeper than 0.75 m', w.minH >= -0.751, `min terrain height ${f(w.minH, 3)} m (water depth ${f(Math.max(0, -w.minH), 3)} m)`);
  push('wild: bouldrin walks to the shore and settles without jitter', w.moved > 1.5 && w.settleMax < 0.02 && w.playerState === 'swim', `moved ${f(w.moved)} m, settle max step ${f(w.settleMax, 4)} m, state=${w.state}, player=${w.playerState}`);
} else push('wild: water probe produced data', false, 'no data');

console.log('\nChecks');
for (const c of result.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  — ${c.detail}` : ''}`);
const failed = result.checks.filter((c) => !c.ok);
console.log(`\n${result.checks.length - failed.length}/${result.checks.length} movement checks passed; page errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}`);
await browser.close();
process.exit(failed.length || errors.length ? 1 : 0);
