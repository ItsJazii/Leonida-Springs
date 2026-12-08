// A/B screenshots at one spot with different debug toggles: node tools/dbgshot.mjs <tag> "<x> <z> <yaw>" "<js A>" "<js B>" ...   (js sees g = window.__game)
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, where, ...variants] = process.argv.slice(2); const [x, z, yaw] = where.split(' ').map(Number);
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.evaluate(([x, z, yaw]) => { const g = window.__game; g.goTo({ x, z, yaw, speed: 0, cam: { yawOff: 0, pitch: 0.27, dist: 8.8 } }); g.warp(1.5); g.state.frozen = true; }, [x, z, yaw]);
await p.waitForTimeout(1500);
for (let i = 0; i < variants.length; i++) {
  const r = await p.evaluate((js) => { const g = window.__game; try { return String(new Function('g', js)(g)); } catch (e) { return 'ERR ' + e.message; } }, variants[i]);
  await p.waitForTimeout(1200); await p.screenshot({ path: `shots/${tag}/v${i}.png` }); console.log(`v${i}`, variants[i].slice(0, 70), '->', (r || '').slice(0, 80));
}
console.log('errors', JSON.stringify(errs)); await b.close();
