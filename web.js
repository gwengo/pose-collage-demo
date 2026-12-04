// Pose Modern, the page. It owns the three screens and nothing else. What is matched and
// caught comes from engine.js, the poster from collage.js, the back of the card from
// card.js and the wording from piece.js. With ?install=1 the same page runs the
// installation and tells the projector view what to show.
import { TITLE, SNAPS, COUNT, stampOf } from "./piece.js?v=1796403826";
import { Engine, loadCollection, focusOf } from "./engine.js?v=1796403826";
import { drawCardBack, drawWire } from "./card.js?v=1796403826";
import { explain, drawDotted } from "./why.js?v=1796403826";

const Q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const ON_THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const INSTALL = Q.has("install"), LOCAL = Q.has("local") && ON_THIS_MACHINE, SIM = Q.has("sim");
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// A museum label. Artist, title and year, then Claude's line. The same one everywhere a work is named
const LABEL = (w, line) => `<b>${esc(w.artist || "Unknown artist")}</b><span><i>${esc(w.title)}</i>${w.date ? `, ${esc(w.date)}` : ""}</span>${line ? `<em>${esc(line)}</em>` : ""}`;
const BONES = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const COLORS = ["#ffb000", "#ff4d6d"];

document.title = TITLE;
// The look. Postmodern trim unless ?look=plain. The name is set in two voices, a serif italic and a heavy grotesque.
if (Q.get("look") !== "plain") document.body.classList.add("pomo");
const [first, ...rest] = TITLE.split(" ");
for (const el of [$("name"), $("big")]) { el.innerHTML = `<span class="pose">${esc(first)}</span> <span class="modern">${esc(rest.join(" "))}</span>`; el.setAttribute("aria-label", TITLE); }
const announce = t => { $("sr").textContent = t; };          // said aloud by a screen reader, seen by nobody
if (Q.has("works")) $("opts").open = true;      // a choice made in the address is shown, not hidden
// Which works to draw on. People (works with bodies in them), abstract (works with none) or both.
const pool = () => (document.querySelector("#pool input:checked") || {}).value || "both";
{ const want = { objects: "abstract", abstract: "abstract", people: "people" }[Q.get("works")] || "both"; const el = document.querySelector(`#pool input[value="${want}"]`); if (el) el.checked = true; }
const screen = name => {
  document.body.dataset.screen = name;
  if (name !== "live") delete document.body.dataset.rec;
  const step = name === "who" ? "start" : name;
  for (const li of $("steps").children) { if (li.dataset.step === step) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); }
};
const onScreen = () => document.body.dataset.screen;
// When the screen changes, a keyboard or screen reader user is put at the top of the new one
const land = id => { const el = $(id); if (el) requestAnimationFrame(() => el.focus({ preventScroll: true })); };

// ---- the other windows (the installation only) ----------------------------------------
// projector.html shows the art and postcard.html prints the card. Neither has a camera,
// so this page tells them what is happening.
// Every copy of the page says so, whatever its address, so a display window opened beside it always has a picture.
// Two ways at once, because some browsers do not pass one of them between windows. A channel, and a note left in
// the browser's own storage that the other window is told about.
const bus = "BroadcastChannel" in window ? new BroadcastChannel("gesture") : null;
const wall = { work: null, collage: null };
const tell = msg => {
  try { if (bus) bus.postMessage(msg); } catch { /* a closed window is not a problem */ }
  try { if (!msg.blob && msg.type !== "progress" && msg.type !== "pose") localStorage.setItem("gesture.wall", JSON.stringify({ ...msg, at: Date.now() })); } catch { /* private window */ }
};
const answer = () => tell(wall.collage || wall.work || { type: "idle" });
if (bus) bus.onmessage = e => { if ((e.data || {}).type === "hello") answer(); };
addEventListener("storage", e => { if (e.key === "gesture.hello") answer(); });

