// Timber construction kit: decks laid board by board (plank texture modelled + rendered in Blender, tools/bl/planks.py),
// fascia, joists, pilings driven into the bed, rails and sheet-pile seawalls. Everything merges into one draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadTex } from './terrain.js';
import { terrainHeight, rng } from './layout.js';

const TILE = 2.0;
export const WOOD = [1.0, 1.0, 1.0], PALE = [1.22, 1.22, 1.2], DARK = [0.74, 0.72, 0.7];

export class Timber {
  constructor(seed = 5) { this.geos = []; this.R = rng(seed); }
  static at(x, y, z, ry = 0) { return new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z); }

  /** tint by world height: wet and algae-stained at the waterline, sun-bleached above */
  push(g, m, color) {
    g.applyMatrix4(m);
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), w = y < 0.06 ? 0 : y > 0.42 ? 1 : (y - 0.06) / 0.36, s = 0.4 + 0.6 * w;
      c[i * 3] = color[0] * s; c[i * 3 + 1] = color[1] * s * (1 + (1 - w) * 0.1); c[i * 3 + 2] = color[2] * s * (1 - (1 - w) * 0.12);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.geos.push(g);
  }
  /** grain: the local axis the boards run along */
  box(w, h, d, m, grain = 'x', color = WOOD) {
    const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, ou = this.R() * 7, ov = this.R() * 7;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)); let a, b;
      if (ay > 0.5) [a, b] = grain === 'x' ? [x, z] : [z, x];
      else if (ax > 0.5) [a, b] = grain === 'y' ? [y, z] : [z, y];
      else [a, b] = grain === 'y' ? [y, x] : [x, y];
      uv.setXY(i, a / TILE + ou, b / TILE + ov);
    }
    this.push(g, m, color);
  }
  /** round pile from below the bed up to `top`; (x, z) are local to m */
  pile(x, z, top, r = 0.11, m = new THREE.Matrix4(), color = DARK) {
    const w = new THREE.Vector3(x, 0, z).applyMatrix4(m), bottom = Math.min(terrainHeight(w.x, w.z), -0.2) - 0.5, k = 0.9 + this.R() * 0.2, col = color.map((v) => v * k);
    const cuts = [bottom, 0.06, 0.42, top].filter((v, i, a) => i === 0 || v > a[i - 1] + 0.01 && v <= top);
    if (cuts[cuts.length - 1] < top) cuts.push(top);
    for (let i = 0; i < cuts.length - 1; i++) {
      const len = cuts[i + 1] - cuts[i], g = new THREE.CylinderGeometry(r * 0.96, r, len, 9, 1, true), uv = g.attributes.uv, ou = this.R() * 5;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, (uv.getY(j) * len + cuts[i]) / TILE + ou, (uv.getX(j) * 6.283 * r) / TILE);
      this.push(g, new THREE.Matrix4().makeTranslation(w.x, cuts[i] + len / 2, w.z), col);
    }
    const cap = new THREE.CylinderGeometry(r * 0.9, r * 0.98, 0.03, 9); this.push(cap, new THREE.Matrix4().makeTranslation(w.x, top + 0.015, w.z), col.map((v) => v * 1.15));
  }
  /** post-and-rail fence between two local points */
  rail(x0, z0, x1, z1, y, m, color = PALE) {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0), mm = m.clone().multiply(Timber.at((x0 + x1) / 2, 0, (z0 + z1) / 2, ry)), n = Math.max(1, Math.round(len / 1.9));
    this.box(len, 0.045, 0.13, mm.clone().multiply(Timber.at(0, y + 1.02, 0)), 'x', color); this.box(len, 0.09, 0.035, mm.clone().multiply(Timber.at(0, y + 0.55, 0)), 'x', color);
    for (let i = 0; i <= n; i++) this.box(0.09, 1.02, 0.09, mm.clone().multiply(Timber.at(-len / 2 + (len * i) / n, y + 0.51, 0)), 'y', color);
  }
  /** a real dock: deck boards across the long axis, fascia, joists, pilings standing proud of the deck. opt.rail = 'both' | 'none' */
  dock({ x, z, w, d, ry = 0, y = 0.55, step = 2.6, pileTop = 0.75, r = 0.11, rail = 'none', piles = true, m0 = null }) {
    const m = (m0 ? m0.clone() : new THREE.Matrix4()).multiply(Timber.at(x, 0, z, ry)), longX = w >= d, L = longX ? w : d, S = longX ? d : w, T = (a, b, yy) => m.clone().multiply(longX ? Timber.at(a, yy, b) : Timber.at(b, yy, a));
    const bx = (l, h, s, a, b, yy, grain, col) => this.box(longX ? l : s, h, longX ? s : l, T(a, b, yy), grain, col);
    bx(L, 0.045, S, 0, 0, y, longX ? 'z' : 'x');                                                  // deck boards
    for (const sd of [-1, 1]) bx(L, 0.2, 0.05, 0, sd * (S / 2 - 0.03), y - 0.12, longX ? 'x' : 'z', DARK);     // fascia along the edges
    for (const sd of [-1, 1]) bx(0.05, 0.2, S, sd * (L / 2 - 0.03), 0, y - 0.12, longX ? 'z' : 'x', DARK);
    const n = Math.max(1, Math.round(L / step));
    for (let i = 0; i <= n; i++) {
      const a = -L / 2 + 0.2 + ((L - 0.4) * i) / n;
      bx(0.1, 0.2, S - 0.12, a, 0, y - 0.13, longX ? 'z' : 'x', DARK);                              // joist
      if (piles) for (const sd of [-1, 1]) { const b = sd * (S / 2 + r * 0.55); this.pile(longX ? a : b, longX ? b : a, y + (i % 2 ? 0.2 : pileTop), r, m); }
    }
    if (rail !== 'none') for (const sd of [-1, 1]) { const b = sd * (S / 2 - 0.08); longX ? this.rail(-L / 2, b, L / 2, b, y, m) : this.rail(b, -L / 2, b, L / 2, y, m); }
  }
  /** sheet-pile bulkhead along a polyline of world points [x, z]; water is on the left-hand side when walking the points */
  seawall(pts, top = 0.52) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0), m = Timber.at((x0 + x1) / 2, 0, (z0 + z1) / 2, ry);
      this.box(len + 0.04, 1.5, 0.14, m.clone().multiply(Timber.at(0, -0.69, 0)), 'y', DARK);                 // below the waterline
      this.box(len + 0.04, top - 0.06, 0.14, m.clone().multiply(Timber.at(0, 0.06 + (top - 0.06) / 2, 0)), 'y', WOOD);
      this.box(len + 0.06, 0.07, 0.44, m.clone().multiply(Timber.at(0, top + 0.035, 0.1)), 'x', PALE);        // cap board
      this.box(len + 0.04, 0.14, 0.09, m.clone().multiply(Timber.at(0, top - 0.2, -0.11)), 'x', DARK);        // wale
      if (i % 2 === 0) this.pile(-len / 2, -0.24, top + 0.22, 0.13, m);
    }
  }
  build(scene, name = 'timber') {
    if (!this.geos.length) return null;
    const map = loadTex('/tex/planks_bl_diffuse.jpg'), nrm = loadTex('/tex/planks_bl_nor.jpg', { srgb: false });
    const mat = new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true, roughness: 0.86, envMapIntensity: 0.7 });
    // one mesh per 64 m cell (not one for the whole map), so the camera and the shadow pass only draw the timber that is near
    const cells = new Map(), group = new THREE.Group(); group.name = name;
    for (const g of this.geos) { g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3()), k = Math.floor(c.x / 64) + '|' + Math.floor(c.z / 64); (cells.get(k) || cells.set(k, []).get(k)).push(g); }
    for (const list of cells.values()) { const mesh = new THREE.Mesh(mergeGeometries(list, false), mat); mesh.geometry.computeBoundingSphere(); mesh.castShadow = mesh.receiveShadow = true; mesh.name = name; group.add(mesh); }
    scene.add(group); this.geos.length = 0; return group;
  }
}
