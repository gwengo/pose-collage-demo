// The back of the card. Each pose with the work it matched. The work is shown whole, the
// two people are drawn beside it as wire figures in two colors taken from the work, and
// what Claude said the bodies are doing sits under the title. One design, drawn on a canvas,
// for the print page (postcard.html) and for the web page (web.html) alike.
import { RULE_PEOPLE, PLACE } from "./piece.js?v=1796403209";

const FONT = `"Helvetica Neue", Helvetica, Arial, sans-serif`;
const INK = "#111", SOFT = "#6f6b64";
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
// MoMA's image server lets other sites read its pictures, so asking politely keeps the card savable as a PNG
const load = src => new Promise(res => { const im = new Image(); if (/^https?:/.test(src)) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

const font = (style, size) => `${style ? style + " " : ""}${size}px ${FONT}`;
function wrap(ctx, runs, maxW, size) {
  const lines = [[]]; let x = 0;
  for (const r of runs) for (const tok of String(r.t).split(/(\s+)/)) {
    if (!tok) continue;
    ctx.font = font(r.f, size);
    const w = ctx.measureText(tok).width, space = /^\s+$/.test(tok);
    if (space) { if (x > 0) { lines.at(-1).push({ t: " ", f: r.f, w: ctx.measureText(" ").width }); x += ctx.measureText(" ").width; } continue; }
    if (x + w > maxW && x > 0) { lines.push([]); x = 0; }
    lines.at(-1).push({ t: tok, f: r.f, w }); x += w;
  }
  return lines;
}
function drawLines(ctx, lines, x, y, size, lh, color = INK) {
  ctx.fillStyle = color; ctx.textBaseline = "alphabetic";
  for (const line of lines) { let cx = x; for (const s of line) { ctx.font = font(s.f, size); ctx.fillText(s.t, cx, y); cx += s.w; } y += lh; }
  return y;
}
const clip = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
const stop = s => /[.!?]$/.test(s) ? s : s + ".";

const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const MONO = `ui-monospace, "SF Mono", Menlo, Consolas, monospace`, COBALT = "#244ec4";

export function drawWire(ctx, people, box, colors = [INK, COBALT], lw = 3) {
  const seen = (f, i) => f[i * 3 + 2] >= 0.3, pts = [];
  for (const f of people) for (let i = 0; i < 17; i++) if (seen(f, i)) pts.push([f[i * 3], f[i * 3 + 1]]);
  if (!pts.length) return;
  const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
  const head = 0.09 * (y1 - y0 || 1), pad = head * 1.6;
  const k = Math.min(box.w / Math.max(x1 - x0 + 2 * pad, 1), box.h / Math.max(y1 - y0 + 2 * pad, 1));
  const ox = box.x + (box.w - (x1 - x0) * k) / 2 - x0 * k, oy = box.y + (box.h - (y1 - y0) * k) / 2 - y0 * k;
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = lw;
  people.forEach((f, n) => {
    ctx.strokeStyle = ctx.fillStyle = colors[n % colors.length];
    for (const [a, b] of BONES) {
      if (!seen(f, a) || !seen(f, b)) continue;
      ctx.beginPath(); ctx.moveTo(f[a * 3] * k + ox, f[a * 3 + 1] * k + oy); ctx.lineTo(f[b * 3] * k + ox, f[b * 3 + 1] * k + oy); ctx.stroke();
    }
    if (seen(f, 0)) { ctx.beginPath(); ctx.arc(f[0] * k + ox, f[1] * k + oy, head * k, 0, Math.PI * 2); ctx.stroke(); }
    for (const i of [9, 10]) if (seen(f, i)) { ctx.beginPath(); ctx.arc(f[i * 3] * k + ox, f[i * 3 + 1] * k + oy, lw * 1.45, 0, Math.PI * 2); ctx.fill(); }
  });
}

// Two colors for a pair of figures, taken from the work beside them. The most vivid color
// in the picture and the one furthest from it, both darkened enough to hold a thin line
// on white. A photograph in one ink gives its darkest tone and a middle tone.
function twoColors(im) {
  const hls = ([r, g, b]) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, l, 0];
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, l, s];
  };
  const rgb = (h, l, s) => {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return `rgb(${[f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255)).join(",")})`;
  };
  try {
    const n = 40, cv = canvas(n, n), g = cv.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data, bins = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const key = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | (d[i + 2] >> 5), b = bins.get(key) || [0, 0, 0, 0];
      b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++; bins.set(key, b);
    }
    const cols = [...bins.values()].map(b => { const c = [b[0] / b[3] / 255, b[1] / b[3] / 255, b[2] / b[3] / 255], [h, l, s] = hls(c); return { h, l, s, share: b[3] / (n * n) }; })
      .filter(c => c.share > 0.03);
    if (!cols.length) return [INK, COBALT];
    const weight = (c, k) => Math.min(1, c.share * k), readable = (c, lo, hi) => rgb(c.h, Math.min(Math.max(c.l, lo), hi), Math.min(1, c.s * 1.15));
    if (Math.max(...cols.map(c => c.s * weight(c, 8))) > 0.22 && cols.length > 1) {
      const a = cols.reduce((p, c) => c.s * weight(c, 6) > p.s * weight(p, 6) ? c : p);
      const far = c => (Math.min(Math.abs(c.h - a.h), 1 - Math.abs(c.h - a.h)) * 2 + Math.abs(c.l - a.l)) * (0.4 + c.s) * weight(c, 6);
      const b = cols.filter(c => c !== a).reduce((p, c) => far(c) > far(p) ? c : p);
      return [readable(a, 0.16, 0.5), readable(b, 0.16, 0.5)];
    }
    const dark = cols.reduce((p, c) => c.l < p.l ? c : p), mid = cols.reduce((p, c) => Math.abs(c.l - 0.5) < Math.abs(p.l - 0.5) ? c : p);
    return [readable(dark, 0.07, 0.16), readable(mid, 0.42, 0.52)];
  } catch { return [INK, COBALT]; }             // the picture could not be read, so the plain pair
}

