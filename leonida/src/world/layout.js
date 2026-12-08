// World layout for Leonida Springs. x = east, z = south, y = up, water surface y = 0.
// Everything that needs to know "where is water / how deep / where is the route" reads this file.
import * as THREE from 'three';

export const WORLD = { minX: -262, maxX: 300, minZ: -225, maxZ: 1480 };

// ---- deterministic noise -------------------------------------------------
export function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
export function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x, z, oct = 4) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return v;
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) { // mulberry32
  let s = seed >>> 0;
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- water body ------------------------------------------------------------
function smin(a, b, k) { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h); }
function capsule(px, pz, ax, az, bx, bz, ra, rb) {
  const abx = bx - ax, abz = bz - az, apx = px - ax, apz = pz - az;
  const t = clamp((apx * abx + apz * abz) / (abx * abx + abz * abz), 0, 1);
  return Math.hypot(apx - abx * t, apz - abz * t) - (ra + (rb - ra) * t);
}
function ellipse(px, pz, cx, cz, rx, rz) {
  const k = Math.hypot((px - cx) / rx, (pz - cz) / rz);
  return (k - 1) * Math.min(rx, rz);
}

// ---- compass ----------------------------------------------------------------
// The world frame is the true compass frame: x = east, z = south. The long reference's minimap gives the compass bearing of every stretch and the boat's
// track in metres (../tools/mapper.py, mapper2.py -> ../artifacts/mm/track_m.npy); reference metres (east, south) - (164, 158) = world (x, z).
// NORTH_DEG stays as a hook (true north, clockwise from the world's -z axis); the sun and the minimap's N badge read it.
export const NORTH_DEG = 0;
export const NORTH = [Math.sin(NORTH_DEG * Math.PI / 180), -Math.cos(NORTH_DEG * Math.PI / 180)];      // unit vector (x, z) pointing to true north

// ---- the stretch before the cove mouth ---------------------------------------
// oak run -> pavilion bridge -> open flats -> algae channel -> footbridge -> cove (first 100 s of the long reference).
// It is written in its own frame ("v1": cove running +x, flats and oak run to the west and north of it). Since layout v3 that frame IS the world frame
// (PRE_DEG = 0); preT / preInv / preYaw are kept so the stretch can be turned as a whole (it was, in v2). preT: v1 -> world, preInv: world -> v1.
const PRE_DEG = 0, PRE = { px: 15, pz: -36, c: Math.cos(PRE_DEG * Math.PI / 180), s: Math.sin(PRE_DEG * Math.PI / 180) };
export const PRE_ROT_Y = -PRE_DEG * Math.PI / 180;                       // the same turn as a THREE rotation.y
export const preT = (x, z) => { const dx = x - PRE.px, dz = z - PRE.pz; return [PRE.px + dx * PRE.c - dz * PRE.s, PRE.pz + dx * PRE.s + dz * PRE.c]; };
export const preInv = (x, z) => { const dx = x - PRE.px, dz = z - PRE.pz; return [PRE.px + dx * PRE.c + dz * PRE.s, PRE.pz - dx * PRE.s + dz * PRE.c]; };
export const preYaw = (yaw) => yaw + PRE_ROT_Y;
/** 1 inside the stretch before the cove mouth (argument in v1 coordinates) */
const preMask = (q) => (1 - sstep(8, 20, q[0])) * (1 - sstep(48, 62, q[1]));
const COVE = [[-104, 16, 12], [-58, 8, 13.5], [-24, -1, 12.5]];                              // v1
// ---- downstream of the cove, on the reference's own map ---------------------------------------------------------------------------------------------
// Out of the cove the boat swings right round the east tip of an island, across a lagoon (cabins on the east shore, park and tower on the south shore),
// then south-west along a wide shallow reach (gazebo on the island's corner) into a basin with a pine island, and from there the river runs SOUTH for
// more than a kilometre: lawn bank, tree-walled channel, stilt gazebo, ruined boathouse, tree islands, limestone ledges, the road bridge, open marsh.
// A long reach comes down the west side of the island from the flats (the open water seen from under the pavilion bridge), so the island can be circled.
const PASSAGE = [[-24, -1, 12.5], [6, 4, 16], [34, 18, 22], [52, 46, 27]];                  // the cove's mouth opening east-south-east into the lagoon
const LAGOON = [[112, 92, 80, 82], [152, 32, 46, 40]];                                     // ellipses [cx, cz, rx, rz]: main body, north-east bay (cabins)
const NPOINT = [84, -6, 24, 36];                                                           // land: the low grassy point on the left as the boat leaves the cove
const HEADLAND = [0, 127, 16];
const TUFT = [15, 20, 5.5];                                                                 // land: a grassy tuft off the island's corner with one huge cypress on it; the boat passes right beside it (106 s)                                                             // land: the gazebo headland on the island's south-east corner
const SWREACH = [[52, 122, 36], [14, 162, 44], [-32, 198, 46], [-62, 232, 44]];            // wide shallow reach leaving the lagoon to the south-west
const BASIN = [-100, 258, 82, 44];                                                         // basin where the reaches meet (pine island in it)
const REACH = [[-150, 40, 20], [-150, 88, 22], [-149.5, 157, 22], [-141, 210, 22], [-128, 250, 24]];   // long reach from the flats down the west side of the island
// the river running south from the basin [x, z, half-width], nodes in order of z (waterSDF relies on that)
const RIVER = [[-40, 250, 36], [-33, 290, 36], [-28, 330, 33], [-29, 362, 30], [-24, 392, 29], [-19, 424, 31], [-6, 446, 37], [4, 476, 38], [16, 506, 32], [20, 540, 29], [10, 568, 29],
  [-2, 598, 31], [-9, 634, 36], [-20, 676, 52], [-31, 705, 58], [-45, 738, 47], [-62, 782, 38], [-72, 812, 37], [-90, 845, 36], [-102, 880, 34], [-99, 925, 33], [-90, 975, 36],
  [-100, 1040, 38], [-104, 1090, 36], [-106, 1150, 30], [-107, 1210, 30], [-105, 1285, 31], [-76, 1332, 32], [-30, 1367, 32], [16, 1398, 34], [70, 1430, 34], [130, 1470, 34]];
