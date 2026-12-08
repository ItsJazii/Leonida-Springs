// deterministic stills for pixel comparisons: node tools/still.mjs <tag> [js run first]  -> shots/<tag>/s<i>.png  (compare two tags with python tools/stilldiff.py a b)
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'still', js = process.argv[3] || '';
const VIEWS = [[-19.9, 418.2, 0, 0, 0.27, 8.8], [-19.9, 418.2, 0, 1.45, 0.06, 8], [58, 168, 0, 0.6, 0.12, 9], [-162, -56, 0, -1.4, 0.07, 8], [44.6, 135.9, 2.2, 0, 0.9, 12], [-105, 1100, 0, 0, 0.2, 9]];
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' || /bucket full/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.waitForTimeout(3000);
if (js) await p.evaluate((js) => new Function('g', js)(window.__game), js);
const tris = [];
for (let i = 0; i < VIEWS.length; i++) { const [x, z, yaw, yo, pitch, dist] = VIEWS[i];
  tris.push(await p.evaluate(([x, z, yaw, yo, pitch, dist]) => { const g = window.__game; g.state.frozen = true; g.state.time = 100; g.goTo({ x, z, yaw, speed: 0, cam: { yawOff: yo, pitch, dist } }); g.warp(1.0); g.warp(0.0001); return (g.info().tris / 1e6).toFixed(2); }, [x, z, yaw, yo, pitch, dist]));
  await p.waitForTimeout(1200); await p.screenshot({ path: `shots/${tag}/s${i}.png` }); }
console.log('tris(M)', tris.join(' '), 'errors', JSON.stringify(errs)); await b.close();
