// Spring water: screen-space refraction with Beer-Lambert absorption, planar reflection, Fresnel,
// baked ripple spectrum, and a path-ribbon wake field (Kelvin arms, churn foam, aerated track).
import * as THREE from 'three';
import { hash2, WORLD, ROUTE_PTS, waterSDF, sstep } from './layout.js';

function bakeRipples(size = 256) {
  const waves = [];
  for (let i = 0; i < 64; i++) {
    const ang = hash2(i, 3.17) * Math.PI * 2, f = 1 + Math.floor(Math.pow(hash2(i, 11.4), 1.6) * 26);
    const kx = Math.round(Math.cos(ang) * f), ky = Math.round(Math.sin(ang) * f);
    if (!kx && !ky) continue;
    waves.push({ kx, ky, a: Math.pow(Math.hypot(kx, ky), -1.25), ph: hash2(i, 29.3) * Math.PI * 2 });
  }
  const d = new Uint8Array(size * size * 4), TAU = Math.PI * 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x / size) * TAU, v = (y / size) * TAU; let h = 0, dx = 0, dy = 0;
    for (const w of waves) { const a = w.kx * u + w.ky * v + w.ph, c = Math.cos(a); h += Math.sin(a) * w.a; dx += c * w.kx * w.a; dy += c * w.ky * w.a; }
    const i = (y * size + x) * 4;
    d[i] = THREE.MathUtils.clamp(dx * 0.045 + 0.5, 0, 1) * 255; d[i + 1] = THREE.MathUtils.clamp(dy * 0.045 + 0.5, 0, 1) * 255;
    d[i + 2] = 128; d[i + 3] = THREE.MathUtils.clamp(h * 0.2 + 0.5, 0, 1) * 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Flow field baked once: [vx, vz] m/s (follows the run, hugs the banks, slower in the wide lagoons), metres to the bank, exposure to wind. */
function bakeFlow() {
  const cell = 2.5, x0 = WORLD.minX, z0 = WORLD.minZ, W = Math.ceil((WORLD.maxX - x0) / cell), H = Math.ceil((WORLD.maxZ - z0) / cell), f = new Float32Array(W * H * 4), N = ROUTE_PTS.length;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, d = waterSDF(x, z), k = (j * W + i) * 4;
    f[k + 2] = Math.min(Math.max(0, -d), 16);
    if (d > 3) continue;
    let bi = 0, bd = 1e12; for (let n = 0; n < N; n += 2) { const q = ROUTE_PTS[n], dd = (q.x - x) ** 2 + (q.z - z) ** 2; if (dd < bd) { bd = dd; bi = n; } }
    const a = ROUTE_PTS[Math.max(0, bi - 3)], b = ROUTE_PTS[Math.min(N - 1, bi + 3)]; let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const e = 1.5, gx = waterSDF(x + e, z) - waterSDF(x - e, z), gz = waterSDF(x, z + e) - waterSDF(x, z - e), gl = Math.hypot(gx, gz) || 1, nx = gx / gl, nz = gz / gl;
    const hug = sstep(7, 0.5, -d), dn = tx * nx + tz * nz; tx -= nx * dn * hug; tz -= nz * dn * hug; const l2 = Math.hypot(tx, tz) || 1;
    const sp = 0.6 * sstep(0.3, 8, -d) * (1 - 0.5 * sstep(14, 38, -d));
    f[k] = (tx / l2) * sp; f[k + 1] = (tz / l2) * sp; f[k + 3] = sstep(3, 26, -d);
  }
  const h = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) h[i] = THREE.DataUtils.toHalfFloat(f[i]);
  const tex = new THREE.DataTexture(h, W, H, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const at = (x, z) => {                                   // bilinear lookup for things that drift on the surface
    const u = Math.min(Math.max((x - x0) / cell - 0.5, 0), W - 1.001), v = Math.min(Math.max((z - z0) / cell - 0.5, 0), H - 1.001), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, k = (j * W + i) * 4, o = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) o[c] = (f[k + c] * (1 - fu) + f[k + 4 + c] * fu) * (1 - fv) + (f[k + W * 4 + c] * (1 - fu) + f[k + W * 4 + 4 + c] * fu) * fv;
    return o;
  };
  return { tex, at, rect: new THREE.Vector4(x0, z0, W * cell, H * cell), texel: new THREE.Vector2(1 / W, 1 / H) };
}