// The oak run was shaped frame by frame in its own frame (bridge at (176, 84), boat heading -x): run frame -> v1 -> world.
const BRIDGE_V1 = [-162, -72], runV1 = (x, z) => [BRIDGE_V1[0] + (z - 84), BRIDGE_V1[1] - (x - 176)];
export const BRIDGE = { x: preT(BRIDGE_V1[0], BRIDGE_V1[1])[0], z: preT(BRIDGE_V1[0], BRIDGE_V1[1])[1] };
export const RUN_ROT_Y = Math.PI / 2 + PRE_ROT_Y;                         // THREE rotation.y of the run's frame in the world
export const runT = (x, z) => preT(...runV1(x, z));
export const runInv = (x, z) => { const q = preInv(x, z); return [176 - (q[1] - BRIDGE_V1[1]), 84 + (q[0] - BRIDGE_V1[0])]; };
const RUN = [[292, 64, 13], [248, 64.5, 10], [237, 72, 10], [222, 78.5, 10], [204, 82.2, 10.3], [188, 83.6, 10.5], [176, 84, 10.5], [164, 84, 11]].map((p) => [...runV1(p[0], p[1]), p[2]]);   // v1
const ARM = [[230, 78, 6.5], [211, 101, 5.6], [192, 124, 4.2]].map((p) => [...runV1(p[0], p[1]), p[2]]);      // side arm leaving the run where it bends: the big oak stands on the point between
const POOL = runV1(207, 90), SPUR = runV1(212, 71.5);
export const FLATS = { x: -158, z: -8, rx: 36, rz: 50 };                                  // v1: the wide shallow basin below the bridge (open reach + manatee flats)
const ALGAE_CH = [[-136, 13, 9.5], [-104, 16, 11.5]];                                      // v1: algae channel from the flats to the head of the cove (footbridge at v1 x = -100)
export function flatsMask(x, z) { const q = preInv(x, z); return 1 - sstep(0.78, 1.05, Math.hypot((q[0] - FLATS.x) / FLATS.rx, (q[1] - FLATS.z) / FLATS.rz)); }
/** centreline z of the oak run at x (176..292), in the run's own frame */
export function runZ(x) { const P = [[176, 84], [188, 83.6], [204, 82.2], [222, 78.5], [237, 72], [248, 64.5], [292, 64]]; if (x <= P[0][0]) return P[0][1];
  for (let i = 0; i < P.length - 1; i++) if (x <= P[i + 1][0]) return P[i][1] + (P[i + 1][1] - P[i][1]) * (x - P[i][0]) / (P[i + 1][0] - P[i][0]); return P[P.length - 1][1]; }
