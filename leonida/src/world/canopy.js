// Sky visibility under the trees. The image-based sky light knows nothing about the canopy, so without this the ground, trunks, boat and
// lower leaves under a closed crown are filled with as much sky as open water, and the forest looks flat. A top-down map of crown cover
// (built once from every placed tree) scales the ambient light of every standard material: dark, deep shade under the oaks, full fill in the open.
import * as THREE from 'three';
import { WORLD } from './layout.js';

const black = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); black.needsUpdate = true;
export const CANOPY = {
  tex: { value: black },
  rect: { value: new THREE.Vector4(WORLD.minX, WORLD.minZ, WORLD.maxX - WORLD.minX, WORLD.maxZ - WORLD.minZ) },
  // [share of the sky's diffuse light left under a closed canopy, share of its reflections, height where the crown starts to open (m), height that sees the whole sky (m)]
  k: { value: new THREE.Vector4(0.5, 0.5, 3.0, 16.0) },
};

/** placed: [{ x, z, h, r }] as collected by vegetation.js */
export function buildCanopy(placed) {
  const cell = 2, r = CANOPY.rect.value, W = Math.ceil(r.z / cell), H = Math.ceil(r.w / cell), a = new Float32Array(W * H);
  for (const t of placed) {
    if (t.h < 5) continue;
    const rad = Math.max(t.r * 1.15, 3), n = Math.ceil((rad * 1.6) / cell), ci = Math.floor((t.x - r.x) / cell), cj = Math.floor((t.z - r.y) / cell);
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const dx = r.x + (i + 0.5) * cell - t.x, dz = r.y + (j + 0.5) * cell - t.z; a[j * W + i] += Math.exp(-(dx * dx + dz * dz) / (rad * rad * 0.62)) * 0.95;
    }
  }
  const px = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) px[i] = Math.min(1, a[i]) * 255;
  const tex = new THREE.DataTexture(px, W, H, THREE.RedFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  CANOPY.tex.value = tex; CANOPY.data = px; CANOPY.size = [W, H, cell];
  return tex;
}
/** crown cover 0..1 at a world point (CPU side) */
export function canopyAt(x, z) {
  if (!CANOPY.data) return 0; const [W, H, cell] = CANOPY.size, r = CANOPY.rect.value, i = Math.floor((x - r.x) / cell), j = Math.floor((z - r.y) / cell);
  return i < 0 || j < 0 || i >= W || j >= H ? 0 : CANOPY.data[j * W + i] / 255;
}

export function patchCanopy(sh) {
  if (sh.fragmentShader.includes('tCanopy') || !sh.fragmentShader.includes('#include <lights_fragment_end>')) return;
  Object.assign(sh.uniforms, { tCanopy: CANOPY.tex, uCanopyRect: CANOPY.rect, uCanopyK: CANOPY.k });
  sh.fragmentShader = 'uniform sampler2D tCanopy; uniform vec4 uCanopyRect, uCanopyK;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
    { vec3 cwp = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;                               // world position of this fragment
      float cover = texture2D(tCanopy, (cwp.xz - uCanopyRect.xy) / uCanopyRect.zw).r * (1.0 - smoothstep(uCanopyK.z, uCanopyK.w, cwp.y));
      reflectedLight.indirectDiffuse *= mix(1.0, uCanopyK.x, cover); reflectedLight.indirectSpecular *= mix(1.0, uCanopyK.y, cover); }`);
}
/** make a standard material obey the canopy map (keeps whatever onBeforeCompile hook it already has) */
export function withCanopy(m) {
  if (!m || !m.isMeshStandardMaterial || m.userData.canopy) return m;
  m.userData.canopy = true;
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); patchCanopy(sh); };
  m.customProgramCacheKey = () => key + '|canopy';
  m.needsUpdate = true;
  return m;
}
export function sweepCanopy(root) {
  let n = 0;
  root.traverse((o) => { if (!o.material) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial && !m.userData.canopy) { withCanopy(m); n++; } });
  return n;
}
