import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Pipeline } from './engine/pipeline.js';
import { createSky } from './world/sky.js';
import { createTerrain, makeNoiseTexture } from './world/terrain.js';
import { createWater, Wake } from './world/water.js';
import { Boat } from './boat/boat.js';
import { ChaseCam, Input } from './game/controls.js';
import { PLACES, routeProgress } from './world/layout.js';
import { CANOPY, sweepCanopy } from './world/canopy.js';
import * as vegetation from './world/vegetation.js';
import * as structures from './world/structures.js';
import * as hud from './game/hud.js';
import * as underwater from './world/underwater.js';
import * as loop from './world/loop.js';
import * as flora from './world/flora.js';
import * as groundcover from './world/groundcover.js';
import * as drift from './world/drift.js';
import * as life from './world/life.js';
import * as timeofday from './world/timeofday.js';
import { startJobs } from './world/scatter.js';
import { preload } from './world/preload.js';

const canvas = document.getElementById('view');
const q = new URLSearchParams(location.search);
const pipe = new Pipeline(canvas, { msaa: q.has('msaa') ? +q.get('msaa') : 4 });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.3, 2600);
camera.layers.enable(1);                       // layer 1 = things that only exist under / on the water surface
const gltf = new GLTFLoader();
const state = { time: 0, started: q.has('play'), frozen: false, frames: 0, fps: 0 };
const G = { pipe, scene, camera, state, THREE, canopy: CANOPY,
  // base look of the spring run (life.js blends it towards the overcast marsh river): grade, haze, sky brightness
  // (fitted against the first 100 s of the long reference with tools/lookfit.mjs + tools/lightstats.py: luminance percentiles, saturation, r/g and b/g per tonal band)
  look: { sat: 0.96, exposure: 1.2, tint: [1.14, 0.98, 0.88], contrast: 1.24, fog: 0.0012, skyGain: 1.0, bloom: 0.75, lift: [0.03, 0.03, 0.012], warm: 0.06, hides: 0.35 } };

