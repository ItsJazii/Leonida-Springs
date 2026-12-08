// Keyboard / pointer input and the GTA-style orbit chase camera.
import * as THREE from 'three';
import { CEILINGS } from '../world/layout.js';

export class Input {
  constructor() {
    this.keys = new Set(); this.onFirst = null; this.onKey = null;
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.onFirst?.(); if (!e.repeat) this.onKey?.(e.code); this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  state() {
    const k = this.keys, d = (a, b) => (k.has(a) || k.has(b) ? 1 : 0);
    return { throttle: d('KeyW', 'ArrowUp') - d('KeyS', 'ArrowDown'), steer: d('KeyA', 'ArrowLeft') - d('KeyD', 'ArrowRight'), boost: d('ShiftLeft', 'ShiftRight') === 1 };
  }
}

export class ChaseCam {
  constructor(camera, dom) {
    this.camera = camera; this.yawOff = 0; this.pitch = 0.5; this.dist = 9.6; this.manual = false;
    this.follow = 0; this.userPitch = null; this.idle = 9; this.lift = 0;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this._p = new THREE.Vector3(); this._l = new THREE.Vector3();
    let drag = false, lx = 0, ly = 0;
    dom.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener('pointerup', () => { drag = false; });
    dom.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.yawOff -= (e.clientX - lx) * 0.005; this.userPitch = THREE.MathUtils.clamp((this.userPitch ?? this.pitch) + (e.clientY - ly) * 0.004, 0.03, 1.2);
      lx = e.clientX; ly = e.clientY; this.idle = 0;
    });
    dom.addEventListener('wheel', (e) => { this.dist = THREE.MathUtils.clamp(this.dist * (1 + Math.sign(e.deltaY) * 0.08), 4, 16); }, { passive: true });
  }
  target(boat, dt) {
    const sp = Math.abs(boat.speed);
    if (!this.manual) {
      this.idle += dt;
      const auto = THREE.MathUtils.lerp(0.31, 0.24, THREE.MathUtils.smoothstep(sp, 1.5, 7));    // a little higher when idling, low when planing
      if (this.userPitch !== null && this.idle > 4) { this.userPitch += (auto - this.userPitch) * Math.min(1, dt * 0.6); if (Math.abs(this.userPitch - auto) < 0.01) this.userPitch = null; }
      this.pitch = this.userPitch ?? this.pitch + (auto - this.pitch) * Math.min(1, dt * 0.8);
      if (this.idle > 4 && sp > 1) this.yawOff *= Math.exp(-0.7 * dt);
    }
    const yaw = this.follow + this.yawOff, cp = Math.cos(this.pitch), sn = Math.sin(this.pitch);
    const vx = Math.sin(yaw), vz = Math.cos(yaw), lead = 0.6;                    // the boat sits a little below the middle of the frame, as the reference frames it
    this._p.set(boat.pos.x - vx * cp * this.dist, 1.0 + sn * this.dist, boat.pos.z - vz * cp * this.dist);
    this._l.set(boat.pos.x + vx * lead, 1.0 + this.dist * 0.05 + this.lift, boat.pos.z + vz * lead);
    for (const c of CEILINGS) { const ddx = this._p.x - c.cx, ddz = this._p.z - c.cz, cs = Math.cos(c.rot), sn = Math.sin(c.rot), lx = ddx * cs - ddz * sn, lz = ddx * sn + ddz * cs;
      const k = 1 - THREE.MathUtils.smoothstep(Math.hypot(Math.max(Math.abs(lx) - c.hx, 0), Math.max(Math.abs(lz) - c.hz, 0)), 0, 3);
      if (k > 0) this._p.y = Math.min(this._p.y, this._p.y + (c.y - this._p.y) * k); }
    if (this._p.y < 0.6) this._p.y = 0.6;
  }
  snap(boat) { this.follow = boat.yaw; this.target(boat, 0); this.pos.copy(this._p); this.look.copy(this._l); this.apply(); }
  update(dt, boat) {
    let d = boat.yaw - this.follow; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.follow += d * (1 - Math.exp(-(this.manual ? 30 : 2.2) * dt));
    this.target(boat, dt);
    const k = 1 - Math.exp(-(this.manual ? 40 : 7) * dt);
    this.pos.lerp(this._p, k); this.look.lerp(this._l, k); this.apply();
  }
  apply() { this.camera.position.copy(this.pos); this.camera.lookAt(this.look); }
}
