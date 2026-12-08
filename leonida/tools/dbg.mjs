import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
console.log(await p.evaluate(() => {
  const g = window.__game, bt = g.boat; g.state.frozen = true; bt.hold = null; bt.teleport(-62, 9.5, 1.8, 0);
  const out = [];
  for (let i = 0; i < 180; i++) { bt.update(1 / 60, i / 60, { throttle: 1, steer: 0, boost: false }); if (i % 30 === 29) out.push([bt.speed.toFixed(2), bt.throttle.toFixed(2), bt.pos.x.toFixed(1), bt.vel.length().toFixed(2)].join('/')); }
  return out.join('  ');
}));
await b.close();
