// Pose descriptors and nearest neighbor matching.
// Pure module, no DOM, so the same code runs in the browser and in node tests.
//
// A person is a Float32Array(51), 17 COCO keypoints as x, y, confidence.
// x and y are in any isotropic unit (pixels), y grows downward.
// 0 nose 1 Leye 2 Reye 3 Lear 4 Rear 5 Lsh 6 Rsh 7 Lel 8 Rel 9 Lwr 10 Rwr
// 11 Lhip 12 Rhip 13 Lknee 14 Rknee 15 Lank 16 Rank

export const KP_CONF = 0.45;
const SWAP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15];

// MediaPipe Pose Landmarker (33 points) to COCO 17
export const MP_TO_COCO = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

export const SKELETON = [
  [5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12],
  [11, 13], [13, 15], [12, 14], [14, 16], [0, 5], [0, 6],
];

// Weights. Tunable from the URL in the app (wp, wb, miss).
export const TUNE = {
  pairWeight: 3.0,   // how much the between-people features count
  bodyWeight: 1.0,   // how much each person's own pose counts
  missPenalty: 0.5,  // cost when the work lacks features the query has
  extraPenalty: 0.12, // cost when the work has features the query lacks
  smallPenalty: 0.18, // cost for works where the matched figures are small in the image
  // Works with no people in them are matched by silhouette. Their distance is
  // shapeBias + shapeScale * (1 - similarity), on the same scale as the pose distance.
  shapeScale: 0.5,
  shapeBias: 0.0,
  shape: true         // false leaves shape works out
};

const X = (p, i) => p[i * 3], Y = (p, i) => p[i * 3 + 1], C = (p, i) => p[i * 3 + 2];
const ok = (p, i) => C(p, i) >= KP_CONF;

export function mirrorPerson(p) {
  const q = new Float32Array(51);
  for (let i = 0; i < 17; i++) {
    const j = SWAP[i];
    q[i * 3] = -X(p, j); q[i * 3 + 1] = Y(p, j); q[i * 3 + 2] = C(p, j);
  }
  return q;
}

// Per person features. 26 dims.
//  0..19 ten limb directions as unit vectors
// 20..21 shoulder line over body scale (says frontal vs profile)
// 22..25 wrists relative to the shoulder midpoint, squashed
export const P_DIM = 26;
const LIMBS = [[5, 7], [7, 9], [6, 8], [8, 10], null, null, [11, 13], [13, 15], [12, 14], [14, 16]];
const P_W = new Float32Array(P_DIM);
[1, 1, 1, 1, 0.8, 0.5, 0.35, 0.25, 0.35, 0.25].forEach((w, i) => { P_W[i * 2] = w; P_W[i * 2 + 1] = w; });
P_W[20] = P_W[21] = 0.5;
P_W[22] = P_W[23] = P_W[24] = P_W[25] = 1.0;

// Pair features. 8 dims, see pairGeometry for the raw values behind them.
export const PAIR_DIM = 8;
const PAIR_W = new Float32Array([4, 1.5, 1, 4, 2.5, 2.5, 2, 2.5]);

const g1 = d => d / (d + 1);
const g2 = d => d / (d + 2);

// Body frame of one person. Returns null when there is not enough to go on.
export function bodyFrame(p) {
  if (!ok(p, 5) || !ok(p, 6)) return null;
  const sx = (X(p, 5) + X(p, 6)) / 2, sy = (Y(p, 5) + Y(p, 6)) / 2;
  const sw = Math.hypot(X(p, 5) - X(p, 6), Y(p, 5) - Y(p, 6));
  let hx = null, hy = null;
  if (ok(p, 11) && ok(p, 12)) { hx = (X(p, 11) + X(p, 12)) / 2; hy = (Y(p, 11) + Y(p, 12)) / 2; }
  else if (ok(p, 11)) { hx = X(p, 11); hy = Y(p, 11); }
  else if (ok(p, 12)) { hx = X(p, 12); hy = Y(p, 12); }
  let s = 1.25 * sw;
  if (hx !== null) s = Math.max(s, Math.hypot(sx - hx, sy - hy));
  if (ok(p, 0)) s = Math.max(s, 1.7 * Math.hypot(X(p, 0) - sx, Y(p, 0) - sy));
  if (!(s > 1e-6)) return null;
  // torso center. Without hips, guess it half a body scale below the shoulders
  const cx = hx !== null ? (sx + hx) / 2 : sx;
  const cy = hx !== null ? (sy + hy) / 2 : sy + 0.5 * s;
  // head point
  let headx = null, heady = null;
  if (ok(p, 0)) { headx = X(p, 0); heady = Y(p, 0); }
  else if (ok(p, 3) && ok(p, 4)) { headx = (X(p, 3) + X(p, 4)) / 2; heady = (Y(p, 3) + Y(p, 4)) / 2; }
  // horizontal extent of visible points
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < 17; i++) if (ok(p, i)) { x0 = Math.min(x0, X(p, i)); x1 = Math.max(x1, X(p, i)); }
  return { s, sx, sy, hx, hy, cx, cy, headx, heady, x0, x1 };
}

