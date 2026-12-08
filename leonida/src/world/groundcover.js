// Ground cover: real grass blades near the camera, plus fern / grass / marsh-grass / pickerelweed / lily-pad cards
// cut from the Blender-rendered atlases. Everything is instanced in world chunks that switch off with distance.
import * as THREE from 'three';
import { waterSDF, terrainHeight, lawnMask, WORLD, rng, fbm, sstep, PLACES, farFromWater, runInv, runZ } from './layout.js';
import { loadTex } from './terrain.js';
import { zoneOf } from './vegetation.js';

export class Chunks {
  constructor(scene, geo, mat, { cell = 40, far = 80, layer = 0, cells = null, receive = true } = {}) {
    Object.assign(this, { scene, geo, mat, cell, far, layer, cells, receive }); this.buckets = new Map(); this.meshes = [];
  }
  add(x, y, z, yaw, sx, sy, tint, c = 0) {
    const k = Math.floor(x / this.cell) + '|' + Math.floor(z / this.cell);
    (this.buckets.get(k) || this.buckets.set(k, []).get(k)).push([x, y, z, yaw, sx, sy, tint[0], tint[1], tint[2], c]);
  }
  build() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    let total = 0;
    for (const items of this.buckets.values()) {
      let geo = this.geo;
      if (this.cells) {                                   // per-instance atlas cell: uv offset + scale
        geo = this.geo.clone(); const a = new Float32Array(items.length * 4), [cols, rows] = this.cells;
        items.forEach((it, i) => { const c = it[9] % (cols * rows); a.set([(c % cols) / cols, Math.floor(c / cols) / rows, 1 / cols, 1 / rows], i * 4); });
        geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(a, 4));
      }
      const mesh = new THREE.InstancedMesh(geo, this.mat, items.length);
      items.forEach((it, i) => { q.setFromAxisAngle(up, it[3]); m4.compose(p.set(it[0], it[1], it[2]), q, s.set(it[4], it[5], it[4])); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col.setRGB(it[6], it[7], it[8])); });
      mesh.computeBoundingSphere(); mesh.receiveShadow = this.receive; mesh.castShadow = false; mesh.layers.set(this.layer); mesh.name = 'cover';
      mesh.userData.c = mesh.boundingSphere.center.clone(); mesh.userData.r = mesh.boundingSphere.radius;
      this.scene.add(mesh); this.meshes.push(mesh); total += items.length;
    }
    this.buckets.clear(); return total;
  }
  update(pos) { for (const m of this.meshes) { const c = m.userData.c; m.visible = Math.hypot(c.x - pos.x, c.z - pos.z) < this.far + m.userData.r; } }
}

