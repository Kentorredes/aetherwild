// Performance probe (dev tool, not part of the test suite). Run a dev server first, then: node tests/perf.mjs [gpu|sw] [url]
import { chromium } from 'playwright';
const mode = process.argv[2] || 'gpu';
const url = process.argv[3] || 'http://localhost:5173/';
const args = mode === 'sw'
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio']
  : ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ headless: true, args });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => !!window.__aetherwild, null, { timeout: 30000 });
await page.waitForTimeout(2000);
const gl = await page.evaluate(() => {
  const c = document.createElement('canvas').getContext('webgl2');
  const ext = c && c.getExtension('WEBGL_debug_renderer_info');
  return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
});
console.log('mode', mode, 'renderer:', gl, 'dpr:', await page.evaluate(() => window.devicePixelRatio));
await page.evaluate(() => { window.__aetherwild.start('cindercub'); });
await page.waitForTimeout(2200);
async function sample(label, ms = 5000) {
  await page.evaluate(() => window.__aetherwild.resetPerf());
  await page.waitForTimeout(ms);
  const p = await page.evaluate(() => window.__aetherwild.perf());
  const { samples, drawBuffers, textures, ...rest } = p;
  console.log(label.padEnd(30), JSON.stringify(rest), `samples=${samples}`);
  return p;
}
await sample('heartfield spawn (idle)', 5000);
await page.evaluate(() => { const aw = window.__aetherwild; const p = aw.snapshot().player; for (let i = 0; i < 3; i++) aw.spawn('sparkit', { x: p.x - 2 + i * 2, z: p.z - 5 - i * 0.5, level: 1 }); });
await sample('heartfield + 3 sparkit', 5000);
await page.evaluate(() => { const aw = window.__aetherwild; aw.teleport(10, 6); });
await page.waitForTimeout(300);
await page.evaluate(() => { const aw = window.__aetherwild; const p = aw.snapshot().player; for (let i = 0; i < 3; i++) aw.spawn('breezle', { x: p.x - 2.5 + i * 2.5, z: p.z - 5.5, level: 3 }); });
await sample('heartfield + 6 enemies', 5000);

const regions = [['mirrormere', -70, 40], ['frostspine', 0, -95], ['cindercrag', 85, 75], ['stormreach', 110, 5], ['ruinhollow', 0, 105]];
for (const [name, x, z] of regions) {
  await page.evaluate(([x, z]) => {
    const aw = window.__aetherwild; aw.clearEnemies(); aw.teleport(x, z);
    const p = aw.snapshot().player; aw.ctx.player.cameraPitch = 0.12;
    // spawn the region's own population by re-entering via start-like region change: use teleport + spawnRegion
    aw.ctx.enemies.spawnRegion(aw.store.get().region);
  }, [x, z]);
  await page.waitForTimeout(1600);
  await sample(name + ' (wild pop)', 3000);
}
console.log('errors', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();