export function personFeatures(p, f = bodyFrame(p)) {
  if (!f) return null;
  const v = new Float32Array(P_DIM), m = new Float32Array(P_DIM);
  const unit = (slot, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy);
    if (n < 1e-6) return;
    v[slot * 2] = dx / n; v[slot * 2 + 1] = dy / n; m[slot * 2] = m[slot * 2 + 1] = 1;
  };
  LIMBS.forEach((l, i) => { if (l && ok(p, l[0]) && ok(p, l[1])) unit(i, X(p, l[0]), Y(p, l[0]), X(p, l[1]), Y(p, l[1])); });
  if (f.hx !== null) unit(4, f.hx, f.hy, f.sx, f.sy);
  if (ok(p, 0)) unit(5, f.sx, f.sy, X(p, 0), Y(p, 0));
  v[20] = (X(p, 6) - X(p, 5)) / f.s; v[21] = (Y(p, 6) - Y(p, 5)) / f.s; m[20] = m[21] = 1;
  [9, 10].forEach((w, k) => {
    if (!ok(p, w)) return;
    v[22 + k * 2] = Math.tanh((X(p, w) - f.sx) / f.s / 2);
    v[23 + k * 2] = Math.tanh((Y(p, w) - f.sy) / f.s / 2);
    m[22 + k * 2] = m[23 + k * 2] = 1;
  });
  return { v, m };
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Distance from the nearest visible wrist of a to the body of b (torso line and shoulders)
function wristToBody(a, b, fb) {
  let best = Infinity;
  for (const w of [9, 10]) {
    if (!ok(a, w)) continue;
    const px = X(a, w), py = Y(a, w);
    const bx = fb.hx !== null ? fb.hx : fb.sx, by = fb.hx !== null ? fb.hy : fb.sy + fb.s;
    best = Math.min(best, segDist(px, py, fb.sx, fb.sy, bx, by),
      Math.hypot(px - X(b, 5), py - Y(b, 5)), Math.hypot(px - X(b, 6), py - Y(b, 6)));
  }
  return best;
}

// Raw geometry between two people, in units of their mean body scale.
// a must be the person on the left. Infinity means not measurable.
export function pairGeometry(a, b, fa = bodyFrame(a), fb = bodyFrame(b)) {
  if (!fa || !fb) return null;
  const S = (fa.s + fb.s) / 2;
  let ww = Infinity;
  for (const i of [9, 10]) for (const j of [9, 10]) {
    if (ok(a, i) && ok(b, j)) ww = Math.min(ww, Math.hypot(X(a, i) - X(b, j), Y(a, i) - Y(b, j)));
  }
  const hh = fa.headx !== null && fb.headx !== null ? Math.hypot(fa.headx - fb.headx, fa.heady - fb.heady) : Infinity;
  const ov = Math.max(0, Math.min(fa.x1, fb.x1) - Math.max(fa.x0, fb.x0)) /
    Math.max(1e-6, Math.min(fa.x1 - fa.x0, fb.x1 - fb.x0));
  return {
    S,
    dx: (fb.cx - fa.cx) / S,
    dy: (fb.cy - fa.cy) / S,
    dist: Math.hypot(fb.cx - fa.cx, fb.cy - fa.cy) / S,
    size: Math.log(fb.s / fa.s),
    ww: ww / S,
    wbA: wristToBody(a, b, fb) / S,  // a's hand on b
    wbB: wristToBody(b, a, fa) / S,  // b's hand on a
    hh: hh / S,
    ov: Math.min(1, ov),
  };
}

