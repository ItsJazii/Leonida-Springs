// Procedural Florida trees, grown in the browser from a seed: trunk, limbs, branches and twigs as real tubes, foliage as cards cut from the
// twig atlases, Spanish moss as hanging veils. Every model name below is one seed + a few parameters; adding a line adds a new, different tree.
// For each tree: a full model (LOD0), a reduced one (LOD1) and an impostor (albedo + crown normals) rendered here from the very same geometry,
// so near and far trees share shape, colour and lighting by construction. (Grown out of tools/bl/trees.py, the earlier Blender generator.)
import * as THREE from 'three';

const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// ---- foliage / bark colours: the atlas (or bark texture) times this colour is the albedo, for the 3D model and for the impostor bake alike ----
export const LEAF = { oak_twig: { sway: 0.05, color: [1.94, 1.36, 1.44] }, laurel_twig: { sway: 0.06, color: [1.84, 1.32, 1.38] }, cypress_twig: { sway: 0.07, color: [0.67, 0.56, 0.42], trans: 0.8 },
  pine_twig: { sway: 0.04, color: [1.72, 1.28, 1.36], alphaTest: 0.3 }, palm_frond: { sway: 0.1, color: [1.04, 0.8, 0.8], detail: 0.35 },
  moss: { sway: 0.16, alphaTest: 0.3, color: [1.75, 1.75, 1.45], trans: 0.95, detail: 0.3 } };
export const BARK = { oak: ['bark_willow', [1.5, 1.4, 1.3]], laurel: ['bark_willow', [1.9, 1.8, 1.65]], cypress: ['bark_willow', [1.75, 1.85, 1.95]], palm: ['palm_tree_bark', [0.5, 0.46, 0.41]],
  pine: ['bark_brown_02', [1.5, 1.2, 1.0]], myrtle: ['bark_willow', [1.8, 1.7, 1.5]], palmetto: ['bark_willow', [1.5, 1.4, 1.2]], snag: ['bark_willow', [3.2, 3.1, 3.0]] };
export const isSmall = (name) => /^(myrtle|palmetto|sapling|palmlet)/.test(name);      // the under-layer: its own (shorter) LOD distances