// ---------------------------------------------------------------------------------------------
export class Wake {
  constructor() {
    this.size = 128; this.max = 200; this.samples = [];
    this.rt = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, depthBuffer: false });
    this.cam = new THREE.OrthographicCamera(-this.size / 2, this.size / 2, this.size / 2, -this.size / 2, 0.1, 100);
    this.cam.up.set(0, 0, -1);
    this.center = new THREE.Vector2();
    const n = this.max * 2, g = this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.aLat = new THREE.BufferAttribute(new Float32Array(n), 1);
    this.aInfo = new THREE.BufferAttribute(new Float32Array(n * 4), 4); this.aDir = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
    for (const a of [this.aPos, this.aLat, this.aInfo, this.aDir]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aLat', this.aLat); g.setAttribute('aInfo', this.aInfo); g.setAttribute('aDir', this.aDir);
    const idx = [];
    for (let i = 0; i < this.max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx); g.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `attribute float aLat; attribute vec4 aInfo; attribute vec2 aDir; varying float vLat; varying vec4 vInfo; varying vec2 vDir;
        void main(){ vLat = aLat; vInfo = aInfo; vDir = aDir; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `varying float vLat; varying vec4 vInfo; varying vec2 vDir;
        void main(){
          float s = vInfo.x, H = vInfo.y, spd = vInfo.z, age = vInfo.w;
          float y = vLat * H, ay = abs(y), sp = smoothstep(0.7, 5.0, spd), slow = smoothstep(0.3, 1.6, spd);
          float sb = s - 5.4;                                        // metres behind the transom
          // Kelvin arms: one crisp ridge on the outer edge, two fading ridges inside it
          float dprof = 0.0, armFoam = 0.0, fadeS = exp(-s / 46.0);
          for (int k = 0; k < 3; k++) {
            float fk = float(k), c = H - 0.22 - fk * (0.75 + s * 0.035), w = 0.16 + s * 0.011 + fk * 0.05, a = fk < 0.5 ? 1.0 : (fk < 1.5 ? 0.5 : 0.26);
            float e = (ay - c) / w, g = exp(-e * e);
            dprof += a * g * (-2.0 * e / w);
            armFoam += a * g;
          }
          float slopeLat = dprof * 0.034 * fadeS * (0.25 * slow + 0.75 * sp) * sign(y);
          // short transverse rollers between the arms right behind the hull
          float inside = smoothstep(H * 0.9, H * 0.4, ay) * smoothstep(0.0, 2.0, sb) * exp(-sb / 16.0) * sp;
          float slopeFwd = sin(sb * 2.6) * 0.035 * inside;
          vec2 fwd = vec2(-vDir.y, vDir.x);
          vec2 slope = vDir * slopeLat + fwd * slopeFwd;
          // foam: prop churn core + spray sheets leaving both chines + flecks on the arm crest
          float core = smoothstep(-0.4, 0.9, sb) * exp(-pow(ay / (0.5 + sb * 0.085), 2.0)) * exp(-age / 3.2) * max(sp, 0.6 * slow) * 1.7;      // the prop churns white water even at idle speed
          float sheetC = 0.95 + s * 0.2, sheetW = 0.32 + s * 0.085;
          float sheet = exp(-pow((ay - sheetC) / sheetW, 2.0)) * smoothstep(0.8, 2.6, s) * exp(-age / 2.4) * sp * 1.15;
          float crest = armFoam * exp(-s / 9.0) * sp * 0.5;
          float foam = core + sheet + crest;
          float aer = smoothstep(-0.5, 1.2, sb) * exp(-pow(ay / (1.3 + sb * 0.13), 2.0)) * exp(-age / 6.5) * max(sp, 0.5 * slow);
          gl_FragColor = vec4(foam, aer, slope);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh);
  }

  reset() { this.samples.length = 0; }

  update(time, boat) {
    const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw), bx = boat.x + fx * 2.7, bz = boat.z + fz * 2.7, S = this.samples;
    if (boat.speed > 0.15 && (!S.length || Math.hypot(bx - S[0].x, bz - S[0].z) > 0.45)) {
      S.unshift({ x: bx, z: bz, fx, fz, speed: boat.speed, t: time });
      if (S.length > this.max - 1) S.length = this.max - 1;
    }
    while (S.length && time - S[S.length - 1].t > 18) S.pop();
    const P = this.aPos.array, L = this.aLat.array, I = this.aInfo.array, D = this.aDir.array;
    let n = 0, dist = 0, px = bx, pz = bz;
    const put = (x, z, lx, lz, speed, age) => {
      const H = Math.min(0.22 + 0.355 * dist, 30);
      for (let side = -1; side <= 1; side += 2) {
        const k = n++;
        P[k * 3] = x + lx * H * side; P[k * 3 + 1] = 0; P[k * 3 + 2] = z + lz * H * side;
        L[k] = side; I[k * 4] = dist; I[k * 4 + 1] = H; I[k * 4 + 2] = speed; I[k * 4 + 3] = age;
        D[k * 2] = lx; D[k * 2 + 1] = lz;
      }
    };
    put(bx, bz, fz, -fx, Math.max(0, boat.speed), 0);
    for (const s of S) {
      const step = Math.hypot(s.x - px, s.z - pz);
      if (step < 0.05) continue;
      dist += step; px = s.x; pz = s.z;
      put(s.x, s.z, s.fz, -s.fx, s.speed, time - s.t);
    }
    for (const a of [this.aPos, this.aLat, this.aInfo, this.aDir]) a.needsUpdate = true;
    this.geo.setDrawRange(0, Math.max(0, (n / 2 - 1) * 6));
    const texel = this.size / this.rt.width;
    this.center.set(Math.round(boat.x / texel) * texel, Math.round(boat.z / texel) * texel);
    this.cam.position.set(this.center.x, 50, this.center.y); this.cam.lookAt(this.center.x, 0, this.center.y); this.cam.updateMatrixWorld();
  }

  render(renderer) {
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.render(this.scene, this.cam);
  }
}

