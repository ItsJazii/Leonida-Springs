// close views of the built structures (bridge, covered dock, boathouse, dock shelter, hut, landing pier, boardwalk): node tools/structshots.mjs <tag> [hour] -> shots/<tag>/<name>.png + sheet.jpg
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'st', hour = process.argv[3] || 'day', only = process.argv[4] ? process.argv[4].split(',') : null, js = process.argv[5] || '';      // [views filter] [js run once before the shots, sees g]
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.spots, null, { timeout: 120000 });
await p.waitForTimeout(2500);
const views = await p.evaluate((hour) => { const g = window.__game, S = g.spots, P = g.PLACES, V = [];
  if (hour !== 'day') g.time.apply(hour);
  const toward = (s, t, d) => { const dx = t[0] - s.x, dz = t[1] - s.z, l = Math.hypot(dx, dz) || 1; return [s.x + dx / l * d, s.z + dz / l * d]; };
  V.push(['bridge_far', [S.bridge.x - 6, 2.4, S.bridge.z - 60], [S.bridge.x, 3.5, S.bridge.z], [S.bridge.x, S.bridge.z - 70]]);
  V.push(['bridge_near', [S.bridge.x + 3, 1.7, S.bridge.z - 17], [S.bridge.x - 6, 3.2, S.bridge.z], [S.bridge.x, S.bridge.z - 30]]);
  V.push(['bridge_water', [S.bridge.x + 2, 4.5, S.bridge.z - 12], [S.bridge.x - 8, -0.5, S.bridge.z], [S.bridge.x, S.bridge.z - 30]]);
  { const d = g.dock, c = toward(S.dock, [2 * S.dock.x - d.land[0], 2 * S.dock.z - d.land[1]], 34); V.push(['dock', [c[0], 2.6, c[1]], [S.dock.x, 2, S.dock.z], c]);
    const e = d.ends[1], c2 = [e[0] + (c[0] - S.dock.x) * 0.45, e[1] + (c[1] - S.dock.z) * 0.45]; V.push(['dock_end', [c2[0], 1.8, c2[1]], [S.dock.x, 1.6, S.dock.z], c2]); }
  V.push(['boathouse', [S.boathouse.x - 24, 2.2, S.boathouse.z - 8], [S.boathouse.x, 3.4, S.boathouse.z], [S.boathouse.x - 24, S.boathouse.z - 8]]);
  { const c = toward(S.shelter, [112, 92], 19); V.push(['shelter', [c[0], 2.0, c[1]], [S.shelter.x, 2, S.shelter.z], c]); const c3 = toward(S.shelter, [112, 92], 48); V.push(['shelters_far', [c3[0], 2.4, c3[1]], [S.shelter.x, 2, S.shelter.z], c3]); }
  V.push(['hut', [S.hut.x + 6, 2.0, S.hut.z - 26], [S.hut.x, 2.6, S.hut.z], [S.hut.x + 6, S.hut.z - 30]]);
  V.push(['pier', [P.tower.x + 13, 1.9, S.hut.z - 34], [P.tower.x - 3.5, 0.8, S.hut.z - 19], [P.tower.x + 13, S.hut.z - 36]]);
  V.push(['boardwalk', [P.gazebo.x - 30, 13, P.gazebo.z - 34], [P.gazebo.x - 34, 1, P.gazebo.z + 2], [P.gazebo.x - 30, P.gazebo.z - 40]]);
  return V; }, hour);
if (js) console.log('js ->', await p.evaluate((js) => { try { return String(new Function('g', js)(window.__game)); } catch (e) { return 'ERR ' + e.message; } }, js));
for (const [name, pos, look, boat] of views) {
  if (only && !only.includes(name)) continue;
  await p.evaluate(([pos, look, boat]) => { const g = window.__game; g.goTo({ x: boat[0], z: boat[1], yaw: 0, speed: 0 }); g.camFree = { pos, look }; g.warp(0.6); g.state.frozen = true; }, [pos, look, boat]);
  await p.waitForTimeout(1300); await p.screenshot({ path: `shots/${tag}/${name}.png` });
}
console.log('views', views.map((v) => v[0]).join(' '), 'errors', JSON.stringify(errs)); await b.close();
