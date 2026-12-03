// Pose Modern, the page. It owns the three screens and nothing else. What is matched and
// caught comes from engine.js, the poster from collage.js, the back of the card from
// card.js and the wording from piece.js. With ?install=1 the same page runs the
// installation and tells the projector view what to show.
import { TITLE, RULE_PEOPLE, RULE_MACHINE, SNAPS, stampOf } from "./piece.js";
import { Engine, loadCollection } from "./engine.js";
import { drawCardBack, drawWire } from "./card.js";

const Q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const ON_THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const INSTALL = Q.has("install"), LOCAL = Q.has("local") && ON_THIS_MACHINE, SIM = Q.has("sim");
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const COLORS = ["#ffb000", "#ff4d6d"];

document.title = TITLE;
$("name").textContent = $("big").textContent = TITLE;
$("rulePeople").textContent = $("headRule").textContent = RULE_PEOPLE;
$("ruleMachine").textContent = RULE_MACHINE;
$("solo").checked = Q.has("solo");
const screen = name => { document.body.className = name; };

// ---- the other windows (the installation only) ----------------------------------------
// projector.html shows the art and postcard.html prints the card. Neither has a camera,
// so this page tells them what is happening.
const bus = INSTALL && "BroadcastChannel" in window ? new BroadcastChannel("gesture") : null;
const wall = { work: null, collage: null };
const tell = msg => { try { if (bus) bus.postMessage(msg); } catch { /* a closed window is not a problem */ } };
if (bus) bus.onmessage = e => { if ((e.data || {}).type === "hello") tell(wall.collage || wall.work || { type: "idle" }); };

// ---- in front of the camera ------------------------------------------------------------
const video = document.querySelector("#cam video"), bones = $("bones"), wallImgs = [...document.querySelectorAll("#wall img")];
let engine = null, active = 0, token = 0, hintNow = "", toldAt = 0;

function drawPeople(people, info) {
  const [W, H] = info.size;
  if (!W) return;
  if (bones.width !== W) { bones.width = W; bones.height = H; }
  const g = bones.getContext("2d");
  g.clearRect(0, 0, W, H);
  g.lineCap = g.lineJoin = "round"; g.lineWidth = Math.max(4, W / 180);
  people.forEach((p, n) => {
    const ok = i => p[i * 3 + 2] >= 0.3;
    g.strokeStyle = g.fillStyle = COLORS[n % 2];
    for (const [a, b] of BONES) if (ok(a) && ok(b)) { g.beginPath(); g.moveTo(p[a * 3], p[a * 3 + 1]); g.lineTo(p[b * 3], p[b * 3 + 1]); g.stroke(); }
    if (ok(0) && ok(5) && ok(6)) { g.beginPath(); g.arc(p[0], p[1], 0.42 * Math.hypot(p[15] - p[18], p[16] - p[19]), 0, Math.PI * 2); g.stroke(); }
  });
  say(people.length);
}
function say(count) {
  const ph = engine.phase;
  const t = hintNow || (ph === "rec" ? "" : count === 0 ? "Two people. Step in front of the camera together."
    : count === 1 ? (engine.solo ? "Walk toward the middle to meet your twin." : "One of you is here. Bring someone in.") : "Hold on.");
  if (ph !== "rec") $("say").textContent = t;
}
function showWork(hit) {
  const t = ++token;
  if (!hit) {
    wallImgs.forEach(i => i.classList.remove("on")); $("cap").innerHTML = "";
    wall.work = null; if (!wall.collage) tell({ type: "idle" });
    return;
  }
  const w = hit.work, im = new Image(), src = engine.srcOf(w), line = engine.lineOf(w.id);
  im.onload = () => {
    if (t !== token) return;                                // a newer work came up while this one loaded
    const next = wallImgs[1 - active];
    next.src = im.src;
    (next.decode ? next.decode().catch(() => {}) : Promise.resolve()).then(() => {      // the picture and its caption change together
      if (t !== token) return;
      next.classList.add("on"); wallImgs[active].classList.remove("on"); active = 1 - active;
      $("cap").innerHTML = `${line ? `<em>${esc(line)}</em>` : ""}<b>${esc(w.artist || "Unknown artist")}</b> <i>${esc(w.title)}</i>${w.date ? ", " + esc(w.date) : ""}`;
    });
  };
  im.onerror = () => { if (im.src !== w.img) im.src = w.img; };
  im.src = src;
  wall.work = { type: "work", src, fallback: w.img, work: { id: w.id, title: w.title, artist: w.artist, date: w.date, line } };
  if (!wall.collage) tell(wall.work);
}
function slots() {
  $("caught").replaceChildren(...Array.from({ length: SNAPS }, (_, i) => Object.assign(document.createElement("li"), { }, { })));
  [...$("caught").children].forEach((li, i) => { li.dataset.n = String(i + 1).padStart(2, "0"); });
}