// islands standing in the water [x, z, radius]: the pine island in the basin (index 0), two tree islands in the wide reach further south
export const ISLES = [[-76, 268, 8.5], [-58, 690, 8], [-2, 702, 8]];                  // (kept clear of the route)

/** Signed distance to the shoreline (metres). Negative = water. */
export function waterSDF(x, z) {
  let d = 1e9;
  if (z < 420) {                                                          // spring run, cove, lagoon, island
    const q = preInv(x, z), qx = q[0], qz = q[1];                         // v1 coordinates, for everything before the cove mouth
    for (let i = 0; i < COVE.length - 1; i++) { const a = COVE[i], b = COVE[i + 1]; d = smin(d, capsule(qx, qz, a[0], a[1], b[0], b[1], a[2], b[2]), 5); }
    for (let i = 0; i < PASSAGE.length - 1; i++) { const a = PASSAGE[i], b = PASSAGE[i + 1]; d = smin(d, capsule(x, z, a[0], a[1], b[0], b[1], a[2], b[2]), 6); }
    for (const e of LAGOON) d = smin(d, ellipse(x, z, e[0], e[1], e[2], e[3]), 12);
    for (let i = 0; i < SWREACH.length - 1; i++) { const a = SWREACH[i], b = SWREACH[i + 1]; d = smin(d, capsule(x, z, a[0], a[1], b[0], b[1], a[2], b[2]), 12); }
    d = smin(d, ellipse(x, z, BASIN[0], BASIN[1], BASIN[2], BASIN[3]), 12);
    for (let i = 0; i < REACH.length - 1; i++) { const a = REACH[i], b = REACH[i + 1]; d = smin(d, capsule(x, z, a[0], a[1], b[0], b[1], a[2], b[2]), 9); }
    for (let i = 0; i < RUN.length - 1; i++) { const a = RUN[i], b = RUN[i + 1]; d = smin(d, capsule(qx, qz, a[0], a[1], b[0], b[1], a[2], b[2]), 6); }
    d = smin(d, ellipse(qx, qz, FLATS.x, FLATS.z, FLATS.rx, FLATS.rz), 9);
    d = smin(d, capsule(qx, qz, ALGAE_CH[0][0], ALGAE_CH[0][1], ALGAE_CH[1][0], ALGAE_CH[1][1], ALGAE_CH[0][2], ALGAE_CH[1][2]), 6);
    d = smin(d, ellipse(qx, qz, POOL[0], POOL[1], 9, 14), 4);                              // the pool in front of the pavilion bridge
    for (let i = 0; i < ARM.length - 1; i++) { const a = ARM[i], b = ARM[i + 1]; d = smin(d, capsule(qx, qz, a[0], a[1], b[0], b[1], a[2], b[2]), 4); }
    { const r = ellipse(x, z, NPOINT[0], NPOINT[1], NPOINT[2], NPOINT[3]); if (r < 16) d = -smin(-d, r, 5); }
    { const r = Math.hypot(x - HEADLAND[0], z - HEADLAND[1]) - HEADLAND[2]; if (r < 14) d = -smin(-d, r, 4); }
    { const r = Math.hypot(x - TUFT[0], z - TUFT[1]) - TUFT[2]; if (r < 10) d = -smin(-d, r, 3); }
    { const r = Math.hypot(qx - SPUR[0], qz - SPUR[1]) - 6.5; if (r < 10) d = -smin(-d, r, 3); }    // spur on the inside of the bend: its trees hide the bridge until the boat is round it
  }
  if (z > 110) for (let i = 0; i < RIVER.length - 1; i++) { const a = RIVER[i], b = RIVER[i + 1]; if (z < a[1] - 140 || z > b[1] + 140) continue;
    d = smin(d, capsule(x, z, a[0], a[1], b[0], b[1], a[2], b[2]), 10); }
  for (const s of ISLES) { const r = Math.hypot(x - s[0], z - s[1]) - s[2]; if (r < 12) d = -smin(-d, r, 3); }
  // organic shoreline: broad lobes + fine nibbles, damped on the manicured park shore
  const park = sstep(60, 78, x) * (1 - sstep(180, 196, x)) * sstep(150, 164, z) * (1 - sstep(226, 240, z));
  const n = (fbm(x * 0.045 + 7.3, z * 0.045 - 2.1, 3) - 0.5) * 6.5 + (fbm(x * 0.21, z * 0.21, 2) - 0.5) * 1.6;
  const o = runInv(x, z), run = sstep(168, 184, o[0]) * (1 - sstep(252, 268, o[0])) * sstep(52, 62, o[1]) * (1 - sstep(106, 116, o[1]));       // the narrow oak run keeps its width
  return d + n * (1 - park * 0.8) * (1 - run * 0.45);
}
let COARSE = null; const CC = 8;
/** true when (x, z) is certainly more than `m` metres from any water: a coarse grid of the SDF, built on first use. Scatter loops call it before the exact SDF. */
export function farFromWater(x, z, m) {
  if (!COARSE) { const w = Math.ceil((WORLD.maxX - WORLD.minX) / CC) + 1, h = Math.ceil((WORLD.maxZ - WORLD.minZ) / CC) + 1, a = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) a[j * w + i] = waterSDF(WORLD.minX + i * CC, WORLD.minZ + j * CC); COARSE = { a, w, h }; }
  const i = Math.min(COARSE.w - 1, Math.max(0, Math.round((x - WORLD.minX) / CC))), j = Math.min(COARSE.h - 1, Math.max(0, Math.round((z - WORLD.minZ) / CC)));
  return COARSE.a[j * COARSE.w + i] > m + 14;
}
/** first dry point walking from (x, z) in direction (dx, dz): [x, z] */
export function shore(x, z, dx, dz, dry = 0.3) { let k = 0; while (waterSDF(x + dx * k, z + dz * k) < dry && k < 260) k += 0.25; return [x + dx * k, z + dz * k]; }

