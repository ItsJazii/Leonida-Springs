// boot the game and print its own console lines ([veg], [flora], warnings, errors) + the boot timing: node tools/bootlog.mjs
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', (m) => { const t = m.text(); if (m.type() !== 'log' || t.startsWith('[')) console.log(m.type(), t.slice(0, 300)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 400)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
console.log(JSON.stringify(await p.evaluate(() => ({ boot: window.__game.bootLog, info: window.__game.info() }))));
await b.close();
