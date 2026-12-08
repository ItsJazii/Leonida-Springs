// run a JS expression in the game after teleporting. usage: node tools/eval.mjs "<x> <z> <yaw>" "<expression using g>"
import { chromium } from '@playwright/test';
const [x, z, yaw] = process.argv[2].split(' ').map(Number), expr = process.argv[3];
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
const out = await p.evaluate(({ o, expr }) => { const g = window.__game; g.state.frozen = true; g.goTo(o); g.warp(1.3); return JSON.stringify(new Function('g', 'return ' + expr)(g)); }, { o: { x, z, yaw, speed: 1.5 }, expr });
console.log(out);
await b.close();
