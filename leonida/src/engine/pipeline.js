// Linear-HDR frame pipeline:
//   wake field -> planar reflection -> scene (MSAA, colour+depth) -> water composite (refraction + reflection)
//   -> bloom -> ACES tone map + grade -> canvas
import * as THREE from 'three';

const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const FS_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsMaterial(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
}

const BLOOM_DOWN = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
  void main(){
    vec3 c = texture2D(tSrc, vUv).rgb * 0.5;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 0.125;
    c += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb * 0.125;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb * 0.125;
    c += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb * 0.125;
    if (uThreshold > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= clamp((l - uThreshold) / max(l, 1e-4), 0.0, 1.0); c = min(c, vec3(40.0)); }
    gl_FragColor = vec4(c, 1.0);
  }`;
const BLOOM_UP = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel;
  void main(){
    vec3 c = vec3(0.0);
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb;
    c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
    c = c * 0.125 + (texture2D(tSrc, vUv + uTexel * vec2(-0.7, -0.7)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.7, -0.7)).rgb
      + texture2D(tSrc, vUv + uTexel * vec2(-0.7, 0.7)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.7, 0.7)).rgb) * 0.125;
    gl_FragColor = vec4(c + texture2D(tAdd, vUv).rgb, 1.0);
  }`;
const FINAL = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tBloom; uniform float uBloom, uExposure, uTime, uSat, uContrast, uVignette, uGrain, uWarm, uHiDes;
  uniform vec3 uLift, uGain, uTint;
  vec3 aces(vec3 v){
    v = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v;
    vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; v = a / b;
    v = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * v;
    return clamp(v, 0.0, 1.0);
  }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec3 c = texture2D(tColor, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
    c *= uExposure * uTint;
    c = aces(c);
    c = pow(c, vec3(1.0 / 2.2));                       // display-referred from here
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uSat);
    c = (c - 0.5) * uContrast + 0.5;
    c = c * uGain + uLift * (1.0 - c);
    { float lw = dot(c, vec3(0.2126, 0.7152, 0.0722)); c.r *= 1.0 + uWarm * smoothstep(0.0, 0.1, lw) * (1.0 - smoothstep(0.24, 0.52, lw)); }   // golden mid-tones (sunlit leaves, grass), neutral highlights
    { float lh = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(c, vec3(lh), uHiDes * smoothstep(0.22, 0.7, lh)); }      // highlights lose colour, as on film
    float d = distance(vUv, vec2(0.5));
    c *= 1.0 - uVignette * smoothstep(0.35, 0.95, d);
    c += (hash(vUv * 913.0 + fract(uTime) * 71.0) - 0.5) * uGrain;
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;
const COPY = /* glsl */ `varying vec2 vUv; uniform sampler2D tSrc; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }`;

