// The deck. It owns moving between slides, the few drawings that are made from data, and
// the demo at the end. Nothing about the piece is written here. The title and the two rules
// are read from piece.js, the poses on slide nine are the ones in a real card, and the demo
// is the piece's own page in a frame.
import { TITLE, RULE_PEOPLE, RULE_MACHINE, SNAPS } from "./piece.js?v=1796403826";

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
// ?hosted=1 makes this machine behave like the public site, for trying a built copy before it is pushed.
const ON_THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !Q.has("hosted");
// Where the piece lives. On this machine it is web.html. On the public site make_site.sh
// makes it the front page, so it is the folder itself.
const PIECE = ON_THIS_MACHINE ? "web.html" : "./";
const pieceAt = (query = "", hash = "") => `${PIECE}${[query, ON_THIS_MACHINE ? "local=1" : ""].filter(Boolean).join("&").replace(/^(?=.)/, "?")}${hash}`;
const RECORDING = "media/pose-modern-demo.mp4";               // a fallback film of the piece, if someone records one
// A five pose card made by the two stand ins on Dec 3 2026, as the piece's own share link carries it
// (its works and its stick figure poses, one for each snapshot the piece takes). present-poster.jpg
// is its front, present-back.jpg its back, and present-works.jpg its works in the same order.
// The process slide draws its poses. However many the card holds is how many the deck shows.
const SAMPLE = "eyJ2IjoxLCJzIjoyMywibSI6MTc5NjMzMTQ0NzY3NiwidyI6WzcxNDY1LDQ2NzIwLDM5NDA4LDQ1NDUyLDQ3ODg1XSwidCI6WzIwMjUsNDAyNSw2MDI1LDgwMjUsMTAwMjRdLCJwIjpbW1s1OTksMzg0LDkwLDYwNiwzNzgsOTAsNTkzLDM3OCw5MCw2MTQsMzgyLDkwLDU4NSwzODIsOTAsNjM3LDQyNCw5MCw1NjEsNDI0LDkwLDY4Miw0NTYsOTAsNTg0LDQ3NCw5MCw3MjksNDQyLDkwLDYzMiw0ODUsOTAsNjIzLDUxOSw5MCw1NzYsNTE5LDkwLDYyNSw1OTksOTAsNTc0LDU5OSw5MCw2MjYsNjgwLDkwLDU3Myw2ODAsOTBdLFs2ODEsMzg0LDkwLDY4NywzNzgsOTAsNjc0LDM3OCw5MCw2OTUsMzgyLDkwLDY2NiwzODIsOTAsNzE5LDQyNCw5MCw2NDMsNDI0LDkwLDY5Nyw0NzQsOTAsNTk4LDQ1Niw5MCw2NDgsNDg1LDkwLDU1MSw0NDIsOTAsNzA0LDUxOSw5MCw2NTcsNTE5LDkwLDcwNiw1OTksOTAsNjU1LDU5OSw5MCw3MDcsNjgwLDkwLDY1NCw2ODAsOTBdXSxbWzQ2OCwzODQsOTAsNDc1LDM3OCw5MCw0NjIsMzc4LDkwLDQ4MywzODIsOTAsNDU0LDM4Miw5MCw1MDYsNDI0LDkwLDQzMCw0MjQsOTAsNTMzLDQ3Miw5MCw0MjMsNDc4LDkwLDU1Nyw1MTUsOTAsNDE4LDUyNyw5MCw0OTIsNTE5LDkwLDQ0NSw1MTksOTAsNDk0LDU5OSw5MCw0NDMsNTk5LDkwLDQ5NSw2ODAsOTAsNDQyLDY4MCw5MF0sWzgxMiwzODQsOTAsODE4LDM3OCw5MCw4MDUsMzc4LDkwLDgyNiwzODIsOTAsNzk3LDM4Miw5MCw4NTAsNDI0LDkwLDc3NCw0MjQsOTAsODU3LDQ3OCw5MCw3NDcsNDcyLDkwLDg2Miw1MjcsOTAsNzIzLDUxNSw5MCw4MzUsNTE5LDkwLDc4OCw1MTksOTAsODM3LDU5OSw5MCw3ODYsNTk5LDkwLDgzOCw2ODAsOTAsNzg1LDY4MCw5MF1dLFtbMzMxLDM4NCw5MCwzMzgsMzc4LDkwLDMyNSwzNzgsOTAsMzQ2LDM4Miw5MCwzMTcsMzgyLDkwLDM2OSw0MjQsOTAsMjkzLDQyNCw5MCwzNzcsNDc4LDkwLDI4Niw0NzgsOTAsMzgxLDUyNyw5MCwyODEsNTI3LDkwLDM1NSw1MTksOTAsMzA4LDUxOSw5MCwzNTcsNTk5LDkwLDMwNiw1OTksOTAsMzU4LDY4MCw5MCwzMDUsNjgwLDkwXSxbOTQ5LDM4NCw5MCw5NTUsMzc4LDkwLDk0MiwzNzgsOTAsOTYzLDM4Miw5MCw5MzUsMzgyLDkwLDk4Nyw0MjQsOTAsOTExLDQyNCw5MCw5OTQsNDc4LDkwLDkwMyw0NzgsOTAsOTk5LDUyNyw5MCw4OTksNTI3LDkwLDk3Myw1MTksOTAsOTI1LDUxOSw5MCw5NzQsNTk5LDkwLDkyMyw1OTksOTAsOTc1LDY4MCw5MCw5MjIsNjgwLDkwXV0sW1szMzEsMzg0LDkwLDMzOCwzNzgsOTAsMzI1LDM3OCw5MCwzNDYsMzgyLDkwLDMxNywzODIsOTAsMzY5LDQyNCw5MCwyOTMsNDI0LDkwLDM3Nyw0NzgsOTAsMjg2LDQ3OCw5MCwzODEsNTI3LDkwLDI4MSw1MjcsOTAsMzU1LDUxOSw5MCwzMDgsNTE5LDkwLDM1Nyw1OTksOTAsMzA2LDU5OSw5MCwzNTgsNjgwLDkwLDMwNSw2ODAsOTBdLFs5NDksMzg0LDkwLDk1NSwzNzgsOTAsOTQyLDM3OCw5MCw5NjMsMzgyLDkwLDkzNSwzODIsOTAsOTg3LDQyNCw5MCw5MTEsNDI0LDkwLDk5NCw0NzgsOTAsOTAzLDQ3OCw5MCw5OTksNTI3LDkwLDg5OSw1MjcsOTAsOTczLDUxOSw5MCw5MjUsNTE5LDkwLDk3NCw1OTksOTAsOTIzLDU5OSw5MCw5NzUsNjgwLDkwLDkyMiw2ODAsOTBdXSxbWzMzMywzODQsOTAsMzQwLDM3OCw5MCwzMjcsMzc4LDkwLDM0OCwzODIsOTAsMzE5LDM4Miw5MCwzNzEsNDI0LDkwLDI5NSw0MjQsOTAsMzc5LDQ3OCw5MCwyNzAsNDcyLDkwLDM4Myw1MjcsOTAsMjQ4LDUxNiw5MCwzNTcsNTE5LDkwLDMxMCw1MTksOTAsMzU5LDU5OSw5MCwzMDgsNTk5LDkwLDM2MCw2ODAsOTAsMzA3LDY4MCw5MF0sWzk0NywzODQsOTAsOTUzLDM3OCw5MCw5NDAsMzc4LDkwLDk2MSwzODIsOTAsOTMzLDM4Miw5MCw5ODUsNDI0LDkwLDkwOSw0MjQsOTAsMTAxMCw0NzIsOTAsOTAxLDQ3OCw5MCwxMDM2LDUxNCw5MCw4OTcsNTI3LDkwLDk3MSw1MTksOTAsOTIzLDUxOSw5MCw5NzIsNTk5LDkwLDkyMSw1OTksOTAsOTczLDY4MCw5MCw5MjAsNjgwLDkwXV1dfQ";