// ---- the card --------------------------------------------------------------------------
let card = null;                                            // { snaps, serial, made, canvas, regions, back, picked }
const thumb = w => LOCAL ? `cache/img/${w.id}.jpg` : w.img;

async function makeCard(snaps) {
  $("say").textContent = "Tearing your poster.";
  let serial = 1; try { serial = +(localStorage.getItem("gesture.serial") || 0) + 1; localStorage.setItem("gesture.serial", serial); } catch { /* private window */ }
  const made = Date.now(), rules = { layout: "torn", cutall: true, stamp: stampOf(serial, made), local: LOCAL };
  const { renderCollage } = await import("./collage.js?v=1796324603");
  const out = await renderCollage(snaps, rules);
  if (!out) { engine.again("The works did not load. Try again."); return; }
  if (engine.snaps !== snaps) return;                       // they started over while it was being made
  const tag = `No. ${String(serial).padStart(4, "0")}   ${new Date(made).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}`;
  const back = await drawCardBack(snaps, { W: out.canvas.width, H: out.canvas.height, safe: 64, tag, local: LOCAL });
  card = { snaps, serial, made, canvas: out.canvas, regions: out.regions, back: back.c, credits: out.credits, picked: -1, rules };
  // the record the print page reads. It draws the poster again itself, at print strength
  try { localStorage.setItem("gesture.card", JSON.stringify({ serial, made, rows: [], collage: { hosted: rules, credits: out.credits, snaps } })); } catch { /* private window */ }
  out.canvas.id = "front";
  $("frontFace").replaceChildren(out.canvas, $("glow") || Object.assign(document.createElement("canvas"), { id: "glow" }));
  $("backFace").replaceChildren(back.c);
  $("card").classList.remove("flipped"); $("flipBtn").textContent = "Flip the card";
  $("stamp").textContent = rules.stamp;
  layers(); detail(-1); glow(-1);
  out.canvas.addEventListener("pointermove", e => glow(at(e)));
  out.canvas.addEventListener("pointerleave", () => glow(card.picked));
  out.canvas.addEventListener("click", e => pick(at(e)));
  screen("result");
  if (INSTALL) {
    out.canvas.toBlob(b => { if (b && card && card.snaps === snaps) { wall.collage = { type: "collage", blob: b }; tell(wall.collage); tell({ type: "card", serial }); } }, "image/jpeg", 0.9);
  }
}
// Which work is under the pointer. The poster comes with a small map of which sheet shows where.
function at(e) {
  const R = card.regions; if (!R) return -1;
  const b = e.currentTarget.getBoundingClientRect();
  const x = Math.floor((e.clientX - b.left) / b.width * R.w), y = Math.floor((e.clientY - b.top) / b.height * R.h);
  return x < 0 || y < 0 || x >= R.w || y >= R.h ? -1 : R.owner[y * R.w + x];
}
// Everything but one work fades back, so the part that work plays in the poster stands out.
function glow(k) {
  const R = card.regions, cv = $("glow");
  [...$("layers").children].forEach((b, i) => b.classList.toggle("on", i === k));
  if (!R || k < 0) { cv.classList.remove("on"); return; }
  if (cv.width !== R.w) { cv.width = R.w; cv.height = R.h; }
  if (cv.dataset.k !== String(k)) {
    const g = cv.getContext("2d"), im = g.createImageData(R.w, R.h), px = im.data;
    for (let i = 0; i < R.owner.length; i++) if (R.owner[i] !== k) { px[i * 4] = 244; px[i * 4 + 1] = 242; px[i * 4 + 2] = 238; px[i * 4 + 3] = 205; }
    g.putImageData(im, 0, 0); cv.dataset.k = String(k);
  }
  cv.classList.add("on");
}
function pick(k) { card.picked = card.picked === k ? -1 : k; glow(card.picked); detail(card.picked); }
function layers() {
  const works = card.regions ? card.regions.works : card.snaps.filter(s => s.work).map(s => s.work);
  $("layers").replaceChildren(...works.map((w, i) => {
    const b = Object.assign(document.createElement("button"), { type: "button", title: `${w.artist || "Unknown artist"}, ${w.title}` });
    b.dataset.n = String(i + 1).padStart(2, "0");
    b.append(Object.assign(new Image(), { src: thumb(w), alt: w.title }));
    b.addEventListener("pointerenter", () => glow(i)); b.addEventListener("pointerleave", () => glow(card.picked));
    b.addEventListener("click", () => pick(i));
    return b;
  }));
}
function detail(k) {
  const el = $("detail"), works = card.regions ? card.regions.works : [];
  if (k < 0 || !works[k]) {
    el.innerHTML = `<p class="mono">How to read it</p><p style="margin-top:.7em">This poster is torn from the ${works.length || card.snaps.length} works your poses matched. Point at any part to see which work it is. Press it to read about it. Flip the card to see each pose beside its work.</p>`;
    return;
  }
  const w = works[k], sn = card.snaps.find(s => s.work && s.work.id === w.id), n = card.snaps.indexOf(sn);
  el.innerHTML = `<div class="n">LAYER ${String(k + 1).padStart(2, "0")}${sn ? `   POSE ${n + 1} AT ${Math.round(sn.t / 1000)} S` : ""}</div>
    <img src="${esc(thumb(w))}" alt=""><b>${esc(w.artist || "Unknown artist")}</b><i>${esc(w.title)}${w.date ? `, ${esc(w.date)}` : ""}</i>
    ${w.line ? `<p class="read">${esc(w.line)}</p>` : ""}<p class="credit">${esc(w.credit || "")}</p>
    <canvas width="260" height="220"></canvas>
    <p style="margin-top:.8em"><a href="https://www.moma.org/collection/works/${w.id}" target="_blank" rel="noopener">See it at MoMA</a></p>`;
  if (sn) drawWire(el.querySelector("canvas").getContext("2d"), sn.people, { x: 4, y: 4, w: 252, h: 212 }, ["#111", "#244ec4"], 4);
}

