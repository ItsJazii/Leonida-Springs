// Player skiff: Tripo hull + outboard + rigged driver, simple planing-hull handling.
import { glb } from '../world/preload.js';
import * as THREE from 'three';
import { PLACES, collide } from '../world/layout.js';

export const HULL_LEN = 5.4;

export class Boat {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'boat';
    this.tilt = new THREE.Group(); this.group.add(this.tilt);
    this.motorPivot = new THREE.Group(); this.tilt.add(this.motorPivot);
    this.driverRoot = new THREE.Group(); this.tilt.add(this.driverRoot);
    this.pos = new THREE.Vector3(PLACES.spawn.x, 0, PLACES.spawn.z);
    this.vel = new THREE.Vector3(); this.yaw = PLACES.spawn.yaw; this.speed = 0;
    this.steer = 0; this.throttle = 0; this.roll = 0; this.pitch = 0; this.hold = null;
    this.hullSize = new THREE.Vector2(2.2, HULL_LEN);
    this.sync();
  }

  async load(loader) {
    const [hullG, motorG, driverG] = await Promise.all([
      glb('/models/boat-hull.glb'), glb('/models/outboard-motor.glb'), glb('/models/driver-anim.glb')]);
    const fit = (obj, axis, size) => {
      const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3());
      obj.scale.multiplyScalar(size / s[axis]); obj.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(obj);
    };
    const tune = (root, env = 1) => root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (!o.material?.transparent) o.renderOrder = -100;      // drawn first: the boat hides a good part of the picture behind it
      const m = o.material; m.envMapIntensity = env;
      if (m.map) m.map.anisotropy = 8;
    });
    // hull: raw model runs along X with the bow at -X -> turn bow to +Z
    const hull = this.hull = hullG.scene; hull.rotation.y = Math.PI / 2;
    let b = fit(hull, 'z', HULL_LEN); const c = b.getCenter(new THREE.Vector3());
    this.draft = 0.2;
    hull.position.set(-c.x, -b.min.y - this.draft, -c.z); tune(hull);
    // livery as in the reference: cream hull with terracotta bands (the generated texture has navy and red ones)
    hull.traverse((o) => { if (!o.isMesh || !o.material.map) return; o.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
      { vec3 c = diffuseColor.rgb; float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), sat = (mx - mn) / max(mx, 1e-3);
        float navy = smoothstep(0.2, 0.4, sat) * step(c.r * 1.25, min(c.g, c.b)) * (1.0 - smoothstep(0.3, 0.45, mx));      // the slate band of the generated texture
        float red = smoothstep(0.45, 0.7, sat) * step(c.g * 1.7, c.r) * step(c.b * 1.5, c.r);
        c = mix(c, vec3(0.62, 0.27, 0.085) * (0.6 + mx * 2.2), navy); c = mix(c, vec3(0.66, 0.25, 0.07) * (0.45 + mx * 1.1), red);
        diffuseColor.rgb = mix(c, c * vec3(1.0, 0.965, 0.87), 1.0 - max(navy, red)); }`); }; o.material.customProgramCacheKey = () => 'hull-livery'; });
    this.tilt.add(hull);
    b = new THREE.Box3().setFromObject(hull);
    this.hullSize.set((b.max.x - b.min.x) * 1.02, (b.max.z - b.min.z) * 1.02);
    this.hullBox = b;
    this.fitHelm(hull);
    // outboard
    const motor = this.motor = motorG.scene;
    b = fit(motor, 'y', 1.26); const mc = b.getCenter(new THREE.Vector3());
    motor.position.set(-mc.x, -mc.y, -b.max.z + 0.1); tune(motor, 1.1);
    motor.traverse((o) => { if (o.isMesh) o.material.color.setScalar(2.3); });
    this.motorPivot.position.set(0, 0.32, this.hullBox.min.z + 0.1);
    this.motorPivot.add(motor);
    // driver
    const driver = this.driver = driverG.scene; driver.rotation.y = -Math.PI / 2;
    b = fit(driver, 'y', 1.78); const dc = b.getCenter(new THREE.Vector3());
    driver.position.set(-dc.x, -b.min.y, -dc.z); tune(driver, 0.9);
    this.driverRoot.position.set(0.07, 0.11, -1.1);          // feet on the deck (y 0.11), behind the wheel, in front of the leaning-post seat
    driver.traverse((o) => { if (o.isMesh) o.material.envMapIntensity = 1.25; });
    this.driverRoot.add(driver);
    const B = this.bones = {}; driver.traverse((o) => { if (o.isBone) { B[o.name] = o; o.userData.rest = o.quaternion.clone(); } });
    // Tripo retargeted clips (idle / walk / dive): rotations only, so nothing stretches or drifts off the deck
    this.mixer = new THREE.AnimationMixer(driver); this.actions = {};
    for (const c of driverG.animations) { c.tracks = c.tracks.filter((t) => t.name.endsWith('.quaternion') && !/_(Index|Mid|Ring|Pinky|Thumb)\d|_Hand\./.test(t.name)); this.actions[c.name] = this.mixer.clipAction(c); }
    this.actions.idle?.play(); this.driverClips = driverG.animations;
    this.setupHands();
    // where the soles are in the bind pose: ankle height above the floor, stance, and the foot's flat-on-the-floor orientation
    this.deckY = this.driverRoot.position.y; this.group.updateMatrixWorld(true); this.feet = {};
    const tInv = new THREE.Matrix4().copy(this.tilt.matrixWorld).invert(), tqi = this.tilt.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const sd of ['L', 'R']) { const f = B[sd + '_Foot']; if (!f) continue; const fp = f.getWorldPosition(new THREE.Vector3()).applyMatrix4(tInv);
      this.feet[sd] = { h: fp.y - this.deckY, x: fp.x - this.driverRoot.position.x, z: fp.z - this.driverRoot.position.z, q: tqi.clone().multiply(f.getWorldQuaternion(new THREE.Quaternion())) }; }
    this.addFlag();
  }

  /** The generated hull leaves ~20 cm between seat and wheel and has a tiny fused wheel on the port side of the console.
   *  Slide the leaning-post seat 26 cm aft, flatten the fused wheel, and mount a real stainless wheel that turns. */
  fitHelm(hull) {
    const S = 0.26, sm = THREE.MathUtils.smoothstep;
    const wz = (z) => (z > -0.99 ? 0 : z > -1.05 ? (-0.99 - z) / 0.06 : z > -1.66 ? 1 : z > -1.94 ? (z + 1.94) / 0.28 : 0);
    this.group.updateMatrixWorld(true);
    hull.traverse((o) => {
      if (!o.isMesh) return;
      const rel = new THREE.Matrix4().copy(this.tilt.matrixWorld).invert().multiply(o.matrixWorld), inv = rel.clone().invert(), p = o.geometry.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(rel); let ch = true;
        if (v.y > 0.07 && v.y < 0.2) v.z -= S * wz(v.z) * sm(v.x, -0.53, -0.45) * (1 - sm(v.x, 0.42, 0.5));           // deck under the seat stretches with it
        else if (v.y >= 0.2 && v.y < 1.1 && v.x > -0.47 && v.x < 0.44 && v.z > -1.68 && v.z < -1.01) v.z -= S;         // the seat itself
        else if (v.z < -0.765 && v.z > -1.0 && v.x > 0.02 && v.x < 0.45 && v.y > 0.88 && v.y < 1.28) v.z = -0.765 + (v.z + 0.765) * 0.2;   // fused wheel -> a boss on the dash
        else ch = false;
        if (ch) { v.applyMatrix4(inv); p.setXYZ(i, v.x, v.y, v.z); }
      }
      p.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 1, roughness: 0.22, envMapIntensity: 1.3 }), R = 0.17;
    const pivot = this.wheelPivot = new THREE.Group(); pivot.position.set(0.22, 1.05, -0.835); pivot.rotation.x = Math.PI + 0.44;      // +z of the pivot points aft and up, at the driver
    const wheel = this.wheel = new THREE.Group(); pivot.add(wheel);
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(R, 0.0125, 12, 48), steel));
    for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, R, 8), steel); sp.position.set(Math.sin(i * 2.094) * R / 2, -Math.cos(i * 2.094) * R / 2, -0.012); sp.rotation.z = i * 2.094; wheel.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.05, 20), steel); hub.rotation.x = Math.PI / 2; hub.position.z = -0.03; wheel.add(hub);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 10), steel); shaft.rotation.x = Math.PI / 2; shaft.position.z = -0.08; pivot.add(shaft);
    pivot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.tilt.add(pivot); this.wheelR = R;
  }

  /** each hand's own frame, read from the bind pose: where the fingers point and which way the palm faces (in hand-bone space) */
  setupHands() {
    const B = this.bones; this.hands = {};
    for (const s of ['L', 'R']) {
      const mid = B[s + '_Mid1'], idx = B[s + '_Index1'], pky = B[s + '_Pinky1'], th = B[s + '_Thumb1']; if (!mid || !idx || !pky || mid.parent !== B[s + '_Hand']) continue;
      const dir = mid.position.clone().normalize(), across = idx.position.clone().sub(pky.position).normalize(), palm = new THREE.Vector3().crossVectors(dir, across).normalize();
      if (th && palm.dot(th.position.clone().addScaledVector(dir, -th.position.dot(dir))) < 0) palm.negate();          // the thumb root sits on the palm side
      this.hands[s] = { dir, palm, fingers: ['Index', 'Mid', 'Ring', 'Pinky'].map((f) => [1, 2, 3].map((j) => B[`${s}_${f}${j}`])) };
    }
  }
  /** close a hand round a bar: `point` on the bar, `bar` its direction, `approach` points from the bar to the back of the hand */
  grip(s, point, bar, approach, pole, curl = 1) {
    const B = this.bones, H = this.hands?.[s], hand = B[s + '_Hand']; if (!H) return this.arm(s, point, pole);
    const palmD = approach.clone().negate().addScaledVector(bar, approach.dot(bar)).normalize();                       // the palm faces the bar
    const dirD = new THREE.Vector3().crossVectors(bar, palmD).normalize(); if (dirD.dot(point.clone().sub(B[s + '_Upperarm'].getWorldPosition(new THREE.Vector3()))) < 0) dirD.negate();
    this.arm(s, point.clone().addScaledVector(dirD, -0.078).addScaledVector(palmD, -0.022), pole);                       // the wrist sits behind and above the bar
    const wq = hand.getWorldQuaternion(new THREE.Quaternion()), q1 = new THREE.Quaternion().setFromUnitVectors(H.dir.clone().applyQuaternion(wq).normalize(), dirD);
    const p1 = H.palm.clone().applyQuaternion(wq).applyQuaternion(q1); p1.addScaledVector(dirD, -p1.dot(dirD)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(p1, palmD).multiply(q1).multiply(wq);
    hand.quaternion.copy(hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); hand.updateMatrixWorld(true);
    const axis = new THREE.Vector3().crossVectors(dirD, palmD).normalize();                                             // knuckle axis: + rotation folds the fingers into the palm
    H.fingers.forEach((f, k) => { f.forEach((b) => { if (b) b.quaternion.copy(b.userData.rest); }); f[0]?.updateMatrixWorld(true);
      f.forEach((b, j) => { if (b) this.twist(b, axis, [0.95, 1.3, 0.8][j] * curl * (1 - k * 0.05)); }); });
  }

  addFlag() {
    const c = document.createElement('canvas'); c.width = 190; c.height = 100; const g = c.getContext('2d');
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f2efe6' : '#b22234'; g.fillRect(0, (i * 100) / 13, 190, 100 / 13 + 0.5); }
    g.fillStyle = '#2c3a78'; g.fillRect(114, 0, 76, 54); g.fillStyle = '#fff';                    // canton at the hoist (u = 1)
    for (let r = 0; r < 5; r++) for (let k = 0; k < 6; k++) g.fillRect(120 + k * 12, 5 + r * 10, 2.5, 2.5);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const L = 0.32, geo = new THREE.PlaneGeometry(L, 0.18, 16, 6); geo.translate(-L / 2, 0, 0);    // hoist edge at x = 0, fly at x = -L
    const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3 }); this.flagU = { uT: { value: 0 }, uS: { value: 0 } };
    mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.flagU);
      sh.vertexShader = `uniform float uT, uS;
` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float len = -position.x, fa = len / ${L.toFixed(2)}, k = smoothstep(0.4, 4.5, uS);                // 0 = hanging limp, 1 = streaming in the wind of passage
        vec3 fly = vec3(position.x, position.y - fa * fa * 0.03, sin(len * 19.0 - uT * (6.0 + uS * 1.2)) * 0.03 * fa + sin(len * 7.0 - uT * 3.1) * 0.02 * fa);
        vec3 hang = vec3(position.x * 0.2 + sin(uT * 1.1) * 0.012 * fa, position.y - len * 0.82, sin(uT * 1.4 + len * 8.0) * 0.015 * fa + fa * 0.03);
        transformed = mix(hang, fly, k);`); };
    const flag = new THREE.Mesh(geo, mat); flag.position.set(-0.86, 1.58, -0.25); flag.rotation.y = -Math.PI / 2; flag.castShadow = true;      // the fly trails aft
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.15, 6), new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.9, roughness: 0.3 }));
    pole.position.set(-0.86, 1.1, -0.25); this.tilt.add(flag, pole);
  }

  aim(bone, child, target) {
    const a = bone.getWorldPosition(new THREE.Vector3()), c = child.getWorldPosition(new THREE.Vector3());
    const q = new THREE.Quaternion().setFromUnitVectors(c.sub(a).normalize(), target.clone().sub(a).normalize());
    const wq = bone.getWorldQuaternion(new THREE.Quaternion()), pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(pq.multiply(q.multiply(wq))); bone.updateMatrixWorld(true);
  }
  arm(side, target, pole) { const B = this.bones; this.limb(B[side + '_Upperarm'], B[side + '_Forearm'], B[side + '_Hand'], target, pole); }
  /** two-bone IK: put `end` on `target`, bending towards `pole` */
  limb(up, fo, ha, target, pole) {
    if (!up || !fo || !ha) return;
    const S = up.getWorldPosition(new THREE.Vector3()), E0 = fo.getWorldPosition(new THREE.Vector3()), H0 = ha.getWorldPosition(new THREE.Vector3());
    const l1 = S.distanceTo(E0), l2 = E0.distanceTo(H0), D = target.clone().sub(S), d = THREE.MathUtils.clamp(D.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
    D.normalize(); const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    const perp = pole.clone().addScaledVector(D, -pole.dot(D)).normalize();
    this.aim(up, fo, S.clone().addScaledVector(D, a).addScaledVector(perp, h)); this.aim(fo, ha, S.clone().addScaledVector(D, d));
  }
  twist(bone, axis, angle) {            // rotate a bone about a world-space axis
    if (!bone) return;
    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle), wq = bone.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q.multiply(wq))); bone.updateMatrixWorld(true);
  }
  poseDriver(t, dt = 0) {
    const B = this.bones; if (!B || !B.L_Upperarm) return;
    if (this.mixer) this.mixer.update(dt);                                  // full-body idle from the Tripo clip
    this.group.updateMatrixWorld(true);
    const d = this.driverRoot.position, w = this.steer * 0.9, m = this.tilt.matrixWorld, sp = Math.min(Math.abs(this.speed) / 10, 1);
    const P = (x, y, z) => new THREE.Vector3(d.x + x, d.y + y, d.z + z).applyMatrix4(m), Dir = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(m);
    const fwd = Dir(0, 0, 1), up = Dir(0, 1, 0), side = Dir(1, 0, 0);
    // alive at the helm: brace into turns, lean with acceleration, ride the chop, look where the boat is going
    this.twist(B.Spine01, fwd, this.steer * 0.13 + Math.sin(t * 0.9) * 0.012);
    // inertia: thrown back when the boat surges, pitched forward when it slows; knees soak up the chop
    const acc = dt > 0 ? (this.speed - (this._ps ?? this.speed)) / dt : 0; this._ps = this.speed;
    this._acc = (this._acc ?? 0) + (THREE.MathUtils.clamp(acc, -6, 6) - (this._acc ?? 0)) * Math.min(1, dt * 3);
    this.twist(B.Spine02, side, 0.05 - this._acc * 0.022 + Math.sin(t * 5.3) * 0.008 * sp);
    this.twist(B.Spine01, side, -this._acc * 0.012);
    this.twist(B.Hip, fwd, -this.steer * 0.05);
    this.twist(B.Head, up, this.steer * 0.42 + Math.sin(t * 0.37) * 0.22 * (1 - sp * 0.6) + Math.sin(t * 0.11 + 1.3) * 0.12);
    this.twist(B.Head, side, Math.sin(t * 0.23) * 0.05 - 0.03);
    // feet stay planted on the deck: the hips drop to soak up chop and turns, the legs follow by IK (they never lift the shoes off the floor)
    const bounce = (Math.sin(t * 5.3) * 0.5 + 0.5) * 0.035 * sp + Math.abs(this._acc) * 0.01 + Math.abs(this.steer) * 0.025 * sp;
    this.driverRoot.position.y = this.deckY - 0.028 - bounce; this.driverRoot.updateMatrixWorld(true);
    const tw = this.tilt.getWorldQuaternion(new THREE.Quaternion());
    for (const sd of ['L', 'R']) {
      const F = this.feet?.[sd], foot = B[sd + '_Foot']; if (!F) continue;
      const side = Math.sign(F.x) || 1, lead = sd === 'L' ? 0.07 : -0.05;
      this.limb(B[sd + '_Thigh'], B[sd + '_Calf'], foot, new THREE.Vector3(d.x + side * 0.125, this.deckY + F.h + 0.012, d.z + F.z + lead).applyMatrix4(m), Dir(side * 0.3, 0, 1));
      const want = tw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side * 0.24)).multiply(F.q);
      foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want)); foot.updateMatrixWorld(true);
    }
    // left hand works the wheel (it turns, the hand rides the rim), right hand rests on the throttle and eases it forward under power
    const T = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    if (this.wheel) {
      this.wheel.rotation.z = this.steer * 1.5; this.wheelPivot.updateMatrixWorld(true);
      const a = -0.6 + this.steer * 0.95, R = this.wheelR, pm = this.wheelPivot.matrixWorld, D = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(pm);
      this.grip('L', new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0).applyMatrix4(pm), D(-Math.sin(a), Math.cos(a), 0), D(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.9), Dir(0.7, -1, -0.5));
    }
    this.grip('R', T(-0.175, 1.1, -0.745 + this.throttle * 0.035), Dir(1, 0, 0), Dir(0, 1, -0.35), Dir(-0.7, -1, -0.5), 0.9);
  }

  /** top-down silhouette of the hull at the waterline -> used by the water shader to stay out of the cockpit */
  makeHullMask(renderer) {
    const rt = new THREE.WebGLRenderTarget(128, 320, { depthBuffer: true });
    const w = this.hullSize.x, l = this.hullSize.y;
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, l / 2, -l / 2, 0.1, 20);
    cam.position.set(0, 6, 0); cam.up.set(0, 0, 1); cam.lookAt(0, 0, 0);
    const sc = new THREE.Scene(); const keep = this.hull.parent;
    const save = [this.hull.position.clone(), this.hull.quaternion.clone()];
    sc.add(this.hull); sc.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const prevClip = renderer.clippingPlanes;
    renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.07)];
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(sc, cam);
    renderer.setRenderTarget(null); renderer.clippingPlanes = prevClip;
    keep.add(this.hull); this.hull.position.copy(save[0]); this.hull.quaternion.copy(save[1]);
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    return rt.texture;
  }

  teleport(x, z, yaw, speed = 0) {
    this.pos.set(x, 0, z); this.yaw = yaw; this.speed = speed;
    this.vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed); this.steer = 0; this.roll = 0; this.pitch = 0; this.sync();
  }

  update(dt, t, input) {
    dt = Math.min(dt, 0.05);
    const k = (r) => 1 - Math.exp(-r * dt);
    this.throttle += (input.throttle - this.throttle) * k(5);
    this.steer += (input.steer - this.steer) * k(6);
    if (this.steerHold != null) this.steer = this.steerHold;                 // capture tools pin the wheel
    const maxF = input.top ?? (input.boost ? 15 : 10.5), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let vf = this.vel.x * fx + this.vel.z * fz, vl = this.vel.x * rx + this.vel.z * rz;
    if (this.hold !== null) { vf = this.hold; vl = 0; }
    else {
      vf += this.throttle * (this.throttle > 0 ? (input.boost ? 7.5 : 4.6) : 4.2) * dt;
      vf *= Math.exp(-0.5 * dt); vl *= Math.exp(-2.6 * dt);
      vf = THREE.MathUtils.clamp(vf, -3.5, maxF);
    }
    const auth = Math.min(1, Math.abs(vf) * 0.22 + Math.abs(this.throttle) * 0.4 + 0.1);
    this.yaw += this.steer * 0.95 * auth * (vf < -0.3 ? -1 : 1) * dt;
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
    this.vel.set(nfx * vf + Math.cos(this.yaw) * vl, 0, nfz * vf - Math.sin(this.yaw) * vl);
    this.pos.addScaledVector(this.vel, dt);
    const col = collide(this.pos.x, this.pos.z, 1.7);
    if (col.hit) {
      this.pos.x += col.px; this.pos.z += col.pz;
      const l = Math.hypot(col.px, col.pz) || 1, nx = col.px / l, nz = col.pz / l, vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) { this.vel.x -= nx * vn * 1.2; this.vel.z -= nz * vn * 1.2; this.vel.multiplyScalar(0.86); }
    }
    this.speed = this.vel.x * nfx + this.vel.z * nfz;
    // attitude: bow lifts as it climbs onto the plane, hull banks into turns
    const sp = Math.abs(this.speed);
    const tp = -THREE.MathUtils.clamp(sp * 0.0075 + Math.max(0, this.throttle) * 0.02, 0, 0.085) + Math.sin(t * 1.7) * 0.006;
    const tr = -this.steer * THREE.MathUtils.clamp(this.speed / 9, -0.3, 1.1) * 0.12 + Math.cos(t * 1.3) * 0.008;
    this.pitch += (tp - this.pitch) * k(4); this.roll += (tr - this.roll) * k(5);
    this.tilt.position.y = Math.sin(t * 1.9 + this.pos.x * 0.2) * 0.012 + Math.min(sp * 0.008, 0.07);
    this.tilt.rotation.set(this.pitch, 0, this.roll);
    this.motorPivot.rotation.y = -this.steer * 0.42;
    this.sync();
    this.poseDriver(t, dt); if (this.flagU) { this.flagU.uT.value = t; this.flagU.uS.value = sp; }
  }

  sync() { this.group.position.copy(this.pos); this.group.rotation.y = this.yaw; }
}