document.documentElement.classList.add("js");
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, ns = null) => { const e = ns ? document.createElementNS(ns, tag) : document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const two = n => String(n).padStart(2, "0");

// ---- the words that come from the piece ---------------------------------------------------
const [first, ...rest] = TITLE.split(" ");
const mark = into => { into.replaceChildren(Object.assign(el("span", { class: "pose" }), { textContent: first }), " ", Object.assign(el("span", { class: "modern" }), { textContent: rest.join(" ") })); into.setAttribute("aria-label", TITLE); return into; };
document.querySelectorAll("[data-title]").forEach(mark);
for (const e of document.querySelectorAll('[data-rule="people"]')) e.textContent = RULE_PEOPLE;
for (const e of document.querySelectorAll('[data-rule="machine"]')) e.textContent = RULE_MACHINE;
// how many poses the piece catches, as a word, wherever the deck says it
for (const e of document.querySelectorAll("[data-snaps]")) e.textContent = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][SNAPS] || String(SNAPS);

const slides = [...document.querySelectorAll("#deck > section")];
// The name sits small in the corner of every slide that does not already say it large.
for (const s of slides) if (!s.querySelector(".wordmark") && s.id !== "demo") s.prepend(mark(el("p", { class: "corner" })));

// ---- the process slide. Its first two pictures are drawn from a real card -----------------
// Engage is the camera's view of the two people, moving through the poses the card
// holds. Capture is each of those poses laid over the work it matched.
const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const COLORS = ["#ffb000", "#ff4d6d"];                        // the two colors the piece draws its two people in
// Where each pose lands on the work it matched, in a 600 by 600 tile cut from the work around
// those bodies (the tiles of present-works.jpg). Worked out once with the piece's own match()
// and landed(), so each person sits on a body in the work, at its size, in their own pose.
const LANDED = [[[246,66,90,258,56,90,238,56,90,270,63,90,225,63,90,305,127,90,188,127,90,374,176,90,224,204,90,446,155,90,297,221,90,283,273,90,211,273,90,286,396,90,208,396,90,288,520,90,207,520,90],[372,66,90,382,56,90,362,56,90,394,63,90,350,63,90,431,127,90,314,127,90,397,204,90,245,176,90,322,221,90,173,155,90,408,273,90,335,273,90,411,396,90,333,396,90,412,520,90,331,520,90]],[[207,178,90,215,171,90,200,171,90,224,175,90,190,175,90,251,224,90,163,224,90,282,279,90,155,287,90,310,329,90,149,343,90,234,334,90,180,334,90,237,427,90,178,427,90,238,521,90,176,521,90],[403,151,90,411,142,90,393,142,90,421,148,90,382,148,90,454,205,90,351,205,90,463,278,90,314,270,90,470,345,90,282,328,90,434,333,90,370,333,90,437,442,90,367,442,90,438,551,90,366,551,90]],[[171,309,90,167,304,90,177,304,90,162,308,90,182,308,90,144,338,90,199,338,90,139,377,90,205,377,90,136,412,90,208,412,90,155,407,90,189,407,90,154,465,90,190,465,90,153,523,90,191,523,90],[426,309,90,421,304,90,430,304,90,415,307,90,437,307,90,397,338,90,455,338,90,392,379,90,460,379,90,388,416,90,463,416,90,408,410,90,444,410,90,406,470,90,445,470,90,406,530,90,446,530,90]],[[93,234,90,88,230,90,97,230,90,83,232,90,102,232,90,66,261,90,119,261,90,62,297,90,124,297,90,59,331,90,126,331,90,76,326,90,109,326,90,75,380,90,110,380,90,75,435,90,111,435,90],[362,274,90,358,270,90,366,270,90,353,273,90,370,273,90,339,298,90,385,298,90,334,331,90,389,331,90,332,361,90,392,361,90,348,355,90,376,355,90,346,405,90,377,405,90,346,454,90,378,454,90]],[[162,276,90,166,274,90,160,274,90,170,276,90,156,276,90,179,294,90,147,294,90,183,317,90,136,315,90,185,339,90,126,334,90,173,336,90,153,336,90,175,371,90,152,371,90,175,406,90,152,406,90],[432,282,90,434,280,90,428,280,90,438,282,90,424,282,90,449,302,90,414,302,90,461,325,90,410,327,90,473,344,90,408,350,90,443,346,90,420,346,90,443,384,90,418,384,90,444,421,90,418,421,90]]];
// Two or more people as stick figures. move shifts every point, under adds a dark line beneath so they hold on a photograph.
function people2(people, width, { dx = 0, dy = 0, under = false } = {}) {
  const g0 = el("g", {}, NS), seen = (p, i) => p[i * 3 + 2] >= 30, X = (p, i) => p[i * 3] + dx, Y = (p, i) => p[i * 3 + 1] + dy;
  for (const dark of under ? [true, false] : [false]) people.forEach((p, n) => {
    const g = el("g", { stroke: dark ? "rgba(0,0,0,.85)" : COLORS[n % 2], "stroke-width": dark ? width * 2.2 : width, "stroke-linecap": "round", fill: "none" }, NS);
    for (const [a, b] of BONES) if (seen(p, a) && seen(p, b)) g.append(el("line", { x1: X(p, a), y1: Y(p, a), x2: X(p, b), y2: Y(p, b) }, NS));
    if (seen(p, 0)) g.append(el("circle", { cx: X(p, 0), cy: Y(p, 0), r: Math.max(0.42 * Math.hypot(p[15] - p[18], p[16] - p[19]), width) }, NS));
    g0.append(g);
  });
  return g0;
}
const svgOf = (viewBox, ...kids) => { const s = el("svg", { viewBox, "aria-hidden": "true" }, NS); s.append(...kids); return s; };
const tile = k => { const w = el("div", { class: "work", style: `--k:${k}` }); if (LANDED[k] && LANDED[k].length) w.append(svgOf("0 0 600 600", people2(LANDED[k], 7, { under: true }))); return w; };
try {
  const card = JSON.parse(atob(SAMPLE.replace(/-/g, "+").replace(/_/g, "/")));
  // The things that take turns each get an equal share of one loop, 1.8 seconds apiece.
  const N = card.p.length, slot = 100 / N;
  $("process").style.setProperty("--n", N);
  document.head.append(Object.assign(el("style"), { textContent: `@keyframes cyc { 0% { opacity: 0; } 2%, ${(slot - 1).toFixed(2)}% { opacity: 1; } ${(slot + 1).toFixed(2)}%, 100% { opacity: 0; } }` }));
  // 01. A 900 by 600 view. The stand ins' poses sit in a band of the camera picture, moved here to the middle of the view
  const turns = el("g", { class: "cyc" }, NS);
  card.p.forEach((people, k) => { const g = people2(people, 13, { dx: -190, dy: -230 }); g.setAttribute("style", `--k:${k}`); turns.append(g); });
  const view = svgOf("0 0 900 600", turns,
    el("rect", { x: 60, y: 540, width: 780, height: 18, fill: "none", stroke: "#777", "stroke-width": 3 }, NS),
    el("rect", { class: "ten", x: 60, y: 540, width: 780, height: 18 }, NS));
  view.setAttribute("class", "view");
  $("gEngage").append(view);
  // 02. On the left the pose as the camera saw it and the works. On the right the one being read, large
  const cam = el("div", { class: "cam cyc" }), minis = el("div", { class: "minis" }), big = el("div", { class: "big cyc" }), side = el("div", { class: "side" });
  card.p.forEach((people, k) => {
    const s = svgOf("190 315 900 385", people2(people, 11)); s.setAttribute("style", `--k:${k}`); cam.append(s);
    minis.append(tile(k)); big.append(tile(k));
  });
  side.append(cam, minis);
  $("gCapture").append(side, big);
} catch (e) { console.error(e); }

