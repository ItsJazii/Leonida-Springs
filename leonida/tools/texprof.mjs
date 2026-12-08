// Which texture uploads cost time at load: hooks the WebGL upload calls and prints them by source type and size. node tools/texprof.mjs
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.addInitScript(() => { const P = WebGL2RenderingContext.prototype, L = window.__tex = [];
  for (const fn of ['texSubImage2D', 'texImage2D', 'texStorage2D', 'generateMipmap', 'compressedTexSubImage2D']) { const o = P[fn]; P[fn] = function (...a) { const t = performance.now(); const r = o.apply(this, a); const src = a[a.length - 1];
      L.push([fn, performance.now() - t, src && src.constructor ? src.constructor.name : typeof src, src && (src.width || src.naturalWidth) || (fn === 'texStorage2D' ? a[3] : 0), src && (src.currentSrc || src.src || '').split('/').pop() || '']); return r; }; } });
await p.goto('http://127.0.0.1:5210/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 600000 });
const L = await p.evaluate(() => window.__tex);
const by = {}; for (const [fn, ms, type, w] of L) { const k = `${fn} ${type} ${w >= 4096 ? '4k+' : w >= 2048 ? '2k' : w >= 1024 ? '1k' : 'small'}`; (by[k] ||= [0, 0]); by[k][0] += ms; by[k][1]++; }
console.log('total ms', Math.round(L.reduce((a, v) => a + v[1], 0)), 'calls', L.length);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14)) console.log(`${Math.round(v[0]).toString().padStart(6)} ms ${String(v[1]).padStart(4)}x  ${k}`);
console.log('slowest:', L.sort((a, b) => b[1] - a[1]).slice(0, 12).map((v) => `${Math.round(v[1])}ms ${v[0]} ${v[2]} ${v[3]} ${v[4]}`).join(' | '));
await b.close();