// ---- vectors: plain [x, y, z] in the generator's frame (z up); written out as three's y-up ----
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]), nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sph = (az, el) => [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
function RNG(seed) {
  let s = seed >>> 0;
  const f = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { random: f, uniform: (a, b) => a + (b - a) * f(), randint: (a, b) => a + Math.floor(f() * (b - a + 1)), choice: (arr) => arr[Math.floor(f() * arr.length)] };
}
const rv = (r, k = 1) => [r.uniform(-1, 1) * k, r.uniform(-1, 1) * k, r.uniform(-1, 1) * k];

function path(r, start, dir, length, segs, wiggle, gravity = 0) {
  const pts = [start.slice()]; let d = nrm(dir), p = start.slice();
  for (let i = 0; i < segs; i++) {
    d = nrm([d[0] + r.uniform(-1, 1) * wiggle, d[1] + r.uniform(-1, 1) * wiggle, d[2] + r.uniform(-1, 1) * 0.6 * wiggle + gravity]);
    p = add(p, mul(d, length / segs)); pts.push(p);
  }
  return pts;
}
/** a limb that wanders: a slowly changing sideways bend, gravity pulling it down over the first part, the tip turning up to the light */
function limbPath(r, start, dir, length, segs = 12, twist = 0.22, sag = 0.05, lift = 0.06, turn = 0.55) {
  const pts = [start.slice()]; let d = nrm(dir), p = start.slice(), bend = rv(r);
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    if (i % 3 === 0) bend = nrm(add(mul(bend, 0.35), rv(r)));
    d = nrm([d[0] + bend[0] * twist * 0.45, d[1] + bend[1] * twist * 0.45, d[2] + bend[2] * 0.5 * twist * 0.45 + (t < turn ? -sag : lift)]);
    p = add(p, mul(d, length / segs)); pts.push(p);
  }
  return pts;
}
const at = (pts, t) => { const f = clamp(t, 0, 0.9999) * (pts.length - 1), i = Math.floor(f), k = f - i, a = pts[i], b = pts[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
const dirAt = (pts, t) => { const i = Math.min(Math.floor(Math.max(t, 0) * (pts.length - 1)), pts.length - 2); return nrm(sub(pts[i + 1], pts[i])); };
const taper = (r0, r1, n, power = 1) => Array.from({ length: n }, (_, i) => r0 + (r1 - r0) * Math.pow(i / (n - 1), power));

function tubeMesh(P, N, U, I, pts, radii, sides, vscale) {
  let length = 0; const base = P.length / 3, n = pts.length;
  for (let i = 0; i < n; i++) {
    const t = nrm(sub(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)])), ref = Math.abs(t[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], nn = nrm(cross(t, ref)), b = cross(t, nn), p = pts[i];
    if (i) length += len(sub(p, pts[i - 1]));
    for (let j = 0; j <= sides; j++) {
      const a = (j % sides) / sides * TAU, rr = typeof radii[i] === 'function' ? radii[i](a) : radii[i], c = Math.cos(a), s = Math.sin(a);
      const ex = nn[0] * c + b[0] * s, ey = nn[1] * c + b[1] * s, ez = nn[2] * c + b[2] * s;
      P.push(p[0] + ex * rr, p[2] + ez * rr, -(p[1] + ey * rr)); N.push(ex, ez, -ey); U.push(j / sides * 2, 1 - length * vscale);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = base + i * (sides + 1) + j, d = a + sides + 1; I.push(a, a + 1, d + 1, a, d + 1, d); }
}
function mkGeo(P, N, U, I, S, C) {
  const g = new THREE.BufferGeometry(), n8 = new Int8Array(N.length);
  for (let i = 0; i < N.length; i++) n8[i] = Math.round(clamp(N[i], -1, 1) * 127);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n8, 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
  if (S) { const s8 = new Uint8Array(S.length * 2); for (let i = 0; i < S.length; i++) s8[i * 2] = Math.round(clamp(S[i], 0, 1) * 255); g.setAttribute('uv1', new THREE.BufferAttribute(s8, 2, true)); }
  if (C) { const c8 = new Uint8Array(C.length); for (let i = 0; i < C.length; i++) c8[i] = Math.round(clamp(C[i], 0, 1) * 255); g.setAttribute('color', new THREE.BufferAttribute(c8, 3, true)); }
  g.setIndex(P.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(I), 1) : new THREE.BufferAttribute(new Uint16Array(I), 1));
  return g;
}

class Tree {
  constructor(seed, leafAtlas, sp) { this.r = RNG(seed * 7919 + 13); this.tubes = []; this.cards = []; this.leafAtlas = leafAtlas; this.sp = sp; this.center = [0, 0, 8]; this.puff = 0.65; this.radial = false; this.keep1 = 0.72; }
  tube(level, pts, radii) { this.tubes.push([level, pts, radii]); }
  /** kind: 'leaf' | 'moss'. base = attach point, along = growth direction (moss hangs down from base) */
  card(kind, base, along, w, h, o = {}) {
    const r = this.r;
    this.cards.push({ kind, base: base.slice(), along: nrm(along), w, h, tint: o.tint || [1, 1, 1], top: !!o.top, droop: o.droop ?? 0.12, key: o.key ?? r.random(), cell: Math.floor(r.random() * 64), fold: o.fold || 0, segs: o.segs || 2, normal: o.normal || null, roll: rv(r) });
  }
  build(lod, ATLAS) {
    const out = {}, SIDES = { 0: [14, 8], 1: [9, 5], 2: [6, 3], 3: [4, 0] };
    { const P = [], N = [], U = [], I = [];
      for (let [level, pts, radii] of this.tubes) {
        const s = (SIDES[level] || [4, 0])[lod]; if (s < 3) continue;
        if (lod === 1 && pts.length > 5) { const odd = (pts.length - 1) % 2, sel = (a) => { const o = a.filter((_, i) => i % 2 === 0); if (odd) o.push(a[a.length - 1]); return o; }; pts = sel(pts); radii = sel(radii); }
        tubeMesh(P, N, U, I, pts, radii, s, level === 0 ? 0.3 : 0.45);
      }
      out.bark = P.length ? mkGeo(P, N, U, I) : null; }
    const dist = (c) => this.radial ? Math.hypot(c.base[0], c.base[1]) : len(sub(c.base, this.center));
    const ds = this.cards.map(dist).sort((a, b) => a - b), dref = (ds.length ? ds[Math.floor(ds.length * 0.85)] : 1) || 1, ctr0 = this.center, puff = this.puff;
    for (const [kind, atlasName] of [['leaf', this.leafAtlas], ['moss', 'moss']]) {
      const A = ATLAS[atlasName], cols = A.cols, rows = A.rows, P = [], N = [], U = [], S = [], C = [], I = [];
      for (const c of this.cards) {
        if (c.kind !== kind) continue;
        const dd = dist(c) / dref; let ao = 0.42 + 0.58 * Math.pow(clamp((dd - 0.25) / 0.75, 0, 1), 1.2); if (kind === 'moss') ao = 0.75 + 0.25 * ao;      // leaves deep inside the crown are darker
        let scale = 1; if (lod === 1) { if (c.key > this.keep1) continue; scale = this.keep1 < 0.8 ? 1.2 : 1.15; }                                    // the reduced model: fewer cards, each larger
        const ci = c.cell % cols, cj = Math.floor(c.cell / cols) % rows, u0 = ci / cols, u1 = (ci + 1) / cols, v0 = cj / rows, v1 = (cj + 1) / rows;
        const along = c.along, w = c.w * scale, h = c.h * scale, planes = [c.normal || nrm(cross(along, c.roll))];
        if (lod === 0 && kind === 'leaf' && c.fold === 0 && c.key < 0.45) planes.push(nrm(cross(along, planes[0])));                                    // a second, crossing card: the spray has depth
        for (let pi = 0; pi < planes.length; pi++) {
          const n0 = planes[pi], k2 = pi ? 0.8 : 1, x = mul(nrm(cross(along, n0)), w * 0.5 * k2), hh = h * k2, segs = lod === 0 ? c.segs : 1, nrow = c.fold === 0 ? 2 : 3, f = c.fold * w * 0.5; let prev = -1;
          for (let k = 0; k <= segs; k++) {
            const t = k / segs, ctr = [c.base[0] + along[0] * hh * t, c.base[1] + along[1] * hh * t, c.base[2] + along[2] * hh * t - c.droop * hh * t * t];
            const row = nrow === 2 ? [sub(ctr, x), add(ctr, x)] : [sub(sub(ctr, x), mul(n0, f)), ctr, sub(add(ctr, x), mul(n0, f))];
            const vv = c.top ? v1 - (v1 - v0) * t : v0 + (v1 - v0) * t, first = P.length / 3;
            for (let q = 0; q < nrow; q++) {
              const p = row[q]; let rad = this.radial ? [p[0], p[1], 0] : sub(p, ctr0); rad = len(rad) < 1e-4 ? [0, 0, 1] : nrm(rad);
              const nn = nrm([rad[0] * puff + n0[0] * 0.2, rad[1] * puff + n0[1] * 0.2, rad[2] * puff + 0.35 + n0[2] * 0.2]);                          // puffy crown normal: the crown shades as one volume
              P.push(p[0], p[2], -p[1]); N.push(nn[0], nn[2], -nn[1]); U.push(nrow === 2 ? (q ? u1 : u0) : u0 + (u1 - u0) * q / 2, 1 - vv); S.push(t); C.push(c.tint[0] * ao, c.tint[1] * ao, c.tint[2] * ao);
            }
            if (prev >= 0) for (let q = 0; q < nrow - 1; q++) I.push(prev + q, prev + q + 1, first + q + 1, prev + q, first + q + 1, first + q);
            prev = first;
          }
        }
      }
      out[kind] = P.length ? mkGeo(P, N, U, I, S, C) : null;
    }
    return out;
  }
  bounds() {
    let h = 0, rad = 0;
    for (const [, pts] of this.tubes) for (const p of pts) { h = Math.max(h, p[2]); rad = Math.max(rad, Math.hypot(p[0], p[1])); }
    for (const c of this.cards) for (const p of [c.base, add(c.base, mul(c.along, c.h))]) { h = Math.max(h, p[2]); rad = Math.max(rad, Math.hypot(p[0], p[1]) + c.w * 0.4); }
    return [h, rad];
  }
}

const greens = (r, base = 1, warm = 0) => { const k = base * r.uniform(0.78, 1), w = warm + r.uniform(-0.05, 0.12); return [Math.min(k * (1 + w), 1), Math.min(k, 1), Math.min(k * (1 - w * 1.2), 1)]; };
function foliage(T, pts, n, size, { t0 = 0.25, spread = 0.7, droop = 0.12, sag = -0.15, scaleTip = 0.8 } = {}) {
  const r = T.r;
  for (let c = 0; c < n; c++) {
    const ct = t0 + (1 - t0) * (c + r.random() * 0.5) / n, d = dirAt(pts, Math.min(ct, 0.99)), j = rv(r, spread);
    const s = size * r.uniform(0.8, 1.25) * (1 - (1 - scaleTip) * ct);
    T.card('leaf', at(pts, ct), [d[0] + j[0], d[1] + j[1], d[2] + j[2] + sag], s, s, { tint: greens(r), droop });
  }
}
/** Spanish moss: long narrow veils hanging straight down from a branch */
function hangMoss(T, pts, n, lo = 0.5, hi = 1.2) {
  const r = T.r;
  for (let i = 0; i < n; i++) {
    const p = at(pts, r.uniform(0.15, 0.98)), s = r.uniform(lo, hi) * r.choice([0.55, 0.8, 1.0, 1.0, 1.25]), k = r.uniform(0.62, 0.95);
    T.card('moss', [p[0], p[1], p[2] + 0.05], [r.uniform(-0.1, 0.1), r.uniform(-0.1, 0.1), -1], 0.42 * s, 1.75 * s, { tint: [k, k, k * 0.92], top: true, droop: 0, segs: 3 });
  }
}

/** Southern live oak: a short thick trunk forking low into a few massive limbs that wander outwards, sag and turn up at the tips.
 *  spread 0 = upright crown carried high .. 1 = wide low crown on long, almost level limbs */
function liveOak(seed, { lean = 0, moss = 1, spread = 0.25, big = 1 } = {}) {
  const T = new Tree(seed, 'oak_twig', 'oak'), r = T.r, mix = (a, b) => a + (b - a) * spread;
  const trunkH = r.uniform(1.6, 2.6) * mix(1.0, 0.85), br = r.uniform(0.62, 0.8) * big, ph = r.uniform(0, 6);
  const tr = path(r, [0, 0, -0.6], [lean * 0.7 + r.uniform(-0.08, 0.08), r.uniform(-0.08, 0.08), 1], trunkH + 0.6, 4, 0.05);
  T.tube(0, tr, [(a) => br * 1.85 * (1 + 0.22 * Math.sin(a * 5 + ph)), (a) => br * 1.32 * (1 + 0.12 * Math.sin(a * 5 + ph)), br * 1.06, br, br * 0.98]);
  const top = tr[tr.length - 1], n = r.randint(5, 6) + (spread > 0.6 ? 1 : 0), az0 = r.uniform(0, TAU); T.center = [top[0] + lean * 4, 0, trunkH + mix(6.5, 4.2) * big];
  for (let i = 0; i < n + 2; i++) {
    const leader = i >= n;                                   // two limbs go up to fill the top of the dome
    let az = az0 + i / n * TAU + r.uniform(-0.45, 0.45), el = r.uniform(mix(0.7, 0.38), mix(1.25, 0.95)), L = r.uniform(mix(12.5, 11.5), mix(16.0, 15.5)) * big * r.choice([0.82, 1.0, 1.0, 1.08]);
    if (leader) { az = r.uniform(0, TAU); el = r.uniform(mix(1.25, 1.1), 1.45); L = r.uniform(mix(12.0, 9.0), mix(14.5, 11.5)) * big; }
    if (lean && i === 0) { az = 0; el = 0.55; L = Math.max(L, 15 * big); }      // the long limb that sweeps out over the water, high enough to drive under
    const limb = limbPath(r, top, sph(az, el), L, 12, r.uniform(0.2, 0.34), leader ? 0 : mix(0.035, 0.06), leader ? 0.03 : mix(0.05, 0.085), r.uniform(0.45, 0.62));
    T.tube(1, limb, taper(br * (leader ? 0.45 : 0.54), 0.055, 13, 0.85));
    hangMoss(T, limb, Math.floor(3.2 * moss + r.random() * 2), 0.8, 1.6);
    foliage(T, limb, 8, 1.45, { t0: 0.55, spread: 0.9, droop: 0.2 });          // leaf masses along the outer half of every limb
    const ns = 12;
    for (let k = 0; k < ns; k++) {
      const t = 0.3 + 0.7 * (k + r.random() * 0.7) / ns, pt = at(limb, t), d = dirAt(limb, t);      // the lower third of every limb stays bare
      const sd = nrm(add(sph(az + r.uniform(-2.2, 2.2), r.uniform(-0.2, 0.65)), mul(d, 0.3))), sl = r.uniform(3.6, 7.2) * (1.15 - 0.35 * t) * big;
      const sb = limbPath(r, pt, sd, sl, 6, 0.38, 0.03, 0.07, 0.5);
      T.tube(2, sb, taper(0.1 * (1.2 - 0.5 * t) * big, 0.02, 7));
      for (let m = 0; m < 5; m++) {
        const tt = 0.28 + 0.72 * (m + r.random()) / 5, dd = dirAt(sb, tt), j = rv(r, 0.95);
        const tw = path(r, at(sb, tt), [dd[0] + j[0], dd[1] + j[1], dd[2] + j[2] + 0.04], r.uniform(1.2, 2.3), 3, 0.3, -0.1);
        T.tube(3, tw, taper(0.028, 0.01, 4));
        foliage(T, tw, 6, 1.12, { t0: 0.12, spread: 0.85, droop: 0.25, sag: -0.3 });      // small sprays, many of them: fine foliage
        if (r.random() < 0.12 * moss) hangMoss(T, tw, 1, 0.6, 1.3);
      }
      foliage(T, sb, 6, 1.2, { t0: 0.4, spread: 0.7, droop: 0.2 });
      if (r.random() < 0.45 * moss) hangMoss(T, sb, 1 + Math.floor(r.random() * 1.4), 0.7, 1.5);
    }
  }
  return T;
}

/** tall slim bank tree (laurel oak / water oak): a clean trunk, steep limbs, an open narrow crown of small sprays.
 *  low = how far down the trunk the crown starts (0 = high clean bole .. 1 = branched almost to the ground), skew = crown leaning to one side */
function laurel(seed, { moss = 0.3, tall = 1, low = 0, skew = 0 } = {}) {
  const T = new Tree(seed, 'laurel_twig', 'laurel'), r = T.r;
  const trunkH = r.uniform(5.0, 7.0) * tall * (1 - 0.55 * low), br = r.uniform(0.28, 0.36) * (0.6 + 0.4 * tall), skAz = r.uniform(0, TAU);
  const tr = path(r, [0, 0, -0.5], [r.uniform(-0.06, 0.06) + Math.cos(skAz) * skew * 0.15, r.uniform(-0.06, 0.06) + Math.sin(skAz) * skew * 0.15, 1], trunkH + 0.5, 6, 0.04);
  T.tube(0, tr, [br * 1.5, br * 1.12, br, br * 0.95, br * 0.9, br * 0.86, br * 0.82]);
  const top = tr[tr.length - 1], n = r.randint(5, 6) + (low > 0.5 ? 1 : 0); T.center = [top[0] + Math.cos(skAz) * skew * 2, top[1] + Math.sin(skAz) * skew * 2, trunkH + 5.5 * tall];
  for (let i = 0; i < n; i++) {
    const az = i / n * TAU + r.uniform(-0.4, 0.4), el = i ? r.uniform(0.8 - 0.3 * low, 1.3) : 1.45, side = 1 + skew * 0.5 * Math.cos(az - skAz);
    const limb = limbPath(r, top, sph(az, el), r.uniform(7.0, 11.0) * tall * side * (1 + 0.25 * low), 9, r.uniform(0.2, 0.32), 0.02, 0.05, 0.5);
    T.tube(1, limb, taper(br * 0.6, 0.045, 10, 0.8));
    hangMoss(T, limb, Math.floor(1.5 * moss + r.random()), 0.7, 1.4);
    foliage(T, limb, 7, 1.4, { t0: 0.5, spread: 0.9, droop: 0.15 });
    for (let k = 0; k < 9; k++) {
      const t = 0.22 + 0.78 * (k + r.random() * 0.7) / 9, d = dirAt(limb, t);
      const sb = path(r, at(limb, t), nrm(add(mul(sph(az + r.uniform(-1.9, 1.9), r.uniform(0.0, 1.0)), 0.8), mul(d, 0.4))), r.uniform(2.2, 4.0) * (1.1 - 0.4 * t), 5, 0.3, -0.04);
      T.tube(2, sb, taper(0.07, 0.018, 6));
      for (let m = 0; m < 5; m++) {
        const tt = 0.28 + 0.72 * (m + r.random()) / 5, dd = dirAt(sb, tt), j = rv(r, 0.9);
        const tw = path(r, at(sb, tt), [dd[0] + j[0], dd[1] + j[1], dd[2] + j[2] + 0.08], r.uniform(1.1, 2.0), 3, 0.3, -0.07);
        T.tube(3, tw, taper(0.026, 0.009, 4));
        foliage(T, tw, 6, 1.12, { t0: 0.12, spread: 0.85, droop: 0.18 });
      }
      foliage(T, sb, 6, 1.2, { t0: 0.4, spread: 0.7 });
      if (r.random() < moss) hangMoss(T, sb, 1, 0.6, 1.3);
    }
  }
  // sprays on short shoots down the bole: no clean lollipop stem
  for (let i = 0, ne = Math.round(r.uniform(2, 5) + 6 * low); i < ne; i++) {
    const t = r.uniform(0.3, 0.95), sh = path(r, at(tr, t), sph(r.uniform(0, TAU), r.uniform(0.1, 0.7)), r.uniform(1.2, 2.8), 4, 0.25, -0.02);
    T.tube(2, sh, taper(0.04, 0.012, 5)); foliage(T, sh, 5, 1.15, { t0: 0.2, spread: 0.85, droop: 0.15 });
  }
  return T;
}

function cypress(seed, { H = 24, crown = 1, moss = 1, sparse = false } = {}) {
  const T = new Tree(seed, 'cypress_twig', 'cypress'), r = T.r, ph = r.uniform(0, 6), br = 0.42 + H * 0.007;
  const tr = path(r, [0, 0, -0.8], [0, 0, 1], H + 0.8, 14, 0.012);
  T.tube(0, tr, Array.from({ length: 15 }, (_, i) => { const rr = br * (1 - 0.9 * Math.pow(i / 14, 0.9)) + 0.02;
    return i === 0 ? (a) => rr * 2.6 * (1 + 0.25 * Math.sin(a * 6 + ph)) : i === 1 ? (a) => rr * 1.55 * (1 + 0.14 * Math.sin(a * 6 + ph)) : rr; }));
  for (let k = 0, nk = r.randint(4, 7); k < nk; k++) {                      // knees
    const a = r.uniform(0, TAU), d = r.uniform(1.2, 2.6), kh = r.uniform(0.35, 0.9), b = [Math.cos(a) * d, Math.sin(a) * d, -0.5];
    T.tube(1, [b, [b[0], b[1], b[2] + 0.5 + kh * 0.6], [b[0], b[1], b[2] + 0.5 + kh]], [0.13, 0.09, 0.03]);
  }
  T.radial = true; T.puff = 0.55;
  const lo = sparse ? 0.5 : 0.3, nb = sparse ? 28 : 48;
  for (let i = 0; i < nb; i++) {
    const t = lo + (0.985 - lo) * (i + r.random() * 0.5) / nb, p = at(tr, t), az = i * 2.39996 + r.uniform(-0.3, 0.3);
    const L = (5.2 * crown * (1.06 - t) + r.uniform(0.4, 1.3)) * (sparse ? 0.75 : 1), bp = path(r, p, sph(az, r.uniform(-0.05, 0.3)), L, 6, 0.12, -0.03);
    T.tube(2, bp, taper(0.085 * (1.3 - t), 0.02, 7));
    foliage(T, bp, sparse ? 4 : 5, 1.8, { t0: 0.2, spread: 0.45, droop: 0.25, sag: -0.1 });
    for (let m = 0; m < 4; m++) {
      const tt = 0.25 + 0.75 * (m + r.random()) / 4, dd = dirAt(bp, tt);
      const sb = path(r, at(bp, tt), [dd[0] + r.uniform(-1, 1), dd[1] + r.uniform(-1, 1), dd[2] + r.uniform(-0.25, 0.25)], r.uniform(1.0, 2.0), 3, 0.2, -0.05);
      T.tube(3, sb, taper(0.03, 0.01, 4));
      foliage(T, sb, 2, 1.6, { t0: 0.3, spread: 0.45, droop: 0.25, sag: -0.1 });
    }
    hangMoss(T, bp, 1 + Math.floor(r.random() * 2.0 * moss), 0.8, 1.9);
  }
  return T;
}

function pine(seed, { H = 23 } = {}) {
  const T = new Tree(seed, 'pine_twig', 'pine'), r = T.r, br = 0.27; T.keep1 = 0.8;      // few big needle cards: the reduced model must keep most of them
  const tr = path(r, [0, 0, -0.5], [r.uniform(-0.05, 0.05), r.uniform(-0.05, 0.05), 1], H + 0.5, 12, 0.02);
  T.tube(0, tr, [br * 1.35, ...Array.from({ length: 12 }, (_, i) => br * (1 - 0.72 * ((i + 1) / 12)))]);
  T.center = [0, 0, H * 0.8]; T.puff = 0.6;
  for (let k = 0; k < 3; k++) { const st = path(r, at(tr, r.uniform(0.35, 0.6)), sph(r.uniform(0, TAU), r.uniform(-0.1, 0.4)), r.uniform(0.6, 1.6), 3, 0.15); T.tube(2, st, taper(0.04, 0.012, 4)); }   // dead stubs on the bare bole
  const nb = r.randint(22, 27), g = () => greens(r, 1.0, -0.03);
  for (let i = 0; i < nb; i++) {
    const t = 0.54 + 0.45 * (i + r.random() * 0.5) / nb, az = i * 2.39996 + r.uniform(-0.4, 0.4), L = r.uniform(2.8, 5.6) * (1.25 - 0.55 * (t - 0.54) / 0.46);
    const bp = path(r, at(tr, t), sph(az, r.uniform(0.05, 0.55)), L, 6, 0.16, 0.035);
    T.tube(1, bp, taper(0.085, 0.02, 7));
    for (let m = 0; m < 5; m++) {
      const tt = 0.3 + 0.7 * (m + r.random()) / 5, dd = dirAt(bp, tt), j = rv(r, 0.8);
      const sb = path(r, at(bp, tt), [dd[0] + j[0], dd[1] + j[1], dd[2] + j[2] + 0.35], r.uniform(0.8, 1.7), 3, 0.2, 0.05);
      T.tube(3, sb, taper(0.025, 0.01, 4));
      for (let c = 0; c < 2; c++) { const d2 = dirAt(sb, 0.9), j2 = rv(r, 0.5); T.card('leaf', at(sb, 0.55 + 0.45 * c), [d2[0] + j2[0], d2[1] + j2[1], d2[2] + j2[2] + 0.3], 2.2 * r.uniform(0.85, 1.25), 2.2 * r.uniform(0.85, 1.25), { tint: g(), droop: 0 }); }
    }
    const de = dirAt(bp, 0.99); T.card('leaf', bp[bp.length - 1], [de[0], de[1], de[2] + 0.4], 2.6, 2.6, { tint: g(), droop: 0 });
  }
  return T;
}

function palm(seed, { H = 9.5, lean = 0 } = {}) {
  const T = new Tree(seed, 'palm_frond', 'palm'), r = T.r;
  const tr = path(r, [0, 0, -0.4], [lean, 0, 1], H + 0.4, 10, 0.02, lean ? 0.012 : 0);
  T.tube(0, tr, [0.3, 0.215, 0.185, 0.185, 0.185, 0.185, 0.185, 0.185, 0.2, 0.26, 0.24]);
  const top = tr[tr.length - 1], n = 56; T.center = top.slice(); T.puff = 0.5;      // a full round cabbage-palm head
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), el = 1.3 - t * 2.35 + r.uniform(-0.12, 0.12), az = i * 2.39996 + r.uniform(-0.25, 0.25), d = sph(az, el), dead = t > 0.84;      // 0 = youngest (upright spear) .. 1 = oldest (hanging)
    const s = r.uniform(0.82, 1.0) * (dead ? 0.8 : 1), tint = dead ? [0.78, 0.6, 0.36] : greens(r, 1.0, 0.02), side = [-Math.sin(az), Math.cos(az), 0];
    let nn = nrm(cross(d, side)); if (nn[2] < 0) nn = mul(nn, -1);
    T.card('leaf', [top[0] + d[0] * 0.1, top[1] + d[1] * 0.1, top[2] - 0.25 * t + d[2] * 0.1], d, 3.0 * s, 2.7 * s, { tint, droop: 0.1 + 0.32 * t, fold: 0.22, segs: 4, normal: nn, key: 0.2 + 0.6 * (i % 2) });
  }
  return T;
}