/** 1 in the cove and everything before it (shallower, algae), 0 from the lagoon on */
const isCove = (x, z) => { const q = preInv(x, z); return (1 - sstep(-8, 12, q[0] - (q[1] + 30) * 0.4)) * preMask(q); };

// Spring vents: deep blue-green limestone holes [x, z, radius, extra depth]
export const VENTS = [[...preT(-180, -182), 7, 2.4], [...preT(-72, 9), 5, 1.1], [112, 84, 11, 2.6], [150, 40, 8, 2.0], [-18, 192, 9, 2.2], [-112, 262, 8, 2.4], [-150, 120, 7, 2.0],
  [-30, 332, 8, 2.2], [0, 474, 9, 2.4], [-12, 640, 8, 2.4], [-88, 836, 8, 2.2]];
export function ventMask(x, z) { let m = 0; for (const v of VENTS) { const r = Math.hypot(x - v[0], z - v[1]); if (r < v[2] * 1.7) m = Math.max(m, 1 - sstep(v[2] * 0.3, v[2] * 1.7, r)); } return m; }
function ventDepth(x, z) { let e = 0; for (const v of VENTS) { const r = Math.hypot(x - v[0], z - v[1]); if (r < v[2] * 1.7) e += v[3] * (1 - sstep(v[2] * 0.2, v[2] * 1.7, r)); } return e; }
/** 0..1 on the wide shallow flats south-west of the lagoon (its corner, the reach and the basin; 120-168 s of the reference): pale sand, eelgrass in streaks */
export function swFlatsMask(x, z) { return sstep(104, 134, z) * (1 - sstep(278, 306, z)) * sstep(-136, -116, x) * (1 - sstep(62, 96, x)); }
/** 0..1 eelgrass meadow density (patches with clean sand between; none in the vents) */
export function meadow(x, z) {
  const o = runInv(x, z), run = sstep(150, 170, o[0]) * (1 - sstep(250, 262, o[0])) * sstep(55, 62, o[1]) * (1 - sstep(108, 118, o[1]));        // the oak run has a pale sandy bed with only scattered weed
  return sstep(0.43, 0.62, fbm(x * 0.045 + 3.3, z * 0.045 - 8.1, 3) * 0.7 + fbm(x * 0.17, z * 0.17 + 5, 2) * 0.38) * (1 - ventMask(x, z)) * (1 - run * 0.65) * (1 - swFlatsMask(x, z) * 0.55 * sstep(0.35, 0.6, fbm(x * 0.021 + 4.4, z * 0.021 - 1.3, 2)));
}

