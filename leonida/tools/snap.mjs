// one screenshot from behind the boat at a spot: node tools/snap.mjs <tag> "<x> <z> <yaw>" [seconds to settle]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, pos, settle = '6'] = process.argv.slice(2), [x, z, yaw] = pos.split(' ').map(Number);
fs.mkdirSync('shots/snap', { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready); await p.waitForTimeout(2500);
await p.evaluate(({ o, s }) => { const g = window.__game; g.state.frozen = true; g.goTo(o); g.warp(s); }, { o: { x, z, yaw, speed: 6 }, s: +settle });
await p.waitForTimeout(800); await p.screenshot({ path: `shots/snap/${tag}.png` }); console.log('ok', tag);
await b.close();
