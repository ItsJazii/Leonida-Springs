// Life along the run: people (tourists on the pontoon, on the pavilion bridge, in the park), coots on the flats, egrets on the banks,
// birds in the air, fish breaking the surface; the grey marsh weather beyond the road bridge; the location label above the minimap.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { waterSDF, terrainHeight, marshMask, PLACES, rng, preT } from './layout.js';

export async function install(G) {
  const R = rng(515), rnd = (a, b) => a + (b - a) * R(), scene = G.scene, boat = G.boat, lerp = THREE.MathUtils.lerp;
  const near = (x, z, r) => (x - boat.pos.x) ** 2 + (z - boat.pos.z) ** 2 < r * r;

  // ---- people: the rigged character cloned, re-tinted, each playing the idle clip at its own phase ----
  const people = [], clip = boat.driverClips?.find((c) => c.name === 'idle');
  const person = (parent, x, y, z, yaw, tint, s = 1) => {
    if (!boat.driver || !clip) return;
    const m = SkeletonUtils.clone(boat.driver), h = new THREE.Group();
    m.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.setRGB(tint[0], tint[1], tint[2]); o.frustumCulled = false; o.castShadow = true; } });
    h.add(m); h.position.set(x, y, z); h.rotation.y = yaw; h.scale.set(s * rnd(0.94, 1.06), s, s * rnd(0.94, 1.06)); parent.add(h);
    const mixer = new THREE.AnimationMixer(m), a = mixer.clipAction(clip); a.play(); a.time = rnd(0, clip.duration); mixer.update(0); people.push({ h, mixer, t: 0 });
  };
  const TINTS = [[1.7, 1.25, 1.1], [1.0, 1.25, 1.7], [1.6, 1.55, 1.2], [1.2, 1.6, 1.3], [1.75, 1.4, 1.5], [1.3, 1.3, 1.35]];
  for (const tb of G.tourBoats || []) [[-0.75, -2.6, 1.4], [0.8, -1.3, -1.5], [-0.8, 0.2, 1.7], [0.75, 1.6, -1.6], [-0.7, 2.8, 1.2]].forEach(([x, z, yaw], i) => person(tb, x, 0.62, z, yaw, TINTS[i % 6], rnd(0.9, 1.0)));
  if (G.pavilion) [[-1.5, 2.2, 1.7], [1.2, -2.6, -1.3]].forEach(([dx, dz, yaw], i) => person(scene, G.pavilion.x + dx, G.pavilion.y, G.pavilion.z + dz, yaw, TINTS[(i + 2) % 6], rnd(0.93, 1.02)));
  [[-7, -6, 0.4], [5.5, -4.5, -0.5], [12, -7.5, 0.2]].forEach(([dx, dz, yaw], i) => { const x = PLACES.tower.x + dx; let z = 120; while (waterSDF(x, z) < 2 && z < 240) z += 0.5; z -= dz + 1;
    person(scene, x, terrainHeight(x, z), z, yaw + Math.PI, TINTS[(i + 3) % 6], rnd(0.93, 1.03)); });

  // ---- coots: dark waterbirds paddling about on the flats ----
  const ducks = [], dMat = new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.7 }), bill = new THREE.MeshStandardMaterial({ color: 0xe8e4d6, roughness: 0.5 });
  const body = new THREE.SphereGeometry(1, 12, 8); body.scale(0.1, 0.075, 0.17); const head = new THREE.SphereGeometry(0.043, 10, 8), beak = new THREE.ConeGeometry(0.016, 0.05, 6); beak.rotateX(Math.PI / 2);
  for (const [x, z, n] of [[36, 152, 2], [...preT(-150, -22), 2], [...preT(-174, 6), 1], [-24, 306, 2], [...preT(-70, 12), 1], [-98, 246, 1], [-12, 640, 1]]) for (let i = 0; i < n; i++) {
    const g = new THREE.Group(), b = new THREE.Mesh(body, dMat), h = new THREE.Mesh(head, dMat), k = new THREE.Mesh(beak, bill); b.position.y = 0.035; h.position.set(0, 0.125, 0.12); k.position.set(0, 0.118, 0.175);
    g.add(b, h, k); g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
    ducks.push({ g, x: x + i * 1.2, z: z + i * 0.8, yaw: rnd(0, 6.28), turn: 0, sp: rnd(0.18, 0.32), ph: rnd(0, 6.28), quack: rnd(6, 30) });
  }

  // ---- egrets standing in the shallows (the heron model, pale) ----
  if (G.heron) for (const [x0, z0, dx, dz] of [[-8, 316, 1, 0], [...preT(-150, 18), 0, 1], [...preT(-190, -30), 0, -1], [-150, 262, 0, 1], [-40, 846, 1, 0]]) {      // [start in the water, walking direction to the bank]
    let x = x0, z = z0; for (let k = 0; k < 240 && waterSDF(x, z) < -0.9; k++) { x += dx * 0.25; z += dz * 0.25; }
    const e = G.heron.clone(true); e.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.setRGB(2.5, 2.5, 2.4); } });
    e.position.set(x, terrainHeight(x, z) - 0.02, z); e.rotation.y = rnd(0, 6.28); e.scale.setScalar(0.82); scene.add(e);
  }

  // ---- birds in the air: egrets / ibis flapping across the run, an osprey circling high ----
  const birds = [], white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.8, side: THREE.DoubleSide }), brown = new THREE.MeshStandardMaterial({ color: 0x4a3d30, roughness: 0.8, side: THREE.DoubleSide });
  const wingG = new THREE.BufferGeometry(); wingG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.16, 0, 0, -0.14, 0.62, 0, -0.02, 0.34, 0, 0.2], 3)); wingG.setIndex([0, 1, 2, 0, 2, 3]); wingG.computeVertexNormals();
  const bodyG = new THREE.SphereGeometry(1, 8, 6); bodyG.scale(0.055, 0.05, 0.3);
  for (let i = 0; i < 9; i++) {
    const soar = i === 0, g = new THREE.Group(), mat = soar ? brown : white, l = new THREE.Mesh(wingG, mat), r = new THREE.Mesh(wingG, mat); r.scale.x = -1;
    g.add(new THREE.Mesh(bodyG, mat), l, r); if (soar) g.scale.setScalar(1.7); scene.add(g);
    birds.push({ g, l, r, soar, t: 1e9, dur: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), flap: rnd(3.2, 4.4), ph: rnd(0, 6.28), ang: rnd(0, 6.28) });
  }
  const newLeg = (bd) => { const a0 = rnd(0, 6.283), a1 = a0 + Math.PI + rnd(-0.9, 0.9), r0 = rnd(90, 170), h = rnd(6, 20);
    bd.a.set(boat.pos.x + Math.cos(a0) * r0, h, boat.pos.z + Math.sin(a0) * r0); bd.b.set(boat.pos.x + Math.cos(a1) * r0, h + rnd(-3, 3), boat.pos.z + Math.sin(a1) * r0); bd.dur = bd.a.distanceTo(bd.b) / rnd(8, 11); bd.t = 0; };

  // ---- location label above the minimap, like the reference ----
  const mapEl = document.getElementById('map'); let label = null, zone = '', shown = 0;
  if (mapEl) { label = document.createElement('div'); label.style.cssText = 'position:absolute;left:2px;top:-30px;padding:3px 10px;border-radius:5px;background:rgba(8,22,24,.62);color:#eafffb;font:600 13px Segoe UI,sans-serif;letter-spacing:.3px;opacity:0;transition:opacity .8s;white-space:nowrap'; mapEl.appendChild(label); }

  let w = 0, fishT = rnd(8, 20);
  (G.onStep ||= []).push((dt, t) => {
    for (const p of people) { const wp = p.h.getWorldPosition(new THREE.Vector3()), on = near(wp.x, wp.z, 130); p.h.visible = on; if (on) p.mixer.update(dt); }      // skinned people only exist near the boat
    for (const d of ducks) {
      d.turn += (Math.sin(t * 0.23 + d.ph) * 0.5 - d.turn) * Math.min(1, dt);
      const ax = d.x + Math.sin(d.yaw) * 2.5, az = d.z + Math.cos(d.yaw) * 2.5, flee = near(d.x, d.z, 7) && Math.abs(boat.speed) > 2;
      if (waterSDF(ax, az) > -1.8) d.turn = 0.9; if (flee) { let e = Math.atan2(d.x - boat.pos.x, d.z - boat.pos.z) - d.yaw; d.turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(e), Math.cos(e)) * 2, -2, 2); }
      d.yaw += d.turn * dt; const sp = flee ? 1.6 : d.sp; d.x += Math.sin(d.yaw) * sp * dt; d.z += Math.cos(d.yaw) * sp * dt;
      d.g.position.set(d.x, 0.012 + Math.sin(t * 2.1 + d.ph) * 0.006, d.z); d.g.rotation.set(Math.sin(t * 3 + d.ph) * 0.04, d.yaw, 0);
      d.quack -= dt; if (d.quack < 0) { d.quack = rnd(40, 110); if (near(d.x, d.z, 45)) G.sound?.at('quack', d.x, d.z, 0.5); }
    }
    for (const bd of birds) {
      if (bd.soar) { bd.ang += dt * 0.16; bd.g.position.set(boat.pos.x + Math.cos(bd.ang) * 46, 38 + Math.sin(t * 0.2) * 3, boat.pos.z + Math.sin(bd.ang) * 46); bd.g.rotation.set(0, -bd.ang, -0.25, 'YXZ'); bd.l.rotation.z = 0.08; bd.r.rotation.z = -0.08; continue; }
      bd.t += dt; if (bd.t > bd.dur) newLeg(bd);
      const k = bd.t / bd.dur, f = Math.sin(t * bd.flap * 2 + bd.ph); bd.g.position.lerpVectors(bd.a, bd.b, k); bd.g.position.y += f * 0.05;
      bd.g.rotation.y = Math.atan2(bd.b.x - bd.a.x, bd.b.z - bd.a.z); bd.l.rotation.z = 0.15 + f * 0.6; bd.r.rotation.z = -0.15 - f * 0.6;
    }
    fishT -= dt; if (fishT < 0) { fishT = rnd(35, 80); const a = rnd(0, 6.283), r = rnd(9, 24), x = boat.pos.x + Math.cos(a) * r, z = boat.pos.z + Math.sin(a) * r;
      if (waterSDF(x, z) < -3) { G.water.addRing?.(x, z, 1.3); G.sound?.at('splash', x, z, 0.7); } }
    // beyond the road bridge the sky closes in and the river turns brown: grade, haze and sky follow the boat
    w += (marshMask(boat.pos.x, boat.pos.z) - w) * Math.min(1, dt * 0.7);
    const gr = G.pipe.grade, lk = G.look; gr.sat = lk.sat * lerp(1, 0.87, w); gr.exposure = lk.exposure * lerp(1, 0.93, w); gr.contrast = lk.contrast; gr.bloom = lk.bloom; gr.warm = (lk.warm || 0) * lerp(1, 0.3, w); gr.hides = lk.hides || 0; gr.lift.set(lk.lift[0], lk.lift[1], lk.lift[2]);
    gr.tint.set(lerp(lk.tint[0], 1.03, w), lk.tint[1], lerp(lk.tint[2], 0.94, w));
    scene.fog.density = lk.fog * lerp(1, 1.2, w); G.water.setFog(scene.fog.color, scene.fog.density); const su = G.sky.dome?.material.uniforms; if (su) { su.uGain.value = lk.skyGain * lerp(1, 0.86, w); su.uCast.value = w; }
    G.sky.sun.intensity = G.sky.sunE * lerp(1, 0.4, w);
    if (label) { const z = w > 0.5 ? 'Emerald River' : 'Emerald Springs'; if (z !== zone) { zone = z; label.textContent = z; shown = 6; } shown -= dt; label.style.opacity = shown > 0 && G.state.started ? 1 : 0; }
  });
  console.log('[life] people', people.length, 'coots', ducks.length, 'birds', birds.length);
}
