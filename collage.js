// The collage, made in the browser. This is what a hosted copy of the app uses, where
// there is no collage/serve.py and no image cache. It follows the same rules as
// assemble() in collage/render.py. Artwork comes straight from MoMA's image server
// (which allows it), and the cut lines come from data/cuts, a few small files at a time.
//
//   const { canvas, credits } = await renderCollage(snaps, { layout: "spiral", ground: "martin" });
//
// snaps is what the app collects in an encounter. Each one needs work.id and work.img.
// The same works in the same order with the same rules always give the same picture.

export const W = 2400, H = 1600;
export const LAYOUTS = ["torn", "spiral", "fill", "diagonal"];
// The card's poster is "pose", the torn posters composed, with each sheet slid so its subject shows.
// "torn" is the tear as it was first written. The rest are the lab's older layouts.
const PHI = (1 + Math.sqrt(5)) / 2, SHARDS = 256;
const COBALT = "rgb(36,78,196)";

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const between = (r, a, b) => a + (b - a) * r();

const images = new Map(), shards = new Map();
function loadImage(url) {
  if (!images.has(url)) images.set(url, new Promise(res => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => res(im); im.onerror = () => res(null);
    im.src = url;
  }));
  return images.get(url);
}
function cutFor(id) {
  const k = id % SHARDS;
  if (!shards.has(k)) shards.set(k, fetch(new URL(`./data/cuts/${k}.json`, import.meta.url)).then(r => r.ok ? r.json() : {}).catch(() => ({})));
  return shards.get(k).then(s => s[id] || null);
}
let groundsDoc = null;
const grounds = () => groundsDoc ||= fetch(new URL("./data/grounds.json", import.meta.url)).then(r => r.json());

const makeCanvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

// Photographs and prints in one ink lose their age cast and read as silver. Anything with real color keeps it.
function tone(cv) {
  try {
    const ctx = cv.getContext("2d", { willReadFrequently: true }), d = ctx.getImageData(0, 0, cv.width, cv.height), p = d.data;
    let n = 0, sr = 0, sb = 0, srr = 0, sbb = 0, srb = 0;
    for (let i = 0; i < p.length; i += 4 * 37) { if (p[i + 3] < 128) continue; const r = p[i], b = p[i + 2]; n++; sr += r; sb += b; srr += r * r; sbb += b * b; srb += r * b; }
    if (n < 50) return cv;
    const vr = srr / n - (sr / n) ** 2, vb = sbb / n - (sb / n) ** 2, cov = srb / n - (sr / n) * (sb / n);
    if (vr > 1 && vb > 1 && cov / Math.sqrt(vr * vb) <= 0.955) return cv;
    for (let i = 0; i < p.length; i += 4) { const v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = v; }
    ctx.putImageData(d, 0, 0);
  } catch { /* an image that could not be read stays in its own tone */ }
  return cv;
}

// One work, as the piece it gives. Its figures or its object cut out along the stored
// outline, or the whole work when there is no outline (or it may not be cut).
async function pieceOf(work, mayCut, local = false) {
  // on the machine that holds the image cache the picture is read from there, with MoMA's server to fall back on
  const [im, cut] = await Promise.all([(local ? loadImage(new URL(`./cache/img/${work.id}.jpg`, import.meta.url).href) : Promise.resolve(null)).then(i => i || loadImage(work.img)), mayCut ? cutFor(work.id) : null]);
  if (!im) return null;
  const whole = makeCanvas(im.naturalWidth, im.naturalHeight);
  whole.getContext("2d").drawImage(im, 0, 0);
  if (!cut || !cut.p.length) {
    if (!mayCut) return { work, whole, cut: null, piece: whole };
    const copy = makeCanvas(whole.width, whole.height);
    copy.getContext("2d").drawImage(whole, 0, 0);
    return { work, whole, cut: null, piece: tone(copy) };
  }
  const kx = im.naturalWidth / cut.w, ky = im.naturalHeight / cut.h;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of cut.p) for (let i = 0; i < q.length; i += 2) {
    x0 = Math.min(x0, q[i] * kx); x1 = Math.max(x1, q[i] * kx); y0 = Math.min(y0, q[i + 1] * ky); y1 = Math.max(y1, q[i + 1] * ky);
  }
  const cv = makeCanvas(x1 - x0, y1 - y0), ctx = cv.getContext("2d");
  ctx.beginPath();
  for (const q of cut.p) { ctx.moveTo(q[0] * kx - x0, q[1] * ky - y0); for (let i = 2; i < q.length; i += 2) ctx.lineTo(q[i] * kx - x0, q[i + 1] * ky - y0); ctx.closePath(); }
  ctx.clip("nonzero");
  ctx.drawImage(im, -x0, -y0);
  return { work, whole, cut: tone(cv), piece: cv };
}

