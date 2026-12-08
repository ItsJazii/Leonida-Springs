// Tree placement + the far level of detail.
// Every tree / shrub is placed here once and drawn far away as a sun-lit impostor (rendered in Blender from the very same 3D model,
// tools/bl/trees.py). flora.js swaps the impostor for the real 3D model when the boat gets close.
import * as THREE from 'three';
import { waterSDF, terrainHeight, lawnMask, PLACES, WORLD, ISLES, rng, fbm, sstep, runZ, runT, runInv, preT, preInv, farFromWater, hutSpots } from './layout.js';
import { loadTex } from './terrain.js';
import { buildCanopy } from './canopy.js';
import { SPECIES, ALT, LEAF, BARK, growTree, bakeImpostor, isSmall } from './treegen.js';

const QUAD = new THREE.PlaneGeometry(1, 1); QUAD.translate(0, 0.5, 0);
const V_HEAD = /* glsl */ `attribute vec4 aBase; attribute vec4 aTint; uniform float uAspect, uTime; uniform vec3 uSunDir;
  varying vec3 vT; varying vec3 vB; varying vec3 vN; varying vec3 vTint; varying vec3 vSunV; varying float vH;\n`;
const V_BODY = /* glsl */ `
  vec3 base = aBase.xyz; float hgt = aBase.w;
  #ifdef FIXED_YAW
    vec3 fN = vec3(sin(aTint.a), 0.0, cos(aTint.a)); float fs = dot(fN, cameraPosition - base) < 0.0 ? -1.0 : 1.0;
    vec3 bN = fN * fs; vec3 bT = vec3(fN.z, 0.0, -fN.x) * fs;
  #else
    vec3 tc = cameraPosition - base; tc.y = 0.0; vec3 bN = normalize(tc); vec3 bT = vec3(bN.z, 0.0, -bN.x) * sign(aTint.a);
  #endif
  float sway = sin(uTime * 1.2 + base.x * 0.37 + base.z * 0.29) * SWAY * hgt * position.y * position.y;
  vec3 transformed = base + bT * (position.x * hgt * uAspect + sway) + vec3(0.0, position.y * hgt, 0.0);
  vT = normalize(mat3(viewMatrix) * bT); vB = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0)); vN = normalize(mat3(viewMatrix) * bN);
  vTint = aTint.rgb; vSunV = normalize(mat3(viewMatrix) * uSunDir); vH = position.y;`;

const timeU = { value: 0 };
// ---- level-of-detail cross-fade shared by impostors (here) and the 3D models (flora.js) ----
// Every representation dissolves in / out with a screen-door pattern driven by its distance from the boat, so nothing pops.
export const LOD = {
  focus: { value: new THREE.Vector2(1e6, 1e6) },
  // foliage colour, shared by the 3D leaves (flora.js LOOK.khaki) and the impostors: [pull of sun-lit leaves to pale khaki, of shaded leaves to olive]
  khaki: { value: new THREE.Vector2(0.9, 0.5) },
  pale: { value: 0.5 },
  // the foliage model's dials (FOLIAGE_GLSL below), shared by the 3D leaves and the baked impostors: sun reaching shadowed leaves, light through leaves, sky light, sun bounced inside the crown
  fol: { leak: { value: 0.42 }, glow: { value: 1.3 }, amb: { value: 1.15 }, scatter: { value: 0.02 }, sheen: { value: 0.04 } },                                           // how much colour the light on a leaf loses as it gets brighter (3D leaves and impostors)
  bands: { tree: [50, 56, 142, 150], small: [28, 32, 66, 72] },
  base: { tree: [50, 56, 142, 150], small: [28, 32, 66, 72] },    // (bands is what the debug views overwrite)     // [lod0 -> lod1 start, end, lod1 -> impostor start, end] in metres
  // impostor calibration against the 3D models (fitted on ALL tree pixels with tools/impfit.mjs; the older lodcheck/lodstats pair only compares saturated green pixels): albedo gain; [self-shadow sun side, lee side, ambient sun side, lee side]; light through the crown
  // lee: what the flat picture lacks - [sheen of sun-lit leaves, sky light scattered between the leaves of the shaded side, sun shining through the shaded side]
  imp: { gain: { value: new THREE.Vector3(3.525, 13.436, 9.369) }, p: { value: new THREE.Vector4(0.708, 0.07, 0.209, 0.703) }, thr: { value: 0.474 }, lee: { value: new THREE.Vector3(0.88, 7.2, 1.13) },
    // far look, set against the reference's far shores (tools/farfit.mjs): [lit leaves pulled towards olive-khaki, sun on leaves, sky light on leaves, wood]
    far: { value: new THREE.Vector4(0.9, 0.5, 1.0, 0.65) },
    // form on the side turned away from the sun: [sun reaching the tops of the leaf masses, shade inside the crown]
    form: { value: new THREE.Vector2(1.0, 0.5) },
    // the far look comes in between these distances (m): at the hand-over from the 3D trees an impostor must look like the 3D tree
    range: { value: new THREE.Vector2(60, 150) },
    // baked impostors cannot receive shadows: [share of the sun a crown lets through to itself and its neighbours, the same at the foot of the tree]
    self: { value: new THREE.Vector2(0.5, 0.45) } },   // fitted with tools/impfit.mjs --fit
  fades: [],                                                      // { u: uniform, lod: 0 | 1 | 2, small }
  uniform(lod, small) { const u = { value: new THREE.Vector4() }; this.fades.push({ u, lod, small }); this.apply(); return u; },
  // in each band the farther representation fades in over the first half, then the nearer one fades out over the second half:
  // one of the two is always solid, so a tree never turns into see-through dots against the sky
  apply() { for (const f of this.fades) { const b = this.bands[f.small ? 'small' : 'tree'], m01 = (b[0] + b[1]) / 2, m12 = (b[2] + b[3]) / 2;
    if (f.lod === 0) f.u.value.set(-2, -1, m01, b[1]); else if (f.lod === 1) f.u.value.set(b[0], m01, m12, b[3]); else f.u.value.set(b[2], m12, 1e6, 1e6 + 1); } },
  patch(sh, uFade, origin) {
    sh.uniforms.uFocus = this.focus; sh.uniforms.uFade = uFade;
    sh.vertexShader = `uniform vec2 uFocus; uniform vec4 uFade; varying vec2 vFade;
` + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { float fd = distance(${origin}, uFocus); vFade = vec2(smoothstep(uFade.x, uFade.y, fd), 1.0 - smoothstep(uFade.z, uFade.w, fd)); }
      if (vFade.x * vFade.y <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`);
    sh.fragmentShader = `varying vec2 vFade;
` + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (vFade.x < 0.999 || vFade.y < 0.999) { float fn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (1.0 - fn > vFade.x || fn > vFade.y) discard; }`);
  },
};
// ---- one lighting model for every leaf, near (3D cards, flora.js) and far (impostor cards, here) ----
// A crown is a porous volume: its sun side reflects the sun with a soft terminator, its lee side shows sunlight that has passed through leaves
// (yellow-green, strongest when looking into the sun), and sky light reaches every leaf, filtered green by the crown around it.
//   alb = leaf albedo, N = crown normal (out of the crown), L = to the sun, V = to the eye (all view space), shadow = 0..1 sun visibility,
//   thin = 0..1 how much light gets through, k = (leak: share of the sun reaching shadowed leaves, glow: light through leaves, sheen: white gloss of sun-lit leaves, scatter: sun bounced inside the crown)
export const FOLIAGE_GLSL = /* glsl */ `
  vec3 foliageSun(vec3 alb, vec3 N, vec3 L, vec3 V, vec3 sun, float shadow, float thin, vec4 k) {
    float lit = smoothstep(-0.45, 0.85, dot(N, L)), vl = max(dot(-V, L), 0.0);
    vec3 front = alb * lit + vec3(k.z) * lit * lit * (1.0 - 0.75 * max(dot(V, L), 0.0));      // (the gloss shows across the light, not with the sun behind the eye)                // waxy leaves throw part of the light back white: sun-lit foliage is paler than its shade
    vec3 back = alb * vec3(1.0, 1.08, 0.5) * (1.0 - lit) * (0.3 + 0.7 * vl * vl) * k.y * thin;
    return ((front + back) * mix(k.x, 1.0, shadow) + alb * vec3(0.9, 1.0, 0.5) * k.w) * 0.3183 * sun;
  }
  vec3 foliageSky(vec3 amb, float gain) { return mix(amb, dot(amb, vec3(0.3, 0.6, 0.1)) * vec3(0.97, 1.0, 0.55), 0.6) * gain; }
`;
export let META = {};
export const IMP = {};                                             // name -> { map, nrm, aspect, height, h } baked from the grown model (treegen.js)
let SKY = null;