$("flipBtn").addEventListener("click", () => { const f = $("card").classList.toggle("flipped"); $("flipBtn").textContent = f ? "Flip back to the poster" : "Flip the card"; });
$("saveBtn").addEventListener("click", () => {
  const back = $("card").classList.contains("flipped"), cv = back ? card.back : card.canvas;
  cv.toBlob(b => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: `pose-modern-${String(card.serial).padStart(3, "0")}-${back ? "back" : "front"}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, "image/png");
});
$("printBtn").addEventListener("click", () => window.open(`postcard.html${LOCAL ? "?local=1" : ""}`, "gesture-card"));
$("againBtn").addEventListener("click", again);
$("projBtn").hidden = !INSTALL;
$("projBtn").addEventListener("click", () => window.open("projector.html", "gesture-projector", "popup,width=1280,height=720"));
function again() {
  card = null; hintNow = "";
  if (wall.collage) { wall.collage = null; tell({ type: "clear" }); tell(wall.work || { type: "idle" }); }
  slots(); $("bar").firstElementChild.style.width = "0";
  engine.again();
  screen("live");
}

// ---- start -----------------------------------------------------------------------------
const collection = loadCollection().then(c => { $("startBtn").disabled = false; $("startBtn").textContent = SIM ? "Start with two stand ins" : "Start the camera"; return c; })
  .catch(e => { $("startBtn").textContent = "The collection did not load"; throw e; });

async function start() {
  const btn = $("startBtn");
  btn.disabled = true; btn.textContent = "Warming up. A few seconds";
  engine = new Engine({
    video, collection: await collection, solo: $("solo").checked, only: Q.get("works") === "objects" ? "shape" : null, local: LOCAL, sim: SIM,
    meaning: +(Q.get("meaning") ?? 0.08), model: Q.get("model") || "auto", backend: Q.get("backend"),
    on: {
      people: drawPeople,
      work: showWork,
      pose: m => { if (!wall.collage) tell({ type: "pose", ...m }); },
      phase: (name, info) => { hintNow = info.hint || ""; if (name === "wait" && document.body.className === "result" && !card) screen("live"); },
      progress: f => {
        $("bar").firstElementChild.style.width = `${f * 100}%`;
        const now = performance.now(); if (now - toldAt > 150 || f === 0 || f === 1) { toldAt = now; tell({ type: "progress", f }); }
        if (engine.phase === "rec") $("say").textContent = `Connect. ${Math.max(1, Math.ceil((1 - f) * 10))}`;
      },
      snap: (sn, i) => { const li = $("caught").children[i]; if (li && sn.work) li.replaceChildren(Object.assign(new Image(), { src: thumb(sn.work), alt: sn.work.title })); },
      done: makeCard,
      left: () => { if (INSTALL) again(); },                 // at the installation the next pair should find it ready
      status: t => { $("say").textContent = t; },
    },
  });
  try { await engine.start({ cam: Q.get("cam") || "" }); }
  catch (e) { btn.disabled = false; btn.textContent = "No camera. Allow it and try again"; console.error(e); return; }
  $("cam").classList.toggle("mirror", engine.mirrored);
  $("camBtn").hidden = SIM || engine.cams.length < 2;
  slots(); screen("live");
}
$("startBtn").addEventListener("click", start);
$("camBtn").addEventListener("click", () => engine.nextCamera().then(() => $("cam").classList.toggle("mirror", engine.mirrored)).catch(() => {}));
if (Q.has("auto")) collection.then(start);