/** wax myrtle / young broadleaf: the understory that closes the gap between the ground and the crowns */
function shrub(seed, { size = 3 } = {}) {
  const T = new Tree(seed, 'laurel_twig', 'myrtle'), r = T.r; T.center = [0, 0, size * 0.45]; T.puff = 0.7;
  for (let i = 0, n = r.randint(5, 7) + Math.floor(size / 2.5); i < n; i++) {
    const st = path(r, [r.uniform(-0.2, 0.2) * size / 3, r.uniform(-0.2, 0.2) * size / 3, -0.2], sph(r.uniform(0, TAU), r.uniform(0.75, 1.35)), size * r.uniform(0.6, 1.0), 5, 0.2);
    T.tube(1, st, taper(0.05 * Math.sqrt(size / 3), 0.012, 6));
    foliage(T, st, 5 + Math.floor(size / 2), 1.1, { t0: 0.25, spread: 0.9, droop: 0.1 });
    for (let m = 0; m < 3 + Math.floor(size / 2); m++) {
      const tw = path(r, at(st, r.uniform(0.3, 0.9)), sph(r.uniform(0, TAU), r.uniform(0.1, 1.0)), size * r.uniform(0.2, 0.4), 3, 0.3);
      T.tube(3, tw, taper(0.02, 0.008, 4)); foliage(T, tw, 3, 1.0, { t0: 0.2, spread: 0.9 });
    }
  }
  return T;
}