// 03. The act of the collage. A sheet for each work, pasted down one over the other.
// Then the poster shows through holes that open from where the two people stood. Each hole
// has a ragged edge, and a slightly larger white one under it, the inside of the torn paper.
// A hole is a shape cut out of a copy of the poster (clip-path), opened from a point.
{
  const W = 1500, H = 1000, act = el("div", { class: "act", "aria-hidden": "true" });
  // where each sheet is pasted. Fanned, so every one of them still shows. The last one lands in the middle
  const SPOTS = [[40, 30, -5], [370, 250, 4], [90, 250, -3], [380, 20, 6], [30, 140, 3], [330, 110, -4], [150, 40, 2], [260, 240, -1]].slice(0, Math.max(1, LANDED.length - 1)).concat([[200, 130, 0]]), SW = 1100, SH = 733;
  const board = svgOf(`0 0 ${W} ${H}`, ...SPOTS.map(([x, y, turn], k) => {
    const place = el("g", { transform: `translate(${x} ${y}) rotate(${turn} ${SW / 2} ${SH / 2})` }, NS), paste = el("g", { class: "paste", style: `--k:${k}` }, NS);
    const crop = el("svg", { x: 12, y: 12, width: SW - 24, height: SH - 24, viewBox: `${k * 600} 0 600 600`, preserveAspectRatio: "xMidYMid slice" }, NS);
    crop.append(el("image", { href: "present-works.jpg", width: LANDED.length * 600, height: 600 }, NS));
    paste.append(el("rect", { x: 10, y: 14, width: SW, height: SH, fill: "rgba(0,0,0,.45)" }, NS), el("rect", { width: SW, height: SH, fill: "#f4f2ee" }, NS), crop);
    place.append(paste); return place;
  }));
  board.setAttribute("preserveAspectRatio", "xMidYMid slice");
  act.append(board);
  // a ragged outline around a point, as percentages of the picture, and the same number of points all at its middle.
  // The same seed always gives the same tear.
  const N = 120;
  const ragged = (cx, cy, r, seed) => {
    let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28], pts = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, k = 1 + 0.09 * Math.sin(3 * a + ph[0]) + 0.06 * Math.sin(7 * a + ph[1]) + 0.04 * Math.sin(13 * a + ph[2]) + 0.025 * Math.sin(29 * a + ph[3]) + 0.035 * (rnd() - 0.5);
      pts.push(`${((cx + Math.cos(a) * r * k) / W * 100).toFixed(2)}% ${((cy + Math.sin(a) * r * k) / H * 100).toFixed(2)}%`);
    }
    return `polygon(${pts.join(",")})`;
  };
  const shut = (cx, cy) => `polygon(${Array(N).fill(`${(cx / W * 100).toFixed(2)}% ${(cy / H * 100).toFixed(2)}%`).join(",")})`;
  const HOLES = [[520, 540, 1050, 11], [985, 500, 1050, 29], [260, 250, 640, 47], [1240, 780, 640, 83]];      // the first two are where the two people stood
  // every white edge goes under every piece of poster, so white only ever shows along a tear that is still opening
  for (const [cls, grow] of [["hole rim", 1.04], ["hole", 1]]) HOLES.forEach(([x, y, r, seed], j) => {
    act.append(el("i", { class: cls, style: `--j:${j};--open:${ragged(x, y, r * grow, seed)};--shut:${shut(x, y)}` }));
  });
  $("gCollage").append(act);
}

