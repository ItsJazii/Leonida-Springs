// A/B frame rate at one spot in ONE session (so outside load hits every variant alike): node tools/abfps.mjs "<x> <z> <yaw>" "<js A>" "<js B>" ...   (js sees g; '' = as is)
import { chromium } from '@playwright/test';
const [where, ...vars] = process.argv.slice(2); const [x, z, yaw] = where.split(' ').map(Number);
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.evaluate(([x, z, yaw]) => { const g = window.__game; g.goTo({ x, z, yaw, speed: 6 }); g.warp(1); }, [x, z, yaw]);
await p.waitForTimeout(3000);
for (let round = 0; round < 2; round++) for (const js of vars.length ? vars : ['']) {
  const r = await p.evaluate(async (js) => { const g = window.__game; let out = ''; try { if (js) out = String(new Function('g', js)(g)); } catch (e) { out = 'ERR ' + e.message; }
    await new Promise((r) => setTimeout(r, 700)); const f0 = g.state.frames, t0 = performance.now(); await new Promise((r) => setTimeout(r, 2500));
    return { fps: ((g.state.frames - f0) / ((performance.now() - t0) / 1000)).toFixed(1), tris: (g.info().tris / 1e6).toFixed(2), out }; }, js);
  console.log(`round ${round}  fps ${r.fps}  tris ${r.tris}M  | ${js.slice(0, 90)}`);
}
await b.close();
