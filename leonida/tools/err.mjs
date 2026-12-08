import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
p.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text().slice(0, 400)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 400)));
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(+process.argv[2] || 15000);
console.log('ready fn:', await p.evaluate(() => typeof window.__game?.goTo));
await b.close();
