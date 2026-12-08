// metres along the route at named points, relative to the pavilion bridge: node tools/routeinfo.mjs
import { routeProgress, ROUTE_LEN, PLACES, runT, preT } from "../src/world/layout.js";
const BR = routeProgress(...runT(176, 84.2)).t * ROUTE_LEN;
const P = { spawn: [PLACES.spawn.x, PLACES.spawn.z], bridge: runT(176, 84.2), flatsCentre: preT(-156, -12), algaeChannel: preT(-136, 13), footbridge: preT(-100, 15.8), cove: [PLACES.cove.x, PLACES.cove.z], lagoon: [36, -52] };
console.log('ROUTE_LEN', ROUTE_LEN.toFixed(0), 'm =', (ROUTE_LEN / 1609.34).toFixed(3), 'mi; bridge at', BR.toFixed(0), 'm');
for (const [k, v] of Object.entries(P)) { const r = routeProgress(v[0], v[1]); console.log(k.padEnd(13), (r.t * ROUTE_LEN - BR).toFixed(0).padStart(5), 'm past the bridge   off-route', r.off.toFixed(1)); }