function put(ctx, cv, cx, cy, h, tilt) {
  const w = h * cv.width / cv.height;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(tilt); ctx.drawImage(cv, -w / 2, -h / 2, w, h); ctx.restore();
}

// ---- where the pieces go ------------------------------------------------------
// Every piece on one golden spiral. The first match is small at the pole, the last is large at the open end.
function laySpiral(ctx, ps, r) {
  const n = ps.length;
  const pole = [W * (r() < 0.5 ? 0.724 : 0.276), H * (r() < 0.5 ? 0.553 : 0.447)];
  const far = [[0, 0], [W, 0], [0, H], [W, H]].reduce((a, b) => Math.hypot(b[0] - pole[0], b[1] - pole[1]) > Math.hypot(a[0] - pole[0], a[1] - pole[1]) ? b : a);
  const open = Math.atan2(far[1] - pole[1], far[0] - pole[0]) + between(r, -0.35, 0.35);
  const rmax = 0.6 * Math.hypot(far[0] - pole[0], far[1] - pole[1]), step = 58 * Math.PI / 180;
  const centers = turn => ps.map((_, i) => {
    const k = n - 1 - i, rad = rmax * PHI ** (-k * step / (Math.PI / 2)), t = open - turn * k * step;
    return [pole[0] + rad * Math.cos(t), pole[1] + rad * Math.sin(t), rad];
  });
  const inside = pts => pts.filter(p => p[0] > 0.04 * W && p[0] < 0.96 * W && p[1] > 0.06 * H && p[1] < 0.94 * H).length;
  const a = centers(1), b = centers(-1), coin = r();
  const pts = inside(a) > inside(b) || (inside(a) === inside(b) && coin < 0.5) ? a : b;
  for (let i = n - 1; i >= 0; i--) {
    const cv = ps[i].piece, [cx, cy, rad] = pts[i];
    let h = Math.max(H * 0.8 * Math.sqrt(rad / rmax), 0.17 * H);
    if (h * cv.width / cv.height > 0.5 * W) h = 0.5 * W * cv.height / cv.width;
    put(ctx, cv, cx, cy, h, between(r, -6, 6) * Math.PI / 180);
  }
}
// Nothing of the ground shows. The card is divided among the works, each is enlarged to fill its share, then its cut piece goes over it.
function layFill(ctx, ps, r) {
  const cells = [];
  (function split(idx, x, y, w, h) {
    if (idx.length === 1) { cells[idx[0]] = [x, y, w, h]; return; }
    const k = idx.length >> 1, sum = a => a.reduce((s, i) => s + ps[i].work.n, 0);
    const f = Math.min(0.68, Math.max(0.32, sum(idx.slice(0, k)) / sum(idx) + between(r, -0.07, 0.07)));
    if (w >= h * 1.1) { split(idx.slice(0, k), x, y, w * f, h); split(idx.slice(k), x + w * f, y, w * (1 - f), h); }
    else { split(idx.slice(0, k), x, y, w, h * f); split(idx.slice(k), x, y + h * f, w, h * (1 - f)); }
  })(ps.map((_, i) => i), 0, 0, W, H);
  ps.forEach((p, i) => {
    const [x, y, w, h] = cells[i], k = Math.max(w / p.whole.width, h / p.whole.height);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.drawImage(p.whole, x + (w - p.whole.width * k) / 2, y + (h - p.whole.height * k) / 2, p.whole.width * k, p.whole.height * k);
    ctx.restore();
  });
  ps.forEach((p, i) => {
    if (!p.cut) return;
    const [x, y, w, h] = cells[i], k = Math.min(w / p.cut.width, h / p.cut.height) * 1.08;
    put(ctx, p.cut, x + w / 2, y + h / 2, p.cut.height * k, between(r, -5, 5) * Math.PI / 180);
  });
}
// The pieces stacked corner to corner in the order they came up.
function layDiagonal(ctx, ps, r) {
  const n = ps.length, down = r() < 0.5, size = H * Math.min(0.74, 1.15 / Math.sqrt(n + 0.6));
  ps.forEach((p, i) => {
    const t = (i + 0.5) / n, cv = p.piece;
    const cx = W * (0.08 + 0.84 * t) + between(r, -0.02, 0.02) * W, cy = H * (down ? 0.22 + 0.56 * t : 0.78 - 0.56 * t) + between(r, -0.05, 0.05) * H;
    let h = size * Math.min(1.25, 0.85 + 0.15 * p.work.n);
    if (h * cv.width / cv.height > 0.5 * W) h = 0.5 * W * cv.height / cv.width;
    put(ctx, cv, cx, cy, h, between(r, -8, 8) * Math.PI / 180);
  });
}