/** a clump of real blades */
function tuftGeometry(seed, { blades = 9, h0 = 0.3, h1 = 0.6, w = 0.022, lean = 0.6, spread = 0.07, base = [0.07, 0.13, 0.035], tip = [0.36, 0.46, 0.13] } = {}) {
  const R = rng(seed), P = [], N = [], C = [], T = [], I = [], SEG = 3;
  for (let b = 0; b < blades; b++) {
    const az = R() * 6.283, tilt = lean * (0.25 + 0.75 * R()), h = h0 + (h1 - h0) * R(), ww = w * (0.7 + 0.6 * R()), a0 = R() * 6.283, r0 = spread * Math.sqrt(R());
    const bx = Math.cos(a0) * r0, bz = Math.sin(a0) * r0, dx = Math.cos(az), dz = Math.sin(az), sx = -dz, sz = dx, k = 0.8 + 0.4 * R(), dry = R() < 0.1, v0 = P.length / 3;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, out = Math.sin(tilt) * h * t + h * 0.3 * t * t, y = Math.cos(tilt) * h * t - h * 0.1 * t * t, half = ww * 0.5 * (1 - Math.pow(t, 1.6)) + 0.0015;
      for (const sd of [-1, 1]) {
        P.push(bx + dx * out + sx * half * sd, y, bz + dz * out + sz * half * sd); N.push(dx * 0.35, 0.9, dz * 0.35); T.push(t);
        const c = base.map((v, i) => (v + (tip[i] - v) * t) * k); if (dry) { c[0] = c[0] * 1.5 + 0.1 * t; c[1] = c[1] * 1.05; }
        C.push(c[0], c[1], c[2]);
      }
      if (s < SEG) { const i = v0 + s * 2; I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('color', f(C, 3)); g.setAttribute('aT', f(T, 1)); g.setIndex(I);
  return g;
}

/** crossed upright quads (or one flat quad) with uv 0..1; the atlas cell comes from the per-instance aCell */
function cardGeometry(planes, flat = false) {
  const P = [], N = [], U = [], I = [];
  if (flat) { P.push(-0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); U.push(0, 0, 1, 0, 0, 1, 1, 1); I.push(0, 2, 1, 1, 2, 3); }
  else for (let k = 0; k < planes; k++) {
    const a = (k * Math.PI) / planes, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5, v0 = P.length / 3;
    P.push(-cx, 0, -cz, cx, 0, cz, -cx, 1, -cz, cx, 1, cz); for (let i = 0; i < 4; i++) N.push(0, 1, 0); U.push(0, 0, 1, 0, 0, 1, 1, 1); I.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
  }
  const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('uv', f(U, 2)); g.setIndex(I);
  return g;
}

export async function install(G) {
  const sky = G.sky, timeU = { value: 0 }, R = rng(771), rnd = (a, b) => a + (b - a) * R();
  const atlas = await (await fetch('/tex/veg/atlas.json')).json();
  const sunCol = sky.sunRad;
  const FRAG_LIGHT = /* glsl */ `#include <lights_fragment_end>
      vec3 sunV = normalize((viewMatrix * vec4(uSunDirW, 0.0)).xyz);
      float through = pow(clamp(dot(-normalize(vViewPosition), sunV), 0.0, 1.0), 2.0);
      float sunLit = clamp(dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(diffuseColor.rgb, vec3(0.3333)) * 0.3183 * dot(uSunCol, vec3(0.3333)) * max(dot(normal, sunV), 0.06), 1e-4), 0.0, 1.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.1, 0.6) * uSunCol * (through * 0.3 + 0.05) * sunLit;
      reflectedLight.indirectDiffuse *= 1.0;`;
  const NOFLIP = 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;';

  // ---- materials ----
  const bladeMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, envMapIntensity: 0.45, color: new THREE.Color(0.95, 0.92, 0.56) });
  bladeMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: timeU, uSunCol: { value: sunCol }, uSunDirW: { value: sky.sunDir } });
    sh.vertexShader = 'attribute float aT; uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 0.9 + ip.z * 0.7;
      float gust = sin(uTime * 0.7 + ip.x * 0.05 + ip.z * 0.04) * 0.5 + 0.5;
      transformed.x += (sin(uTime * 2.1 + ph) * 0.05 + gust * 0.09) * aT * aT; transformed.z += cos(uTime * 1.7 + ph * 1.3) * 0.05 * aT * aT;`);
    sh.fragmentShader = 'uniform vec3 uSunCol; uniform vec3 uSunDirW;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', NOFLIP).replace('#include <lights_fragment_end>', FRAG_LIGHT);
  };
  bladeMat.customProgramCacheKey = () => 'blades3';
  const cardMat = (name, { sway = 0.04, alphaTest = 0.36, color = [1.1, 1.0, 0.6], flat = false } = {}) => {
    const map = loadTex(`/tex/veg/a_${name}.png`, { repeat: false });
    const m = new THREE.MeshStandardMaterial({ map, alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, roughness: flat ? 0.35 : 0.75, envMapIntensity: flat ? 0.9 : 0.45, color: new THREE.Color(...color) });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: timeU, uSunCol: { value: sunCol }, uSunDirW: { value: sky.sunDir } });
      sh.vertexShader = 'attribute vec4 aCell; uniform float uTime;\n' + sh.vertexShader
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = aCell.xy + uv * aCell.zw;')
        .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 0.8 + ip.z * 0.6;
          transformed.x += sin(uTime * 1.6 + ph) * ${sway.toFixed(3)} * position.y * position.y; transformed.z += cos(uTime * 1.3 + ph * 1.4) * ${sway.toFixed(3)} * position.y * position.y;`);
      sh.fragmentShader = 'uniform vec3 uSunCol; uniform vec3 uSunDirW;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', NOFLIP).replace('#include <lights_fragment_end>', FRAG_LIGHT);
    };
    m.customProgramCacheKey = () => 'cover2-' + name;
    return m;
  };
  const A = (n) => [atlas[n].cols, atlas[n].rows];
  const S = {
    wild: new Chunks(G.scene, tuftGeometry(1, { blades: 11, h0: 0.28, h1: 0.62, w: 0.024, lean: 0.65 }), bladeMat, { cell: 40, far: 78 }),
    tall: new Chunks(G.scene, tuftGeometry(2, { blades: 14, h0: 0.4, h1: 0.8, w: 0.022, lean: 0.45, spread: 0.12, tip: [0.44, 0.5, 0.17] }), bladeMat, { cell: 40, far: 90 }),
    lawn: new Chunks(G.scene, tuftGeometry(3, { blades: 9, h0: 0.07, h1: 0.16, w: 0.02, lean: 0.8, spread: 0.12, base: [0.09, 0.17, 0.04], tip: [0.3, 0.44, 0.12] }), bladeMat, { cell: 40, far: 55 }),
    grass: new Chunks(G.scene, cardGeometry(2), cardMat('grass', { sway: 0.05 }), { cell: 64, far: 150, cells: A('grass') }),
    marsh: new Chunks(G.scene, cardGeometry(2), cardMat('marsh', { sway: 0.07, color: [1.3, 1.14, 0.7] }), { cell: 64, far: 190, cells: A('marsh') }),
    fern: new Chunks(G.scene, cardGeometry(3), cardMat('fern', { sway: 0.03 }), { cell: 64, far: 120, cells: A('fern') }),
    pickerel: new Chunks(G.scene, cardGeometry(3), cardMat('pickerel', { sway: 0.04, color: [0.62, 0.68, 0.32] }), { cell: 64, far: 170, cells: A('pickerel') }),
    lily: new Chunks(G.scene, cardGeometry(1, true), cardMat('lilypad', { sway: 0, flat: true, color: [1.0, 1.12, 0.78] }), { cell: 64, far: 170, cells: A('lilypad'), layer: 1 }),
  };
  const gy = (x, z) => terrainHeight(x, z), tint = (v = 1, warm = 0) => { const k = v * rnd(0.8, 1.1), w = warm + rnd(-0.06, 0.1); return [k * (1 + w), k, k * (1 - w)]; };
  const blocked = (x, z) => Math.hypot(x - PLACES.heronRock.x, z - PLACES.heronRock.z) < 2.6 || Math.hypot(x - PLACES.gazebo.x, z - PLACES.gazebo.z) < 6 || Math.hypot(x - PLACES.tower.x, z - PLACES.tower.z) < 7 || PLACES.pavilions.some((c) => Math.abs(x - c.x + 2) < 9 && Math.abs(z - c.z) < 10);

  // ---- land: banks, forest floor, lawns ----
  for (let i = 0; i < 1630000; i++) {
    const x = rnd(WORLD.minX + 4, WORLD.maxX - 4), z = rnd(WORLD.minZ + 4, WORLD.maxZ - 4); if (farFromWater(x, z, 42)) continue; const d = waterSDF(x, z);
    if (d < 0.15 || d > 42 || blocked(x, z)) continue;
    const lawn = lawnMask(x, z), zn = zoneOf(x, z), n1 = fbm(x * 0.09 + 5, z * 0.09 - 7, 3), n2 = fbm(x * 0.31, z * 0.31 + 9, 2), y = gy(x, z), yaw = rnd(0, 6.283);
    if (lawn > 0.3) { if (R() < 0.3) S.lawn.add(x, y, z, yaw, rnd(0.9, 1.5), rnd(0.8, 1.3), tint(1, 0.05)); continue; }
    const bank = zn === 'marsh' ? 1 - sstep(22, 40, d) : 1 - sstep(9, 20, d), dens = bank * (0.45 + 0.75 * n1) + (1 - bank) * 0.1 * (0.3 + n1);
    if (R() > dens) continue;
    const k = R(), marshy = zn === 'marsh' ? 0.7 : zn === 'pines' ? 0.4 : zn === 'swamp' ? 0.06 : 0.08, shade = zn === 'swamp' || zn === 'forest' ? 0.45 : 0.2;
    if (d < 2.6 && k < marshy) S.marsh.add(x, y - 0.04, z, yaw, rnd(0.9, 1.4), rnd(0.9, 1.5), tint(1, 0.08), Math.floor(R() * 4));
    else if (k < marshy + 0.3) S.wild.add(x, y - 0.02, z, yaw, rnd(0.9, 1.5), rnd(0.7, 1.4), tint(1, n2 > 0.55 ? 0.14 : 0.02));
    else if (k < marshy + 0.42) S.tall.add(x, y - 0.03, z, yaw, rnd(0.8, 1.3), rnd(0.7, 1.2), tint(1, 0.1));
    else if (k < marshy + 0.42 + shade) S.fern.add(x, y - 0.04, z, yaw, rnd(0.75, 1.25), rnd(0.6, 1.0), tint(1, 0), Math.floor(R() * 4));
    else S.grass.add(x, y - 0.03, z, yaw, rnd(0.8, 1.3), rnd(0.6, 1.05), tint(1, 0.06), Math.floor(R() * 4));
  }
  // ---- water margin: pickerelweed belts standing in the shallows, lily pads floating in front of them ----
  for (let i = 0; i < 816000; i++) {
    const x = rnd(WORLD.minX + 4, WORLD.maxX - 4), z = rnd(WORLD.minZ + 4, WORLD.maxZ - 4); if (farFromWater(x, z, 1)) continue; const d = waterSDF(x, z);
    if (d > 0.5 || d < -9 || blocked(x, z)) continue;
    const belt = fbm(x * 0.06 + 13, z * 0.06 + 2, 3), pads = fbm(x * 0.05 - 9, z * 0.05 + 21, 3), park = lawnMask(x, z) > 0.1 || (x > 62 && x < 190 && z > 160 && z < 240);
    // the left bank where the run starts: a mat of floating leaves hugging the bank, emergent plants behind it
    { const o = runInv(x, z); if (o[0] > 226 && o[0] < 266 && o[1] > runZ(o[0]) && o[1] < 110) {
        if (d > -1.6 && R() < 0.75) { S.pickerel.add(x, Math.max(gy(x, z), -0.45), z, rnd(0, 6.283), rnd(0.75, 1.15), rnd(0.65, 1.0), tint(rnd(0.7, 1.0), 0.04), Math.floor(R() * 4)); continue; }
        if (d < -0.5 && d > -5.5 && R() < 0.9) { S.lily.add(x, 0.012 + R() * 0.004, z, rnd(0, 6.283), rnd(0.5, 0.95), 1, tint(0.7, 0.03), Math.floor(R() * 4)); continue; } } }
    if (d > -2.2 && belt > (park ? 0.66 : 0.44) && R() < 0.6) S.pickerel.add(x, Math.max(gy(x, z), -0.45), z, rnd(0, 6.283), rnd(0.75, 1.15), rnd(0.65, 1.0), tint(rnd(0.7, 1.0), 0.04), Math.floor(R() * 4));
    else if (d < -0.5 && d > -3.6 && pads > 0.5 && R() < 0.55) S.lily.add(x, 0.012 + R() * 0.004, z, rnd(0, 6.283), rnd(0.5, 0.95), 1, tint(0.7, 0.03), Math.floor(R() * 4));      // small dark pads hugging the bank
  }
  const counts = Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v.build()]));
  let acc = 1;
  (G.onStep ||= []).push((dt, t) => { timeU.value = t; acc += dt; if (acc > 0.3) { acc = 0; for (const k in S) S[k].update(G.boat.pos); } });
  // the planar reflection does not need individual grass blades
  (G.onReflection ||= []).push((on) => { for (const k of ['wild', 'tall', 'lawn', 'grass', 'fern']) for (const m of S[k].meshes) { if (on) { m.userData.v = m.visible; m.visible = false; } else m.visible = m.userData.v; } });
  console.log('[cover]', JSON.stringify(counts));
}