/** 0..1 along the manicured park shore (south shore of the lagoon) where a timber bulkhead holds the lawn */
export function parkShore(x, z) { return sstep(62, 72, x) * (1 - sstep(180, 190, x)) * sstep(150, 160, z) * (1 - sstep(228, 238, z)); }

/** Ground / bed elevation. Negative under water. */
export function terrainHeight(x, z) {
  const d = waterSDF(x, z);
  if (d < 0) {
    const o = runInv(x, z), runM = sstep(160, 176, o[0]) * (1 - sstep(300, 320, o[0])) * (1 - sstep(130, 150, Math.abs(o[1] - 84)));     // the oak run is a deep emerald channel
    const swFlats = swFlatsMask(x, z);
    const lagDeep = sstep(58, 92, x) * (1 - sstep(0.62, 1.0, Math.hypot((x - 112) / 80, (z - 92) / 82))) * (z < 420 ? 1 : 0);      // the open lagoon is deep, dark green water (108-120 s)
    const maxD = lerp(2.15, 1.55, isCove(x, z)) + sstep(290, 350, z) * 0.45 - flatsMask(x, z) * 0.4 - swFlats * 0.75 + lagDeep * 2.2 + runM * 1.2;      // the flats are shallow, the river deeper
    const shelf = 1 - Math.exp(d / 5.0);
    const dunes = (fbm(x * 0.09 + 3.1, z * 0.09 + 8.2, 3) - 0.5) * 0.55 * sstep(-1, -7, d);
    const bars = (fbm(x * 0.033 + 9.1, z * 0.033 - 3.3, 3) - 0.5) * 1.35 * sstep(-3, -12, d);   // broad pale sand bars and swales
    const ledge = sstep(0, -1.4, d) * 0.38;               // limestone step right at the bank
    return -(0.06 + ledge + shelf * (maxD - 0.4)) + dunes + bars - ventDepth(x, z);
  }
  const lip = lerp(sstep(0, 1.3, d) * 0.34, sstep(0.3, 0.75, d) * 0.5, parkShore(x, z));   // low undercut bank; level lawn behind the park bulkhead
  const rise = sstep(1.5, 26, d) * 0.85 + sstep(20, 90, d) * 1.4;
  const roll = (fbm(x * 0.03 + 1.7, z * 0.03 + 5.5, 3) - 0.5) * 1.3 * sstep(4, 30, d);
  const micro = (fbm(x * 0.35, z * 0.35, 2) - 0.5) * 0.16 * sstep(0.3, 2.5, d);
  return 0.03 + lip + rise + roll + micro;
}