// snaps is what an encounter collects (people, work and t for each). W and H are the card in
// pixels and safe is the margin. tag is the small line at the top right, such as the card's
// number and date. local reads artwork from cache/img.
export async function drawCardBack(snaps, { W, H, safe, paper = "#ffffff", place = PLACE, rule: RULE = RULE_PEOPLE, tag = "", local = false, extra = "" }) {
  const c = canvas(W, H), ctx = c.getContext("2d");
  ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H); ctx.imageSmoothingQuality = "high";
  const u = Math.min(W / 1100, H / 850), m = safe, x0 = m, x1 = W - m, w = x1 - x0;
  const mono = (size, weight = "") => `${weight ? weight + " " : ""}${size}px ${MONO}`;
  const rule = (xa, ya, xb, yb, t) => { ctx.strokeStyle = INK; ctx.lineWidth = t; ctx.lineCap = "butt"; ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.stroke(); };
  ctx.textBaseline = "alphabetic";

  // header. The one rule, and which card this is
  const hs = 21 * u, hy = m + hs;
  ctx.font = font("bold", hs); ctx.fillStyle = INK; ctx.fillText(RULE, x0, hy);
  ctx.font = mono(11.5 * u); ctx.fillStyle = SOFT;
  ctx.fillText(tag, x1 - ctx.measureText(tag).width, hy);
  const gy0 = hy + 12 * u;
  rule(x0, gy0, x1, gy0, 2 * u);

  // footer. Where the works are from, and what the colors mean
  const fs = 10.5 * u, flh = fs * 1.25, key = "each pair is drawn in two colors taken from the work beside it";
  ctx.font = mono(10 * u);
  const keyW = ctx.measureText(key).width;
  const left = wrap(ctx, [{ t: `Works from the collection of ${place}. ${extra}`.trim(), f: "" }], w - keyW - 24 * u, fs);
  const gy1 = H - m - left.length * flh - 8 * u;
  rule(x0, gy1, x1, gy1, 1 * u);
  drawLines(ctx, left, x0, gy1 + 8 * u + fs, fs, flh, SOFT);
  ctx.font = mono(10 * u); ctx.fillStyle = SOFT; ctx.fillText(key, x1 - keyW, gy1 + 8 * u + fs);

  // the cells. Five works and a sixth cell to sign in, three over three, is the usual card. More works get more columns
  const rows = snaps.filter(sn => sn.work), n = rows.length;
  const cols = n <= 6 ? 3 : n <= 8 ? 4 : 5, nr = Math.max(2, Math.ceil(n / cols));
  const cw = w / cols, ch = (gy1 - gy0) / nr, k = 3 / cols;          // k shrinks the type when there are more columns
  const imgs = await Promise.all(rows.map(sn => load(local || !sn.work.img ? `cache/img/${sn.work.id}.jpg` : sn.work.img)));
  let cramped = false;
  for (let i = 0; i < cols * nr; i++) {
    const col = i % cols, row = Math.floor(i / cols), cx = x0 + col * cw, cy = gy0 + row * ch;
    if (col < cols - 1) rule(cx + cw, cy, cx + cw, cy + ch, 1 * u);
    if (row < nr - 1) rule(cx, cy + ch, cx + cw, cy + ch, 1 * u);
    const ix = cx + (col ? 16 * u * k : 0), iw = cw - (col ? 16 * u * k : 0) - (col < cols - 1 ? 16 * u * k : 0);
    const sn = rows[i], num = String(i + 1).padStart(2, "0"), iy = cy + 14 * u + 13 * u * k;
    if (!sn && i > n) continue;                                      // only the first spare cell is used
    ctx.font = mono(13 * u * k, "500"); ctx.fillStyle = COBALT; ctx.fillText(num, ix, iy);
    const when = sn ? (sn.t != null ? `${Math.round(sn.t / 1000)} s` : "") : "signed";
    ctx.font = mono(11 * u * k); ctx.fillStyle = SOFT; ctx.fillText(when, ix + iw - ctx.measureText(when).width, iy);
    if (!sn) {                                                       // the spare cell. A line for each person to sign, by hand, once it is printed
      const who = Math.min(2, Math.max(1, ...rows.map(r => (r.people || []).length))), size = 14 * u * k, small = 10.5 * u * k;
      const top = iy + 9 * u, bottom = cy + ch - 14 * u - small * 2.6, gap = (bottom - top) / who;
      for (let p = 0; p < who; p++) {
        const ly = top + gap * (p + 1) - gap * 0.16;
        ctx.font = font("", size * 1.5); ctx.fillStyle = INK; ctx.fillText("\u00d7", ix, ly - 5 * u * k);
        rule(ix, ly, ix + iw, ly, 1.4 * u);
      }
      drawLines(ctx, wrap(ctx, [{ t: who > 1 ? "Signed by the two who made it." : "Signed by the one who made it.", f: "bold" }], iw, size), ix, cy + ch - 14 * u - small * 0.9, size, size * 1.22);
      continue;
    }

    const size = 14 * u * k, lh = size * 1.22, small = 10.5 * u * k, slh = small * 1.25, w0 = sn.work;
    const artist = wrap(ctx, [{ t: w0.artist || "Unknown artist", f: "bold" }], iw, size).slice(0, 1);
    const title = wrap(ctx, [{ t: clip(w0.title, 54), f: "italic" }, { t: w0.date ? `, ${w0.date}` : "", f: "" }], iw, size);
    const credit = wrap(ctx, [{ t: w0.credit || "", f: "" }], iw, small);
    const read = w0.line ? wrap(ctx, [{ t: w0.line, f: "" }], iw, small).slice(0, 2) : [];      // what Claude said the bodies are doing
    if (title.length > 2 || credit.length > 2) cramped = true;
    const tl = title.slice(0, 2), cl = credit.slice(0, read.length ? 1 : 2);
    const textH = (artist.length + tl.length) * lh + (cl.length + read.length) * slh;
    const top = iy + 9 * u, pairH = Math.max(40 * u, Math.min(0.6 * ch, cy + ch - 12 * u - textH - 9 * u - top));      // the art takes the room the text leaves
    const poseW = Math.min(112 * u * k, iw * 0.4), artW = iw - 10 * u * k - poseW, im = imgs[i];
    let colors = [INK, COBALT];
    if (im) {
      const s = Math.min(artW / im.naturalWidth, pairH / im.naturalHeight);
      ctx.drawImage(im, ix, top + pairH - im.naturalHeight * s, im.naturalWidth * s, im.naturalHeight * s);
      colors = twoColors(im);
    }
    drawWire(ctx, sn.people, { x: ix + artW + 10 * u * k, y: top, w: poseW, h: pairH }, colors, 2.2 * u * Math.max(k, 0.75));
    let ty = top + pairH + 9 * u + size;
    ty = drawLines(ctx, artist, ix, ty, size, lh);
    ty = drawLines(ctx, tl, ix, ty, size, lh);
    ty = drawLines(ctx, read, ix, ty - (lh - slh) * 0.4, small, slh, COBALT);
    drawLines(ctx, cl, ix, read.length ? ty : ty - (lh - slh) * 0.4, small, slh, SOFT);
  }
  return { c, overflow: cramped };
}
