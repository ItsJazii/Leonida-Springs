// Things that ride the current: fallen leaves drifting down the run. They are moved by the same flow field that drives the water shader,
// so you can read the direction and speed of the water from them.
import * as THREE from 'three';
import { rng } from './layout.js';

export async function install(G) {
  const N = 560, R = rng(99), rnd = (a, b) => a + (b - a) * R(), flowAt = G.water.flowAt;
  const geo = new THREE.CircleGeometry(0.5, 7); geo.scale(1, 0.46, 1); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 0.7 });
  const mesh = new THREE.InstancedMesh(geo, mat, N); mesh.frustumCulled = false; mesh.name = 'drift'; mesh.layers.set(1); G.scene.add(mesh);
  const COLS = [[0.62, 0.47, 0.1], [0.5, 0.33, 0.1], [0.3, 0.19, 0.08], [0.36, 0.42, 0.1], [0.66, 0.56, 0.2], [0.45, 0.2, 0.07]], col = new THREE.Color();
  const leaves = [];
  const spawn = (l, near) => {
    const b = G.boat.pos;
    for (let k = 0; k < 8; k++) {
      const a = rnd(0, 6.283), r = near ? rnd(4, 70) : rnd(45, 72), x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r, f = flowAt(x, z);
      if (f[2] > 0.5) { l.x = x; l.z = z; l.on = true; return; }
    }
    l.on = false;
  };
  for (let i = 0; i < N; i++) {
    const l = { x: 0, z: 0, yaw: rnd(0, 6.283), spin: rnd(-0.35, 0.35), size: rnd(0.07, 0.15), on: false, ph: rnd(0, 6.283) }; leaves.push(l);
    const c = COLS[Math.floor(R() * COLS.length)], k = rnd(0.7, 1.15); mesh.setColorAt(i, col.setRGB(c[0] * k, c[1] * k, c[2] * k));
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(); let first = true, last = new THREE.Vector3(1e9, 0, 0);
  (G.onStep ||= []).push((dt, t) => {
    const b = G.boat.pos, jumped = Math.hypot(b.x - last.x, b.z - last.z) > 30; last.copy(b);
    for (let i = 0; i < N; i++) {
      const l = leaves[i];
      if (first || jumped || !l.on) spawn(l, first || jumped);
      if (l.on) {
        const f = flowAt(l.x, l.z);
        l.x += (f[0] + Math.sin(t * 0.5 + l.ph) * 0.015) * dt; l.z += (f[1] + Math.cos(t * 0.43 + l.ph) * 0.015) * dt; l.yaw += l.spin * dt * (0.4 + Math.hypot(f[0], f[1]) * 2);
        if (f[2] < 0.18 || (l.x - b.x) ** 2 + (l.z - b.z) ** 2 > 76 * 76) l.on = false;
      }
      q.setFromAxisAngle(up, l.yaw); const sc = l.on ? l.size : 0;
      m4.compose(p.set(l.x, 0.006 + Math.sin(t * 1.7 + l.ph) * 0.002, l.z), q, s.set(sc, 1, sc)); mesh.setMatrixAt(i, m4);
    }
    first = false; mesh.instanceMatrix.needsUpdate = true;
  });
  console.log('[drift] leaves', N);
}