/** young broadleaf tree of the forest's under-layer (5-9 m): a thin leader branched from near the ground, an oval crown of small sprays */
function sapling(seed, { H = 7, atlas = 'laurel_twig', wide = 1, low = 0.1 } = {}) {
  const T = new Tree(seed, atlas, atlas === 'oak_twig' ? 'oak' : 'laurel'), r = T.r; T.keep1 = 0.62; T.puff = 0.7;
  const tr = path(r, [0, 0, -0.3], [r.uniform(-0.12, 0.12), r.uniform(-0.12, 0.12), 1], H + 0.3, 8, 0.07);
  T.tube(1, tr, taper(0.045 + H * 0.011, 0.018, 9));
  T.center = [0, 0, H * 0.55];
  const nb = Math.round(H * 3.1);
  for (let i = 0; i < nb; i++) {
    const t = low + (0.97 - low) * (i + r.random() * 0.6) / nb, az = i * 2.39996 + r.uniform(-0.5, 0.5);
    const env = Math.sin(Math.PI * Math.pow((t - low) / (1 - low), 0.72));                 // oval crown, widest about 40% of the way up
    const L = (0.55 + 2.5 * env) * wide * (H / 7) * r.uniform(0.7, 1.25), bp = path(r, at(tr, t), sph(az, r.uniform(0.1, 0.75)), L, 4, 0.22, 0.02);
    T.tube(3, bp, taper(0.03, 0.009, 5));
    foliage(T, bp, 3 + Math.round(L * 1.5), 1.2, { t0: 0.12, spread: 0.85, droop: 0.15 });
    for (let m = 0; m < 2; m++) { const tt = r.uniform(0.3, 0.92), dd = dirAt(bp, tt), j = rv(r, 0.9);      // side sprays (cards only: twigs this thin are not worth their triangles)
      const p0 = at(bp, tt), d1 = nrm([dd[0] + j[0], dd[1] + j[1], dd[2] + j[2] + 0.1]), tw = [p0, add(p0, mul(d1, r.uniform(0.7, 1.4)))]; foliage(T, tw, 3, 1.1, { t0: 0.1, spread: 0.85 }); }
  }
  foliage(T, tr, 4, 1.2, { t0: 0.86, spread: 0.8 });                                         // the leader's tip
  return T;
}

