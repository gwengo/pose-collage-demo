// Pose detectors for the browser. Both return people as Float32Array(51),
// 17 COCO keypoints as x, y, confidence in source pixels.
//
// yolo       YOLO11 pose through ONNX Runtime Web (WebGPU, falls back to wasm).
//            Same model family as the offline index, good with several people.
// mediapipe  MediaPipe Pose Landmarker. Lighter, but built for one prominent
//            person and it often misses the second.
import { MP_TO_COCO } from "./matcher.js?v=1796403209";

const here = p => new URL(p, import.meta.url).href;
const exists = url => fetch(url, { method: "HEAD" }).then(r => r.ok).catch(() => false);

class Yolo {
  async init({ model = "auto", backend }) {
    const ort = this.ort = await import("./vendor/ort/ort.webgpu.min.mjs");
    ort.env.wasm.wasmPaths = here("./vendor/ort/");
    ort.env.logLevel = "error";
    // auto means small on WebGPU and nano on the much slower wasm path
    const load = async (size, eps) => {
      const url = here(`./vendor/yolo11${size}-pose.onnx`);
      if (!await exists(url)) throw new Error(`vendor/yolo11${size}-pose.onnx is missing. Run build/export_browser_model.py`);
      this.session = await ort.InferenceSession.create(url, { executionProviders: eps, graphOptimizationLevel: "all" });
      this.backend = eps[0]; model = size;
    };
    try {
      if (backend === "wasm" || !navigator.gpu) throw new Error("no webgpu");
      await load(model === "auto" ? "s" : model, ["webgpu"]);
    } catch (e) {
      if (/missing/.test(e.message)) throw e;
      await load(model === "auto" ? "n" : model, ["wasm"]);
    }
    this.S = 640;
    this.canvas = new OffscreenCanvas(this.S, this.S);
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.input = new Float32Array(3 * this.S * this.S);
    this.name = `yolo11${model}-pose on ${this.backend}`;
    // first run compiles shaders and can take several seconds, so do it now on a blank frame
    await this.detect(this.canvas, this.S, this.S);
  }
  async detect(source, W, H) {
    const S = this.S, r = Math.min(S / W, S / H), nw = Math.round(W * r), nh = Math.round(H * r);
    const ox = (S - nw) >> 1, oy = (S - nh) >> 1, ctx = this.ctx;
    ctx.fillStyle = "rgb(114,114,114)"; ctx.fillRect(0, 0, S, S);
    ctx.drawImage(source, ox, oy, nw, nh);
    const px = ctx.getImageData(0, 0, S, S).data, inp = this.input, n = S * S;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      inp[i] = px[j] / 255; inp[n + i] = px[j + 1] / 255; inp[2 * n + i] = px[j + 2] / 255;
    }
    const feeds = { [this.session.inputNames[0]]: new this.ort.Tensor("float32", inp, [1, 3, S, S]) };
    const out = (await this.session.run(feeds))[this.session.outputNames[0]];
    const N = out.dims[2], d = out.data;        // 1 x 56 x N, rows are cx cy w h conf then 17 x (x y conf)
    const cand = [];
    for (let i = 0; i < N; i++) {
      const c = d[4 * N + i];
      if (c < 0.35) continue;
      const cx = d[i], cy = d[N + i], w = d[2 * N + i], h = d[3 * N + i];
      cand.push({ i, c, x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });
    }
    cand.sort((a, b) => b.c - a.c);
    const keep = [];
    for (const a of cand) {
      if (keep.length >= 8) break;
      let dup = false;
      for (const b of keep) {
        const iw = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), ih = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (iw <= 0 || ih <= 0) continue;
        const inter = iw * ih, uni = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
        if (inter / uni > 0.65) { dup = true; break; }
      }
      if (!dup) keep.push(a);
    }
    return keep.map(a => {
      const p = new Float32Array(51);
      for (let k = 0; k < 17; k++) {
        p[k * 3] = (d[(5 + k * 3) * N + a.i] - ox) / r;
        p[k * 3 + 1] = (d[(6 + k * 3) * N + a.i] - oy) / r;
        p[k * 3 + 2] = d[(7 + k * 3) * N + a.i];
      }
      return p;
    });
  }
}

class MediaPipe {
  async init({ model = "full", people = 2 }) {
    let vision;
    try { vision = await import("./vendor/tasks-vision/vision_bundle.mjs"); }
    catch { vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs"); }
    const local = await exists("vendor/tasks-vision/wasm/vision_wasm_internal.js");
    const files = await vision.FilesetResolver.forVisionTasks(local ? "vendor/tasks-vision/wasm"
      : "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
    const name = `pose_landmarker_${model}`;
    const modelAssetPath = await exists(`vendor/${name}.task`) ? `vendor/${name}.task`
      : `https://storage.googleapis.com/mediapipe-models/pose_landmarker/${name}/float16/latest/${name}.task`;
    const make = delegate => vision.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", numPoses: people,
      minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4,
    });
    try { this.lm = await make("GPU"); } catch { this.lm = await make("CPU"); }
    this.ts = 0;
    this.name = `mediapipe ${model}`;
  }
  async detect(source, W, H) {
    this.ts = Math.max(this.ts + 1, Math.round(performance.now()));
    const res = this.lm.detectForVideo(source, this.ts);
    return (res.landmarks || []).map(lm => {
      const p = new Float32Array(51);
      MP_TO_COCO.forEach((m, i) => {
        const l = lm[m], inside = l.x > -0.03 && l.x < 1.03 && l.y > -0.03 && l.y < 1.03;
        p[i * 3] = l.x * W; p[i * 3 + 1] = l.y * H; p[i * 3 + 2] = inside ? (l.visibility ?? 1) : 0;
      });
      return p;
    });
  }
}

export async function createDetector(kind, options) {
  const d = kind === "mediapipe" ? new MediaPipe() : new Yolo();
  await d.init(options);
  return d;
}
