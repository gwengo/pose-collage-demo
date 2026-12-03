// Gesture. Two people in front of a camera pull works out of MoMA's collection.
//
// URL options
//   ?src=clip.mp4 or ?src=photo.jpg   use a file in place of the webcam (or drop a file on the page)
//   ?sim=1                            two synthetic stick figures run through apart, wave, reach, handshake, hug
//   ?solo=1                           one person test. A mirror twin across the middle of the frame stands in for the second person
//   ?sim=merge                        same, but one figure vanishes mid hug the way a real detector loses it
//   ?mode=pose | meaning | both       literal matching, Claude's tags, or side by side
//   ?collage=1                        ten snapshots of two people, then one collage of what they matched (needs collage/serve.py)
//   ?snaps=5&every=2                  how many snapshots and how far apart in seconds. The default is ten seconds in all
//   ?pd=1                             with collage, match only public domain works, so every piece can be cut
//   ?layout=spiral                    with collage, the rule for where pieces go. spiral (default), fill or diagonal. two_inks and two_figures follow the two people and not the works (needs collage/serve.py). Key L or the button cycles it
//   ?ground=martin                    with collage, what the pieces sit on. martin (default), plain, rothko, moon, or palette (the matched works pick the painting). Key K
//   ?cut=pd                           with collage, match everything but cut only public domain works. The rest stay whole
//   ?cam=iphone                       open the first camera with this word in its name (a phone used as a webcam)
//   ?local=1                          load artwork images from cache/img (offline demo on the build machine)
//   ?detector=yolo | mediapipe        pose model in the browser, default yolo
//   ?model=s | n                      YOLO size, default is s on WebGPU and n without it (full | lite for mediapipe)
//   ?backend=wasm                     force the CPU path to see how a machine without WebGPU would do
//   ?linger=7                         seconds before a held pose moves on to its next closest work, 0 to stay
//   ?shape=1                          how readily works with no people in them win by silhouette. 0 leaves them out, 2 favors them
//   ?onview=1  ?bones=1  ?debug=1     start with those toggles on
// Keys  G collage on and off, L next layout, K next background, R, Space or Escape clear the collage and start again, C make a postcard of this encounter (opens postcard.html), M mode, B bones, O on view only, S solo mirror twin, D debug, X never show this work again on this browser
//   ?exclude=80413,52937             never show these works (so a test still cannot match itself)
//   ?wp=3 ?wb=1                       matcher weights for between-people features and per-body pose
import {
  buildIndex, match, classifyGesture, bodyFrame, pairGeometry, mirrorPerson, MP_TO_COCO, SKELETON, KP_CONF, TUNE,
} from "./matcher.js?v=1796339953";
import { createDetector } from "./detect.js?v=1796339953";
import * as PIECE from "./piece.js?v=1796339953";

const Q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
// A hosted copy has no collage server and no image cache. It makes the collage in the
// browser (collage.js) and takes artwork from MoMA. Anything not on this machine is hosted.
const HOSTED = Q.has("hosted") || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const opt = {
  src: Q.get("src"),
  sim: Q.has("sim"),
  local: Q.has("local") && !HOSTED,
  detector: Q.get("detector") || "yolo",
  model: Q.get("model") || (Q.get("detector") === "mediapipe" ? "full" : "auto"),
  linger: Q.has("linger") ? +Q.get("linger") : 7,
  mode: Q.get("mode") || "pose",
};
if (Q.has("wp")) TUNE.pairWeight = +Q.get("wp");
if (Q.has("wb")) TUNE.bodyWeight = +Q.get("wb");
if (Q.has("miss")) TUNE.missPenalty = +Q.get("miss");
if (Q.has("shape")) { TUNE.shape = Q.get("shape") !== "0"; if (+Q.get("shape") > 0) TUNE.shapeScale = 0.5 / +Q.get("shape"); }

const state = {
  index: null, tags: null, byKind: {},
  onViewOnly: Q.has("onview"), solo: Q.has("solo"),
  spent: new Map(),                                            // works that went into earlier collages in this sitting
  only: Q.get("works") === "objects" ? "shape" : null,          // "shape" matches only works with no people in them
  smooth: [], merge: null, log: [], lastEncounter: [], lastRead: null, lastSeen: 0, lastCount: 0,
  gestureVotes: [], gesture: "alone",
  lit: { cur: null, since: 0, cand: null, candSince: 0 },
  recent: new Map(), recentSeries: new Map(),
  assoc: { kind: null, i: 0, since: 0, order: {} },
  lastMatch: 0, hits: [], fps: 0, mirrored: false,
  collage: { on: Q.has("collage") || (HOSTED && Q.get("collage") !== "0"), phase: "wait", snaps: [], ready: 0, next: 0, seen: 0, payload: null, hint: null, mode: Q.get("cmode") || "interweave",
    layout: Q.get("layout") || "torn", ground: Q.get("ground") || "martin" },
  pd: null,
};
if (Q.has("bones")) document.body.classList.add("bones");
$("debug").hidden = !Q.has("debug");

