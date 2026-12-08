// HUD (GTA-style minimap), start card, procedural audio and the "reference run" autopilot.
import { REF_RUN } from './refrun.js';
import { Sound } from './audio.js';
import * as THREE from 'three';
import { WORLD, waterSDF, lawnMask, ROUTE_PTS, ROUTE_LEN, routeProgress, PLACES, runT, NORTH, DEST_I } from '../world/layout.js';

const CSS = `
#map { position: fixed; left: 0.7vw; bottom: 2.6vh; width: 16.8vw; aspect-ratio: 1.8; border-radius: 0.9vw; overflow: hidden;
  box-shadow: 0 0 0 1px rgba(190,240,235,.35), 0 6px 22px rgba(0,0,0,.35); pointer-events: none; }
#map canvas { width: 100%; height: 100%; display: block; }
#badges { position: fixed; left: 0.7vw; bottom: 2.6vh; width: 16.8vw; aspect-ratio: 1.8; pointer-events: none; }
#card { position: fixed; inset: 0; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 9vh; pointer-events: none;
  background: linear-gradient(to top, rgba(4,14,12,.72), rgba(4,14,12,0) 46%); transition: opacity .6s; color: #f3f6f2; }
#card .in { text-align: center; pointer-events: auto; }
#card h1 { margin: 0; font: 700 3.4vw/1 "Segoe UI", system-ui, sans-serif; letter-spacing: .32em; text-shadow: 0 2px 18px rgba(0,0,0,.5); }
#card p { margin: 1.1vh 0 2vh; font: 400 1.05vw/1.5 "Segoe UI", system-ui, sans-serif; opacity: .85; letter-spacing: .04em; }
#card kbd { font: 600 .82vw "Segoe UI", sans-serif; padding: .15em .55em; border: 1px solid rgba(255,255,255,.45); border-radius: .35em; margin: 0 .15em; }
#card button { font: 600 1vw "Segoe UI", sans-serif; letter-spacing: .2em; padding: .9em 2.4em; margin: 0 .5em; border-radius: 99px; cursor: pointer;
  border: 1px solid rgba(255,255,255,.6); background: rgba(255,255,255,.1); color: #fff; backdrop-filter: blur(6px); }
#card button:hover { background: rgba(255,255,255,.24); }
body.playing #card { opacity: 0; } body.playing #card .in { pointer-events: none; }
#tip { position: fixed; right: 1vw; bottom: 2.6vh; font: 500 .78vw "Segoe UI", sans-serif; color: rgba(255,255,255,.7); text-shadow: 0 1px 3px #000; pointer-events: none; opacity: 0; transition: opacity .6s; }
body.playing #tip { opacity: 1; } body.clean #tip { opacity: 0; }`;

function bakeMap(ppm) {
  const w = Math.ceil((WORLD.maxX - WORLD.minX) * ppm), h = Math.ceil((WORLD.maxZ - WORLD.minZ) * ppm);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wx = WORLD.minX + x / ppm, wz = WORLD.minZ + y / ppm, s = waterSDF(wx, wz), i = (y * w + x) * 4;
    if (s < 0) { const k = Math.min(1, -s / 10); d[i] = 40 - k * 14; d[i + 1] = 150 - k * 22; d[i + 2] = 158 - k * 10; }
    else { const l = lawnMask(wx, wz), k = Math.min(1, s / 30); d[i] = 86 + l * 30 - k * 18; d[i + 1] = 156 + l * 14 - k * 22; d[i + 2] = 112 - l * 14 - k * 18; }
    d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  g.fillStyle = 'rgba(214,206,186,.85)';
  for (const p of PLACES.pavilions) g.fillRect((p.x - 8 - WORLD.minX) * ppm, (p.z - 4 - WORLD.minZ) * ppm, 16 * ppm, 9 * ppm);
  return c;
}


