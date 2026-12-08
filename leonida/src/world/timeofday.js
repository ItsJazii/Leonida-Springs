// Time of day: day (the reference's own light and photographic sky) / golden hour / dusk / night.
// One call moves the sun (or moon), recolours its light, swaps the sky for that hour's gradient with the photo's clouds lit by it,
// rebuilds the ambient light from that sky, and retunes haze, water and grade. Key L or the pill above the tips cycles through them; ?tod=night starts there.
import * as THREE from 'three';
import { GROUND_ALBEDO } from './sky.js';

const D2R = Math.PI / 180;
// az / el: where the light comes from (compass degrees, 0 = north, 90 = east; elevation above the horizon). sun: colour, E: strength (day = the measured sun).
// zen / hor / glow / cloud: sky radiance at the zenith, at the horizon, added round the sun, on the clouds. env: ambient gain. look: multipliers on the day grade.
export const TIMES = {
  day: { label: 'Day' },
  golden: { label: 'Golden hour', az: 262, el: 12, sun: [1.0, 0.74, 0.46], E: 3.3, zen: [0.2, 0.34, 0.62], hor: [1.05, 0.66, 0.36], glow: [1.8, 0.9, 0.32], cloud: [1.3, 0.85, 0.58], disc: 26,
    env: 1.0, fog: [0.85, 0.7, 0.56], fogK: 0.8, water: [0.85, 0.72, 0.56], look: { exposure: 1.2, sat: 1.08, contrast: 1.0, tint: [1.05, 0.98, 0.92], warm: 2.2 }, lamp: 0 },
  dusk: { label: 'Dusk', az: 288, el: 7, sun: [1.0, 0.62, 0.5], E: 0.5, zen: [0.028, 0.05, 0.14], hor: [0.62, 0.3, 0.2], glow: [1.2, 0.4, 0.14], cloud: [0.36, 0.22, 0.28], disc: 0,
    env: 1.0, fog: [0.2, 0.17, 0.24], fogK: 0.45, water: [0.24, 0.24, 0.3], look: { exposure: 2.4, sat: 0.95, contrast: 0.9, tint: [1.0, 0.97, 1.04], warm: 0.6, lift: [0.012, 0.01, 0.016] }, lamp: 0.6 },
  // Night is DARK: a deep blue sky, trees as dark masses with moonlit edges, dark water carrying the moon, a warm lamp on the boat. The moon stands ahead of the
  // boat's usual heading (south), so its light comes across the water towards the camera. Numbers are set so that on screen the sky is about 10,17,36 at the
  // zenith and 26,38,64 at the horizon, moonlit leaves 20-35, the cream hull 110-130. (Raising exposure to "see more" turns night into a pale foggy day.)
  night: { label: 'Night', az: 205, el: 30, sun: [0.6, 0.74, 1.0], E: 0.75, zen: [0.003, 0.005, 0.014], hor: [0.009, 0.014, 0.03], glow: [0.012, 0.017, 0.03], cloud: [0.014, 0.02, 0.036], disc: 0,
    env: 2.6, fog: [0.006, 0.0095, 0.021], fogK: 0.6, water: [0.035, 0.06, 0.11], look: { exposure: 2.5, sat: 0.8, contrast: 0.84, tint: [0.88, 0.98, 1.16], warm: 0, lift: [0.006, 0.01, 0.022] }, stars: 0.5, lamp: 3.5 },
};
const ORDER = ['day', 'golden', 'dusk', 'night'];
const dirOf = (az, el) => new THREE.Vector3(Math.sin(az * D2R) * Math.cos(el * D2R), Math.sin(el * D2R), -Math.cos(az * D2R) * Math.cos(el * D2R));

/** sky radiance of an hour's gradient in direction d (no clouds, no disc): the same formula as the dome shader, used to build the ambient light */
function skyAt(p, d, sunD) {
  const e = Math.max(d.y, 0), k = Math.pow(e, 0.45), flat = new THREE.Vector3(d.x, Math.max(d.y, 0), d.z).normalize(), sa = Math.max(flat.dot(sunD), 0), g = (Math.pow(sa, 6) * 0.5 + Math.pow(sa, 40) * 1.2) * (1 - e * 0.6);
  const sd = Math.pow(sa, 1.5), c = [0, 1, 2].map((i) => { const away = (p.hor[i] + (p.zen[i] - p.hor[i]) * 0.8) * 1.5, h = away + (p.hor[i] - away) * sd; return h + (p.zen[i] - h) * k + p.glow[i] * g; });
  if (d.y < 0) { const t = Math.min(1, -d.y * 6), sinE = Math.sin(Math.max(p.el, 0) * D2R);                                       // below the horizon: light bounced up from ground and water
    return c.map((v, i) => v * (1 - t) + GROUND_ALBEDO[i] * (p.E * sinE * p.sun[i] / Math.PI + (p.zen[i] + p.hor[i]) * 0.5) * t); }
  return c;
}