function cardMaterial(name, { fixed = false, alphaTest = 0.4, back = 0.5, baseAO = 0.55, sway = 0.006, rough = 0.85, grade = [1, 1, 1], lod = null, veil = 1, fadeIn = null, self = 1 } = {}) {
  const uFade = lod ? LOD.uniform(2, lod === 'small') : { value: fadeIn ? new THREE.Vector4(fadeIn[0], fadeIn[1], 1e6, 1e6 + 1) : new THREE.Vector4(-2, -1, 1e6, 1e6 + 1) };      // fadeIn: only drawn beyond that distance from the boat
  const baked = IMP[name], map = baked ? baked.map : loadTex(`/tex/veg/${name}.png`, { repeat: false }), nrm = baked ? baked.nrm : loadTex(`/tex/veg/${name}_n.png`, { srgb: false, repeat: false });
  const u = { tNrm: { value: nrm }, uAspect: { value: META[name].aspect }, uTime: timeU, uSunDir: { value: SKY.sunDir }, uGrade: { value: new THREE.Vector3(...grade) }, uImpGain: LOD.imp.gain, uImpP: LOD.imp.p, uImpThr: LOD.imp.thr, uImpLee: LOD.imp.lee, uImpFar: LOD.imp.far, uImpForm: LOD.imp.form, uFarRange: LOD.imp.range, uKhaki: LOD.khaki, uPale: LOD.pale, uImpSelf: LOD.imp.self, uLeak: LOD.fol.leak, uGlow: LOD.fol.glow, uAmb: LOD.fol.amb, uScat: LOD.fol.scatter, uSheen: LOD.fol.sheen,
    uSunCol: { value: SKY.sunRad }, uBack: { value: back }, uBaseAO: { value: baseAO }, uVeil: { value: veil }, uSelfK: { value: self },
    uTexSize: { value: new THREE.Vector2((META[name].h || 1024) * META[name].aspect, META[name].h || 1024) } };
  const defs = { SWAY: sway.toFixed(4) }; if (fixed) defs.FIXED_YAW = '';
  const patchV = (sh) => { Object.assign(sh.uniforms, u); sh.vertexShader = V_HEAD + sh.vertexShader.replace('#include <begin_vertex>', V_BODY); LOD.patch(sh, uFade, 'aBase.xz'); };
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, roughness: rough, metalness: 0, envMapIntensity: 0.6 });
  mat.defines = { ...defs };
  mat.onBeforeCompile = (sh) => {
    patchV(sh);
    // Baked tree impostors carry the 3D tree's own albedo and crown normals (leaf / wood flag in the normal's alpha). The cut-outs (forest walls, far ring)
    // are all foliage: their albedo is brought to leaf albedo by `grade`, and they stand in the forest's shade (`self`). Both are lit by the one foliage model.
    sh.fragmentShader = /* glsl */ `uniform sampler2D tNrm; uniform vec3 uSunCol, uGrade; uniform vec2 uTexSize, uImpSelf; uniform float uBaseAO, uLeak, uGlow, uAmb, uScat, uSheen, uVeil, uSelfK;
      varying vec3 vT; varying vec3 vB; varying vec3 vN; varying vec3 vTint; varying vec3 vSunV; varying float vH;
` + FOLIAGE_GLSL + sh.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        { vec2 tx = vMapUv * uTexSize; vec2 ddx = dFdx(tx), ddy = dFdy(tx); diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))) * 0.32; }      // far crowns stay full
        vec4 nmap = texture2D(tNrm, vMapUv); float leafy = ${baked ? 'smoothstep(0.25, 0.75, nmap.a)' : '1.0'};
        diffuseColor.rgb *= vTint * uGrade * mix(uBaseAO, 1.0, smoothstep(0.0, 0.3, vH));`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `vec3 nn = nmap.xyz * 2.0 - 1.0; vec3 crownN = normalize(vT * nn.x + vB * (nn.y + ${baked ? '0.0' : '0.35'}) + vN * nn.z);
        normal = dot(crownN, vSunV) < 0.0 ? -crownN : crownN;`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        { float selfS = uImpSelf.x * uSelfK * mix(uImpSelf.y, 1.0, smoothstep(0.08, 0.7, vH));
          vec3 leafD = foliageSun(diffuseColor.rgb, crownN, vSunV, normalize(vViewPosition), uSunCol, selfS, 0.45, vec4(uLeak, uGlow, uSheen * uVeil, uScat));
          vec3 woodD = diffuseColor.rgb * 0.3183 * uSunCol * (max(dot(crownN, vSunV), 0.0) * selfS * 0.5 + 0.03);
          reflectedLight.directDiffuse = mix(woodD, leafD, leafy);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse * 1.4, foliageSky(reflectedLight.indirectDiffuse, uAmb), leafy);
          reflectedLight.directSpecular *= 0.0; reflectedLight.indirectSpecular *= 0.3; }`);
  };
  mat.customProgramCacheKey = () => `card31-${fixed}-${sway}-${baked ? 'b' : 'p'}`;
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  depth.defines = { ...defs }; depth.onBeforeCompile = patchV; depth.customProgramCacheKey = () => `cardD3-${fixed}-${sway}`;
  return { mat, depth };
}

