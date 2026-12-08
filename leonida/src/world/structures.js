// Landmarks (Tripo GLBs) + park dressing: stilts, docks, pier, boardwalk, umbrellas, covered docks, rocks, heron.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLACES, terrainHeight, waterSDF, rng, SOLIDS, preT, shore, hutSpots } from './layout.js';
import { loadTex } from './terrain.js';
import { Timber, WOOD, PALE, DARK } from './timber.js';
import { loadProp } from './props.js';
import { glb } from './preload.js';

export async function install(G) {
  const L = new GLTFLoader(), root = new THREE.Group(); root.name = 'structures'; G.scene.add(root);
  const [cabin, tower, gazebo, heron, rock] = await Promise.all(['lakeside-cabin', 'gondola-tower', 'boardwalk-gazebo', 'great-blue-heron', 'limestone-rock'].map((n) => glb(`/models/${n}.glb`)));
  const prep = (obj, axis, size, tint) => {
    const s = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    obj.scale.multiplyScalar(size / s[axis]); obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj), c = b.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -b.min.y, -c.z);
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (tint) o.material.color.multiply(tint); o.material.metalness = 0; } });
    const h = new THREE.Group(); h.add(obj); return h;
  };
  const kit = new Timber(11);
  const [pShelter, pHut, pPier] = await Promise.all(['dock-shelter', 'lakeside-hut', 'pier-segment'].map(loadProp));      // Tripo models
  G.spots ||= {};
  const pale = new THREE.MeshStandardMaterial({ color: 0xc9c4b8, roughness: 0.6, metalness: 0.3 });
  const deckBox = (w, h, d, x, y, z, ry = 0, color = WOOD) => { const thin = Math.min(w, d) < 0.3; kit.box(w, h, d, Timber.at(x, y, z, ry), thin ? (w >= d ? 'x' : 'z') : (w >= d ? 'z' : 'x'), color); };
  // --- pavilions on stilts along the lagoon's east shore, each with a dock apron and two finger piers reaching out over the water ---
  cabin.scene.rotation.y = Math.PI / 2;
  const cab = prep(cabin.scene, 'x', 19, new THREE.Color(0.82, 0.66, 0.62));      // (weathered brown; the raw texture is a strong orange)
  PLACES.pavilions.forEach((p, i) => {
    const c = i === 0 ? cab : cab.clone(true); c.position.set(p.x, 0.45, p.z); c.rotation.y = p.yaw; root.add(c);
    const M = Timber.at(p.x, 0, p.z, p.yaw);                                  // local +z = out over the water
    kit.dock({ x: 0, z: 8.5, w: 17, d: 5, y: 0.5, m0: M });
    kit.dock({ x: -6, z: 14.4, w: 1.6, d: 7, y: 0.46, step: 2.2, m0: M }); kit.dock({ x: 5, z: 14.4, w: 1.6, d: 7, y: 0.46, step: 2.2, m0: M });
  });
  // --- park on the lagoon's south shore: timber bulkhead with a cap board, the tower behind it, a landing dock in front, umbrellas on the lawn ---
  const shoreS = (x) => shore(x, 120, 0, 1)[1];                               // first dry z going south from open water
  const wall = []; for (let x = 68; x <= 184; x += 3) wall.push([x, shoreS(x)]);          // (water on the left of the line's direction)
  kit.seawall(wall, 0.52);
  const tw = prep(tower.scene, 'y', 30, new THREE.Color(1.15, 1.15, 1.18)); tw.position.set(PLACES.tower.x, 0.6, PLACES.tower.z); tw.rotation.y = PLACES.tower.yaw; root.add(tw);
  const tz = shoreS(PLACES.tower.x);
  kit.dock({ x: PLACES.tower.x, z: tz - 2.2, w: 10, d: 3.4, y: 0.5 });
  { const pr = pPier.make({ x: 11.5, y: 2.75, z: 2.3 }); pr.position.set(PLACES.tower.x - 3.5, 0.5 - 0.7 * 2.75, tz - 9.2); pr.rotation.y = Math.PI / 2; root.add(pr);      // (its deck is 70% of the way up)
    for (const dz of [-13.5, -10, -6.5]) for (const dx of [-0.95, 0.95]) kit.pile(PLACES.tower.x - 3.5 + dx, tz + dz + 0.8, 0.4, 0.11); }
  const umbrella = (x, z, col) => {
    const y = terrainHeight(x, z), g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6), pale); pole.position.y = 1.2;
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.45, 8, 1, true), new THREE.MeshStandardMaterial({ color: new THREE.Color(col).multiplyScalar(0.62), roughness: 0.9, side: THREE.DoubleSide })); top.position.y = 2.42;
    const table = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 14), pale); table.position.y = 0.74;
    g.add(pole, top, table); g.position.set(x, y, z); g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); root.add(g);
  };
  [-15, -10.5, -6, 6, 10.5, 15].forEach((dx, i) => { const x = PLACES.tower.x + dx; umbrella(x, shoreS(x) + 3 + (i % 2) * 1.6, 0xd0692c); });
  { const c = PLACES.pavilions[0]; [[4, -13], [9, -18], [12, -10]].forEach(([dx, dz]) => { const x = c.x + dx, z = c.z + dz; if (waterSDF(x, z) > 1.5) umbrella(x, z, 0xb5352a); }); }
  // --- gazebo on the headland of the island's south-east corner + a railed boardwalk running back along the bank ---
  const gz = prep(gazebo.scene, 'z', 13, new THREE.Color(1.5, 1.5, 1.52)); gz.position.set(PLACES.gazebo.x, Math.max(terrainHeight(PLACES.gazebo.x, PLACES.gazebo.z), 0.6) + 0.1, PLACES.gazebo.z); gz.rotation.y = PLACES.gazebo.yaw; root.add(gz);
  { const walk = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 9.5)), sl = len / n, ry = Math.atan2(-(z1 - z0), x1 - x0), H = 2.75;
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = Math.max(terrainHeight(x, z), 0.5) + 0.9;      // deck height; the model's deck is 70% of the way up
        const s = pPier.make({ x: sl + 0.15, y: H, z: 2.3 }); s.position.set(x, y - 0.7 * H, z); s.rotation.y = ry; root.add(s); } };
    const g = PLACES.gazebo; walk(g.x - 5.5, g.z - 4, g.x - 17, g.z - 12); walk(g.x - 17, g.z - 12, g.x - 60, g.z + 20); }
  // --- thatched huts on docks along the lagoon's south-east shore, with moored skiffs ---
  const skiff = await glb('/models/boat-hull.glb').then((g) => prep(g.scene, 'x', 5.2)).catch(() => null);
  G.skiff = skiff;
  for (let i = 0; i < 6; i++) {                                  // along the south-east shore, between the cabins and the tower
    const a = (30 + i * 11) * Math.PI / 180, dx = Math.cos(a), dz = Math.sin(a), s0 = shore(112, 92, dx, dz), x = s0[0] - dx * 5, z = s0[1] - dz * 5;
    // the Tripo shelter: its floor is 16% of the way up, 0.5 m above the water; its short legs are carried on timber piles down to the bed
    { const H = 4.4, s = pShelter.make({ x: 5.6, y: H, z: 7.0 }); s.position.set(x, 0.5 - 0.16 * H, z); s.rotation.y = Math.atan2(dx, dz); root.add(s);
      const M = Timber.at(x, 0, z, Math.atan2(dx, dz)); for (const px of [-2.45, 2.45]) for (const pz of [-3.1, 0, 3.1]) kit.pile(px, pz, 0.44, 0.12, M); if (i === 2) G.spots.shelter = { x, z }; }
    SOLIDS.push({ x, z, r: 4.6 });
    if (skiff && i % 2 === 0) { const b = i === 0 ? skiff : skiff.clone(true); b.position.set(x + 4.6, -0.2, z + 3.4); b.rotation.y = Math.PI / 2 + 0.06 * (i - 2); root.add(b); }
  }
  // --- two lakeside huts (Tripo): one in the park left of the tower, one behind the dock shelters ---
  { hutSpots().forEach(([x, z, yaw], i) => { if (waterSDF(x, z) < 3) return; const h = pHut.make({ y: 6.2 }); h.position.set(x, terrainHeight(x, z) - 0.12, z); h.rotation.y = yaw; root.add(h); SOLIDS.push({ x, z, r: 4 }); if (!i) G.spots.hut = { x, z }; }); }
  kit.build(root);
  // --- limestone boulders along the cove's north bank + heron ---
  let rockMesh = null; rock.scene.traverse((o) => { if (o.isMesh && !rockMesh) rockMesh = o; });
  const rg = rockMesh.geometry.clone(); rg.computeBoundingBox(); const rb = rg.boundingBox, rc = rb.getCenter(new THREE.Vector3());
  rg.translate(-rc.x, -rb.min.y, -rc.z); rg.scale(1 / (rb.max.y - rb.min.y), 1 / (rb.max.y - rb.min.y), 1 / (rb.max.y - rb.min.y));
  const rm = rockMesh.material.clone(); rm.color.set(0xcfc6b2); rm.roughness = 0.95; rm.envMapIntensity = 0.6;
  G.rockProto = { geo: rg, mat: rm };
  const R = rng(77), spots = [[PLACES.heronRock.x, PLACES.heronRock.z, 2.1, 3.3], ...[[-36, -8.6, 1.2, 2.2], [-42, -7.4, 1.4, 2.8], [-47.5, -6.6, 1.0, 2.0], [-26, -11.2, 1.0, 1.9], [-53, -5.4, 0.9, 1.7]].map((r) => [...preT(r[0], r[1]), r[2], r[3]])];   // (cove frame -> world)
  for (let i = 0; i < 170; i++) { const vx = -108 + R() * 216, vz = -40 + R() * 80, [x, z] = preT(vx, vz), d = waterSDF(x, z);          // the cove's north bank, the north bank of its mouth, the grassy point
    if (d > -0.8 && d < 1.6 && (vx < -6 ? vz <= 8 : vx < 40 ? vz < 2 : vz < 36)) spots.push([x, z, 0.5 + R() * 0.7, 0.9 + R() * 1.4]); }
  const inst = new THREE.InstancedMesh(rg, rm, spots.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  spots.forEach(([x, z, h, w], i) => { q.setFromEuler(new THREE.Euler(0, R() * 6.28, 0)); m4.compose(new THREE.Vector3(x, Math.min(terrainHeight(x, z), 0.1) - h * 0.35, z), q, new THREE.Vector3(w, h, w * (0.7 + R() * 0.5))); inst.setMatrixAt(i, m4); });
  inst.castShadow = inst.receiveShadow = true; root.add(inst);
  // the heron stands on top of its rock: find the rock's surface under its feet
  inst.updateMatrixWorld(true); inst.computeBoundingSphere();
  const hx = PLACES.heronRock.x + 0.15, hz = PLACES.heronRock.z + 0.1, hit = new THREE.Raycaster(new THREE.Vector3(hx, 6, hz), new THREE.Vector3(0, -1, 0)).intersectObject(inst, false)[0];
  const hr = prep(heron.scene, 'y', 1.15); hr.position.set(hx, (hit ? hit.point.y : 0.5) - 0.03, hz); hr.rotation.y = 2.2; root.add(hr);
  console.log('[structures] heron stands at y', hr.position.y.toFixed(2), hit ? 'on rock' : 'NO ROCK HIT');
  G.heron = hr;
}