// ---- the LeWitt slide. Lines in four directions --------------------------------------------
{
  const lines = [], S = 200, GAP = 20, STEP = 14;
  for (let v = STEP; v < S; v += STEP) lines.push([v, 0, v, S, 0, 0], [0, v, S, v, 1, 0]);                      // upright, level
  for (let c = STEP; c < 2 * S; c += STEP) {                                                                    // the two slopes
    const a = Math.max(0, c - S), b = Math.min(c, S);
    lines.push([a, b, b, a, 0, 1], [S - a, b, S - b, a, 1, 1]);
  }
  $("walls").append(...lines.map(([x1, y1, x2, y2, col, row], n) => {
    const ox = col * (S + GAP), oy = row * (S + GAP);
    return el("line", { x1: x1 + ox, y1: y1 + oy, x2: x2 + ox, y2: y2 + oy, pathLength: 1, style: `--n:${n}` }, NS);
  }));
}

// ---- moving between slides ----------------------------------------------------------------
// A slide with data-steps is told in steps. Its step is written on it (data-step) and on each
// of its panels (data-state. done, active, todo, or all once every step has been told).
let at = -1, step = 1;
const stepsOf = s => +(s.dataset.steps || 1);
function setStep(s, n) {
  step = n; s.dataset.step = n;
  const panels = [...s.querySelectorAll(".step, .beat")];
  panels.forEach((p, k) => { p.dataset.state = n > panels.length ? "all" : k + 1 < n ? "done" : k + 1 === n ? "active" : "todo"; });
}
function go(i, { quiet = false, end = false } = {}) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (i === at) return;
  at = i;
  const s = slides[i];
  setStep(s, end ? stepsOf(s) : 1);
  slides.forEach((x, k) => { x.classList.toggle("on", k === i); x.setAttribute("aria-hidden", String(k !== i)); });
  $("line").style.width = `${(i / (slides.length - 1)) * 100}%`;
  $("count").textContent = `${two(i + 1)} / ${two(slides.length)}`;
  document.title = `${TITLE}. ${s.getAttribute("aria-label")}`;
  try { history.replaceState(null, "", `${location.pathname}${location.search}#${s.id}`); } catch { location.hash = s.id; }
  if (!quiet) {
    $("sr").textContent = `Slide ${i + 1} of ${slides.length}. ${s.getAttribute("aria-label")}.`;
    (s.querySelector("[tabindex='-1']") || s).focus({ preventScroll: true });
  }
  if (s.id === "demo") demoOn(); else demoOff();
}
const next = () => { const s = slides[at]; if (step < stepsOf(s)) setStep(s, step + 1); else go(at + 1); };
const back = () => { const s = slides[at]; if (step > 1) setStep(s, step - 1); else go(at - 1, { end: true }); };
const fromHash = () => { const k = slides.findIndex(s => `#${s.id}` === location.hash); return k < 0 ? 0 : k; };

