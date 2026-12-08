// The three big scatter jobs of the load: the minimap's pixels, the ground cover and the eelgrass. Each is a pure function of the layout and a seed, so it
// can run in a background worker while the main thread builds the rest of the world (startJobs, called when the page opens). The very same functions run on the
// main thread if a worker cannot start, so the result is the same either way, to the last digit.
import { WORLD, waterSDF, terrainHeight, lawnMask, rng, fbm, sstep, PLACES, farFromWater, runInv, runZ, zoneOf, ROUTE_PTS, meadow, ventMask, algaeCoverage } from './layout.js';

const MAP_PPM = 1.5;
const collector = (names) => { const out = Object.fromEntries(names.map((n) => [n, []]));
  return { out, emit: (set, x, y, z, yaw, sx, sy, tint, c = 0) => out[set].push(x, y, z, yaw, sx, sy, tint[0], tint[1], tint[2], c),
    pack: () => Object.fromEntries(names.map((n) => [n, Float64Array.from(out[n])])) }; };

export const JOBS = {
  /** minimap: water blue by depth, land green, lawns paler (RGBA bytes, row by row) */
  map() {
    const ppm = MAP_PPM, w = Math.ceil((WORLD.maxX - WORLD.minX) * ppm), h = Math.ceil((WORLD.maxZ - WORLD.minZ) * ppm), d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const wx = WORLD.minX + x / ppm, wz = WORLD.minZ + y / ppm, s = waterSDF(wx, wz), i = (y * w + x) * 4;
      if (s < 0) { const k = Math.min(1, -s / 10); d[i] = 40 - k * 14; d[i + 1] = 150 - k * 22; d[i + 2] = 158 - k * 10; }
      else { const l = lawnMask(wx, wz), k = Math.min(1, s / 30); d[i] = 86 + l * 30 - k * 18; d[i + 1] = 156 + l * 14 - k * 22; d[i + 2] = 112 - l * 14 - k * 18; }
      d[i + 3] = 255;
    }
    return d;
  },
  /** ground cover: grass blades, tall grass, lawn, grass / marsh / fern / pickerelweed / lily-pad cards. -> { set: Float64Array of [x, y, z, yaw, sx, sy, r, g, b, cell] } */
  cover() {
    const R = rng(771), rnd = (a, b) => a + (b - a) * R(), { emit, pack } = collector(['wild', 'tall', 'lawn', 'grass', 'marsh', 'fern', 'pickerel', 'lily']);
    const gy = (x, z) => terrainHeight(x, z), tint = (v = 1, warm = 0) => { const k = v * rnd(0.8, 1.1), w = warm + rnd(-0.06, 0.1); return [k * (1 + w), k, k * (1 - w)]; };
    const blocked = (x, z) => Math.hypot(x - PLACES.heronRock.x, z - PLACES.heronRock.z) < 2.6 || Math.hypot(x - PLACES.gazebo.x, z - PLACES.gazebo.z) < 6 || Math.hypot(x - PLACES.tower.x, z - PLACES.tower.z) < 7 || PLACES.pavilions.some((c) => Math.abs(x - c.x + 2) < 9 && Math.abs(z - c.z) < 10);
    // ---- land: banks, forest floor, lawns ----
    for (let i = 0; i < 1630000; i++) {
      const x = rnd(WORLD.minX + 4, WORLD.maxX - 4), z = rnd(WORLD.minZ + 4, WORLD.maxZ - 4); if (farFromWater(x, z, 42)) continue; const d = waterSDF(x, z);
      if (d < 0.15 || d > 42 || blocked(x, z)) continue;
      const lawn = lawnMask(x, z), zn = zoneOf(x, z), n1 = fbm(x * 0.09 + 5, z * 0.09 - 7, 3), n2 = fbm(x * 0.31, z * 0.31 + 9, 2), y = gy(x, z), yaw = rnd(0, 6.283);
      if (lawn > 0.3) { if (R() < 0.3) emit('lawn', x, y, z, yaw, rnd(0.9, 1.5), rnd(0.8, 1.3), tint(1, 0.05)); continue; }
      const bank = zn === 'marsh' ? 1 - sstep(22, 40, d) : 1 - sstep(9, 20, d), dens = bank * (0.45 + 0.75 * n1) + (1 - bank) * 0.1 * (0.3 + n1);
      if (R() > dens) continue;
      const k = R(), marshy = zn === 'marsh' ? 0.7 : zn === 'pines' ? 0.4 : zn === 'swamp' ? 0.06 : 0.08, shade = zn === 'swamp' || zn === 'forest' ? 0.45 : 0.2;
      if (d < 2.6 && k < marshy) emit('marsh', x, y - 0.04, z, yaw, rnd(0.9, 1.4), rnd(0.9, 1.5), tint(1, 0.08), Math.floor(R() * 4));
      else if (k < marshy + 0.3) emit('wild', x, y - 0.02, z, yaw, rnd(0.9, 1.5), rnd(0.7, 1.4), tint(1, n2 > 0.55 ? 0.14 : 0.02));
      else if (k < marshy + 0.42) emit('tall', x, y - 0.03, z, yaw, rnd(0.8, 1.3), rnd(0.7, 1.2), tint(1, 0.1));
      else if (k < marshy + 0.42 + shade) emit('fern', x, y - 0.04, z, yaw, rnd(0.75, 1.25), rnd(0.6, 1.0), tint(1, 0), Math.floor(R() * 4));
      else emit('grass', x, y - 0.03, z, yaw, rnd(0.8, 1.3), rnd(0.6, 1.05), tint(1, 0.06), Math.floor(R() * 4));
    }
    // ---- water margin: pickerelweed belts standing in the shallows, lily pads floating in front of them ----
    for (let i = 0; i < 816000; i++) {
      const x = rnd(WORLD.minX + 4, WORLD.maxX - 4), z = rnd(WORLD.minZ + 4, WORLD.maxZ - 4); if (farFromWater(x, z, 1)) continue; const d = waterSDF(x, z);
      if (d > 0.5 || d < -9 || blocked(x, z)) continue;
      const belt = fbm(x * 0.06 + 13, z * 0.06 + 2, 3), pads = fbm(x * 0.05 - 9, z * 0.05 + 21, 3), park = lawnMask(x, z) > 0.1 || (x > 62 && x < 190 && z > 160 && z < 240);
      // the left bank where the run starts: a mat of floating leaves hugging the bank, emergent plants behind it
      { const o = runInv(x, z); if (o[0] > 226 && o[0] < 266 && o[1] > runZ(o[0]) && o[1] < 110) {
          if (d > -1.6 && R() < 0.75) { emit('pickerel', x, Math.max(gy(x, z), -0.45), z, rnd(0, 6.283), rnd(0.75, 1.15), rnd(0.65, 1.0), tint(rnd(0.7, 1.0), 0.04), Math.floor(R() * 4)); continue; }
          if (d < -0.5 && d > -5.5 && R() < 0.9) { emit('lily', x, 0.012 + R() * 0.004, z, rnd(0, 6.283), rnd(0.5, 0.95), 1, tint(0.7, 0.03), Math.floor(R() * 4)); continue; } } }
      if (d > -2.2 && belt > (park ? 0.66 : 0.44) && R() < 0.6) emit('pickerel', x, Math.max(gy(x, z), -0.45), z, rnd(0, 6.283), rnd(0.75, 1.15), rnd(0.65, 1.0), tint(rnd(0.7, 1.0), 0.04), Math.floor(R() * 4));
      else if (d < -0.5 && d > -3.6 && pads > 0.5 && R() < 0.55) emit('lily', x, 0.012 + R() * 0.004, z, rnd(0, 6.283), rnd(0.5, 0.95), 1, tint(0.7, 0.03), Math.floor(R() * 4));      // small dark pads hugging the bank
    }
    return pack();
  },
  /** eelgrass rosettes on the bed. -> { sets: { small, mid, long }, calls: how many random numbers were drawn } */
  eel() {
    let calls = 0; const R0 = rng(4242), R = () => { calls++; return R0(); }, rnd = (a, b) => a + (b - a) * R(), { emit, pack } = collector(['small', 'mid', 'long']);
    const bed = (x, z) => terrainHeight(x, z);
    const tangent = (x, z) => { let bi = 0, bd = 1e12; for (let i = 0; i < ROUTE_PTS.length; i += 3) { const p = ROUTE_PTS[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
      const a = ROUTE_PTS[Math.max(0, bi - 2)], b = ROUTE_PTS[Math.min(ROUTE_PTS.length - 1, bi + 2)]; return Math.atan2(b.x - a.x, b.z - a.z); };
    for (let i = 0; i < 640000; i++) {
      const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 10); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z);
      if (d > -1.2) continue;
      const y = bed(x, z); if (y > -0.6) continue;
      const md = meadow(x, z), vm = ventMask(x, z); if (vm > 0.25) continue;
      const zn = zoneOf(x, z); if ((zn === 'cove' || zn === 'forest') && R() < 0.65) continue;          // the cove is algae water, not meadow
      if (algaeCoverage(x, z) > 0.5 && R() < 0.7) continue;
      const yaw = tangent(x, z) + rnd(-0.35, 0.35), k = R(), dep = Math.min(1, -y / 1.6);
      const tint = [rnd(0.8, 1.1), rnd(0.85, 1.1), rnd(0.75, 1.0)];
      if (md > 0.55) { if (k < 0.5) emit('long', x, y - 0.03, z, yaw, rnd(1.0, 1.6), rnd(0.8, 1.3) * dep, tint); else if (k < 0.85) emit('mid', x, y - 0.03, z, yaw, rnd(1.0, 1.6), rnd(0.8, 1.2) * dep, tint); }
      else if (md > 0.12) { if (k < md) emit('mid', x, y - 0.03, z, yaw, rnd(1.0, 1.5), rnd(0.8, 1.2) * dep, tint); else if (k < md * 1.8) emit('small', x, y - 0.03, z, yaw, rnd(1.0, 1.6), 1, tint); }
      else if (k < 0.45) emit('small', x, y - 0.03, z, yaw, rnd(0.9, 1.7), 1, tint);          // lone rosettes on the open sand
    }
    return { sets: pack(), calls };
  },
};
const transfers = (r) => (r instanceof Uint8ClampedArray ? [r.buffer] : Object.values(r.sets || r).filter((v) => v instanceof Float64Array).map((v) => v.buffer));

/** start every job in its own worker. -> { map, cover, eel }: promises of the results */
export function startJobs() {
  const jobs = {};
  for (const name of Object.keys(JOBS)) jobs[name] = new Promise((resolve) => {
    const local = (why) => { console.warn('[scatter] ' + name + ' on the main thread: ' + why); resolve(JOBS[name]()); };
    try {
      const w = new Worker(new URL('./scatter.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { w.terminate(); if (e.data.error) local(e.data.error); else resolve(e.data.result); };
      w.onerror = (e) => { w.terminate(); local(e.message || 'worker failed'); };
      w.postMessage({ job: name });
    } catch (e) { local(e.message); }
  });
  return jobs;
}
export const runInWorker = (name) => { const r = JOBS[name](); return { result: r, transfer: transfers(r) }; };
