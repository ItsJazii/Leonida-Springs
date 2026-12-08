// Plan of the world as a picture (north up): water, land, lawn, route, places. usage: node tools/mapimg.mjs [metres per pixel = 2] -> shots/map.ppm (+ python converts to png)
import fs from 'node:fs';
import { waterSDF, lawnMask, marshMask, ROUTE_PTS, ROUTE_LEN, PLACES, ISLES, WORLD, SOLIDS, routeProgress } from '../src/world/layout.js';
const mpp = +process.argv[2] || 2, W = Math.ceil((WORLD.maxX - WORLD.minX) / mpp), H = Math.ceil((WORLD.maxZ - WORLD.minZ) / mpp), px = Buffer.alloc(W * H * 3);
const t0 = Date.now();
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = WORLD.minX + (i + 0.5) * mpp, z = WORLD.minZ + (j + 0.5) * mpp, d = waterSDF(x, z), k = (j * W + i) * 3;
  if (d < 0) { const m = marshMask(x, z), s = Math.min(1, -d / 14); px[k] = 40 + m * 70 - s * 14; px[k + 1] = 150 - m * 40 - s * 30; px[k + 2] = 190 - m * 100 - s * 20; }
  else { const l = lawnMask(x, z), s = Math.min(1, d / 40); px[k] = 96 + l * 60 - s * 30; px[k + 1] = 150 + l * 40 - s * 40; px[k + 2] = 80 - s * 20; } }
const dot = (x, z, r, c) => { const ci = (x - WORLD.minX) / mpp, cj = (z - WORLD.minZ) / mpp; for (let j = Math.floor(cj - r); j <= cj + r; j++) for (let i = Math.floor(ci - r); i <= ci + r; i++) if (i >= 0 && j >= 0 && i < W && j < H && (i - ci) ** 2 + (j - cj) ** 2 <= r * r) { const k = (j * W + i) * 3; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; } };
ROUTE_PTS.forEach((p, i) => dot(p.x, p.z, 0.8, i % 40 < 20 ? [255, 240, 60] : [255, 150, 30]));
for (const c of PLACES.pavilions) dot(c.x, c.z, 3, [200, 80, 60]);
dot(PLACES.tower.x, PLACES.tower.z, 3, [230, 230, 240]); dot(PLACES.gazebo.x, PLACES.gazebo.z, 2.5, [60, 60, 70]); dot(PLACES.stilt.x, PLACES.stilt.z, 2.5, [60, 60, 70]);
dot(PLACES.dest.x, PLACES.dest.z, 3, [60, 240, 230]); dot(PLACES.bridge.x, PLACES.bridge.z, 3, [220, 220, 220]); dot(PLACES.spawn.x, PLACES.spawn.z, 3, [255, 255, 255]);
fs.mkdirSync('shots', { recursive: true }); fs.writeFileSync('shots/map.ppm', Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), px]));
let minClear = 1e9, at = 0; ROUTE_PTS.forEach((p, i) => { const d = -waterSDF(p.x, p.z); if (d < minClear) { minClear = d; at = i; } });
const bad = ROUTE_PTS.filter((p) => waterSDF(p.x, p.z) > -5).length;
console.log(`map ${W}x${H} in ${Date.now() - t0} ms; ROUTE_LEN ${ROUTE_LEN.toFixed(0)} m; min water clearance on the route ${minClear.toFixed(1)} m at point ${at} (${ROUTE_PTS[at].x.toFixed(0)},${ROUTE_PTS[at].z.toFixed(0)}); points closer than 5 m to a bank: ${bad}`);
console.log('cabins', PLACES.pavilions.map((c) => c.x.toFixed(0) + ',' + c.z).join(' | '), 'tower', PLACES.tower.x, PLACES.tower.z.toFixed(0), 'start read-out', routeProgress(PLACES.spawn.x, PLACES.spawn.z).miles.toFixed(2), 'mi');
