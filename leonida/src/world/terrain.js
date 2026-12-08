// Terrain + spring bed (one height-field) and the floating golden algae mats.
import * as THREE from 'three';
import { WORLD, terrainHeight, lawnMask, algaeCoverage, fbm, meadow, ventMask, waterSDF, sstep } from './layout.js';

const loader = new THREE.TextureLoader();
export function loadTex(url, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = loader.load(url);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

function axis(zones) {
  const out = [];
  for (const [a, b, step] of zones) for (let v = a; v < b - 1e-6; v += step) out.push(v);
  out.push(zones[zones.length - 1][1]);
  return out;
}

export function makeNoiseTexture(size = 256) {
  const d = new Uint8Array(size * size * 4);
  // periodic fbm built from wrapped lattice noise so the tile repeats cleanly
  const lat = (o) => { const n = 8 << o, g = new Float32Array(n * n); for (let i = 0; i < n * n; i++) g[i] = Math.abs(Math.sin(i * 91.7 + o * 13.3) * 43758.5453) % 1; return { n, g }; };
  const L = [lat(0), lat(1), lat(2), lat(3), lat(4)];
  const s = (l, u, v) => {
    const x = u * l.n, y = v * l.n, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), n = l.n;
    const a = l.g[(iy % n) * n + (ix % n)], b = l.g[(iy % n) * n + ((ix + 1) % n)], c = l.g[((iy + 1) % n) * n + (ix % n)], e = l.g[((iy + 1) % n) * n + ((ix + 1) % n)];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size; let f = 0, amp = 0.5;
    for (let o = 0; o < 5; o++) { f += amp * s(L[o], u, v); amp *= 0.5; }
    const i = (y * size + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.min(255, f * 264); d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const CAUSTIC_GLSL = /* glsl */ `
  float caus(vec2 uv, float t){
    const mat3 m = mat3(-2.0, -1.0, 2.0, 3.0, -2.0, 1.0, 1.0, 2.0, 2.0);
    vec3 a = vec3(uv, t) * m, b = a * m * 0.4, c = b * m * 0.3;
    return pow(min(min(length(0.5 - fract(a)), length(0.5 - fract(b))), length(0.5 - fract(c))), 7.0) * 25.0;
  }`;

export function createTerrain(sky, noiseTex) {
  const xs = axis([[WORLD.minX, -230, 3], [-230, -90, 1.2], [-90, 210, 1.6], [210, WORLD.maxX, 3]]);
  const zs = axis([[WORLD.minZ, -205, 3.2], [-205, 60, 1.2], [60, 320, 1.6], [320, 900, 2.2], [900, WORLD.maxZ, 3]]);
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), nrm = new Float32Array(nx * nz * 3), lawn = new Float32Array(nx * nz), bedA = new Float32Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos[k * 3] = xs[i]; pos[k * 3 + 1] = terrainHeight(xs[i], zs[j]); pos[k * 3 + 2] = zs[j];
    lawn[k] = lawnMask(xs[i], zs[j]);
    const dW = waterSDF(xs[i], zs[j]);
    if (dW < 2) { bedA[k * 4] = meadow(xs[i], zs[j]); bedA[k * 4 + 1] = ventMask(xs[i], zs[j]); }
    bedA[k * 4 + 2] = sstep(0.5, 2.2, dW) * (1 - sstep(14, 28, dW)); bedA[k * 4 + 3] = sstep(14, 28, dW);     // bank grass, forest floor
  }
  const H = (i, j) => pos[(Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))) * 3 + 1];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const dx = xs[Math.min(nx - 1, i + 1)] - xs[Math.max(0, i - 1)], dz = zs[Math.min(nz - 1, j + 1)] - zs[Math.max(0, j - 1)];
    const sx = (H(i + 1, j) - H(i - 1, j)) / dx, sz = (H(i, j + 1) - H(i, j - 1)) / dz, l = Math.hypot(sx, 1, sz), k = (j * nx + i) * 3;
    nrm[k] = -sx / l; nrm[k + 1] = 1 / l; nrm[k + 2] = -sz / l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('aLawn', new THREE.BufferAttribute(lawn, 1));
  geo.setAttribute('aBed', new THREE.BufferAttribute(bedA, 4));

  const T = (n, o) => loadTex(`/tex/${n}.jpg`, o);
  const u = {
    tBed: { value: T('aerial_beach_01_diffuse') }, tBedN: { value: T('aerial_beach_01_nor_gl', { srgb: false }) },
    tWet: { value: T('coast_sand_01_diffuse') }, tWetN: { value: T('coast_sand_01_nor_gl', { srgb: false }) },
    tSoil: { value: T('forrest_sand_01_diffuse') }, tFloor: { value: T('forrest_ground_01_diffuse') }, tLawn: { value: T('leafy_grass_diffuse') },
    tPeb: { value: T('coast_sand_rocks_02_diffuse') }, tPebN: { value: T('coast_sand_rocks_02_nor_gl', { srgb: false }) },
    tNoise: { value: noiseTex }, uTime: { value: 0 }, uSunW: { value: sky.sunDir },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute float aLawn; attribute vec4 aBed; varying vec3 vWPos; varying vec3 vWNrm; varying float vLawn; varying vec4 vBed;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal); vLawn = aLawn; vBed = aBed;');
    sh.fragmentShader = /* glsl */ `
      uniform sampler2D tBed, tBedN, tWet, tWetN, tSoil, tFloor, tLawn, tNoise, tPeb, tPebN; uniform float uTime; uniform vec3 uSunW;
      varying vec3 vWPos; varying vec3 vWNrm; varying float vLawn; varying vec4 vBed;
      ${CAUSTIC_GLSL}
    ` + sh.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 P = vWPos.xz; float hgt = vWPos.y;
        float nA = texture2D(tNoise, P * 0.0117).r, nB = texture2D(tNoise, P * 0.049 + 0.37).r, nC = texture2D(tNoise, P * 0.21 + 0.11).r;
        vec3 bedC = mix(texture2D(tBed, P * 0.027).rgb, texture2D(tBed, P.yx * 0.11 + 0.5).rgb, 0.45);
        bedC = pow(bedC, vec3(0.8)) * vec3(1.16, 1.12, 0.98);                       // bleached limestone sand
        // pebbly limestone rubble patches, fine detritus mottling, olive film under the eelgrass meadows, blue-grey rock in the spring vents
        float nD = texture2D(tNoise, P * 0.83 + 0.21).r, nE = texture2D(tNoise, P * 2.9).r;
        vec3 pebC = texture2D(tPeb, P * 0.31).rgb * vec3(1.05, 1.06, 0.96);
        float rub = smoothstep(0.50, 0.66, nB * 0.62 + nC * 0.46) * smoothstep(-0.2, -0.7, hgt);
        bedC = mix(bedC, pebC, rub * 0.85);
        float speck = smoothstep(0.60, 0.72, nD * 0.55 + nE * 0.5);
        bedC *= 1.0 - speck * 0.42 * (0.4 + 0.6 * nA);                                  // leaf / shell / twig specks
        bedC *= 0.86 + 0.28 * nC;
        float film = vBed.x * (0.55 + 0.45 * nC) * smoothstep(-0.25, -0.9, hgt);
        bedC = mix(bedC, bedC * vec3(0.46, 0.58, 0.32), film * 0.34);
        bedC = mix(bedC, pebC * vec3(0.62, 0.74, 0.80), vBed.y * 0.85);
        float pale = smoothstep(0.56, 0.74, nA);                                      // where the bank is bare limestone / sand; elsewhere it is dark mud under leaf litter
        bedC *= mix(vec3(1.0), vec3(0.5, 0.52, 0.4), smoothstep(-1.15, -0.3, hgt) * (1.0 - pale));
        vec3 wetC = texture2D(tWet, P * 0.19).rgb * mix(vec3(0.34, 0.33, 0.25), vec3(0.78, 0.76, 0.66), pale);
        vec3 soilC = mix(texture2D(tSoil, P * 0.15).rgb, texture2D(tFloor, P * 0.12).rgb * vec3(0.9, 1.0, 0.7), smoothstep(0.36, 0.62, nB));
        vec3 lawnC = texture2D(tLawn, P * 0.2).rgb * mix(vec3(0.60, 0.98, 0.46), vec3(0.82, 1.02, 0.5), nA);
        vec3 grassC = texture2D(tLawn, P * 0.13).rgb * mix(vec3(0.60, 0.80, 0.38), vec3(0.98, 0.95, 0.5), nA) * (0.8 + 0.4 * nC);      // rough bank grass
        vec3 litterC = mix(texture2D(tFloor, P * 0.12).rgb * vec3(0.82, 0.8, 0.6), texture2D(tSoil, P * 0.15).rgb * 0.8, smoothstep(0.45, 0.7, nB) * 0.35);
        litterC = mix(litterC * vec3(0.8, 0.86, 0.7), grassC * vec3(0.5, 0.66, 0.42), 0.7 * smoothstep(0.32, 0.6, nC * 0.55 + nA * 0.5));      // low herbs and moss between the leaves
        soilC = mix(soilC * vec3(0.7, 0.74, 0.6), grassC * vec3(0.6, 0.74, 0.46), 0.5 * smoothstep(0.35, 0.65, nB * 0.5 + nC * 0.55));
        vec3 wildC = mix(soilC * 0.85, grassC, clamp(vBed.z * (0.55 + 0.9 * smoothstep(0.3, 0.6, nB * 0.6 + nC * 0.5)), 0.0, 1.0));
        wildC = mix(wildC, litterC, vBed.w * (0.6 + 0.4 * nA));
        vec3 landC = mix(wildC, lawnC, vLawn);
        vec3 colT = mix(bedC, wetC, smoothstep(-0.5, -0.1, hgt));
        colT = mix(colT, landC, smoothstep(0.12, 0.4, hgt + (nC - 0.5) * 0.18));
        diffuseColor.rgb = colT;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.38, 0.96, smoothstep(0.0, 0.42, vWPos.y));')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 nmA = texture2D(tBedN, vWPos.xz * 0.027).xyz * 2.0 - 1.0 + (texture2D(tPebN, vWPos.xz * 0.31).xyz * 2.0 - 1.0) * 0.7, nmB = texture2D(tWetN, vWPos.xz * 0.19).xyz * 2.0 - 1.0;
        vec3 nmT = mix(nmA, nmB, smoothstep(-0.5, 0.2, vWPos.y));
        normal = normalize((viewMatrix * vec4(normalize(vWNrm + vec3(nmT.x, 0.0, nmT.y) * 0.6), 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        if (vWPos.y < -0.03) {
          float dpt = -vWPos.y;
          vec2 cp = (vWPos.xz + uSunW.xz / uSunW.y * dpt * 0.7) * 1.25;
          float tc = uTime * 0.42;
          vec3 cc = vec3(caus(cp + 0.012, tc), caus(cp, tc), caus(cp - 0.012, tc));
          float fade = smoothstep(0.03, 0.3, dpt) * exp(-dpt * 0.1);
          reflectedLight.directDiffuse *= mix(vec3(1.0), 0.8 + cc * 0.8, fade);
        }`);
    mat.userData.sh = sh;
  };
  mat.customProgramCacheKey = () => 'terrain-v9';
  // tiles: they share the vertex buffers, each has its own index list and bounds, so only the tiles in view (or in the sun's shadow box) are drawn
  const mesh = new THREE.Group(); mesh.name = 'terrain';
  { const TX = 3, TZ = 14, ci = (k) => Math.round(((nx - 1) * k) / TX), cj = (k) => Math.round(((nz - 1) * k) / TZ);
    for (let a = 0; a < TX; a++) for (let b = 0; b < TZ; b++) { const i0 = ci(a), i1 = ci(a + 1), j0 = cj(b), j1 = cj(b + 1), idx = new Uint32Array((i1 - i0) * (j1 - j0) * 6); let q = 0, y0 = 1e9, y1 = -1e9;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const p = j * nx + i, r = p + 1, c = p + nx, d = c + 1; idx[q++] = p; idx[q++] = c; idx[q++] = r; idx[q++] = r; idx[q++] = c; idx[q++] = d; }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const y = pos[(j * nx + i) * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3((xs[i0] + xs[i1]) / 2, (y0 + y1) / 2, (zs[j0] + zs[j1]) / 2), Math.hypot((xs[i1] - xs[i0]) / 2, (y1 - y0) / 2, (zs[j1] - zs[j0]) / 2) + 0.5);
      const tile = new THREE.Mesh(g, mat); tile.receiveShadow = true; tile.name = 'terrain'; mesh.add(tile); } }

  // ---- floating / half-sunk algae mats: real geometry so they take sun, tree shadow and water tint ----
  const mp = [], mc = [], mi = [];
  for (const [rx0, rx1, rz0, rz1] of [[-146, 96, -34, 60], [-198, -124, -200, -52], [-46, -2, 680, 722]]) {
  const ax = axis([[rx0, rx1, 0.55]]), az = axis([[rz0, rz1, 0.55]]);
  const mx = ax.length, mz = az.length, cov = new Float32Array(mx * mz);
  for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) cov[j * mx + i] = algaeCoverage(ax[i], az[j]);
  const remap = new Int32Array(mx * mz).fill(-1);
  const vtx = (i, j) => {
    const k = j * mx + i;
    if (remap[k] < 0) {
      const c = cov[k], lift = (fbm(ax[i] * 0.9, az[j] * 0.9, 2) - 0.5) * 0.05;
      remap[k] = mp.length / 3; mp.push(ax[i], THREE.MathUtils.lerp(-0.42, -0.07, Math.min(1, c * 1.5)) + Math.max(0, c - 0.72) * 0.34 + lift * Math.min(1, c * 2), az[j]); mc.push(c);
    }
    return remap[k];
  };
  for (let j = 0; j < mz - 1; j++) for (let i = 0; i < mx - 1; i++) {
    if (Math.max(cov[j * mx + i], cov[j * mx + i + 1], cov[(j + 1) * mx + i], cov[(j + 1) * mx + i + 1]) < 0.03) continue;
    const a = vtx(i, j), b = vtx(i + 1, j), c = vtx(i, j + 1), d = vtx(i + 1, j + 1);
    mi.push(a, c, b, b, c, d);
  }
  }
  const mgeo = new THREE.BufferGeometry();
  mgeo.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
  mgeo.setAttribute('aCov', new THREE.Float32BufferAttribute(mc, 1));
  mgeo.setIndex(mi); mgeo.computeVertexNormals();
  const mmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
  const mu = { tAlgae: { value: loadTex('/tex/algae_mat.jpg') }, tNoise: { value: noiseTex } };
  mmat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mu);
    sh.vertexShader = 'attribute float aCov; varying vec3 vWPos; varying float vCov;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vCov = aCov;');
    sh.fragmentShader = 'uniform sampler2D tAlgae, tNoise; varying vec3 vWPos; varying float vCov;\n' + sh.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      vec2 P = vWPos.xz;
      vec3 al = texture2D(tAlgae, P * 0.36).rgb; vec3 al2 = texture2D(tAlgae, P.yx * 0.11 + 0.3).rgb;
      float lum = dot(al, vec3(0.33));
      float holes = texture2D(tNoise, P * 0.031 + 0.2).r, mid = texture2D(tNoise, P * 0.19).r;
      float fineA = texture2D(tNoise, P * 1.13 + 0.4).r, fineB = texture2D(tNoise, P * 3.9).r;
      float ragged = vCov * (0.1 + 1.12 * holes) + (lum - 0.42) * 0.5 + (mid - 0.5) * 0.4 + (fineA - 0.5) * 0.62 + (fineB - 0.5) * 0.3;
      if (ragged < 0.5) discard;                                   // soft broken clusters rather than a carpet
      vec3 alc = mix(al, al2, 0.3); float alL = dot(alc, vec3(0.3, 0.59, 0.11));
      diffuseColor.rgb = mix(vec3(alL), alc, 0.35) * vec3(1.12, 1.3, 0.34) * (0.45 + 0.75 * mid) * (0.6 + 0.8 * fineA);          // olive-gold, like sunlit filamentous algae
      diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.5, 0.55, 0.35), diffuseColor.rgb, smoothstep(0.5, 0.68, ragged));`);
  };
  mmat.customProgramCacheKey = () => 'algae-v10';
  const mats = new THREE.Mesh(mgeo, mmat);
  mats.receiveShadow = true; mats.layers.set(1); mats.name = 'algae';

  return { mesh, mats, update(t) { u.uTime.value = t; } };
}
