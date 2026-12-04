// The engine. Everything between a camera and a finished encounter, with no page around it.
//
// It opens the camera, finds the two people, matches how they stand to works in the
// collection, shows which work is up, waits for the two to touch, and then over ten seconds
// catches a handful of poses (SNAPS in piece.js). The web
// page and the installation both run this, so the rule for what is matched and what is
// caught lives here and nowhere else. The page listens.
//
//   const collection = await loadCollection();
//   const engine = new Engine({ video, collection, on: { work, snap, done, ... } });
//   await engine.start();
//
// What it tells the page (all optional, set in on)
//   people(people, info)   every frame. info is { mirrored, size: [w, h], merged }
//   work(hit)              the work on the wall changed. null when nobody is there
//   pose(msg)              the visitors' figures moved onto that work, for the projector
//   phase(name, info)      wait (nobody yet), ready (both here, not touching), rec, made. info.hint is a line for the visitors
//   connect(f, touching)   before the poses. Whether the two are touching, and how far through the hold they are, 0 to 1
//   beat(b)                during the ten seconds. { shot, of, taken }. taken is true for the moment a pose is being taken
//   progress(f)            0 to 1 through the ten seconds
//   snap(snap, i)          one snapshot was caught
//   done(snaps)            all of them. The page makes the collage
//   left()                 after a finished encounter, everyone has walked away
//   status(text)           trouble worth showing
import { buildIndex, match, classifyGesture, bodyFrame, pairGeometry, mirrorPerson, KP_CONF } from "./matcher.js?v=1796403826";
import { createDetector } from "./detect.js?v=1796403826";
import { SNAPS, EVERY, HOLD, PAUSE } from "./piece.js?v=1796403826";

// One pose model for the page, however many times the camera is started. Loading two at once breaks the
// first, and one is all that is ever needed. Only one picture is read at a time, whoever asks.
const models = new Map();
let reading = Promise.resolve();
function poseModel(model, backend) {
  const k = `${model}|${backend}`;
  if (!models.has(k)) models.set(k, createDetector("yolo", { model, backend }).catch(err => { models.delete(k); throw err; }));
  return models.get(k);
}

export async function loadCollection(base = "data/") {
  const get = (name, as = "json") => fetch(base + name).then(r => r.ok ? r[as]() : null).catch(() => null);
  const [doc, shapeDoc, shapeBytes, claude, pd] = await Promise.all([get("index.json"), get("shapes.json"), get("shapes.bin", "arrayBuffer"), get("claude.json"), get("pd.json")]);
  if (!doc) throw new Error("the collection index did not load");
  // pd is the works that are in the public domain by a careful rule (made by 1930, every maker dead by 1955). See build/public_domain.py
  return { index: buildIndex(doc, shapeDoc, shapeBytes && new Uint8Array(shapeBytes)), claude: claude && claude.works ? claude : null, pd: pd && pd.flat ? new Set(pd.flat) : null };
}

// Titles kept out of a souvenir before Claude had read the collection. Claude's own flag does most of this now.
const SCREEN = /\b(defective|crippled?|insane|idiots?|lynch\w*|slaves?|corpses?|execution|hanged|morgue|wounded|dead|death)\b/i;
// Which of Claude's kinds of connection suit what the two people are doing. The first list
// fits, the second is near enough. A work read as something else costs a little, so of the
// works that stand the right way, the ones that mean the right thing come up first.
const SUITS = {
  hug: [["embracing"], ["holding", "touching"]], handshake: [["holding", "touching"], ["reaching", "facing"]],
  together: [["side_by_side", "touching"], ["holding", "crowd"]], reaching: [["reaching", "facing"], ["touching", "holding"]],
  wave: [["reaching", "facing"], ["apart"]], apart: [["apart", "facing"], ["side_by_side"]], alone: [["alone"], ["apart"]],
};
const DWELL = 420, MIN_HOLD = 1100, MARGIN = 0.14;       // the wall changes only when a better work has stayed better for a moment
const MERGE_DIST = 1.7, MERGE_MAX_MS = 20000;