function pairVector(g) {
  const v = new Float32Array(PAIR_DIM), m = new Float32Array(PAIR_DIM);
  const set = (i, val) => { if (Number.isFinite(val)) { v[i] = val; m[i] = 1; } };
  set(0, g2(Math.abs(g.dx)));
  set(1, Math.tanh(g.dy / 2));
  set(2, Math.max(-1, Math.min(1, g.size)));
  set(3, g1(g.ww));
  set(4, g1(g.wbA));
  set(5, g1(g.wbB));
  set(6, g1(g.hh));
  set(7, g.ov);
  return { v, m };
}

export const D_PAIR = PAIR_DIM + 2 * P_DIM;

// Full descriptor for two people. Orders them left to right itself.
// Returns {v, wm} where wm is weight times mask, or null.
export function pairDescriptor(p, q) {
  let fp = bodyFrame(p), fq = bodyFrame(q);
  if (!fp || !fq) return null;
  if (fq.cx < fp.cx) { [p, q] = [q, p]; [fp, fq] = [fq, fp]; }
  const g = pairGeometry(p, q, fp, fq);
  const pv = pairVector(g), a = personFeatures(p, fp), b = personFeatures(q, fq);
  const v = new Float32Array(D_PAIR), wm = new Float32Array(D_PAIR);
  v.set(pv.v, 0); v.set(a.v, PAIR_DIM); v.set(b.v, PAIR_DIM + P_DIM);
  for (let i = 0; i < PAIR_DIM; i++) wm[i] = pv.m[i] * PAIR_W[i];
  for (let i = 0; i < P_DIM; i++) {
    wm[PAIR_DIM + i] = a.m[i] * P_W[i];
    wm[PAIR_DIM + P_DIM + i] = b.m[i] * P_W[i];
  }
  return { v, wm, geo: g, left: p, right: q };
}

export function singleDescriptor(p) {
  const f = personFeatures(p);
  if (!f) return null;
  const wm = new Float32Array(P_DIM);
  for (let i = 0; i < P_DIM; i++) wm[i] = f.m[i] * P_W[i];
  return { v: f.v, wm };
}

// Masked weighted distance over one group of dims.
function groupDist(qv, qw, xv, xw, xo, from, to) {
  let num = 0, both = 0, qsum = 0, xsum = 0;
  for (let i = from; i < to; i++) {
    const a = qw[i], b = xw[xo + i];
    qsum += a; xsum += b;
    if (a > 0 && b > 0) { const d = qv[i] - xv[xo + i]; num += a * d * d; both += a; }
  }
  if (qsum === 0) return 0;            // query has nothing here, group is neutral
  if (both === 0) return 1;            // nothing in common
  return num / both + TUNE.missPenalty * (1 - both / qsum) + TUNE.extraPenalty * (1 - both / Math.max(xsum, 1e-6));
}

export function pairDistance(q, xv, xw, xo) {
  return TUNE.pairWeight * groupDist(q.v, q.wm, xv, xw, xo, 0, PAIR_DIM) +
    TUNE.bodyWeight * 0.5 * (groupDist(q.v, q.wm, xv, xw, xo, PAIR_DIM, PAIR_DIM + P_DIM) +
      groupDist(q.v, q.wm, xv, xw, xo, PAIR_DIM + P_DIM, D_PAIR));
}

// ---- index ------------------------------------------------------------------

function unpackFigure(flat, w, h) {
  const p = new Float32Array(51);
  for (let i = 0; i < 17; i++) {
    p[i * 3] = flat[i * 3] / 1000 * w;
    p[i * 3 + 1] = flat[i * 3 + 1] / 1000 * h;
    p[i * 3 + 2] = (flat[i * 3 + 2] + 0.5) / 10;
  }
  return p;
}

