// Photographic sky: Poly Haven "kloofendal_48d_partly_cloudy_puresky" (CC0).
// The 2k HDR drives lighting (IBL + measured sun), the 8k tone-mapped JPG restores cloud detail on the visible dome.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { NORTH_DEG } from './layout.js';

const NAME = 'kloofendal_48d_partly_cloudy_puresky';
const SUN_TRUE_DEG = 162;      // compass bearing of the sun in the reference   // where the sun should stand in the world (0 = north = -z, 90 = east = +x). Measured on the long reference: the boat's shadow on the bed
                               // at 28 s (camera bearing 189, shadow towards the camera and right), 64 s (172, towards the camera) and 72 s (130, towards the camera and left)
                               // puts the sun at about 160-165: south-south-east. Camera bearings come from the minimap's N badge (../tools/mapper.py).
const SUN_ELEV_DEG = 50;       // from the same shadows (hull height against shadow offset on the shallow bed)
export const GROUND_ALBEDO = [0.2, 0.205, 0.15];      // what ground + water send back up, on average (grass 0.2-0.25, sand 0.3-0.4, water 0.06-0.1 plus the sky it mirrors)
const SUN_CLAMP = 14;          // radiance above this is treated as "the sun" and moved into the directional light

export async function createSky(scene, renderer, { shadowSize = 4096 } = {}) {
  const [hdr, jpg] = await Promise.all([
    new HDRLoader().loadAsync(`/hdri/${NAME}_2k.hdr`),
    new THREE.TextureLoader().loadAsync(`/hdri/${NAME}_8k.jpg`),
  ]);
  const { data, width: W, height: H } = hdr.image;
  const half = THREE.DataUtils.fromHalfFloat;
  const lumAt = (i) => 0.2126 * half(data[i]) + 0.7152 * half(data[i + 1]) + 0.0722 * half(data[i + 2]);

  // --- locate the sun (luminance-weighted centroid of the hottest pixels) ---
  let maxL = 0;
  for (let i = 0; i < W * H; i++) { const l = lumAt(i * 4); if (l > maxL) maxL = l; }
  let sx = 0, sy = 0, sw = 0;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const l = lumAt((r * W + c) * 4);
    if (l > maxL * 0.25) { sx += c * l; sy += r * l; sw += l; }
  }
  const sunCol = sx / sw, sunRow = sy / sw;
  const sunElev = (0.5 - (sunRow + 0.5) / H) * Math.PI;
  const sunPhi = ((sunCol + 0.5) / W - 0.5) * Math.PI * 2;          // atan2(z, x) in HDRI space

  // --- roll the panorama so that sun sits at the wanted compass bearing ---
  const az = THREE.MathUtils.degToRad(SUN_TRUE_DEG + NORTH_DEG);                // bearing in world axes (0 = -z, 90 = +x)
  const wantPhi = Math.atan2(-Math.cos(az), Math.sin(az));
  let shift = Math.round(((wantPhi - sunPhi) / (Math.PI * 2)) * W);
  shift = ((shift % W) + W) % W;
  const rolled = new Uint16Array(data.length), clamped = new Uint16Array(data.length);
  const toHalf = THREE.DataUtils.toHalfFloat;
  let eR = 0, eG = 0, eB = 0, hzR = 0, hzG = 0, hzB = 0, hzN = 0, zR = 0, zG = 0, zB = 0, zN = 0;
  for (let r = 0; r < H; r++) {
    const elev = (0.5 - (r + 0.5) / H) * Math.PI;
    const dOmega = (2 * Math.PI / W) * (Math.PI / H) * Math.cos(elev);
    for (let c = 0; c < W; c++) {
      const s = (r * W + c) * 4, d = (r * W + ((c + shift) % W)) * 4;
      const R = half(data[s]), G = half(data[s + 1]), B = half(data[s + 2]);
      rolled[d] = data[s]; rolled[d + 1] = data[s + 1]; rolled[d + 2] = data[s + 2]; rolled[d + 3] = data[s + 3];
      const m = Math.max(R, G, B), k = m > SUN_CLAMP ? SUN_CLAMP / m : 1;
      if (k < 1) { eR += (R - R * k) * dOmega; eG += (G - G * k) * dOmega; eB += (B - B * k) * dOmega; }
      clamped[d] = toHalf(R * k); clamped[d + 1] = toHalf(G * k); clamped[d + 2] = toHalf(B * k); clamped[d + 3] = data[s + 3];
      if (elev > 0.02 && elev < 0.09) { hzR += R * k; hzG += G * k; hzB += B * k; hzN++; }
      if (elev > 0.9) { zR += R * k; zG += G * k; zB += B * k; zN++; }
    }
  }
  const mk = (arr) => {
    const t = new THREE.DataTexture(arr, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.flipY = true; t.needsUpdate = true;
    return t;
  };
  const skyTex = mk(rolled);

  const litElev = Math.min(sunElev, THREE.MathUtils.degToRad(SUN_ELEV_DEG));
  const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(litElev), Math.sin(litElev), -Math.cos(az) * Math.cos(litElev)).normalize();
  let sunE = Math.max(eR, eG, eB);
  const sunColor = new THREE.Color(eR / sunE, (eG / sunE) * 0.9, (eB / sunE) * 0.72);       // warm, low-ish golden sun
  const fogColor = new THREE.Color(hzR / hzN, hzG / hzN, hzB / hzN);
  const zenith = new THREE.Color(zR / zN, zG / zN, zB / zN);
  // a 2k panorama under-samples the solar disc; never let the key light fall below ~4.5x the zenith sky
  const skyLum = 0.2126 * zenith.r + 0.7152 * zenith.g + 0.0722 * zenith.b;
  const measured = sunE;
  sunE = THREE.MathUtils.clamp(sunE, skyLum * 9, skyLum * 16);
  console.log(`[sky] sun elev ${(sunElev * 57.3).toFixed(1)} deg, E measured ${measured.toFixed(2)} used ${sunE.toFixed(2)}, zenith L ${skyLum.toFixed(2)}, horizon`, fogColor.toArray().map((v) => +v.toFixed(2)));

  // The ground and the water throw light back up. Without it everything that faces down or sideways in the shade (the underside of a bridge, a hull,
  // the inside of a roof, the shaded side of a hut) comes out black, which never happens outdoors by day.
  // Lower half of the ambient light = ground albedo x (sun + sky falling on level ground) / pi.
  { const sinE = Math.sin(litElev), sc = [sunColor.r, sunColor.g, sunColor.b], hz = [hzR / hzN, hzG / hzN, hzB / hzN], zn = [zenith.r, zenith.g, zenith.b];
    const gnd = GROUND_ALBEDO.map((a, i) => a * (sunE * sinE * sc[i] / Math.PI + (zn[i] + hz[i]) * 0.5));
    for (let r = Math.floor(H / 2); r < H; r++) { const t = Math.min(1, -((0.5 - (r + 0.5) / H) * Math.PI) / 0.12);
      for (let c = 0; c < W; c++) { const i = (r * W + c) * 4; for (let k = 0; k < 3; k++) clamped[i + k] = toHalf(half(clamped[i + k]) * (1 - t) + gnd[k] * t); } } }
  const envSrc = mk(clamped), pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(envSrc).texture;
  pm.dispose(); envSrc.dispose(); hdr.dispose();
  scene.environment = env;
  scene.environmentIntensity = 1.0;

  const sun = new THREE.DirectionalLight(sunColor, sunE);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const S = 88;                  // covers every 3D tree (LOD bands end at 82 m), so a tree's shading does not change when it gets closer
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 420 });
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.0;     // tight, so contact shadows touch the feet
  scene.add(sun, sun.target);

  fogColor.multiply(new THREE.Color(1.3, 1.2, 1.0));                         // bright warm humid haze
  scene.fog = new THREE.FogExp2(fogColor.clone().multiplyScalar(0.95), 0.0028);

  jpg.colorSpace = THREE.SRGBColorSpace; jpg.wrapS = THREE.RepeatWrapping; jpg.generateMipmaps = true;
  jpg.minFilter = THREE.LinearMipmapLinearFilter; jpg.anisotropy = 4;
  const uniforms = { tHdr: { value: skyTex }, tJpg: { value: jpg }, uShift: { value: shift / W }, uHaze: { value: fogColor }, uGain: { value: 1.8 }, uCast: { value: 0 },
    // other hours (timeofday.js): 0 = the photographic day sky, 1 = that hour's gradient with the photo's clouds lit by it
    uTod: { value: 0 }, uStars: { value: 0 }, uDisc: { value: 0 }, uZen: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() }, uGlowC: { value: new THREE.Vector3() }, uCloudC: { value: new THREE.Vector3() },
    uSunD: { value: new THREE.Vector3(0, 1, 0) }, uMoonD: { value: new THREE.Vector3(0, 1, 0) }, uPhotoSun: { value: new THREE.Vector3(Math.sin(az) * Math.cos(sunElev), Math.sin(sunElev), -Math.cos(az) * Math.cos(sunElev)) } };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir; uniform sampler2D tHdr, tJpg; uniform float uShift, uGain, uCast, uTod, uStars, uDisc; uniform vec3 uHaze, uZen, uHor, uGlowC, uCloudC, uSunD, uMoonD, uPhotoSun;
      void main(){
        vec3 d = normalize(vDir);
        float u = atan(d.z, d.x) * 0.15915494 + 0.5, v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
        vec3 hdr = texture2D(tHdr, vec2(u, v)).rgb;
        float uj = u - uShift;
        float ua = fract(uj), ub = fract(uj + 0.5) - 0.5;
        vec2 dx = vec2(abs(dFdx(ua)) < abs(dFdx(ub)) ? dFdx(ua) : dFdx(ub), dFdx(v));
        vec2 dy = vec2(abs(dFdy(ua)) < abs(dFdy(ub)) ? dFdy(ua) : dFdy(ub), dFdy(v));
        vec3 fine = textureGrad(tJpg, vec2(uj, v), dx, dy).rgb;
        vec3 coarse = textureLod(tJpg, vec2(uj, v), 2.6).rgb;
        vec3 col = hdr * clamp((fine + 0.02) / (coarse + 0.02), 0.45, 2.2);
        float lm = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(lm), col, 0.92) * vec3(1.04, 1.0, 0.95);
        col = mix(col, uHaze * 1.25, 0.12);                      // a light veil: the reference's sky is a soft hazy blue, its cumulus warm
        float hz = smoothstep(0.36, -0.01, d.y);                 // humid haze hugging the horizon
        col = mix(col, uHaze, hz * 0.5);
        if (uTod > 0.0) {
          float e = max(d.y, 0.0); vec3 fl = normalize(vec3(d.x, e, d.z)); float sa = max(dot(fl, uSunD), 0.0);
          vec3 hor = mix(mix(uHor, uZen, 0.8) * 1.5, uHor, pow(sa, 1.5));                    // the horizon is warm only towards the sun
          vec3 g = mix(hor, uZen, pow(e, 0.45)) + uGlowC * (pow(sa, 6.0) * 0.5 + pow(sa, 40.0) * 1.2) * (1.0 - e * 0.6);
          g += uGlowC * uDisc * smoothstep(0.99985, 0.99995, dot(d, uSunD));                 // the low sun's disc
          float lp = dot(hdr, vec3(0.2126, 0.7152, 0.0722));                                 // the photo's cumulus, lit by this hour's light
          float cl = smoothstep(0.75, 2.0, lp) * (1.0 - smoothstep(0.86, 0.96, dot(d, uPhotoSun))) * smoothstep(-0.02, 0.1, d.y) * clamp((fine.r + 0.02) / (coarse.r + 0.02), 0.6, 1.4);
          g = mix(g, uCloudC * (0.75 + 0.25 * sa * sa) * mix(0.75, 1.15, smoothstep(0.75, 3.0, lp)), clamp(cl, 0.0, 1.0) * 0.8);
          if (uStars > 0.0) {
            vec3 sp = d * 180.0, ip = floor(sp), fp = fract(sp) - 0.5; float hh = fract(sin(dot(ip, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            g += vec3(0.75, 0.85, 1.0) * step(0.992, hh) * smoothstep(0.35, 0.05, length(fp)) * (0.35 + 0.65 * fract(hh * 913.0)) * 0.4 * uStars * smoothstep(0.02, 0.3, d.y) * (1.0 - cl);
            float md = max(dot(d, uMoonD), 0.0); g += vec3(0.85, 0.92, 1.0) * (smoothstep(0.99975, 0.99985, md) * 1.3 + pow(md, 900.0) * 0.2 + pow(md, 60.0) * 0.012) * uStars;
          }
          col = mix(col, g, uTod);
        }
        { float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(col, (vec3(l2) * 0.55 + 0.3) * vec3(0.94, 0.97, 1.0), uCast * (1.0 - uTod)); }      // overcast: a flat grey deck, clouds only as soft tone
        gl_FragColor = vec4(col * uGain, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = 1000; dome.name = 'sky';      // drawn after every other solid thing, at the far plane: only the pixels nothing covers are shaded
  scene.add(dome);

  const tmp = new THREE.Vector3(), sunRad = new THREE.Vector3(sunColor.r, sunColor.g, sunColor.b).multiplyScalar(sunE);      // sun colour x strength: ONE vector shared by every custom shader, so the hour can change
  return {
    sun, sunDir, sunColor, sunE, sunRad, fogColor, zenith, env, dome, shadowHalf: S,
    /** keep the shadow frustum centred ahead of the focus point, snapped to shadow texels */
    update(focus) {
      const texel = (2 * S) / shadowSize * 4;
      tmp.set(Math.round(focus.x / texel) * texel, 0, Math.round(focus.z / texel) * texel);
      sun.target.position.copy(tmp);
      sun.position.copy(tmp).addScaledVector(sunDir, 220);
      sun.target.updateMatrixWorld();
    },
  };
}
