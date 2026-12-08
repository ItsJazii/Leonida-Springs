// Far-shore foliage against the reference: at one moment of the reference run, try impostor settings and print the colour of the foliage pixels in a band of the frame
// by tone (dark / mid / lit / top), in the same form as the reference numbers. usage: node tools/farfit.mjs <tag> <second> <y0> <y1> '<json array of {far:[4], form:[2], imp:[11], look:{}, flora:{leak,scatter,amb,glow,khaki:[2],bark:[2]}, canopy:[4]}>' [x0 x1]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, sec, y0, y1, json, x0 = '0', x1 = '1280'] = process.argv.slice(2); const vars = JSON.parse(json || '[{}]');
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.evaluate((s) => { const g = window.__game; g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT'); g.warp(s); const I = g.flora.LOD.imp;
  window.__i0 = { far: I.far.value.toArray(), imp: [...I.gain.value.toArray(), ...I.p.value.toArray(), I.thr.value, ...I.lee.value.toArray()], look: JSON.parse(JSON.stringify(g.look)) }; }, +sec);
for (let i = 0; i < vars.length; i++) {
  const st = await p.evaluate(async ([v, y0, y1, x0, x1]) => { const g = window.__game, I = g.flora.LOD.imp, o = window.__i0, far = v.far || o.far, imp = v.imp || o.imp;
    I.far.value.fromArray(far); if (v.form) I.form.value.fromArray(v.form); if (v.range) I.range.value.fromArray(v.range); I.gain.value.set(imp[0], imp[1], imp[2]); I.p.value.set(imp[3], imp[4], imp[5], imp[6]); I.thr.value = imp[7]; I.lee.value.set(imp[8], imp[9], imp[10]);
    const L = g.flora.LOOK, fl = Object.assign({}, window.__f0 ||= { leak: L.leak.value, scatter: L.scatter.value, amb: L.amb.value, glow: L.glow.value, khaki: L.khaki.value.toArray(), bark: L.bark.value.toArray() }, v.flora || {});
    L.leak.value = fl.leak; L.scatter.value = fl.scatter; L.amb.value = fl.amb; L.glow.value = fl.glow; L.khaki.value.fromArray(fl.khaki); L.bark.value.fromArray(fl.bark);
    if (v.canopy) g.canopyK.value.fromArray(v.canopy);
    if (v.js) new Function('g', v.js)(g);
    if (v.force !== undefined) { g.flora.force(v.force); g.warp(0.2); }      // 'lod1' = 3D trees everywhere, 'imp' = impostors everywhere, null = normal
    Object.assign(g.look, JSON.parse(JSON.stringify(o.look)), v.look || {}); g.warp(0.001); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); g.warp(0.001);
    const src = document.querySelector('canvas'), W = 1280, H = 720, c = (window.__c3 ||= Object.assign(document.createElement('canvas'), { width: W, height: H })), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(src, 0, 0, W, H); const d = x.getImageData(x0, y0, x1 - x0, y1 - y0).data, px = [];
    for (let k = 0; k < d.length; k += 4) { const r = d[k], gg = d[k + 1], bb = d[k + 2]; if (gg >= bb + 6 && gg >= r - 12 && Math.min(r, gg, bb) < 150) px.push([0.2126 * r + 0.7152 * gg + 0.0722 * bb, r, gg, bb]); }
    px.sort((a, b2) => a[0] - b2[0]); const n = px.length, cut = [0, 0.25, 0.75, 0.92, 1].map((q) => Math.floor(q * n)), out = [];
    for (let j = 0; j < 4; j++) { let r = 0, gg = 0, bb = 0; const m = Math.max(1, cut[j + 1] - cut[j]); for (let k = cut[j]; k < cut[j + 1]; k++) { r += px[k][1]; gg += px[k][2]; bb += px[k][3]; } out.push([r / m, gg / m, bb / m]); }
    return { out, veg: n / (d.length / 4) }; }, [vars[i], +y0, +y1, +x0, +x1]);
  await p.screenshot({ path: `shots/${tag}/f${i}.png` });
  console.log(`#${i} ${JSON.stringify(vars[i]).slice(0, 110)}\n   veg ${(st.veg * 100).toFixed(0)}% | ` + ['dark', 'mid', 'lit', 'top'].map((nm, j) => `${nm} ${st.out[j].map((v) => v.toFixed(0)).join(',')} r/g ${(st.out[j][0] / st.out[j][1]).toFixed(2)} b/g ${(st.out[j][2] / st.out[j][1]).toFixed(2)}`).join(' | '));
}
await b.close();