// Turn the loaded index.json into flat descriptor tables.
// shapeDoc and shapeBytes are data/shapes.json and data/shapes.bin, both optional.
export function buildIndex(doc, shapeDoc = null, shapeBytes = null) {
  const works = doc.works.map(r => ({
    id: r[0], title: r[1], artist: r[2], date: r[3], medium: r[4], credit: r[5], cls: r[6],
    onView: !!r[7], img: doc.imgPrefix + r[8], w: r[9], h: r[10],
    figs: r[11].map(f => unpackFigure(f, r[9], r[10])),
    url: `https://www.moma.org/collection/works/${r[0]}`,
  }));
  let shapes = null;
  if (shapeDoc && shapeBytes && shapeBytes.length === shapeDoc.works.length * SHAPE_D) {
    const have = new Set(works.map(w => w.id));
    const rows = [];
    shapeDoc.works.forEach((r, i) => {
      if (have.has(r[0])) return;
      rows.push(i);
      works.push({
        id: r[0], title: r[1], artist: r[2], date: r[3], medium: r[4], credit: r[5], cls: r[6],
        onView: !!r[7], img: shapeDoc.imgPrefix + r[8], w: r[9], h: r[10], figs: [], box: r[11],
        url: `https://www.moma.org/collection/works/${r[0]}`,
      });
    });
    const v = new Float32Array(rows.length * SHAPE_D), first = works.length - rows.length;
    rows.forEach((src, i) => {
      const g = v.subarray(i * SHAPE_D, (i + 1) * SHAPE_D);
      for (let k = 0; k < SHAPE_D; k++) g[k] = shapeBytes[src * SHAPE_D + k] / 255;
      unitize(g);
    });
    shapes = { v, n: rows.length, first };
  }
  // works that share an artist and a title (a series, panels of one piece) get one id,
  // so the app can avoid showing five of them in a row
  const seriesIds = new Map();
  works.forEach(w => {
    const key = `${w.artist}|${w.title.replace(/[\d#]+/g, "").trim()}`;
    if (!seriesIds.has(key)) seriesIds.set(key, seriesIds.size);
    w.series = seriesIds.get(key);
  });
  const pairs = [], singles = [];
  works.forEach((w, wi) => {
    const framed = w.figs.map(f => ({ f, fr: bodyFrame(f) })).filter(o => o.fr).sort((a, b) => a.fr.cx - b.fr.cx);
    if (framed.length === 1) {
      const d = singleDescriptor(framed[0].f);
      if (d) singles.push({ wi, d, figs: [framed[0].f] });
    }
    // neighbors left to right. A work with five figures gives four pairs
    for (let i = 0; i + 1 < framed.length; i++) {
      const d = pairDescriptor(framed[i].f, framed[i + 1].f);
      if (d) pairs.push({ wi, d, figs: [d.left, d.right], geo: d.geo });
    }
  });
  const pack = (items, dim) => {
    const v = new Float32Array(items.length * dim), wm = new Float32Array(items.length * dim);
    items.forEach((it, i) => { v.set(it.d.v, i * dim); wm.set(it.d.wm, i * dim); });
    // how tall the matched figures are in the image, 0..1
    const prom = Float32Array.from(items, it => {
      const h = works[it.wi].h;
      let sum = 0;
      for (const f of it.figs) {
        let y0 = Infinity, y1 = -Infinity;
        for (let k = 0; k < 17; k++) if (f[k * 3 + 2] >= KP_CONF) { y0 = Math.min(y0, f[k * 3 + 1]); y1 = Math.max(y1, f[k * 3 + 1]); }
        sum += Math.max(0, y1 - y0) / h;
      }
      return sum / it.figs.length;
    });
    return { v, wm, dim, n: items.length, work: Int32Array.from(items, it => it.wi), items, prom };
  };
  return { works, pairs: pack(pairs, D_PAIR), singles: pack(singles, P_DIM), shapes, counts: doc.counts, built: doc.built };
}

// ---- shape ------------------------------------------------------------------
// People and works that are not people meet on a 16 by 16 grid. A work's grid is its
// cut out silhouette (build/shape_index.py). The people at the camera are drawn into
// the same grid as thick stick figures, fitted to their bounding box without stretching.
export const SHAPE_S = 16, SHAPE_D = SHAPE_S * SHAPE_S;
const LIMB = 0.17, HEAD = 0.3, SUB = 3;
const SHAPE_BONES = [[5, 7], [7, 9], [6, 8], [8, 10], [5, 6], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];