// Keys. Arrows, page keys (what a clicker sends) and space. Space and Enter are left alone
// on a button or a link so they still press it, and a film keeps its own arrow keys.
addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target, pressable = t && t.closest && t.closest("a, button, input, select, textarea");
  if (t && t.tagName === "VIDEO") return;
  const k = e.key;
  let did = true;
  if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown") next();
  else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp") back();
  else if (k === " " && !pressable) e.shiftKey ? back() : next();
  else if (k === "Home") go(0);
  else if (k === "End") go(slides.length - 1);
  else if (k === "f" || k === "F") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }
  else if (k === "t" || k === "T") clock();
  else did = false;
  if (did) e.preventDefault();
});
addEventListener("hashchange", () => go(fromHash()));
// A click anywhere that is not something to press moves on.
$("deck").addEventListener("click", e => { if (!e.target.closest("a, button, iframe, video, #screen")) next(); });

// A clock for rehearsing. T starts it, T again puts it away. It turns pink at three minutes.
let began = 0, tick = 0;
function clock() {
  const c = $("clock");
  if (began) { clearInterval(tick); began = 0; c.hidden = true; return; }
  began = performance.now(); c.hidden = false; c.classList.remove("over");
  const show = () => { const s = Math.floor((performance.now() - began) / 1000); c.textContent = `${Math.floor(s / 60)}:${two(s % 60)}`; c.classList.toggle("over", s >= 180); };
  show(); tick = setInterval(show, 250);
}