function palmetto(seed) {
  const T = new Tree(seed, 'palm_frond', 'palmetto'), r = T.r; T.center = [0, 0, 0.3]; T.puff = 0.5;
  for (let i = 0, n = r.randint(13, 17); i < n; i++) {
    const az = i * 2.39996 + r.uniform(-0.3, 0.3), d = sph(az, r.uniform(0.35, 1.25)), s = r.uniform(0.42, 0.6), side = [-Math.sin(az), Math.cos(az), 0];
    let nn = nrm(cross(d, side)); if (nn[2] < 0) nn = mul(nn, -1);
    T.card('leaf', [r.uniform(-0.25, 0.25), r.uniform(-0.25, 0.25), 0], d, 2.7 * s, 2.4 * s, { tint: greens(r, 0.95, -0.02), droop: 0.06, fold: 0.2, segs: 3, normal: nn });
  }
  return T;
}

function snag(seed, { H = 11 } = {}) {
  const T = new Tree(seed, 'oak_twig', 'snag'), r = T.r;
  const tr = path(r, [0, 0, -0.4], [r.uniform(-0.1, 0.1), 0, 1], H, 8, 0.05);
  T.tube(0, tr, taper(0.24, 0.05, 9));
  for (let i = 0; i < 6; i++) { const t = r.uniform(0.35, 0.95), bp = path(r, at(tr, t), sph(r.uniform(0, TAU), r.uniform(0.1, 0.9)), r.uniform(1.2, 3.2) * (1.2 - t), 4, 0.25); T.tube(1, bp, taper(0.07 * (1.2 - t), 0.012, 5)); }
  return T;
}

