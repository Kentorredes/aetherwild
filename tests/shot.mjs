// Screenshot helper: node tests/shot.mjs <url> <out.png> [waitMs] [evalJs]
// Launches headless Chromium (Playwright, falling back to installed Chrome),
// waits, screenshots, and reports console/page errors.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [url = 'http://localhost:5173', out = 'docs/screenshots/shot.png', waitMs = '3500', evalJs = ''] = process.argv.slice(2);
mkdirSync(dirname(out), { recursive: true });

const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'];
let browser;
try {
  browser = await chromium.launch({ headless: true, args });
} catch (err) {
  console.warn('bundled chromium failed, trying channel chrome:', err.message.split('\n')[0]);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args });
}

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(Number(waitMs));
if (evalJs) {
  try {
    const res = await page.evaluate(evalJs);
    console.log('eval →', JSON.stringify(res));
    await page.waitForTimeout(900);
  } catch (err) {
    errors.push(`eval error: ${err.message}`);
  }
}
await page.screenshot({ path: out });
console.log(`screenshot: ${out}`);
if (errors.length) {
  console.log('ERRORS:\n' + errors.slice(0, 12).join('\n'));
  await browser.close();
  process.exit(1);
}
console.log('no console errors');
await browser.close();
