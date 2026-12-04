// The pose laid over the work it matched, and one short line on what lined up.
//
// Nothing here is made up. The pose is put through the same matcher the wall uses, kept to
// the one work, to find the two figures in it that the pose is closest to. The pose is then
// moved onto those figures, so it can be drawn over the work as a dotted figure. That drawing
// is the explanation. Where the same few measurements agree for the visitors and the figures
// (how far apart they stand, where their hands are, what their arms are doing) one line says
// which. Where none do, or the work was matched by outline, nothing is said.
import { match, bodyFrame, pairGeometry, mirrorPerson } from "./matcher.js?v=1796403826";
import { landed } from "./engine.js?v=1796403826";

const gap = g => g.dist < 0.9 ? "pressed close together" : g.dist < 1.7 ? "close, side by side" : g.dist < 3.2 ? "about an arm's length apart" : "well apart";
const hands = g => g.ww < 0.5 ? "meet" : g.ww < 1.2 ? "nearly meet" : "";
const onBody = g => Math.min(g.wbA, g.wbB) < 0.45;
// What one person's arms are doing. Each arm is raised, held out, down or bent.
function arms(p) {
  const f = bodyFrame(p), each = [];
  if (!f) return "";
  for (const w of [9, 10]) {
    if (p[w * 3 + 2] < 0.3) continue;
    const out = Math.abs(p[w * 3] - f.sx) / f.s, up = (f.sy - p[w * 3 + 1]) / f.s;
    each.push(up > 0.25 ? "raised" : out > 0.95 && up > -0.6 ? "out" : up < -0.7 && out < 0.75 ? "down" : "bent");
  }
  if (each.length < 2) return "";
  const n = k => each.filter(e => e === k).length;
  return n("raised") === 2 ? "both arms raised" : n("raised") ? "one arm raised" : n("out") === 2 ? "both arms held out" : n("out") ? "one arm held out" : n("down") === 2 ? "both arms down" : "arms bent";
}

// index is the collection's index, id the work, people the pose as it was caught. shared is a card someone else made.
// -> null, or { kind, line, mirrored, figs, w, h }. figs is the pose moved onto the work, in the work's own pixels.
export function explain(index, id, people, { shared = false } = {}) {
  const ps = (people || []).map(p => Float32Array.from(p));
  if (!ps.length) return null;
  const hit = match(index, ps, 1, { filter: w => w.id === id }).hits[0];
  if (!hit) return null;
  const w = hit.work, base = { mirrored: !!hit.mirrored, figs: landed(ps, hit), w: w.w, h: w.h, line: "" };
  if (hit.shape !== undefined) return { ...base, kind: "shape" };
  if (ps.length < 2 || hit.figs.length < 2) return { ...base, kind: "pose" };
  // the visitors left to right, turned over first if the mirror image was the closer match
  let vis = [...ps].sort((a, b) => bodyFrame(a).cx - bodyFrame(b).cx);
  if (hit.mirrored) vis = [mirrorPerson(vis[1]), mirrorPerson(vis[0])];
  const gv = pairGeometry(vis[0], vis[1]), gw = pairGeometry(hit.figs[0], hit.figs[1]), same = [], you = shared ? "they" : "you", your = shared ? "their" : "your";
  if (!gv || !gw) return { ...base, kind: "pose" };
  if (gap(gv) === gap(gw)) same.push(`how far apart ${you} stood`);
  if ((hands(gv) && hands(gv) === hands(gw)) || (onBody(gv) && onBody(gw))) same.push(`where ${your} hands were`);
  const av = vis.map(arms), aw = hit.figs.map(arms);
  if (av.some((a, k) => a && a === aw[k])) same.push(`how ${you} held ${your} arms`);
  const list = same.length > 2 ? `${same[0]}, ${same[1]} and ${same[2]}` : same.join(" and ");
  return { ...base, kind: "pose", line: list ? `It lined up on ${list}.` : "" };
}

// The pose over the work, drawn plainly where the matched figures stand. Each person is one solid line figure in the
// color they have in the camera view, with a dark edge so it holds on any picture. ctx belongs to a canvas the size of
// the work (w by h). (It was a dotted figure at first, which is where the name comes from.)
const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const WHO = ["#ffd400", "#ff5fa2"];
export function drawDotted(ctx, figs, w, h) {
  const lw = Math.max(4, Math.max(w, h) / 120), seen = (f, i) => f[i * 3 + 2] >= 0.3;
  ctx.clearRect(0, 0, w, h); ctx.lineCap = ctx.lineJoin = "round"; ctx.setLineDash([]); ctx.globalAlpha = 1;
  figs.forEach((f, n) => {
    for (const [color, width] of [["#111", lw * 1.9], [WHO[n % WHO.length], lw]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath();
      for (const [a, b] of BONES) if (seen(f, a) && seen(f, b)) { ctx.moveTo(f[a * 3], f[a * 3 + 1]); ctx.lineTo(f[b * 3], f[b * 3 + 1]); }
      if (seen(f, 0) && seen(f, 5) && seen(f, 6)) { const r = 0.42 * Math.hypot(f[15] - f[18], f[16] - f[19]); ctx.moveTo(f[0] + r, f[1]); ctx.arc(f[0], f[1], r, 0, Math.PI * 2); }
      ctx.stroke();
    }
  });
}
