// Interactive WebGL Live2D + Spine 60fps Viewer (Pure Vanilla ES Module)
// Works both locally (`python -m pipeline serve` -> /models/...) and on GitHub Pages
// (streams from CORS-enabled raw.githubusercontent.com with on-the-fly bloom/motion sanitization).

const TRANSPARENT_1X1_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYPgPAAEDAQDABJzQAAAAAElFTkSuQmCC";

const BLOOM_RE = /(?:^|[/_-])bloom(?:[._-]|$)/i;

let live2dRuntimePromise = null;
let spineRuntimePromise = null;

function loadLive2DRuntime() {
  if (!live2dRuntimePromise) {
    live2dRuntimePromise = import("../vendor/live2d-runtime.js");
  }
  return live2dRuntimePromise;
}

function loadSpineRuntime() {
  if (!spineRuntimePromise) {
    spineRuntimePromise = import("../vendor/spine-runtime.js");
  }
  return spineRuntimePromise;
}

function countMotionSegments(curves) {
  let totalSegmentCount = 0;
  let totalPointCount = 0;
  for (const curve of curves || []) {
    const segs = curve.Segments || [];
    for (let pos = 0; pos < segs.length; ) {
      if (pos === 0) {
        totalPointCount += 1;
        pos += 2;
        if (pos >= segs.length) break;
      }
      const segType = segs[pos];
      if (segType === 1) {
        totalPointCount += 3;
        pos += 7;
      } else {
        totalPointCount += 1;
        pos += 3;
      }
      totalSegmentCount += 1;
    }
  }
  return { totalSegmentCount, totalPointCount };
}

function patchMotionJson(motion) {
  motion.Meta = motion.Meta || {};
  motion.Meta.CurveCount = Array.isArray(motion.Curves) ? motion.Curves.length : 0;
  const counts = countMotionSegments(motion.Curves);
  motion.Meta.TotalSegmentCount = counts.totalSegmentCount;
  motion.Meta.TotalPointCount = counts.totalPointCount;
  if (!Array.isArray(motion.UserData)) {
    motion.UserData = [];
    motion.Meta.UserDataCount = 0;
    motion.Meta.TotalUserDataSize = 0;
  }
  return motion;
}

function parseAtlasPages(atlasText) {
  const pages = [];
  let expectPage = true;
  for (const rawLine of atlasText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      expectPage = true;
      continue;
    }
    if (expectPage && !line.includes(":")) {
      pages.push(line);
      expectPage = false;
    }
  }
  return pages;
}

