// How long the game takes to load, and where the time goes: node tools/boottime.mjs [port] [headed]
import { chromium } from '@playwright/test';
const port = process.argv[2] || '5210', headed = process.argv[3] === 'headed';
const b = await chromium.launch({ headless: !headed, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const t0 = Date.now(), log = [];
p.on('console', (m) => { const t = m.text(); if (t.startsWith('[') && !t.startsWith('[vite]')) log.push(((Date.now() - t0) / 1000).toFixed(1) + 's ' + t.slice(0, 900)); });
p.on('pageerror', (e) => log.push('pageerror ' + e.message.slice(0, 200)));
let bytes = 0, reqs = 0; p.on('response', async (r) => { reqs++; const l = +(r.headers()['content-length'] || 0); bytes += l; });
await p.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 600000 });
console.log(`first frames out ${((Date.now() - t0) / 1000).toFixed(1)} s after opening the page | ${reqs} requests, ${(bytes / 1e6).toFixed(0)} MB`);
for (const l of log.filter((l) => /\[load\]/.test(l))) console.log(l);
await b.close();
