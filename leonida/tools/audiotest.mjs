// audio smoke test: start the game with a real click, drive, and read the audio graph state at idle / cruise / boost
import { chromium } from '@playwright/test';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error' || /audio missing/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await p.goto('http://127.0.0.1:5210/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 180000 });
await p.evaluate(() => window.__game.ready);
await p.click('#go'); await p.waitForFunction(() => window.__game.sound?.ready, null, { timeout: 30000 });
const st = () => p.evaluate(() => JSON.stringify(window.__game.sound.state()));
await p.waitForTimeout(1500); console.log('idle  ', await st());
await p.keyboard.down('KeyW'); await p.waitForTimeout(6000); console.log('cruise', await st(), await p.evaluate(() => window.__game.boat.speed.toFixed(1)));
await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(4000); console.log('boost ', await st(), await p.evaluate(() => window.__game.boat.speed.toFixed(1)));
await p.keyboard.up('KeyW'); await p.keyboard.up('ShiftLeft');
console.log('errors', JSON.stringify(errs));
await b.close();