// ---- every tree in the game: name -> recipe. `like` = the hand-placed model whose spacing / height range a new variant inherits (vegetation.js KIND) ----
export const SPECIES = {
  oak_a: () => liveOak(11), oak_b: () => liveOak(12, { moss: 1.4, spread: 0.45 }), oak_c: () => liveOak(13, { lean: 0.55, moss: 1.2, spread: 0.35 }),
  oak_d: () => liveOak(14, { moss: 1.1, spread: 0.95 }), oak_e: () => liveOak(15, { moss: 1.6, spread: 0.8 }),
  oak_f: () => liveOak(16, { moss: 0.8, spread: 0.12 }), oak_g: () => liveOak(17, { moss: 1.3, spread: 0.6 }), oak_h: () => liveOak(18, { moss: 1.0, spread: 0.3, big: 0.86 }),
  laurel_a: () => laurel(21), laurel_b: () => laurel(22, { moss: 0.12 }), laurel_c: () => laurel(23, { moss: 0.5, tall: 1.25 }), laurel_d: () => laurel(24, { moss: 0.2, tall: 0.8 }),
  laurel_e: () => laurel(25, { moss: 0.3, tall: 1.1, low: 0.6, skew: 0.5 }), laurel_f: () => laurel(26, { moss: 0.1, tall: 0.92, low: 0.9 }), laurel_g: () => laurel(27, { moss: 0.4, skew: 0.8, low: 0.3 }),
  laurel_h: () => laurel(28, { moss: 0.2, tall: 0.68, low: 1.0, skew: 0.3 }), laurel_i: () => laurel(29, { moss: 0.25, tall: 1.18, low: 0.2, skew: 0.6 }),
  cypress_a: () => cypress(31, { H: 25 }), cypress_b: () => cypress(32, { H: 28, crown: 0.8, moss: 1.4, sparse: true }), cypress_c: () => cypress(33, { H: 20, crown: 0.9, moss: 0.7 }),
  cypress_d: () => cypress(34, { H: 23, crown: 1.15 }), cypress_e: () => cypress(35, { H: 26.5, crown: 1.0, moss: 1.2 }), cypress_f: () => cypress(36, { H: 21.5, crown: 0.85, moss: 0.8, sparse: true }),
  palm_a: () => palm(41, { H: 9.5 }), palm_b: () => palm(42, { H: 7, lean: 0.12 }), palm_c: () => palm(43, { H: 11.5, lean: -0.07 }), palm_d: () => palm(44, { H: 13.5, lean: 0.09 }),
  palm_e: () => palm(45, { H: 8.2, lean: -0.1 }), palm_f: () => palm(46, { H: 10.5, lean: 0.05 }),
  pine_a: () => pine(51, { H: 23 }), pine_b: () => pine(52, { H: 19 }), pine_c: () => pine(53, { H: 21 }), pine_d: () => pine(54, { H: 25 }), pine_e: () => pine(55, { H: 17.5 }),
  myrtle_a: () => shrub(61, { size: 3.0 }), myrtle_b: () => shrub(62, { size: 3.6 }), myrtle_c: () => shrub(63, { size: 2.5 }), myrtle_d: () => shrub(64, { size: 4.6 }),
  palmetto_a: () => palmetto(71), palmetto_b: () => palmetto(72), palmetto_c: () => palmetto(73), snag_a: () => snag(81),
  // the forest's under-layer: young broadleaf trees and young cabbage palms
  sapling_a: () => sapling(91, { H: 7 }), sapling_b: () => sapling(92, { H: 8.5, wide: 0.85 }), sapling_c: () => sapling(93, { H: 5.6, wide: 1.25, low: 0.05 }),
  sapling_d: () => sapling(94, { H: 7.5, atlas: 'oak_twig', wide: 1.15 }), sapling_e: () => sapling(95, { H: 6.2, atlas: 'oak_twig', low: 0.2 }),
  palmlet_a: () => palm(47, { H: 2.4 }), palmlet_b: () => palm(48, { H: 4.2, lean: 0.1 }),
};
/** other models a scattered tree may turn into (picked by position), so the same tree does not keep coming round */
export const ALT = { oak_a: ['oak_f', 'oak_h'], oak_b: ['oak_g'], oak_e: ['oak_g'], laurel_a: ['laurel_e', 'laurel_g'], laurel_b: ['laurel_f', 'laurel_i'], laurel_c: ['laurel_i'], laurel_d: ['laurel_h', 'laurel_f'],
  cypress_a: ['cypress_e'], cypress_b: ['cypress_f'], cypress_d: ['cypress_e'], palm_a: ['palm_f'], palm_b: ['palm_e'], pine_a: ['pine_d'], pine_b: ['pine_e'],
  myrtle_a: ['myrtle_b', 'myrtle_c', 'myrtle_d'], palmetto_a: ['palmetto_b', 'palmetto_c'] };