async function urlExists(url) {
  try {
    const res = await fetch(url, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

export class ModelStage {
  constructor(viewportEl, overlayEl, onCallbacks = {}) {
    this.viewport = viewportEl;
    this.overlay = overlayEl;
    this.onCallbacks = onCallbacks;

    this.mode = null; // "live2d" | "spine"
    this.live2dModel = null;
    this.live2dCanvas = null;
    this.spineApp = null;
    this.spineObj = null;

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.baseScale = 1;
    this.baseX = 0;
    this.baseY = 0;
    this.dragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.blobUrls = [];
    this.loadToken = 0;

    this._bindInteractions();
  }

  _bindInteractions() {
    this.viewport.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        this.zoom = Math.max(0.25, Math.min(4.5, this.zoom * factor));
        this._applyTransform();
      },
      { passive: false }
    );

    this.viewport.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.dragStart = { x: e.clientX - this.panX, y: e.clientY - this.panY };
      this.viewport.setPointerCapture(e.pointerId);
    });

    this.viewport.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      this.panX = e.clientX - this.dragStart.x;
      this.panY = e.clientY - this.dragStart.y;
      this._applyTransform();
    });

    const endDrag = () => {
      this.dragging = false;
    };
    this.viewport.addEventListener("pointerup", endDrag);
    this.viewport.addEventListener("pointercancel", endDrag);

    this._resizeObserver = new ResizeObserver(() => this._handleResize());
    this._resizeObserver.observe(this.viewport);
  }

  _handleResize() {
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    if (this.mode === "live2d" && this.live2dCanvas) {
      this.live2dCanvas.width = w;
      this.live2dCanvas.height = h;
      this.baseScale = Math.min(w, h) / 720;
      this.baseX = w / 2;
      this.baseY = h * 0.22;
      this._applyTransform();
    } else if (this.mode === "spine" && this.spineApp?.renderer) {
      this.spineApp.renderer.resize(w, h);
      this.baseX = w / 2;
      this.baseY = h * 0.82;
      this._applyTransform();
    }
  }

  _applyTransform() {
    if (this.mode === "live2d" && this.live2dModel) {
      this.live2dModel.scale = this.baseScale * this.zoom;
      this.live2dModel.x = this.baseX + this.panX;
      this.live2dModel.y = this.baseY + this.panY;
    } else if (this.mode === "spine" && this.spineObj) {
      const s = this.baseScale * this.zoom;
      this.spineObj.scale.set(s, s);
      this.spineObj.x = this.baseX + this.panX;
      this.spineObj.y = this.baseY + this.panY;
    }
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this._applyTransform();
  }

  setOverlay(text) {
    if (!text) {
      this.overlay.classList.add("hidden");
      this.overlay.textContent = "";
    } else {
      this.overlay.textContent = text;
      this.overlay.classList.remove("hidden");
    }
  }

  destroyCurrent() {
    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls = [];

    if (this.live2dModel) {
      try {
        this.live2dModel.destroy(false);
      } catch {
        /* ignore */
      }
      this.live2dModel = null;
    }
    this.live2dCanvas = null;

    if (this.spineApp) {
      try {
        this.spineApp.destroy(true);
      } catch {
        /* ignore */
      }
      this.spineApp = null;
      this.spineObj = null;
    }
    // Remove only canvas children, keep overlay & hint
    for (const canvas of [...this.viewport.querySelectorAll("canvas")]) {
      canvas.remove();
    }
    this.mode = null;
  }

  snapshotPng(filename = "9pets-snapshot.png") {
    const canvas = this.viewport.querySelector("canvas");
    if (!canvas) return false;
    try {
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      return true;
    } catch {
      return false;
    }
  }

  async loadLive2D(info, upstreamRawBase) {
    const token = ++this.loadToken;
    this.destroyCurrent();
    this.setOverlay(this.onCallbacks.loadingText || "Loading Live2D...");

    // 1. Resolve local sanitized model first; fallback to CORS-enabled upstream raw URL
    let modelUrl = "";
    let isUpstream = false;
    if (info.localPath && (await urlExists(info.localPath))) {
      modelUrl = new URL(info.localPath, window.location.href).href;
    } else if (info.upstreamDir && upstreamRawBase) {
      modelUrl = `${upstreamRawBase}/${info.upstreamDir}/${info.entryFile}`;
      isUpstream = true;
    }

    if (!modelUrl) {
      this.setOverlay("Live2D model URL unavailable.");
      return;
    }

    const { Live2DCubismModel } = await loadLive2DRuntime();
    if (token !== this.loadToken) return;

    // Fetch model3.json to extract motion & expression catalog (and sanitize on-the-fly if upstream)
    const rawRes = await fetch(modelUrl);
    if (!rawRes.ok) throw new Error(`HTTP ${rawRes.status} loading model3.json`);
    const modelJson = await rawRes.json();
    const baseDirUrl = modelUrl.slice(0, modelUrl.lastIndexOf("/") + 1);

    let loadTargetUrl = modelUrl;
    const motionList = [];
    const expressionList = [];

    if (isUpstream) {
      // Rewrite relative paths to absolute upstream URLs, neutralize bloom textures preserving indices!
      const fr = modelJson.FileReferences || {};
      if (fr.Moc) fr.Moc = new URL(fr.Moc, baseDirUrl).href;
      if (Array.isArray(fr.Textures)) {
        const nonBloomExists = fr.Textures.some((t) => !BLOOM_RE.test(t));
        fr.Textures = fr.Textures.map((t) => {
          if (nonBloomExists && BLOOM_RE.test(t)) return TRANSPARENT_1X1_DATA_URI;
          return new URL(t, baseDirUrl).href;
        });
      }
      if (fr.Physics) fr.Physics = new URL(fr.Physics, baseDirUrl).href;
      if (fr.Pose) fr.Pose = new URL(fr.Pose, baseDirUrl).href;
      if (Array.isArray(fr.Expressions)) {
        fr.Expressions = fr.Expressions.map((e) => ({
          ...e,
          File: new URL(e.File, baseDirUrl).href,
        }));
      }
      if (fr.Motions && typeof fr.Motions === "object") {
        const patched = {};
        for (const [grp, entries] of Object.entries(fr.Motions)) {
          patched[grp] = (entries || []).map((e) => ({
            ...e,
            File: new URL(e.File, baseDirUrl).href,
          }));
        }
        fr.Motions = patched;
      }
      const blob = new Blob([JSON.stringify(modelJson)], { type: "application/json" });
      loadTargetUrl = URL.createObjectURL(blob);
      this.blobUrls.push(loadTargetUrl);
    }

    // Collect motions & expressions for UI
    const fr = modelJson.FileReferences || {};
    if (fr.Motions && typeof fr.Motions === "object") {
      for (const [grp, entries] of Object.entries(fr.Motions)) {
        (entries || []).forEach((entry, idx) => {
          const fname = String(entry.File || "").split("/").pop().replace(/\.motion3\.json$/i, "");
          motionList.push({
            label: fname || `${grp || "Motion"} #${idx + 1}`,
            group: grp,
            index: idx,
          });
        });
      }
    }
    if (Array.isArray(fr.Expressions)) {
      fr.Expressions.forEach((e) => {
        expressionList.push({ name: e.Name || e.File, file: e.File });
      });
    }

    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(320, Math.round(rect.height));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    this.viewport.prepend(canvas);
    this.live2dCanvas = canvas;
    this.mode = "live2d";

    const cubismCoreUrl = new URL("vendor/live2dcubismcore.min.js", window.location.href).href;
    const model = new Live2DCubismModel(canvas, {
      autoAnimate: true,
      autoInteraction: false,
      tapInteraction: false,
      randomMotion: false,
      cubismCorePath: cubismCoreUrl,
      keepAspect: false,
      premultipliedAlpha: true,
      checkMocConsistency: false,
      enablePhysics: true,
      enableEyeblink: true,
      enableBreath: true,
      enableLipsync: false,
      enableMotion: true,
      enableExpression: true,
      enableMovement: true,
      enablePose: true,
    });

    await model.load(loadTargetUrl);
    if (token !== this.loadToken) {
      model.destroy(false);
      return;
    }

    // Hide debug bone* meshes automatically
    try {
      const renderer = model.getRenderer?.();
      if (renderer?.drawMeshWebGL && model.drawables?.ids) {
        const hidden = new Set();
        for (let i = 0; i < model.drawables.count; i++) {
          const id = String(model.drawables.ids[i]?.s || model.drawables.ids[i] || "");
          if (/^bone\d*$/i.test(id)) hidden.add(i);
        }
        if (hidden.size) {
          const orig = renderer.drawMeshWebGL.bind(renderer);
          renderer.drawMeshWebGL = (cm, idx, ...args) => {
            if (hidden.has(idx)) return;
            return orig(cm, idx, ...args);
          };
        }
      }
    } catch {
      /* ignore optional hook */
    }

    model.centerModel();
    this.baseScale = Math.min(w, h) / 720;
    this.baseX = w / 2;
    this.baseY = h * 0.22;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.live2dModel = model;
    this._applyTransform();

    // Start Idle motion if present
    const idleItem =
      motionList.find((m) => m.group === "Idle") ||
      motionList.find((m) => /idle/i.test(m.label)) ||
      motionList[0];
    if (idleItem) {
      try {
        await model.startMotion(idleItem.group, idleItem.index, 2);
      } catch {
        /* ignore */
      }
    }

    this.setOverlay("");
    if (this.onCallbacks.onReady) {
      this.onCallbacks.onReady({
        kind: "live2d",
        motions: motionList,
        expressions: expressionList,
        activeMotion: idleItem?.label || "",
        playMotion: async (m) => {
          try {
            await model.startMotion(m.group, m.index, 3);
          } catch {
            /* ignore */
          }
        },
        playExpression: async (exp) => {
          try {
            if (typeof model.setExpression === "function") {
              await model.setExpression(exp.name);
            }
          } catch {
            /* ignore */
          }
        },
      });
    }
  }

  async loadSpine(info, upstreamRawBase, isStanding = false) {
    const token = ++this.loadToken;
    this.destroyCurrent();
    this.setOverlay(this.onCallbacks.loadingText || "Loading Spine...");

    let skelUrl = "";
    let atlasUrl = "";
    if (info.localSkel && (await urlExists(info.localSkel))) {
      skelUrl = new URL(info.localSkel, window.location.href).href;
      atlasUrl = new URL(info.localAtlas, window.location.href).href;
    } else if (info.upstreamDir && upstreamRawBase) {
      skelUrl = `${upstreamRawBase}/${info.upstreamDir}/${info.skelFile}`;
      atlasUrl = `${upstreamRawBase}/${info.upstreamDir}/${info.atlasFile}`;
    }

    if (!skelUrl || !atlasUrl) {
      this.setOverlay("Spine model URL unavailable.");
      return;
    }

    const { Application, Assets, Spine } = await loadSpineRuntime();
    if (token !== this.loadToken) return;

    const atlasRes = await fetch(atlasUrl);
    if (!atlasRes.ok) throw new Error(`HTTP ${atlasRes.status} loading .atlas`);
    const atlasText = await atlasRes.text();
    const pages = parseAtlasPages(atlasText);
    const baseDir = atlasUrl.slice(0, atlasUrl.lastIndexOf("/") + 1);
    const imageMap = {};
    for (const page of pages) {
      imageMap[page] = new URL(page, baseDir).href;
    }

    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(320, Math.round(rect.height));

    const app = new Application();
    await app.init({
      width: w,
      height: h,
      backgroundAlpha: 0,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    if (token !== this.loadToken) {
      app.destroy(true);
      return;
    }

    this.viewport.prepend(app.canvas);
    this.spineApp = app;
    this.mode = "spine";

    const key = `sp-${token}`;
    Assets.add({ alias: `${key}-skel`, src: skelUrl });
    Assets.add({ alias: `${key}-atlas`, src: atlasUrl, data: { images: imageMap } });
    await Assets.load([`${key}-skel`, `${key}-atlas`]);
    if (token !== this.loadToken) return;

    const spine = Spine.from({
      skeleton: `${key}-skel`,
      atlas: `${key}-atlas`,
      scale: 1,
      autoUpdate: true,
    });

    const anims = (spine.skeleton.data.animations || []).map((a) => a.name);
    const defaultAnim =
      anims.find((n) => /^idle$/i.test(n)) ||
      anims.find((n) => /idle|stand|b_idle/i.test(n)) ||
      anims[0];
    if (defaultAnim) {
      spine.state.setAnimation(0, defaultAnim, true);
    }

    app.stage.addChild(spine);
    // Compute natural fit scale from setup pose bounds
    spine.update(0.016);
    const bounds = spine.getBounds();
    const bw = Math.max(100, bounds.width || 400);
    const bh = Math.max(100, bounds.height || 400);
    const targetH = isStanding ? h * 0.88 : h * 0.62;
    const targetW = w * 0.78;
    this.baseScale = Math.min(targetW / bw, targetH / bh, isStanding ? 1.0 : 1.6);
    this.baseX = w / 2;
    this.baseY = isStanding ? h * 0.94 : h * 0.78;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.spineObj = spine;
    this._applyTransform();

    this.setOverlay("");
    if (this.onCallbacks.onReady) {
      this.onCallbacks.onReady({
        kind: "spine",
        motions: anims.map((name) => ({ label: name, name })),
        expressions: [],
        activeMotion: defaultAnim || "",
        playMotion: (m) => {
          spine.state.setAnimation(0, m.name, true);
        },
        playExpression: () => {},
      });
    }
  }
}
