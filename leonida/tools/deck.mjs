// probe the hull: height profile along the centreline (boat-local z) to find deck floor / seat / console
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
const out = await p.evaluate(() => {
  const g = window.__game, T = g.THREE, boat = g.boat; g.state.frozen = true;
  boat.group.position.set(0, 0, 0); boat.group.rotation.set(0, 0, 0); boat.tilt.rotation.set(0, 0, 0); boat.tilt.position.set(0, 0, 0); boat.group.updateMatrixWorld(true);
  const rc = new T.Raycaster(), rows = [];
  for (const x of [0.03, 0.45, -0.45]) { const r = [];
    for (let z = -2.6; z <= 2.6; z += 0.1) { rc.set(new T.Vector3(x, 5, z), new T.Vector3(0, -1, 0)); const h = rc.intersectObject(boat.hull, true); r.push(`${z.toFixed(1)}:${h.length ? h.map((q) => q.point.y.toFixed(2)).slice(0, 3).join('/') : '-'}`); }
    rows.push(`x=${x}  ` + r.join('  ')); }
  rows.push('--- aft face of console: first hit z for a ray going +z from z=-1.02 (rows = y, cols = x -0.4..0.4 step 0.1)');
  for (let y = 1.4; y >= 0.5; y -= 0.1) { const r = [];
    for (let x = -0.4; x <= 0.41; x += 0.1) { rc.set(new T.Vector3(x, y, -1.02), new T.Vector3(0, 0, 1)); const h = rc.intersectObject(boat.hull, true); r.push(h.length ? h[0].point.z.toFixed(2) : '  -  '); }
    rows.push(`y=${y.toFixed(1)}  ` + r.join(' ')); }
  return { rows, driver: boat.driverRoot.position.toArray(), hullBox: [boat.hullBox.min.toArray().map((v) => +v.toFixed(2)), boat.hullBox.max.toArray().map((v) => +v.toFixed(2))] };
});
console.log(out.rows.join('\n')); console.log('driver', out.driver, 'hullBox', JSON.stringify(out.hullBox));
await b.close();