/** grow one tree: { name, sp, leafAtlas, height, radius, lods: [{ bark, leaf, moss }, { .. }] } (geometries, y up, base at the origin) */
export function growTree(name, ATLAS) {
  const T = SPECIES[name](), [height, radius] = T.bounds();
  return { name, sp: T.sp, leafAtlas: T.leafAtlas, height, radius, lods: [T.build(0, ATLAS), T.build(1, ATLAS)] };
}

// ---- impostor bake: the full model drawn side-on, once as albedo (+ coverage in alpha) and once as crown normals (+ leaf / wood flag in alpha) ----
const BAKE_V = /* glsl */ `varying vec2 vUv; varying vec3 vN; varying vec3 vC;
  void main() { vUv = uv; vN = normal;
    #ifdef USE_COLOR
      vC = color;
    #else
      vC = vec3(1.0);
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BAKE_F = /* glsl */ `uniform sampler2D map; uniform vec3 uColor; uniform float uAlphaTest, uMode, uLeafy; varying vec2 vUv; varying vec3 vN; varying vec3 vC;
  void main() { vec4 t = texture2D(map, vUv); if (t.a < uAlphaTest) discard;
    gl_FragColor = uMode < 0.5 ? vec4(t.rgb * uColor * vC, 1.0) : vec4(normalize(vN) * 0.5 + 0.5, uLeafy); }`;
const COPY_F = /* glsl */ `uniform sampler2D tSrc; uniform vec2 uScale; varying vec2 vUv; void main() { gl_FragColor = texture2D(tSrc, vUv * uScale); }`;
let bakeKit = null;
export function bakeImpostor(renderer, model, tex, px = 512) {
  const K = bakeKit ||= { work: new THREE.WebGLRenderTarget(1280, 640, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(),
    quad: new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uScale: { value: new THREE.Vector2(1, 1) } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: COPY_F, depthTest: false, depthWrite: false })),
    qcam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  const parts = model.lods[0], H = model.height; let R = 0.5;
  for (const k of ['bark', 'leaf', 'moss']) { const g = parts[k]; if (!g) continue; const p = g.attributes.position; for (let i = 0; i < p.count; i++) R = Math.max(R, Math.abs(p.getX(i))); }
  R *= 1.02; const h = Math.min(px, 640), w = Math.min(1280, Math.max(8, Math.round(h * 2 * R / H))), aspect = w / h, leafCol = LEAF[model.leafAtlas].color;
  const mk = (map, color, vc, alphaTest, leafy) => new THREE.ShaderMaterial({ uniforms: { map: { value: map }, uColor: { value: new THREE.Vector3(...color) }, uAlphaTest: { value: alphaTest }, uMode: { value: 0 }, uLeafy: { value: leafy } },
    vertexColors: vc, side: THREE.DoubleSide, vertexShader: BAKE_V, fragmentShader: BAKE_F });
  const meshes = [];
  if (parts.bark) meshes.push(new THREE.Mesh(parts.bark, mk(tex.bark[BARK[model.sp][0]], BARK[model.sp][1], false, 0, 0)));
  if (parts.leaf) meshes.push(new THREE.Mesh(parts.leaf, mk(tex.leaf[model.leafAtlas], leafCol, true, LEAF[model.leafAtlas].alphaTest ?? 0.38, 1)));
  if (parts.moss) meshes.push(new THREE.Mesh(parts.moss, mk(tex.leaf.moss, LEAF.moss.color, true, LEAF.moss.alphaTest ?? 0.38, 1)));
  for (const m of meshes) { m.frustumCulled = false; K.scene.add(m); }
  const halfW = aspect * H / 2; Object.assign(K.cam, { left: -halfW, right: halfW, top: H, bottom: 0, near: 0.1, far: 400 }); K.cam.position.set(0, 0, 200); K.cam.lookAt(0, 0, 0); K.cam.updateProjectionMatrix(); K.cam.updateMatrixWorld();
  const prevRT = renderer.getRenderTarget(), prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha(), prevAuto = renderer.autoClear, out = [];
  renderer.autoClear = true;
  for (let mode = 0; mode < 2; mode++) {
    for (const m of meshes) m.material.uniforms.uMode.value = mode;
    K.work.viewport.set(0, 0, w, h); K.work.scissor.set(0, 0, w, h); K.work.scissorTest = true;
    if (mode === 0) renderer.setClearColor(new THREE.Color(leafCol[0] * 0.05, leafCol[1] * 0.085, leafCol[2] * 0.013), 0); else renderer.setClearColor(new THREE.Color(0.5, 0.72, 0.72), 1);
    renderer.setRenderTarget(K.work); renderer.clear(); renderer.render(K.scene, K.cam);
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: mode === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: 4 });
    K.quad.material.uniforms.tSrc.value = K.work.texture; K.quad.material.uniforms.uScale.value.set(w / 1280, h / 640);
    renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(K.quad, K.qcam);
    out.push(rt.texture);
  }
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevCol, prevA); renderer.autoClear = prevAuto;
  for (const m of meshes) { K.scene.remove(m); m.material.dispose(); }
  return { map: out[0], nrm: out[1], aspect, height: H, h, w };
}