const MODES = ["pose", "meaning", "both"];
const MODE_LABEL = { pose: "by pose", meaning: "by meaning", both: "pose and meaning" };
const KIND_FOR = { apart: "distance", reaching: "reach", handshake: "join", together: "join", hug: "enfold", wave: "signal" };

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---- the other windows ---------------------------------------------------------
// projector.html shows only the art, and postcard.html can sit open as a results page.
// Neither has a camera. This window tells them what is happening, over a channel that
// links pages of the same site in the same browser.
const bus = "BroadcastChannel" in window ? new BroadcastChannel("gesture") : null;
const wall = { work: null, collage: null };               // what the projector should be showing now
function tell(msg) { try { if (bus) bus.postMessage(msg); } catch { /* a closed window is not a problem */ } }
if (bus) bus.onmessage = e => {
  if ((e.data || {}).type !== "hello") return;            // a projector window just opened. Catch it up
  if (wall.collage) tell(wall.collage); else if (wall.work) tell(wall.work); else tell({ type: "idle" });
};
function tellWork(w) {
  wall.work = { type: "work", src: opt.local ? `cache/img/${w.id}.jpg` : w.img, fallback: w.img,
    work: { id: w.id, title: w.title, artist: w.artist, date: w.date, line: (said(w.id) || [])[0] } };
  if (!wall.collage) tell(wall.work);
}
// The visitors' own skeletons moved onto the bodies in the work on the wall, in the work's
// pixels, so the projector can draw them there. Each person takes the place and size of one
// figure and keeps their own pose. For a work with no people the pair is fitted into the object.
function landed(people, hit) {
  const w = hit.work, flip = hit.mirrored ? -1 : 1, src = hit.mirrored ? [...people].reverse() : people, out = [];
  const move = (p, cx, cy, tx, ty, k) => {
    const q = new Array(51);
    for (let j = 0; j < 17; j++) { q[j * 3] = Math.round(tx + (p[j * 3] - cx) * k * flip); q[j * 3 + 1] = Math.round(ty + (p[j * 3 + 1] - cy) * k); q[j * 3 + 2] = +p[j * 3 + 2].toFixed(2); }
    return q;
  };
  if (hit.shape === undefined) {
    const targets = [...hit.figs].map(bodyFrame).filter(Boolean).sort((a, b) => a.cx - b.cx);
    src.forEach((p, i) => {
      const v = bodyFrame(p), t = targets[Math.min(i, targets.length - 1)];
      if (v && t) out.push(move(p, v.cx, v.cy, t.cx, t.cy, t.s / v.s));
    });
  } else if (w.box) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of src) for (let j = 0; j < 17; j++) if (p[j * 3 + 2] >= KP_CONF) { x0 = Math.min(x0, p[j * 3]); x1 = Math.max(x1, p[j * 3]); y0 = Math.min(y0, p[j * 3 + 1]); y1 = Math.max(y1, p[j * 3 + 1]); }
    if (x1 > x0 && y1 > y0) {
      const bx = w.box[0] * w.w, by = w.box[1] * w.h, bw = (w.box[2] - w.box[0]) * w.w, bh = (w.box[3] - w.box[1]) * w.h;
      const k = Math.min(bw / (x1 - x0), bh / (y1 - y0));
      for (const p of src) out.push(move(p, (x0 + x1) / 2, (y0 + y1) / 2, bx + bw / 2, by + bh / 2, k));
    }
  }
  return out;
}
function tellPose(people) {
  const hit = state.lit.cur;
  if (!bus || !hit || wall.collage || !people.length) return;
  tell({ type: "pose", id: hit.work.id, w: hit.work.w, h: hit.work.h, figs: landed(people, hit) });
}
function tellCollage(got, snaps) {
  const C = state.collage;
  if (got.canvas) got.canvas.toBlob(b => { if (b && C.payload === snaps) { wall.collage = { type: "collage", blob: b }; tell(wall.collage); } }, "image/jpeg", 0.9);
  else { wall.collage = { type: "collage", url: got.url }; tell(wall.collage); }
}

// ---- a framed work on the wall ----------------------------------------------

class Frame {
  constructor(parent) {
    this.el = document.createElement("div");
    this.el.className = "frame empty";
    this.el.innerHTML = `<div class="how"></div><div class="art"><img alt=""><img alt=""><canvas></canvas></div><div class="label"></div>`;
    parent.appendChild(this.el);
    this.how = this.el.querySelector(".how");
    this.imgs = [...this.el.querySelectorAll("img")];
    this.canvas = this.el.querySelector("canvas");
    this.label = this.el.querySelector(".label");
    this.active = 0; this.token = 0; this.id = null; this.pendingId = null; this.item = null;
    this.cache = new Map();
    new ResizeObserver(() => this.drawBones()).observe(this.el);
  }
  url(work) { return opt.local ? `cache/img/${work.id}.jpg` : work.img; }
  // start loading, resolve true when the image can be shown
  preload(work) {
    if (!this.cache.has(work.id)) {
      const im = new Image();
      const p = new Promise(res => {
        im.onload = () => res(im);
        im.onerror = () => {
          if (opt.local && !im.dataset.retried) { im.dataset.retried = 1; im.src = work.img; } else res(null);
        };
      });
      im.src = this.url(work);
      this.cache.set(work.id, p);
      if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(work.id);
  }
  async show(item) {
    if (item.work.id === this.id || item.work.id === this.pendingId) { this.item = item.work.id === this.id ? item : this.item; return; }
    const token = ++this.token;
    this.pendingId = item.work.id;
    const im = await this.preload(item.work);
    if (token !== this.token) return;
    this.pendingId = null;
    if (!im) return;
    const next = this.imgs[1 - this.active], prev = this.imgs[this.active];
    next.src = im.src;
    next.alt = `${item.work.title}, ${item.work.artist}`;
    next.classList.add("on"); prev.classList.remove("on");
    this.active = 1 - this.active;
    this.id = item.work.id; this.item = item;
    this.el.classList.remove("empty");
    this.setLabel(item);
    this.drawBones();
  }
  setLabel({ work, read }) {
    const w = work;
    this.label.innerHTML =
      `<div><span class="artist">${esc(w.artist || "Unknown")}</span></div>` +
      `<div><span class="title">${esc(w.title)}</span>${w.date ? ", " + esc(w.date) : ""}</div>` +
      `<div class="medium">${esc(w.medium)}</div>` +
      `<div class="credit">${esc(w.credit)}</div>` +
      (read ? `<div class="read"><i>Claude reads this as</i> ${esc(read)}</div>` : "") +
      `<div><a href="${esc(w.url)}" target="_blank" rel="noopener">moma.org/collection/works/${w.id}</a>` +
      (w.onView ? `<span class="onview">On view now</span>` : "") + `</div>`;
  }
  clear() {
    this.token++; this.id = null; this.pendingId = null; this.item = null;
    this.imgs.forEach(i => i.classList.remove("on"));
    this.el.classList.add("empty");
  }
  // the matched figures drawn over the work, only while bones are toggled on
  drawBones() {
    const it = this.item, c = this.canvas, box = this.el.querySelector(".art");
    if (!it || !it.figs) { c.width = c.height = 0; return; }
    const w = it.work.w, h = it.work.h, s = Math.min(box.clientWidth / w, box.clientHeight / h);
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const ctx = c.getContext("2d");
    it.figs.forEach((f, i) => drawSkeleton(ctx, f, s, i ? "#e4002b" : "#ffb000", 3));
  }
}

function drawSkeleton(ctx, p, s, color, width, flipW = 0) {
  const x = i => flipW ? (flipW - p[i * 3]) * s : p[i * 3] * s, y = i => p[i * 3 + 1] * s;
  ctx.lineWidth = width; ctx.lineCap = "round"; ctx.strokeStyle = color; ctx.fillStyle = color;
  for (const [a, b] of SKELETON) {
    if (p[a * 3 + 2] < KP_CONF || p[b * 3 + 2] < KP_CONF) continue;
    ctx.beginPath(); ctx.moveTo(x(a), y(a)); ctx.lineTo(x(b), y(b)); ctx.stroke();
  }
  for (const i of [0, 9, 10]) {
    if (p[i * 3 + 2] < KP_CONF) continue;
    ctx.beginPath(); ctx.arc(x(i), y(i), width * 1.6, 0, 7); ctx.fill();
  }
}

const stage = $("stage");
const litFrame = new Frame(stage), assocFrame = new Frame(stage);

function applyMode() {
  $("modeLabel").textContent = MODE_LABEL[opt.mode];
  litFrame.el.hidden = opt.mode === "meaning";
  assocFrame.el.hidden = opt.mode === "pose";
  litFrame.how.textContent = opt.mode === "both" ? "Matched by pose" : "";
  assocFrame.how.textContent = state.tags ? (opt.mode === "both" ? "Matched by meaning, tagged by Claude" : "")
    : "No tags yet. Run build/tag_connections.py";
  $("viewLabel").textContent = state.onViewOnly ? "on view only" : "whole collection";
  $("soloLabel").textContent = state.solo ? "solo, mirror twin on" : "solo test";
}

// ---- input ------------------------------------------------------------------

const video = $("video"), cam = $("cam"), camCtx = cam.getContext("2d");
let source = null;      // element handed to the pose model
let detector = null;

// Testing hook. Runs the browser pose model over indexed works as stills and
// reports how many figures it finds next to how many the offline index has,
// and where the work ranks when its own image is the query.
async function audit(limit = 50, minFigs = 2) {
  const rows = [];
  for (const w of state.index.works.filter(w => w.figs.length >= minFigs).slice(0, limit)) {
    const im = new Image(); im.src = `cache/img/${w.id}.jpg`;
    try { await im.decode(); } catch { continue; }
    const people = (await detector.detect(im, im.naturalWidth, im.naturalHeight)).filter(p => bodyFrame(p));
    let rank = -1;
    if (people.length >= 2) {
      const two = people.map(p => ({ p, f: bodyFrame(p) })).sort((a, b) => b.f.s - a.f.s).slice(0, 2).map(o => o.p);
      rank = match(state.index, two, 50).hits.findIndex(h => h.work.id === w.id);
    }
    rows.push({ id: w.id, cls: w.cls, index: w.figs.length, browser: people.length, rank });
  }
  return rows;
}

function useFile(url, name = url) {
  const isImage = /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(name);
  state.mirrored = false;
  if (video.srcObject) { video.srcObject.getTracks().forEach(t => t.stop()); video.srcObject = null; }
  if (isImage) {
    const im = new Image();
    im.onload = () => { source = im; };
    im.onerror = () => setStatus(`Could not load ${name}`);
    im.src = url;
  } else {
    video.src = url; video.loop = true; video.muted = true;
    video.play().catch(() => setStatus("Click the page to start the video"));
    source = video;
  }
}

// Which camera. A browser's first choice is usually the laptop's own, so the button under
// the picture steps through every camera the computer has. A phone used as a webcam is one
// of them. ?cam=iphone opens the first camera with that word in its name, and the last
// camera chosen with the button is remembered.
let cams = [], camId = null;
// the button is made here if the page did not come with one, so an old copy of the page still gets it
const camBtn = $("camBtn") || $("hint").insertAdjacentElement("beforebegin", Object.assign(document.createElement("button"), { id: "camBtn", type: "button", hidden: true }));
async function listCameras() {
  cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
  const name = (cams.find(d => d.deviceId === camId) || {}).label || "this one";
  camBtn.hidden = source !== video;
  camBtn.textContent = cams.length > 1 ? `Camera. ${name}. Click for the next of ${cams.length}`
    : `Camera. ${name}. No other camera found, click to look again`;
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener("devicechange", () => { if (source === video) listCameras().catch(() => {}); });
async function openCamera(deviceId) {
  const size = { width: { ideal: 1280 }, height: { ideal: 720 } };
  const stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...size, deviceId: { exact: deviceId } } : { ...size, facingMode: "user" }, audio: false });
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  video.srcObject = stream; state.mirrored = true;
  await video.play();
  source = video;
  const track = stream.getVideoTracks()[0];
  camId = track.getSettings().deviceId || deviceId;
  await listCameras();
  state.smooth = []; state.merge = null;
}
camBtn.addEventListener("click", async e => {
  e.currentTarget.blur();
  await listCameras().catch(() => {});                   // a phone plugged in after the page loaded shows up now
  if (cams.length < 2) return;
  const next = cams[(cams.findIndex(d => d.deviceId === camId) + 1) % cams.length];
  try { await openCamera(next.deviceId); localStorage.setItem("gesture.cam", next.label); }
  catch { setStatus(`Could not open ${next.label || "that camera"}.`); }
});