export class Pipeline {
  constructor(canvas, { msaa = 4 } = {}) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;      // (three r184 turns PCFSoft into this on the first frame anyway; asking for it up front lets the shaders compiled ahead of time be the ones that are used)
    r.info.autoReset = false;
    r.autoClear = true;
    this.msaa = msaa;
    this.scale = 1;
    this.maxDpr = 1.5;
    this.grade = { exposure: 1.06, bloom: 0.4, sat: 0.96, contrast: 1.2, vignette: 0.22, grain: 0.012, warm: 0, hides: 0,
      lift: new THREE.Vector3(0, 0, 0), gain: new THREE.Vector3(1, 1, 1), tint: new THREE.Vector3(1.08, 1.0, 0.88) };
    this.reflCam = new THREE.PerspectiveCamera();
    this.reflCam.layers.set(0);
    this.reflPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.04);
    this.noClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e7);      // cuts nothing. The main pass carries it so that it uses the SAME shader programs as the reflection pass (half as many to compile at load)
    this.reflVP = new THREE.Matrix4();
    this.compScene = new THREE.Scene();
    this.copyMat = fsMaterial(COPY, { tSrc: { value: null } });
    const copy = new THREE.Mesh(TRI, this.copyMat); copy.frustumCulled = false; copy.renderOrder = 0;
    this.compScene.add(copy);
    this.fsScene = new THREE.Scene(); this.fsMesh = new THREE.Mesh(TRI, this.copyMat); this.fsMesh.frustumCulled = false; this.fsScene.add(this.fsMesh);
    this.fsCam = new THREE.Camera();
    this.downMat = fsMaterial(BLOOM_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
    this.upMat = fsMaterial(BLOOM_UP, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.finalMat = fsMaterial(FINAL, { tColor: { value: null }, tBloom: { value: null }, uBloom: { value: 0.3 }, uExposure: { value: 1 }, uTime: { value: 0 },
      uSat: { value: 1 }, uContrast: { value: 1 }, uWarm: { value: 0 }, uHiDes: { value: 0 }, uVignette: { value: 0.2 }, uGrain: { value: 0.01 },
      uLift: { value: this.grade.lift }, uGain: { value: this.grade.gain }, uTint: { value: this.grade.tint } });
    this.w = 0; this.h = 0;
    this._v = new THREE.Vector3(); this._t = new THREE.Vector3(); this._u = new THREE.Vector3();
    this.resize();
  }

  resize() {
    const cw = Math.max(1, this.canvas.clientWidth | 0), ch = Math.max(1, this.canvas.clientHeight | 0);
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr) * this.scale;
    const w = Math.max(2, Math.round(cw * dpr)), h = Math.max(2, Math.round(ch * dpr));
    if (w === this.w && h === this.h) return false;
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    for (const k of ['sceneRT', 'reflRT', 'compRT']) this[k]?.dispose();
    (this.bloomRT || []).forEach((t) => t.dispose());
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.msaa, depthTexture });
    this.reflRT = new THREE.WebGLRenderTarget(Math.round(w * 0.5), Math.round(h * 0.5), { type: THREE.HalfFloatType });
    this.compRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloomRT = [];
    let bw = w, bh = h;
    for (let i = 0; i < 6; i++) {
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
      this.bloomRT.push(new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType, depthBuffer: false }));
      this.bloomRT.push(new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    return true;
  }

  /** compile the shader programs before the first frame, without blocking the page (the driver compiles them in parallel, KHR_parallel_shader_compile).
   *  Each group is compiled under the very state its pass will use (render target, clipping), so these are the programs the frame asks for. */
  async precompile(scene, camera, water, sun) {
    const r = this.renderer, empty = new THREE.Scene(), jobs = []; this.resize();
    const state = (target, planes) => { r.clippingPlanes = planes; r.setRenderTarget(target); r.render(empty, camera); };
    // main pass and water reflection (they share programs: both carry one clipping plane)
    state(this.sceneRT, [this.noClip]); jobs.push(r.compileAsync(scene, camera));
    // the water surface itself (a large shader), drawn in the composite pass
    if (water) { if (water.mesh.parent !== this.compScene) this.compScene.add(water.mesh); state(this.compRT, []); jobs.push(r.compileAsync(this.compScene, camera)); }
    // shadow pass: every shadow caster's depth program, on stand-ins that share the real meshes' geometry. The depth material is set up exactly as three's
    // shadow pass will set it up (WebGLShadowMap getDepthMaterial), so the program compiled here is the one that pass asks for.
    if (sun) { const tmp = new THREE.Scene(), seen = new Set(), FLIP = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
      scene.traverse((o) => { const m = o.material; if (!o.isMesh || !o.castShadow || !m || Array.isArray(m)) return;
        const cut = !!(m.alphaToCoverage || (m.map && m.alphaTest > 0)), g = o.geometry.attributes;
        const k = (o.customDepthMaterial ? o.customDepthMaterial.uuid : 'std' + (cut ? m.map.uuid : '')) + '|' + m.side + (m.shadowSide ?? '') + '|' + (o.isInstancedMesh ? 'i' : '') + (o.instanceColor ? 'c' : '') + (o.isSkinnedMesh ? 's' : '') + '|' + Object.keys(g).sort().join(',');
        if (seen.has(k)) return; seen.add(k);
        const d = o.customDepthMaterial || new THREE.MeshDepthMaterial();
        d.side = m.shadowSide != null ? m.shadowSide : FLIP[m.side]; d.alphaMap = m.alphaMap; d.alphaTest = m.alphaToCoverage === true ? 0.5 : m.alphaTest; d.map = m.map;
        let px; if (o.isInstancedMesh) { px = new THREE.InstancedMesh(o.geometry, d, 1); px.instanceColor = o.instanceColor; } else if (o.isSkinnedMesh) { px = new THREE.SkinnedMesh(o.geometry, d); px.bind(o.skeleton, o.bindMatrix); } else px = new THREE.Mesh(o.geometry, d);
        px.frustumCulled = false; tmp.add(px); });
      state(this.sceneRT, []); const fog = scene.fog; scene.fog = null;      // (the shadow pass draws with the scene's lights but without its fog)
      jobs.push(r.compileAsync(tmp, sun.shadow.camera, scene)); scene.fog = fog; }
    await Promise.all(jobs);
    r.clippingPlanes = []; r.setRenderTarget(null);
  }

  _pass(mat, target) {
    this.fsMesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  /** frame = { scene, camera, water, wake, time } ; water exposes .mesh, .setFrame(), optional .beforeReflection */
  render(frame) {
    const r = this.renderer, { scene, camera, water, wake, time } = frame;
    r.info.reset();
    camera.updateMatrixWorld();
    if (wake) wake.render(r);

    // ---- planar reflection (mirror camera across y = 0) ----
    const rc = this.reflCam;
    rc.fov = camera.fov; rc.aspect = camera.aspect; rc.near = camera.near; rc.far = camera.far; rc.updateProjectionMatrix();
    camera.getWorldPosition(this._v); camera.getWorldDirection(this._t); this._u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    rc.position.set(this._v.x, -this._v.y, this._v.z);
    rc.up.set(this._u.x, -this._u.y, this._u.z);
    rc.lookAt(this._v.x + this._t.x, -(this._v.y + this._t.y), this._v.z + this._t.z);
    rc.updateMatrixWorld();
    this.reflVP.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);
    frame.onReflection?.(true);
    r.clippingPlanes = [this.reflPlane];
    r.setRenderTarget(this.reflRT);
    r.render(scene, rc);
    r.clippingPlanes = [this.noClip];
    frame.onReflection?.(false);
    const autoShadow = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;   // reuse this frame's shadow map

    // ---- main scene (everything but the water surface) ----
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    r.shadowMap.autoUpdate = autoShadow;
    r.clippingPlanes = [];

    // ---- water composite ----
    if (water) {
      water.setFrame({ scene: this.sceneRT.texture, depth: this.sceneRT.depthTexture, refl: this.reflRT.texture, reflVP: this.reflVP,
        camera, w: this.w, h: this.h, time, wake });
      if (water.mesh.parent !== this.compScene) this.compScene.add(water.mesh);
    }
    this.copyMat.uniforms.tSrc.value = this.sceneRT.texture;
    r.setRenderTarget(this.compRT);
    r.render(this.compScene, camera);

    // ---- bloom ----
    const B = this.bloomRT, n = B.length / 2;
    let src = this.compRT;
    for (let i = 0; i < n; i++) {
      const dst = B[i * 2];
      this.downMat.uniforms.tSrc.value = src.texture;
      this.downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.downMat.uniforms.uThreshold.value = i === 0 ? 0.85 : 0;
      this._pass(this.downMat, dst); src = dst;
    }
    let acc = B[(n - 1) * 2];
    for (let i = n - 2; i >= 0; i--) {
      const dst = B[i * 2 + 1];
      this.upMat.uniforms.tSrc.value = acc.texture; this.upMat.uniforms.tAdd.value = B[i * 2].texture;
      this.upMat.uniforms.uTexel.value.set(1 / acc.width, 1 / acc.height);
      this._pass(this.upMat, dst); acc = dst;
    }

    // ---- tone map + grade ----
    const g = this.grade, u = this.finalMat.uniforms;
    u.tColor.value = this.compRT.texture; u.tBloom.value = acc.texture; u.uBloom.value = g.bloom / n; u.uExposure.value = g.exposure;
    u.uTime.value = time; u.uSat.value = g.sat; u.uContrast.value = g.contrast; u.uVignette.value = g.vignette; u.uGrain.value = g.grain; u.uWarm.value = g.warm; u.uHiDes.value = g.hides || 0;
    this._pass(this.finalMat, null);
  }
}