/** one draw call per cut-out. items: {x,y,z,h, tint:[r,g,b], a} where a = yaw (fixed) or +-1 flip (billboard) */
export function cardSet(scene, name, items, opt = {}) {
  if (!items.length) return null;
  const { mat, depth } = cardMaterial(name, opt), n = items.length;
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = QUAD.index; geo.setAttribute('position', QUAD.attributes.position); geo.setAttribute('uv', QUAD.attributes.uv); geo.setAttribute('normal', QUAD.attributes.normal);
  const base = new Float32Array(n * 4), tint = new Float32Array(n * 4);
  items.forEach((it, i) => { base.set([it.x, it.y, it.z, it.h], i * 4); tint.set([it.tint[0], it.tint[1], it.tint[2], it.a], i * 4); });
  geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 4)); geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
  geo.instanceCount = n;
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = (opt.far ? 'vegfar-' : 'veg-') + name;      // 'veg-' sets are the ones flora.js swaps for 3D models near the boat
  mesh.castShadow = !!opt.shadow; mesh.userData.castsFar = !!opt.shadow; mesh.customDepthMaterial = depth; mesh.receiveShadow = false;
  if (opt.layer) mesh.layers.set(opt.layer);
  scene.add(mesh);
  return mesh;
}

// crown radius used for spacing (metres at scale 1) and height range per model
const KIND = {
  oak_a: { r: 13, h: [17, 22] }, oak_b: { r: 13, h: [17, 22] }, oak_c: { r: 13, h: [17, 21] }, oak_d: { r: 15, h: [14, 17.5] }, oak_e: { r: 14, h: [14, 18] },
  laurel_a: { r: 6, h: [16, 21] }, laurel_b: { r: 5.6, h: [17, 22] }, laurel_c: { r: 6.5, h: [20, 25] }, laurel_d: { r: 5, h: [12, 15] },
  cypress_a: { r: 3.6, h: [21, 27] }, cypress_b: { r: 2.8, h: [25, 31] }, cypress_c: { r: 3.6, h: [16, 21] }, cypress_d: { r: 3.8, h: [20, 26] },
  palm_a: { r: 2.3, h: [10, 13] }, palm_b: { r: 2.3, h: [7.5, 10] }, palm_c: { r: 2.3, h: [12, 15.5] }, palm_d: { r: 2.3, h: [13, 16.5] },
  pine_a: { r: 3.6, h: [23, 29] }, pine_b: { r: 3.6, h: [19, 24] }, pine_c: { r: 3.6, h: [20, 25] },
  myrtle_a: { r: 1.5, h: [2.2, 3.6] }, palmetto_a: { r: 1.1, h: [1.0, 1.5] }, snag_a: { r: 1.0, h: [8, 12] },
  sapling_a: { r: 2.2, h: [5, 9] }, sapling_b: { r: 2.0, h: [6, 10] }, sapling_c: { r: 2.4, h: [4, 7] }, sapling_d: { r: 2.4, h: [5.5, 9.5] }, sapling_e: { r: 2.0, h: [4.5, 8] },
  palmlet_a: { r: 2.2, h: [4, 5.6] }, palmlet_b: { r: 2.2, h: [5.5, 7.5] },
};
const pick = (R, table) => { let k = R() * table.reduce((a, b) => a + b[1], 0); for (const [n, w] of table) { k -= w; if (k <= 0) return n; } return table[0][0]; };
const MIX = {      // (several models per species, so the same tree does not keep coming round)
  cove: [['oak_a', 2], ['oak_b', 2], ['oak_c', 1.5], ['oak_d', 2], ['oak_e', 1.5], ['palm_a', 3], ['palm_b', 2], ['palm_c', 2], ['laurel_a', 1], ['laurel_c', 1], ['laurel_d', 0.6], ['cypress_c', 1.5]],
  forest: [['laurel_a', 2.5], ['laurel_b', 2.5], ['laurel_c', 2.5], ['laurel_d', 1.5], ['oak_a', 1.2], ['oak_b', 1.2], ['oak_d', 1], ['oak_e', 1], ['cypress_a', 1.5], ['palm_c', 1.5], ['palm_a', 1], ['palm_d', 0.8], ['pine_b', 1]],
  park: [['laurel_a', 2], ['laurel_b', 2], ['laurel_c', 1.5], ['laurel_d', 1], ['oak_a', 1], ['oak_b', 1], ['oak_d', 0.8], ['oak_e', 0.8], ['palm_a', 2], ['palm_c', 2.2], ['palm_d', 1.4], ['palm_b', 1]],      // the lagoon's far shore: bushy broadleaf trees with cabbage palms poking through
  swamp: [['cypress_a', 4], ['cypress_b', 3.5], ['cypress_c', 3.5], ['cypress_d', 3.5], ['oak_b', 1.2], ['laurel_b', 0.6], ['laurel_d', 0.6], ['palm_b', 0.8]],
  pines: [['pine_a', 4], ['pine_b', 4], ['pine_c', 4], ['palm_b', 1.5], ['oak_a', 0.7], ['oak_e', 0.6], ['laurel_a', 0.7], ['laurel_d', 0.6]],
  mixed: [['oak_a', 1.5], ['oak_b', 1.5], ['oak_d', 1.2], ['oak_e', 1.2], ['laurel_a', 1.6], ['laurel_b', 1.4], ['laurel_c', 1.4], ['laurel_d', 0.9], ['palm_a', 2.2], ['palm_b', 1.3], ['palm_c', 1.8], ['palm_d', 1],
    ['cypress_a', 1], ['cypress_c', 1], ['cypress_d', 0.8], ['pine_b', 0.5], ['pine_c', 0.4]],
  oakrun: [['oak_a', 3], ['oak_b', 3], ['oak_c', 1.2], ['oak_d', 2.5], ['oak_e', 2.5], ['laurel_a', 1.2], ['laurel_c', 1], ['palm_a', 1.5], ['palm_b', 1]],
  marsh: [['palm_a', 3], ['palm_b', 2.5], ['palm_d', 1], ['pine_b', 2], ['pine_c', 1], ['pine_a', 1], ['oak_a', 0.6], ['oak_e', 0.6]],
  back: [['laurel_a', 3], ['laurel_b', 3], ['laurel_c', 3], ['oak_a', 1.5], ['oak_b', 1.5], ['oak_d', 1], ['pine_a', 1.5], ['palm_c', 1.2], ['cypress_a', 1]],
};
export function zoneOf(x, z) {
  if (lawnMask(x, z) > 0.25) return 'park';
  for (let i = 0; i < ISLES.length; i++) { const s = ISLES[i]; if (Math.hypot(x - s[0], z - s[1]) < s[2] + 6) return i ? 'swamp' : 'pines'; }   // pine island; mossy tree islands
  if (z > 925) return 'marsh';                                           // road bridge, open marsh river, power line
  if (z > 300) {                                                         // the river running south
    if (z < 380 && x > -10) return 'pines';                              // scattered trees and savanna behind the lawn bank
    if (z > 436 && z < 524 && x > -8) return 'swamp';                    // the stilt gazebo stands among mossy cypress
    if (z > 640 && z < 840) return x > -40 ? 'swamp' : 'mixed';          // wide reach with tree islands; mossy cypress point on the left
    return 'forest';                                                     // tree-walled channel
  }
  const q = preInv(x, z);
  if (q[0] < 14 && q[1] < 60) {                                          // the stretch before the cove mouth, in its own (v1) frame
    if (q[0] < -118 && q[1] < 40) return q[1] < -50 ? 'oakrun' : q[0] > -142 ? 'cove' : 'mixed';     // oak run, the flats, oaks along the algae channel
    if (q[1] > -34 && q[1] <= 26) return q[1] > 4 - (q[0] + 60) * 0.12 ? 'forest' : 'cove';              // the cove: herb bank on its left, oaks on its right
    return q[1] > 26 ? 'cove' : 'forest';
  }
  if (x < -112) return z > 200 ? 'pines' : 'mixed';                      // west bank of the long reach; savanna at the far end of the basin
  if (z > 205 && x < -20) return 'pines';                                // south shore of the basin
  if (x > 28 && z > 150) return 'park';                                  // palm grove along the lagoon's south shore, the palm point
  if (x > 40) return z < 36 && x < 112 ? 'cove' : 'park';                // low grassy point by the cove mouth; palm grove behind the cabins
  return 'forest';                                                       // the island
}