// ---- named places ----------------------------------------------------------
const CABINS = [40, 62, 84].map((z) => ({ x: shore(150, z, 1, 0)[0] + 4.5, z, yaw: -Math.PI / 2 }));       // on the lagoon's east shore, fronts to the west
export const PLACES = {
  spawn: { x: runT(246.7, 70.5)[0], z: runT(246.7, 70.5)[1], yaw: preYaw(0.6) },                // start of the oak run (as in the long reference); yaw: 0 = facing +z, PI/2 = facing +x
  cove: { x: preT(-62, 9.5)[0], z: preT(-62, 9.5)[1], yaw: preYaw(1.8) },
  heronRock: { x: preT(-31, -11.3)[0], z: preT(-31, -11.3)[1] },
  palmetto: { x: preT(-49, -9.5)[0], z: preT(-49, -9.5)[1] },
  cypressPoint: { x: 14.5, z: 19 },                      // the island's corner on the right where the cove opens into the lagoon
  pavilions: CABINS,
  lawn: { x: CABINS[1].x + 14, z: 62, r: 22 },        // lawn behind the cabins
  tower: { x: 88, z: shore(88, 120, 0, 1)[1] + 12, yaw: Math.PI },   // on the park lawn behind the south shore's bulkhead
  park: { x: 90, z: shore(88, 120, 0, 1)[1] + 14, r: 15 },                    // lawn clearing round the tower in the palm park (twice as long east-west)
  gazebo: { x: 3, z: 131, yaw: 0.75 },                // on the headland of the island's south-east corner
  lawn2: { x: 28, z: 322, r: 26 },                    // lawn bank with the sandy landing, east bank of the river
  stilt: { x: 24, z: 470 },                           // stilt gazebo standing in the water
  boathouse: { z: 552 },                              // ruined stilt boathouse, east bank
  ledge: [[412, 442], [824, 880]],                    // limestone at the waterline of the west bank: z ranges
  bridge: { x: -106, z: 1150 },                       // concrete road bridge
  dest: { x: -104, z: 1112 },                         // the GPS pin of the reference
  power: { z: 1252 },                                 // power line crossing the marsh river
};

/** 0..1 mown-lawn mask (park shore, pavilion lawn). */
export function lawnMask(x, z) {
  const a = 1 - sstep(PLACES.lawn.r * 0.7, PLACES.lawn.r, Math.hypot(x - PLACES.lawn.x, z - PLACES.lawn.z));
  const b = 1 - sstep(PLACES.park.r * 0.75, PLACES.park.r, Math.hypot((x - PLACES.park.x) * 0.5, z - PLACES.park.z));
  const c = 1 - sstep(PLACES.lawn2.r * 0.7, PLACES.lawn2.r, Math.hypot(x - PLACES.lawn2.x, z - PLACES.lawn2.z));
  return Math.max(a, b, c);
}

/** 0..1 where the spring run has become the brown marsh river (from just above the road bridge on; the sky closes in there too) */
export function marshMask(x, z) { return sstep(925, 985, z); }

/** Floating golden algae coverage 0..1 (dense in the cove, strands along lagoon banks). */
export function algaeCoverage(x, z) {
  const d = waterSDF(x, z);
  if (d > -0.4) return 0;
  const q = preInv(x, z), cove = isCove(x, z) * (1 - sstep(26, 34, q[1])) * sstep(-144, -130, q[0]);            // the algae starts in the channel that leaves the flats; the flats and the oak run are open water
  const big = fbm(x * 0.075 + 11.4, z * 0.075 - 4.8, 4);
  const fine = fbm(x * 0.33 - 2.1, z * 0.33 + 6.7, 3);
  let m = sstep(0.38, 0.56, big * 0.78 + fine * 0.3) * cove;                             // broad drifts over the cove, as at 84-96 s of the reference
  // keep the middle of the cove partly open so the boat lane reads as clear water
  m *= 0.66 + 0.34 * sstep(-3, -9, d) * sstep(0.35, 0.6, fbm(x * 0.05, z * 0.05 + 40, 2)) + 0.34 * (1 - sstep(-3, -9, d));
  const bankBelt = sstep(-9, -2, d) * sstep(-0.4, -1.6, d);
  const o = runInv(x, z), oakRun = sstep(182, 194, o[0]) * (1 - sstep(250, 258, o[0])) * sstep(2.5, 6, o[1] - runZ(o[0])) * (1 - sstep(96, 104, o[1]));          // golden algae along the left bank of the oak run
  const strand = sstep(0.5, 0.66, big * 0.7 + fine * 0.42) * bankBelt * (1 - cove) * Math.max((1 - sstep(60, 110, x)) * (1 - sstep(20, 30, z)), oakRun);
  const startPatch = sstep(234, 242, o[0]) * (1 - sstep(254, 262, o[0])) * 0.6 * sstep(2.0, 5.5, Math.abs(o[1] - runZ(o[0])));             // the first frames: golden mats on both sides of the boat, a clear lane between
  const oakMat = Math.max(oakRun * bankBelt, startPatch * sstep(-0.4, -1.6, d)) * sstep(0.36, 0.52, big * 0.7 + fine * 0.42);            // thick golden mats along the left bank of the oak run
  const mats = sstep(0.38, 0.54, big * 0.78 + fine * 0.3);
  const mouth = sstep(-30, -10, x) * (1 - sstep(55, 92, x)) * (1 - sstep(22, 44, z)) * mats * (1 - 0.6 * sstep(-8, -18, d));      // drifts where the cove opens into the lagoon (100-108 s)
  const patch = (1 - sstep(9, 18, Math.hypot(x + 24, z - 700))) * sstep(0.3, 0.46, big * 0.7 + fine * 0.42);                 // the golden patch in the wide reach (320 s)
  return clamp(Math.max(m, strand, oakMat, mouth, patch), 0, 1);
}

