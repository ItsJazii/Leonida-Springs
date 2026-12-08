// ASCII / PNG map of the water body around a rectangle: node tools/_map.mjs x0 x1 z0 z1 [step]
import { waterSDF, ROUTE_PTS, routeProgress, ROUTE_LEN, PLACES } from '../src/world/layout.js';
const [x0, x1, z0, z1, st = 2] = process.argv.slice(2).map(Number);
const rt = new Set(ROUTE_PTS.map((p) => Math.round(p.x / st) + '|' + Math.round(p.z / st)));
for (let z = z0; z <= z1; z += st) { let l = String(z).padStart(4) + ' '; for (let x = x1; x >= x0; x -= st) { const d = waterSDF(x, z); l += rt.has(Math.round(x / st) + '|' + Math.round(z / st)) ? '*' : d < -6 ? ' ' : d < 0 ? '.' : d < 3 ? '#' : ':'; } console.log(l); }
console.log('(x from', x1, 'on the left to', x0, 'on the right; z down = south)  ROUTE_LEN', ROUTE_LEN.toFixed(0), 'spawn', JSON.stringify(routeProgress(PLACES.spawn.x, PLACES.spawn.z)).slice(0, 80));