// ---------------------------------------------------------------------------------------------
const VERT = /* glsl */ `varying vec3 vWorld; varying float vViewZ;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vec4 mv = viewMatrix * w; vViewZ = -mv.z; gl_Position = projectionMatrix * mv; }`;

const FRAG = /* glsl */ `
  uniform sampler2D tScene, tDepth, tRefl, tWake, tRipple, tFoam, tHull, tNoise, tFlow, tShade;
  uniform vec4 uFlowRect, uAmp; uniform vec2 uFlowTexel, uWind, uBoatSpd; uniform float uWindAng, uFleck, uTurb;
  float marsh(vec2 q){ return smoothstep(925.0, 985.0, q.y); }                            // keep in step with marshMask in layout.js
  uniform mat4 uReflVP; uniform vec2 uRes, uHullSize; uniform float uNear, uFar, uTime, uAspect, uFogD, uTanFov;
  uniform vec3 uCam, uSunDir, uSunCol, uFogCol, uAbsorb, uScatter, uFoamCol, uLight; uniform vec4 uWake, uBoat; uniform vec4 uRings[6];
  varying vec3 vWorld; varying float vViewZ;
  float linZ(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }
  void main(){
    vec2 suv = gl_FragCoord.xy / uRes;
    float sceneZ = linZ(texture2D(tDepth, suv).r);
    if (sceneZ < vViewZ - 0.004) discard;                                   // opaque geometry in front of the surface
    vec2 p = vWorld.xz;
    vec2 rel = p - uBoat.xy;
    vec2 loc = vec2(rel.x * uBoat.w - rel.y * uBoat.z, rel.x * uBoat.z + rel.y * uBoat.w);   // boat-local (right, forward)
    vec2 huv = loc / uHullSize + 0.5;
    // dry inside the hull - but only where the thing seen through the surface IS the boat (just under the waterline). Under a lifted bow the ray reaches the bed
    // far below: there the water must stay, or a bright hole opens under the boat.
    if (huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0 && texture2D(tHull, huv).r > 0.5
        && (sceneZ - vViewZ) * abs(uCam.y - vWorld.y) / max(distance(uCam, vWorld), 1e-3) < 0.7) discard;

    vec3 toCam = uCam - vWorld; float dist = length(toCam); vec3 V = toCam / dist;

    // ---- flow field (baked in createWater): current velocity, distance to the bank, exposure to wind ----
    vec2 fuv0 = (p - uFlowRect.xy) / uFlowRect.zw;
    vec4 fl = texture2D(tFlow, fuv0);
    vec2 flow = fl.rg; float fsp = length(flow), shore = fl.b, open = fl.a;
    // ---- surface slope: calm, glassy spring water ----
    // A slow, long swell that makes reflections wobble in soft bands; it is carried downstream by the current (two phases cross-faded).
    // A breath of wind adds slightly finer ripples in drifting patches of open water. No chop.
    float gust = texture2D(tNoise, (p - uWind * uTime * 0.8) * 0.0052).r;
    float breeze = smoothstep(0.45, 0.75, gust) * open;
    float nearF = 1.0 / (1.0 + dist * 0.02);
    float fph = uTime * 0.07, pa = fract(fph), pb = fract(fph + 0.5), wa = 1.0 - abs(pa * 2.0 - 1.0);
    vec2 da = flow * ((pa - 0.5) * 14.3), db = flow * ((pb - 0.5) * 14.3), dr = uWind * uTime;
    vec2 A1 = texture2D(tRipple, (p - da - dr * 0.09) / 15.0, 2.2).rg - 0.5, A2 = texture2D(tRipple, (p - da * 1.15 + dr.yx * 0.06).yx / 6.1 + 0.31, 1.6).gr - 0.5;
    vec2 B1 = texture2D(tRipple, (p - db - dr * 0.09) / 15.0 + 0.53, 2.2).rg - 0.5, B2 = texture2D(tRipple, (p - db * 1.15 + dr.yx * 0.06).yx / 6.1 + 0.77, 1.6).gr - 0.5;
    vec2 slope = (mix(B1, A1, wa) * 0.15 + mix(B2, A2, wa) * 0.045) * uAmp.x;
    vec2 s3 = texture2D(tRipple, (p - dr * 0.3) / 2.3, 0.6).rg - 0.5;
    slope += s3 * (0.004 + 0.05 * breeze) * uAmp.y;
    slope *= 0.35 + 0.65 * nearF;
    // wavelets easing up the banks
    vec2 dsh = vec2(texture2D(tFlow, fuv0 + vec2(uFlowTexel.x, 0.0)).b - texture2D(tFlow, fuv0 - vec2(uFlowTexel.x, 0.0)).b,
                    texture2D(tFlow, fuv0 + vec2(0.0, uFlowTexel.y)).b - texture2D(tFlow, fuv0 - vec2(0.0, uFlowTexel.y)).b);
    vec2 toBank = -normalize(dsh + 1e-5);
    float lap = smoothstep(3.2, 0.5, shore) * smoothstep(0.0, 0.25, shore);
    slope += toBank * cos(shore * 3.6 + uTime * 1.5 + gust * 6.0) * 0.011 * lap * uAmp.w;
    // wake of the boat; slow rings leaving the hull when it sits still
    vec2 wuv = vec2((p.x - uWake.x) / uWake.z + 0.5, 0.5 - (p.y - uWake.y) / uWake.z);
    vec4 wk = vec4(0.0);
    if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) wk = texture2D(tWake, wuv);
    float hd = max(length(loc * vec2(1.0, 0.42)) - 0.9, 0.0);
    slope += normalize(rel + 1e-4) * sin(hd * 4.2 - uTime * 1.8) * exp(-hd * 0.5) * 0.011 * uBoatSpd.y;
    slope += wk.ba;
    for (int i = 0; i < 6; i++) {                                           // rings where an animal breaks the surface
      vec4 rg = uRings[i]; float age = uTime - rg.z;
      if (rg.w > 0.0 && age > 0.0 && age < 10.0) {
        vec2 dv = p - rg.xy; float rr = length(dv), front = age * 0.7;
        float env = exp(-pow((rr - front) / (0.45 + age * 0.25), 2.0)) * exp(-age * 0.35) * rg.w;
        slope += (dv / max(rr, 0.05)) * sin((rr - front) * 7.0) * env * 0.06;
      }
    }
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

    // ---- refraction through the water column ----
    float thick0 = sceneZ - vViewZ;
    vec2 ruv = suv + slope * vec2(1.0, uAspect) * 0.55 * clamp(thick0 * 0.7, 0.0, 1.0) / (1.0 + vViewZ * 0.12);
    float z2 = linZ(texture2D(tDepth, ruv).r);
    if (z2 < vViewZ) { ruv = suv; z2 = sceneZ; }
    vec3 bed = texture2D(tScene, ruv).rgb;
    float thick = max(z2 - vViewZ, 0.0) * dist / vViewZ;                     // metres of water along the view ray
    float down = thick * abs(V.y);                                           // depth of the seen point below the surface
    float aer = clamp(wk.g, 0.0, 1.0);
    float tan = marsh(p);                                                     // tannin-stained river water outside the spring
    vec3 T = exp(-(uAbsorb + tan * vec3(0.25, 0.55, 1.1)) * (thick + down * 1.15));
    float sc = 1.0 - exp(-(uTurb + tan * 0.7 + aer * 2.4) * thick);
    float canopy = texture2D(tShade, (p - uFlowRect.xy) / uFlowRect.zw).r;                 // water under the trees is not lit by the sun: it stays dark and clear
    vec3 body = mix(uScatter, uScatter.g * vec3(0.62, 0.46, 0.2), tan) * uLight;
    vec3 scatter = mix(body * mix(1.0, 0.16, canopy), body * 1.6 + vec3(0.05, 0.11, 0.10), aer);
    vec3 refr = bed * T * (1.0 - sc) * (1.0 - aer * 0.55) + scatter * sc;      // suspended lime scatters light: it veils the bed with jade the further you look through it

    // ---- planar reflection ----
    vec2 vd = normalize(p - uCam.xz);
    float sAlong = dot(slope, vd), sPerp = dot(slope, vec2(-vd.y, vd.x));
    vec4 rc = uReflVP * vec4(vWorld, 1.0);
    vec2 fuv = rc.xy / rc.w * 0.5 + 0.5;
    fuv += vec2(sPerp * abs(V.y) / uAspect, sAlong) * (1.0 / uTanFov);
    vec3 refl = texture2D(tRefl, clamp(fuv, 0.002, 0.998)).rgb;
    refl = min(refl, vec3(0.95));                                             // the mirrored sun disc must not blow out into a white blob
    float cosT = clamp(dot(N, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    vec3 col = mix(refr, refl, F);
    // sun on the water: a soft sheen, and a few sparkles only where the breeze roughens it
    vec3 Hh = normalize(uSunDir + V);
    float glare = pow(max(dot(N, Hh), 0.0), 500.0) * 0.006, spark = pow(max(dot(N, Hh), 0.0), 3000.0) * 0.5 * breeze;
    col += uSunCol * min(glare + spark, 0.03);      // (a stronger glint showed as a white blob beside the boat in the top-down views)

    // ---- foam ----
    float fpat = texture2D(tFoam, p * 0.23).r * 0.62 + texture2D(tFoam, p.yx * 0.071 + 0.31).r * 0.48;
    float fd = clamp(wk.r * 0.75, 0.0, 1.6);
    float foamA = smoothstep(0.0, 0.3, fpat - (1.0 - fd * 1.1)) * smoothstep(0.02, 0.12, fd);
    col = mix(col, uFoamCol * uLight * (0.82 + 0.3 * fpat), clamp(foamA, 0.0, 1.0) * 0.96);
    // a faint wet edge where the water meets the hull; drifting flecks are off by default (uFleck)
    float lip = (1.0 - smoothstep(0.02, 0.1, down)) * smoothstep(0.0, 0.03, thick0) * smoothstep(0.35, 0.05, hd);
    float fk = mix(texture2D(tFoam, (p - db) * 0.37 + 0.5).r, texture2D(tFoam, (p - da) * 0.37).r, wa);
    float fleck = smoothstep(0.8, 0.92, fk) * 0.16 * uFleck * smoothstep(0.12, 0.4, fsp);
    col = mix(col, uFoamCol * uLight * 0.8, clamp(lip * 0.12 + fleck, 0.0, 1.0) * (1.0 - clamp(foamA, 0.0, 1.0)));

    float fog = 1.0 - exp(-uFogD * uFogD * dist * dist);
    col = mix(col, uFogCol, fog);
    col = mix(texture2D(tScene, suv).rgb, col, smoothstep(0.0, 0.035, thick0));   // soft contact with hull / shore
    gl_FragColor = vec4(col, 1.0);
  }`;

