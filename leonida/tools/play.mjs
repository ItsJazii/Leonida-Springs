// Real-session smoke test: start card -> reference-run autopilot -> manual input. Prints errors, 404s and telemetry.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
fs.mkdirSync('shots/play', { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message.slice(0, 300)));
p.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
await p.goto('http://127.0.0.1:5210/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 120000 });
await p.waitForTimeout(1500);
await p.screenshot({ path: 'shots/play/00_title.png' });
const info = () => p.evaluate(() => window.__game.info());
await p.click('#demo');
for (const t of [3, 8, 13, 18, 24, 29]) { await p.waitForTimeout((t - (globalThis.last || 0)) * 1000); globalThis.last = t; await p.screenshot({ path: `shots/play/demo_${String(t).padStart(2, '0')}.png` }); console.log('demo t=' + t, JSON.stringify(await info())); }
await p.keyboard.press('KeyR'); await p.waitForTimeout(500);
const a = await info();
await p.keyboard.down('KeyW'); await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(3000); await p.keyboard.down('KeyA'); await p.waitForTimeout(1200);
await p.keyboard.up('KeyA'); await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
const c = await info();
console.log('manual: before', JSON.stringify(a.boat), 'after', JSON.stringify(c.boat));
await p.screenshot({ path: 'shots/play/manual.png' });
console.log('errors:', JSON.stringify([...new Set(errs)]));
await b.close();