// ---- route / GPS -----------------------------------------------------------
// The line the reference's boat took (its minimap track, smoothed), from the start of the oak run to the marsh below the road bridge.
const RP = [...[[246.7, 70.5], [238.5, 76.3], [231, 79.6], [225, 80.4], [220, 82.6], [215.5, 86.6], [211, 90.6], [206, 92.2], [202, 90.4], [199, 87.4], [195.5, 85.2], [190, 84.4], [176, 84.2], [160, 84]].map((p) => runT(p[0], p[1])),
  ...[[-162, -36], [-160, -12], [-151, 5], [-136, 13], [-116, 15.5], [-98, 15.5], [-62, 9.5], [-40, 5], [-21, -2.5]].map((p) => preT(p[0], p[1])),
  [4, 3], [30, 14], [46, 28], [54, 44], [56, 70], [57, 100], [53, 118], [44, 138], [18, 170], [-28, 203], [-48, 228], [-45, 250], [-37, 276], [-30, 292], [-27, 323], [-30, 354], [-26, 380],
  [-21, 400], [-20, 422], [-13, 436], [-3, 449], [2, 474], [10, 494], [18, 514], [19, 545], [10, 567], [2, 590], [-6, 612], [-10, 634], [-22, 678], [-30, 700], [-36, 720], [-47, 741],
  [-64, 785], [-71, 806], [-79, 822], [-92, 842], [-100, 866], [-103, 890], [-98, 927], [-89, 975], [-99, 1040], [-103, 1091], [-106, 1150], [-107, 1210], [-105, 1285], [-78, 1330],
  [-31, 1367], [3, 1381], [16, 1398]];