export function createWater(sky, noiseTex) {
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const foam = new THREE.TextureLoader().load('/tex/foam.png');
  foam.wrapS = foam.wrapT = THREE.RepeatWrapping; foam.anisotropy = 8; foam.colorSpace = THREE.NoColorSpace;
  const sunL = sky.sunE, flowF = bakeFlow(), windAng = 0.42;
  const u = {
    tScene: { value: null }, tDepth: { value: null }, tRefl: { value: null }, tWake: { value: black }, tRipple: { value: bakeRipples() },
    tFoam: { value: foam }, tHull: { value: black }, tNoise: { value: noiseTex },
    uReflVP: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) }, uHullSize: { value: new THREE.Vector2(2.2, 5.6) },
    uNear: { value: 0.3 }, uFar: { value: 2500 }, uTime: { value: 0 }, uAspect: { value: 1.78 }, uTanFov: { value: 1 },
    uFogD: { value: 0.001 }, uCam: { value: new THREE.Vector3() }, uSunDir: { value: sky.sunDir },
    uSunCol: { value: sky.sunRad }, uLight: { value: new THREE.Vector3(1, 1, 1) },      // uLight: how much light the water body and the foam get at this hour (timeofday.js)
    uFogCol: { value: new THREE.Vector3() },
    uAbsorb: { value: new THREE.Vector3(0.36, 0.12, 0.2) },               // per metre: red dies first, blue survives -> clear pale aqua (new reference)
    uScatter: { value: new THREE.Vector3(0.078, 0.24, 0.168).multiplyScalar(sunL * 0.16) },      // milky jade (calibrated against the 4K reference, tools/watercal.mjs)
    uFoamCol: { value: new THREE.Vector3(0.95, 0.97, 0.95).multiplyScalar(sunL * 0.26) },
    uWake: { value: new THREE.Vector4(0, 0, 128, 0) }, uBoat: { value: new THREE.Vector4(0, 0, 0, 1) },
    uRings: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -100, 0)) },
    tShade: { value: black }, tFlow: { value: flowF.tex }, uFlowRect: { value: flowF.rect }, uFlowTexel: { value: flowF.texel }, uWind: { value: new THREE.Vector2(Math.cos(windAng), Math.sin(windAng)) }, uWindAng: { value: windAng },
    uAmp: { value: new THREE.Vector4(1, 1, 1, 1) }, uBoatSpd: { value: new THREE.Vector2(0, 1) }, uFleck: { value: 0 }, uTurb: { value: 0.1 },      // clear spring water: the bed shows through near the boat (A/B against the reference at 12 s, tools/waterab.mjs)
  };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false });
  const geo = new THREE.PlaneGeometry(2600, 3900); geo.rotateX(-Math.PI / 2); geo.translate((WORLD.minX + WORLD.maxX) / 2, 0, (WORLD.minZ + WORLD.maxZ) / 2);
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.name = 'water';
  let ringI = 0;
  return {
    mesh, uniforms: u,
    addRing(x, z, amp = 1) { u.uRings.value[ringI].set(x, z, u.uTime.value, amp); ringI = (ringI + 1) % 6; },
    setHull(tex, width, length) { u.tHull.value = tex; u.uHullSize.value.set(width, length); },
    flowAt: flowF.at, flowRect: flowF.rect,
    setShade(tex) { u.tShade.value = tex; },
    setBoat(x, z, yaw, speed = 0) { u.uBoat.value.set(x, z, Math.sin(yaw), Math.cos(yaw)); u.uBoatSpd.value.set(speed, 1 - sstep(0.4, 3, Math.abs(speed))); },
    setFrame(f) {
      u.tScene.value = f.scene; u.tDepth.value = f.depth; u.tRefl.value = f.refl; u.uReflVP.value.copy(f.reflVP);
      u.uRes.value.set(f.w, f.h); u.uNear.value = f.camera.near; u.uFar.value = f.camera.far; u.uTime.value = f.time;
      u.uAspect.value = f.camera.aspect; u.uTanFov.value = 2 * Math.tan(THREE.MathUtils.degToRad(f.camera.fov) * 0.5);
      f.camera.getWorldPosition(u.uCam.value);
      if (f.wake) { u.tWake.value = f.wake.rt.texture; u.uWake.value.set(f.wake.center.x, f.wake.center.y, f.wake.size, 0); }
    },
    setFog(color, density) { u.uFogCol.value.set(color.r, color.g, color.b); u.uFogD.value = density; },
  };
}
