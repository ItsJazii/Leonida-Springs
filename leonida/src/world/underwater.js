// Life under the clear spring water: eelgrass rosettes and meadows (real blades), scanned rocks / rubble / sunken logs on the bed,
// a herd of manatees that surface to breathe, river turtles, bass, mullet schools and gar.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { waterSDF, terrainHeight, ROUTE_PTS, WORLD, VENTS, rng, fbm, meadow, ventMask, algaeCoverage, preT, farFromWater } from './layout.js';
import { Chunks } from './groundcover.js';
import { zoneOf } from './vegetation.js';

/** a rosette of strap blades: they rise from one root, then lie over and trail down-current (+z of the instance) */
function eelGeometry(seed, { blades = 8, L0 = 0.5, L1 = 1.0, w = 0.045, rise = 0.45 } = {}) {
  const R = rng(seed), P = [], N = [], C = [], T = [], I = [], SEG = 4;
  for (let b = 0; b < blades; b++) {
    const az = R() * 6.283, L = L0 + (L1 - L0) * R(), hr = L * rise * (0.55 + 0.45 * R()), hz = L * (0.55 + 0.35 * R()), sx = Math.sin(az) * L * 0.42, sz = Math.cos(az) * L * 0.2;
    const ww = w * (0.75 + 0.5 * R()), k = 0.75 + 0.5 * R(), brown = R() < 0.12, r0 = 0.05 * Math.sqrt(R()), a0 = R() * 6.283, v0 = P.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, x = Math.cos(a0) * r0 + sx * t, y = hr * (1 - (1 - t) * (1 - t)), z = Math.sin(a0) * r0 + hz * Math.pow(t, 1.5) + sz * t;
      const half = ww * 0.5 * (1 - 0.75 * t * t) + 0.002;
      const tx = sx, tz = hz * 1.5 * Math.sqrt(t + 0.02) + sz, tl = Math.hypot(tx, tz) || 1, px = tz / tl, pz = -tx / tl;      // blade width runs across its heading
      for (const sd of [-1, 1]) {
        P.push(x + px * half * sd, y, z + pz * half * sd); N.push(0, 1, 0); T.push(t);
        let c = [0.022 + 0.075 * t, 0.07 + 0.17 * t, 0.02 + 0.035 * t].map((v) => v * k);
        if (brown) c = [c[0] * 2.0 + 0.02, c[1] * 0.8, c[2] * 0.7];
        C.push(c[0], c[1], c[2]);
      }
      if (s < SEG) { const i = v0 + s * 2; I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('color', f(C, 3)); g.setAttribute('aT', f(T, 1)); g.setIndex(I);
  return g;
}

export async function install(G) {
  const R = rng(4242), rnd = (a, b) => a + (b - a) * R(), timeU = { value: 0 }, scene = G.scene;
  const bed = (x, z) => terrainHeight(x, z);
  const tangent = (x, z) => { let bi = 0, bd = 1e12; for (let i = 0; i < ROUTE_PTS.length; i += 3) { const p = ROUTE_PTS[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    const a = ROUTE_PTS[Math.max(0, bi - 2)], b = ROUTE_PTS[Math.min(ROUTE_PTS.length - 1, bi + 2)]; return Math.atan2(b.x - a.x, b.z - a.z); };

  // ---------------- 1. eelgrass ----------------
  const eelMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, envMapIntensity: 0.2, color: new THREE.Color(0.95, 1.0, 0.72) });
  eelMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'attribute float aT; uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 0.31 + ip.z * 0.23;
      float w1 = sin(uTime * 0.9 + ph + aT * 2.6), w2 = sin(uTime * 0.55 + ph * 1.7 + aT * 1.4);
      transformed.x += w1 * 0.09 * aT * aT; transformed.y += w2 * 0.05 * aT; transformed.z += (w2 * 0.5 + 0.5) * 0.08 * aT;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  eelMat.customProgramCacheKey = () => 'eel-v3';
  const eel = {
    small: new Chunks(scene, eelGeometry(1, { blades: 7, L0: 0.35, L1: 0.7, w: 0.026 }), eelMat, { cell: 44, far: 56, layer: 1 }),
    mid: new Chunks(scene, eelGeometry(2, { blades: 10, L0: 0.6, L1: 1.15, w: 0.03 }), eelMat, { cell: 44, far: 76, layer: 1 }),
    long: new Chunks(scene, eelGeometry(3, { blades: 14, L0: 1.0, L1: 1.9, w: 0.036, rise: 0.32 }), eelMat, { cell: 44, far: 96, layer: 1 }),
  };
  for (let i = 0; i < 640000; i++) {
    const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 10); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z);
    if (d > -1.2) continue;
    const y = bed(x, z); if (y > -0.6) continue;
    const md = meadow(x, z), vm = ventMask(x, z); if (vm > 0.25) continue;
    const zn = zoneOf(x, z); if ((zn === 'cove' || zn === 'forest') && R() < 0.65) continue;          // the cove is algae water, not meadow
    if (algaeCoverage(x, z) > 0.5 && R() < 0.7) continue;
    const yaw = tangent(x, z) + rnd(-0.35, 0.35), k = R(), dep = Math.min(1, -y / 1.6);
    const tint = [rnd(0.8, 1.1), rnd(0.85, 1.1), rnd(0.75, 1.0)];
    if (md > 0.55) { if (k < 0.5) eel.long.add(x, y - 0.03, z, yaw, rnd(1.0, 1.6), rnd(0.8, 1.3) * dep, tint); else if (k < 0.85) eel.mid.add(x, y - 0.03, z, yaw, rnd(1.0, 1.6), rnd(0.8, 1.2) * dep, tint); }
    else if (md > 0.12) { if (k < md) eel.mid.add(x, y - 0.03, z, yaw, rnd(1.0, 1.5), rnd(0.8, 1.2) * dep, tint); else if (k < md * 1.8) eel.small.add(x, y - 0.03, z, yaw, rnd(1.0, 1.6), 1, tint); }
    else if (k < 0.45) eel.small.add(x, y - 0.03, z, yaw, rnd(0.9, 1.7), 1, tint);          // lone rosettes on the open sand
  }
  const eelCount = Object.fromEntries(Object.entries(eel).map(([k, v]) => [k, v.build()]));

  // ---------------- 2. rocks, rubble, sunken wood ----------------
  const loader = new GLTFLoader(), load = (n) => loader.loadAsync(`/models/env/${n}.glb`).catch((e) => { console.warn('missing env model', n, e.message); return null; });
  const [rockSet, logG, branchG, rub2, rub3, turtleG, bassG, manateeG] = await Promise.all([load('rock_moss_set_01'), load('dead_tree_trunk'), load('dry_branches_medium_01'), load('coast_land_rocks_02'), load('coast_land_rocks_03'),
    load('turtle_lo'), load('bass_lo'), load('manatee_lo')]);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3(), eu = new THREE.Euler();
  /** geometry normalised: centred in x/z, sitting on y = 0, longest horizontal size = 1 */
  const norm = (mesh, yup = true) => {
    const g = mesh.geometry.clone(); mesh.updateWorldMatrix(true, false); g.applyMatrix4(mesh.matrixWorld); g.computeBoundingBox();
    const b = g.boundingBox, s = 1 / Math.max(b.max.x - b.min.x, b.max.z - b.min.z), c = b.getCenter(new THREE.Vector3());
    g.translate(-c.x, -b.min.y, -c.z); g.scale(s, s, s); return g;
  };
  const meshesOf = (g) => { const a = []; g?.scene.traverse((o) => { if (o.isMesh) a.push(o); }); return a; };
  const scatter = (mesh, items, { tint = null, cast = false, layer = 1 } = {}) => {
    if (!mesh || !items.length) return;
    const mat = mesh.material.clone(); if (tint) mat.color.setRGB(...tint); mat.envMapIntensity = 0.5;
    const geoN = norm(mesh), bands = new Map();                    // 220 m cells, so only what is near the camera is drawn
    for (const it of items) { const k = Math.floor(it.x / 220) + '|' + Math.floor(it.z / 220); (bands.get(k) || bands.set(k, []).get(k)).push(it); }
    for (const list of bands.values()) { const im = new THREE.InstancedMesh(geoN, mat, list.length);
      list.forEach((it, i) => { q.setFromEuler(eu.set(it.rx || 0, it.yaw, it.rz || 0, 'YXZ')); m4.compose(pos.set(it.x, it.y, it.z), q, scl.set(it.s, it.sy ?? it.s, it.s)); im.setMatrixAt(i, m4); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
      im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = true; im.name = 'bedprop'; im.layers.set(layer); scene.add(im); }
  };
  const rocks = meshesOf(rockSet), rockItems = rocks.map(() => []), bankItems = rocks.map(() => []);
  const addRock = (x, z, s, sink = 0.25) => (waterSDF(x, z) > -1.6 ? bankItems : rockItems)[Math.floor(R() * rocks.length) % Math.max(rocks.length, 1)]?.push({ x, y: bed(x, z) - s * sink, z, s, sy: s * rnd(0.6, 1.0), yaw: rnd(0, 6.283), rx: rnd(-0.2, 0.2), rz: rnd(-0.2, 0.2) });
  for (const v of VENTS) for (let i = 0; i < 26; i++) { const a = rnd(0, 6.283), r = v[2] * rnd(0.35, 1.5); addRock(v[0] + Math.cos(a) * r, v[1] + Math.sin(a) * r, rnd(0.5, 1.9)); }     // limestone rims of the spring vents
  for (let i = 0, n = 0; i < 150000 && n < 900; i++) {                                                // rubble fields + boulders along the banks
    const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 10); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z); if (d > 0.8 || d < -30) continue;
    const f = fbm(x * 0.05 + 20, z * 0.05 - 3, 3); if (d < -2.5 ? f < 0.6 : f < 0.5) continue;
    addRock(x, z, d > -2.5 ? rnd(0.5, 1.6) : rnd(0.25, 0.9), d > -1 ? 0.45 : 0.25); n++;
  }
  rocks.forEach((m, i) => { scatter(m, rockItems[i], { tint: [1.5, 1.5, 1.4] }); scatter(m, bankItems[i], { tint: [1.5, 1.5, 1.4], cast: true, layer: 0 }); });
  for (const [g, n] of [[rub2, 34], [rub3, 34]]) {                                                    // scanned rubble patches, skirt buried in the sand
    const items = []; for (let i = 0; i < 30000 && items.length < n; i++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 20); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z); if (d > -6) continue; if (meadow(x, z) > 0.3 || ventMask(x, z) > 0.1) continue;
      items.push({ x, y: bed(x, z) - 0.16, z, s: rnd(5, 8), sy: rnd(5, 8) * 0.8, yaw: rnd(0, 6.283) }); }
    scatter(meshesOf(g)[0], items, { tint: [1.45, 1.4, 1.25] });
  }
  const logItems = [], brItems = [[], [], []];
  for (let i = 0; i < 90000 && logItems.length < 96; i++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 10); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z); if (d > -0.3 || d < -11) continue;
    logItems.push({ x, y: bed(x, z) + (d > -1.5 ? 0.12 : 0.02), z, s: rnd(2.6, 5.5), yaw: rnd(0, 6.283), rz: d > -1.5 ? rnd(0.05, 0.2) : rnd(-0.04, 0.04) }); }
  scatter(meshesOf(logG)[0], logItems, { tint: [0.9, 0.85, 0.75], cast: true, layer: 0 });
  for (let i = 0; i < 90000 && brItems[0].length + brItems[1].length + brItems[2].length < 190; i++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 10); if (farFromWater(x, z, 2)) continue; const d = waterSDF(x, z); if (d > -0.5 || d < -14) continue;
    brItems[Math.floor(R() * 3)].push({ x, y: bed(x, z) + 0.03, z, s: rnd(1.4, 3.2), yaw: rnd(0, 6.283), rx: rnd(-0.1, 0.1) }); }
  meshesOf(branchG).forEach((m, i) => scatter(m, brItems[i] || [], { tint: [1.0, 0.95, 0.85] }));

  // ---------------- 3. animals ----------------
  const swimPatch = (mat, amp, k, speed, vertical) => {          // travelling wave along the body (model z), strongest at the tail (-z)
    const u = { uT: timeU, uPh: { value: rnd(0, 6.28) } };
    mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u);
      sh.vertexShader = 'uniform float uT, uPh; attribute float aPh;\n' + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = aPh;
        #else
          float ph = uPh;
        #endif
        float wv = sin(position.z * ${k.toFixed(2)} + uT * ${speed.toFixed(2)} + ph) * ${amp.toFixed(3)} * smoothstep(0.25, -0.5, position.z);
        transformed.${vertical ? 'y' : 'x'} += wv;`); };
    mat.customProgramCacheKey = () => `swim-${amp}-${k}-${vertical}`; return u;
  };
  const safe = (x, z, m = 4) => waterSDF(x, z) < -m;
  // --- manatees: herds that mill around the spring vents, rising every minute or so to breathe ---
  const manatees = [];
  const mm = meshesOf(manateeG)[0];
  if (mm) {
    const geo = mm.geometry.clone(); mm.updateWorldMatrix(true, false); geo.applyMatrix4(mm.matrixWorld); geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3()), len = geo.boundingBox.max.z - geo.boundingBox.min.z; geo.translate(-c.x, -c.y, -c.z); geo.scale(1 / len, 1 / len, 1 / len);
    geo.computeBoundingSphere(); geo.boundingSphere.radius *= 1.35;
    const herds = [...[[-170.5, -130, 1], [-160, -12, 5], [-176, -36, 2]].map((h) => [...preT(h[0], h[1]), h[2]]), [104, 74, 3], [-6, 186, 3], [-100, 250, 2], [-30, 338, 2], [-4, 486, 2], [-28, 690, 2]];      // oak run, the flats (as in the reference), lagoon, east flats, basin
    for (const [hx, hz, n] of herds) for (let i = 0; i < n; i++) {
      const mat = mm.material.clone(); mat.envMapIntensity = 0.6; mat.color.setRGB(1.75, 1.65, 1.5);      // pale grey, as they show through the water in the reference swimPatch(mat, 0.055, 5.5, -1.6, true).uPh.value = rnd(0, 6.28);
      const mesh = new THREE.Mesh(geo, mat), size = i === n - 1 && n > 2 ? rnd(1.8, 2.1) : rnd(3.0, 3.6); mesh.scale.setScalar(size); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'manatee';      // (culled by the camera: its bounds below leave room for the swimming motion)
      let x, z; do { x = hx + rnd(-11, 11); z = hz + rnd(-9, 9); } while (!safe(x, z, 3));
      scene.add(mesh);
      manatees.push({ mesh, x, z, hx, hz, yaw: rnd(0, 6.28), turn: 0, sp: rnd(0.22, 0.5), size, breath: rnd(4, 70), rise: 0, y: Math.min(bed(x, z) + 0.21 * size + 0.15, -0.21 * size + 0.04), pitch: 0, rung: false });
    }
  }
  // --- turtles ---
  const turtles = [], tm = meshesOf(turtleG)[0];
  if (tm) {
    const geo = tm.geometry.clone(); tm.updateWorldMatrix(true, false); geo.applyMatrix4(tm.matrixWorld);
    geo.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));     // model stands on its tail: head +y -> +z, shell +x -> +y
    geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(new THREE.Vector3()), len = geo.boundingBox.max.z - geo.boundingBox.min.z; geo.translate(-c.x, -c.y, -c.z); geo.scale(1 / len, 1 / len, 1 / len);
    const mat = tm.material.clone(); mat.envMapIntensity = 0.5; mat.color.setRGB(1.5, 1.5, 1.4);
    for (let i = 0; i < 12000 && turtles.length < 22; i++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 20); if (!safe(x, z, 2.5)) continue;
      const mesh = new THREE.Mesh(geo, mat); mesh.scale.setScalar(rnd(0.34, 0.5)); mesh.castShadow = true; mesh.frustumCulled = false; scene.add(mesh);
      turtles.push({ mesh, x, z, yaw: rnd(0, 6.28), sp: rnd(0.12, 0.3), dep: R() < 0.5 ? -0.16 : bed(x, z) + 0.2, ph: rnd(0, 6.28), turn: 0 }); }
    logItems.slice(0, 10).forEach((l, i) => { if (l.rz < 0.05) return; const mesh = new THREE.Mesh(geo, mat); mesh.scale.setScalar(rnd(0.3, 0.42));                // basking on the half-sunk logs
      mesh.position.set(l.x + Math.sin(l.yaw + 1.57) * l.s * 0.25, l.y + l.s * 0.085 + Math.abs(l.rz) * l.s * 0.25, l.z + Math.cos(l.yaw + 1.57) * l.s * 0.25); mesh.rotation.set(-0.25, rnd(0, 6.28), 0); mesh.castShadow = true; scene.add(mesh); });
  }
  // --- fish: bass near cover, mullet schools on the move, gar hanging under the surface ---
  const fish = []; let fishMesh = null;
  const bm = meshesOf(bassG)[0];
  if (bm) {
    const geo = bm.geometry.clone(); bm.updateWorldMatrix(true, false); geo.applyMatrix4(bm.matrixWorld); geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3()), len = geo.boundingBox.max.z - geo.boundingBox.min.z; geo.translate(-c.x, -c.y, -c.z); geo.scale(1 / len, 1 / len, 1 / len);
    for (let s = 0; s < 12000 && fish.length < 150; s++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 20); if (!safe(x, z, 3)) continue;                          // bass: small loose groups
      const n = 3 + Math.floor(R() * 4), r = rnd(2, 5), dep = Math.max(bed(x, z) + rnd(0.3, 0.7), -1.6), sp = rnd(0.1, 0.25) * (R() < 0.5 ? -1 : 1);
      for (let k = 0; k < n; k++) fish.push({ kind: 0, cx: x, cz: z, r: r + rnd(-1, 1), a: rnd(0, 6.28), sp, dep: dep + rnd(-0.15, 0.15), len: rnd(0.34, 0.52), tint: [1.3, 1.35, 1.2], thin: 1 }); }
    for (let s = 0; s < 26; s++) { const i0 = Math.floor(rnd(20, ROUTE_PTS.length - 20)), side = rnd(-9, 9), sp = rnd(0.5, 1.1) * (R() < 0.5 ? -1 : 1);            // mullet: tight schools following the run
      for (let k = 0; k < 14; k++) fish.push({ kind: 1, i: i0 + rnd(-1.5, 1.5), side: side + rnd(-1.2, 1.2), sp, dep: rnd(-1.1, -0.45), len: rnd(0.2, 0.3), tint: [1.9, 1.95, 2.0], thin: 0.8 }); }
    for (let s = 0; s < 12000 && fish.filter((f) => f.kind === 2).length < 18; s++) { const x = rnd(WORLD.minX + 10, WORLD.maxX - 10), z = rnd(WORLD.minZ + 20, WORLD.maxZ - 20); if (!safe(x, z, 2) || waterSDF(x, z) < -14) continue;      // gar
      fish.push({ kind: 2, cx: x, cz: z, r: rnd(3, 7), a: rnd(0, 6.28), sp: rnd(0.04, 0.09), dep: rnd(-0.4, -0.22), len: rnd(0.75, 1.05), tint: [0.75, 0.8, 0.6], thin: 0.42 }); }
    const mat = bm.material.clone(); mat.envMapIntensity = 0.7; swimPatch(mat, 0.07, 7.0, -9.0, false);
    geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(new Float32Array(fish.map(() => rnd(0, 6.28))), 1));
    fishMesh = new THREE.InstancedMesh(geo, mat, fish.length); fishMesh.frustumCulled = false; fishMesh.castShadow = false; fishMesh.name = 'fish'; fishMesh.layers.set(1); scene.add(fishMesh);      // layer 1: under the surface, never in the reflection pass
    const col = new THREE.Color(), aPh = geo.getAttribute('aPh'); fish.forEach((f, i) => { fishMesh.setColorAt(i, col.setRGB(...f.tint)); f.ph = aPh.array[i]; }); aPh.setUsage(THREE.DynamicDrawUsage); fishMesh.count = 0;
  }

  const NP = ROUTE_PTS.length;
  (G.onStep ||= []).push((dt, t) => {
    timeU.value = t;
    for (const m of manatees) {
      // wander: gentle random turning, pulled back towards the herd and away from the bank
      m.turn += (Math.sin(t * 0.13 + m.breath) * 0.25 - m.turn) * Math.min(1, dt);
      const hx = m.hx - m.x, hz = m.hz - m.z, far = Math.hypot(hx, hz);
      if (far > 13 || !safe(m.x + Math.sin(m.yaw) * 5, m.z + Math.cos(m.yaw) * 5, 3.5)) { let dy = Math.atan2(hx, hz) - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); m.turn = THREE.MathUtils.clamp(dy, -0.5, 0.5); }
      m.yaw += m.turn * dt * 0.6; m.x += Math.sin(m.yaw) * m.sp * dt; m.z += Math.cos(m.yaw) * m.sp * dt;
      m.breath -= dt; if (m.breath < 0) { m.breath = rnd(45, 95); m.rise = 9; m.rung = false; }
      const halfH = 0.21 * m.size, top = -halfH + 0.04;                                             // highest allowed: back just awash
      const boatD = Math.hypot(m.x - G.boat.pos.x, m.z - G.boat.pos.z), scared = boatD < 5.5 && Math.abs(G.boat.speed) > 2.5;
      let target = scared ? bed(m.x, m.z) + halfH + 0.1 : Math.max(bed(m.x, m.z) + halfH + 0.15, -0.34 - halfH);      // loafing just under the surface; dives when the boat runs at it
      if (m.rise > 0) { m.rise -= dt; if (m.rise > 2.5) target = top; if (m.rise < 5.5 && !m.rung) { m.rung = true; G.water.addRing?.(m.x + Math.sin(m.yaw) * m.size * 0.4, m.z + Math.cos(m.yaw) * m.size * 0.4, 1.0); G.sound?.at('breath', m.x, m.z, 0.8); } }
      target = Math.min(target, top);
      const vy = THREE.MathUtils.clamp(target - m.y, -0.35, 0.35); m.y += vy * dt * 1.6; m.pitch += (-vy * 0.9 - m.pitch) * Math.min(1, dt * 1.5);
      m.mesh.position.set(m.x, m.y, m.z); m.mesh.rotation.set(m.pitch, m.yaw, Math.sin(t * 0.4 + m.breath) * 0.05, 'YXZ');
    }
    for (const u of turtles) {
      u.turn += (Math.sin(t * 0.21 + u.ph) * 0.4 - u.turn) * Math.min(1, dt);
      if (!safe(u.x + Math.sin(u.yaw) * 3, u.z + Math.cos(u.yaw) * 3, 2)) u.turn = 0.8;
      u.yaw += u.turn * dt; u.x += Math.sin(u.yaw) * u.sp * dt; u.z += Math.cos(u.yaw) * u.sp * dt;
      const y = Math.max(u.dep, bed(u.x, u.z) + 0.12) + Math.sin(t * 0.8 + u.ph) * 0.03;
      u.mesh.position.set(u.x, y, u.z); u.mesh.rotation.set(Math.sin(t * 1.1 + u.ph) * 0.06, u.yaw, Math.sin(t * 1.7 + u.ph) * 0.1, 'YXZ');
    }
    if (fishMesh) {
      const bx = G.boat.pos.x, bz = G.boat.pos.z, aPh = fishMesh.geometry.getAttribute('aPh'), cArr = fishMesh.instanceColor.array; let n = 0;      // only the fish near the boat are sent to the GPU: they fill the front of the buffers
      for (let i = 0; i < fish.length; i++) { const f = fish[i]; let x, z, yaw;
        // far fish are neither simulated nor drawn (the world is 1.7 km long)
        { const fx = f.kind === 1 ? ROUTE_PTS[Math.floor(f.i)].x : f.cx, fz = f.kind === 1 ? ROUTE_PTS[Math.floor(f.i)].z : f.cz, far = (fx - bx) ** 2 + (fz - bz) ** 2 > 22500;
          if (far) { if (f.kind === 1) f.i = (f.i + f.sp * dt / 1.9 + NP) % (NP - 1); continue; } }
        if (f.kind === 1) { f.i = (f.i + f.sp * dt / 1.9 + NP) % (NP - 1); const k = Math.floor(f.i), a = ROUTE_PTS[k], b = ROUTE_PTS[k + 1], u = f.i - k, tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1;
          const sd = f.side + Math.sin(t * 0.3 + i) * 0.8; x = a.x + tx * u + (-tz / tl) * sd; z = a.z + tz * u + (tx / tl) * sd; yaw = Math.atan2(tx, tz) + (f.sp < 0 ? Math.PI : 0);
          if (waterSDF(x, z) > -1.5) { f.side *= 0.9; } }
        else { f.a += f.sp * dt / Math.max(f.r, 1) * 3; x = f.cx + Math.cos(f.a) * f.r; z = f.cz + Math.sin(f.a) * f.r; yaw = -f.a + (f.sp > 0 ? 0 : Math.PI); }
        const y = Math.max(f.dep, bed(x, z) + 0.15);
        q.setFromAxisAngle(up, yaw); m4.compose(pos.set(x, y, z), q, scl.set(f.len * f.thin, f.len * f.thin, f.len)); fishMesh.setMatrixAt(n, m4);
        aPh.array[n] = f.ph; cArr[n * 3] = f.tint[0]; cArr[n * 3 + 1] = f.tint[1]; cArr[n * 3 + 2] = f.tint[2]; n++; }
      fishMesh.count = n; fishMesh.visible = n > 0; fishMesh.instanceMatrix.needsUpdate = true; aPh.needsUpdate = true; fishMesh.instanceColor.needsUpdate = true;
    }
  });
  let acc = 1; G.onStep.push((dt) => { acc += dt; if (acc > 0.3) { acc = 0; for (const k in eel) eel[k].update(G.boat.pos); } });
  G.underwater = { manatees, turtles, fish };
  console.log('[underwater] eelgrass', JSON.stringify(eelCount), 'rocks', rockItems.reduce((a, b) => a + b.length, 0), 'logs', logItems.length, 'manatees', manatees.length, 'turtles', turtles.length, 'fish', fish.length);
}
