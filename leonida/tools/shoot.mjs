// Fixed-viewpoint capture harness. usage: node tools/shoot.mjs <tag> [stopA,stopB] [--w 1600 --h 900]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { preT, PRE_ROT_Y } from '../src/world/layout.js';
const args = process.argv.slice(2), tag = args[0] || 'run';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const W = +opt('w', 1600), H = +opt('h', 900), url = opt('url', 'http://127.0.0.1:5210/?shoot');
const R = Math.PI / 180;
// stops mirror reference.mp4 frames (ref = second in the video)
// stops written in the frame of the stretch before the cove mouth (v1: cove running +x) are converted to the world here
const T3 = (p) => { const q = preT(p[0], p[2]); return [q[0], p[1], q[1]]; };
const V1 = (o) => { const q = preT(o.x, o.z), r = { ...o, x: q[0], z: q[1], yaw: o.yaw + PRE_ROT_Y }; if (o.free && !o.free.local) r.free = { ...o.free, pos: T3(o.free.pos), look: T3(o.free.look) }; return r; };
export const STOPS = {
  s02: V1({ ref: 2, x: -62, z: 9.5, yaw: 1.8, speed: 1.2, cam: { yawOff: 0.02, pitch: 31 * R, dist: 8.6 } }),
  s08: V1({ ref: 8, x: -40, z: 4.0, yaw: 1.85, speed: 1.6, cam: { yawOff: 0.42, pitch: 24 * R, dist: 8.8 } }),
  s13: { ref: 13, x: 36, z: -6, yaw: 2.6, speed: 6.5, cam: { yawOff: 0.1, pitch: 13 * R, dist: 7.2 } },
  s18: { ref: 18, x: 36, z: -52, yaw: 2.2, speed: 9, cam: { yawOff: 0.6, pitch: 9 * R, dist: 7.8 } },
  s24: { ref: 24, x: 74, z: -69.5, yaw: 1.66, speed: 9, cam: { yawOff: 0.2, pitch: 13 * R, dist: 7.6 } },
  s29: { ref: 29, x: 110, z: -73, yaw: 1.62, speed: 9, cam: { yawOff: -0.35, pitch: 30 * R, dist: 9.6 } },
  r1: { ref: 0, x: 340, z: 77, yaw: -1.4, speed: 8, cam: { yawOff: 0.1, pitch: 22 * R, dist: 8.5 } },
  r2: { ref: 0, x: 190, z: 160, yaw: -2.7, speed: 8, cam: { yawOff: -0.5, pitch: 12 * R, dist: 7.6 } },
  r3: { ref: 0, x: 70, z: 187, yaw: -2.1, speed: 4, cam: { yawOff: 0.2, pitch: 30 * R, dist: 9 } },
  r4: { ref: 0, x: 100, z: 203, yaw: -2.1, speed: 6, cam: { yawOff: 0.0, pitch: 14 * R, dist: 7.6 } },
  r5: { ref: 0, x: 214, z: 104, yaw: -2.0, speed: 6, cam: { yawOff: 0.25, pitch: 16 * R, dist: 7.6 } },
  r6: { ref: 0, x: 150, z: 216, yaw: -1.9, speed: 5, cam: { yawOff: -0.3, pitch: 26 * R, dist: 9 } },
  // stops mirroring "new refrence.mp4" frames (artifacts/study2/f/t<sec>.jpg)
  n58: { ref: 58, x: 100, z: -72, yaw: 1.6, speed: 1.5, cam: { yawOff: 0.35, pitch: 33 * R, dist: 10 } },
  n222: { ref: 222, x: 223, z: -85, yaw: 1.6, speed: 3, cam: { yawOff: -0.55, pitch: 38 * R, dist: 9 } },
  n12: V1({ ref: 12, x: -40, z: 4, yaw: 1.85, speed: 4, cam: { yawOff: 0.0, pitch: 10 * R, dist: 7.5 } }),
  n175: { ref: 175, x: 100, z: 203, yaw: -2.1, speed: 0.5, cam: { yawOff: 1.3, pitch: 20 * R, dist: 9 } },
  c3: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0.3, cam: { yawOff: 1.57, pitch: 6 * R, dist: 4.0 } },
  c4: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0.3, cam: { yawOff: 0.5, pitch: 35 * R, dist: 4.4 } },
  // close-ups (free camera): docks / pier, and the driver at the helm (boat-local camera)
  d1: { ref: 0, x: 150, z: -100, yaw: 1.6, speed: 0, free: { pos: [141, 2.4, -101], look: [152, 0.8, -121] } },
  d2: { ref: 0, x: 440, z: -78, yaw: 1.6, speed: 0, free: { pos: [455, 3.2, -80], look: [440, 0.5, -96] } },
  d3: { ref: 0, x: 31, z: -76, yaw: 1.6, speed: 0, free: { pos: [18, 2.2, -74], look: [33, 0.8, -91] } },
  d4: { ref: 0, x: 98, z: -104, yaw: 1.6, speed: 0, free: { pos: [104, 2.6, -106], look: [92, 0.8, -126] } },
  h1: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [2.0, 1.55, -0.7], look: [0, 1.05, -0.8], fov: 40 } },
  h2: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [-2.0, 1.55, -0.7], look: [0, 1.05, -0.8], fov: 40 } },
  h3: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [0.5, 2.1, -2.9], look: [0, 1.1, -0.7], fov: 40 } },
  h4: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [1.3, 1.75, 0.9], look: [0, 1.25, -0.95], fov: 40 } },
  h5: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [0.85, 1.42, -1.0], look: [0.2, 1.1, -0.84], fov: 28 } },
  h6: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [-0.75, 1.45, -1.05], look: [-0.15, 1.13, -0.76], fov: 28 } },
  h7: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 6, steer: 0.9, free: { local: true, pos: [0.3, 2.0, -2.6], look: [0.1, 1.15, -0.8], fov: 36 } },
  h8: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 6, steer: -0.9, free: { local: true, pos: [0.3, 2.0, -2.6], look: [0.1, 1.15, -0.8], fov: 36 } },
  w1: V1({ ref: 0, x: -24, z: 2, yaw: 1.7, speed: 0, free: { pos: [-33, 1.3, -3.5], look: [-30.6, 0.8, -11.5], fov: 40 } }),
  w2: { ref: 0, x: 100, z: -72, yaw: 1.6, speed: 0, free: { pos: [96, 1.3, -66], look: [112, 0.0, -80], fov: 50 } },
  w3: { ref: 0, x: 223, z: -85, yaw: 1.6, speed: 9, cam: { yawOff: 0.5, pitch: 7 * R, dist: 7.5 } },
  w4: { ref: 0, x: 100, z: 203, yaw: -2.1, speed: 3, cam: { yawOff: 0.4, pitch: 8 * R, dist: 8 } },
  f1: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [0.75, 1.5, -2.35], look: [0.07, 0.35, -1.05], fov: 36 } },
  f2: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 9, steer: 0.8, free: { local: true, pos: [-0.9, 1.3, 0.1], look: [0.07, 0.4, -1.1], fov: 40 } },
  // set pieces of the re-laid loop, in drive order (reference3-log.md numbers)
  p1: V1({ ref: 4, x: -175.5, z: -142.7, yaw: 0.6, speed: 3, cam: { yawOff: 0.0, pitch: 17 * R, dist: 10.3 } }),
  p2: V1({ ref: 24, x: -160, z: -92, yaw: 0.0, speed: 3, cam: { yawOff: 0.0, pitch: 16 * R, dist: 10 } }),
  p3: V1({ ref: 36, x: -162, z: -52, yaw: 0.0, speed: 4, cam: { yawOff: -0.25, pitch: 16 * R, dist: 10 } }),
  p4: V1({ ref: 56, x: -160, z: -14, yaw: 0.1, speed: 2, cam: { yawOff: 0.3, pitch: 38 * R, dist: 11.5 } }),
  p6: V1({ ref: 86, x: -112, z: 15.5, yaw: 1.55, speed: 4, cam: { yawOff: 0.0, pitch: 13 * R, dist: 9.6 } }),
  p11: { ref: 150, x: 268, z: -100, yaw: 1.75, speed: 6, cam: { yawOff: 0.1, pitch: 10 * R, dist: 7.6 } },
  p15: { ref: 252, x: 448, z: -74, yaw: 0.4, speed: 1, cam: { yawOff: 1.35, pitch: 10 * R, dist: 9 } },
  p19: { ref: 404, x: 372, z: 68, yaw: -1.2, speed: 8, cam: { yawOff: 0.0, pitch: 10 * R, dist: 7.6 } },
  p20: { ref: 420, x: 322, z: 82, yaw: -1.5, speed: 9, cam: { yawOff: 0.0, pitch: 9 * R, dist: 7.6 } },
  t1: { ref: 0, x: 322, z: 82, yaw: -1.5, speed: 0, free: { pos: [336, 9, 84], look: [296, 7, 58], fov: 55 } },
  t2: { ref: 0, x: 300, z: -104, yaw: 1.7, speed: 0, free: { pos: [292, 9, -100], look: [330, 9, -134], fov: 55 } },
  fl0: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0, free: { local: true, pos: [-2.4, 1.7, -1.6], look: [-0.6, 1.4, -0.4], fov: 36 } },
  fl: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 7, free: { local: true, pos: [-2.4, 1.7, -1.6], look: [-0.6, 1.4, -0.4], fov: 36 } },
  c1: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0.5, cam: { yawOff: 0.0, pitch: 20 * R, dist: 4.2 } },
  c2: { ref: 0, x: 60, z: -66, yaw: 1.6, speed: 0.5, cam: { yawOff: 1.35, pitch: 12 * R, dist: 4.6 } },
};
const names = (args[1] && !args[1].startsWith('--') ? args[1].split(',') : Object.keys(STOPS));
const dir = `shots/${tag}`; fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const log = [];
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|vite/.test(t)) log.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 }).catch(() => log.push('TIMEOUT waiting for boot'));
await page.evaluate(() => window.__game.ready);
console.log('boot', ((Date.now() - t0) / 1000).toFixed(1) + 's');
for (const n of names) {
  const s = STOPS[n] || JSON.parse(n);
  await page.evaluate(async (o) => { const g = window.__game; g.state.frozen = true; g.camFree = o.free || null; g.boat.steerHold = o.steer ?? null; g.goTo(o); g.warp(o.settle ?? 1.2); g.warp(0.02); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, s);
  await page.screenshot({ path: `${dir}/${n}.png` });
  console.log(n, JSON.stringify(await page.evaluate(() => window.__game.info())));
}
const gpu = await page.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; });
console.log('gpu', gpu);
console.log(log.slice(0, 40).join('\n'));
await browser.close();
