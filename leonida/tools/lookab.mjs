// A/B looks at one moment of the reference run: node tools/lookab.mjs <tag> <second> '<json array of partial G.look objects>' -> shots/<tag>/l<i>.png
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, sec, json] = process.argv.slice(2); const vars = JSON.parse(json || '[{}]');
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.evaluate((s) => { const g = window.__game; g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT'); g.warp(s); window.__l0 = JSON.parse(JSON.stringify(g.look)); }, +sec);
for (let i = 0; i < vars.length; i++) {
  await p.evaluate((v) => { const g = window.__game; Object.assign(g.look, JSON.parse(JSON.stringify(window.__l0)), v); g.warp(0.001); g.warp(0.001); }, vars[i]);
  await p.waitForTimeout(700); await p.screenshot({ path: `shots/${tag}/l${i}.png` }); console.log(`l${i}`, JSON.stringify(vars[i]));
}
await b.close();