// ---- torn posters ---------------------------------------------------------------
// The matched works pasted one over the other as whole sheets, then torn. Each tear goes
// through the top sheet and a smaller one near it goes deeper, so every work shows. A torn
// sheet shows its white core along the tear. The same rule as lay_decollage in
// collage/render.py. The masks are worked out at half size and drawn at full size.
const MW = W / 2, MH = H / 2, CORE = [246, 244, 237];
function normal(r) { return Math.sqrt(-2 * Math.log(1 - r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }
// Soft noise the size of the mask with a spread of 1. Each layer is a small grid of chance blown up, finer and fainter each time.
function fbm(r, cells = [5, 11, 24, 60, 150], fall = 0.6) {
  const out = new Float32Array(MW * MH);
  cells.forEach((gw, k) => {
    const gh = Math.max(2, Math.round(gw * H / W)), g = Float32Array.from({ length: gw * gh }, () => normal(r)), amp = fall ** k;
    for (let y = 0; y < MH; y++) {
      const fy = y / (MH - 1) * (gh - 1), y0 = Math.min(gh - 2, fy | 0), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < MW; x++) {
        const fx = x / (MW - 1) * (gw - 1), x0 = Math.min(gw - 2, fx | 0), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), i = y0 * gw + x0;
        const a = g[i] + (g[i + 1] - g[i]) * sx, b = g[i + gw] + (g[i + gw + 1] - g[i + gw]) * sx;
        out[y * MW + x] += amp * (a + (b - a) * sy);
      }
    }
  });
  let m = 0, v = 0;
  for (let i = 0; i < out.length; i++) m += out[i];
  m /= out.length;
  for (let i = 0; i < out.length; i++) v += (out[i] - m) ** 2;
  const sd = Math.sqrt(v / out.length) || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - m) / sd;
  return out;
}
// Shrink or grow a one bit mask by one pixel all round. Twice each way takes away crumbs and pinholes.
function grow(m, on) {
  const t = new Uint8Array(m.length), o = new Uint8Array(m.length), hit = on ? 1 : 0;
  for (let y = 0; y < MH; y++) for (let x = 0, i = y * MW; x < MW; x++, i++)
    t[i] = (m[i] === hit || (x > 0 && m[i - 1] === hit) || (x < MW - 1 && m[i + 1] === hit)) ? hit : 1 - hit;
  for (let y = 0; y < MH; y++) for (let x = 0, i = y * MW; x < MW; x++, i++)
    o[i] = (t[i] === hit || (y > 0 && t[i - MW] === hit) || (y < MH - 1 && t[i + MW] === hit)) ? hit : 1 - hit;
  return o;
}
// How much there is to look at in a picture. Its darkness and how much its tones vary. blank is a pale, even sheet.
function inkOf(cv) {
  try {
    const n = 32, s = makeCanvas(n, n), c = s.getContext("2d", { willReadFrequently: true });
    c.drawImage(cv, 0, 0, n, n);
    const p = c.getImageData(0, 0, n, n).data; let m = 0, v = 0;
    const l = []; for (let i = 0; i < p.length; i += 4) { const y = (0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]) / 255; l.push(y); m += y; }
    m /= l.length; for (const y of l) v += (y - m) ** 2;
    const sd = Math.sqrt(v / l.length);
    return { ink: (1 - m) + 2 * sd, blank: (m > 0.8 && sd < 0.15) || (m > 0.72 && sd < 0.24) };      // a pale drawing, or a book page of type on white
  } catch { return { ink: 0.5, blank: false }; }
}
// Where the two people stand on the card, from the last pose, so the tears open on them.
function centers(people) {
  const bodies = [];
  for (const f of (people || []).slice(0, 2)) {
    const P = i => [f[i * 3], f[i * 3 + 1]], ok = i => f[i * 3 + 2] >= 0.3;
    if (!ok(5) || !ok(6)) continue;
    const sw = Math.hypot(P(5)[0] - P(6)[0], P(5)[1] - P(6)[1]), neck = [(P(5)[0] + P(6)[0]) / 2, (P(5)[1] + P(6)[1]) / 2];
    const hip = (h, s) => ok(h) ? P(h) : [neck[0] + (P(s)[0] - neck[0]) * 0.62, neck[1] + 1.3 * sw];
    const pts = [P(5), P(6), hip(11, 5), hip(12, 6)];
    const seen = [0, 7, 8, 9, 10, 13, 14, 15, 16].filter(ok).map(P).concat(pts);
    bodies.push({ c: [pts.reduce((a, q) => a + q[0], 0) / 4, pts.reduce((a, q) => a + q[1], 0) / 4], seen });
  }
  if (!bodies.length) return [];
  bodies.sort((a, b) => a.c[0] - b.c[0]);
  const all = bodies.flatMap(b => b.seen), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min(0.86 * H / Math.max(y1 - y0, 1), 0.8 * W / Math.max(x1 - x0, 1));
  return bodies.map(b => [W / 2 + k * (b.c[0] - (x0 + x1) / 2), H * 0.57 + k * (b.c[1] - (y0 + y1) / 2)]);
}
// Where the tears open. Four places on the thirds. The largest tear opens nearest the first person, the next nearest the second.
function tearPlaces(people) {
  let pts = [[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]].map(q => [q[0] * W, q[1] * H]);
  const first = [];
  for (const c of centers(people)) {
    const k = pts.reduce((a, q, i) => Math.hypot(q[0] - c[0], q[1] - c[1]) < Math.hypot(pts[a][0] - c[0], pts[a][1] - c[1]) ? i : a, 0);
    first.push(pts[k]); pts = pts.filter((_, i) => i !== k);
  }
  return first.concat(pts);
}
const TEARS = [460 * 2.56, 460 * 1.6, 460 * 1.6, 460 * 1.6];
// The tears in one sheet, at half size. hole is where the sheet is torn away, core is the white inside of the paper along the tear.
function tearSheet(r, d, top, pts, sizes = TEARS) {
  const rough = fbm(r);
  let hole = new Uint8Array(MW * MH);
  for (let t = 0; t < 4; t++) {
    const rad = 0.62 * sizes[t] * (0.45 + 0.55 * d / top);
    const cx = (pts[t][0] + between(r, -0.22, 0.22) * rad) / 2, cy = (pts[t][1] + between(r, -0.22, 0.22) * rad) / 2;
    const a = 0.45 * normal(r) + (r() < 0.7 ? Math.PI / 2 : 0), ca = Math.cos(a), sa = Math.sin(a);     // mostly up and down, the way a poster is pulled
    const long = rad * between(r, 1.25, 1.7) / 2, short = rad * between(r, 0.7, 0.9) / 2;
    const reach = Math.ceil(long * 1.9), xa = Math.max(0, Math.floor(cx - reach)), xb = Math.min(MW, Math.ceil(cx + reach)), ya = Math.max(0, Math.floor(cy - reach)), yb = Math.min(MH, Math.ceil(cy + reach));
    for (let y = ya; y < yb; y++) for (let x = xa, i = y * MW + xa; x < xb; x++, i++) {
      const dx = x - cx, dy = y - cy, u = (dx * ca + dy * sa) / long, v = (dy * ca - dx * sa) / short;
      if (Math.sqrt(u * u + v * v) + 0.2 * rough[i] < 1) hole[i] = 1;
    }
  }
  for (const on of [false, false, true, true, true, true, false, false]) hole = grow(hole, on);      // open, then close
  // how far each kept pixel is from the tear, two sweeps
  const far = new Float32Array(MW * MH).fill(1e4);
  for (let i = 0; i < far.length; i++) if (hole[i]) far[i] = 0;
  for (let y = 0; y < MH; y++) for (let x = 0, i = y * MW; x < MW; x++, i++) {
    if (x > 0 && far[i - 1] + 1 < far[i]) far[i] = far[i - 1] + 1;
    if (y > 0) { if (far[i - MW] + 1 < far[i]) far[i] = far[i - MW] + 1; if (x > 0 && far[i - MW - 1] + 1.41 < far[i]) far[i] = far[i - MW - 1] + 1.41; if (x < MW - 1 && far[i - MW + 1] + 1.41 < far[i]) far[i] = far[i - MW + 1] + 1.41; }
  }
  for (let y = MH - 1; y >= 0; y--) for (let x = MW - 1, i = y * MW + x; x >= 0; x--, i--) {
    if (x < MW - 1 && far[i + 1] + 1 < far[i]) far[i] = far[i + 1] + 1;
    if (y < MH - 1) { if (far[i + MW] + 1 < far[i]) far[i] = far[i + MW] + 1; if (x < MW - 1 && far[i + MW + 1] + 1.41 < far[i]) far[i] = far[i + MW + 1] + 1.41; if (x > 0 && far[i + MW - 1] + 1.41 < far[i]) far[i] = far[i + MW - 1] + 1.41; }
  }
  // the white core. A thin band that comes and goes, and a wider lip on the side the paper was pulled toward
  const thin = fbm(r, [30, 80, 200]), lip = fbm(r, [18, 50]);
  const pull = between(r, 0, 2 * Math.PI), by = between(r, 12, 26) / 2, sx = Math.round(by * Math.cos(pull)), sy = Math.round(by * Math.sin(pull));
  const core = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) for (let x = 0, i = y * MW; x < MW; x++, i++) {
    if (hole[i]) continue;                                   // torn away, so what is underneath shows
    const xx = x - sx, yy = y - sy;
    const pulled = xx >= 0 && xx < MW && yy >= 0 && yy < MH && hole[yy * MW + xx] && lip[i] > -0.3;
    if (pulled || far[i] * 2 <= 1 + 8 * thin[i]) core[i] = 1;
  }
  return { hole, core };
}
// Cut the sheet and lay the white core on its torn edge, pixel by pixel in the sheet's own picture.
// (An earlier version drew a small mask canvas, changed it and drew it again. Safari used the
// changed mask for both, which wiped every sheet but the bottom one.)
function cutSheet(g, { hole, core }, paper = CORE) {
  const pic = g.getImageData(0, 0, W, H), q = pic.data;
  for (let y = 0; y < H; y++) for (let x = 0, o = y * W * 4, row = (y >> 1) * MW; x < W; x++, o += 4) {
    const i = row + (x >> 1);
    if (hole[i]) q[o + 3] = 0;
    else if (core[i]) { q[o] = paper[0]; q[o + 1] = paper[1]; q[o + 2] = paper[2]; q[o + 3] = 255; }
  }
  g.putImageData(pic, 0, 0);
}
// The matched works in an order set by chance. If chance put a nearly blank sheet on top (a pale
// drawing on white paper) it changes places with the busiest one, since the top sheet is the
// frame round every tear and most of what is seen.
function shuffled(ps, r) {
  const order = ps.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order.map(i => ps[i]);
}
function busyOnTop(sheets) {
  const inks = sheets.map(p => inkOf(p.whole)), last = sheets.length - 1;
  if (last > 0 && inks[last].blank) {
    const k = inks.reduce((a, v, i) => v.ink > inks[a].ink ? i : a, 0);
    [sheets[k], sheets[last]] = [sheets[last], sheets[k]];
  }
  return sheets;
}
function layTorn(ctx, ps, r, people) {
  const pts = tearPlaces(people);
  const sheets = busyOnTop(shuffled(ps, r).slice(0, 6)), top = Math.max(1, sheets.length - 1);
  const owner = new Uint8Array(MW * MH);                 // which sheet shows at each place, counted from 0. The bottom sheet is everywhere to begin with
  sheets.forEach((p, d) => {
    const sheet = makeCanvas(W, H), g = sheet.getContext("2d"), k = Math.max(W / p.whole.width, H / p.whole.height) * 1.001;
    g.imageSmoothingQuality = "high";
    g.drawImage(p.whole, (W - p.whole.width * k) / 2, (H - p.whole.height * k) / 2, p.whole.width * k, p.whole.height * k);
    if (d) {
      const cut = tearSheet(r, d, top, pts);
      for (let i = 0; i < owner.length; i++) if (!cut.hole[i]) owner[i] = d;
      cutSheet(g, cut);
    }
    ctx.drawImage(sheet, 0, 0);
  });
  return { w: MW, h: MH, owner, works: sheets.map(p => p.work) };      // so a page can tell which work is under a finger
}