async function setupInput() {
  if (opt.sim) return;
  if (opt.src) return useFile(opt.src);
  try {
    await openCamera(null);
    const want = (Q.get("cam") || "").toLowerCase(), saved = localStorage.getItem("gesture.cam");
    const pick = want ? cams.find(d => d.label.toLowerCase().includes(want)) : cams.find(d => d.label && d.label === saved);
    if (pick && pick.deviceId !== camId) await openCamera(pick.deviceId).catch(() => {});
  } catch (e) {
    $("hint").textContent = "No camera. Drop a video or photo on this page, or add ?sim=1 to the address.";
  }
}

addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("dragging"); });
addEventListener("dragleave", () => document.body.classList.remove("dragging"));
addEventListener("drop", e => {
  e.preventDefault(); document.body.classList.remove("dragging");
  const f = e.dataTransfer.files[0];
  if (!f) return;
  opt.sim = false; useFile(URL.createObjectURL(f), f.name);
  if (!detector) createDetector(opt.detector, { model: opt.model, backend: Q.get("backend") }).then(d => { detector = d; pump(); });
});
addEventListener("click", () => { if (source === video && video.paused) video.play(); });

function sourceSize() {
  if (!source) return [0, 0];
  return source === video ? [video.videoWidth, video.videoHeight] : [source.naturalWidth, source.naturalHeight];
}

// Detection runs on its own loop so a slow model never blocks drawing.
let latest = null, latestFor = null, lastVideoTime = -1, detMs = 0;
async function pump() {
  for (;;) {
    await new Promise(r => requestAnimationFrame(r));
    const [W, H] = sourceSize();
    if (!detector || !W || opt.sim) continue;
    if (source === video) {
      if (video.readyState < 2 || video.currentTime === lastVideoTime) continue;
      lastVideoTime = video.currentTime;
    } else if (latestFor === source) continue;     // a still only needs one pass
    const t0 = performance.now(), src = source;
    try { latest = await detector.detect(src, W, H); latestFor = src; }
    catch (e) { setStatus(`Pose detection failed. ${e.message || e}`); await new Promise(r => setTimeout(r, 1500)); }
    detMs += 0.2 * (performance.now() - t0 - detMs);
  }
}

// ---- synthetic test figures ---------------------------------------------------

