// The engine. Everything between a camera and a finished encounter, with no page around it.
//
// It opens the camera, finds the two people, matches how they stand to works in the
// collection, shows which work is up, and over ten seconds catches five of them. The web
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
//   phase(name, info)      wait, ready, rec, made. info.hint is a line for the visitors
//   progress(f)            0 to 1 through the ten seconds
//   snap(snap, i)          one snapshot was caught
//   done(snaps)            all of them. The page makes the collage
//   left()                 after a finished encounter, everyone has walked away
//   status(text)           trouble worth showing
import { buildIndex, match, classifyGesture, bodyFrame, pairGeometry, mirrorPerson, KP_CONF } from "./matcher.js?v=1796331700";
import { createDetector } from "./detect.js?v=1796331700";
import { SNAPS, EVERY } from "./piece.js?v=1796331700";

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

// ---- two stand in people, for trying the piece with no camera ---------------------
const SIM_W = 1280, SIM_H = 720;
const SIM_KEYS = [[0, 6.5, 8, 5, 8, 5, 0], [4, 6.5, 8, 5, 8, 5, 0], [5, 6.2, 8, 5, 150, 180, 1], [8, 6.2, 8, 5, 150, 180, 1], [9, 4.2, 60, 75, 8, 5, 0], [11, 3.6, 82, 88, 8, 5, 0],
  [12.5, 2.56, 40, 85, 8, 5, 0], [16, 2.56, 40, 85, 8, 5, 0], [17.5, 0.75, 55, 110, -25, -80, 0], [22, 0.75, 55, 110, -25, -80, 0], [24, 3.5, 30, 30, 8, 5, 0], [26, 6.5, 8, 5, 8, 5, 0]];
function simPerson(cx, ground, u, side, inU, inF, outU, outF) {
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
  const t = tSec % 26;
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
    this.phase = "wait"; this.snaps = []; this.taken = new Set(); this.ready = 0; this.next = 0; this.t0 = 0; this.seen = 0;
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
    const stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...size, deviceId: { exact: deviceId } } : { ...size, facingMode: "user" }, audio: false });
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
    if (this.cams.length < 2) return false;
    const next = this.cams[(this.cams.findIndex(d => d.deviceId === this.camId) + 1) % this.cams.length];
    await this.openCamera(next.deviceId);
    try { localStorage.setItem("gesture.cam", next.label); } catch { /* private window */ }
    return true;
  }
  // cam is a word in the name of the camera wanted (a phone, say). Without it, the last one chosen.
  async start({ cam = "" } = {}) {
    if (!this.sim) {
      await this.openCamera(null);
      let saved = null; try { saved = localStorage.getItem("gesture.cam"); } catch { /* private window */ }
      const pick = cam ? this.cams.find(d => d.label.toLowerCase().includes(cam.toLowerCase())) : this.cams.find(d => d.label && d.label === saved);
      if (pick && pick.deviceId !== this.camId) await this.openCamera(pick.deviceId).catch(() => {});
      this.detector = await createDetector("yolo", { model: this.model, backend: this.backend });
      this.pump();
    }
    this.running = true;
    requestAnimationFrame(t => this.tick(t));
  }
  stop() {
    this.running = false; this.detector = null;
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
      try { this.latest = await this.detector.detect(v, v.videoWidth, v.videoHeight); }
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

  // ---- the ten seconds --------------------------------------------------------------
  setPhase(name, hint = null) { this.phase = name; this.emit("phase", name, { hint }); }
  // Start over. The page calls this when the visitors ask for another go.
  again(hint = null) {
    this.snaps = []; this.taken = new Set(); this.ready = 0;
    this.emit("progress", 0);
    this.setPhase("wait", hint);
  }
  pose(people) {
    // what the visitors see is a mirror, so what is kept is the mirrored pose
    const W = this.size()[0];
    return people.map(p => Array.from(p, (v, i) => Math.round((this.mirrored && i % 3 === 0 ? W - v : v) * 10) / 10));
  }
  capture(people, now) {
    if (this.phase === "made") {
      if (people.length) this.seen = now; else if (now - this.seen > 3000) { this.seen = now; this.emit("left"); }
      return;
    }
    if (people.length !== 2) {
      this.ready = 0;
      if (this.phase === "rec" && now - this.seen > 1200) this.again("Lost one of you. Step back in to start again.");
      else if (this.phase === "ready") this.setPhase("wait");
      return;
    }
    this.seen = now;
    if (this.phase === "wait" || this.phase === "ready") {
      if (!this.ready) { this.ready = now; this.setPhase("ready", "Hold on."); }
      if (now - this.ready > 700 && this.hits.length) { this.snaps = []; this.taken = new Set(); this.t0 = now; this.next = now + EVERY; this.setPhase("rec"); }
      return;
    }
    this.emit("progress", Math.min(1, (now - this.t0) / (SNAPS * EVERY)));
    if (now < this.next) return;
    this.next = Math.max(this.next + EVERY, now + EVERY / 2);
    // the work on the wall right now is the one that is caught, so what people saw is what they get
    const used = new Set(this.snaps.map(sn => sn.work && sn.work.id)), cur = this.lit.cur;
    const hit = (cur && !used.has(cur.work.id) ? cur : null) || this.hits.find(h => !used.has(h.work.id)) || this.hits[0];
    const w = hit && hit.work;
    if (hit) this.taken.add(hit.wi);
    const snap = { t: Math.round(now - this.t0), people: this.pose(people),
      work: w ? { id: w.id, title: w.title, artist: w.artist, date: w.date, credit: w.credit, img: w.img, line: this.lineOf(w.id) } : null };
    this.snaps.push(snap);
    this.emit("snap", snap, this.snaps.length - 1);
    if (this.snaps.length < SNAPS) return;
    for (const wi of this.taken) this.spent.set(wi, 1);
    while (this.spent.size > 400) this.spent.delete(this.spent.keys().next().value);
    this.emit("progress", 1);
    this.setPhase("made");
    this.emit("done", this.snaps);
  }

  tick(now) {
    if (!this.running) return;
    requestAnimationFrame(t => this.tick(t));
    let raw = this.sim ? simPose(now / 1000) : this.latest;
    if (!raw) return;
    if (this.solo) raw = this.mirrorTwin(raw, this.size()[0]);
    let people = this.smoothPeople(raw), merged;
    this.emit("people", people, { mirrored: this.mirrored, size: this.size() });
    if (people.length) this.lastSeen = now;
    ({ people, merged } = this.holdMerged(people, now));
    this.capture(people, now);
    if (!people.length) {
      if (now - this.lastSeen > 1500 && this.lit.cur) { this.lit.cur = null; this.emit("work", null); }
      return;
    }
    if (now - this.lastMatch < 80) return;
    this.lastMatch = now;
    if (this.phase !== "made") {
      this.updateWall(people, now);
      const hit = this.lit.cur;
      if (hit) this.emit("pose", { id: hit.work.id, w: hit.work.w, h: hit.work.h, figs: landed(people, hit) });
    }
  }
}
