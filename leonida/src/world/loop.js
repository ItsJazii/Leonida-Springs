// Set pieces along the loop, placed in the order the long reference shows them (artifacts/reference3-log.md):
// trestle bridge with the pavilion (drive under it) -> covered dock -> ... -> arched footbridge -> [cove, lagoon] -> pine island -> stilt gazebo among cypress
// -> ruined boathouse -> limestone ledges -> concrete road bridge -> power line over the marsh river. Plus the pontoon tour boat working the run.
import * as THREE from 'three';
import { REF_RUN } from '../game/refrun.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { waterSDF, terrainHeight, ROUTE_PTS, SOLIDS, CEILINGS, ISLES, BRIDGE, RUN_ROT_Y, PRE_ROT_Y, runT, preT, rng, PLACES, ROUTE_LEN } from './layout.js';
import { Timber, WOOD, PALE, DARK } from './timber.js';
import { loadProp } from './props.js';
import { glb } from './preload.js';

export async function install(G) {
  const root = new THREE.Group(); root.name = 'loop'; G.scene.add(root);
  const [pBridge, pDock, pBoathouse] = await Promise.all(['road-bridge', 'covered-dock', 'stilt-boathouse'].map(loadProp));      // Tripo models
  G.spots ||= {};                                         // where the set pieces stand (capture tools look here)
  const R = rng(9917), rnd = (a, b) => a + (b - a) * R(), kit = new Timber(23), at = Timber.at, I = new THREE.Matrix4();
  const roofM = new THREE.MeshStandardMaterial({ color: 0x2b3439, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.8 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0xa5a39a, roughness: 0.95 });      // real concrete: albedo about 0.35-0.4
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; root.add(m); return m; };
  const banksZ = (x, zc) => { let a = zc, b = zc; while (waterSDF(x, a) < 1.2 && a > zc - 70) a -= 0.5; while (waterSDF(x, b) < 1.2 && b < zc + 70) b += 0.5; return [a, b]; };
  const banksX = (z, xc) => { let a = xc, b = xc; while (waterSDF(a, z) < 1.2 && a > xc - 70) a -= 0.5; while (waterSDF(b, z) < 1.2 && b < xc + 70) b += 0.5; return [a, b]; };
  const pyramid = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true); pyramid.rotateY(Math.PI / 4);                  // unit square base
  const seam = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#d9dcde'; g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${i % 2 ? 255 : 30},${i % 2 ? 255 : 36},${i % 2 ? 255 : 44},0.06)`; g.fillRect(0, Math.random() * 64, 64, 1 + Math.random() * 6); }
    g.fillStyle = '#5a6066'; g.fillRect(0, 0, 3, 64); g.fillStyle = '#f4f6f7'; g.fillRect(3, 0, 2, 64);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
  const metalM = new THREE.MeshStandardMaterial({ color: 0x4a5057, map: seam, roughness: 0.55, metalness: 0.3, envMapIntensity: 0.7 });
  const ceilM = new THREE.MeshStandardMaterial({ color: 0x3a2e24, roughness: 0.95, side: THREE.BackSide, envMapIntensity: 0.3 });
  /** hip roof: eave rectangle l (along z) x w (along x) at height y, rising `h` to a top rectangle tl x tw (tw = 0 -> a ridge of length tl) */
  const hipGeo = (l, w, tl, tw, h) => {
    const e = [[-w / 2, 0, -l / 2], [w / 2, 0, -l / 2], [w / 2, 0, l / 2], [-w / 2, 0, l / 2]], t = [[-tw / 2, h, -tl / 2], [tw / 2, h, -tl / 2], [tw / 2, h, tl / 2], [-tw / 2, h, tl / 2]], pos = [], uv = [];
    for (let i = 0; i < 4; i++) { const a = e[i], b = e[(i + 1) % 4], c = t[(i + 1) % 4], d = t[i], el = i % 2 ? l : w, tp = i % 2 ? tl : tw, sl = Math.hypot(h, ((i % 2 ? w - tw : l - tl)) / 2), k = 1 / 0.46;
      const ua = [0, 0], ub = [el * k, 0], uc = [(el + tp) / 2 * k, sl * 0.25], ud = [(el - tp) / 2 * k, sl * 0.25];
      pos.push(...a, ...c, ...b); uv.push(...ua, ...uc, ...ub); if (tp > 1e-3) { pos.push(...a, ...d, ...c); uv.push(...ua, ...ud, ...uc); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g; };
  const hipRoof = (x, y, z, l, w, tl, tw, h, ry = 0) => { const g = hipGeo(l, w, tl, tw, h); add(g, metalM, x, y, z, ry); const c = add(g, ceilM, x, y - 0.04, z, ry); c.castShadow = false; };
  /** small pyramid roof used by the older set pieces */
  const pyrRoof = (x, y, z, w, d) => {
    const lo = add(pyramid, roofM, x, y + 0.75, z); lo.scale.set(w, 1.5, d); lo.material.side = THREE.DoubleSide;
    const up = add(pyramid, roofM, x, y + 1.95, z); up.scale.set(w * 0.46, 1.15, d * 0.46);
    kit.box(w * 0.4, 0.5, d * 0.4, at(x, y + 1.25, z), 'x', DARK);
  };
  const solid = (x, z, r) => SOLIDS.push({ x, z, r });

  // --- 2. the pavilion bridge: a railed boardwalk on braced timber trestles crosses the oak run; a big two-tier hip-roofed pavilion stands on it over the
  //        middle of the channel and the boat passes underneath between two pile rows (reference 20-34 s). Built in the run's own frame, placed with runT. ---
  { const RT = new THREE.Matrix4().makeRotationY(RUN_ROT_Y).setPosition(BRIDGE.x, 0, BRIDGE.z), L = (x, y, z, ry = 0) => RT.clone().multiply(at(x - 176, y, z - 84, ry));
    const sdf = (x, z) => waterSDF(...runT(x, z)), gnd = (x, z) => terrainHeight(...runT(x, z)), pile = (x, z, top, r) => kit.pile(x - 176, z - 84, top, r, RT);
    const rail = (xa, za_, xb, zb_, yy) => kit.rail(xa - 176, za_ - 84, xb - 176, zb_ - 84, yy, RT), solidR = (x, z, r) => { const q = runT(x, z); solid(q[0], q[1], r); };
    const x = 176, zc = 84.2, y = 3.0, bw = 3.2, PL = 14, PD = 9; let za = zc, zb = zc; while (sdf(x, za) < 1.2 && za > zc - 70) za -= 0.5; while (sdf(x, zb) < 1.2 && zb < zc + 70) zb += 0.5;
    const z0 = za - 15, z1 = zb + 15;
    const brace = (xa, ya, xb, yb, z) => { const len = Math.hypot(xb - xa, yb - ya); kit.box(len, 0.15, 0.06, RT.clone().multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(yb - ya, xb - xa)).setPosition((xa + xb) / 2 - 176, (ya + yb) / 2, z - 84)), 'x', DARK); };
    // boardwalk: deck boards, three stringers, rails on both sides (interrupted by the pavilion)
    for (const [a, b] of [[z0, zc - PL / 2], [zc + PL / 2, z1]]) { const m = (a + b) / 2, len = b - a;
      kit.box(bw, 0.07, len, L(x, y, m), 'x'); for (const sd of [-1.3, 0, 1.3]) kit.box(0.16, 0.3, len, L(x + sd, y - 0.19, m), 'z', DARK);
      for (const sd of [-bw / 2 + 0.06, bw / 2 - 0.06]) { rail(x + sd, a, x + sd, b, y); kit.box(0.035, 0.08, len, L(x + sd, y + 0.28, m), 'z', PALE); }
      const n = Math.max(2, Math.round(len / 4.4));
      for (let k = 0; k <= n; k++) { const z = a + (len * k) / n, g = Math.max(gnd(x, z), 0);
        for (const sd of [-1.3, 1.3]) { pile(x + sd, z, y - 0.05, 0.15); if (sdf(x + sd, z) < 0) solidR(x + sd, z, 0.5); }
        kit.box(3.4, 0.24, 0.26, L(x, y - 0.42, z), 'x', DARK);
        if (y - g > 2.2) { brace(x - 1.3, g + 0.35, x + 1.3, y - 0.7, z - 0.09); brace(x + 1.3, g + 0.35, x - 1.3, y - 0.7, z + 0.09); } }
    }
    // pavilion floor on four pile rows; the two middle rows flank the boat passage
    kit.box(PD, 0.07, PL, L(x, y, zc), 'x');
    for (const sx of [-1, 1]) kit.box(0.08, 0.3, PL, L(x + sx * (PD / 2 - 0.04), y - 0.16, zc), 'z', DARK);
    for (const dz of [-6.6, -3.3, 3.3, 6.6]) { const z = zc + dz, xs = [-4.1, -1.4, 1.4, 4.1];
      for (const dx of xs) { pile(x + dx, z, y - 0.05, 0.17); solidR(x + dx, z, 0.5); }
      kit.box(PD + 0.4, 0.3, 0.3, L(x, y - 0.45, z), 'x', DARK);
      for (let k = 0; k < 3; k++) { brace(x + xs[k], 0.35, x + xs[k + 1], y - 0.75, z - 0.1); brace(x + xs[k + 1], 0.35, x + xs[k], y - 0.75, z + 0.1); } }
    for (const dx of [-4.1, -1.4, 1.4, 4.1]) kit.box(0.22, 0.3, PL, L(x + dx, y - 0.2, zc), 'z', DARK);
    // posts, eave beams and rails round the floor (open where the boardwalk comes in)
    const eave = y + 2.4, posts = [];
    for (const sx of [-1, 1]) for (const dz of [-PL / 2 + 0.2, -PL / 4, 0, PL / 4, PL / 2 - 0.2]) posts.push([x + sx * (PD / 2 - 0.2), zc + dz]);
    for (const sz of [-1, 1]) for (const dx of [-1.9, 1.9]) posts.push([x + dx, zc + sz * (PL / 2 - 0.2)]);
    for (const [px, pz] of posts) kit.box(0.26, eave - y, 0.26, L(px, (eave + y) / 2, pz), 'y', DARK);
    for (const sx of [-1, 1]) { kit.box(0.24, 0.34, PL + 0.5, L(x + sx * (PD / 2 - 0.2), eave - 0.17, zc), 'z', DARK); rail(x + sx * (PD / 2 - 0.08), zc - PL / 2, x + sx * (PD / 2 - 0.08), zc + PL / 2, y); }
    for (const sz of [-1, 1]) { kit.box(PD + 0.5, 0.34, 0.24, L(x, eave - 0.17, zc + sz * (PL / 2 - 0.2)), 'x', DARK);
      for (const sx of [-1, 1]) rail(x + sx * (PD / 2 - 0.08), zc + sz * (PL / 2 - 0.08), x + sx * (bw / 2), zc + sz * (PL / 2 - 0.08), y); }
    // two-tier hip roof, standing-seam metal over a dark timber ceiling
    const RL = PL + 3.4, RW = PD + 3.2, TL = 8.6, TW = 4.4, rise = 1.9, cl = 0.6, [wx, wz] = runT(x, zc);
    hipRoof(wx, eave, wz, RL, RW, TL, TW, rise, RUN_ROT_Y);
    kit.box(TW - 0.3, cl, TL - 0.3, L(x, eave + rise + cl / 2, zc), 'y', DARK);
    hipRoof(wx, eave + rise + cl, wz, TL + 2.4, TW + 2.4, TL - TW + 0.4, 0, 1.4, RUN_ROT_Y);
    for (let k = -3; k <= 3; k++) kit.box(RW - 0.6, 0.2, 0.14, L(x, eave + 0.02, zc + k * 2.2), 'x', DARK);          // tie beams under the roof
    const ceil = (xa, xb, za_, zb_, yy) => { const c = runT((xa + xb) / 2, (za_ + zb_) / 2); CEILINGS.push({ cx: c[0], cz: c[1], hx: (xb - xa) / 2, hz: (zb_ - za_) / 2, rot: RUN_ROT_Y, y: yy }); };
    ceil(x - PD / 2, x + PD / 2, zc - PL / 2, zc + PL / 2, y - 0.95); ceil(x - bw / 2, x + bw / 2, z0, z1, y - 0.95);
    G.pavilion = { x: wx, y: y + 0.05, z: wz }; }

  // The dock and the footbridge belong to the stretch before the cove mouth: they are built in that stretch's own frame (v1 coordinates) and placed with PM.
  const PM = (() => { const o = preT(0, 0); return new THREE.Matrix4().makeRotationY(PRE_ROT_Y).setPosition(o[0], 0, o[1]); })(), atP = (x, y, z, ry = 0) => PM.clone().multiply(at(x, y, z, ry));
  const sdfV = (x, z) => waterSDF(...preT(x, z));
  // --- 3. the long covered dock: a low-roofed open boat shed along the right bank where the flats close in, ahead and to the right of a boat coming out
  //        from under the bridge (reference 37-44 s: 54 m away at the right edge of the frame, its far end 82 m away) ---
  { const ux = -0.867, uz = 0.5; let k = 0; while (sdfV(-180 + ux * k, 14 + uz * k) < 1.0 && k < 40) k += 0.5;                 // v1: walk south-west to the bank
    const cx = -180 + ux * (k - 4.4), cz = 14 + uz * (k - 4.4), DY = PRE_ROT_Y + 0.5236;
    const DM = PM.clone().multiply(new THREE.Matrix4().makeRotationY(0.5236).setPosition(cx, 0, cz)), atD = (x, y, z, ry = 0) => DM.clone().multiply(at(x, y, z, ry));   // local z along the bank, -x towards the land
    const dT = (x, z) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(DM); return [v.x, v.z]; };
    const x = 0, z = 0, L = 46, D = 6.4, eave = 3.5, N = 11, wx = (a, b) => [x + b, z - a];                  // a along the dock, b across
    // the Tripo covered dock, three copies end to end so their roofs meet (its roofed part is the middle 59% of its length, centred 7% off the middle)
    { const sz = 2.1, W = 6.9, H = 4.55, Lm = pDock.size.z * sz, Lr = 0.588 * Lm, y0 = 0.6 - 0.24 * H;                  // its deck is 24% of the way up: 0.6 m above the water
      for (let i = -1; i <= 1; i++) { const d = pDock.make({ x: W, y: H, z: Lm }), [px, pz] = dT(x, z + i * Lr - 0.073 * Lm); d.position.set(px, y0 + i * 0.015, pz); d.rotation.y = DY; root.add(d); }
      kit.box(0.08, 2.5, Lr * 3 - 0.6, atD(x - W / 2 + 0.35, 0.6 + 1.25, z), 'y', DARK);                 // boarded back wall towards the land: a dark body under the pale roof, as in the reference
      kit.box(0.07, 1.1, Lr * 3 - 0.6, atD(x + W / 2 - 0.35, 0.24 * H + y0 + 2.05, z), 'y', DARK);          // a board skirt under the front eave
      for (let a = -Lr * 1.5 - 5; a <= Lr * 1.5 + 2.5; a += 3.6) for (const sd of [-1, 1]) kit.pile(x + sd * (W / 2 - 0.5), z + a, 0.5, 0.13, DM);      // piles to the bed: nothing hangs over the water
    }
    for (const dz of [-17, 0, 17]) kit.dock({ x: x - D / 2 - 2.6, z: z + dz, w: 5.2, d: 1.4, y: 0.6, piles: true, pileTop: 0.2, m0: DM });   // gangways to the bank
    const [rx, rz] = dT(x, z); G.spots.dock = { x: rx, z: rz };
    G.dock = { x: rx, z: rz, ends: [dT(0, -L / 2), dT(0, L / 2)], land: dT(-9, 0) };
    if (G.skiff) { const b = G.skiff.clone(true), [sx, sz] = dT(x + 4.6, z + 9); b.position.set(sx, -0.2, sz); b.rotation.y = DY; root.add(b); } }

  // --- 6. long arched wooden footbridge over the algae channel, where it runs into the head of the cove ---
  { const fx = -100; let za = 16, zb = 16; while (sdfV(fx, za) < 1.2 && za > -54) za -= 0.5; while (sdfV(fx, zb) < 1.2 && zb < 86) zb += 0.5;
    const zc = (za + zb) / 2, n = 22, L = zb - za + 4, seg = L / n, RY = PM.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(fx, 0, zc));   // local x runs along the bridge
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, u = -L / 2 + L * t, y = 0.9 + 2.9 * Math.sin(Math.PI * t), ang = Math.atan(2.9 * Math.PI * Math.cos(Math.PI * t) / L);
      const M = RY.clone().multiply(new THREE.Matrix4().makeRotationZ(ang).setPosition(u, y, 0)), len = seg / Math.cos(ang) + 0.04;
      kit.box(len, 0.06, 2.4, M, 'z');
      for (const sd of [-1.12, 1.12]) { kit.box(len, 0.22, 0.12, M.clone().multiply(at(0, -0.14, sd * 0.9)), 'x', DARK); kit.box(len, 0.05, 0.11, M.clone().multiply(at(0, 1.0, sd)), 'x', PALE); kit.box(len, 0.07, 0.03, M.clone().multiply(at(0, 0.55, sd)), 'x', PALE);
        if (i % 2 === 0) kit.box(0.08, 1.0, 0.08, M.clone().multiply(at(0, 0.5, sd)), 'y', PALE); } }
    for (const t of [0.2, 0.8]) { const u = -L / 2 + L * t, y = 0.9 + 2.9 * Math.sin(Math.PI * t);
      for (const sd of [-1.0, 1.0]) { kit.pile(u, sd, y - 0.1, 0.13, RY); const w = new THREE.Vector3(u, 0, sd).applyMatrix4(RY); solid(w.x, w.z, 0.45); }
      kit.box(0.2, 0.2, 2.5, RY.clone().multiply(at(u, y - 0.38, 0)), 'z', DARK); }
    const [bx, bz] = preT(fx, zc); CEILINGS.push({ cx: bx, cz: bz, hx: 1.6, hz: L * 0.3, rot: PRE_ROT_Y, y: 2.7 }); G.footbridge = { x: bx, z: bz }; }

  /** x of the route where it crosses this z (the river runs south below the basin) */
  const routeX = (z) => { let b = ROUTE_PTS[0], bd = 1e9; for (const q of ROUTE_PTS) { const dd = Math.abs(q.z - z); if (dd < bd && q.z > 230) { bd = dd; b = q; } } return b.x; };
  // --- 11. a skiff moored off the pine island ---
  if (G.skiff) { const b = G.skiff.clone(true); b.position.set(ISLES[0][0] + 10.5, -0.2, ISLES[0][1] + 2); b.rotation.y = 0.5; root.add(b); solid(ISLES[0][0] + 10.5, ISLES[0][1] + 2, 2.2); }

  // --- 15. stilt gazebo standing in the water among the mossy cypress, with a walkway to the bank ---
  { const x = PLACES.stilt.x, z = PLACES.stilt.z, y = 2.7, s = 3.6; kit.box(7.6, 0.06, 7.6, at(x, y, z), 'x');
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) { if (!sx && !sz) continue; kit.pile(x + sx * s, z + sz * s, sx && sz ? y + 2.8 : y - 0.05, 0.15); }
    for (const sz of [-1, 1]) for (const dir of [-1, 1]) { kit.box(7.7, 0.12, 0.07, at(x, 1.35, z + sz * s).multiply(new THREE.Matrix4().makeRotationZ(dir * 0.33)), 'x', DARK); kit.box(7.7, 0.12, 0.07, at(x + sz * s, 1.35, z, Math.PI / 2).multiply(new THREE.Matrix4().makeRotationZ(dir * 0.33)), 'x', DARK); }
    kit.rail(x - 3.7, z - 3.7, x + 3.7, z - 3.7, y, I); kit.rail(x - 3.7, z + 3.7, x + 3.7, z + 3.7, y, I); kit.rail(x - 3.7, z - 3.7, x - 3.7, z + 3.7, y, I);
    for (const sz of [-1, 1]) { kit.box(7.9, 0.16, 0.18, at(x, y + 2.75, z + sz * s), 'x', DARK); kit.box(0.18, 0.16, 7.9, at(x + sz * s, y + 2.75, z), 'z', DARK); }
    pyrRoof(x, y + 2.8, z, 9.6, 9.6); solid(x, z, 5.2);
    let xe = x + 4; while (waterSDF(xe, z) < 1.5 && xe < x + 40) xe += 0.5;
    kit.dock({ x: (x + 3.7 + xe + 1.5) / 2, z, w: xe + 1.5 - (x + 3.7), d: 1.7, y, pileTop: 0.15, rail: 'both', step: 3.2 }); }

  // --- 16. ruined stilt boathouse under the trees on the left bank ---
  { const z = PLACES.boathouse.z; let x = routeX(z); while (waterSDF(x, z) < -2.2 && x < 120) x += 0.5; x -= 2.5;
    // the Tripo boathouse: its floor is 34% of the way up; the stilts stand on the bed and a few extra piles carry it where the water is deeper
    const H = 8.4, y0 = Math.max(Math.min(terrainHeight(x, z), -0.4), -1.5) - 0.2, b = pBoathouse.make({ y: H }); b.position.set(x, y0, z); b.rotation.y = -Math.PI / 2; root.add(b);
    for (const dx of [-3.6, 0, 3.6]) for (const dz of [-3.2, 3.2]) kit.pile(x + dx, z + dz, y0 + 0.3 * H, 0.15);
    solid(x, z, 5.6); G.spots.boathouse = { x, z }; }

  // --- 14 / 18. limestone ledges at the waterline ---
  if (G.rockProto) { const spots = [];
    for (const [z0, z1] of PLACES.ledge) for (let z = z0; z <= z1; z += 4.2) { const x = banksX(z, routeX(z))[0] + 1.4; spots.push([x, z]); if (R() < 0.3) spots.push([x + rnd(1.2, 2.4), z + rnd(-1, 1)]); }      // west bank
    const inst = new THREE.InstancedMesh(G.rockProto.geo, G.rockProto.mat, spots.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    spots.forEach(([x, z], i) => { q.setFromEuler(new THREE.Euler(rnd(-0.08, 0.08), rnd(0, 6.28), rnd(-0.08, 0.08))); m4.compose(new THREE.Vector3(x, -0.28, z), q, new THREE.Vector3(rnd(3.4, 5.2), rnd(0.6, 1.0), rnd(2.2, 3.4))); inst.setMatrixAt(i, m4); });
    inst.castShadow = inst.receiveShadow = true; root.add(inst); }

  // --- 19. concrete road bridge across the river (the boat passes between the two middle pier rows) ---
  { const z = PLACES.bridge.z, [xa, xb] = banksX(z, PLACES.bridge.x), xc = PLACES.bridge.x, len = Math.max(xb - xc, xc - xa) * 2 + 46, y = 5.4;
    // Tripo bridge module: a deck with barriers on a row of three round columns. Modules butt end to end across the river; the columns go down through the
    // water into the bed. The boat's line passes through the widest gap (between one module's last column and the next one's first).
    const ML = 30.8, MH = 9.0, MW = 6.6, y0 = -2.35, COLS = [-0.15, 0.13, 0.43], K = Math.ceil((len / 2) / ML);      // feet 2.35 m under the surface -> deck underside 4.6 m above it
    const STEP = ML - 1.2;                                // one end of the module's deck is cut on a slant: each module is pushed 1.2 m into its neighbour, so the deck is continuous
    for (let k = -K; k <= K; k++) { const cx = xc - 0.64 * STEP + k * STEP, odd = Math.abs(k) % 2, m = pBridge.make({ x: ML, y: MH * (1 + odd * 0.004), z: MW * (1 + odd * 0.012) }); m.position.set(cx, y0, z); root.add(m);
      for (const c of COLS) if (waterSDF(cx + c * ML, z) < 0.5) solid(cx + c * ML, z, 1.6); }
    for (const sd of [-1, 1]) add(new THREE.BoxGeometry(7, 7.5, MW + 0.6), concrete, xc - 0.64 * STEP + sd * ((K + 0.5) * STEP + 3.2), 2.6, z);      // abutments, back in the trees
    CEILINGS.push({ cx: xc, cz: z, hx: len / 2, hz: 4.4, rot: 0, y: 3.9 }); G.spots.bridge = { x: xc, z }; }

  // --- 20. power line on timber H-frames crossing the marsh river on a slant ---
  { const frames = [], pole = new THREE.CylinderGeometry(0.13, 0.19, 15, 8), poleM = new THREE.MeshStandardMaterial({ color: 0x4f4335, roughness: 1 });
    const zc = PLACES.power.z, xc = routeX(zc), ang = 0.62, ux = Math.sin(ang), uz = Math.cos(ang), yaw = ang;          // line direction (ux, uz); crossarms square to it
    for (const t0 of [-150, -98, -50, 50, 98, 150]) { let t = t0; for (let k = 0; k < 60 && waterSDF(xc + ux * t, zc + uz * t) < 2.5; k++) t += Math.sign(t0);
      const x = xc + ux * t, z = zc + uz * t, y = Math.max(terrainHeight(x, z), 0.3), g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; root.add(g);
      const part = (geo, px, py, rz = 0) => { const m = new THREE.Mesh(geo, poleM); m.position.set(px, py, 0); m.rotation.z = rz; m.castShadow = true; g.add(m); };
      for (const sd of [-1.7, 1.7]) part(pole, sd, 7.3); part(new THREE.BoxGeometry(5.6, 0.2, 0.2), 0, 13.2); for (const dir of [-1, 1]) part(new THREE.BoxGeometry(4.9, 0.1, 0.1), 0, 9.6, dir * 0.82);
      frames.push([x, y + 13.35, z]); }
    const wire = new THREE.LineBasicMaterial({ color: 0x15171a }), cx = Math.cos(yaw), sx = -Math.sin(yaw);                // crossarm direction in the world
    for (let i = 0; i < frames.length - 1; i++) for (const off of [-2.5, 0, 2.5]) { const a = frames[i], b = frames[i + 1], pts = [];
      for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t + off * cx, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * 1.6, a[2] + (b[2] - a[2]) * t + off * sx)); }
      root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wire)); } }
  kit.build(root, 'timber');

  // --- pontoon tour boats coming up the river the other way (Tripo model, task 8c0cbe81). In the reference one passes close alongside at 244-248 s
  //     and another is met at 292-296 s; G.tourClock (reset when the reference run starts) keeps those meetings on time. ---
  const tours = G.tourBoats = [0, 1].map(() => { const t = new THREE.Group(), m = new THREE.Group(); t.add(m); root.add(t); return t; }); G.tourBoat = tours[0];
  glb('/models/pontoon.glb').then((g) => {
    const m = g.scene; m.rotation.y = Math.PI;                                   // model bow points -z
    let bb = new THREE.Box3().setFromObject(m); m.scale.setScalar(9.5 / (bb.max.z - bb.min.z)); bb = new THREE.Box3().setFromObject(m);
    m.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y - 0.3, -(bb.min.z + bb.max.z) / 2);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material.envMapIntensity = 0.9; } });
    tours[0].children[0].add(m); tours[1].children[0].add(m.clone(true));
  }).catch((e) => console.warn('pontoon model missing', e.message));
  const idx = (z) => { let bi = 0, bd = 1e9; ROUTE_PTS.forEach((q, i) => { const dd = Math.abs(q.z - z); if (dd < bd && q.z > 230) { bd = dd; bi = i; } }); return bi; };
  // [reference second, route index where the reference's boat is at that second]: the pontoon is abeam of the player exactly then
  const nearI = (x, z) => { let bi = 0, bd = 1e12; ROUTE_PTS.forEach((q, i) => { const dd = (q.x - x) ** 2 + (q.z - z) ** 2; if (dd < bd) { bd = dd; bi = i; } }); return bi; };
  const I0 = idx(300), I1 = idx(880), STEP = ROUTE_LEN / (ROUTE_PTS.length - 1), MEET = [247, 293].map((sec) => { const r = REF_RUN.find((q) => q[0] >= sec); return [sec, nearI(r[1], r[2])]; });
  G.tourClock = 0;
  (G.onStep ||= []).push((dt) => { G.tourClock += dt;
    tours.forEach((tour, n) => { const span = I1 - I0; let f = Math.min(I1, Math.max(I0 - 40, MEET[n][1] - (G.tourClock - MEET[n][0]) * 2.6 / STEP)); tour.visible = f > I0 - 39 && f < I1;      // one pass, then out of sight
      const i = Math.floor(f), a = ROUTE_PTS[i], b = ROUTE_PTS[Math.min(i + 1, ROUTE_PTS.length - 1)], k = f - i, nx = b.z - a.z, nz = -(b.x - a.x), nl = Math.hypot(nx, nz) || 1;      // (nx, nz): the player's left
      tour.position.set(a.x + (b.x - a.x) * k + (nx / nl) * 6, 0, a.z + (b.z - a.z) * k + (nz / nl) * 6); tour.rotation.y = Math.atan2(a.x - b.x, a.z - b.z); }); });
  console.log('[loop] set pieces ready');
}
