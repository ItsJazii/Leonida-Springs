// steady-state frame rate at a few boat positions (boat cruising, sim running). usage: node tools/fps.mjs
import { chromium } from '@playwright/test';
import { preT, PRE_ROT_Y, PLACES } from '../src/world/layout.js';
const SPOTS = { cove: [...preT(-35, 2.6), 1.85 + PRE_ROT_Y], lagoon: [56, 90, 0.1], river: [-27, 323, 0], oakrun: [PLACES.spawn.x, PLACES.spawn.z, PLACES.spawn.yaw], reach: [-12, 640, -0.3], marsh: [-106, 1185, 0] };
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 160))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
for (const [name, [x, z, yaw]] of Object.entries(SPOTS)) {
  await p.evaluate((o) => { const g = window.__game; g.state.frozen = false; g.goTo(o); g.boat.hold = 3; }, { x, z, yaw, speed: 3, cam: { yawOff: 0.2, pitch: 0.3, dist: 8.5 } });
  await p.waitForTimeout(2500); const s = [];
  for (let i = 0; i < 6; i++) { await p.waitForTimeout(600); s.push(await p.evaluate(() => window.__game.state.fps)); }
  s.sort((a, c) => a - c); const info = await p.evaluate(() => window.__game.info());
  console.log(name.padEnd(8), 'fps median', s[3].toFixed(1), 'min', s[0].toFixed(1), '| tris', (info.tris / 1e6).toFixed(2) + 'M', 'calls', info.calls);
}
console.log('errors', JSON.stringify(errs.slice(0, 5)));
await b.close();