// ---- in front of the camera ------------------------------------------------------------
const video = document.querySelector("#cam video"), bones = $("bones"), wallImgs = [...document.querySelectorAll("#wall img")];
let engine = null, active = 0, token = 0, hintNow = "", toldAt = 0, touchNow = false, frozen = false;
// What the booth calls out before each pose
const CALLS = { 2: ["Strike a pose!", "Change it!", "Get closer!", "Go big!", "One shape!", "Last one!"],
  1: ["Strike a pose!", "Change it!", "Reach!", "Go big!", "A shape!", "Last one!"] };

function drawPeople(people, info) {
  const [W, H] = info.size;
  if (!W || frozen) return;                                 // while a pose is being taken the figures hold still, so it is plain which pose was kept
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
  if (ph === "rec" || ph === "made") return;                // the booth is talking
  const one = engine.solo;
  let t, h = "";
  if (hintNow) t = hintNow;
  else if (count === 0) t = one ? "Step in front of the camera." : "Two people. Step in front of the camera together.";
  else if (count === 1 && !one) { t = "One of you is here. Bring someone in."; h = "If you are both here, stand a little apart so the camera can tell you from each other."; }
  else if (touchNow) { t = "Connected. Hold it."; h = "Starting."; }
  else { t = one ? "Reach out to begin." : "Connect to begin."; h = one ? "The second figure is your mirror twin. Stand a little to one side and hold an arm out toward the work. Then pose for ten seconds." : "Hold hands, or touch, and keep it for a moment. Then pose together for ten seconds."; }
  if ($("say").textContent !== t) $("say").textContent = t;
  if ($("hint").textContent !== h) $("hint").textContent = h;
}
function showWork(hit) {
  const t = ++token;
  $("wallNote").hidden = !hit;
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
      $("cap").innerHTML = LABEL(w, line);
    });
  };
  im.onerror = () => { if (im.src !== w.img) im.src = w.img; };
  im.src = src;
  wall.work = { type: "work", src, fallback: w.img, work: { id: w.id, title: w.title, artist: w.artist, date: w.date, line } };
  if (!wall.collage) tell(wall.work);
}
function slots() {
  document.documentElement.style.setProperty("--snaps", SNAPS);      // the strip under the camera has a place for each pose
  $("caught").replaceChildren(...Array.from({ length: SNAPS }, (_, i) => {
    const li = document.createElement("li"); li.dataset.n = i + 1; li.append(document.createElement("span")); return li;
  }));
}

// ---- the card --------------------------------------------------------------------------
let card = null;                                            // { snaps, serial, made, canvas, regions, back, picked }
const thumb = w => LOCAL ? `cache/img/${w.id}.jpg` : w.img;

