// map of the helm: distance (cm) from the plane z = -1.02 to the first hull surface going forward; small numbers = things sticking out aft of the console
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
const out = await p.evaluate(() => {
  const g = window.__game, T = g.THREE, boat = g.boat; g.state.frozen = true;
  boat.group.position.set(0, 0, 0); boat.group.rotation.set(0, 0, 0); boat.tilt.rotation.set(0, 0, 0); boat.tilt.position.set(0, 0, 0); boat.group.updateMatrixWorld(true);
  const rc = new T.Raycaster(), rows = [];
  for (let y = 1.5; y >= 0.45; y -= 0.05) { const r = [];
    for (let x = -0.6; x <= 0.601; x += 0.05) { rc.set(new T.Vector3(x, y, -1.02), new T.Vector3(0, 0, 1)); const h = rc.intersectObject(boat.hull, true); r.push(h.length ? String(Math.round((h[0].point.z + 1.02) * 100)).padStart(3) : '  .'); }
    rows.push(y.toFixed(2) + ' ' + r.join('')); }
  rows.push('--- seat from above: surface height (cm) on a grid, z -1.9..-0.9 (rows), x -0.6..0.6 (cols)');
  for (let z = -1.9; z <= -0.899; z += 0.05) { const r = [];
    for (let x = -0.6; x <= 0.601; x += 0.05) { rc.set(new T.Vector3(x, 3, z), new T.Vector3(0, -1, 0)); const h = rc.intersectObject(boat.hull, true); r.push(h.length ? String(Math.round(h[0].point.y * 100)).padStart(4) : '   .'); }
    rows.push(z.toFixed(2) + ' ' + r.join('')); }
  return rows;
});
console.log(out.join('\n'));
await b.close();
