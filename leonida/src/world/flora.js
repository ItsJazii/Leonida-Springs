// Near levels of detail for every plant placed by vegetation.js: real 3D models built in Blender (tools/bl/trees.py).
//   near: full model (limbs, twigs, every leaf card, moss veils)   mid: reduced model   far: impostor billboard
// The three dissolve into each other by distance from the boat (LOD.patch) and share one lighting model and one per-tree tint,
// so a tree keeps its colour while it changes representation.
import * as THREE from 'three';
import { waterSDF } from './layout.js';
import { loadTex } from './terrain.js';
import { META, LOD, FOLIAGE_GLSL } from './vegetation.js';
import { LEAF, BARK, isSmall } from './treegen.js';

const CAP = { tree: [48, 340], small: [150, 760] }, MARGIN = 4, GRID = 48;      // instances per model and level; the cell size of the plant grid (m)
// Light inside a crown, tuned against the reference's foliage tones (tools/foltone.py):
//   leak    = share of the sun that reaches a leaf the shadow map calls shaded (gaps between leaves, light through other leaves)
//   scatter = green light bouncing about inside the crown, as a share of the sun
//   amb     = gain on sky light; glow = strength of back-lit leaves seen against the sun; khaki = [pull of lit leaves to pale khaki, of shade to olive]
export const LOOK = { leak: LOD.fol.leak, scatter: LOD.fol.scatter, amb: LOD.fol.amb, glow: LOD.fol.glow, khaki: LOD.khaki, bark: { value: new THREE.Vector2(0.07, 2.0) } };
export async function install(G) {
  const sky = G.sky, timeU = { value: 0 }, cache = {};
  const sunCol = sky.sunRad;
  const tex = (url, srgb) => { const t = loadTex(url, { srgb, repeat: false }); t.flipY = false; return t; };

  const barkMat = (sp, lod, small) => (cache[`b${sp}${lod}${small}`] ||= (() => {
    const [name, c] = BARK[sp], uFade = LOD.uniform(lod, small);
    const m = new THREE.MeshStandardMaterial({ map: loadTex(`/tex/${name}_diffuse.jpg`), roughness: 0.95, envMapIntensity: 1.2, color: new THREE.Color(c[0], c[1], c[2]) });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uSunCol: { value: sunCol }, uSunDirW: { value: sky.sunDir }, uBarkK: LOOK.bark });
      sh.fragmentShader = 'uniform vec3 uSunCol; uniform vec3 uSunDirW; uniform vec2 uBarkK;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        { vec3 sunV = normalize((viewMatrix * vec4(uSunDirW, 0.0)).xyz); float ndl = max(dot(normal, sunV), 0.0);
          vec3 open = diffuseColor.rgb * 0.3183 * uSunCol * (ndl * 0.75 + 0.25);                       // what the sun would give with no crown above
          float lit = clamp(dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(diffuseColor.rgb * 0.3183 * uSunCol * max(ndl, 0.05), vec3(0.3333)), 1e-4), 0.0, 1.0);
          reflectedLight.directDiffuse += open * (1.0 - lit) * uBarkK.x * vec3(0.95, 1.0, 0.7);        // dappled light under the crown: limbs in shade are dark brown, never black
          reflectedLight.indirectDiffuse *= uBarkK.y; }`);
      LOD.patch(sh, uFade, 'instanceMatrix[3].xz');
    };
    m.customProgramCacheKey = () => 'bark5';
    return m;
  })());
  const cardMat = (name, lod, small) => (cache[`c${name}${lod}${small}`] ||= (() => {
    const { sway = 0.05, alphaTest = 0.38, color = [1.5, 1.5, 1.2], trans = 0.75, detail = 0.6 } = LEAF[name], uFade = LOD.uniform(lod, small);
    const map = tex(`/tex/veg/a_${name}.png`, true), nrm = tex(`/tex/veg/a_${name}_n.png`, false);
    const m = new THREE.MeshStandardMaterial({ map, alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.72, envMapIntensity: 0.5, color: new THREE.Color(...color) });
    const vert = (sh) => {
      sh.uniforms.uTime = timeU;
      sh.vertexShader = `attribute vec2 uv1; uniform float uTime;
