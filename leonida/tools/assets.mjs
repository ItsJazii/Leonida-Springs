// Which files under public/ does the game really load? Plays a whole reference run at all four hours with sound on and records every request.
// node tools/assets.mjs [port]  -> prints the public files that were never requested, and any request that failed (404).
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const port = process.argv[2] || '5210', base = `http://127.0.0.1:${port}`;
const all = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push('/' + path.relative('public', p).split(path.sep).join('/')); } }; walk('public');
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const seen = new Set(), failed = [], errs = [];
p.on('response', (r) => { const u = new URL(r.url()); if (u.origin === base) { seen.add(decodeURIComponent(u.pathname)); if (r.status() >= 400) failed.push(r.status() + ' ' + u.pathname); } });
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto(base + '/?demo', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.waitForTimeout(2500);
await p.mouse.click(640, 360); await p.keyboard.press('KeyW'); await p.waitForTimeout(1500);                 // a real gesture: starts the game and the sound
await p.evaluate(async () => { const g = window.__game; await g.sound?.start?.(); g.state.frozen = true; g.input.onKey('KeyR'); g.input.onKey('KeyT');
  for (let t = 0; t < 462; t += 6) { g.warp(6); if (t % 60 === 0) await new Promise((r) => setTimeout(r, 150)); }
  for (const h of ['golden', 'dusk', 'night', 'day']) { g.time.apply(h); g.warp(0.5); await new Promise((r) => setTimeout(r, 400)); } });
await p.waitForTimeout(2500);
const unused = all.filter((f) => !seen.has(f));
console.log(`public files ${all.length}, requested ${all.length - unused.length}, never requested ${unused.length}`);
console.log('UNUSED ' + JSON.stringify(unused));
console.log('failed requests', JSON.stringify(failed), 'errors', JSON.stringify(errs));
await b.close();
