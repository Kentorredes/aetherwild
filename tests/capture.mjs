// Visual QA capture helper (dev tool, not part of the test suite).
// Usage: node tests/capture.mjs [url] [prefix]   (default url http://localhost:5173/, prefix 15)
// Boots the game in Chromium at 1440x900 and walks the main flows, saving 1440x900
// screenshots to docs/screenshots/<prefix>-*.png. Prefers the real GPU (d3d11) and falls
// back to SwiftShader WebGL if that is unavailable.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'docs', 'screenshots');
const URL = process.argv[2] || 'http://localhost:5173/';
const PREFIX = process.argv[3] || '15';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const gpu = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
  try {
    const b = await chromium.launch({ headless: true, args: gpu });
    return b;
  } catch {
    const sw = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
    return chromium.launch({ headless: true, args: sw });
  }
}

mkdirSync(SHOTS, { recursive: true });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { const file = `${PREFIX}-${name}`; await page.screenshot({ path: join(SHOTS, file) }); console.log('shot', file); };

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
await sleep(2800);
const renderer = await ev(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const e = c && c.getExtension('WEBGL_debug_renderer_info');
  return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a';
});
console.log('renderer:', renderer);

// 1. Title
await shot('title.png');

// 2. Starter select
await page.click('[data-action="begin-journey"]');
await page.waitForSelector('.starter-card', { timeout: 5000 });
await sleep(800);
await shot('starter.png');

// 3. Exploring Heartfield (Cindercub)
await page.click('[data-action="choose"][data-species="cindercub"]');
await sleep(1400);
await ev(() => { const p = window.__aetherwild.ctx.player; p.cameraPitch = 0.16; });
await sleep(500);
await shot('heartfield.png');

// 4. Gliding toward Mirrormere
const glide = await ev(async () => {
  const aw = window.__aetherwild;
  const { ctx, input } = aw;
  const p = ctx.player;
  const sx = -132, sz = 50;
  const tx = aw.LAKE.x, tz = aw.LAKE.z;
  const yaw = Math.atan2(-(tx - sx), -(tz - sz));
  aw.teleport(sx, sz);
  aw.stepSeconds(0.05); // lets the region change fire and seed Mirrormere's wilds...
  aw.clearEnemies(); // ...which we hide for a clean vista
  p.pos.y = aw.heightAt(sx, sz) + 14;
  p.state = 'air';
  p._coyote = 0; p._spaceBuf = 0; // otherwise Space would burn the coyote-jump instead of opening the glider
  p.vel.set(0, -1.5, 0);
  p.yaw = yaw; p.cameraYaw = yaw; p.cameraPitch = 0.14;
  p.stamina = 100;
  input.keys.add('KeyW');
  input.pressedKeys.add('Space');
  aw.stepSeconds(0.2);
  aw.stepSeconds(0.45);
  return { state: p.state, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw, region: aw.store.get().region, ground: aw.heightAt(p.pos.x, p.pos.z) };
});
console.log('glide state', JSON.stringify(glide));
await sleep(260);
await shot('glide.png');
await ev(() => { window.__aetherwild.ctx.input.keys.delete('KeyW'); });

// 5. Combat with reactions + damage numbers
await ev(() => {
  const aw = window.__aetherwild;
  const { ctx } = aw;
  aw.teleport(0, 22);
  ctx.player.yaw = 0; ctx.player.cameraYaw = 0; ctx.player.cameraPitch = 0.16;
  ctx.player.stamina = 100;
  ctx.player.pos.y = aw.heightAt(0, 22);
  ctx.player.vel.set(0, 0, 0);
});
await sleep(3800); // let the Heartfield discovery card finish before the action shot
const combat = await ev(() => {
  const aw = window.__aetherwild;
  const { ctx } = aw;
  ctx.player.yaw = 0; ctx.player.cameraYaw = 0; ctx.player.cameraPitch = 0.16;
  ctx.enemies.clear();
  const a = aw.spawn('chillop', { x: -2.7, z: 17.0, level: 5, hpPct: 92, aura: 'frost' });
  const b = aw.spawn('sparkit', { x: 2.6, z: 17.5, level: 3, hpPct: 70, aura: 'tide' });
  const c = aw.spawn('breezle', { x: 0.2, z: 14.2, level: 4, hpPct: 88 });
  return { a, b, c };
});
await sleep(700);
const hits = await ev(({ a, b }) => {
  const aw = window.__aetherwild;
  // One reaction (Shatter, left) plus a plain same-element hit (Tide on Tide, right):
  // reads cleanly on screen without two splashes stacking into white-out.
  const r1 = aw.debugHit(a, 'ember', 2.0);
  const r2 = aw.debugHit(b, 'tide', 0.6);
  return [r1, r2];
}, combat);
console.log('combat hits', JSON.stringify(hits));
await sleep(200);
await shot('combat.png');