const SIM_W = 1280, SIM_H = 720;
const SIM_KEYS = [
  // t, gap, inner upper, inner fore, outer upper, outer fore, wave amount
  [0, 6.5, 8, 5, 8, 5, 0],
  [4, 6.5, 8, 5, 8, 5, 0],
  [5, 6.2, 8, 5, 150, 180, 1],
  [8, 6.2, 8, 5, 150, 180, 1],
  [9, 4.2, 60, 75, 8, 5, 0],
  [11, 3.6, 82, 88, 8, 5, 0],
  [12.5, 2.56, 40, 85, 8, 5, 0],
  [16, 2.56, 40, 85, 8, 5, 0],
  [17.5, 0.75, 55, 110, -25, -80, 0],
  [22, 0.75, 55, 110, -25, -80, 0],
  [24, 3.5, 30, 30, 8, 5, 0],
  [26, 6.5, 8, 5, 8, 5, 0],
];
function simPose(tSec) {
  const t = tSec % 26;
  let i = 0; while (i + 1 < SIM_KEYS.length && SIM_KEYS[i + 1][0] <= t) i++;
  const a = SIM_KEYS[i], b = SIM_KEYS[Math.min(i + 1, SIM_KEYS.length - 1)];
  let f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0; f = f * f * (3 - 2 * f);
  const k = a.map((v, j) => v + (b[j] - v) * f);
  const u = 95, gap = k[1] * u, mid = SIM_W / 2, ground = SIM_H - 40;
  const wob = Math.sin(tSec * 7) * 22 * k[6];
  if (Q.get("sim") === "merge" && t > 18.5 && t < 21.5) return [simPerson(mid - gap / 2, ground, u, 1, k[2], k[3], k[4], k[5])];
  return [simPerson(mid - gap / 2, ground, u, 1, k[2], k[3], k[4], k[5] + wob),
    simPerson(mid + gap / 2, ground, u, -1, k[2], k[3], k[4], k[5] - wob)];
}
function simPerson(cx, ground, u, side, inU, inF, outU, outF) {
  const p = new Float32Array(51), set = (i, x, y) => { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = 0.95; };
  const hipY = ground - 1.7 * u, shY = hipY - u, rad = d => d * Math.PI / 180;
  set(0, cx, shY - 0.42 * u);
  set(1, cx + 0.07 * u, shY - 0.48 * u); set(2, cx - 0.07 * u, shY - 0.48 * u);
  set(3, cx + 0.15 * u, shY - 0.44 * u); set(4, cx - 0.15 * u, shY - 0.44 * u);
  // facing the camera, so the subject's left is on the right of the image
  const arm = (sh, el, wr, x0, dir, up, fore) => {
    const ex = x0 + dir * Math.sin(rad(up)) * 0.58 * u, ey = shY + Math.cos(rad(up)) * 0.58 * u;
    set(sh, x0, shY); set(el, ex, ey);
    set(wr, ex + dir * Math.sin(rad(fore)) * 0.52 * u, ey + Math.cos(rad(fore)) * 0.52 * u);
  };
  const L = side > 0 ? [inU, inF] : [outU, outF], R = side > 0 ? [outU, outF] : [inU, inF];
  arm(5, 7, 9, cx + 0.4 * u, side > 0 ? side : -side, L[0], L[1]);
  arm(6, 8, 10, cx - 0.4 * u, side > 0 ? -side : side, R[0], R[1]);
  set(11, cx + 0.25 * u, hipY); set(12, cx - 0.25 * u, hipY);
  set(13, cx + 0.27 * u, hipY + 0.85 * u); set(14, cx - 0.27 * u, hipY + 0.85 * u);
  set(15, cx + 0.28 * u, hipY + 1.7 * u); set(16, cx - 0.28 * u, hipY + 1.7 * u);
  return p;
}

// ---- per frame ----------------------------------------------------------------

function smoothPeople(raw) {
  // The two largest bodies are the visitors. Anyone much smaller than the largest is
  // dropped, so a figure in artwork projected on the wall behind them is not taken for a person.
  const seen = raw.map(p => ({ p, f: bodyFrame(p) })).filter(o => o.f).sort((a, b) => b.f.s - a.f.s);
  const people = seen.filter(o => o.f.s >= 0.55 * seen[0].f.s).slice(0, 2).sort((a, b) => a.f.cx - b.f.cx).map(o => o.p);
  if (people.length !== state.smooth.length) { state.smooth = people.map(p => p.slice()); return state.smooth; }
  const A = 0.45;
  people.forEach((p, i) => {
    const s = state.smooth[i];
    for (let j = 0; j < 51; j++) s[j] += A * (p[j] - s[j]);
  });
  return state.smooth;
}

// Two people in a hug often read as one body. When a close pair turns into a
// single detection in the same spot, keep matching on the pair as last seen.
const MERGE_DIST = 1.7, MERGE_MAX_MS = 20000;
function holdMerged(people, now) {
  const M = state.merge;
  if (people.length === 2) {
    const g = pairGeometry(people[0], people[1]);
    state.merge = g ? { people: people.map(p => p.slice()), g, lostAt: 0 } : null;
    return { people, merged: false };
  }
  if (people.length === 1 && M && M.g.dist < MERGE_DIST) {
    if (!M.lostAt) M.lostAt = now;
    const f = bodyFrame(people[0]), a = bodyFrame(M.people[0]), b = bodyFrame(M.people[1]);
    const near = f && Math.abs(f.cx - (a.cx + b.cx) / 2) < 2 * M.g.S;
    if (near && now - M.lostAt < MERGE_MAX_MS) return { people: M.people, merged: true };
  }
  if (people.length !== 1) state.merge = null;
  return { people, merged: false };
}

// Solo test. Keep the biggest body and add its reflection across the middle of the
// frame, so one person can walk toward the center line and meet themselves.
function addMirrorTwin(raw, W) {
  const me = raw.map(p => ({ p, f: bodyFrame(p) })).filter(o => o.f).sort((a, b) => b.f.s - a.f.s)[0];
  if (!me) return [];
  const twin = mirrorPerson(me.p);              // x becomes -x, left and right swap
  for (let i = 0; i < 17; i++) twin[i * 3] += W;
  return [me.p, twin];
}

function drawCam(people) {
  const [W, H] = opt.sim ? [SIM_W, SIM_H] : sourceSize();
  if (!W) return;
  const cw = 640, ch = Math.round(640 * H / W);
  if (cam.width !== cw || cam.height !== ch) { cam.width = cw; cam.height = ch; }
  const s = cw / W;
  camCtx.fillStyle = "#1a1a1a"; camCtx.fillRect(0, 0, cw, ch);
  if (!opt.sim && source) {
    camCtx.save();
    if (state.mirrored) { camCtx.translate(cw, 0); camCtx.scale(-1, 1); }
    camCtx.drawImage(source, 0, 0, cw, ch);
    camCtx.restore();
  }
  if (state.solo) {
    // dark under light so the mirror line shows on any background
    for (const [color, off] of [["rgba(0,0,0,.6)", 0], ["rgba(255,255,255,.9)", 8]]) {
      camCtx.strokeStyle = color; camCtx.lineWidth = 2; camCtx.setLineDash([8, 8]); camCtx.lineDashOffset = off;
      camCtx.beginPath(); camCtx.moveTo(cw / 2, 0); camCtx.lineTo(cw / 2, ch); camCtx.stroke();
    }
    camCtx.setLineDash([]); camCtx.lineDashOffset = 0;
  }
  people.forEach((p, i) => drawSkeleton(camCtx, p, s, i ? "#e4002b" : "#ffb000", 4, state.mirrored ? W : 0));
}