export const ROUTE = new THREE.CatmullRomCurve3(RP.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal', 0.5);
export const ROUTE_LEN = ROUTE.getLength();
export const ROUTE_PTS = ROUTE.getSpacedPoints(1150);
const MILES_AT_START = ROUTE_LEN / 1609.34;

const nearestRoute = (x, z) => { let bi = 0, bd = 1e12; for (let i = 0; i < ROUTE_PTS.length; i++) { const p = ROUTE_PTS[i], dd = (p.x - x) ** 2 + (p.z - z) ** 2; if (dd < bd) { bd = dd; bi = i; } } return [bi, bd]; };
export const DEST_I = nearestRoute(PLACES.dest.x, PLACES.dest.z)[0];
/** where the boat is on the route. miles = straight-line distance to the GPS pin, as the reference's read-out shows it (0 once the pin is passed) */
export function routeProgress(x, z) {
  const [bi, bd] = nearestRoute(x, z), t = bi / (ROUTE_PTS.length - 1), end = ROUTE_PTS[ROUTE_PTS.length - 1];
  const passed = bi >= DEST_I, arrived = t > 0.985 && Math.hypot(end.x - x, end.z - z) < 20;
  return { index: bi, t, miles: passed ? 0 : Math.hypot(PLACES.dest.x - x, PLACES.dest.z - z) / 1609.34, off: Math.sqrt(bd), arrived, passed };
}

// ---- collision -------------------------------------------------------------
/** low ceilings the chase camera must stay under: oriented boxes { cx, cz, hx, hz, rot (rotation.y of the box's frame), y } */
export const CEILINGS = [];
export const SOLIDS = [
  { x: PLACES.tower.x, z: PLACES.tower.z - 5, r: 7 }, ...PLACES.pavilions.map((c) => ({ x: c.x - 4.5, z: c.z, r: 8.5 })),
  { x: PLACES.heronRock.x, z: PLACES.heronRock.z + 1.5, r: 2.2 },
];
export function collide(x, z, radius) {
  let px = 0, pz = 0, hit = false;
  const m = radius + 0.5, d = waterSDF(x, z);
  if (d > -m) {
    const e = 0.5;
    const gx = (waterSDF(x + e, z) - waterSDF(x - e, z)) / (2 * e), gz = (waterSDF(x, z + e) - waterSDF(x, z - e)) / (2 * e);
    const gl = Math.hypot(gx, gz) || 1;
    px -= (gx / gl) * (d + m); pz -= (gz / gl) * (d + m); hit = true;
  }
  for (const s of SOLIDS) {
    const dx = x - s.x, dz = z - s.z, dist = Math.hypot(dx, dz), min = s.r + radius;
    if (dist < min && dist > 1e-4) { px += (dx / dist) * (min - dist); pz += (dz / dist) * (min - dist); hit = true; }
  }
  return { hit, px, pz };
}

/** where the two lakeside huts stand: [x, z, yaw]. structures.js builds them, vegetation.js keeps the trees off them.
 *  (the park hut has its porch to the east: the lagoon sees its plain gable wall, not the deep shade of the porch) */
export function hutSpots() {
  const tx = PLACES.tower.x - 30, a = 52 * Math.PI / 180, s0 = shore(112, 92, Math.cos(a), Math.sin(a));
  return [[tx, shore(tx, 120, 0, 1)[1] + 10, Math.PI / 2], [s0[0] + Math.cos(a) * 13, s0[1] + Math.sin(a) * 13, Math.atan2(-Math.cos(a), -Math.sin(a))]];
}

/** which kind of country a point is in: decides the tree mix, the ground cover and the eelgrass there */
export function zoneOf(x, z) {
  if (lawnMask(x, z) > 0.25) return 'park';
  for (let i = 0; i < ISLES.length; i++) { const s = ISLES[i]; if (Math.hypot(x - s[0], z - s[1]) < s[2] + 6) return i ? 'swamp' : 'pines'; }   // pine island; mossy tree islands
  if (z > 925) return 'marsh';                                           // road bridge, open marsh river, power line
  if (z > 300) {                                                         // the river running south
    if (z < 380 && x > -10) return 'pines';                              // scattered trees and savanna behind the lawn bank
    if (z > 436 && z < 524 && x > -8) return 'swamp';                    // the stilt gazebo stands among mossy cypress
    if (z > 640 && z < 840) return x > -40 ? 'swamp' : 'mixed';          // wide reach with tree islands; mossy cypress point on the left
    return 'forest';                                                     // tree-walled channel
  }
  const q = preInv(x, z);
  if (q[0] < 14 && q[1] < 60) {                                          // the stretch before the cove mouth, in its own (v1) frame
    if (q[0] < -118 && q[1] < 40) return q[1] < -50 ? 'oakrun' : q[0] > -142 ? 'cove' : 'mixed';     // oak run, the flats, oaks along the algae channel
    if (q[1] > -34 && q[1] <= 26) return q[1] > 4 - (q[0] + 60) * 0.12 ? 'forest' : 'cove';              // the cove: herb bank on its left, oaks on its right
    return q[1] > 26 ? 'cove' : 'forest';
  }
  if (x < -112) return z > 200 ? 'pines' : 'mixed';                      // west bank of the long reach; savanna at the far end of the basin
  if (z > 205 && x < -20) return 'pines';                                // south shore of the basin
  if (x > 28 && z > 150) return 'park';                                  // palm grove along the lagoon's south shore, the palm point
  if (x > 40) return z < 36 && x < 112 ? 'cove' : 'park';                // low grassy point by the cove mouth; palm grove behind the cabins
  return 'forest';                                                       // the island
}
