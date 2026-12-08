// Where a frame's time goes, measured inside one session: JS time of every step callback, three's submit time and triangles of every render pass,
// and the frame interval. node tools/prof.mjs ["<x> <z> <yaw>"] [js run first, sees g]
import { chromium } from '@playwright/test';
const where = (process.argv[2] || '-19.9 418.2 0').split(' ').map(Number), js = process.argv[3] || '';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.waitForTimeout(2500);
const out = await p.evaluate(async ([x, z, yaw, js]) => { const g = window.__game, r = g.pipe.renderer, T = {}, N = {}, tri = {};
  if (js) new Function('g', js)(g);
  g.goTo({ x, z, yaw, speed: 7 }); g.warp(1); g.state.frozen = false;
  const add = (k, ms) => { T[k] = (T[k] || 0) + ms; N[k] = (N[k] || 0) + 1; };
  g.onStep = g.onStep.map((f, i) => (dt, t) => { const t0 = performance.now(); f(dt, t); add('step ' + i + ' ' + (f.name || String(f).slice(0, 46).replace(/\s+/g, ' ')), performance.now() - t0); });
  const rr = r.render.bind(r); let pass = 0;
  r.render = (s, c) => { const t0 = performance.now(), a = r.info.render.triangles, d0 = r.info.render.calls; rr(s, c); const k = 'render ' + (c.isOrthographicCamera ? 'ortho' : c === g.camera ? 'MAIN (+shadow)' : c === g.pipe.reflCam ? 'REFLECTION' : 'other') + ' ' + (s === g.scene ? 'scene' : 'aux');
    add(k, performance.now() - t0); tri[k] = (tri[k] || 0) + (r.info.render.triangles - a); tri[k + ' calls'] = (tri[k + ' calls'] || 0) + (r.info.render.calls - d0); };
  const sm = r.shadowMap, sr = sm.render.bind(sm); sm.render = (l, s, c) => { const t0 = performance.now(), a = r.info.render.triangles; sr(l, s, c); add('  of which shadow map', performance.now() - t0); tri['shadow'] = (tri['shadow'] || 0) + (r.info.render.triangles - a); };
  const pr = g.pipe.render.bind(g.pipe); g.pipe.render = (f) => { const t0 = performance.now(); pr(f); add('pipe.render total (JS)', performance.now() - t0); };
  const f0 = g.state.frames, t0 = performance.now(); await new Promise((res) => setTimeout(res, 5000)); const frames = g.state.frames - f0, sec = (performance.now() - t0) / 1000;
  const rows = Object.keys(T).map((k) => [k, T[k] / frames]).filter((v) => v[1] > 0.02).sort((a, b) => b[1] - a[1]).map(([k, ms]) => ms.toFixed(2) + ' ms  ' + k + (tri[k] ? '   tris ' + (tri[k] / frames / 1e6).toFixed(2) + 'M calls ' + Math.round(tri[k + ' calls'] / frames) : ''));
  return { fps: (frames / sec).toFixed(1), frameMs: (1000 * sec / frames).toFixed(1), shadowTris: ((tri.shadow || 0) / frames / 1e6).toFixed(2) + 'M', rows, size: [g.pipe.w, g.pipe.h], dpr: window.devicePixelRatio }; }, [...where, js]);
console.log(`fps ${out.fps} (${out.frameMs} ms/frame)  target ${out.size.join('x')} dpr ${out.dpr}  shadow-pass tris ${out.shadowTris}`); for (const r of out.rows) console.log('  ' + r);
await b.close();