function vote(g) {
  const v = state.gestureVotes; v.push(g); if (v.length > 9) v.shift();
  const n = {}; let best = g, bn = 0;
  for (const x of v) { n[x] = (n[x] || 0) + 1; if (n[x] > bn) { bn = n[x]; best = x; } }
  if (bn >= 5 && best !== state.gesture) {
    state.gesture = best; state.gestureSince = performance.now();
    const last = state.log[state.log.length - 1];
    if (last && Date.now() - last.t < 700) last.gesture = best;
  }
  return state.gesture;
}

// X hides the work on the wall for good on this browser. The IDs show in the debug
// panel so they can be pasted into build/blocklist.txt
const BLOCKED = (() => { try { return JSON.parse(localStorage.getItem("gesture.blocked") || "[]"); } catch { return []; } })();
const EXCLUDE = new Set([...(Q.get("exclude") || "").split(",").filter(Boolean).map(Number), ...BLOCKED]);
function blockCurrent() {
  const w = litFrame.item && litFrame.item.work;
  if (!w) return;
  EXCLUDE.add(w.id); BLOCKED.push(w.id);
  try { localStorage.setItem("gesture.blocked", JSON.stringify(BLOCKED)); } catch {}
  state.lit.cur = null;
}
const said = id => (state.claude && state.claude.works[id]) || null;          // [line, connection, people, unfit]
const unfit = w => { const s = said(w.id); return !!s && s[3] > 0; };
const filterFn = (onView = state.onViewOnly) => !onView && !EXCLUDE.size && !state.collage.on && !state.claude ? null
  : w => (!onView || w.onView) && !EXCLUDE.has(w.id) && (!state.collage.on || !SCREEN.test(w.title)) && (!pdOnly() || state.pd.has(w.id)) && !unfit(w);
// Which of Claude's kinds of connection suit what the two people are doing. The first list fits,
// the second is near enough. A work Claude read as something else costs a little, so of the works
// that stand the right way, the ones that mean the right thing come up first.
const SUITS = {
  hug: [["embracing"], ["holding", "touching"]], handshake: [["holding", "touching"], ["reaching", "facing"]],
  together: [["side_by_side", "touching"], ["holding", "crowd"]], reaching: [["reaching", "facing"], ["touching", "holding"]],
  wave: [["reaching", "facing"], ["apart"]], apart: [["apart", "facing"], ["side_by_side"]], alone: [["alone"], ["apart"]],
};
const MEANING = +(Q.get("meaning") ?? 0);                                       // off. Works are matched by pose alone. ?meaning=0.08 tries it
const meaning = people => {
  if (!state.claude || !MEANING) return () => 0;
  const suits = SUITS[classifyGesture(people)], names = state.claude.connections, ix = state.index;
  return wi => { const s = said(ix.works[wi].id); if (!s) return MEANING / 2; const c = names[s[1]]; return suits[0].includes(c) ? 0 : suits[1].includes(c) ? MEANING / 2 : MEANING; };
};
// Works shown a moment ago cost a little, and so do other works from the same
// series, so the wall keeps moving through the collection.
const recentPenalty = now => wi => {
  const C = state.collage;
  if (C.phase === "rec" && C.taken.has(wi)) return 0.6;      // already caught for this collage, so the wall moves on to a new work
  if (state.lit.cur && state.lit.cur.wi === wi) return 0;
  if (state.spent.has(wi)) return 0.15;                       // in an earlier collage today. Later visitors get other works
  const t = state.recent.get(wi), ts = state.recentSeries.get(state.index.works[wi].series);
  return (t === undefined ? 0 : 0.06 * Math.exp(-(now - t) / 20000)) +
    (ts === undefined ? 0 : 0.1 * Math.exp(-(now - ts) / 30000));
};