// ---- touching -------------------------------------------------------------------
// The camera gives points on each body and no depth, so touch is an estimate. Two people count
// as touching when a hand of one is near a hand, an arm or the body of the other, or when they
// stand pressed together. Distances are in body lengths (shoulder to hip, about half a meter),
// so it works the same near the camera and far from it. Standing apart is never enough.
const NEAR_HAND = 0.38, NEAR_BODY = 0.42, PRESSED = 1.05;
export function touching(people) {
  if (people.length < 2) return false;
  const [a, b] = people, fa = bodyFrame(a), fb = bodyFrame(b);
  if (!fa || !fb) return false;
  const S = (fa.s + fb.s) / 2, at = (p, i) => p[i * 3 + 2] >= 0.3 ? [p[i * 3], p[i * 3 + 1]] : null, d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  if (Math.hypot(fa.cx - fb.cx, fa.cy - fb.cy) / S < PRESSED) return true;
  for (const [p, q] of [[a, b], [b, a]]) for (const w of [9, 10]) {
    const hand = at(p, w), reach = hand || at(p, w - 2);     // an arm round someone hides the hand, so the elbow stands in for it
    if (!reach) continue;
    if (hand) for (const j of [9, 10]) { const o = at(q, j); if (o && d(hand, o) / S < NEAR_HAND) return true; }
    for (const j of hand ? [5, 6, 7, 8, 11, 12] : [5, 6, 11, 12]) { const o = at(q, j); if (o && d(reach, o) / S < NEAR_BODY) return true; }
  }
  return false;
}
// One person, connecting with the work on the screen. An arm held out to the side or raised above the shoulder.
export function reaching(p) {
  const f = bodyFrame(p);
  if (!f) return false;
  for (const w of [9, 10]) {
    if (p[w * 3 + 2] < 0.3) continue;
    const out = Math.abs(p[w * 3] - f.sx) / f.s, up = (f.sy - p[w * 3 + 1]) / f.s;
    if ((out > 0.95 && up > -0.6) || up > 0.25) return true;
  }
  return false;
}