export function install(G) {
  const sky = G.sky, scene = G.scene, su = sky.dome.material.uniforms, base = { look: JSON.parse(JSON.stringify(G.look)), sunDir: sky.sunDir.clone(), sunColor: sky.sunColor.clone(), sunE: sky.sunE,
    fog: scene.fog.color.clone(), haze: sky.fogColor.clone(), env: sky.env };
  const envs = { day: sky.env }, pm = new THREE.PMREMGenerator(G.pipe.renderer);
  const envOf = (name) => envs[name] ||= (() => {
    const p = TIMES[name], W = 128, H = 64, data = new Uint16Array(W * H * 4), sunD = dirOf(p.az, Math.max(p.el, 2)), d = new THREE.Vector3(), th = THREE.DataUtils.toHalfFloat;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const el = ((r + 0.5) / H - 0.5) * Math.PI, ph = ((c + 0.5) / W - 0.5) * Math.PI * 2; d.set(Math.cos(ph) * Math.cos(el), Math.sin(el), Math.sin(ph) * Math.cos(el));      // DataTexture rows run bottom-up
      const v = skyAt(p, d, sunD), i = (r * W + c) * 4; data[i] = th(v[0]); data[i + 1] = th(v[1]); data[i + 2] = th(v[2]); data[i + 3] = th(1);
    }
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
    const env = pm.fromEquirectangular(t).texture; t.dispose(); return env;
  })();

  // a warm lamp on the boat for dusk and night (always present, so no shader has to be rebuilt when the hour changes)
  const lamp = new THREE.PointLight(0xffd9a0, 0, 28, 1.6); lamp.position.set(0, 2.3, 0.4); G.boat.group.add(lamp);

  let current = 'day';
  const apply = (name) => {
    if (!TIMES[name]) name = 'day';
    current = name; const p = TIMES[name], day = name === 'day';
    if (day) { sky.sunDir.copy(base.sunDir); sky.sunColor.copy(base.sunColor); sky.sunE = base.sunE; scene.fog.color.copy(base.fog); sky.fogColor.copy(base.haze); }
    else { sky.sunDir.copy(dirOf(p.az, p.el)); sky.sunColor.setRGB(p.sun[0], p.sun[1], p.sun[2]); sky.sunE = p.E; scene.fog.color.setRGB(p.fog[0], p.fog[1], p.fog[2]); sky.fogColor.setRGB(p.hor[0], p.hor[1], p.hor[2]); }
    sky.sun.color.copy(sky.sunColor); sky.sun.intensity = sky.sunE; sky.sunRad.set(sky.sunColor.r, sky.sunColor.g, sky.sunColor.b).multiplyScalar(sky.sunE);
    scene.environment = day ? base.env : envOf(name); scene.environmentIntensity = day ? 1 : p.env;
    su.uTod.value = day ? 0 : 1; su.uStars.value = p.stars || 0;
    if (!day) { su.uZen.value.fromArray(p.zen); su.uHor.value.fromArray(p.hor); su.uGlowC.value.fromArray(p.glow); su.uCloudC.value.fromArray(p.cloud); su.uSunD.value.copy(dirOf(p.az, Math.max(p.el, 2))); su.uDisc.value = p.disc || 0; su.uMoonD.value.copy(sky.sunDir); }
    const L = G.look, b = base.look, k = day ? { exposure: 1, sat: 1, contrast: 1, tint: [1, 1, 1], warm: 1 } : p.look;
    L.exposure = b.exposure * k.exposure; L.sat = b.sat * k.sat; L.contrast = b.contrast * k.contrast; L.tint = b.tint.map((v, i) => v * k.tint[i]); L.warm = (b.warm || 0) * k.warm; L.fog = b.fog * (day ? 1 : p.fogK); L.lift = k.lift ? b.lift.map((v, i) => v + k.lift[i]) : [...b.lift];
    G.water.uniforms.uLight.value.fromArray(day ? [1, 1, 1] : p.water);
    lamp.intensity = day ? 0 : p.lamp;
    G.bakeWaterShade?.();                                    // crowns shade the water from the new direction
    sky.update(G.boat.pos);
    if (pill) pill.textContent = p.label;
    G.onTime?.forEach((f) => f(name, p));
  };
  let pill = null; const tip = document.getElementById('tip');
  if (tip) { pill = document.createElement('div'); pill.id = 'tod'; pill.title = 'Time of day (L)';
    pill.style.cssText = 'position:absolute;right:18px;bottom:44px;padding:5px 14px;border-radius:14px;background:rgba(8,22,24,.62);color:#eafffb;font:600 13px Segoe UI,sans-serif;letter-spacing:.3px;cursor:pointer;pointer-events:auto;user-select:none';
    pill.textContent = 'Day'; pill.addEventListener('click', (e) => { e.stopPropagation(); G.time.next(); }); tip.parentElement.appendChild(pill);
    tip.innerHTML = tip.innerHTML.replace('H hide tips', 'L time of day &nbsp; F frame rate &nbsp; H hide tips');
    const st = document.createElement('style'); st.textContent = 'body.clean #tod{display:none}'; document.head.appendChild(st); }
  G.time = { apply, next: () => apply(ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]), get current() { return current; }, TIMES };
  // frame-rate read-out (key F, or ?fps in the address): top right, updated twice a second
  const fpsEl = document.createElement('div'); fpsEl.style.cssText = 'position:fixed;right:14px;top:10px;padding:3px 9px;border-radius:5px;background:rgba(8,22,24,.62);color:#eafffb;font:600 13px Consolas,monospace;z-index:20;display:none;pointer-events:none';
  document.body.appendChild(fpsEl); let fpsOn = new URLSearchParams(location.search).has('fps'), fpsT = 0; fpsEl.style.display = fpsOn ? 'block' : 'none';
  (G.onStep ||= []).push((dt) => { if (!fpsOn) return; fpsT += dt; if (fpsT > 0.5) { fpsT = 0; fpsEl.textContent = Math.round(G.state.fps) + ' fps'; } });
  const prevKey = G.input.onKey; G.input.onKey = (code) => { if (code === 'KeyL') G.time.next(); else if (code === 'KeyF') { fpsOn = !fpsOn; fpsEl.style.display = fpsOn ? 'block' : 'none'; } else prevKey?.(code); };
  const q = new URLSearchParams(location.search).get('tod'); if (q && TIMES[q]) apply(q);
}