// ---- contact card -------------------------------------------------------------
// Every work that goes up during one encounter is logged, so the encounter can be
// laid out afterwards as a postcard (postcard.html). card.html is the older QSL style wireframe
// and reads the same record.
function logContact(hit, people) {
  const g = people.length === 2 ? pairGeometry(people[0], people[1]) : null;
  const w = hit.work;
  state.log.push({
    t: Date.now(), gesture: state.gesture, people: people.length, d: +hit.d.toFixed(3), dist: g ? +g.dist.toFixed(2) : null,
    figs: people.map(p => Array.from(p, v => Math.round(v * 10) / 10)),
    work: { id: w.id, title: w.title, artist: w.artist, date: w.date, medium: w.medium, credit: w.credit, cls: w.cls, img: w.img, w: w.w, h: w.h, box: w.box || null, onView: w.onView },
  });
  if (state.log.length > 40) state.log.shift();
}
function endEncounter() {
  if (state.log.length) state.lastEncounter = state.log;
  state.log = []; state.lastRead = null;
}
// ---- collage --------------------------------------------------------------------
// One encounter. When two people are in view the app takes a snapshot every half second,
// ten in all. Each snapshot keeps the pose and the closest work not already taken. Then
// collage/serve.py assembles those works into one still picture, which stays on the wall
// until the two step away.
const SHOWN = "Your connection. Try the layout and background buttons, or make the postcard. Step away to clear.";
const collageEl = $("collage"), collageImg = collageEl.querySelector("img"), collageCanvas = collageEl.querySelector("canvas"), pickedEl = $("picked");
const SNAPS = +Q.get("snaps") || PIECE.SNAPS, EVERY = Q.has("every") ? +Q.get("every") * 1000 : PIECE.EVERY;      // five snapshots, two seconds apart. Ten seconds, as the rule says
// A few titles are kept off a souvenir. ?pd=1 matches only works old enough to be cut up (data/pd.json).
// Without it the whole collection is matched and every matched work is cut. ?cut=pd matches everything but cuts only the public domain works.
const SCREEN = /\b(defective|crippled?|insane|idiots?|lynch\w*|slaves?|corpses?|execution|hanged|morgue|wounded|dead|death)\b/i;
const pdOnly = () => state.collage.on && state.pd && Q.get("pd") !== "0";      // a collage is torn only from public domain works. ?pd=0 lifts that
function collagePose(people) {
  // what the visitors see is a mirror, so the collage is built from the mirrored pose
  const W = opt.sim ? SIM_W : sourceSize()[0];
  return people.map(p => Array.from(p, (v, i) => Math.round((state.mirrored && i % 3 === 0 ? W - v : v) * 10) / 10));
}
// Torn posters, the piece itself, is always made by collage.js, here and on the web alike,
// so there is one copy of that rule. The other layouts on this machine still come from collage/serve.py.
const inBrowser = () => HOSTED || state.collage.layout === "torn";
async function askCollage(snaps, full = false) {
  if (inBrowser()) {
    const { renderCollage } = await import("./collage.js?v=1796339953");
    const C = state.collage, rules = { layout: C.layout, ground: C.ground, cutall: Q.get("cut") !== "pd", local: opt.local };
    const out = await renderCollage(snaps, { ...rules, pd: state.pd });
    if (!out) throw new Error("none of the artwork loaded");
    return { canvas: out.canvas, credits: out.credits, rules };
  }
  const r = await fetch("collage", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snaps, mode: state.collage.mode, cutall: Q.get("cut") !== "pd", ground: state.collage.ground, layout: state.collage.layout, full }) });
  if (!r.ok) throw new Error(`collage server said ${r.status}`);
  return r.json();
}
// Put a finished collage on the wall. The server hands back a picture, the browser version a canvas.
function showCollage(got) {
  return new Promise(done => {
    if (got.canvas) {
      collageCanvas.getContext("2d").drawImage(got.canvas, 0, 0);
      collageCanvas.hidden = false; collageImg.hidden = true; done();
    } else {
      const im = new Image();
      im.onload = () => { collageImg.src = im.src; collageImg.hidden = false; collageCanvas.hidden = true; done(); };
      im.src = got.url;
    }
  });
}
function resetCollage(hint = null) {
  const C = state.collage;
  C.phase = "wait"; C.snaps = []; C.ready = 0; C.payload = null; C.hint = hint; C.taken = new Set();
  collageEl.hidden = true; collageEl.classList.remove("has"); pickedEl.replaceChildren();
  pickedEl.hidden = !C.on;
  if (wall.collage) { wall.collage = null; tell({ type: "clear" }); if (wall.work) tell(wall.work); else tell({ type: "idle" }); }
  else tell({ type: "progress", f: 0 });
  $("clear").hidden = !C.on; $("clear").disabled = true;
  $("cardBtn").disabled = true;
}
// the button, and Space, Escape or R, wipe the encounter. If two people are still there a new one begins
$("clear").addEventListener("click", e => { resetCollage(); e.currentTarget.blur(); });
function updateCollage(people, now) {
  const C = state.collage;
  if (!C.on) return;
  const both = people.length === 2;
  if (C.phase === "show") {
    if (people.length) C.seen = now; else if (now - C.seen > 3000) resetCollage();
    return;
  }
  if (C.phase === "make") return;
  if (!both) {
    C.ready = 0;
    if (C.phase === "rec" && now - C.seen > 1200) resetCollage("Lost one of you. Step back in to start again.");
    return;
  }
  C.seen = now;
  if (C.phase === "wait") {
    if (!C.ready) C.ready = now;
    C.hint = "Hold on.";
    if (now - C.ready > 700 && state.hits.length) { C.phase = "rec"; C.snaps = []; C.taken = new Set(); C.t0 = now; C.next = now + EVERY; pickedEl.replaceChildren(); $("clear").disabled = false; }
    return;
  }
  C.hint = `Connect. ${Math.max(1, Math.ceil((C.t0 + SNAPS * EVERY - now) / 1000))}`;
  if (now - (C.told || 0) > 150) { C.told = now; tell({ type: "progress", f: (now - C.t0) / (SNAPS * EVERY) }); }
  if (now < C.next) return;
  C.next = Math.max(C.next + EVERY, now + EVERY / 2);
  const used = new Set(C.snaps.map(sn => sn.work && sn.work.id));
  // the work on the wall right now is the one that is caught, so what people saw is what they get
  const cur = opt.mode !== "meaning" ? state.lit.cur : null;
  const hit = (cur && !used.has(cur.work.id) ? cur : null) || state.hits.find(h => !used.has(h.work.id)) || state.hits[0];
  const w = hit && hit.work;
  if (hit) C.taken.add(hit.wi);
  C.snaps.push({ t: Math.round(now - C.t0), people: collagePose(people), work: w ? { id: w.id, title: w.title, artist: w.artist, date: w.date, credit: w.credit, img: w.img, line: (said(w.id) || [])[0] || undefined } : null });
  if (w) {
    const im = new Image(); im.alt = w.title; im.src = opt.local ? `cache/img/${w.id}.jpg` : w.img;
    pickedEl.append(im);
  }
  if (C.snaps.length < SNAPS) return;
  for (const wi of C.taken) state.spent.set(wi, 1);
  while (state.spent.size > 400) state.spent.delete(state.spent.keys().next().value);
  C.hint = "Assembling.";
  C.phase = "make";
  const snaps = C.snaps;
  askCollage(snaps).then(async got => {
    if (!got.url && !got.canvas) throw new Error(got.error || "nothing came back");
    if (state.collage.snaps !== snaps) return;          // they left while it was being made
    await showCollage(got);
    if (state.collage.snaps !== snaps) return;
    collageEl.hidden = false; collageEl.classList.add("has");
    C.phase = "show"; C.payload = snaps; C.credits = got.credits; C.seen = performance.now();
    C.hint = SHOWN;
    showRules();
    tellCollage(got, snaps);                              // the projector gets the finished collage
    makeCard(false);                                      // and the card is made at once, so a results page can show it
  }).catch(e => resetCollage(`No collage. ${e.message || e}.${HOSTED ? "" : " Is collage/serve.py running?"}`));
}
// The two rules that can be swapped while a collage is up. The same ten works are laid out again.
// The last two layouts are made from the people and not from the works, and only the server can draw them.
const LAYOUT_NAMES = { torn: "torn posters", ...(HOSTED ? {} : { montage: "photomontage", montage_bodies: "photomontage on your two bodies" }),      // torn posters is the piece. The rest are kept to compare
  spiral: "golden spiral", fill: "fill the page", diagonal: "diagonal", ...(HOSTED ? {} : { two_inks: "two people, two inks", two_figures: "two figures" }) };