// 6. Frostspine vista (wild population spawns on region entry)
await ev(() => {
  const aw = window.__aetherwild; const { ctx } = aw;
  aw.clearEnemies();
  aw.teleport(-24, -110);
  const p = ctx.player;
  p.pos.y = aw.heightAt(-24, -110);
  p.vel.set(0, 0, 0);
  // Stand on the high plateau and look south across it: yaw = PI faces +Z.
  p.yaw = Math.PI; p.cameraYaw = Math.PI + 0.22; p.cameraPitch = 0.02;
});
await sleep(4400); // discovery card finishes, wild population settles into view
await ev(() => { const p = window.__aetherwild.ctx.player; p.cameraYaw = Math.PI + 0.22; p.cameraPitch = 0.02; });
await sleep(350);
await shot('frostspine.png');

// 7. Party menu: fill party (3) + stable (1), then level the starter twice
const menu = await ev(() => {
  const aw = window.__aetherwild; const { ctx } = aw;
  aw.teleport(0, 22);
  ctx.player.yaw = 0; ctx.player.cameraYaw = 0; ctx.player.cameraPitch = 0.16;
  ctx.player.pos.y = aw.heightAt(0, 22); ctx.player.vel.set(0, 0, 0);
  ctx.enemies.clear();
  const p = aw.snapshot().player;
  const picks = [['sparkit', 'volt'], ['chillop', 'frost'], ['glimmoth', 'gale'], ['breezle', 'gale']];
  const out = [];
  for (const [sp] of picks) {
    aw.spawn(sp, { x: p.x + 1.2, z: p.z - 4.5, level: 3, hpPct: 18 });
    aw.forceRoll(true);
    out.push(aw.tryCapture());
    aw.stepSeconds(1.3);
  }
  aw.forceRoll(null);
  aw.grantShards(16);
  const s = aw.snapshot();
  return { out, party: s.party.map((c) => c.speciesId), stable: s.stable.map((c) => c.speciesId), shards: s.shards };
});
console.log('party', JSON.stringify(menu));
await page.keyboard.press('Tab');
await sleep(800);
await page.click('.pcard:nth-child(1) [data-act="level-up"]');
await sleep(350);
await page.click('.pcard:nth-child(1) [data-act="level-up"]');
await sleep(450);
await shot('party.png');
await page.keyboard.press('Tab');
await sleep(600);

// 8. Awaken Cindercrag beacon, then open the travel modal
await ev(() => { const aw = window.__aetherwild; aw.clearEnemies(); aw.teleportToBeacon('cindercrag'); });
await sleep(900);
await page.keyboard.press('KeyF');
await sleep(650);
await page.keyboard.press('KeyF');
await sleep(750);
await shot('travel.png');
const travelRows = await ev(() => [...document.querySelectorAll('.travel-row')].map((r) => r.textContent.trim().slice(0, 30)));
console.log('travel rows', JSON.stringify(travelRows));
await page.click('.travel-row:has-text("Heartfield") .travel-go');
await sleep(900);

// 9. Party wipe -> revive screen
await ev(() => window.__aetherwild.wipeParty());
await sleep(750);
await shot('revive.png');
await page.click('[data-action="revive"]');
await sleep(800);

const end = await ev(() => { const aw = window.__aetherwild; const s = aw.snapshot(); return { mode: s.mode, region: s.region, party: s.party.map((c) => `${c.speciesId}:L${c.level}`), perf: aw.perf() }; });
console.log('end', JSON.stringify(end));
console.log('errors:', errors.length ? errors.slice(0, 8) : 'none');
await browser.close();
if (errors.length) process.exit(1);