function unitize(g) {
  let m = 0;
  for (let k = 0; k < g.length; k++) m += g[k];
  m /= g.length;
  let n = 0;
  for (let k = 0; k < g.length; k++) { g[k] -= m; n += g[k] * g[k]; }
  n = Math.sqrt(n) || 1;
  for (let k = 0; k < g.length; k++) g[k] /= n;
  return g;
}

// -> { g: Float32Array(256) zero mean and unit length, cx, cy, side } or null
export function silhouette(people) {
  const caps = [];
  for (const p of people) {
    const f = bodyFrame(p);
    if (!f) continue;
    const r = LIMB * f.s;
    for (const [a, b] of SHAPE_BONES) if (ok(p, a) && ok(p, b)) caps.push([X(p, a), Y(p, a), X(p, b), Y(p, b), r]);
    const sw = Math.hypot(X(p, 5) - X(p, 6), Y(p, 5) - Y(p, 6));
    // torso. With the hips out of frame, guess them one body scale below the shoulders
    const hx = f.hx !== null ? f.hx : f.sx, hy = f.hx !== null ? f.hy : f.sy + f.s;
    caps.push([f.sx, f.sy, hx, hy, Math.max(0.5 * sw, r)]);
    if (f.headx !== null) caps.push([f.headx, f.heady, f.headx, f.heady, HEAD * f.s]);
  }
  if (!caps.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [ax, ay, bx, by, r] of caps) {
    x0 = Math.min(x0, ax - r, bx - r); x1 = Math.max(x1, ax + r, bx + r);
    y0 = Math.min(y0, ay - r, by - r); y1 = Math.max(y1, ay + r, by + r);
  }
  const side = Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const n = SHAPE_S * SUB, g = new Float32Array(SHAPE_D);
  for (let j = 0; j < n; j++) {
    const py = cy - side / 2 + (j + 0.5) / n * side;
    for (let i = 0; i < n; i++) {
      const px = cx - side / 2 + (i + 0.5) / n * side;
      for (const [ax, ay, bx, by, r] of caps) {
        if (segDist(px, py, ax, ay, bx, by) <= r) { g[((j / SUB) | 0) * SHAPE_S + ((i / SUB) | 0)] += 1 / (SUB * SUB); break; }
      }
    }
  }
  return { g: unitize(g), cx, cy, side };
}

// The people's own skeletons moved onto a shape work, so the app can draw why it matched.
function onto(people, sil, work, mirrored) {
  const [bx0, by0, bx1, by1] = work.box;
  const wcx = (bx0 + bx1) / 2 * work.w, wcy = (by0 + by1) / 2 * work.h;
  const k = Math.max((bx1 - bx0) * work.w, (by1 - by0) * work.h) / sil.side;
  return people.map(p => {
    const q = new Float32Array(p);
    for (let i = 0; i < 17; i++) {
      const dx = (p[i * 3] - sil.cx) * (mirrored ? -1 : 1);
      q[i * 3] = wcx + dx * k; q[i * 3 + 1] = wcy + (p[i * 3 + 1] - sil.cy) * k;
    }
    return q;
  });
}

