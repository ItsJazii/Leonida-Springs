// what costs frame time? toggles parts of the scene at one spot and prints the frame rate for each. usage: node tools/perf.mjs [x z yaw]
import { chromium } from '@playwright/test';
const [x, z, yaw] = process.argv.length > 4 ? process.argv.slice(2, 5).map(Number) : [100, -72, 1.6];
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
await p.evaluate((o) => { const g = window.__game; g.state.frozen = false; g.goTo(o); g.boat.hold = 3; }, { x, z, yaw, speed: 3, cam: { yawOff: 0.2, pitch: 0.3, dist: 8.5 } });
const fps = async () => { await p.waitForTimeout(1800); const s = []; for (let i = 0; i < 5; i++) { await p.waitForTimeout(600); s.push(await p.evaluate(() => window.__game.state.fps)); } s.sort((a, c) => a - c); return s[2].toFixed(1); };
const TESTS = {
  normal: () => {},
  'no 3D trees (impostors only)': () => window.__game.flora.force('imp'),
  'no shadow pass': () => { const g = window.__game; g.flora.force(null); g.pipe.renderer.shadowMap.autoUpdate = false; },
  'no shadows + no name=cover': () => { window.__game.scene.traverse((o) => { if (o.name === 'cover') o.userData.off = o.visible = false; }); },
  'also no structures/timber/loop': () => { window.__game.scene.traverse((o) => { if (['structures', 'loop', 'timber'].includes(o.name)) o.visible = false; }); },
  'also no bedprop/fish/manatee/veg-': () => { window.__game.scene.traverse((o) => { if (['bedprop', 'fish', 'manatee'].includes(o.name) || (o.name || '').startsWith('veg-')) o.visible = false; }); },
};
for (const [name, fn] of Object.entries(TESTS)) { await p.evaluate(fn); const f = await fps(); const info = await p.evaluate(() => window.__game.info()); console.log(name.padEnd(36), 'fps', f, 'tris', (info.tris / 1e6).toFixed(2) + 'M', 'calls', info.calls); }
await b.close();
