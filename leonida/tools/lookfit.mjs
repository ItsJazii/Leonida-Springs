// Try several "looks" (grade / haze settings) on the same frames of the reference run and print their tone statistics, to be compared with the reference's
// (python tools/lightstats.py prints the reference numbers in the same form).
// usage: node tools/lookfit.mjs '<json array of partial G.look objects>' [t1,t2,...]
//   look fields: sat, exposure, tint [r,g,b], contrast, fog, skyGain, bloom, lift [r,g,b], fogCol [r,g,b] (multiplier on the measured haze colour)
import { chromium } from '@playwright/test';
const variants = JSON.parse(process.argv[2] || '[{}]');
const times = (process.argv[3] || '1,12,28,40,56,72,84,96').split(',').map(Number);
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.evaluate(() => { const g = window.__game; g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT'); window.__base = JSON.parse(JSON.stringify(g.look)); window.__fog0 = g.scene.fog.color.clone(); });
const acc = variants.map(() => ({ n: 0, p: [0, 0, 0, 0, 0, 0, 0], rgb: [0, 0, 0], sat: 0, band: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] }));
let now = 0;
for (const t of times) {
  await p.evaluate((dt) => { if (dt > 0) window.__game.warp(dt); }, t - now); now = t;
  for (let vi = 0; vi < variants.length; vi++) {
    const st = await p.evaluate(async (v) => {
      const g = window.__game; Object.assign(g.look, JSON.parse(JSON.stringify(window.__base)), v);
      g.scene.fog.color.copy(window.__fog0); if (v.fogCol) g.scene.fog.color.multiply(new g.THREE.Color(v.fogCol[0], v.fogCol[1], v.fogCol[2]));
      g.warp(0.001); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); g.warp(0.001);
      const src = document.querySelector('canvas'), W = 320, H = 180, c = (window.__c2 ||= Object.assign(document.createElement('canvas'), { width: W, height: H })), x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(src, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, hist = new Float64Array(256), rgb = [0, 0, 0], band = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; let n = 0, sat = 0;
      for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
        if (yy >= H * 0.76 && xx < W * 0.2) continue; const i = (yy * W + xx) * 4, r = d[i], gg = d[i + 1], bb = d[i + 2], l = 0.2126 * r + 0.7152 * gg + 0.0722 * bb, mx = Math.max(r, gg, bb);
        hist[Math.min(255, Math.round(l))]++; rgb[0] += r; rgb[1] += gg; rgb[2] += bb; sat += (mx - Math.min(r, gg, bb)) / Math.max(mx, 1); n++;
        const k = l < 40 ? 0 : l < 80 ? 1 : l < 120 ? 2 : l < 170 ? 3 : 4; band[k][0] += r; band[k][1] += gg; band[k][2] += bb; band[k][3]++;
      }
      const pct = (q) => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= q * n) return i; } return 255; };
      return { p: [0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98].map(pct), rgb: rgb.map((v2) => v2 / n), sat: sat / n, band, n };
    }, variants[vi]);
    const a = acc[vi]; a.n++; st.p.forEach((v, i) => (a.p[i] += v)); st.rgb.forEach((v, i) => (a.rgb[i] += v)); a.sat += st.sat; st.band.forEach((bd, i) => bd.forEach((v, j) => (a.band[i][j] += v)));
  }
}
acc.forEach((a, vi) => {
  const tot = a.band.reduce((s, bd) => s + bd[3], 0);
  console.log(`#${vi} ${JSON.stringify(variants[vi])}`);
  console.log(`   p2/10/25/50/75/90/98 ${a.p.map((v) => (v / a.n).toFixed(0).padStart(3)).join(' ')} | rgb ${a.rgb.map((v) => (v / a.n).toFixed(0)).join(',')} sat ${(a.sat / a.n).toFixed(2)}`);
  console.log('   ' + a.band.map((bd, i) => `${['0-40', '40-80', '80-120', '120-170', '170+'][i]}: ${(100 * bd[3] / tot).toFixed(1)}% r/g ${(bd[0] / Math.max(bd[1], 1)).toFixed(2)} b/g ${(bd[2] / Math.max(bd[1], 1)).toFixed(2)}`).join(' | '));
});
await b.close();
