// full-run check: the reference run (436 s on the video's clock, spawn -> marsh below the road bridge) with the sim fast-forwarded
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(1500);
const out = [];
for (let i = 0; i < 21; i++) out.push(await p.evaluate(() => { const g = window.__game; g.state.frozen = true; g.warp(22); const f = g.info(); return `${f.t}s (${f.boat.x},${f.boat.z}) v${f.boat.speed} ${f.route.toFixed(2)}mi`; }));
console.log(out.join(' | ')); console.log('errors', JSON.stringify(errs));
await b.close();