// A card as a short piece of text that fits in a link. The works by number and the
// poses as whole numbers. No picture of anyone. The same works and poses always tear into the
// same poster, so whoever opens the link sees this exact card.
const whole = snaps => snaps.map(sn => ({ ...sn, people: sn.people.map(f => f.map((v, i) => i % 3 === 2 ? Math.round(v * 100) / 100 : Math.round(v))) }));
function pack(c) {
  const o = { v: 1, s: c.serial, m: c.made, n: c.people, w: c.snaps.map(sn => sn.work ? sn.work.id : 0), t: c.snaps.map(sn => sn.t), p: c.snaps.map(sn => sn.people.map(f => f.map((v, i) => i % 3 === 2 ? Math.round(v * 100) : v))) };
  return btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unpack(text, col) {
  const o = JSON.parse(atob(text.replace(/-/g, "+").replace(/_/g, "/")));
  if (o.v !== 1 || !Array.isArray(o.w)) throw new Error("not a card");
  const byId = new Map(col.index.works.map(w => [w.id, w]));
  const snaps = o.w.map((id, k) => {
    const w = byId.get(id);
    return { t: o.t[k], people: o.p[k].map(f => f.map((v, i) => i % 3 === 2 ? v / 100 : v)),
      work: w ? { id: w.id, title: w.title, artist: w.artist, date: w.date, credit: w.credit, img: w.img, line: ((col.claude && col.claude.works[w.id]) || [])[0], focus: focusOf(w), obj: w.box ? 1 : 0, photo: w.cls === "Photograph" ? 1 : 0 } : null };
  });
  return { snaps, serial: o.s, made: o.m, people: o.n === 1 ? 1 : 2 };
}
const linkTo = c => `${location.origin}${location.pathname}#c=${pack(c)}`;

// The camera screen with nothing on it. Used on the way in, on the way out and on starting again, so nothing is left over
function clearLive() {
  hintNow = ""; touchNow = false; frozen = false;
  delete document.body.dataset.rec;
  $("cam").classList.remove("touch", "took"); $("count").textContent = ""; $("say").textContent = ""; $("hint").textContent = "";
  $("bar").firstElementChild.style.width = "0"; $("bar").setAttribute("aria-valuenow", "0");
}
async function makeCard(snaps) {
  $("say").textContent = "Making your card."; $("hint").textContent = ""; $("count").textContent = ""; $("cam").classList.remove("took");
  const eng = engine;
  if (!INSTALL) eng.rest();                              // the camera goes off the moment the last pose is taken. The installation keeps watching for the pair to leave
  let serial = 1; try { serial = +(localStorage.getItem("gesture.serial") || 0) + 1; localStorage.setItem("gesture.serial", serial); } catch { /* private window */ }
  // one card for someone alone, or when the camera could only make out one body
  const ok = await showCard(whole(snaps), serial, Date.now(), () => engine === eng && eng.snaps === snaps, false, { people: eng.solo || eng.loose ? 1 : 2 });
  if (ok === false && engine === eng) { await eng.wake().catch(() => {}); if (engine === eng) eng.again("The works did not load. Try again."); }
}
// Draw a card and put it on the page. still() says whether it is still wanted once the poster has been made.
// people is how many stood there (1 or 2). The poster is the torn poster with each sheet slid so its subject shows (layout "pose" in collage.js).
async function showCard(snaps, serial, made, still = () => true, shared = false, { people = 2 } = {}) {
  const rules = { layout: "pose", cutall: true, stamp: stampOf(serial, made), local: LOCAL };
  const { renderCollage } = await import("./collage.js?v=1796403826");
  const out = await renderCollage(snaps, rules);
  if (!out) return false;
  if (!still()) return;                                     // they started over while it was being made
  const tag = `No. ${String(serial).padStart(4, "0")}   ${new Date(made).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}`;
  const back = await drawCardBack(snaps, { W: out.canvas.width, H: out.canvas.height, safe: 64, tag, local: LOCAL });
  card = { snaps, serial, made, canvas: out.canvas, regions: out.regions, back: back.c, credits: out.credits, picked: -1, rules, shared, people };
  // the record the print page reads. It draws the poster again itself, at print strength
  try { localStorage.setItem("gesture.card", JSON.stringify({ serial, made, people, rows: [], collage: { hosted: rules, credits: out.credits, snaps } })); } catch { /* private window */ }
  // the address of the page becomes the address of this card, so a reload or a copied link comes back to it
  try { history.replaceState(null, "", `${location.pathname}${location.search}#c=${pack(card)}`); } catch { /* a very long link the browser will not take */ }
  $("sharedNote").hidden = !shared;
  $("againBtn").textContent = shared ? "Make your own" : "Start again"; $("shareMsg").textContent = "";
  out.canvas.id = "front";
  const names = snaps.filter(sn => sn.work).map(sn => `${sn.work.artist || "Unknown artist"}, ${sn.work.title}`);
  out.canvas.setAttribute("role", "img"); out.canvas.setAttribute("aria-label", `${shared ? "A" : "Your"} poster, torn from ${names.length} works. ${names.join(". ")}.`);
  // the back is small on a screen, so pressing it opens it large enough to read
  back.c.id = "back"; back.c.tabIndex = -1;
  back.c.setAttribute("role", "button"); back.c.setAttribute("aria-label", `The back of the card. Each of the ${names.length} poses beside the work it matched. Press to read it larger.`);
  back.c.addEventListener("click", zoomBack);
  back.c.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); zoomBack(); } });
  $("frontFace").replaceChildren(out.canvas, $("glow") || Object.assign(document.createElement("canvas"), { id: "glow" }));
  $("backFace").replaceChildren(back.c);
  whys.clear();
  $("card").classList.remove("flipped"); sideName(); $("flipBtn").textContent = "Flip the card"; $("flipBtn").setAttribute("aria-pressed", "false");
  layers(); detail(-1); glow(-1);
  out.canvas.addEventListener("pointermove", e => glow(at(e)));
  out.canvas.addEventListener("pointerleave", () => glow(card ? card.picked : -1));
  out.canvas.addEventListener("click", e => pick(at(e)));
  screen("result"); land("cardH");
  announce(shared ? `A card someone shared with you. It is torn from ${names.length} works. The numbered works show each one with the pose drawn over it.` : `Your poster is ready. It is torn from ${names.length} works. The numbered works show each one with the pose drawn over it.`);
  if (!shared) {
    out.canvas.toBlob(b => { if (b && card && card.snaps === snaps) { wall.collage = { type: "collage", blob: b }; tell(wall.collage); tell({ type: "card", serial }); } }, "image/jpeg", 0.9);
    // the same poster as an address, for a display window the channel does not reach
    try { const small = document.createElement("canvas"); small.width = 1200; small.height = Math.round(1200 * out.canvas.height / out.canvas.width); small.getContext("2d").drawImage(out.canvas, 0, 0, small.width, small.height); localStorage.setItem("gesture.wall", JSON.stringify({ type: "collage", src: small.toDataURL("image/jpeg", 0.82), at: Date.now() })); } catch { /* too large for this browser's storage, or a private window */ }
  }
  if (Q.has("autoprint") && !shared) printNow();
}
// A station with a printer beside it (?autoprint=1). The card prints itself the moment it is made, with nobody
// pressing anything. The print page is loaded out of sight and prints from there, so this page stays on the card.
// ?copies, ?size, ?sheet, ?slot and ?credits on this page's address are handed on to the print page.
// Chrome started with --kiosk-printing sends it straight to the default printer. Without that, the print box opens.
function printNow() {
  if (!card || printNow.did === card.serial) return;        // once for each card, however often it is drawn again
  printNow.did = card.serial;
  const q = new URLSearchParams({ autoprint: "1" });
  if (LOCAL) q.set("local", "1");
  for (const k of ["copies", "size", "sheet", "slot", "credits"]) if (Q.has(k)) q.set(k, Q.get(k));
  const old = $("printFrame"); if (old) old.remove();
  const f = Object.assign(document.createElement("iframe"), { id: "printFrame", title: "The card, printing", src: `postcard.html?${q}` });
  f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
  f.style.cssText = "position:fixed;left:-200vw;top:0;width:1200px;height:900px;border:0;opacity:0;pointer-events:none";
  document.body.append(f);
  announce("Your card is printing.");
}
// Which work is under the pointer. The poster comes with a small map of which sheet shows where.
function at(e) {
  const R = card.regions; if (!R) return -1;
  const b = e.currentTarget.getBoundingClientRect();
  const x = Math.floor((e.clientX - b.left) / b.width * R.w), y = Math.floor((e.clientY - b.top) / b.height * R.h);
  const k = x < 0 || y < 0 || x >= R.w || y >= R.h ? -1 : R.owner[y * R.w + x];
  return k < R.works.length ? k : -1;                       // bare paper belongs to no work
}
// Everything but one work fades back, so the part that work plays in the poster stands out.
function glow(k) {
  if (!card) return;                                        // the pointer can leave a work after the card has been put away
  const R = card.regions, cv = $("glow");
  [...$("layers").children].forEach(b => { b.classList.toggle("on", +b.dataset.k === k); b.setAttribute("aria-pressed", String(+b.dataset.k === card.picked)); });
  if (!R || k < 0) { cv.classList.remove("on"); return; }
  if (cv.width !== R.w) { cv.width = R.w; cv.height = R.h; }
  if (cv.dataset.k !== String(k)) {
    const g = cv.getContext("2d"), im = g.createImageData(R.w, R.h), px = im.data;
    for (let i = 0; i < R.owner.length; i++) if (R.owner[i] !== k) { px[i * 4] = 244; px[i * 4 + 1] = 242; px[i * 4 + 2] = 238; px[i * 4 + 3] = 205; }
    g.putImageData(im, 0, 0); cv.dataset.k = String(k);
  }
  cv.classList.add("on");
}
function pick(k) { card.picked = card.picked === k ? -1 : k; glow(card ? card.picked : -1); detail(card.picked); }
function layers() {
  const works = card.regions ? card.regions.works : card.snaps.filter(s => s.work).map(s => s.work);
  // in the order the poses were taken, with the pose's own number, whatever order the style stacked them in
  const poseOf = w => card.snaps.findIndex(s => s.work && s.work.id === w.id);
  const order = works.map((w, k) => ({ w, k, n: poseOf(w) })).filter(o => o.n >= 0).sort((a, b) => a.n - b.n);      // a cut-out that came with the style has no pose, so no number
  $("layers").replaceChildren(...order.map(({ w, k, n }) => {
    const b = Object.assign(document.createElement("button"), { type: "button", title: `${w.artist || "Unknown artist"}, ${w.title}` });
    b.dataset.n = n + 1; b.dataset.k = k;
    b.setAttribute("aria-label", `Pose ${n + 1}. ${w.artist || "Unknown artist"}, ${w.title}`); b.setAttribute("aria-pressed", "false");
    b.append(Object.assign(new Image(), { src: thumb(w), alt: "" }));
    b.addEventListener("focus", () => glow(k)); b.addEventListener("blur", () => glow(card ? card.picked : -1));
    b.addEventListener("keydown", e => {                       // arrows walk the works, Escape lets go
      const all = [...$("layers").children], i = all.indexOf(b), step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); all[(i + step + all.length) % all.length].focus(); }
      if (e.key === "Escape" && card.picked >= 0) pick(card.picked);
    });
    b.addEventListener("pointerenter", () => glow(k)); b.addEventListener("pointerleave", () => glow(card ? card.picked : -1));
    b.addEventListener("click", () => pick(k));
    return b;
  }));
}
// Why each work came up, worked out once for a card. See why.js
const whys = new Map();
let COL = null, poseShown = true;
function whyOf(w, sn) {
  if (!whys.has(w.id)) { let y = null; try { y = COL && sn ? explain(COL.index, w.id, sn.people, { shared: card.shared }) : null; } catch (e) { console.error(e); } whys.set(w.id, y); }
  return whys.get(w.id);
}
function detail(k) {
  const el = $("detail"), works = card.regions ? card.regions.works : [];
  if (k < 0 || !works[k]) {
    const n6 = card.snaps.filter(s => s.work).length;
    el.innerHTML = `<p>This poster is torn from the ${n6} works ${card.shared ? "the poses" : "your poses"} matched.</p>
      <p>Press any part of it, or one of the ${n6} numbered works, to see the work with ${card.shared ? "the" : "your"} pose drawn over it.</p>`;
    return;
  }
  const w = works[k], sn = card.snaps.find(s => s.work && s.work.id === w.id), n = card.snaps.indexOf(sn), why = whyOf(w, sn);
  const has = why && why.figs.length;
  el.innerHTML = `<div class="work${poseShown ? "" : " off"}"><img class="big" src="${esc(thumb(w))}" alt="">${has ? `<canvas aria-hidden="true"></canvas>` : ""}</div>
    ${has ? `<label id="poseSwitch"><input type="checkbox" id="poseBox"${poseShown ? " checked" : ""}> Show ${card.shared ? "the" : "my"} pose on the work</label>` : ""}
    <div class="label">${LABEL(w, w.line)}</div>
    ${why && why.line ? `<p class="why">${esc(why.line)}</p>` : ""}
    ${w.credit ? `<p class="small">${esc(w.credit)}</p>` : ""}
    ${sn ? `<canvas class="wire" width="260" height="220" role="img" aria-label="The pose that matched it"></canvas><p class="small">Pose ${n + 1} of ${card.snaps.length}</p>` : ""}
    <p><a href="https://www.moma.org/collection/works/${w.id}" target="_blank" rel="noopener">See it at MoMA</a></p>`;
  if (sn) drawWire(el.querySelector(".wire").getContext("2d"), sn.people, { x: 4, y: 4, w: 252, h: 212 }, ["#111", "#244ec4"], 4);
  const over = el.querySelector(".work canvas");
  if (over) {
    over.width = why.w; over.height = why.h; drawDotted(over.getContext("2d"), why.figs, why.w, why.h);
    $("poseBox").addEventListener("change", e => { poseShown = e.target.checked; el.querySelector(".work").classList.toggle("off", !poseShown); });
  }
}
function zoomBack() {
  if (!card || !$("card").classList.contains("flipped")) return;
  card.back.toBlob(b => { if (!b) return; const im = $("zoomImg"); if (im.src) URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(b); $("zoom").showModal(); }, "image/png");
}
$("flipBtn").addEventListener("click", () => {
  const f = $("card").classList.toggle("flipped");
  if (card) card.back.tabIndex = f ? 0 : -1;                 // the back can only be reached while it is the side that shows
  $("shareMsg").textContent = f ? "Press the card to read it larger." : ""; sideName();
  $("flipBtn").textContent = f ? "Flip back to the poster" : "Flip the card"; $("flipBtn").setAttribute("aria-pressed", String(f));
  announce(f ? "The back of the card. Each pose beside the work it matched." : "The front of the card. Your poster.");
});
// what the save button saves is the side that is showing, and it says so
const sideName = () => { $("saveBtn").textContent = $("card").classList.contains("flipped") ? "Save the back" : "Save the front"; };
$("saveBtn").addEventListener("click", () => {
  const back = $("card").classList.contains("flipped"), cv = back ? card.back : card.canvas;
  cv.toBlob(b => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: `pose-modern-${String(card.serial).padStart(3, "0")}-${back ? "back" : "front"}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, "image/png");
});
$("printBtn").addEventListener("click", () => window.open(`postcard.html${LOCAL ? "?local=1" : ""}`, "gesture-card"));
$("againBtn").addEventListener("click", again);
$("projBtn").hidden = false;      // any copy of the page can feed a display window
$("projBtn").addEventListener("click", () => window.open("projector.html", "gesture-projector", "popup,width=1280,height=720"));
async function again() {
  card = null;
  try { history.replaceState(null, "", `${location.pathname}${location.search}`); } catch { /* stays as it was */ }
  if (wall.collage) { wall.collage = null; tell({ type: "clear" }); tell(wall.work || { type: "idle" }); }
  const eng = engine;
  if (!eng) return home();                                  // a shared card was open and nobody has started the camera yet
  clearLive(); slots();
  screen("live"); land("say");
  try { await eng.wake(); } catch (e) { console.error(e); if (engine === eng) home(); return; }      // the camera comes back on for another go
  if (engine === eng) eng.again();                          // unless they went back while it was opening
}
// Share. The phone's own share sheet where there is one, and a copied link everywhere else.
$("shareBtn").addEventListener("click", async () => {
  const url = linkTo(card), say = t => { $("shareMsg").textContent = t; announce(t); };
  try {
    if (navigator.share) { await navigator.share({ title: TITLE, text: `${TITLE}. A poster torn from ${card.snaps.length} works in MoMA's collection.`, url }); return; }
    await navigator.clipboard.writeText(url); say("Link copied. Anyone who opens it sees this card.");
  } catch (e) { if (e && e.name !== "AbortError") { say("Copy the address of this page to share the card."); } }
});
function home() { run++; if (engine) engine.stop(); engine = null; card = null; clearLive(); for (const b of [$("startBtn"), $("twoBtn"), $("oneBtn")]) b.disabled = !COL; $("whoNote").textContent = WHO_NOTE; if (COL) $("startBtn").textContent = START; screen("start"); land("startBtn"); }
$("backBtn").addEventListener("click", home);
$("whoBack").addEventListener("click", home);
$("goBtn").addEventListener("click", () => { if (engine) { engine.go(); hintNow = "Starting as soon as the camera sees you."; } });