// ---- the demo -----------------------------------------------------------------------------
// The piece's own page in a frame, open on a finished card (SAMPLE), so the slide is about pressing
// the collage and flipping it. It is the real page, made ready while the first slides are shown.
// A button runs the ten seconds instead, with two stand in figures (?sim=1) starting by themselves
// (&auto=1). The frame is laid out as a 1280 wide window and scaled to fit, so the piece shows
// its full layout on any projector.
const live = $("live"), rec = $("rec"), screen = $("screen");
const FRAME_W = 1280;
let runs = 0, watching = 0, started = false, filmed = false, making = false;

function fit() {
  const w = screen.clientWidth, h = screen.clientHeight; if (!w || !h) return;
  const k = w / FRAME_W;
  live.style.width = `${FRAME_W}px`; live.style.height = `${Math.round(h / k)}px`; live.style.transform = `scale(${k})`;
}
new ResizeObserver(fit).observe(screen);

// Each has a new address each time, so the page starts over and does not just scroll to a card
function load(query, hash) { started = true; screen.classList.toggle("wait", !making); showFilm(false); live.src = pieceAt(`${query}run=${runs++}`, hash); setCard(null); $("againBtn").textContent = making ? "Back to the finished card" : "Run the ten seconds"; }
function run() { making = true; load("sim=1&auto=1&"); }
function finished() { making = false; load("", `#c=${SAMPLE}`); }
// The piece puts the keyboard on its card when the card is ready. While another slide is showing, the deck takes it back
function keep() { if (slides[at].id !== "demo" && document.activeElement === live) { live.blur(); window.focus(); } }
addEventListener("blur", () => setTimeout(keep));
live.addEventListener("load", () => {
  // The frame is uncovered once the card is on it, and not before
  try {
    const body = live.contentDocument.body, ready = () => { if (body.dataset.screen === "result") screen.classList.remove("wait"); };
    new live.contentWindow.MutationObserver(ready).observe(body, { attributes: true, attributeFilter: ["data-screen"] }); ready();
  } catch { screen.classList.remove("wait"); }
  // Same site, so the deck can hear keys pressed inside the frame. A clicker's page keys still
  // move the deck, and Escape hands the keyboard back.
  try {
    // On a slide, the line about a shared card and the projector button are only in the way
    live.contentDocument.head.append(Object.assign(live.contentDocument.createElement("style"), { textContent: "#sharedNote, #projBtn { display: none !important; }" }));
    live.contentWindow.addEventListener("keydown", e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Out of sight, every key is the deck's
      if (slides[at].id !== "demo") { e.preventDefault(); e.stopImmediatePropagation(); keep(); dispatchEvent(new KeyboardEvent("keydown", { key: e.key, shiftKey: e.shiftKey })); return; }
      // A click on the demo puts the keyboard inside the frame. The arrow and page keys still belong to the deck, so
      // they are taken here before the piece sees them, and the keyboard is handed back to the deck as it moves on.
      const fwd = e.key === "PageDown" || e.key === "ArrowRight" || e.key === "ArrowDown", bwd = e.key === "PageUp" || e.key === "ArrowLeft" || e.key === "ArrowUp";
      if (fwd || bwd) { e.preventDefault(); e.stopImmediatePropagation(); try { live.blur(); window.focus(); } catch { /* nothing to hand back */ } if (fwd) next(); else back(); }
      else if (e.key === "Escape") { screen.focus({ preventScroll: true }); }
    }, true);
  } catch { /* another site. The frame keeps its own keys */ }
});
// The piece writes a finished card into its own address (#c=...). That address is the share
// link, so reading it here shows the real thing a visitor would send to someone.
function setCard(hash) {
  const mine = !!hash, h = hash || `#c=${SAMPLE}`;
  const url = new URL(pieceAt("", h), location.href);
  $("cardLink").href = url.href;
  $("cardLink").textContent = mine ? "Open this card from its link" : "Open a shared card";
  $("link").textContent = mine ? `${url.host}${url.pathname}${h.slice(0, 18)}…` : "";
}
function watch() {
  let h = ""; try { h = live.contentWindow.location.hash; } catch { /* not ours to read */ }
  const m = /^#c=[\w-]+$/.test(h) ? h : null;
  if ((m || "") !== (watch.last || "")) { watch.last = m || ""; setCard(m); }
}
function demoOn() {
  fit();
  let failed = false; try { failed = !!live.contentDocument.getElementById("oops"); } catch { /* not ours to read */ }
  if (!started || failed) finished();                           // not made ready yet, or the works did not load the first time
  clearInterval(watching); watching = setInterval(watch, 500);
}
function demoOff() { clearInterval(watching); if (!rec.paused) rec.pause(); }

