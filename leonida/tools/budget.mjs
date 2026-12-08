// real triangles per frame (all passes) by kind of object, measured by hiding each kind and drawing again: node tools/budget.mjs "<x> <z> <yaw>" [yawOff pitch dist]
import { chromium } from '@playwright/test';
const [x, z, yaw] = (process.argv[2] || '58 168 0').split(' ').map(Number), cam = (process.argv[3] || '0.6 0.12 9').split(' ').map(Number);
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://127.0.0.1:5210/?shoot', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__game && window.__game.loaded && window.__game.time, null, { timeout: 180000 });
await p.waitForTimeout(2500);
const out = await p.evaluate(([x, z, yaw, cam]) => { const g = window.__game; g.state.frozen = true; g.goTo({ x, z, yaw, speed: 0, cam: { yawOff: cam[0], pitch: cam[1], dist: cam[2] } }); g.warp(1); g.warp(0.0001);
  const kind = (o) => { for (let q = o; q; q = q.parent) { const n = q.name || ''; if (n === 'tree3d') return 'trees 3D'; if (n.startsWith('veg')) return 'tree impostors'; if (n === 'terrain' || n === 'skirt') return 'terrain';
      if (n === 'cover') return 'ground cover'; if (n === 'bedprop') return 'bed rocks / logs / eelgrass'; if (n === 'fish' || n === 'manatee') return 'fish, manatees'; if (n === 'algae') return 'algae';
      if (n === 'structures' || n === 'loop' || n === 'timber') return 'structures'; if (q === g.boat.group) return 'boat + driver'; if (n === 'sky') return 'sky'; }
    return 'other'; };
  const groups = {}; g.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) (groups[kind(o)] ||= []).push(o); });
  const total = g.info(), res = { total: total.tris, calls: total.calls, by: {} };
  const pre = g.onPreRender; for (const k in groups) { const was = groups[k].map((o) => o.visible); g.onPreRender = pre; g.warp(0.0001); g.onPreRender = [];      // (the plant culling sets visibility itself: run it once, then switch it off while a kind is hidden)
    groups[k].forEach((o) => (o.visible = false)); g.warp(0.0001); const f = g.info(); res.by[k] = [total.tris - f.tris, total.calls - f.calls, groups[k].length];
    groups[k].forEach((o, i) => (o.visible = was[i])); }
  g.onPreRender = pre; g.warp(0.0001);
  res.flora = g.flora.drawn(); return res; }, [x, z, yaw, cam]);
console.log(`total ${(out.total / 1e6).toFixed(2)}M tris, ${out.calls} draw calls | 3D plants near ${out.flora.near}, in view ${out.flora.inView}, in the shadow pass ${out.flora.shadowPass}`);
for (const [k, v] of Object.entries(out.by).sort((a, b) => b[1][0] - a[1][0])) console.log(`  ${(v[0] / 1e6).toFixed(2).padStart(6)}M tris ${String(v[1]).padStart(5)} calls  ${k}  (${v[2]} meshes)`);
await b.close();