export async function install(G) {
  SKY = G.sky;
  META = await (await fetch('/tex/veg/meta.json')).json();
  // ---- grow every tree model from its seed (treegen.js); the ones that get placed are baked into impostors further down ----
  const ATLAS = await (await fetch('/tex/veg/atlas.json')).json(), TM = G.treeModels = {}, t0 = performance.now();
  for (const name of Object.keys(SPECIES)) TM[name] = growTree(name, ATLAS);
  console.log('[veg] grew', Object.keys(TM).length, 'tree models in', Math.round(performance.now() - t0), 'ms');
  const R = rng(20261201), rnd = (a, b) => a + (b - a) * R();
  const sets = {}, placed = [], grid = new Map(), CELL = 14;
  const near = (x, z, rad) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of grid.get((cx + i) + '|' + (cz + j)) || []) { const m = (p.r + rad) * 0.72; if ((p.x - x) ** 2 + (p.z - z) ** 2 < m * m) return true; }
    return false;
  };
  const tintOf = (base = 1, warm = 0) => { const v = base * rnd(0.86, 1.1); return [v * (1 + warm * 0.1 + rnd(-0.03, 0.03)), v * (1 + rnd(-0.03, 0.03)), v * (1 - warm * 0.1 + rnd(-0.04, 0.04))]; };
  const put = (name, x, z, { h, y, base = 1, force = false, gap = 1 } = {}) => {
    const k = KIND[name]; h ??= rnd(k.h[0], k.h[1]); const rad = k.r * h / ((k.h[0] + k.h[1]) / 2);
    if (!force && near(x, z, rad * gap)) return false;
    { const alts = ALT[name];                                 // a scattered tree may be any of its sibling models (chosen by position, so the layout's random sequence is untouched)
      if (alts && (!force || isSmall(name))) { const k2 = Math.floor((Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * (alts.length + 1)); if (k2 > 0) { h *= TM[alts[k2 - 1]].height / TM[name].height; name = alts[k2 - 1]; } } }
    const it = { x, y: y ?? Math.max(terrainHeight(x, z), 0.02) - 0.15, z, h, tint: tintOf(base, rnd(0, 0.7)), a: R() < 0.5 ? -1 : 1, name, r: rad };
    (sets[name] ||= []).push(it); placed.push(it);
    const key = Math.floor(x / CELL) + '|' + Math.floor(z / CELL); (grid.get(key) || grid.set(key, []).get(key)).push(it);
    return true;
  };
  // clearings kept free of scattered trees: round the oak on the point and the open view behind it (first frames of the long reference), the dock
  const CLEAR = [...[[195, 101, 16], [207, 105, 10], [185, 100, 9], [183, 110, 10], [171, 116, 9], [253, 80, 9], [247, 89, 8], [238, 93, 7], [229, 92, 6]].map((c) => [...runT(c[0], c[1]), c[2]]),
    ...[[-100, 2, 4.5], [-100, 30, 4.5], [-183.5, 16.2, 7], [-192.8, 2, 6], [-175.8, 31.5, 6], [-190.4, 20.2, 5]].map((c) => [...preT(c[0], c[1]), c[2]]), ...hutSpots().map((c) => [c[0], c[1], 9])];      // oak run clearings (run frame); footbridge ramps, covered dock (v1)
  const onBridge = (x, z) => { const o = runInv(x, z); return (Math.abs(o[0] - 176) < 3.2 && o[1] > 50 && o[1] < 118) || (Math.abs(o[0] - 176) < 7.5 && Math.abs(o[1] - 84.2) < 10); };
  const PW = { x: -106, z: PLACES.power.z, c: Math.cos(0.62), s: Math.sin(0.62) };                    // the power line's corridor (loop.js)
  const clearOf = (x, z) => CLEAR.every((c) => (x - c[0]) ** 2 + (z - c[1]) ** 2 > c[2] * c[2]) && Math.hypot(x - PLACES.gazebo.x, z - PLACES.gazebo.z) > 10 && Math.hypot(x - PLACES.tower.x, z - PLACES.tower.z) > 10
    && !PLACES.pavilions.some((c) => Math.abs(x - c.x) < 14 && Math.abs(z - c.z) < 12) && !onBridge(x, z)
    && !(Math.abs(z - PLACES.bridge.z) < 9 && Math.abs(x - PLACES.bridge.x) < 120)                     // the road
    && !(z > 1080 && Math.abs((x - PW.x) * PW.c - (z - PW.z) * PW.s) < 8 && Math.abs((x - PW.x) * PW.s + (z - PW.z) * PW.c) < 175);

  // ---- 0. hand-placed heroes: leaning oaks over the cove, cypress point, gazebo headland ----
  [[-96, 32.5, 16.5], [-74, 29.5, 15.5], [-52, 26.5, 17], [-30, 22.5, 15.5]].forEach(([x, z, h]) => put('oak_c', ...preT(x, z), { h, force: true }));      // (cove frame -> world)
  [[-86, 34, 'oak_a'], [-63, 31, 'oak_b'], [-40, 27, 'oak_a'], [-18, 20, 'oak_b']].forEach(([x, z, n]) => put(n, ...preT(x, z), { force: true }));
  put('cypress_a', PLACES.cypressPoint.x, PLACES.cypressPoint.z, { h: 34, force: true, y: -0.3 });      // one tall cypress on the point: the boat passes under its crown, only the trunk is in frame (106 s)
  const dry = (n, x, z, o = {}) => waterSDF(x, z) > 0.9 && put(n, x, z, { force: true, ...o });
  // tall pines and palms on the gazebo headland, as in the reference (116-136 s)
  [[-9, -7, 'pine_a'], [-15, -2, 'pine_b'], [-13, -13, 'pine_a'], [-21, -8, 'palm_a'], [-7, -13, 'palm_c'], [-24, 2, 'pine_b'], [-19, -17, 'cypress_b'], [-30, -6, 'palm_b']].forEach(([dx, dz, n]) => dry(n, PLACES.gazebo.x + dx, PLACES.gazebo.z + dz));

  // oak run: big oaks leaning in from both banks; pine island with dead snags; mossy cypress on the tree islands and round the stilt gazebo
  const bankZ = (x, zc, dir, off) => { let z = zc; while (waterSDF(x, z) < off && Math.abs(z - zc) < 60) z += dir * 0.5; return z; };
  // (the oak run is laid out in its own frame - bridge at (176, 84), boat heading -x - and placed in the world with runT)
  const putR = (name, ox, oz, opt) => { const q = runT(ox, oz); return put(name, q[0], q[1], opt); };
  const bankR = (ox, zc, dir, off) => { let z = zc; while (waterSDF(...runT(ox, z)) < off && Math.abs(z - zc) < 60) z += dir * 0.5; return z; };
  putR('oak_a', 195, 101, { h: 22, force: true });                                                  // the big oak on the point between the run and its side arm
  // right bank, inside of the bend: a dark leafy wall down to the water that hides the pavilion bridge until the boat has come round (reference 1-16 s)
  [[228, 'laurel_a', 17, 2.6], [221, 'oak_b', 18, 5.5], [205, 'laurel_b', 16, 2.6], [198, 'oak_a', 18, 5.5], [191, 'laurel_a', 16, 2.6], [184, 'oak_b', 17, 5.5]].forEach(([x, n, h, off]) => putR(n, x, bankR(x, runZ(x), -1, off), { h, force: true }));
  for (let x = 186; x <= 232; x += 2.6) putR('myrtle_a', x + rnd(-0.8, 0.8), bankR(x, runZ(x), -1, rnd(0.5, 2.4)), { h: rnd(3.4, 5.2), force: true });   // thickets closing the gap under the crowns
  // left bank: a big oak by the start standing back from the sunny grass edge; oaks leaning out where the run opens into the flats (37 s)
  [[246.5, 88.5, 'oak_a', 22], [258, 96, 'oak_b', 19], [163, 64.5, 'oak_a', 19], [166, bankR(166, 84, 1, 7), 'oak_b', 18]].forEach(([x, z, n, h]) => putR(n, x, z, { h, force: true }));
  // laurels rooted low on the right bank so their crowns hang down to the water (the dark leafy wall of the reference's first seconds)
  [[202, 15], [194.5, 14]].forEach(([x, h]) => putR('laurel_a', x, bankR(x, runZ(x), -1, 1.4), { h, y: -3.6, force: true }));
  putR('oak_a', 212, 71.5, { h: 20, force: true }); [[214.6, 74.6, 15], [209.6, 75.4, 16], [212.2, 76.2, 14]].forEach(([x, z, h]) => putR('laurel_a', x, z, { h, y: -3.4, force: true }));   // the spur
  [[0, 0, 'pine_a'], [3.5, 2, 'pine_b'], [-3, -2.5, 'pine_a'], [-4.5, 2.5, 'pine_b'], [4.5, -3, 'snag_a'], [0.5, 4.5, 'palm_a'], [2, -5, 'palm_b']].forEach(([dx, dz, n]) => put(n, ISLES[0][0] + dx, ISLES[0][1] + dz, { force: true }));
  for (const s of ISLES.slice(1)) [[0, 0, 'cypress_a'], [2.5, 2, 'cypress_c'], [-2.5, 1.5, 'cypress_b'], [0.5, -3, 'oak_b']].forEach(([dx, dz, n]) => put(n, s[0] + dx, s[1] + dz, { force: true }));
  [[8, -4, 'cypress_a'], [5, 9, 'cypress_b'], [12, -13, 'cypress_c'], [-3, -13, 'cypress_a'], [13, 7, 'cypress_c'], [17, -2, 'cypress_b']].forEach(([dx, dz, n]) => { const x = PLACES.stilt.x + dx, z = PLACES.stilt.z + dz;
    put(n, x, z, { force: true, y: Math.min(terrainHeight(x, z), 0) - 0.4 }); });                      // mossy cypress standing in the water round the stilt gazebo
  // mossy cypress on the point on the left (east bank) where the wide reach narrows again (336-340 s); palms on the tip of the palm point (120-136 s)
  { const bx = (z, x0) => { let x = x0; while (waterSDF(x, z) < 1.2 && x < x0 + 90) x += 0.5; return x; };
    [[790, 'cypress_a', 27], [796, 'cypress_b', 29], [803, 'cypress_c', 23], [785, 'oak_b', 19]].forEach(([z, n, h], i) => put(n, bx(z, -64) + (i % 2) * 3, z, { h, force: true, y: -0.3 }));
    [[44, 0], [50, 5], [38, 6], [57, 9]].forEach(([x, k], i) => { let z = 150; while (waterSDF(x, z) < 1.5 && z < 230) z += 0.5; put(['palm_a', 'palm_b', 'palm_c', 'palm_a'][i], x, z + k, { force: true }); }); }

  // The reference's banks are open woodland: big trees standing apart with sunlit grass between them and sky showing through, not a closed jungle wall.
  // Only the stretch before the cove is seen like that, from close. Across open water (lagoon, reaches, the river) the reference's tree line is a dense dark mass.
  const OPENZ = { oakrun: 1, cove: 1, mixed: 1, forest: 1 }, OPEN = new Proxy({}, { get: () => 0 });
  const pre = (x, z) => z < 62 && x < 16, openAt = (zn, x, z) => (OPENZ[zn] && pre(x, z) ? 1 : 0);
  // ---- 1. bank row: big spreading trees standing apart at the water's edge ----
  for (let i = 0; i < 82000; i++) {
    const x = rnd(WORLD.minX + 6, WORLD.maxX - 6), z = rnd(WORLD.minZ + 6, WORLD.maxZ - 6); if (farFromWater(x, z, 17)) continue; const d = waterSDF(x, z);
    const zn = zoneOf(x, z);
    if (zn === 'swamp' ? (d < -3.2 || d > 16) : (d < 2.4 || d > 17)) continue;
    if (!clearOf(x, z)) continue;
    if (zn === 'marsh' && R() < 0.82) continue;                            // scattered palms and pines only
    if (zn === 'cove' && d < 12 && R() < 0.55) continue;                     // the low herb bank north of the cove stays open
    const name = pick(R, MIX[zn]);
    if (d < 0 && !name.startsWith('cypress')) continue;
    put(name, x, z, { ...(d < 0.6 ? { y: Math.min(terrainHeight(x, z), 0) - 0.3 } : {}), gap: openAt(zn, x, z) ? 1.7 : 1, ...(zn === 'park' && name.startsWith('palm') ? { h: rnd(KIND[name].h[0], KIND[name].h[1]) * 1.12 } : {}) });
  }
  // ---- 2. forest behind: denser, taller towards the back so the skyline closes ----
  for (let i = 0; i < 94000; i++) {
    const x = rnd(WORLD.minX + 4, WORLD.maxX - 4), z = rnd(WORLD.minZ + 4, WORLD.maxZ - 4); if (farFromWater(x, z, 75)) continue; const d = waterSDF(x, z);
    if (d < 15 || d > 75 || !clearOf(x, z)) continue;
    if (openAt(zoneOf(x, z), x, z) && d < 40 && R() < 0.5) continue;
    const lawn = lawnMask(x, z); if (lawn > 0.25 && R() < 0.9) continue;
    const zn = zoneOf(x, z); if (zn === 'marsh' || (zn === 'pines' && R() < 0.6)) continue;                 // open country: no forest behind
    const name = pick(R, d > 34 ? MIX.back : MIX[zn === 'cove' || zn === 'oakrun' ? 'forest' : zn]);
    const k = KIND[name], sc = 1 + sstep(30, 75, d) * (pre(x, z) ? 0.22 : 0.04);
    put(name, x, z, { h: rnd(k.h[0], k.h[1]) * sc, base: 0.92, gap: openAt(zn, x, z) ? (d < 40 ? 2.3 : 1.5) : 1 });
  }
  // ---- 3. understory: wax-myrtle thickets and saw palmetto between the trunks, thick along the tree line ----
  for (let i = 0; i < 82000; i++) {
    const x = rnd(WORLD.minX + 6, WORLD.maxX - 6), z = rnd(WORLD.minZ + 6, WORLD.maxZ - 6); if (farFromWater(x, z, 26)) continue; const d = waterSDF(x, z);
    if (d < 1.2 || d > 26 || !clearOf(x, z)) continue;
    if (lawnMask(x, z) > 0.2) continue;
    const zn = zoneOf(x, z), nz = fbm(x * 0.07 + 31, z * 0.07 - 12, 2);
    if ((zn === 'pines' || zn === 'marsh') && R() < 0.75) continue;
    if (nz < 0.42 && R() < (pre(x, z) ? 0.8 : 0.4)) continue;
    put(R() < (zn === 'swamp' ? 0.35 : 0.55) ? 'myrtle_a' : 'palmetto_a', x, z, { base: 1 });
  }

  // ---- 4. the forest's under-layer: young trees, young palms and thickets between and under the big trees, from the water's edge back into the forest.
  //      This is what closes a real forest edge (you cannot see through it), and every one is a real plant: 3D near the boat, an impostor of itself far away.
  //      (There are NO flat forest pictures in this game any more: they read as walls the moment the boat comes near or sees them from the side.) ----
  const trunkNear = (x, z, m) => { const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get((cx + i) + '|' + (cz + j)) || []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < m * m) return true;
    return false; };
  const SAPS = ['sapling_a', 'sapling_b', 'sapling_c', 'sapling_d', 'sapling_e'], PALMLETS = ['palmlet_a', 'palmlet_b'];
  let nUnder = 0;
  for (const [d0, d1, step] of [[1.2, 12, 3.6], [12, 34, 5.2], [34, 64, 7.5]]) {          // [from, to (m from the water), spacing]: a dense edge, thinning into the forest
    for (let gx = WORLD.minX + 2; gx <= WORLD.maxX - 2; gx += step) for (let gz = WORLD.minZ + 2; gz <= WORLD.maxZ - 2; gz += step) {
      if (farFromWater(gx, gz, d1 + step)) continue;
      const x = gx + rnd(-0.45, 0.45) * step, z = gz + rnd(-0.45, 0.45) * step, d = waterSDF(x, z);
      if (d < d0 || d >= d1 || lawnMask(x, z) > 0.12 || !clearOf(x, z)) continue;
      const zn = zoneOf(x, z), keep = zn === 'marsh' ? 0.04 : zn === 'pines' ? 0.2 : openAt(zn, x, z) ? (d < 34 ? 0.16 : 0.55) : zn === 'swamp' ? 0.7 : 1;      // open country and the sunlit open woodland stay open
      if (R() > keep || trunkNear(x, z, 1.3)) continue;
      const u = R(), edge = d < 12;
      const name = edge && u < 0.36 ? 'myrtle_a' : u < (zn === 'swamp' ? 0.4 : 0.58) - (edge ? 0 : 0.14) ? PALMLETS[Math.floor(R() * 2)] : SAPS[Math.floor(R() * 5)];
      const k = KIND[name], h = name === 'myrtle_a' ? rnd(2.4, 5.0) : rnd(k.h[0], k.h[1]) * (d > 34 ? 1.12 : 1);
      put(name, x, z, { h, force: true, base: 0.9 }); nUnder++;
    }
  }
  // ---- 5. beyond the map: a belt of forest all round on its own ground, so every horizon is a tree line. Where the river leaves the map, the belt is open.
  //      These are the same trees as everywhere else, each one its own impostor; they are never swapped for 3D models because no boat can get near them
  //      (they start beyond the map's edge, behind the real forest of the last bank). ----
  let nBelt = 0; const belt = {};
  { const B = 46, GY = 2.3, dry = (x, z) => waterSDF(Math.min(WORLD.maxX, Math.max(WORLD.minX, x)), Math.min(WORLD.maxZ, Math.max(WORLD.minZ, z))) > 10;
    // the ground under it: strips round the map, left out where the map's edge is water
    const P = [], I = [], quad = (x0, z0, x1, z1) => { const b = P.length / 3; P.push(x0, GY, z0, x1, GY, z0, x1, GY, z1, x0, GY, z1); I.push(b, b + 2, b + 1, b, b + 3, b + 2); };
    const FAR = 700, st = 8;
    for (let x = WORLD.minX - FAR; x < WORLD.maxX + FAR; x += st) { if (dry(x + st / 2, WORLD.minZ)) quad(x, WORLD.minZ - FAR, x + st, WORLD.minZ + 0.6); if (dry(x + st / 2, WORLD.maxZ)) quad(x, WORLD.maxZ - 0.6, x + st, WORLD.maxZ + FAR); }
    for (let z = WORLD.minZ; z < WORLD.maxZ; z += st) { if (dry(WORLD.minX, z + st / 2)) quad(WORLD.minX - FAR, z, WORLD.minX + 0.6, z + st); if (dry(WORLD.maxX, z + st / 2)) quad(WORLD.maxX - 0.6, z, WORLD.maxX + FAR, z + st); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.105, 0.125, 0.05), roughness: 1 })); m.name = 'skirt'; m.receiveShadow = true; m.frustumCulled = false; G.scene.add(m);
    for (const [step, big] of [[9.5, true], [8, false]]) for (let gx = WORLD.minX - B; gx <= WORLD.maxX + B; gx += step) for (let gz = WORLD.minZ - B; gz <= WORLD.maxZ + B; gz += step) {
      const x = gx + rnd(-0.45, 0.45) * step, z = gz + rnd(-0.45, 0.45) * step;
      if ((x > WORLD.minX + 1 && x < WORLD.maxX - 1 && z > WORLD.minZ + 1 && z < WORLD.maxZ - 1) || !dry(x, z)) continue;
      const name = big ? pick(R, MIX.back) : R() < 0.3 ? PALMLETS[Math.floor(R() * 2)] : SAPS[Math.floor(R() * 5)], k = KIND[name];
      (belt[name] ||= []).push({ x, y: GY - 0.15, z, h: rnd(k.h[0], k.h[1]) * (big ? 1.08 : 1), tint: tintOf(0.86, rnd(0, 0.7)), a: R() < 0.5 ? -1 : 1 }); nBelt++;
    } }
  // ---- impostors: every placed model drawn side-on into its own albedo + normal textures ----
  { const TL = new THREE.TextureLoader(), btex = { leaf: {}, bark: {} }, t1 = performance.now();
    const ld = async (url, rep) => { const t = await TL.loadAsync(url); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    await Promise.all([...Object.keys(LEAF).map(async (n) => { btex.leaf[n] = await ld(`/tex/veg/a_${n}.png`); }), ...[...new Set(Object.values(BARK).map((v) => v[0]))].map(async (n) => { btex.bark[n] = await ld(`/tex/${n}_diffuse.jpg`, true); })]);
    for (const name of new Set([...Object.keys(sets), ...Object.keys(belt)])) { const imp = IMP[name] = bakeImpostor(G.pipe.renderer, TM[name], btex, isSmall(name) ? 256 : 512); META[name] = { aspect: imp.aspect, height: imp.height, h: imp.h, w: imp.w }; }
    for (const t of [...Object.values(btex.leaf), ...Object.values(btex.bark)]) t.dispose();
    console.log('[veg] baked', Object.keys(sets).length, 'impostors in', Math.round(performance.now() - t1), 'ms'); }
  for (const name of Object.keys(belt)) cardSet(G.scene, name, belt[name], { far: true, shadow: false, sway: 0.004, back: 1.0, baseAO: 0.7 });
  // ---- far level: one draw call per model ----
  let total = 0;
  for (const name of Object.keys(sets)) {
    const small = isSmall(name);
    cardSet(G.scene, name, sets[name], { shadow: true, sway: small ? 0.01 : 0.004, back: 1.0, baseAO: small ? 0.8 : 0.7, lod: small ? 'small' : 'tree', veil: small ? 0.3 : 1 });      // (cypress: keeps the impostor in step with the 3D leaf colour in flora.js)
    total += sets[name].length;
  }
  G.treeSets = sets;
  buildCanopy(placed);                                    // sky visibility under the crowns (ambient light of every material, canopy.js)
  // ---- canopy shade over the water: where tree crowns block the sun (used by the water to keep shaded water dark) ----
  let shadeTex = null;
  if (G.water?.setShade) (G.bakeWaterShade = () => {
    const rc = G.water.flowRect, cell = 3, W = Math.ceil(rc.z / cell), H = Math.ceil(rc.w / cell), sh = new Float32Array(W * H), sd = SKY.sunDir, k = 1 / Math.max(sd.y, 0.2);
    for (const t of placed) {
      if (t.h < 6) continue;
      const hc = t.h * 0.62, cx = t.x - sd.x * k * hc, cz = t.z - sd.z * k * hc, r = Math.max(t.r * 1.25, 3), n = Math.ceil((r * 1.6) / cell), ci = Math.floor((cx - rc.x) / cell), cj = Math.floor((cz - rc.y) / cell);
      for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const dx = rc.x + (i + 0.5) * cell - cx, dz = rc.y + (j + 0.5) * cell - cz; sh[j * W + i] += Math.exp(-(dx * dx + dz * dz) / (r * r)) * 0.8;
      }
    }
    const px = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) px[i] = Math.min(1, sh[i]) * 255;
    const tex = new THREE.DataTexture(px, W, H, THREE.RedFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    G.water.setShade(tex); shadeTex?.dispose(); shadeTex = tex;
  })();
  // Far impostors only matter to the shadow pass when the sun is low enough for a tree beyond the 3D range to throw its shadow into the shadow box (sky.js);
  // by day (sun above ~36 degrees) the box's footprint lies inside the 3D range, and they are left out of that pass.
  const impShadows = () => { const on = (G.sky.shadowHalf || 88) / Math.max(SKY.sunDir.y, 0.05) > LOD.bands.tree[2] - 10; G.scene.traverse((o) => { if ((o.name || '').startsWith('veg-') && o.userData.castsFar) o.castShadow = on; }); };
  impShadows(); (G.onTime ||= []).push(impShadows);
  console.log('[veg] under-layer', nUnder, 'belt outside the map', nBelt); console.log('[veg] plants', total, Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, v.length])));
  (G.onStep ||= []).push((dt, t) => { timeU.value = t; });
}
