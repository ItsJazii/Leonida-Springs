// Sound. Every buffer is synthesised offline by tools/audio/synth.py and tuned on measurements of the reference sound track
// (4-stroke inline-4 outboard: firing ~38 Hz at idle, ~116 Hz at cruise, ~150 Hz flat out; soft and muffled; quiet woodland ambience).
//   engine = four loops cross-faded and pitch-shifted by firing rate   water = rush by speed + lapping when slow   ambience = two bird / insect / leaf beds
const FIRE = [38, 66, 104, 142];
const FILES = ['engine_0.wav', 'engine_1.wav', 'engine_2.wav', 'engine_3.wav', 'water_rush.wav', 'water_lap.wav', 'amb_a.ogg', 'amb_b.ogg', 'breath.wav', 'splash.wav', 'quack.wav'];

const LEVEL = 0.55;      // master level (the first mix was too loud and busy)
export class Sound {
  constructor(G) { this.G = G; this.muted = false; this.fire = 38; this.last = 0; }
  async start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -15; comp.ratio.value = 3; comp.attack.value = 0.012; comp.release.value = 0.3;
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : LEVEL; this.out.connect(comp); comp.connect(c.destination);
    const bufs = await Promise.all(FILES.map((n) => fetch('/audio/' + n).then((r) => r.arrayBuffer()).then((a) => c.decodeAudioData(a)).catch((e) => { console.warn('audio missing', n, e.message); return null; })));
    this.buf = Object.fromEntries(FILES.map((n, i) => [n.split('.')[0], bufs[i]]));
    const loop = (name, dest) => { const b = this.buf[name]; if (!b) return null; const s = c.createBufferSource(); s.buffer = b; s.loop = true; const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(dest); s.start(0, Math.random() * b.duration); return { s, g }; };
    this.engBus = c.createGain(); this.engBus.gain.value = 0.2; this.engLP = c.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 1200; this.engLP.Q.value = 0.5;
    this.engBus.connect(this.engLP); this.engLP.connect(this.out);
    this.eng = [0, 1, 2, 3].map((i) => loop('engine_' + i, this.engBus));
    this.rush = loop('water_rush', this.out); this.lap = loop('water_lap', this.out); this.amb = [loop('amb_a', this.out), loop('amb_b', this.out)];
    this.ready = true;
  }
  update(t, speed, throttle, boost = false) {
    if (!this.ready) return;
    const c = this.ctx, now = c.currentTime, dt = Math.min(Math.max(t - this.last, 0), 0.1); this.last = t;
    const sp = Math.abs(speed), s = Math.min(sp / 10.5, 1.3), set = (p, v, k = 0.08) => p.setTargetAtTime(v, now, k);
    // revs rise with the throttle before the boat gathers way, then settle with speed
    const target = 38 + 64 * Math.min(sp / 10.5, 1.25) + 34 * Math.max(0, throttle) * (1 - 0.6 * Math.min(sp / 14, 1)) + (boost ? 12 : 0) + (throttle < 0 ? 16 : 0);
    this.fire += (target - this.fire) * Math.min(1, dt * 2.4);
    const f = this.fire;
    for (let i = 0; i < 4; i++) {
      const e = this.eng[i]; if (!e) continue;
      const lo = FIRE[i - 1] ?? -1e9, hi = FIRE[i + 1] ?? 1e9, w = f <= FIRE[i] ? (i === 0 ? 1 : Math.max(0, (f - lo) / (FIRE[i] - lo))) : (i === 3 ? 1 : Math.max(0, 1 - (f - FIRE[i]) / (hi - FIRE[i])));
      set(e.g.gain, Math.sqrt(Math.min(w, 1)), 0.05); set(e.s.playbackRate, f / FIRE[i], 0.05);
    }
    const load = Math.min(1, Math.max(throttle, 0) * 0.6 + sp / 14);
    set(this.engBus.gain, 0.2 + 0.2 * load); set(this.engLP.frequency, 800 + 2600 * load);
    if (this.rush) { set(this.rush.g.gain, 0.24 * Math.pow(s, 1.6)); set(this.rush.s.playbackRate, 0.8 + 0.35 * s); }
    if (this.lap) set(this.lap.g.gain, 0.03 + 0.2 * (1 - Math.min(s * 1.6, 1)), 0.4);
    const duck = 1 - 0.45 * Math.min(s, 1);
    if (this.amb[0]) set(this.amb[0].g.gain, 0.36 * duck, 0.5); if (this.amb[1]) set(this.amb[1].g.gain, 0.26 * duck, 0.5);
  }
  /** one-shot at a world position: quieter with distance, panned by where it is on screen */
  at(name, x, z, gain = 0.6) {
    if (!this.ready || !this.buf[name]) return;
    const c = this.ctx, cam = this.G.camera, dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz), e = cam.matrixWorld.elements;
    const s = c.createBufferSource(); s.buffer = this.buf[name]; s.playbackRate.value = 0.92 + Math.random() * 0.16;
    const g = c.createGain(); g.gain.value = 0.55 * gain / (1 + (d / 9) ** 2); const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, (dx * e[0] + dz * e[2]) / Math.max(d, 1))); s.connect(g); g.connect(p); p.connect(this.out); } else { s.connect(g); g.connect(this.out); }
    s.start();
  }
  mute(m) { this.muted = m; if (this.out) this.out.gain.setTargetAtTime(m ? 0 : LEVEL, this.ctx.currentTime, 0.05); }
  state() { return { ctx: this.ctx?.state, ready: !!this.ready, fire: +this.fire.toFixed(1), loaded: Object.entries(this.buf || {}).filter(([, b]) => b).length, eng: this.eng?.map((e) => +e.g.gain.value.toFixed(2)), bus: +this.engBus?.gain.value.toFixed(2), rush: +this.rush?.g.gain.value.toFixed(2), amb: +this.amb?.[0]?.g.gain.value.toFixed(2) }; }
}
