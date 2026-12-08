// A/B the water at one moment of the reference run: node tools/waterab.mjs <tag> <second> '<json array of {turb, absorb:[r,g,b], scatter:[r,g,b] (multiplier), caus}>'
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [tag, sec, json] = process.argv.slice(2); const vars = JSON.parse(json || '[{}]');
fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await p.goto('http://127.0.0.1:5210/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(2500);
await p.evaluate((s) => { const g = window.__game; g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT'); g.warp(s); const u = g.water.uniforms; window.__w0 = { turb: u.uTurb.value, absorb: u.uAbsorb.value.toArray(), scatter: u.uScatter.value.toArray() }; }, +sec);
for (let i = 0; i < vars.length; i++) {
  await p.evaluate((v) => { const g = window.__game, u = g.water.uniforms, w = window.__w0; u.uTurb.value = v.turb ?? w.turb; u.uAbsorb.value.fromArray(v.absorb ?? w.absorb);
    const m = v.scatter ?? [1, 1, 1]; u.uScatter.value.set(w.scatter[0] * m[0], w.scatter[1] * m[1], w.scatter[2] * m[2]); g.warp(0.001); }, vars[i]);
  await p.waitForTimeout(900); await p.screenshot({ path: `shots/${tag}/w${i}.png` }); console.log(`w${i}`, JSON.stringify(vars[i]));
}
await b.close();