` + sh.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = ip.x * 0.37 + ip.z * 0.29 + position.x * 0.5 + position.z * 0.4;
        vec3 wob = vec3(sin(uTime * 1.3 + ph), sin(uTime * 2.3 + ph * 1.7) * 0.6, cos(uTime * 1.1 + ph * 1.3));
        transformed += wob * (${sway.toFixed(3)} * uv1.x) + vec3(sin(uTime * 0.6 + ip.x * 0.11), 0.0, cos(uTime * 0.5 + ip.z * 0.13)) * (0.0035 * position.y);`);
      LOD.patch(sh, uFade, 'instanceMatrix[3].xz');
    };
    m.onBeforeCompile = (sh) => {
      vert(sh);
      Object.assign(sh.uniforms, { tNrm: { value: nrm }, uSunCol: { value: sunCol }, uSunDirW: { value: sky.sunDir }, uLeak: LOOK.leak, uScat: LOOK.scatter, uAmb: LOOK.amb, uGlow: LOOK.glow, uSheen: LOD.fol.sheen, uImpSelf: LOD.imp.self });
      sh.fragmentShader = `uniform sampler2D tNrm; uniform vec3 uSunCol; uniform vec3 uSunDirW; uniform float uLeak, uScat, uAmb, uGlow, uSheen; uniform vec2 uImpSelf;
` + FOLIAGE_GLSL + sh.fragmentShader
        // the puffy crown normal (same on both faces) plus each leaf's own tilt from the atlas normal map
        .replace('#include <normal_fragment_begin>', /* glsl */ `float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
          vec3 puff = normalize(vNormal); vec3 normal = puff; vec3 nonPerturbedNormal = puff;
          vec3 gN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          vec4 nmap = texture2D(tNrm, vMapUv); vec3 nd = nmap.xyz * 2.0 - 1.0;
          vec3 q0 = dFdx(vViewPosition), q1 = dFdy(vViewPosition); vec2 st0 = dFdx(vMapUv), st1 = dFdy(vMapUv);
          vec3 q1p = cross(q1, gN), q0p = cross(gN, q0);
          vec3 tT = q1p * st0.x + q0p * st1.x, tB = q1p * st0.y + q0p * st1.y;
          float tS = inversesqrt(max(max(dot(tT, tT), dot(tB, tB)), 1e-12));
          vec3 leafN = normalize(tT * tS * nd.x - tB * tS * nd.y + gN * nd.z);        // glTF uvs: v runs down the image
          if (dot(leafN, puff) < 0.0) leafN = -leafN;
          vec3 crownN = normalize(puff + leafN * ${detail.toFixed(2)});
          vec3 sunV0 = normalize((viewMatrix * vec4(uSunDirW, 0.0)).xyz);
          normal = dot(crownN, sunV0) < 0.0 ? -crownN : crownN;                       // three lights the leaf from the sun's side: its result is only read back for the shadow map`)
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
          { float nds = abs(dot(crownN, sunV0));
            float shadow = nds > 0.02 ? clamp(dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(diffuseColor.rgb * 0.3183 * uSunCol * nds, vec3(0.3333)), 1e-6), 0.0, 1.0) : 1.0;
            shadow = mix(shadow, uImpSelf.x, smoothstep(70.0, 84.0, length(vViewPosition)));      // beyond the shadow map: the impostors' constant
            reflectedLight.directDiffuse = foliageSun(diffuseColor.rgb, crownN, sunV0, normalize(vViewPosition), uSunCol, shadow, 1.0 - nmap.a * 0.5, vec4(uLeak, uGlow * ${trans.toFixed(2)}, uSheen, uScat));
            reflectedLight.indirectDiffuse = foliageSky(reflectedLight.indirectDiffuse, uAmb);
            reflectedLight.directSpecular *= 0.35 * shadow * smoothstep(0.0, 0.5, dot(crownN, sunV0)); reflectedLight.indirectSpecular *= 0.5; }`);
    };
    m.customProgramCacheKey = () => 'flora32-' + name;
    const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide });
    depth.onBeforeCompile = vert; depth.customProgramCacheKey = () => 'floraD3-' + sway;
    return { m, depth };
  })());

  // ---- load both levels of every model that was placed ----
  // ---- both levels of every model that was placed, straight from the generator (treegen.js) ----
  // One instance buffer per model and level, shared by its bark / leaf / moss meshes and rewritten as the camera turns:
  //   [A: in view, and inside the sun's shadow box]  [B: in view only]  [C: out of view, but its shadow can fall into view]
  // The picture passes (main + water reflection) draw A + B; the shadow pass draws all three. A plant that is neither seen nor able to throw a shadow
  // into view is not drawn at all. The picture is the same to the pixel (tools/still.mjs + stilldiff.py); the triangle count is about half.
  const names = Object.keys(G.treeSets || {}), models = {}, buckets = [];
  for (const name of names) {
    const M = G.treeModels[name], sp = M.sp, small = isSmall(name);
    for (const lod of [0, 1]) {
      const cap = CAP[small ? 'small' : 'tree'][lod], parts = [], casts = !(small && lod === 1);      // (the reduced under-layer throws no shadows: under the crowns nobody sees them)
      const mat4 = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16), col = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mat4.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage);
      for (const kind of ['bark', 'leaf', 'moss']) {
        const geo = M.lods[lod][kind]; if (!geo) continue;
        let mat, depth = null;
        if (kind === 'bark') mat = barkMat(sp, lod, small); else { const c = cardMat(kind === 'moss' ? 'moss' : M.leafAtlas, lod, small); mat = c.m; depth = c.depth; }
        const mesh = new THREE.InstancedMesh(geo, mat, 1);
        mesh.instanceMatrix = mat4; mesh.instanceColor = col;
        mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = casts; mesh.receiveShadow = true; mesh.name = 'tree3d'; mesh.renderOrder = lod ? -20 : -30;      // near plants first: they hide the ones behind
        if (depth) mesh.customDepthMaterial = depth;
        mesh.userData.all = 0; mesh.userData.view = 0;
        mesh.onBeforeShadow = function () { this.count = this.userData.all; };
        mesh.onAfterShadow = function () { this.count = this.userData.view; };
        G.scene.add(mesh); parts.push(mesh);
      }
      const L = { parts, n: 0, cap, list: [], mat4, col, sig: 0, all: 0, casts };
      (models[name] ||= [])[lod] = L; buckets.push(L);
    }
  }

  // ---- every billboard instance is a candidate; it keeps its place, height and tint in all three representations ----
  const trees = [];
  G.scene.traverse((o) => {
    if (!o.name || !o.name.startsWith('veg-')) return; const name = o.name.slice(4); if (!models[name]) return;
    const a = o.geometry.getAttribute('aBase'), c = o.geometry.getAttribute('aTint'), H = META[name].height, small = isSmall(name), rad = G.treeModels[name].radius;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), z = a.getZ(i), h = a.getW(i), s = h / H;
      let yaw = (Math.abs(Math.sin(x * 12.9898 + z * 78.233)) * 43758.5453) % 6.283;
      if (name === 'oak_c') { const e = 2, gx = waterSDF(x + e, z) - waterSDF(x - e, z), gz = waterSDF(x, z + e) - waterSDF(x, z - e); yaw = Math.atan2(gz, -gx); }   // lean out over the water
      trees.push({ id: trees.length + 1, x, y: a.getY(i), z, h, s, name, small, yaw, d: 0, tint: new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)),
        cy: a.getY(i) + h * 0.5, R: Math.hypot(h * 0.5, rad * s) * 1.06 + 1.2, m: null, cast: true, vis: true, shadow: true });      // cy, R: the sphere round the whole plant (with room for its sway)
    }
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), ps = new THREE.Vector3(), sc = new THREE.Vector3(), last = new THREE.Vector3(1e9, 0, 1e9);
  // plants by grid cell: only the cells within reach of the boat are looked at (there are tens of thousands of plants in the world)
  const cells = new Map(); for (const t of trees) { const k = Math.floor(t.x / GRID) + '|' + Math.floor(t.z / GRID); (cells.get(k) || cells.set(k, []).get(k)).push(t); }
  let warned = false; const cand = [];
  const rebucket = (bx, bz) => {
    for (const L of buckets) { L.n = 0; L.list.length = 0; L.sig = -1; }
    const reach = Math.max(LOD.bands.tree[3], LOD.bands.small[3]) + MARGIN, c0 = Math.floor((bx - reach) / GRID), c1 = Math.floor((bx + reach) / GRID), d0 = Math.floor((bz - reach) / GRID), d1 = Math.floor((bz + reach) / GRID);
    cand.length = 0;
    for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) { const list = cells.get(i + '|' + j); if (!list) continue;
      for (const t of list) { t.d = Math.hypot(t.x - bx, t.z - bz); if (t.d <= LOD.bands[t.small ? 'small' : 'tree'][3] + MARGIN) cand.push(t); } }
    cand.sort((a, b) => a.d - b.d);                                    // nearest first: a full bucket only ever drops the farthest, and near plants are drawn first (they hide the ones behind)
    // which plants can throw a shadow into view: the ones inside the sun's shadow box (sky.js), seen along the light. The box follows the boat.
    const sd = G.sky.sunDir, S = (G.sky.shadowHalf || 88) + 5, al = Math.hypot(sd.x, sd.z), ax = al > 1e-4 ? sd.z / al : 1, az = al > 1e-4 ? -sd.x / al : 0;
    const bxx = sd.y * az, bxy = sd.z * ax - sd.x * az, bxz = -sd.y * ax;
    for (const t of cand) {
      const px = t.x - bx, pz = t.z - bz; t.cast = Math.abs(px * ax + pz * az) <= S + t.R && Math.abs(px * bxx + t.cy * bxy + pz * bxz) <= S + t.R;
      if (!t.m) { q.setFromAxisAngle(up, t.yaw); m4.compose(ps.set(t.x, t.y + 0.1, t.z), q, sc.set(t.s, t.s, t.s)); t.m = new Float32Array(m4.elements); }
      const b = LOD.bands[t.small ? 'small' : 'tree'], M = models[t.name], want = [t.d < b[1] + MARGIN, t.d > b[0] - MARGIN];
      for (let lod = 0; lod < 2; lod++) {
        if (!want[lod]) continue; const L = M[lod];
        if (L.list.length >= L.cap) { if (!warned) { warned = true; console.warn('[flora] bucket full', t.name, lod); } continue; }
        L.list.push(t); L.n++;
      }
    }
  };
  // ---- every frame, just before drawing: which of the plants near the boat are in view (or mirrored in the water) ----
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere();
  const cull = (camera) => {
    camera.updateMatrixWorld(); frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const off = G.flora.cullOff, sd = G.sky.sunDir, planes = frustum.planes;
    for (const t of cand) {
      if (off) { t.vis = true; t.shadow = true; continue; }
      ball.center.set(t.x, t.cy, t.z); ball.radius = t.R; let v = frustum.intersectsSphere(ball);
      if (!v) { ball.center.y = 0.08 - t.cy; v = frustum.intersectsSphere(ball); }      // its mirror image in the water (the reflection camera is this camera mirrored at y = 0.04)
      t.vis = v;
      // out of view, but inside the shadow box: it is only needed in the shadow pass if its shadow (the plant's sphere swept away from the sun down to the bed)
      // crosses the view, or the mirrored view of the reflection. Otherwise no pixel on screen can be darkened by it.
      if (!v && t.cast) { const len = Math.min((t.cy + t.R + 16) / Math.max(sd.y, 0.08), 420),      // (down to the deepest bed)
          ex = t.x - sd.x * len, ey = t.cy - sd.y * len, ez = t.z - sd.z * len, R = t.R + 2.5; let out = false, outM = false;
        for (let k = 0; k < 6 && !(out && outM); k++) { const pl = planes[k], n = pl.normal, c = pl.constant;
          if (!out && n.x * t.x + n.y * t.cy + n.z * t.z + c < -R && n.x * ex + n.y * ey + n.z * ez + c < -R) out = true;
          if (!outM && n.x * t.x + n.y * (0.08 - t.cy) + n.z * t.z + c < -R && n.x * ex + n.y * (0.08 - ey) + n.z * ez + c < -R) outM = true; }
        t.shadow = !(out && outM); } else t.shadow = t.cast;
    }
    for (const L of buckets) {
      const list = L.list;
      if (!list.length) { if (L.all) { L.all = 0; for (const m of L.parts) { m.count = 0; m.userData.all = m.userData.view = 0; m.visible = false; } } continue; }
      const A = L.mat4.array, C = L.col.array; let n = 0, view = 0, sig = 17;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < list.length; i++) { const t = list[i], cls = off ? 0 : t.vis ? (t.cast ? 0 : 1) : (t.shadow && L.casts ? 2 : 3);
          if (cls !== pass) continue;
          A.set(t.m, n * 16); C[n * 3] = t.tint.r; C[n * 3 + 1] = t.tint.g; C[n * 3 + 2] = t.tint.b; sig = (Math.imul(sig, 31) + t.id) | 0; n++; }
        if (pass === 1) view = n;
      }
      if (sig !== L.sig || n !== L.all) { L.sig = sig;
        if (n) { L.mat4.clearUpdateRanges(); L.mat4.addUpdateRange(0, n * 16); L.mat4.needsUpdate = true; L.col.clearUpdateRanges(); L.col.addUpdateRange(0, n * 3); L.col.needsUpdate = true; } }
      L.all = n; for (const m of L.parts) { m.count = view; m.userData.view = view; m.userData.all = n; m.visible = n > 0; }
    }
  };
  (G.onPreRender ||= []).push(cull);
  (G.onTime ||= []).push(() => last.set(1e9, 0, 1e9));                 // the sun moved: the shadow box points another way
  (G.onStep ||= []).push((dt, t) => {
    timeU.value = t; const p = G.boat.pos; LOD.focus.value.set(p.x, p.z);
    if ((p.x - last.x) ** 2 + (p.z - last.z) ** 2 > 9) { last.set(p.x, 0, p.z); rebucket(p.x, p.z); }
  });
  G.flora = { models, trees, rebucket, LOD, LOOK, cullOff: false,      // cullOff: debug, draw every plant near the boat in every pass (the old behaviour)
    /** debug: show every plant near the boat as one representation ('imp' | 'lod1' | 'lod0' | null = normal) */
    force(mode) {
      LOD.bands.tree = mode === 'imp' ? [-9, -8, -7, -6] : mode === 'lod1' ? [-9, -8, 150, 160] : mode === 'lod0' ? [150, 160, 170, 180] : [...LOD.base.tree];
      LOD.bands.small = mode === 'imp' ? [-9, -8, -7, -6] : mode === 'lod1' ? [-9, -8, 150, 160] : mode === 'lod0' ? [150, 160, 170, 180] : [...LOD.base.small];
      LOD.apply(); rebucket(G.boat.pos.x, G.boat.pos.z);
    },
    counts: () => Object.fromEntries(Object.entries(models).map(([k, v]) => [k, [v[0].n, v[1].n]])),
    drawn: () => { let view = 0, all = 0, n = 0; for (const L of buckets) { view += L.parts[0]?.userData.view || 0; all += L.all; n += L.list.length; } return { near: n, inView: view, shadowPass: all }; } };
  console.log('[flora] models', names.length, 'plants', trees.length);
}