preload();                                     // every model starts loading now
G.jobs = startJobs();                         // minimap, ground cover and eelgrass are worked out in background workers from the first moment
// load timing: [what, milliseconds]; the whole list is printed once the first frames are out (`[load] ...`), see tools/boottime.mjs
const LT = G.loadTimes = []; let ltLast = performance.now(); const mark = (what) => { const n = performance.now(); LT.push([what, Math.round(n - ltLast)]); ltLast = n; };
// loading screen (index.html): say what is being built, and give the browser a moment to paint it
const loadEl = document.getElementById('loading'), whatEl = loadEl?.querySelector('.what');
const stage = (text) => { if (whatEl) whatEl.textContent = text; return new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 60); }); };
const STAGES = { vegetation: 'Growing the forest', structures: 'Building docks and bridges', underwater: 'Stocking the river', groundcover: 'Planting the banks', hud: 'Drawing the map' };
async function boot() {
  mark('scripts');
  await stage('Lighting the sky');
  const sky = G.sky = await createSky(scene, pipe.renderer, { shadowSize: q.has('low') ? 2048 : 3072 });
  mark('sky');
  await stage('Shaping the river');
  const noise = makeNoiseTexture();
  const terrain = G.terrain = createTerrain(sky, noise);
  scene.add(terrain.mesh, terrain.mats);
  mark('terrain');
  const water = G.water = createWater(sky, noise);
  water.setFog(scene.fog.color, scene.fog.density);
  const wake = G.wake = new Wake();
  const boat = G.boat = new Boat();
  mark('water');
  await stage('Launching the boat');
  await boat.load(gltf);
  scene.add(boat.group);
  water.setHull(boat.makeHullMask(pipe.renderer), boat.hullSize.x, boat.hullSize.y);
  const input = G.input = new Input();
  const cam = G.cam = new ChaseCam(camera, canvas);
  cam.snap(boat);
  mark('boat');

  for (const [name, m] of [['vegetation', vegetation], ['structures', structures], ['underwater', underwater], ['loop', loop], ['flora', flora], ['groundcover', groundcover], ['drift', drift], ['life', life], ['hud', hud], ['time', timeofday]]) {
    if (STAGES[name]) await stage(STAGES[name]);
    const t0 = performance.now();
    try { await m.install(G); } catch (e) { console.error('module failed', name, e); }
    (G.bootLog ||= []).push(name + ' ' + Math.round(performance.now() - t0) + 'ms'); mark(name);
  }

  // every standard material obeys the canopy map; models that finish loading later are picked up for a while after boot
  sweepCanopy(scene); let sweeps = 24; const sweepT = setInterval(() => { sweepCanopy(scene); if (--sweeps <= 0) clearInterval(sweepT); }, 1500);

  const step = (dt) => {
    state.time += dt;
    const inp = state.started ? input.state() : { throttle: 0, steer: 0, boost: false };
    boat.update(dt, state.time, inp);
    wake.update(state.time, { x: boat.pos.x, z: boat.pos.z, yaw: boat.yaw, speed: boat.speed });
    water.setBoat(boat.pos.x, boat.pos.z, boat.yaw, boat.speed);
    terrain.update(state.time);
    G.onStep?.forEach((f) => f(dt, state.time));
    cam.update(dt, boat);
    sky.update(boat.pos);
  };
  const draw = () => {
    if (pipe.resize()) { camera.aspect = pipe.w / pipe.h; camera.updateProjectionMatrix(); }
    const f = G.camFree;                                   // debug / capture camera: { pos, look, fov, local } (local = boat space)
    if (f) { const p = new THREE.Vector3(...f.pos), l = new THREE.Vector3(...f.look); if (f.local) { boat.group.updateMatrixWorld(true); p.applyMatrix4(boat.group.matrixWorld); l.applyMatrix4(boat.group.matrixWorld); }
      camera.position.copy(p); camera.lookAt(l); }
    const fov = f?.fov ?? 44; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    G.onPreRender?.forEach((fn) => fn(camera));              // last-moment work that depends on where the camera is (which plants are in view)
    pipe.render({ scene, camera, water, wake, time: state.time, onReflection: (on) => G.onReflection?.forEach((f) => f(on)) });
  };
  // ---- debug / capture API ----
  G.goTo = (o) => {
    boat.hold = o.speed ?? null;
    boat.teleport(o.x, o.z, o.yaw, o.speed || 0);
    wake.reset();
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), sp = o.speed || 0;
    if (sp > 0.2) for (let i = 90; i >= 0; i--) {             // lay down a believable trail behind the teleported boat
      const tt = i * 0.12;
      wake.update(state.time - tt, { x: o.x - fx * sp * tt, z: o.z - fz * sp * tt, yaw: o.yaw, speed: sp });
    }
    if (o.cam) Object.assign(cam, o.cam);
    cam.manual = !!o.cam; cam.snap(boat);
  };
  G.redraw = draw;                                         // draw again without advancing time (capture tools)
  G.warp = (sec) => { const n = Math.ceil(sec / (1 / 60)); for (let i = 0; i < n; i++) step(1 / 60); draw(); };
  G.info = () => ({ t: +state.time.toFixed(1), fps: +state.fps.toFixed(1), calls: pipe.renderer.info.render.calls, tris: pipe.renderer.info.render.triangles,
    tex: pipe.renderer.info.memory.textures, geo: pipe.renderer.info.memory.geometries, w: pipe.w, h: pipe.h,
    boat: { x: +boat.pos.x.toFixed(1), z: +boat.pos.z.toFixed(1), yaw: +boat.yaw.toFixed(2), speed: +boat.speed.toFixed(1) }, route: routeProgress(boat.pos.x, boat.pos.z).miles });
  G.start = () => { state.started = true; boat.hold = null; cam.manual = false; document.body.classList.add('playing'); G.onStart?.forEach((f) => f()); };
  input.onFirst = () => { if (!state.started && !q.has('shoot')) G.start(); };
  if (state.started) G.start();

  // (the API above exists before this wait, so nothing that runs during it - the demo's start, a key press - finds it missing)
  // Shaders: the browser compiles them in the background (in parallel) while the loading screen is up, instead of freezing on the first frame.
  await stage('Warming up the graphics card');
  try { await pipe.precompile(scene, camera, water, sky.sun); } catch (e) { console.warn('shader precompile skipped', e); }
  mark('shaders'); G.programsBefore = pipe.renderer.info.programs.length;
  let last = performance.now(), acc = 0, cnt = 0;
  pipe.renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (!state.frozen) step(dt);
    draw();
    if (state.frames < 4) { mark('frame ' + (state.frames + 1)); if (state.frames === 3) { const total = LT.reduce((a, v) => a + v[1], 0);
      try { localStorage.setItem('leonida.load', String(Math.min(90, Math.max(8, performance.now() / 1000)))); } catch (e) { /* private mode */ }
      if (loadEl) { const bar = loadEl.querySelector('.bar i'); bar.style.transition = 'transform .3s ease'; bar.style.transform = 'scaleX(1)'; if (q.has('shoot')) loadEl.remove(); else { loadEl.classList.add('done'); setTimeout(() => loadEl.remove(), 900); } }
      console.log('[load] ' + (total / 1000).toFixed(1) + ' s since scripts started | ' + LT.map((v) => v[0] + ' ' + v[1]).join(', ') + ' | shader programs ' + pipe.renderer.info.programs.length + ' (' + G.programsBefore + ' compiled ahead)' + ', textures ' + pipe.renderer.info.memory.textures); G.loaded = total; } }
    acc += dt; cnt++; if (acc > 0.5) { state.fps = cnt / acc; acc = 0; cnt = 0; }
    state.frames++;
  });
  return true;
}
G.canopyK = CANOPY.k;
G.PLACES = PLACES;                             // for the capture tools
window.__game = G;
G.ready = boot().catch((e) => { console.error('BOOT FAILED', e); throw e; });
