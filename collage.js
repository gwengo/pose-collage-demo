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
export const LAYOUTS = ["spiral", "fill", "diagonal"];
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
async function pieceOf(work, mayCut) {
  const [im, cut] = await Promise.all([loadImage(work.img), mayCut ? cutFor(work.id) : null]);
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

export async function renderCollage(snaps, { layout = "spiral", ground = "martin", cutall = true, pd = null } = {}) {
  const works = [], seen = new Map();
  for (const sn of snaps) {
    const w = sn.work;
    if (!w || !w.img) continue;
    if (seen.has(w.id)) seen.get(w.id).n++;
    else { const e = { ...w, n: 1 }; seen.set(w.id, e); works.push(e); }
  }
  if (!works.length) return null;
  const r = rng(hash(works.map(w => w.id).join(",") + `|${layout}|${ground}|${cutall}`));
  const ps = (await Promise.all(works.map(w => pieceOf(w, cutall || (pd && pd.has(w.id)))))).filter(Boolean);
  if (!ps.length) return null;
  const canvas = makeCanvas(W, H), ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  let under = null;
  if (layout === "fill") layFill(ctx, ps, r);
  else {
    under = await drawGround(ctx, ground, ps, r);
    (layout === "diagonal" ? layDiagonal : laySpiral)(ctx, ps, r);
  }
  // what the machine says, in a plain fixed width face
  const text = `${snaps.length} POSES  ${works.length} WORKS`;
  ctx.font = "bold 30px ui-monospace, Menlo, Consolas, monospace";
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = "rgb(240,242,246)"; ctx.fillRect(W - tw - 92, H - 96, tw + 32, 52);
  ctx.fillStyle = COBALT; ctx.textBaseline = "middle"; ctx.fillText(text, W - tw - 76, H - 69);
  const credits = ps.map(p => ({ id: p.work.id, artist: p.work.artist, title: p.work.title, date: p.work.date, credit: p.work.credit }));
  if (under && !credits.some(c => c.id === under.id)) credits.push(under);
  return { canvas, credits };
}
