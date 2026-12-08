// screenshots of the loading screen while the game loads, and of the first moment after: node tools/loadshot.mjs <tag>
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const tag = process.argv[2] || 'load'; fs.mkdirSync(`shots/${tag}`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' || /\[scatter\]|\[load\]/.test(m.text())) errs.push(m.text().slice(0, 260)); });
await p.goto('http://127.0.0.1:5210/', { waitUntil: 'domcontentloaded' });
for (const [i, ms] of [[0, 300], [1, 4000], [2, 6000]]) { await p.waitForTimeout(ms); await p.screenshot({ path: `shots/${tag}/l${i}.png` }).catch(() => {}); }
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 600000 });
await p.waitForTimeout(1500); await p.screenshot({ path: `shots/${tag}/l3.png` });
console.log('loading element still in the page:', await p.evaluate(() => !!document.getElementById('loading')), '| messages', JSON.stringify(errs));
await b.close();
