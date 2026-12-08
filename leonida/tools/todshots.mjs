// the four hours at a few spots of the run: node tools/todshots.mjs <tag> [t1,t2,..]  -> shots/<tag>/<hour>_t<sec>.png + sheet.jpg (via python tools/todsheet.py <tag>)
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'tod', times = (process.argv[3] || '12,40,112,268').split(',').map(Number);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.evaluate(() => { const g = window.__game; g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT'); });
let now = 0;
for (const t of times) {
  await p.evaluate((dt) => window.__game.warp(dt), t - now); now = t;
  for (const h of ['day', 'golden', 'dusk', 'night']) {
    await p.evaluate((h) => { const g = window.__game; g.time.apply(h); g.warp(0.001); }, h); await p.waitForTimeout(900);
    await p.screenshot({ path: `shots/${tag}/${h}_t${String(t).padStart(3, '0')}.png` });
  }
  await p.evaluate(() => window.__game.time.apply('day'));
}
console.log('errors', JSON.stringify(errs)); await b.close();