// Rank works for a query. people is one or two persons (Float32Array 51).
// Tries the query and its mirror image and keeps the better one per entry.
// opts.filter(work) can drop works, opts.penalty(workIndex) adds to the distance.
// opts.only "shape" leaves out every work with a person in it, "pose" leaves out the rest.
export function match(index, people, k = 8, opts = {}) {
  const two = people.length >= 2;
  const table = two ? index.pairs : index.singles;
  const q = two ? pairDescriptor(people[0], people[1]) : singleDescriptor(people[0]);
  const poses = opts.only !== "shape" && !!q, shapes = opts.only !== "pose";
  if (!q && !shapes) return { hits: [], q };
  const qm = !poses ? null : two ? pairDescriptor(mirrorPerson(people[0]), mirrorPerson(people[1])) : singleDescriptor(mirrorPerson(people[0]));
  const bestByWork = new Map();
  for (let i = 0; poses && i < table.n; i++) {
    const wi = table.work[i];
    if (opts.filter && !opts.filter(index.works[wi])) continue;
    const o = i * table.dim;
    let d, dm;
    if (two) { d = pairDistance(q, table.v, table.wm, o); dm = pairDistance(qm, table.v, table.wm, o); }
    else {
      d = groupDist(q.v, q.wm, table.v, table.wm, o, 0, P_DIM);
      dm = groupDist(qm.v, qm.wm, table.v, table.wm, o, 0, P_DIM);
    }
    let best = Math.min(d, dm) + TUNE.smallPenalty * (1 - Math.min(1, table.prom[i] / 0.5));
    if (opts.penalty) best += opts.penalty(wi);
    const prev = bestByWork.get(wi);
    if (!prev || best < prev.d) bestByWork.set(wi, { d: best, wi, entry: i, mirrored: dm < d });
  }
  const S = index.shapes, sil = S && TUNE.shape && shapes ? silhouette(people) : null;
  if (sil) {
    const g = sil.g, gm = new Float32Array(SHAPE_D);
    for (let j = 0; j < SHAPE_S; j++) for (let i = 0; i < SHAPE_S; i++) gm[j * SHAPE_S + i] = g[j * SHAPE_S + SHAPE_S - 1 - i];
    for (let i = 0; i < S.n; i++) {
      const wi = S.first + i;
      if (opts.filter && !opts.filter(index.works[wi])) continue;
      let a = 0, b = 0;
      for (let o = i * SHAPE_D, e = 0; e < SHAPE_D; e++, o++) { a += S.v[o] * g[e]; b += S.v[o] * gm[e]; }
      let d = TUNE.shapeBias + TUNE.shapeScale * (1 - Math.max(a, b));
      if (opts.penalty) d += opts.penalty(wi);
      bestByWork.set(wi, { d, wi, shape: Math.max(a, b), mirrored: b > a });
    }
  }
  const hits = [...bestByWork.values()].sort((a, b) => a.d - b.d).slice(0, k);
  hits.forEach(h => {
    h.work = index.works[h.wi];
    h.figs = h.shape === undefined ? table.items[h.entry].figs : onto(people, sil, h.work, h.mirrored);
  });
  return { hits, q };
}

// ---- gesture ----------------------------------------------------------------

export const GESTURES = ["alone", "apart", "wave", "reaching", "handshake", "together", "hug"];

function waving(p, f) {
  for (const [w, e, s] of [[9, 7, 5], [10, 8, 6]]) {
    if (ok(p, w) && Y(p, w) < Y(p, s) - 0.15 * f.s && (!ok(p, e) || Y(p, w) < Y(p, e))) return true;
  }
  return false;
}

// Rule based read of what two people are doing. Returns one of GESTURES.
export function classifyGesture(people) {
  if (people.length === 0) return "alone";
  if (people.length === 1) {
    const f = bodyFrame(people[0]);
    return f && waving(people[0], f) ? "wave" : "alone";
  }
  let [a, b] = people, fa = bodyFrame(a), fb = bodyFrame(b);
  if (!fa || !fb) return "alone";
  if (fb.cx < fa.cx) { [a, b] = [b, a]; [fa, fb] = [fb, fa]; }
  const g = pairGeometry(a, b, fa, fb);
  // a hand counts as on the other person only when it has left its owner's side
  const lifted = (p, f) => [9, 10].some(w => ok(p, w) && (Math.abs(X(p, w) - f.cx) > 0.75 * f.s || Y(p, w) < f.cy));
  const handOn = (g.wbA < 0.45 && lifted(a, fa) ? 1 : 0) + (g.wbB < 0.45 && lifted(b, fb) ? 1 : 0);
  if (g.dist < 0.7 || (g.dist < 1.3 && g.ov > 0.45) || (handOn === 2 && g.dist < 1.8) || (handOn === 1 && g.dist < 1.1)) return "hug";
  if (g.ww < 0.5 && g.dist >= 1.3) return "handshake";
  if (g.dist < 1.15) return "together";   // shoulder to shoulder
  if (waving(a, fa) || waving(b, fb)) return "wave";
  // an arm stretched toward the other person
  const reachA = [9, 10].some(w => ok(a, w) && (X(a, w) - fa.sx) / fa.s > 0.95);
  const reachB = [9, 10].some(w => ok(b, w) && (fb.sx - X(b, w)) / fb.s > 0.95);
  if (reachA || reachB || handOn >= 1 || (g.ww < 1.0 && g.dist > 1.8)) return "reaching";
  return "apart";
}