export async function install(G) {
  const shoot = new URLSearchParams(location.search).has('shoot'), ui = document.getElementById('ui');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  ui.innerHTML = `<div id="map"><canvas></canvas></div>
    <div id="card"><div class="in"><h1>LEONIDA SPRINGS</h1>
      <p><kbd>W</kbd><kbd>S</kbd> throttle &nbsp; <kbd>A</kbd><kbd>D</kbd> steer &nbsp; <kbd>Shift</kbd> full power &nbsp; drag mouse to look &nbsp; wheel to zoom</p>
      <button id="go">TAKE THE HELM</button><button id="demo">WATCH THE REFERENCE RUN</button></div></div>
    <div id="tip">T reference run &nbsp; R restart &nbsp; M mute &nbsp; H hide tips</div>`;
  if (shoot) document.body.classList.add('playing', 'clean');
  const cv = ui.querySelector('#map canvas'), W = 524, H = 292; cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const PPM = 1.5, map = bakeMap(PPM), snd = G.sound = new Sound(G);
  let demoT = -1, muted = false;
  // The first 100 s of the reference run are locked to the video's timeline, matched frame by frame against "new refrence.mp4":
  // [second, metres past the pavilion bridge, camera yaw offset, pitch deg, distance, look-at lift]. After the last row the run continues on REF_RUN (refrun.js): the reference's own track and camera bearings.
  const BR = routeProgress(...runT(176, 84.2)).t * ROUTE_LEN;        // metres along the route at the pavilion bridge
  const TIMELINE = [[0, -999, 0, 17, 10.3, 0], [3, -999, 0, 17, 10.3, 0], [4.5, -77, 0, 17, 10.3, 0], [8, -69, 0.05, 17, 10.2, 0], [12, -61, 0, 17, 10.2, 0], [16, -52, 0.3, 16.5, 10, 0], [20, -41, -0.45, 16.5, 10, 0],
    [24, -35, -0.6, 16.5, 10, 0], [28, -19, 0, 16, 10, 0.3], [31, -8, 0, 12, 9, 0], [34, 3, 0, 9.5, 7.6, 0.4], [36.3, 13, -0.1, 10, 8, 0.4], [37.3, 16.5, -0.25, 15, 9.6, 0], [40, 27, 0, 16, 10, 0],
    // out on the flats: the camera swings round to the port quarter (48-56 s), manatees round the boat (56-60 s), then astern again for the turn into the
    // algae channel (72-84 s), under the arched footbridge (92 s) and into the cove with the camera off the starboard quarter (96 s)
    [44, 38, 0, 17, 10, 0], [48, 46, 0.7, 22, 8.2, 0], [52, 54, 0.75, 22, 8.2, 0], [56, 62, 0.75, 22, 8.2, 0], [60, 70, -0.15, 27, 8.6, 0], [64, 80, 0.1, 30, 9.2, 0], [68, 91, 0, 27, 10, 0],
    [72, 100, -0.4, 22, 9.6, 0], [76, 106, 0, 18, 10, 0], [80, 112, 0, 16, 10, 0], [84, 118, 0, 15, 10, 0], [88, 124, 0, 14, 9.6, 0], [92, 131, 0, 11, 8.6, 0.5], [96, 146, -0.6, 20, 9, 0], [100, 160, -0.35, 18, 9.6, 0]]
    .map((k) => [k[0], Math.max(0, BR + k[1]), k[2], k[3], k[4], k[5]]);
  const TL_END = TIMELINE[TIMELINE.length - 1][0];
  const timeline = (t) => { let i = 0; while (i < TIMELINE.length - 2 && TIMELINE[i + 1][0] < t) i++; const a = TIMELINE[i], c = TIMELINE[i + 1], u = THREE.MathUtils.clamp((t - a[0]) / (c[0] - a[0]), 0, 1), k = u * u * (3 - 2 * u);
    return { s: a[1] + (c[1] - a[1]) * u, v: (c[1] - a[1]) / (c[0] - a[0]), yawOff: a[2] + (c[2] - a[2]) * k, pitch: a[3] + (c[3] - a[3]) * k, dist: a[4] + (c[4] - a[4]) * k, lift: a[5] + (c[5] - a[5]) * k }; };
  // 104-436 s: where the reference's boat was (metres along the route) and where its camera pointed (compass bearing), every 2 s
  const RUN2 = REF_RUN.map((r) => [r[0], routeProgress(r[1], r[2]).t * ROUTE_LEN, THREE.MathUtils.degToRad(r[3]), r[4], r[5], r[6]]);
  RUN2[0][1] = Math.max(RUN2[0][1], TIMELINE[TIMELINE.length - 1][1] + 1); for (let i = 1; i < RUN2.length; i++) RUN2[i][1] = Math.max(RUN2[i][1], RUN2[i - 1][1]);
  const RUN_END = RUN2[RUN2.length - 1][0], wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const run2 = (t) => { let i = 0; while (i < RUN2.length - 2 && RUN2[i + 1][0] < t) i++; const a = RUN2[i], c = RUN2[i + 1], u = THREE.MathUtils.clamp((t - a[0]) / (c[0] - a[0]), 0, 1);
    return { s: a[1] + (c[1] - a[1]) * u, v: (c[1] - a[1]) / (c[0] - a[0]), bearing: a[2] + wrap(c[2] - a[2]) * u, pitch: a[3] + (c[3] - a[3]) * u, dist: a[4] + (c[4] - a[4]) * u, lift: a[5] + (c[5] - a[5]) * u }; };
  /** where the boat should be at second t of the reference: { s: metres along the route, v: speed } */
  const clock = (t) => { if (t <= TL_END) return timeline(t); const r0 = RUN2[0]; if (t >= r0[0]) return run2(t);
    const a = timeline(TL_END), u = (t - TL_END) / (r0[0] - TL_END); return { s: a.s + (r0[1] - a.s) * u, v: (r0[1] - a.s) / (r0[0] - TL_END) }; };
  const startDemo = () => { G.goTo({ ...PLACES.spawn, speed: 0 }); G.boat.hold = null; G.start(); demoT = 0; G.cam.manual = true; G.tourClock = 0; };
  ui.querySelector('#go').onclick = () => { snd.start(); G.start(); };
  ui.querySelector('#demo').onclick = () => { snd.start(); startDemo(); };
  (G.onStart ||= []).push(() => snd.start());
  G.input.onKey = (code) => {
    if (code === 'KeyT') (demoT < 0 ? startDemo() : (demoT = -1, G.cam.manual = false));
    else if (code === 'KeyR') { demoT = -1; G.cam.manual = false; G.goTo({ ...PLACES.spawn, speed: 0 }); G.boat.hold = null; }
    else if (code === 'KeyM') { muted = !muted; snd.mute(muted); }
    else if (code === 'KeyH') document.body.classList.toggle('clean');
    else if (demoT >= 0 && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) { demoT = -1; G.cam.manual = false; }
  };
  const manual = G.input.state.bind(G.input);
  G.input.state = () => {
    if (demoT < 0) return manual();
    const b = G.boat, rp = routeProgress(b.pos.x, b.pos.z), tgt = ROUTE_PTS[Math.min(rp.index + (demoT < TL_END ? 4 : 8), ROUTE_PTS.length - 1)];   // short look-ahead where the run is matched to the video, so the boat keeps to its line
    let e = Math.atan2(tgt.x - b.pos.x, tgt.z - b.pos.z) - b.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
    let want = 0;
    if (demoT < RUN_END && !rp.arrived) { const c = clock(demoT); want = THREE.MathUtils.clamp(c.v + (c.s - rp.t * ROUTE_LEN) * 0.7, 0, demoT < TL_END ? 11 : 19); }
    return { throttle: THREE.MathUtils.clamp((want - b.speed) * 0.8, -1, 1), steer: THREE.MathUtils.clamp(e * 2.4, -1, 1), boost: want > 9, top: Math.max(10.5, Math.min(19, want + 1.5)) };
  };
  const icon = (x, y, kind) => {
    g.save(); g.translate(x, y);
    if (kind === 'N') { g.fillStyle = '#0c0f10'; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '700 11px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 0, 1); }
    else if (kind === 'pin') { g.fillStyle = '#35f0dc'; g.strokeStyle = '#063a3a'; g.lineWidth = 2; g.beginPath(); g.arc(0, -4, 7, Math.PI, 0); g.lineTo(0, 9); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#063a3a'; g.beginPath(); g.arc(0, -4, 2.6, 0, 7); g.fill(); }
    else { g.fillStyle = '#b79cf5'; g.strokeStyle = '#2a1d4d'; g.lineWidth = 2; g.beginPath(); g.roundRect(-8, -6.5, 16, 13, 3); g.fill(); g.stroke(); g.fillStyle = '#2a1d4d'; g.fillRect(-5, -2.5, 10, 2); g.fillRect(-5, 1.5, 10, 2); }
    g.restore();
  };
  (G.onStep ||= []).push((dt, t) => {
    const b = G.boat, cam = G.cam;
    if (demoT >= 0) { demoT += dt;
      // camera on the reference's clock: hand-matched framings for the first 100 s, then the reference camera's own compass bearing
      const tl = timeline(Math.min(demoT, TL_END)); let yo = tl.yawOff, pd = tl.pitch, ds = tl.dist, lf = tl.lift;
      if (demoT > TL_END) { const r = run2(Math.min(Math.max(demoT, RUN2[0][0]), RUN_END)), m = THREE.MathUtils.smoothstep(demoT, TL_END, RUN2[0][0] + 2);
        yo = tl.yawOff + wrap(wrap(Math.PI - r.bearing - cam.follow) - tl.yawOff) * m; pd = tl.pitch + (r.pitch - tl.pitch) * m; ds = tl.dist + (r.dist - tl.dist) * m; lf = tl.lift + (r.lift - tl.lift) * m; }
      cam.yawOff = yo; cam.pitch = THREE.MathUtils.degToRad(pd); cam.dist = ds; cam.lift = lf; } else if (cam.lift) cam.lift = 0;
    snd.update(t, b.speed, b.throttle, G.input?.state().boost);
    const rp = routeProgress(b.pos.x, b.pos.z), cy = cam.follow + cam.yawOff, rot = cy - Math.PI, zoom = 1.9, px = W * 0.5, py = H * 0.74;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#2a8f96'; g.fillRect(0, 0, W, H);
    g.translate(px, py); g.rotate(rot); g.scale(zoom, zoom); g.translate(-b.pos.x, -b.pos.z);
    g.globalAlpha = 0.92; g.drawImage(map, WORLD.minX, WORLD.minZ, map.width / PPM, map.height / PPM); g.globalAlpha = 1;
    g.lineCap = 'butt'; g.lineJoin = 'round'; g.setLineDash([5.5, 2.2]);
    const path = () => { g.beginPath(); for (let i = rp.index; i <= Math.max(DEST_I, rp.index); i++) { const p = ROUTE_PTS[i]; if (i === rp.index) g.moveTo(p.x, p.z); else g.lineTo(p.x, p.z); } };
    if (!rp.passed) { path(); g.strokeStyle = 'rgba(8,70,72,.55)'; g.lineWidth = 6.4; g.stroke(); path(); g.strokeStyle = '#3ff3e2'; g.lineWidth = 4.2; g.stroke(); } g.setLineDash([]);
    const proj = (x, z) => { const dx = (x - b.pos.x) * zoom, dz = (z - b.pos.z) * zoom, c = Math.cos(rot), s = Math.sin(rot); return [px + dx * c - dz * s, py + dx * s + dz * c]; };
    g.setTransform(1, 0, 0, 1, 0, 0);
    const edge = (x, y, pad) => { const cx = W / 2, cyy = H / 2, vx = x - cx, vy = y - cyy, k = Math.min((cx - pad) / Math.max(Math.abs(vx), 1e-3), (cyy - pad) / Math.max(Math.abs(vy), 1e-3), 1); return [cx + vx * k, cyy + vy * k]; };
    const gr = g.createLinearGradient(0, 0, 0, H * 0.5); gr.addColorStop(0, 'rgba(150,235,230,.28)'); gr.addColorStop(1, 'rgba(150,235,230,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.5);
    for (const p of [PLACES.pavilions[1], PLACES.tower, PLACES.gazebo]) { const q = edge(...proj(p.x, p.z), 14); icon(q[0], q[1], 'poi'); }
    const end = PLACES.dest; if (!rp.passed) { const q = edge(...proj(end.x, end.z), 14); icon(q[0], q[1], 'pin'); }
    { const q = edge(...proj(b.pos.x + NORTH[0] * 4000, b.pos.z + NORTH[1] * 4000), 11); icon(q[0], q[1], 'N'); }
    g.fillStyle = 'rgba(12,16,18,.88)'; g.beginPath(); g.arc(px, py, 13, 0, 7); g.fill();
    g.save(); g.translate(px, py); g.rotate(-(b.yaw - cy)); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6.5); g.lineTo(0, 3.2); g.lineTo(-6, 6.5); g.closePath(); g.fill(); g.restore();
    g.font = '600 21px Segoe UI, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,40,44,.55)'; g.fillStyle = '#f4fffd';
    const txt = rp.passed ? '' : rp.miles < 0.1 ? Math.round(rp.miles * 5280) + ' ft' : rp.miles.toFixed(2) + ' mi'; g.strokeText(txt, 14, 10); g.fillText(txt, 14, 10);      // feet for the last tenth of a mile, like the reference
  });
  if (new URLSearchParams(location.search).has('demo')) setTimeout(startDemo, 0);   // G.goTo / G.start are defined right after the modules install
}
