// Autopilot capture at fixed run times (seconds since the demo starts), to compare frame-for-frame with "new refrence.mp4".
// usage: node tools/run.mjs <tag> [t1,t2,...] [--w 1280 --h 720]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const args = process.argv.slice(2), tag = args[0] || 'run';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const W = +opt('w', 1280), H = +opt('h', 720);
const times = (args[1] && !args[1].startsWith('--') ? args[1] : '1,4,8,12,16,20,24,28,31,34,37,40').split(',').map(Number);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: W, height: H } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
// restart the run from a known zero, then step the sim deterministically
await p.evaluate(() => { const g = window.__game; g.state.frozen = true; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' })); });
await p.evaluate(() => { const g = window.__game; g.input.onKey('KeyR'); g.input.onKey('KeyT'); window.__t0 = g.info().t; });
let now = 0;
for (const t of times) {
  const f = await p.evaluate((dt) => { const g = window.__game; if (dt > 0) g.warp(dt); const f = g.info(); return { t: +(f.t - window.__t0).toFixed(1), x: f.boat.x, z: f.boat.z, yaw: f.boat.yaw, v: f.boat.speed, route: f.route, calls: f.calls, tris: f.tris }; }, t - now);
  now = t; await p.waitForTimeout(900);
  await p.screenshot({ path: `shots/${tag}/t${String(t).padStart(3, '0')}.png` });
  console.log(`t${t}`, JSON.stringify(f));
}
console.log('errors', JSON.stringify(errs));
await b.close();
