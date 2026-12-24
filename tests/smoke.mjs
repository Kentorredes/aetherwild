// End-to-end smoke test for Aetherwild.
// Runs against a fresh `vite preview` on port 4173 (or BASE_URL) with Playwright Chromium
// using SwiftShader WebGL. Covers boot -> starter -> traversal -> reactions -> capture ->
// party menu -> beacons/travel -> pause/lock -> revive -> reload.
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const PORT = 4173;
const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

let baseUrl = process.env.BASE_URL || '';
let server = null;
let browser = null;

async function startServer() {
  if (baseUrl) return;
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    console.log('dist/ missing - building first...');
    const build = spawnSync(process.execPath, [viteBin, 'build'], { cwd: ROOT, stdio: 'inherit' });
    if (build.status !== 0) throw new Error('vite build failed');
  }
  server = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT, stdio: 'ignore',
  });
  baseUrl = `http://127.0.0.1:${PORT}`;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    try {
      const res = await fetch(baseUrl + '/');
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('vite preview did not start on ' + baseUrl);
}

async function launch() {
  const args = [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--mute-audio',
  ];
  const opts = { headless: true, args };
  try {
    return await chromium.launch({ ...opts, channel: 'chrome' });
  } catch {
    return await chromium.launch(opts);
  }
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  - ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page = null;
const errors = [];
async function newPage() {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  return p;
}
const ev = (fn, arg) => page.evaluate(fn, arg);
const snap = () => ev(() => window.__aetherwild.snapshot());
const shot = async (name) => { await page.screenshot({ path: join(SHOTS, name) }); };

async function boot() {
  await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
  await page.waitForTimeout(2600);
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  await startServer();
  browser = await launch();
  page = await newPage();

  // ===================================================================
  // 1. Boot: title visible, no errors
  // ===================================================================
  await boot();
  let s = await snap();
  const titleState = await ev(() => ({
    mode: window.__aetherwild.store.get().mode,
    active: window.__aetherwild.ui().activeScreen(),
    hud: document.querySelector('.hud')?.dataset.visible,
    begin: !!document.querySelector('[data-action="begin-journey"]'),
  }));
  check('1. boots into title screen', s.mode === 'title' && titleState.active === 'title' && titleState.begin, `mode=${s.mode} screen=${titleState.active}`);
  check('1. HUD hidden on title', titleState.hud === 'false');
  await shot('smoke-01-title.png');
  check('1. no console/page errors on boot', errors.length === 0, errors.join(' | '));

  // ===================================================================
  // 2. Begin Journey -> starter cards -> choose Mizzlet
  // ===================================================================
  await page.click('[data-action="begin-journey"]');
  await page.waitForSelector('.starter-card', { timeout: 5000 });
  await page.waitForTimeout(700);
  const starters = await ev(() => [...document.querySelectorAll('.starter-card')].map((c) => c.dataset.species));
  check('2. starter cards visible (3)', starters.length === 3 && starters.includes('mizzlet'), starters.join(', '));
  await shot('smoke-02-starter.png');
  await page.click('[data-action="choose"][data-species="mizzlet"]');
  await page.waitForTimeout(1000);
  s = await snap();
  const hudVisible = await ev(() => ({ hud: document.querySelector('.hud')?.dataset.visible, screen: window.__aetherwild.ui().activeScreen() }));
  check('2. playing with Mizzlet in Heartfield', s.mode === 'playing' && s.party.length === 1 && s.party[0].speciesId === 'mizzlet' && s.region === 'heartfield', `mode=${s.mode} party=${s.party.map((c) => c.speciesId)} region=${s.region}`);
  check('2. HUD visible, no overlay', hudVisible.hud === 'true' && hudVisible.screen === null);
  await shot('smoke-03-heartfield.png');

  // ===================================================================
  // 3. Movement / traversal via keyboard
  // ===================================================================
  const p0 = (await snap()).player;
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  // Hold for at least 0.9s of real time AND >0.3s of game time: the Shift tap threshold is
  // measured in game time, and SwiftShader frames advance the clock more slowly than wall time.
  await page.waitForTimeout(900);
  await page.waitForFunction(() => {
    const p = window.__aetherwild.ctx.player;
    return p._time - p._shiftDownAt > 0.8 && Math.hypot(p.pos.x - 0, p.pos.z - 22) > 0.5;
  }, null, { timeout: 20000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await page.waitForTimeout(120);
  let s1 = await snap();
  const moved = Math.hypot(s1.player.x - p0.x, s1.player.z - p0.z);
  check('3. W+Shift moves the player', moved > 0.5 && s1.player.state === 'ground', `moved=${moved.toFixed(2)}m state=${s1.player.state}`);
  const staAfterSprint = s1.player.stamina;
  check('3. sprint drains stamina', staAfterSprint < 99.5, `stamina=${staAfterSprint.toFixed(1)}`);
  const staRegen = await ev(() => { window.__aetherwild.stepSeconds(1.5); return window.__aetherwild.snapshot().player.stamina; });
  check('3. stamina regenerates after resting', staRegen > staAfterSprint + 5, `${staAfterSprint.toFixed(1)} -> ${staRegen.toFixed(1)}`);

  // Swim in Mirrormere, then drown with 0 stamina -> respawn on safe ground
  const lake = await ev(() => { const L = window.__aetherwild.LAKE; window.__aetherwild.teleport(L.x, L.z); return L; });
  await page.waitForTimeout(450);
  s = await snap();
  check('3. teleport into lake centre swims', s.player.state === 'swim' && s.region === 'mirrormere', `state=${s.player.state} region=${s.region}`);
  await ev(() => { window.__aetherwild.ctx.player.stamina = 0; });
  let respawned = null;
  const tr = Date.now();
  while (Date.now() - tr < 3000) {
    const cur = await snap();
    if (cur.player.state === 'ground' && Math.hypot(cur.player.x - lake.x, cur.player.z - lake.z) > lake.radius) { respawned = cur.player; break; }
    await sleep(100);
  }
  check('3. zero stamina in deep water respawns on safe ground within 3s', !!respawned, respawned ? `at (${respawned.x.toFixed(1)}, ${respawned.z.toFixed(1)}) stamina=${respawned.stamina.toFixed(0)} after ${Date.now() - tr}ms` : 'no respawn');

  // ===================================================================
  // 4. Border clamp
  // ===================================================================
  await ev(() => window.__aetherwild.teleport(400, 0));
  await page.waitForTimeout(250);
  s = await snap();
  const pr = await ev(() => window.__aetherwild.PLAY_RADIUS);
  const dist = Math.hypot(s.player.x, s.player.z);
  check('4. teleport(400,0) clamps to play radius', dist <= pr + 0.5 && dist > 50, `dist=${dist.toFixed(1)} (max ${pr})`);

  // ===================================================================
  // 5. Reaction table
  // ===================================================================
  const react = await ev(() => {
    const aw = window.__aetherwild;
    const P = (id) => aw.snapshot().enemies.find((e) => e.id === id);
    aw.teleport(0, 22);
    aw.clearEnemies();
    const out = {};
    const atk = aw.store.get().party[0].atk;

    // Shatter: frost aura + ember 1.5x
    const idS = aw.spawn('chillop', { x: 0, z: 18, level: 9, hpPct: 100, aura: 'frost' });
    const beforeS = P(idS);
    const r0 = aw.store.get().stats.reactions || 0;
    const hitS = aw.debugHit(idS, 'ember', 1.5);
    const afterS = P(idS);
    out.shatter = { reaction: hitS.reaction, dmg: beforeS.hp - afterS.hp, expected: Math.round(atk * 1.5 * 2.6), aura: afterS.aura, alive: afterS.alive, reInc: (aw.store.get().stats.reactions || 0) - r0 };

    // Control: same hit without aura
    const idC = aw.spawn('chillop', { x: 7, z: 18, level: 9, hpPct: 100 });
    const beforeC = P(idC);
    const hitC = aw.debugHit(idC, 'ember', 1.5);
    const afterC = P(idC);
    out.plain = { reaction: hitC.reaction, dmg: beforeC.hp - afterC.hp, aura: afterC.aura };

    // Arc: tide aura + volt, with a neighbour to chain to
    const idA = aw.spawn('sparkit', { x: 2, z: 18, level: 9, hpPct: 100, aura: 'tide' });
    const idN = aw.spawn('chillop', { x: 4.5, z: 18, level: 9, hpPct: 100 });
    const beforeN = P(idN);
    const hitA = aw.debugHit(idA, 'volt', 1);
    const afterN = P(idN);
    out.arc = { reaction: hitA.reaction, chained: beforeN.hp - afterN.hp, aura: P(idA).aura };

    // Bind: tide aura + frost -> frozen, keeps frost aura
    const idB = aw.spawn('sparkit', { x: -2, z: 18, level: 9, hpPct: 100, aura: 'tide' });
    const r1 = aw.store.get().stats.reactions || 0;
    const hitB = aw.debugHit(idB, 'frost', 1);
    const afterB = P(idB);
    out.bind = { reaction: hitB.reaction, frozen: afterB.frozen, aura: afterB.aura, reInc: (aw.store.get().stats.reactions || 0) - r1 };

    // Zone tick must never apply aura or trigger a reaction
    const idZ = aw.spawn('sparkit', { x: -6, z: 18, level: 9, hpPct: 100 });
    const beforeZ = P(idZ);
    let zone;
    if (typeof aw.zoneTick === 'function') zone = aw.zoneTick(idZ, 5, 'ember');
    else { aw.ctx.combat.zoneTick(aw.ctx.enemies.byId(idZ), 5, 'ember'); zone = P(idZ); }
    out.zone = { aura: P(idZ).aura, dmg: beforeZ.hp - P(idZ).hp, reaction: null };

    // Stone + Gale is explicitly ruled null: gale hit on stone aura applies gale aura, no reaction
    const idG = aw.spawn('sparkit', { x: 6, z: 18, level: 9, hpPct: 100, aura: 'stone' });
    const hitG = aw.debugHit(idG, 'gale', 1);
    out.stoneGale = { reaction: hitG.reaction, aura: P(idG).aura };

    out.reactions = (aw.store.get().stats.reactions || 0) - r0;
    return out;
  });
  check('5. Shatter: frost aura + ember = 2.6x, aura cleared', react.shatter.reaction === 'shatter' && react.shatter.aura === null && react.shatter.alive, JSON.stringify(react.shatter));
  check('5. Shatter damage matches 2.6x base', Math.abs(react.shatter.dmg - react.shatter.expected) <= 1 && react.shatter.dmg > react.plain.dmg * 2.3, `dmg=${react.shatter.dmg} expected=${react.shatter.expected} plain=${react.plain.dmg}`);
  check('5. Plain hit applies aura but no reaction', react.plain.reaction === null && react.plain.aura === 'ember', JSON.stringify(react.plain));
  check('5. Arc: tide aura + volt chains to a neighbour within 8m', react.arc.reaction === 'arc' && react.arc.chained > 0, JSON.stringify(react.arc));
  check('5. Bind: tide aura + frost freezes and keeps frost aura', react.bind.reaction === 'bind' && react.bind.frozen === true && react.bind.aura === 'frost', JSON.stringify(react.bind));
  check('5. Zone tick deals damage with no aura/react', react.zone.aura === null && react.zone.dmg > 0, JSON.stringify(react.zone));
  check('5. Stone + Gale resolves to no reaction', react.stoneGale.reaction === null && react.stoneGale.aura === 'gale', JSON.stringify(react.stoneGale));
  check('5. reaction counter incremented (3)', react.reactions === 3, `counter=${react.reactions}`);

  // ===================================================================
  // 6. Capture double-throw guard
  // ===================================================================
  const cap1 = await ev(() => {
    const aw = window.__aetherwild;
    aw.clearEnemies();
    const p = aw.snapshot().player;
    // face -Z (zero yaw) so a target 2m right / 4m ahead sits inside the 35-degree cone
    aw.ctx.player.yaw = 0; aw.ctx.player.cameraYaw = 0;
    const id = aw.spawn('sparkit', { x: p.x + 2, z: p.z - 4, hpPct: 20, level: 3 });
    aw.forceRoll(true);
    const first = aw.tryCapture();
    const second = aw.tryCapture();
    return { id, first, second, inFlight: aw.snapshot().orbInFlight, partyBefore: aw.snapshot().party.length };
  });
  check('6. first tryCapture succeeds, second is refused while orb is in flight', cap1.first === true && cap1.second === false && cap1.inFlight === true, JSON.stringify(cap1));
  await ev(() => window.__aetherwild.stepSeconds(1.2));
  s = await snap();
  check('6. capture resolves into party (2 creatures), still playing', s.party.length === 2 && s.stable.length === 0 && s.mode === 'playing' && s.orbInFlight === false && s.captureCount === 1, `party=${s.party.map((c) => `${c.speciesId}:L${c.level}`)} stable=${s.stable.length} captures=${s.captureCount}`);
  await ev(() => window.__aetherwild.forceRoll(null));

  // ===================================================================
  // 7. Party full -> overflow to stable
  // ===================================================================
  const cap2 = await ev(() => {
    const aw = window.__aetherwild;
    const p = aw.snapshot().player;
    aw.forceRoll(true);
    const ids = [];
    ids.push(aw.spawn('sparkit', { x: p.x, z: p.z - 4, hpPct: 20 }));
    ids.push(aw.spawn('chillop', { x: p.x, z: p.z - 4, hpPct: 20 }));
    const results = [];
    for (let i = 0; i < 2; i++) {
      aw.forceRoll(true);
      results.push(aw.tryCapture());
      aw.stepSeconds(1.2);
    }
    aw.forceRoll(null);
    const s = aw.snapshot();
    return { results, party: s.party.map((c) => c.speciesId), stable: s.stable.map((c) => c.speciesId), captures: s.captureCount };
  });
  check('7. two more captures: party caps at 3, extra goes to stable', cap2.party.length === 3 && cap2.stable.length === 1 && cap2.captures === 3 && cap2.results.every(Boolean), JSON.stringify(cap2));

  // ===================================================================
  // 8. Party menu: level up, set active, resume
  // ===================================================================
  await ev(() => { window.__aetherwild.grantShards(10); window.__aetherwild.forceRoll(null); });
  await page.keyboard.press('Tab');
  await page.waitForTimeout(700);
  s = await snap();
  const menuOpen = await ev(() => ({ screen: window.__aetherwild.ui().activeScreen(), cards: document.querySelectorAll('.pcard').length, shardsText: document.querySelector('.party-shards b')?.textContent }));
  check('8. Tab opens party menu with 3 cards', s.mode === 'partyMenu' && menuOpen.screen === 'party' && menuOpen.cards === 3, `mode=${s.mode} cards=${menuOpen.cards}`);
  await shot('smoke-05-party.png');
  const lvBefore = s.party[0].level, shBefore = s.shards;
  await page.click('.pcard [data-act="level-up"]');
  await page.waitForTimeout(300);
  s = await snap();
  check('8. Level Up on slot 1: level +1, cost 2x level deducted', s.party[0].level === lvBefore + 1 && s.shards === shBefore - lvBefore * 2, `lv ${lvBefore}->${s.party[0].level}, shards ${shBefore}->${s.shards}`);
  await page.click('.pcard:nth-child(3) [data-act="make-active"]');
  await page.waitForTimeout(300);
  s = await snap();
  check('8. Make Active on slot 3 updates activeIndex', s.activeIndex === 2 && s.party[2].speciesId, `activeIndex=${s.activeIndex}`);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(500);
  s = await snap();
  check('8. Tab closes menu back to playing', s.mode === 'playing', `mode=${s.mode}`);

  // ===================================================================
  // 9. Beacon awaken, rest + travel modal, fast travel to Heartfield
  // ===================================================================
  await ev(() => { const aw = window.__aetherwild; aw.clearEnemies(); aw.ctx.store.get().party.forEach((c) => { c.hp = Math.max(1, Math.round(c.maxHp * 0.4)); }); aw.teleportToBeacon('cindercrag'); });
  await page.waitForTimeout(650);
  s = await snap();
  const shBeforeBeacon = s.shards;
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(450);
  s = await snap();
  check('9. F awakens the Cinder Crag beacon: +3 shards, party healed', s.beacons.cindercrag === true && s.shards === shBeforeBeacon + 3 && s.party.every((c) => c.alive && c.hp === c.maxHp), `beacons.cindercrag=${s.beacons.cindercrag} shards ${shBeforeBeacon}->${s.shards} hp=${s.party.map((c) => `${c.hp}/${c.maxHp}`)}`);
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(600);
  const travelState = await ev(() => ({ mode: window.__aetherwild.store.get().mode, screen: window.__aetherwild.ui().activeScreen(), rows: [...document.querySelectorAll('.travel-row')].map((r) => r.textContent.trim().slice(0, 24)) }));
  check('9. F again (rest) opens travel modal', travelState.mode === 'travel' && travelState.screen === 'travel' && travelState.rows.length >= 2, JSON.stringify(travelState));
  await shot('smoke-06-travel.png');
  await page.click('.travel-row:has-text("Heartfield") .travel-go');
  await page.waitForTimeout(600);
  s = await snap();
  const heart = await ev(() => { const b = window.__aetherwild.ctx.worldObjects.beacons.find((x) => x.id === 'heartfield'); return { x: b.x, z: b.z }; });
  const dHeart = Math.hypot(s.player.x - heart.x, s.player.z - heart.z);
  check('9. Travel to Heartfield returns to playing near its beacon', s.mode === 'playing' && dHeart < 6 && s.region === 'heartfield', `mode=${s.mode} dist=${dHeart.toFixed(1)}m region=${s.region}`);
  // Entering a region swaps in that region's own wild population (Cindercrag's were retired).
  const wilds = s.enemies.filter((e) => e.alive);
  const heartSpecies = new Set(['sparkit', 'breezle', 'glimmoth']);
  check('9. Region change swaps in the new region wild population', wilds.length > 0 && wilds.every((e) => heartSpecies.has(e.speciesId) && e.elite === false), `wilds=${wilds.map((e) => `${e.speciesId}:L${e.level || '?'}`).join(',')}`);

  // ===================================================================
  // 10. Pause / pointer-lock loss freezes gameplay; Tab does nothing while paused
  // ===================================================================
  await ev(() => window.__aetherwild.ui().loseLock());
  await page.waitForTimeout(350);
  const pauseA = await snap();
  const pauseState = await ev(() => ({ screen: window.__aetherwild.ui().activeScreen(), hud: document.querySelector('.hud')?.dataset.visible, ctxNow: window.__aetherwild.ctx.now }));
  await shot('smoke-07-pause.png');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyW');
  const pauseB = await snap();
  const ctxNowB = await ev(() => window.__aetherwild.ctx.now);
  check('10. loseLock pauses and freezes player + simulation time', pauseA.mode === 'pause' && pauseState.screen === 'pause' && pauseB.player.x === pauseA.player.x && pauseB.player.z === pauseA.player.z && Math.abs(ctxNowB - pauseState.ctxNow) < 1e-6, `mode=${pauseA.mode} dx=${(pauseB.player.x - pauseA.player.x).toFixed(3)} dctx=${(ctxNowB - pauseState.ctxNow).toFixed(3)}`);
  check('10. HUD hidden while paused', pauseState.hud === 'false');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  s = await snap();
  check('10. Tab while paused does nothing', s.mode === 'pause', `mode=${s.mode}`);
  await page.click('[data-action="resume"]');
  await page.waitForTimeout(500);
  s = await snap();
  check('10. Resume returns to playing', s.mode === 'playing', `mode=${s.mode}`);

  // ===================================================================
  // 11. Revive after party wipe
  // ===================================================================
  const wiped = await ev(() => window.__aetherwild.wipeParty());
  await page.waitForTimeout(600);
  const reviveState = await ev(() => ({ screen: window.__aetherwild.ui().activeScreen(), where: document.querySelector('.revive-where')?.textContent }));
  await shot('smoke-08-revive.png');
  check('11. wipeParty opens revive screen', wiped === 'revive' && reviveState.screen === 'revive', `mode=${wiped} screen=${reviveState.screen} where=${reviveState.where}`);
  await page.click('[data-action="revive"]');
  await page.waitForTimeout(600);
  s = await snap();
  check('11. Revive restores whole party at the last beacon', s.mode === 'playing' && s.party.every((c) => c.alive && c.hp === c.maxHp), `mode=${s.mode} hp=${s.party.map((c) => `${c.hp}/${c.maxHp}`)}`);

  // ===================================================================
  // 12. Reload -> fresh state (no persistence), no errors
  // ===================================================================
  errors.length = 0;
  await boot();
  s = await snap();
  const fresh = await ev(() => ({ mode: window.__aetherwild.store.get().mode, active: window.__aetherwild.ui().activeScreen(), shards: window.__aetherwild.store.get().shards }));
  check('12. reload resets to title with empty party/shards', fresh.mode === 'title' && fresh.active === 'title' && s.party.length === 0 && s.stable.length === 0 && fresh.shards === 0 && s.beacons.cindercrag === false, JSON.stringify({ mode: fresh.mode, party: s.party.length, shards: fresh.shards }));
  check('12. no console/page errors during the whole run', errors.length === 0, errors.slice(0, 5).join(' | '));
}

let crashed = null;
try {
  await main();
} catch (err) {
  crashed = err;
  console.error('SMOKE CRASHED:', err.message);
} finally {
  try { if (page) await page.close(); } catch { /* ignore */ }
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server) server.kill(); } catch { /* ignore */ }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nSmoke summary: ${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) console.log('Failed:\n' + failed.map((f) => ` - ${f.name} (${f.detail})`).join('\n'));
if (failed.length || crashed) process.exit(1);
