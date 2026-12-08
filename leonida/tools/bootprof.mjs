// CPU profile of the load: which functions the time goes to (self time and inclusive time). node tools/bootprof.mjs [port]
import { chromium } from '@playwright/test';
const port = process.argv[2] || '5210';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const cdp = await p.context().newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start');
const t0 = Date.now(); await p.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded, null, { timeout: 600000 });
await p.waitForTimeout(1500); const wall = (Date.now() - t0) / 1000;
const { profile } = await cdp.send('Profiler.stop'); const byId = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), dt = profile.timeDeltas, parent = new Map();
for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const incl = new Map(); let total = 0;
profile.samples.forEach((id, i) => { const d = (dt[i] || 0) / 1000; total += d; const n = byId.get(id); self.set(name(n), (self.get(name(n)) || 0) + d);
  const seen = new Set(); for (let q = id; q; q = parent.get(q)) { const k = name(byId.get(q)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + d); } } });
const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1000).toFixed(2).padStart(6)} s  ${k}`).join('\n');
console.log(`wall ${wall.toFixed(1)} s, sampled ${(total / 1000).toFixed(1)} s\n--- self time\n${top(self, 26)}\n--- inclusive (own code)\n${top(new Map([...incl].filter(([k]) => /src|\.js:/.test(k) && !/three|chunk|node_modules|\(root\)|\(program\)/.test(k))), 34)}`);
console.log('boot', JSON.stringify(await p.evaluate(() => window.__game.bootLog)));
await b.close();