// ---- the look of one card -------------------------------------------------------
// Every work keeps its own tone. Nothing is tinted, toned, inked or turned to a negative. What
// differs from card to card is drawn from the works on it and nothing else, so the same card always
// comes out the same. It is the paper that shows in a torn edge.
const PAPERS = [[246, 244, 237], [247, 241, 229], [240, 242, 243], [248, 243, 238]];
function lookOf(works) {
  const r = rng(hash(works.map(w => w.id).join(",") + "|look")), p = Math.floor(r() * PAPERS.length);
  return { r, paper: PAPERS[p] };
}
// Where a sheet shows most. The middle of the largest patch of it that is left to see, found on a
// small copy of the map. The edge of the card counts as an edge of the patch.
function bestSpot(owner, d) {
  const S = 4, sw = MW / S, sh = MH / S, far = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) far[y * sw + x] = owner[(y * S + 2) * MW + x * S + 2] === d ? 1e4 : 0;
  const at = (x, y) => x < 0 || y < 0 || x >= sw || y >= sh ? 0 : far[y * sw + x];
  for (let y = 0; y < sh; y++) for (let x = 0, i = y * sw; x < sw; x++, i++) if (far[i]) far[i] = Math.min(far[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
  let best = 0, bi = -1;
  for (let y = sh - 1; y >= 0; y--) for (let x = sw - 1, i = y * sw + x; x >= 0; x--, i--) {
    if (far[i]) far[i] = Math.min(far[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
    if (far[i] > best) { best = far[i]; bi = i; }
  }
  return bi < 0 ? null : { x: (bi % sw + 0.5) * S * 2, y: (Math.floor(bi / sw) + 0.5) * S * 2, r: best * S * 2 };
}
// Put a sheet on the card. It always covers the card. With a spot, and a known subject in the work
// (work.focus, the figures or the object in it), the sheet is slid and enlarged a little so the
// subject lands where the sheet shows. So a horse shows as a horse and not as the grass beside it.
function placeSheet(g, im, focus, spot, heads = false) {
  const k0 = Math.max(W / im.width, H / im.height) * 1.001, clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let k = k0, x = (W - im.width * k) / 2, y = (H - im.height * k) / 2;
  if (focus && spot && spot.r > 50) {
    const fw = (focus[2] - focus[0]) * im.width, fh = (focus[3] - focus[1]) * im.height;
    k = clamp(2.6 * spot.r / Math.max(fw, fh, 1), k0, 1.35 * k0);
    x = clamp(spot.x - k * im.width * (focus[0] + focus[2]) / 2, W - k * im.width, 0);
    y = clamp(spot.y - k * im.height * (focus[1] + (focus[3] - focus[1]) * (heads ? 0.34 : 0.5)), H - k * im.height, 0);      // people are framed on head and shoulders, so a tear is less likely to take a head off
  }
  g.imageSmoothingQuality = "high";
  g.drawImage(im, x, y, im.width * k, im.height * k);
}
// Torn posters, composed. The same tears as layTorn, each sheet in its own tone, with the white of
// the torn paper along every tear. Then each sheet is slid so its subject lands where that sheet shows.
function layPose(ctx, ps, r, snaps, look) {
  const pts = tearPlaces((snaps[snaps.length - 1] || {}).people);
  const sheets = busyOnTop(shuffled(ps, r).slice(0, 6));
  const top = Math.max(1, sheets.length - 1), owner = new Uint8Array(MW * MH), cuts = [null];
  sheets.forEach((p, d) => {
    if (!d) return;
    cuts[d] = tearSheet(r, d, top, pts);
    for (let i = 0; i < owner.length; i++) if (!cuts[d].hole[i]) owner[i] = d;
  });
  sheets.forEach((p, d) => {
    const sheet = makeCanvas(W, H), g = sheet.getContext("2d");
    // not every sheet. One in five stays where it fell, so some of the card is still texture and background
    placeSheet(g, p.whole, p.work.focus, p.work.focus && look.r() < 0.8 ? bestSpot(owner, d) : null, !p.work.obj);
    if (d) cutSheet(g, cuts[d], look.paper);
    ctx.drawImage(sheet, 0, 0);
  });
  return { w: MW, h: MH, owner, works: sheets.map(p => p.work) };
}
// The surface the picture sits on. A plain weave, each cell one thread crossing over, some
// threads fatter than others. It lightens as much as it darkens. The printed card gets wider
// threads (pitch) at less strength (amount), since the fine screen weave is lost in a printer's dots.
function weave(ctx, amount = 1, pitch = 10) {
  let im;
  try { im = ctx.getImageData(0, 0, W, H); } catch { return; }   // a picture that cannot be read stays smooth
  const px = im.data, r = rng(7), wob = fbm(r, [8, 30, 90]), mottle = fbm(r, [4, 10, 24]);
  const fat = Float32Array.from({ length: 1024 }, () => 1 + 0.35 * normal(r));
  for (let y = 0; y < H; y++) for (let x = 0, o = y * W * 4; x < W; x++, o += 4) {
    const h = (y >> 1) * MW + (x >> 1), gx = (x + 0.22 * pitch * wob[h]) / pitch + 8, gy = (y + 0.15 * pitch * wob[MW * MH - 1 - h]) / pitch + 8;
    const ix = Math.floor(gx), iy = Math.floor(gy), over = ((ix + iy) & 1) === 0;
    const t = 0.09 * (Math.sin(Math.PI * (over ? gy - iy : gx - ix)) - 0.64) * fat[(over ? iy : ix + 512) & 1023] + 0.022 * mottle[h];
    const k = 1 + amount * t;
    px[o] *= k; px[o + 1] *= k; px[o + 2] *= k;
  }
  ctx.putImageData(im, 0, 0);
}

// ---- what the pieces sit on ----------------------------------------------------
function meanColor(cv) {
  try {
    const s = makeCanvas(24, 24), c = s.getContext("2d", { willReadFrequently: true });
    c.drawImage(cv, 0, 0, 24, 24);
    const p = c.getImageData(0, 0, 24, 24).data, m = [0, 0, 0];
    for (let i = 0; i < p.length; i += 4) { m[0] += p[i]; m[1] += p[i + 1]; m[2] += p[i + 2]; }
    return m.map(v => v / (p.length / 4) / 255);
  } catch { return [0.5, 0.5, 0.5]; }
}
function byPalette(doc, ps) {
  const pool = Object.values(doc.works), avg = a => (a[0] + a[1] + a[2]) / 3, spread = a => Math.max(...a) - Math.min(...a);
  const ms = ps.map(p => meanColor(p.whole)), m = [0, 1, 2].map(k => ms.reduce((s, v) => s + v[k], 0) / ms.length);
  const chroma = m.map(v => v - avg(m));
  if (Math.max(...chroma.map(Math.abs)) < 0.035) {
    const want = avg(m) < 0.55 ? 0.86 : 0.12, quiet = pool.filter(g => spread(g.mean) < 0.12);
    return (quiet.length ? quiet : pool).reduce((a, b) => Math.abs(avg(b.mean) - want) < Math.abs(avg(a.mean) - want) ? b : a);
  }
  const unit = v => { const l = Math.hypot(...v) + 1e-6; return v.map(x => x / l); }, u = unit(chroma);
  const score = g => { const c = unit(g.mean.map(v => v - avg(g.mean))); return (c[0] * u[0] + c[1] * u[1] + c[2] * u[2]) * Math.min(1, spread(g.mean) / 0.15); };
  return pool.reduce((a, b) => score(b) > score(a) ? b : a);
}
async function drawGround(ctx, kind, ps, r) {
  const doc = await grounds();
  const set = doc.sets[kind] || doc.sets.martin;                 // the moon plates are not on the host, so it falls back
  const pick = set[Math.floor(r() * set.length)];                // drawn first so every rule sees the same numbers after it
  const g = kind === "palette" ? byPalette(doc, ps) : doc.works[pick];
  const im = await loadImage(g.img);
  if (!im) { ctx.fillStyle = "#e9e6df"; ctx.fillRect(0, 0, W, H); return null; }
  const k = Math.max(W / im.naturalWidth, H / im.naturalHeight);
  ctx.drawImage(im, (W - im.naturalWidth * k) / 2, (H - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k);
  return { id: g.id, artist: g.artist, title: g.title, date: g.date, credit: g.credit };
}

// What the machine says, in the corner, in a plain fixed width face. The print page calls this itself, once for each copy of a card.
export function stampOn(canvas, text) {
  const ctx = canvas.getContext("2d");
  ctx.font = "bold 30px ui-monospace, Menlo, Consolas, monospace";
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = "rgb(240,242,246)"; ctx.fillRect(W - tw - 92, H - 96, tw + 32, 52);
  ctx.fillStyle = COBALT; ctx.textBaseline = "middle"; ctx.fillText(text, W - tw - 76, H - 69);
}

// stamp is the line in the corner (the card's name, number and date). Without it the count of poses and works is given.
// false leaves the corner bare. local reads artwork from cache/img. With torn posters the answer
// also has regions, a small map of which work shows where (see layTorn).
export async function renderCollage(snaps, { layout = "torn", ground = "martin", cutall = true, pd = null, print = false, stamp = "", local = false } = {}) {
  const works = [], seen = new Map();
  for (const sn of snaps) {
    const w = sn.work;
    if (!w || !w.img) continue;
    if (seen.has(w.id)) seen.get(w.id).n++;
    else { const e = { ...w, n: 1 }; seen.set(w.id, e); works.push(e); }
  }
  if (!works.length) return null;
  const r = rng(hash(works.map(w => w.id).join(",") + `|${layout}|${ground}|${cutall}`));
  const torn = layout === "torn" || layout === "pose";           // whole sheets, so nothing needs cutting out
  const ps = (await Promise.all(works.map(w => pieceOf(w, !torn && (cutall || (pd && pd.has(w.id))), local)))).filter(Boolean);
  if (!ps.length) return null;
  const canvas = makeCanvas(W, H), ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  let under = null, regions = null;
  const look = lookOf(works);
  if (torn) {
    regions = layout === "pose" ? layPose(ctx, ps, r, snaps, look) : layTorn(ctx, ps, r, (snaps[snaps.length - 1] || {}).people);
    weave(ctx, print ? 0.6 : 1, print ? 16 : 10);
  } else if (layout === "fill") layFill(ctx, ps, r);
  else {
    under = await drawGround(ctx, ground, ps, r);
    (layout === "diagonal" ? layDiagonal : laySpiral)(ctx, ps, r);
  }
  if (stamp !== false) stampOn(canvas, stamp || `${snaps.length} POSES  ${works.length} WORKS`);
  const credits = ps.map(p => ({ id: p.work.id, artist: p.work.artist, title: p.work.title, date: p.work.date, credit: p.work.credit }));
  if (under && !credits.some(c => c.id === under.id)) credits.push(under);
  return { canvas, credits, regions };
}