// ---- start -----------------------------------------------------------------------------
const START = SIM ? "Start with two stand-ins" : "Start";
const collection = loadCollection().then(c => { COL = c; $("startBtn").disabled = false; $("startBtn").textContent = START; return c; })
  .catch(e => { $("startBtn").textContent = "The collection did not load. Reload the page"; throw e; });
const WHO_NOTE = $("whoNote").textContent;

// Every go at starting has a number. Going back, or starting again, makes a new one, and a start
// that finds it is no longer the newest gives up its camera and says nothing.
let run = 0;
async function start(solo = false) {
  const mine = ++run;
  const btns = [$("startBtn"), $("twoBtn"), $("oneBtn")], warm = t => { $("whoNote").textContent = t; if (SIM || Q.has("solo")) $("startBtn").textContent = t; };
  btns.forEach(b => { b.disabled = true; }); warm("Warming up. A few seconds.");
  if (engine) engine.stop();
  clearLive();
  const col = await collection;
  if (mine !== run) return;
  const mineOnly = f => (...a) => { if (engine === eng) f(...a); };      // an engine that has been put away is not listened to
  const eng = engine = new Engine({
    video, collection: col, solo, only: { people: "pose", abstract: "shape" }[pool()] || null, publicDomain: Q.get("pd") !== "0", local: LOCAL, sim: SIM,
    meaning: +(Q.get("meaning") ?? 0), model: Q.get("model") || "auto", backend: Q.get("backend"),
    on: Object.fromEntries(Object.entries({
      people: drawPeople,
      work: showWork,
      pose: m => { if (!wall.collage) tell({ type: "pose", ...m }); },
      phase: (name, info) => {
        hintNow = info.hint || "";
        if (name === "wait" && onScreen() === "result" && !card) screen("live");
        if (name === "rec") { document.body.dataset.rec = "1"; $("cam").classList.remove("touch"); $("bar").setAttribute("aria-label", "Ten seconds"); announce(`Ten seconds. ${COUNT[0].toUpperCase()}${COUNT.slice(1)} poses will be taken.`); }
        else if (name !== "made") { delete document.body.dataset.rec; frozen = false; $("cam").classList.remove("took"); }
        if (name === "wait") [...$("caught").children].forEach(li => { li.classList.remove("has", "new"); li.firstElementChild.replaceChildren(); });
      },
      // before the poses. The frame turns yellow and the bar fills while the two keep touching
      connect: (f, touching) => {
        if (touching !== touchNow) { touchNow = touching; $("cam").classList.toggle("touch", touching); }
        $("bar").firstElementChild.style.width = `${f * 100}%`; $("bar").setAttribute("aria-valuenow", Math.round(f * 100)); $("bar").setAttribute("aria-label", "Holding the touch");
      },
      // The ten seconds. A call for each pose, and when one is taken the camera picture gets a white frame, the
      // figures hold still and the work drops into the row underneath. Nothing flashes.
      beat: b => {
        const n = b.shot + 1;
        frozen = b.taken; $("cam").classList.toggle("took", b.taken);
        if (b.shot === 3 && !b.taken) for (const h of eng.hits.slice(0, 3)) new Image().src = eng.srcOf(h.work);
        $("say").textContent = b.taken ? (n < b.of ? "Got it." : `Got it. That is all ${COUNT}.`) : CALLS[eng.solo ? 1 : 2][b.shot];
        $("hint").textContent = `Pose ${n} of ${b.of}`;      // the words above are a live region, so a screen reader hears each call and each "Got it"
      },
      progress: f => {
        if (engine.phase === "rec" || f === 1 || f === 0) { $("bar").firstElementChild.style.width = `${f * 100}%`; $("bar").setAttribute("aria-valuenow", Math.round(f * 100)); }
        const now = performance.now(); if (now - toldAt > 150 || f === 0 || f === 1) { toldAt = now; tell({ type: "progress", f }); }
      },
      snap: (sn, i) => {
        const li = $("caught").children[i];
        [...$("caught").children].forEach(x => x.classList.remove("new"));
        if (li && sn.work) { li.classList.add("has", "new"); li.firstElementChild.replaceChildren(Object.assign(new Image(), { src: thumb(sn.work), alt: sn.work.title })); }
      },
      done: makeCard,
      left: () => { if (INSTALL) again(); },                 // at the installation the next pair should find it ready
      status: t => { $("say").textContent = t; },
    }).map(([k, f]) => [k, mineOnly(f)])),
  });
  try { await eng.start({ cam: Q.get("cam") || "" }); }
  catch (e) {
    if (mine !== run) return;                               // they went back while it was starting, so there is nothing to say
    console.error(e); eng.stop(); engine = null; btns.forEach(b => { b.disabled = false; });
    warm("The camera did not open. Allow it in the browser and try again, or watch two stand-ins."); if (SIM || Q.has("solo")) $("startBtn").textContent = "Try the camera again";
    return;
  }
  if (mine !== run) { eng.stop(); return; }
  btns.forEach(b => { b.disabled = false; }); $("whoNote").textContent = WHO_NOTE; $("startBtn").textContent = START;
  $("cam").classList.toggle("mirror", eng.mirrored);
  $("camBtn").hidden = SIM || eng.cams.length < 2; camName();
  $("goBtn").textContent = solo ? "Start without reaching" : "Start without touching";
  slots(); screen("live"); land("say");
}
// One button, then one question. The stand-ins and a choice made in the address skip the question.
$("startBtn").addEventListener("click", () => { if (SIM || Q.has("solo")) start(Q.has("solo")); else { screen("who"); $("whoQ").focus(); } });
$("twoBtn").addEventListener("click", () => start(false));
$("oneBtn").addEventListener("click", () => start(true));
// The button says which camera is in use, so it is plain whether the phone or the computer is looking
const camName = () => { if (engine) $("camBtn").textContent = `Switch camera (now ${engine.cameraName().replace(/\s*\([0-9a-f:]+\)\s*$/i, "")})`; };
$("camBtn").addEventListener("click", () => { $("camBtn").textContent = "Switching camera"; engine.nextCamera().then(() => $("cam").classList.toggle("mirror", engine.mirrored)).catch(() => {}).then(camName); });
$("demo").hidden = SIM;
// which build of the site this is, so anyone testing can tell they are on the latest (set by build/make_site.sh)
if (window.__v) $("ver").textContent = `Version of ${new Date(+window.__v * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`;
// A shared card. The link carries the works and poses, and the poster is torn again here.
const cardIn = hash => (hash.match(/^#c=([\w-]+)/) || [])[1];
const openCard = (text, example) => collection.then(async col => {
  try {
    const c = unpack(text, col);
    if (await showCard(c.snaps, c.serial, c.made, () => true, true, { people: c.people }) === false) throw new Error("no works");
    scrollTo(0, 0);
  } catch (e) { console.error(e); const p = Object.assign(document.createElement("p"), { id: "oops", textContent: "That link did not open a card. You can make your own." }); p.setAttribute("role", "alert"); $("lede").before(p); }
});
const sharedText = cardIn(location.hash);
if (sharedText) openCard(sharedText, Q.has("example"));
else if (Q.has("auto")) collection.then(() => start(Q.has("solo")));