function showFilm(on) {
  if (on) screen.classList.remove("wait");
  filmed = on; rec.hidden = !on; live.hidden = on;
  if (on) { live.src = "about:blank"; rec.currentTime = 0; rec.play().catch(() => {}); } else rec.pause();
  if (!$("recBtn").disabled) $("recBtn").textContent = on ? "Back to the live demo" : "Play the recording";
}
$("againBtn").addEventListener("click", () => { if (making) finished(); else run(); });
$("recBtn").addEventListener("click", () => { if (filmed) finished(); else showFilm(true); });
$("camLink").href = pieceAt();
setCard(null);
// The recording is offered only if the file is really there.
fetch(RECORDING, { method: "HEAD" }).then(r => {
  if (!r.ok || !/video|octet/.test(r.headers.get("content-type") || "")) return;
  rec.src = RECORDING; $("recBtn").disabled = false; $("recBtn").textContent = "Play the recording";
}).catch(() => {});
// The finished card is made ready while the first slides are being presented, out of sight, so it is there on
// arriving. This also leaves the collection files in the browser's cache for the ten seconds.
setTimeout(() => { if (!started) { fit(); finished(); } }, 1500);

go(fromHash(), { quiet: true });
// ?step=3 opens a stepped slide at that step, for a link or a screenshot.
if (Q.get("step")) setStep(slides[at], Math.max(1, Math.min(stepsOf(slides[at]), +Q.get("step") || 1)));
// The deck is up. The safety net in present.html stands down.
window.deckReady = true;