const FOLLOWS = new Set(["two_inks", "two_figures", "montage", "montage_bodies", "torn"]);      // these bring their own plain paper
const GROUND_NAMES = { martin: "Agnes Martin", plain: "plain monochromes", rothko: "Rothko", palette: "picked by the works' color", ...(HOSTED ? {} : { moon: "the moon" }) };
function showRules() {
  const C = state.collage;
  $("rules").hidden = !C.on;
  $("layoutBtn").textContent = `Layout. ${LAYOUT_NAMES[C.layout] || C.layout}`;
  $("groundBtn").textContent = C.layout === "fill" ? "Background. none, the works cover it" : FOLLOWS.has(C.layout) ? "Background. plain paper" : `Background. ${GROUND_NAMES[C.ground] || C.ground}`;
  $("soloBtn").textContent = state.solo ? "Testing alone. On, your mirror twin is the second person" : "Testing alone. Off";
  $("cardBtn").disabled = C.phase !== "show";
  if ($("worksBtn")) $("worksBtn").textContent = state.only ? "Works. only ones with no people in them" : "Works. the whole collection";
}
function cycleRule(key, names) {
  const C = state.collage, list = Object.keys(names);
  C[key] = list[(list.indexOf(C[key]) + 1) % list.length];
  showRules();
  if (C.phase !== "show" || !C.payload) return;
  const snaps = C.payload, want = `${C.layout}/${C.ground}`;
  askCollage(snaps).then(got => {
    if (C.payload !== snaps || want !== `${C.layout}/${C.ground}`) return;
    if (!got.url && !got.canvas) { C.hint = `That layout could not be made. ${got.error || ""}`; return; }
    C.hint = SHOWN;
    C.credits = got.credits; C.saved = null;              // a new rule makes a new picture, so the card is made again
    tellCollage(got, snaps);
    return showCollage(got).then(() => makeCard(false));
  }).catch(() => {});
}
$("soloBtn").addEventListener("click", e => { state.solo = !state.solo; state.merge = null; applyMode(); resetCollage(); showRules(); e.currentTarget.blur(); });
$("cardBtn").addEventListener("click", e => { makeCard(); e.currentTarget.blur(); });
const toggleWorks = () => { state.only = state.only ? null : "shape"; state.lit.cur = null; resetCollage(); showRules(); };
if ($("worksBtn")) $("worksBtn").addEventListener("click", e => { toggleWorks(); e.currentTarget.blur(); });
$("layoutBtn").addEventListener("click", e => { cycleRule("layout", LAYOUT_NAMES); e.currentTarget.blur(); });
$("groundBtn").addEventListener("click", e => { cycleRule("ground", GROUND_NAMES); e.currentTarget.blur(); });

function applyCollage() {
  resetCollage(); showRules();
  $("collageLabel").textContent = state.collage.on ? "collage on" : "collage off";
  state.lit.cur = null;
}

// One card for each encounter. It is saved as soon as the collage is up, so a results page
// left open shows it without anyone pressing anything. open also brings that page up.
const CARD_PAGE = () => `postcard.html${opt.local ? "?local=1" : ""}`;
async function makeCard(open = true) {
  const C = state.collage;
  const show = () => { if (open) window.open(CARD_PAGE(), "gesture-card"); };
  const save = card => {
    const serial = +(localStorage.getItem("gesture.serial") || 0) + 1;
    localStorage.setItem("gesture.serial", serial);
    localStorage.setItem("gesture.card", JSON.stringify({ serial, made: Date.now(), ...card }));
    tell({ type: "card", serial });
  };
  if (C.on && C.phase === "show" && C.payload) {
    const snaps = C.payload;
    if (C.saved === snaps) return show();                 // this encounter already has its card
    if (inBrowser()) {
      // the postcard page draws the collage again itself, from the same works and rules
      save({ rows: [], collage: { hosted: { layout: C.layout, ground: C.ground, cutall: Q.get("cut") !== "pd", local: opt.local }, credits: C.credits || [], snaps } });
      C.saved = snaps;
      return show();
    }
    try {
      const got = await askCollage(snaps, true);
      if (got.full) {
        if (C.saved !== snaps) { save({ rows: [], collage: { url: got.full, credits: got.credits, snaps } }); C.saved = snaps; }
        return show();
      }
    } catch { setStatus("No collage server, so the card shows the matched works instead."); }
  }
  if (!open) return;
  let rows = state.log.length ? state.log : state.lastEncounter;
  if (rows.some(r => r.people === 2)) rows = rows.filter(r => r.people === 2);
  if (!rows.length) return;
  save({ rows, read: state.lastRead, solo: state.solo });
  show();
}
$("projBtn").addEventListener("click", e => { window.open("projector.html", "gesture-projector", "popup,width=1280,height=720"); e.currentTarget.blur(); });
$("resultBtn").addEventListener("click", e => { window.open(CARD_PAGE(), "gesture-card"); e.currentTarget.blur(); });

// Literal layer. Pick the closest work, but only change the wall when a better
// one has stayed better for a moment.
const DWELL = 420, MIN_HOLD = 1100, MARGIN = 0.14;
function updateLiteral(people, now) {
  const L = state.lit;
  const recent = recentPenalty(now), means = meaning(people), penalty = wi => recent(wi) + means(wi);
  let res = match(state.index, people, 8, { filter: filterFn(), penalty, only: state.only });
  if (!res.hits.length && state.onViewOnly) res = match(state.index, people, 8, { filter: filterFn(false), penalty, only: state.only });
  state.hits = res.hits;
  if (!res.hits.length) return;
  const best = res.hits[0];
  const dOf = wi => { const h = res.hits.find(h => h.wi === wi); return h ? h.d : Infinity; };
  const go = hit => {
    L.cur = hit; L.since = now; L.cand = null;
    logContact(hit, people);
    state.recent.set(hit.wi, now); state.recentSeries.set(hit.work.series, now);
    litFrame.show({ work: hit.work, figs: hit.figs });
    tellWork(hit.work);
  };
  if (!L.cur || L.kind !== people.length) { L.kind = people.length; return go(best); }
  if (state.collage.phase === "rec" && state.collage.taken.has(L.cur.wi) && best.wi !== L.cur.wi) return go(best);      // just caught, show the next one
  const curD = dOf(L.cur.wi);
  if (best.wi === L.cur.wi) {
    L.cand = null;
    // held pose. After a while move along to the next closest work
    if (opt.linger && now - L.since > opt.linger * 1000 && res.hits[1] && res.hits[1].d < best.d * 1.8 + 0.05) go(res.hits[1]);
    return;
  }
  const better = d => d < curD * (1 - MARGIN);
  if (L.cand && better(dOf(L.cand.wi))) {
    if (now - L.candSince > DWELL && now - L.since > MIN_HOLD) {
      const hit = res.hits.find(h => h.wi === L.cand.wi);
      litFrame.preload(hit.work).then(() => { if (L.cand && L.cand.wi === hit.wi) go(hit); });
    }
  } else if (better(best.d)) {
    L.cand = best; L.candSince = now; litFrame.preload(best.work);
  } else L.cand = null;
}

