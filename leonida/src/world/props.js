// Tripo-made structures (road bridge span, covered dock, dock shelter, stilt boathouse, lakeside hut, pier segment): loaded once, fitted to a size in metres,
// placed as copies that share geometry and textures. Originals: ../artifacts/tripo_models/<name>/model.glb, game versions made by ../tools/bl/struct_prep.py.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader(), cache = {};
// albedo gain per model, set so the material has its real-life reflectance and matches the reference's structures in the same light
export const ALBEDO = { 'road-bridge': [2.5, 2.5, 2.42], 'covered-dock': [2.3, 2.3, 2.25], 'dock-shelter': [2.1, 2.2, 2.3], 'stilt-boathouse': [2.3, 2.4, 2.5], 'pier-segment': [2.0, 2.05, 2.1], 'lakeside-hut': [2.0, 2.0, 2.0] };
/** returns { size: Vector3 (model units), make(dims, tint) }. tint multiplies the albedo: Tripo's textures come out much darker than the real material
 *  (concrete 0.11 where real concrete is 0.3-0.45, grey weathered timber 0.06 where it is 0.2-0.3), see ALBEDO.
 *  The model is re-centred: x / z centred, y = 0 at its feet.
 *  make({ x, y, z }) fits it to those metres per axis (axes left out take the mean factor of the given ones) and returns a Group to position and turn. */
export function loadProp(name) {
  return cache[name] ||= loader.loadAsync(`/models/${name}.glb`).then((g) => {
    const obj = g.scene; obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj), size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -b.min.y, -c.z);
    const A = ALBEDO[name]; if (A) obj.traverse((o) => { if (o.isMesh) o.material.color.setRGB(A[0], A[1], A[2]); });
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.material.metalness = 0; } });      // (Tripo marks weathered wood and concrete partly metallic: a metal has no diffuse colour and goes black in the shade)
    const inner = new THREE.Group(); inner.add(obj);
    return { size, make(dims = {}, tint = null) {
      const f = ['x', 'y', 'z'].map((a) => (dims[a] ? dims[a] / size[a] : 0)), given = f.filter((v) => v > 0), mean = given.length ? given.reduce((s, v) => s + v, 0) / given.length : 1;
      const m = inner.clone(true); m.scale.set(f[0] || mean, f[1] || mean, f[2] || mean);
      if (tint) m.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.multiply(tint); } });
      const h = new THREE.Group(); h.add(m); h.userData.scale = m.scale; return h;
    } };
  });
}