// The visitors' own skeletons moved onto the bodies in a work, in the work's pixels, so they
// can be drawn there. Each person takes the place and size of one figure and keeps their own
// pose. For a work with no people the pair is fitted into the object.
export function landed(people, hit) {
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

// The subject of a work, as a box in the picture from 0 to 1. The two largest figures the pose
// model found in it, or for a work with no people the box round its object. The collage uses it
// to keep the subject in view when a sheet is torn.
export function focusOf(w) {
  if (w.box) return w.box.map(v => +(+v).toFixed(3));
  const figs = (w.figs || []).map(f => ({ f, fr: bodyFrame(f) })).filter(o => o.fr).sort((a, b) => b.fr.s - a.fr.s).slice(0, 2);
  if (!figs.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { f, fr } of figs) for (let j = 0; j < 17; j++) if (f[j * 3 + 2] >= KP_CONF) {
    x0 = Math.min(x0, f[j * 3] - 0.35 * fr.s); x1 = Math.max(x1, f[j * 3] + 0.35 * fr.s); y0 = Math.min(y0, f[j * 3 + 1] - 0.45 * fr.s); y1 = Math.max(y1, f[j * 3 + 1] + 0.35 * fr.s);
  }
  const c = v => +Math.min(1, Math.max(0, v)).toFixed(3);
  return [c(x0 / w.w), c(y0 / w.h), c(x1 / w.w), c(y1 / w.h)];
}

// ---- two stand in people, for trying the piece with no camera ---------------------
const SIM_W = 1280, SIM_H = 720;
// What the stand-ins do, as moments in a half minute that repeats. Each is [second, how far apart, inner arm
// (upper, fore), outer arm (upper, fore), waving]. They walk up and shake hands, which starts the piece, and then
// hold one pose for each count of the photo booth. A handshake, a hug, a wave, a reach, arms out, and a high five.
const SIM_LOOP = 30;
// (These moments are timed to the ten seconds in piece.js. A touch at about 4.3 s, then a pose taken at about 6.8, 8.5, 10.2, 11.8, 13.5 and 15.2 s.)
const SIM_KEYS = [[0, 6.5, 8, 5, 8, 5, 0], [2, 6.5, 8, 5, 8, 5, 0], [4.5, 2.56, 40, 85, 8, 5, 0], [7.3, 2.56, 40, 85, 8, 5, 0], [8.1, 0.75, 55, 110, -25, -80, 0], [8.95, 0.75, 55, 110, -25, -80, 0],
  [9.75, 3.6, 30, 30, 150, 180, 1], [10.65, 3.6, 30, 30, 150, 180, 1], [11.4, 4.2, 60, 75, 8, 5, 0], [12.3, 4.2, 60, 75, 8, 5, 0], [13.05, 3.0, 95, 95, 30, 20, 0], [13.95, 3.0, 95, 95, 30, 20, 0],
  [14.7, 1.9, 130, 170, 20, 10, 0], [16.2, 1.9, 130, 170, 20, 10, 0], [18.5, 4, 30, 30, 8, 5, 0], [20.5, 6.5, 8, 5, 8, 5, 0], [30, 6.5, 8, 5, 8, 5, 0]];
export function simPerson(cx, ground, u, side, inU, inF, outU, outF) {
  const p = new Float32Array(51), set = (i, x, y) => { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = 0.95; };
  const hipY = ground - 1.7 * u, shY = hipY - u, rad = d => d * Math.PI / 180;
  set(0, cx, shY - 0.42 * u);
  set(1, cx + 0.07 * u, shY - 0.48 * u); set(2, cx - 0.07 * u, shY - 0.48 * u);
  set(3, cx + 0.15 * u, shY - 0.44 * u); set(4, cx - 0.15 * u, shY - 0.44 * u);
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
function simPose(tSec) {
  const t = tSec % SIM_LOOP;
  let i = 0; while (i + 1 < SIM_KEYS.length && SIM_KEYS[i + 1][0] <= t) i++;
  const a = SIM_KEYS[i], b = SIM_KEYS[Math.min(i + 1, SIM_KEYS.length - 1)];
  let f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0; f = f * f * (3 - 2 * f);
  const k = a.map((v, j) => v + (b[j] - v) * f), u = 95, gap = k[1] * u, mid = SIM_W / 2, ground = SIM_H - 40, wob = Math.sin(tSec * 7) * 22 * k[6];
  return [simPerson(mid - gap / 2, ground, u, 1, k[2], k[3], k[4], k[5] + wob), simPerson(mid + gap / 2, ground, u, -1, k[2], k[3], k[4], k[5] - wob)];
}

export class Engine {
  // video is the page's <video>. solo puts a mirror twin beside one person. only "pose" matches works
  // with bodies in them (people), "shape" works with none (abstract), and null both. publicDomain keeps
  // to works in the public domain, since the works are torn and reprinted. local reads artwork from
  // cache/img. sim runs two stand in people and no camera. Works are matched by pose alone. meaning
  // above 0 would also lean toward works Claude read as the same kind of connection, and is off.
  constructor({ video, collection, solo = false, only = null, publicDomain = true, local = false, sim = false, meaning = 0, model = "auto", backend = null, on = {} }) {
    Object.assign(this, { video, index: collection.index, claude: collection.claude, pd: publicDomain ? collection.pd : null, solo, only, local, sim, meaningWeight: meaning, model, backend, on });
    this.cams = []; this.camId = null; this.mirrored = false;
    this.latest = null; this.lastVideoTime = -1; this.running = false;
    this.smooth = []; this.merge = null; this.hits = []; this.lastSeen = 0; this.lastMatch = 0;
    this.lit = { cur: null, since: 0, cand: null, candSince: 0, kind: 0 };
    this.recent = new Map(); this.recentSeries = new Map(); this.spent = new Map();
    this.phase = "wait"; this.snaps = []; this.taken = new Set(); this.t0 = 0; this.seen = 0;
    this.touchAt = 0; this.touchSeen = 0; this.goNow = false; this.goAt = 0; this.goSet = 0; this.loose = false; this.shotAt = 0; this.next = 0; this.dead = false; this.lastTick = 0; this.beatKey = ""; this.pausing = false; this.simT0 = null;
  }
  emit(name, ...a) { const f = this.on[name]; if (f) try { f(...a); } catch (e) { console.error(e); } }
  said(id) { return (this.claude && this.claude.works[id]) || null; }      // [line, connection, people, unfit]
  lineOf(id) { return (this.said(id) || [])[0] || undefined; }
  srcOf(w) { return this.local ? `cache/img/${w.id}.jpg` : w.img; }
  size() { return this.sim ? [SIM_W, SIM_H] : [this.video.videoWidth, this.video.videoHeight]; }

  // ---- the camera -----------------------------------------------------------------
  async listCameras() {
    this.cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
    return this.cams;
  }
  cameraName() { return (this.cams.find(d => d.deviceId === this.camId) || {}).label || "this camera"; }
  async openCamera(deviceId) {
    const size = { width: { ideal: 1280 }, height: { ideal: 720 } }, v = this.video;
    const ask = video => navigator.mediaDevices.getUserMedia({ video, audio: false });
    let stream = null;
    if (deviceId) {
      // A named camera. Safari gives out one camera at a time, and a phone used as a webcam takes a moment to wake.
      // So the camera in use is let go first, and the one asked for is tried a few times, the last time with no size
      // asked for. If it never answers, the usual camera comes back so the picture is not left black.
      if (v.srcObject) { v.srcObject.getTracks().forEach(t => t.stop()); v.srcObject = null; }
      let err = null;
      for (const c of [{ ...size, deviceId: { exact: deviceId } }, { ...size, deviceId: { exact: deviceId } }, { deviceId: { exact: deviceId } }]) {
        try { stream = await ask(c); break; } catch (e) { err = e; console.warn("camera did not open, trying again", e); await new Promise(r => setTimeout(r, 900)); }
      }
      if (!stream) { stream = await ask({ ...size, facingMode: "user" }).catch(() => null); if (!stream) throw err; }
    } else stream = await ask({ ...size, facingMode: "user" });
    if (this.dead) { stream.getTracks().forEach(t => t.stop()); throw new Error('stopped while the camera was opening'); }      // the visitor went back before the camera answered
    if (v.srcObject) v.srcObject.getTracks().forEach(t => t.stop());
    v.srcObject = stream; this.mirrored = true;
    await v.play();
    this.camId = stream.getVideoTracks()[0].getSettings().deviceId || deviceId;
    await this.listCameras();
    this.smooth = []; this.merge = null;
  }
  // The next camera the computer has. A phone used as a webcam is one of them. The choice is remembered.
  async nextCamera() {
    await this.listCameras().catch(() => {});
    // a phone also offers a second camera that looks down at the desk. It is never what is wanted here
    const cams = this.cams.filter(d => d.deviceId === this.camId || !/desk view/i.test(d.label));
    if (cams.length < 2) return false;
    const next = cams[(cams.findIndex(d => d.deviceId === this.camId) + 1) % cams.length];
    await this.openCamera(next.deviceId);
    try { localStorage.setItem("gesture.cam", next.label); } catch { /* private window */ }
    return true;
  }
  // cam is a word in the name of the camera wanted (a phone, say). Without it, the last one chosen.
  async start({ cam = "" } = {}) {
    if (!this.sim) {
      await this.openCamera(null);
      let saved = null; try { saved = localStorage.getItem("gesture.cam"); } catch { /* private window */ }
      const real = this.cams.filter(d => !/desk view/i.test(d.label));
      const pick = cam ? real.find(d => d.label.toLowerCase().includes(cam.toLowerCase())) : real.find(d => d.label && d.label === saved);
      if (pick && pick.deviceId !== this.camId) await this.openCamera(pick.deviceId).catch(() => {});
      const det = await poseModel(this.model, this.backend);
      if (this.dead) throw new Error('stopped while the pose model was loading');
      this.detector = det;
      this.pump();
    }
    if (this.dead) throw new Error('stopped');
    this.running = true;
    requestAnimationFrame(t => this.tick(t));
  }
  // Let go of the camera and keep the pose model. The page does this as soon as the poses are taken,
  // so no camera light stays on beside a finished card. wake() opens the camera again for another go.
  rest() {
    this.running = false; this.latest = null; this.lastTick = 0;
    const v = this.video;
    if (v && v.srcObject) { v.srcObject.getTracks().forEach(t => t.stop()); v.srcObject = null; }
  }
  async wake() {
    if (this.running || this.dead) return;
    if (!this.sim) await this.openCamera(this.camId);
    if (this.dead) return;
    this.running = true;
    requestAnimationFrame(t => this.tick(t));
  }
  stop() {
    this.dead = true; this.running = false; this.detector = null;
    const v = this.video;
    if (v && v.srcObject) { v.srcObject.getTracks().forEach(t => t.stop()); v.srcObject = null; }
  }
  // Detection runs on its own loop so a slow model never blocks drawing.
  async pump() {
    while (this.detector) {
      await new Promise(r => requestAnimationFrame(r));
      const v = this.video;
      if (!this.running || !v.videoWidth || v.readyState < 2 || v.currentTime === this.lastVideoTime) continue;
      this.lastVideoTime = v.currentTime;
      try {
        const run = reading.then(() => this.detector ? this.detector.detect(v, v.videoWidth, v.videoHeight) : null);
        reading = run.catch(() => {});
        const got = await run;
        if (got && this.detector) this.latest = got;
      }
      catch (e) { this.emit("status", `Pose detection failed. ${e.message || e}`); await new Promise(r => setTimeout(r, 1500)); }
    }
  }

  // ---- who is there ---------------------------------------------------------------
  smoothPeople(raw) {
    // The two largest bodies are the visitors. Anyone much smaller than the largest is
    // dropped, so a figure in artwork projected on the wall behind them is not taken for a person.
    const seen = raw.map(p => ({ p, f: bodyFrame(p) })).filter(o => o.f).sort((a, b) => b.f.s - a.f.s);
    const people = seen.filter(o => o.f.s >= 0.55 * seen[0].f.s).slice(0, 2).sort((a, b) => a.f.cx - b.f.cx).map(o => o.p);
    if (people.length !== this.smooth.length) { this.smooth = people.map(p => p.slice()); return this.smooth; }
    people.forEach((p, i) => { const s = this.smooth[i]; for (let j = 0; j < 51; j++) s[j] += 0.45 * (p[j] - s[j]); });
    return this.smooth;
  }
  // Two people in a hug often read as one body. When a close pair turns into a single
  // detection in the same spot, keep matching on the pair as last seen.
  holdMerged(people, now) {
    const M = this.merge;
    if (people.length === 2) {
      const g = pairGeometry(people[0], people[1]);
      this.merge = g ? { people: people.map(p => p.slice()), g, lostAt: 0 } : null;
      return { people, merged: false };
    }
    if (people.length === 1 && M && M.g.dist < MERGE_DIST) {
      if (!M.lostAt) M.lostAt = now;
      const f = bodyFrame(people[0]), a = bodyFrame(M.people[0]), b = bodyFrame(M.people[1]);
      if (f && Math.abs(f.cx - (a.cx + b.cx) / 2) < 2 * M.g.S && now - M.lostAt < MERGE_MAX_MS) return { people: M.people, merged: true };
    }
    if (people.length !== 1) this.merge = null;
    return { people, merged: false };
  }
  // Solo. Keep the biggest body and add its reflection across the middle of the frame.
  mirrorTwin(raw, W) {
    const me = raw.map(p => ({ p, f: bodyFrame(p) })).filter(o => o.f).sort((a, b) => b.f.s - a.f.s)[0];
    if (!me) return [];
    const twin = mirrorPerson(me.p);
    for (let i = 0; i < 17; i++) twin[i * 3] += W;
    return [me.p, twin];
  }

  // ---- which work -----------------------------------------------------------------
  penalty(people, now) {
    const names = this.claude ? this.claude.connections : null, suits = SUITS[classifyGesture(people)], m = names ? this.meaningWeight : 0;
    return wi => {
      if (this.phase === "rec" && this.taken.has(wi)) return 0.6;      // already caught for this collage, so the wall moves on
      let d = 0;
      if (m) { const s = this.said(this.index.works[wi].id), c = s && names[s[1]]; d += !s ? m / 2 : suits[0].includes(c) ? 0 : suits[1].includes(c) ? m / 2 : m; }
      if (this.lit.cur && this.lit.cur.wi === wi) return d;
      if (this.spent.has(wi)) d += 0.15;                             // in an earlier collage today. Later visitors get other works
      const t = this.recent.get(wi), ts = this.recentSeries.get(this.index.works[wi].series);
      return d + (t === undefined ? 0 : 0.06 * Math.exp(-(now - t) / 20000)) + (ts === undefined ? 0 : 0.1 * Math.exp(-(now - ts) / 30000));
    };
  }
  // Which works may come up at all. Not the ones Claude called unfit, only public domain when asked,
  // and for the abstract pool nothing Claude saw a person in (the pose model misses drawn figures).
  keep(w) {
    const s = this.said(w.id);
    if (SCREEN.test(w.title) || (s && s[3] > 0)) return false;
    if (this.pd && !this.pd.has(w.id)) return false;
    return !(this.only === "shape" && s && s[2] > 0);
  }
  show(hit, now) {
    const L = this.lit;
    L.cur = hit; L.since = now; L.cand = null;
    this.recent.set(hit.wi, now); this.recentSeries.set(hit.work.series, now);
    this.emit("work", hit);
  }
  updateWall(people, now) {
    const L = this.lit;
    const res = match(this.index, people, 8, { filter: w => this.keep(w), penalty: this.penalty(people, now), only: this.only });
    this.hits = res.hits;
    if (!res.hits.length) return;
    const best = res.hits[0], dOf = wi => { const h = res.hits.find(h => h.wi === wi); return h ? h.d : Infinity; };
    if (!L.cur || L.kind !== people.length) { L.kind = people.length; return this.show(best, now); }
    if (this.phase === "rec" && this.taken.has(L.cur.wi) && best.wi !== L.cur.wi) return this.show(best, now);      // just caught, show the next one
    if (best.wi === L.cur.wi) { L.cand = null; return; }
    const better = d => d < dOf(L.cur.wi) * (1 - MARGIN);
    if (L.cand && better(dOf(L.cand.wi))) {
      if (now - L.candSince > DWELL && now - L.since > MIN_HOLD) this.show(res.hits.find(h => h.wi === L.cand.wi), now);
    } else if (better(best.d)) { L.cand = best; L.candSince = now; }
    else L.cand = null;
  }

  // ---- touch to begin, then the poses -------------------------------------------------
  setPhase(name, hint = null) { this.phase = name; this.emit("phase", name, { hint }); }
  // Start over. The page calls this when the visitors ask for another go.
  again(hint = null) {
    this.snaps = []; this.taken = new Set(); this.touchAt = 0; this.goNow = false; this.goAt = 0; this.loose = false; this.pausing = false; this.beatKey = ""; this.simT0 = null;
    this.emit("progress", 0); this.emit("connect", 0, false);
    this.setPhase("wait", hint);
  }
  // Begin without touching. The camera cannot always see a touch, so the page offers a button. Two people
  // standing very close can also read as one body from the start. If the button has been pressed and one
  // body is all the camera can make out for a moment, the poses go ahead with that one body.
  // It stays armed for six seconds. After that a passer-by cannot set it off.
  go() { this.goNow = true; this.goAt = 0; this.goSet = performance.now(); }
  pose(people) {
    // what the visitors see is a mirror, so what is kept is the mirrored pose
    const W = this.size()[0];
    return people.map(p => Array.from(p, (v, i) => Math.round((this.mirrored && i % 3 === 0 ? W - v : v) * 10) / 10));
  }
  beat(shot, taken) {
    const key = `${shot}.${taken}`;
    if (key !== this.beatKey) { this.beatKey = key; this.emit("beat", { shot, of: SNAPS, taken }); }
  }
  capture(people, now, merged = false) {
    if (this.phase === "made") {
      if (people.length) this.seen = now; else if (now - this.seen > 3000) { this.seen = now; this.emit("left"); }
      return;
    }
    if (this.goNow && this.phase !== "rec" && now - this.goSet > 6000) { this.goNow = false; this.goAt = 0; this.loose = false; this.setPhase(this.phase); }
    if (this.goNow && !this.loose && people.length === 1 && this.phase !== "rec") {
      if (!this.goAt) this.goAt = now; else if (now - this.goAt > 1200) this.loose = true;
    }
    if (this.loose ? people.length < 1 : people.length !== 2) {
      if (this.phase === "rec") { if (now - this.seen > 1500) this.again(this.solo ? "Lost you. Step back in to start again." : "Lost one of you. Step back in to start again."); }
      else { if (this.phase === "ready") this.setPhase("wait"); if (this.touchAt) { this.touchAt = 0; this.emit("connect", 0, false); } }
      return;
    }
    this.seen = now;
    if (this.phase !== "rec") {
      if (this.phase === "wait") this.setPhase("ready");
      // two bodies that have run into one detection are a hug, which is as touching as it gets
      // one person and a mirror twin always overlap in the middle, so alone it is the reach that counts
      if (this.solo ? reaching(people[0]) : merged || touching(people)) { this.touchSeen = now; if (!this.touchAt) this.touchAt = now; }
      else if (this.touchAt && now - this.touchSeen > 250) this.touchAt = 0;      // a flicker in the points does not break the hold
      const f = this.touchAt ? Math.min(1, (now - this.touchAt) / HOLD) : 0;
      this.emit("connect", f, !!this.touchAt);
      if ((f >= 1 || this.goNow) && this.hits.length) {
        this.snaps = []; this.taken = new Set(); this.goNow = false; this.pausing = false; this.t0 = now; this.next = now + EVERY;
        this.setPhase("rec"); this.beat(0, false);
      }
      return;
    }
    // The ten seconds. SNAPS times a pose is taken, and the picture stops for a moment each time so it is plain which
    const i = this.snaps.length - (this.pausing ? 1 : 0);
    this.emit("progress", Math.min(1, Math.max(0, (now - this.t0) / (SNAPS * EVERY))));
    if (this.pausing) {
      if (now - this.shotAt < PAUSE) return;
      this.pausing = false;
      if (this.snaps.length < SNAPS) return this.beat(this.snaps.length, false);
      for (const wi of this.taken) this.spent.set(wi, 1);
      while (this.spent.size > 400) this.spent.delete(this.spent.keys().next().value);
      this.emit("progress", 1);
      this.setPhase("made");
      this.emit("done", this.snaps);
      return;
    }
    if (now < this.next) return this.beat(i, false);
    this.next = Math.max(this.next + EVERY, now + EVERY / 2);
    this.shotAt = now;
    // The pose is matched afresh at the moment it is taken, with none of the wall's usual waiting, and that
    // work goes up and stays up through the pause. So the work that is kept is the one nearest to the pose
    // that is kept, and what people see in the pause is what they get.
    const used = new Set(this.snaps.map(sn => sn.work && sn.work.id));
    const res = match(this.index, people, 8, { filter: w => this.keep(w), penalty: this.penalty(people, now), only: this.only });
    if (res.hits.length) this.hits = res.hits;
    const hit = this.hits.find(h => !used.has(h.work.id)) || this.hits[0];
    if (hit && (!this.lit.cur || this.lit.cur.wi !== hit.wi)) this.show(hit, now);
    const w = hit && hit.work;
    if (hit) this.taken.add(hit.wi);
    const snap = { t: Math.round(now - this.t0), people: this.pose(people),
      work: w ? { id: w.id, title: w.title, artist: w.artist, date: w.date, credit: w.credit, img: w.img, line: this.lineOf(w.id), focus: focusOf(w), obj: w.box ? 1 : 0, photo: w.cls === "Photograph" ? 1 : 0 } : null };
    this.snaps.push(snap);
    this.pausing = true;
    this.beat(i, true);
    this.emit("snap", snap, this.snaps.length - 1);
  }

  tick(now) {
    if (!this.running) return;
    requestAnimationFrame(t => this.tick(t));
    // A browser stops these calls while the tab is hidden. On coming back every clock is moved on by the
    // time missed, so a count is never skipped and a pose is never taken unannounced.
    const gap = this.lastTick ? now - this.lastTick : 0; this.lastTick = now;
    if (gap > 1000) for (const k of ["t0", "shotAt", "next", "seen", "touchAt", "touchSeen", "goAt", "goSet", "lastSeen"]) if (this[k]) this[k] += gap;
    // the stand-ins begin a little before they walk up and shake hands, so the piece starts by itself after a few seconds
    if (this.sim && this.simT0 === null) this.simT0 = now;
    let raw = this.sim ? simPose((now - this.simT0) / 1000 + 1.2) : this.latest;
    if (!raw) return;
    if (this.solo) raw = this.mirrorTwin(raw, this.size()[0]);
    let people = this.smoothPeople(raw), merged;
    this.emit("people", people, { mirrored: this.mirrored, size: this.size() });
    if (people.length) this.lastSeen = now;
    ({ people, merged } = this.holdMerged(people, now));
    this.capture(people, now, merged);
    if (!people.length) {
      if (now - this.lastSeen > 1500 && this.lit.cur) { this.lit.cur = null; this.emit("work", null); }
      return;
    }
    if (now - this.lastMatch < 80) return;
    this.lastMatch = now;
    if (this.phase !== "made" && !this.pausing) {      // while a pose is being taken the wall holds still, so the work that was caught stays up
      this.updateWall(people, now);
      const hit = this.lit.cur;
      if (hit) this.emit("pose", { id: hit.work.id, w: hit.work.w, h: hit.work.h, figs: landed(people, hit) });
    }
  }
}