// Associative layer. The gesture picks a kind of connection, and Claude's tags
// decide which works hold that kind.
function shuffled(n, seed) {
  const a = [...Array(n).keys()]; let s = seed;
  for (let i = n - 1; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function updateAssoc(gesture, now) {
  if (!state.tags) return;
  const A = state.assoc, kind = KIND_FOR[gesture];
  if (!kind) return;
  let pool = state.byKind[kind] || [];
  if (state.onViewOnly && pool.some(w => w.onView)) pool = pool.filter(w => w.onView);
  if (!pool.length) return;
  const changed = kind !== A.kind;
  if (!changed && !(opt.linger && now - A.since > opt.linger * 1000)) return;
  // a new gesture has to settle before the wall follows it
  if (changed && A.kind && (now - A.since < MIN_HOLD || now - (state.gestureSince || 0) < 600)) return;
  A.order[kind] ??= shuffled(pool.length, 7 + kind.length);
  A.pos ??= {}; A.pos[kind] = ((A.pos[kind] ?? -1) + 1) % pool.length;
  const w = pool[A.order[kind][A.pos[kind] % A.order[kind].length] % pool.length];
  A.kind = kind; A.since = now;
  assocFrame.show({ work: w, read: w.tag });
  state.lastRead = { tag: w.tag, title: w.title, artist: w.artist, id: w.id };
}

function setStatus(t) { $("status").textContent = t; }

let frames = 0, fpsT = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  let raw = opt.sim ? simPose(now / 1000) : (latestFor === source ? latest : null);
  if (!raw) return;
  if (state.solo) raw = addMirrorTwin(raw, opt.sim ? SIM_W : sourceSize()[0]);
  let people = smoothPeople(raw);
  drawCam(people);
  frames++; if (now - fpsT > 1000) { state.fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }

  if (people.length) state.lastSeen = now;
  const seen = people.length;
  let merged;
  ({ people, merged } = holdMerged(people, now));
  updateCollage(people, now);
  const gesture = vote(merged ? "hug" : classifyGesture(people));
  $("gesture").textContent = people.length ? gesture : "";
  if (!people.length) {
    if (now - state.lastSeen > 1500 && state.lit.cur) {
      litFrame.clear(); assocFrame.clear(); state.lit.cur = null; state.assoc.kind = null;
      endEncounter();
      wall.work = null; if (!wall.collage) tell({ type: "idle" });
      $("hint").textContent = "Two people. Stand in front of the camera and greet each other.";
    }
    return;
  }
  $("hint").textContent = state.solo ? "Solo test. Your mirror twin is across the dashed line. Walk toward it."
    : seen === 1 && !merged ? (state.collage.on ? "One of you is here. Bring someone in, or turn on Testing alone." : "One of you is here. Bring someone in.")
    : "How you meet picks the work.";
  if (state.collage.on && state.collage.hint) $("hint").textContent = state.collage.hint;
  if (now - state.lastMatch < 80 || !state.index) return;
  state.lastMatch = now;
  if (opt.mode !== "meaning") { updateLiteral(people, now); tellPose(people); }
  if (opt.mode !== "pose") updateAssoc(gesture, now);
  if (!$("debug").hidden) debug(people, gesture);
}

function debug(people, gesture) {
  let t = `${state.fps.toFixed(0)} fps, ${detector ? detector.name + " " + detMs.toFixed(0) + " ms" : "sim"}\n${people.length} people, ${gesture}\n`;
  if (people.length === 2) {
    const g = pairGeometry(people[0], people[1]);
    if (g) t += `dist ${g.dist.toFixed(2)} hands ${fmt(g.ww)} handOn ${fmt(g.wbA)} ${fmt(g.wbB)} heads ${fmt(g.hh)} overlap ${g.ov.toFixed(2)}\n`;
  }
  t += state.hits.slice(0, 6).map(h => `${h.d.toFixed(3)} ${h.mirrored ? "m" : " "}${h.shape === undefined ? " " : "s"} ${h.work.id} ${h.work.title.slice(0, 34)}`).join("\n");
  if (BLOCKED.length) t += `\nhidden with X  ${BLOCKED.join(" ")}`;
  $("debug").textContent = t;
}
const fmt = v => Number.isFinite(v) ? v.toFixed(2) : "none";

addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (k === "m") { opt.mode = MODES[(MODES.indexOf(opt.mode) + 1) % MODES.length]; applyMode(); }
  if (k === "b") { document.body.classList.toggle("bones"); }
  if (k === "d") { $("debug").hidden = !$("debug").hidden; }
  if (k === "x") blockCurrent();
  if (k === "c") makeCard();
  if (k === "g") { state.collage.on = !state.collage.on; applyCollage(); }
  if (k === "l" && state.collage.on) cycleRule("layout", LAYOUT_NAMES);
  if (k === "k" && state.collage.on) cycleRule("ground", GROUND_NAMES);
  if (k === "n" && state.collage.on) toggleWorks();
  if (k === "r" || k === "escape" || k === " ") { if (state.collage.on) { e.preventDefault(); resetCollage(); } }
  if (k === "s") { state.solo = !state.solo; state.merge = null; applyMode(); showRules(); }
  if (k === "o") { state.onViewOnly = !state.onViewOnly; state.lit.cur = null; applyMode(); }
});

// expose a little for testing from the console
window.gesture = { state, opt, litFrame, assocFrame, audit, get detector() { return detector; }, get latest() { return latest; }, get detMs() { return detMs; } };

async function main() {
  applyMode(); applyCollage();
  const doc = await fetch("data/index.json").then(r => r.json()).catch(() => null);
  if (!doc) return setStatus("No index yet. Run build/build_index.py first.");
  // works with no people in them, matched by silhouette. Optional, the app runs without them
  const [shapeDoc, shapeBytes] = await Promise.all([
    fetch("data/shapes.json").then(r => r.ok ? r.json() : null).catch(() => null),
    fetch("data/shapes.bin").then(r => r.ok ? r.arrayBuffer() : null).then(b => b && new Uint8Array(b)).catch(() => null),
  ]);
  state.index = buildIndex(doc, shapeDoc, shapeBytes);
  const pd = await fetch("data/pd.json").then(r => r.ok ? r.json() : null).catch(() => null);
  if (pd) state.pd = new Set(pd.flat);
  // What Claude said about each work when it read the collection (build/claude_read.py). A line, a kind of connection, how many people, and unfit or not
  const read = await fetch("data/claude.json").then(r => r.ok ? r.json() : null).catch(() => null);
  if (read && read.works) state.claude = read;
  const tags = await fetch("data/tags.json").then(r => r.ok ? r.json() : null).catch(() => null);
  if (tags && tags.works && tags.works.length) {
    state.tags = tags;
    for (const w of tags.works) {
      w.url = `https://www.moma.org/collection/works/${w.id}`;
      (state.byKind[w.kind] ??= []).push(w);
    }
  }
  applyMode();
  const ix = state.index;
  const nShape = ix.shapes ? ix.shapes.n : 0;
  setStatus(`${ix.works.length - nShape} works with figures out of ${ix.counts.scanned} scanned so far. ` +
    `${ix.pairs.n} pairs of figures, ${ix.singles.n} single figures.` +
    (nShape ? ` ${nShape} works matched by shape alone.` : "") +
    (state.claude ? ` ${Object.keys(state.claude.works).length} works read by Claude.` : state.tags ? ` ${state.tags.works.length} works tagged by Claude.` : ""));
  await setupInput();
  requestAnimationFrame(tick);
  if (!opt.sim) {
    const ready = $("hint").textContent;
    if (source) $("hint").textContent = "Warming up the pose model. A few seconds.";
    try {
      detector = await createDetector(opt.detector, { model: opt.model, backend: Q.get("backend") }); pump();
      if (source) $("hint").textContent = ready;
    } catch (e) { setStatus(`Pose model failed to load. ${e.message || e}`); }
  }
}
main();
