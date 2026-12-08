// Is the culling invisible? All along the route, in four camera directions, the frame is drawn twice at the same instant - every plant near the boat drawn in every pass
// (flora.cullOff) and culled as in the game - and the two are compared pixel by pixel. (Tried and REJECTED with this tool: distance cut-offs for structures, for things on
// the bed and for ground tiles in the reflection pass - each changed some pixels somewhere along the route.) node tools/sweep.mjs [step metres] [hour]
import { chromium } from '@playwright/test';
const stepM = +(process.argv[2] || 45), hour = process.argv[3] || 'day', what = process.argv[4] || 'both';      // what: both | flora (plant culling only) | range (distance culling only) | a js snippet that switches ONE thing on (sees g)
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' || /bucket full/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time && window.__game.flora, null, { timeout: 180000 });
await p.waitForTimeout(3000);
const pts = await p.evaluate(async ([stepM, hour]) => { const g = window.__game; if (hour !== 'day') g.time.apply(hour); g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT');
  const out = []; let last = null;                         // the boat's own track: run the autopilot and note where it is every stepM metres
  for (let t = 0; t < 440; t += 1) { g.warp(1); const bt = g.boat; if (!last || Math.hypot(bt.pos.x - last[0], bt.pos.z - last[1]) >= stepM) { last = [bt.pos.x, bt.pos.z, bt.yaw]; out.push(last); } }
  g.input.onKey('KeyT'); g.cam.manual = false;                 // autopilot off again: from here the camera is ours
  return out; }, [stepM, hour]);
let worst = 0, bad = 0, n = 0, tOff = 0, tOn = 0, noise = 0; const lines = [];
for (const [x, z, yaw] of pts) for (const yo of [0, 1.57, 3.14, -1.57]) {
  const r = await p.evaluate(([x, z, yaw, yo, what]) => { const g = window.__game, src = document.querySelector('canvas'), W = 640, H = 360;
    const c = (window.__sw ||= Object.assign(document.createElement('canvas'), { width: W, height: H })), ctx = c.getContext('2d', { willReadFrequently: true });
    g.state.time = 100; g.goTo({ x, z, yaw, speed: 0, cam: { yawOff: yo, pitch: 0.14, dist: 9 } }); g.warp(0.5);
    g.rangeOff = true; g.flora.cullOff = true; g.redraw(); g.redraw(); ctx.drawImage(src, 0, 0, W, H); const A = ctx.getImageData(0, 0, W, H).data.slice(); const ta = g.info().tris;
    g.redraw(); ctx.drawImage(src, 0, 0, W, H); const A2 = ctx.getImageData(0, 0, W, H).data.slice();      // the same again: what two draws of the very same thing differ by (should be nothing)
    if (what === 'both' || what === 'range') g.rangeOff = false; if (what === 'both' || what === 'flora') g.flora.cullOff = false; if (!['both', 'range', 'flora'].includes(what)) new Function('g', what)(g); g.redraw(); g.redraw(); ctx.drawImage(src, 0, 0, W, H); const B = ctx.getImageData(0, 0, W, H).data; const tb = g.info().tris;
    const cmp = (P, Q) => { let mx = 0, cnt = 0; for (let i = 0; i < P.length; i += 4) { const d = Math.abs(P[i] - Q[i]) + Math.abs(P[i + 1] - Q[i + 1]) + Math.abs(P[i + 2] - Q[i + 2]); if (d > mx) mx = d; if (d > 12) cnt++; } return [mx, cnt]; };
    const [mx, cnt] = cmp(A, B), [nmx, ncnt] = cmp(A, A2);
    return { mx, cnt, nmx, ncnt, ta, tb, calls: g.info().calls }; }, [x, z, yaw, yo, what]);
  n++; tOff += r.ta; tOn += r.tb; noise += r.ncnt; if (r.mx > worst) worst = r.mx; if (r.cnt > 0) { bad++; lines.push(`  differs at (${x.toFixed(0)}, ${z.toFixed(0)}) camera ${yo}: ${r.cnt} px, max ${r.mx}   (same thing drawn twice: ${r.ncnt} px, max ${r.nmx})`); }
}
console.log(`${n} views (${pts.length} places x 4 directions), ${hour}: ${bad} with any pixel differing by more than 12/765, worst difference ${worst}`);
console.log(`pixels differing when the same thing is drawn twice, all views: ${noise}`); console.log(`triangles per frame, mean: everything drawn ${(tOff / n / 1e6).toFixed(2)}M -> culled ${(tOn / n / 1e6).toFixed(2)}M`); for (const l of lines.slice(0, 25)) console.log(l);
console.log('errors', JSON.stringify(errs)); await b.close();
