// Interactive WebGL Live2D + Spine 60fps Viewer (Pure Vanilla ES Module)
// Fast-loading architecture:
// 1. Localhost (`python -m pipeline serve`) loads pre-sanitized `/models/...` directly;
//    online hosts skip wasted `/models/` 404 probes and stream via jsDelivr Edge CDN
//    (Brotli compression shrinks ~12 MB .moc3 -> ~1.1 MB) with automatic GitHub Raw fallback.
// 2. Parallel prefetch (`Promise.all`) of .moc3 + kept textures + Idle motion into RAM Blob URLs
//    eliminates `live2d-renderer`'s internal 30-request sequential waterfall.
// 3. Non-Idle motions and expressions are lazy-loaded on demand when clicked and cached in RAM.

const TRANSPARENT_1X1_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYPgPAAEDAQDABJzQAAAAAElFTkSuQmCC";

const DEFAULT_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master";
const DEFAULT_RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master";
const BLOOM_RE = /(?:^|[/_-])bloom(?:[._-]|$)/i;

const IS_LOCALHOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname || "");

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
  } else {
    motion.Meta.UserDataCount = motion.UserData.length;
    motion.Meta.TotalUserDataSize = motion.UserData.reduce(
      (sum, item) => sum + String(item?.Value || "").length,
      0
    );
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

async function fetchWithFallback(primaryUrl, fallbackUrl) {
  try {
    const res = await fetch(primaryUrl);
    if (res.ok) return { res, usedUrl: primaryUrl };
  } catch {
    /* fallback below */
  }
  if (fallbackUrl && fallbackUrl !== primaryUrl) {
    const res = await fetch(fallbackUrl);
    if (res.ok) return { res, usedUrl: fallbackUrl };
    throw new Error(`HTTP ${res.status} (${fallbackUrl})`);
  }
  throw new Error(`Failed to fetch ${primaryUrl}`);
}

function trackName(name) {
  return String(name || "").split("/").pop().replace(/\.(motion3|exp3)\.json$/i, "").toLowerCase();
}

// A separate Cubism queue per channel keeps the user's preview motion intact.
// Resolve filenames strictly against the loaded model, never against the import path.
function createVoiceTrack(model, cues, entries, prefix, load) {
  if (!cues.length) return null;
  const byName = new Map(entries.map((entry) => [trackName(entry.label || entry.name), entry]));
  const timeline = cues.map((cue) => {
    const name = trackName(cue.name);
    const entry = byName.get(name) || byName.get(prefix + name);
    return { ...cue, entry };
  }).filter((cue) => cue.entry).sort((a, b) => a.at - b.at);
  if (!timeline.length) return null;

  const isFace = prefix === "e_";
  const Manager = (isFace ? model.expressionManager : model.motionManager).constructor;
  const manager = new Manager();
  // Some motion files contain an empty event at t=0. Cubism calls its handler unconditionally.
  manager.setEventCallback(() => {});
  let active;
  let previous = 0;
  let disposed = false;
  // Start fetching this clip's referenced files together. Later cues can then
  // start on the audio clock even when previewing a model over a slow connection.
  const buffers = new Map();
  for (const { entry } of timeline) {
    if (!buffers.has(entry)) buffers.set(entry, load(entry).catch(() => null));
  }
  async function start(cue) {
    const buf = await buffers.get(cue.entry);
    if (!buf || disposed || active !== cue) return;
    const action = isFace
      ? model.loadExpression(buf, buf.byteLength, cue.entry.name)
      : model.loadMotion(buf, buf.byteLength, null);
    if (!action) return;
    if (!isFace) {
      action.setEffectIds(model.eyeBlinkIds, model.lipSyncIds);
      action.setOffsetTime(Math.max(0, previous - cue.at));
    }
    manager.startMotion(action, true);
  }
  return {
    update(time) {
      const next = timeline.findLast((cue) => cue.at <= time);
      const cue = next && (next.end == null || time < next.end) ? next : null;
      if (cue !== active || time < previous) {
        manager.stopAllMotions();
        active = cue;
        if (cue) start(cue).catch(() => {}); // A missing animation must not interrupt audio.
      }
      if (active && !manager.isFinished()) {
        manager.updateMotion(model.model, Math.max(0, time - previous));
      }
      previous = time;
      return active?.entry;
    },
    release() {
      disposed = true;
      manager.release();
    },
  };
}

function createMouthMeter(model, analyser, declaredIds) {
  if (!analyser) return null;
  const { ids, maximumValues, minimumValues } = model.parameters;
  const indices = declaredIds.map((id) => ids.indexOf(id)).filter((idx) => idx !== -1);
  if (!indices.length) {
    ids.forEach((id, index) => {
      if (/^param_?mouth_?open_?y\d*$/i.test(id)) indices.push(index);
    });
  }
  if (!indices.length) return null;
  const samples = new Float32Array(analyser.fftSize);
  let opening = 0;
  return (closed) => {
    analyser.getFloatTimeDomainData(samples);
    let power = 0;
    for (const x of samples) power += x * x;
    const target = Math.max(0, Math.min(1, (Math.sqrt(power / samples.length) - 0.008) * 6));
    opening = closed ? 0 : opening + (target - opening) * (target > opening ? 0.65 : 0.32);
    for (const idx of indices) {
      const min = Math.max(0, minimumValues[idx]);
      model.model.setParameterValueByIndex(idx, min + (maximumValues[idx] - min) * opening);
    }
  };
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
    this.pointers = new Map();
    this.blobUrls = [];
    this.loadToken = 0;
    this._motionCache = new Map();
    this._exprCache = new Map();

    this._bindInteractions();
  }

  _bindInteractions() {
    const points = this.pointers;
    const view = this.viewport;
    const measure = () => {
      const [a, b = a] = points.values();
      return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y) };
    };
    view.addEventListener("wheel", e => {
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1.1 : 1/1.1, e.clientX, e.clientY);
    }, {passive:false});
    view.addEventListener("pointerdown", e => {
      if (e.button !== 0 || points.size >= 2) return;
      const point = {x:e.clientX, y:e.clientY};
      this.tapStart = points.size ? null : point;
      this.didPinch = points.size > 0;
      points.set(e.pointerId,point);
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove", e => {
      if (!points.has(e.pointerId)) return;
      const prev = measure();
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const next = measure();
      if (this.tapStart && Math.hypot(next.x-this.tapStart.x,next.y-this.tapStart.y)>6) this.tapStart = null;
      this.panX += next.x-prev.x;
      this.panY += next.y-prev.y;
      this.zoomBy(prev.distance && next.distance ? next.distance/prev.distance : 1,next.x,next.y);
    });
    const finish = e => {
      if (!points.delete(e.pointerId) || points.size) return;
      if (e.type === "pointerup" && !this.didPinch) {
        if (this.tapStart) this.onCallbacks.onTap?.();
        else this.onCallbacks.onDragEnd?.();
      }
      this.tapStart = null;
    };
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) view.addEventListener(event,finish);
    this._resizeObserver = new ResizeObserver(() => this._handleResize());
    this._resizeObserver.observe(view);
    window.addEventListener("resize", () => this._handleResize());
  }

  zoomBy(factor, clientX, clientY) {
    const rect = this.viewport.getBoundingClientRect();
    const x = clientX == null ? rect.width/2 : clientX-rect.left;
    const y = clientY == null ? rect.height/2 : clientY-rect.top;
    const zoom = Math.max(.25,Math.min(this.maxZoom || 6,this.zoom*factor));
    const ratio = zoom/this.zoom;
    // Cubism measures y from the midpoint. Pixi uses the top edge.
    const originY = this.mode === "live2d" ? rect.height/2 + this.baseY*this._projection() : this.baseY;
    this.panX += (x-this.baseX-this.panX)*(1-ratio);
    this.panY += (y-originY-this.panY)*(1-ratio);
    this.zoom = zoom;
    this._applyTransform();
  }

  _projection() {
    const c = this.live2dCanvas;
    return c && this.live2dModel?.model?.getCanvasWidth() > 1 ? Math.min(1,c.width/c.height) : 1;
  }

  _resolution(w,h) {
    // Supersample standard displays, respect high-density phones and bound GPU memory.
    return Math.min(Math.max(2,window.devicePixelRatio || 1),3,4096/w,4096/h,Math.sqrt(5200000/(w*h)));
  }

  _handleResize() {
    const w = this.viewport.clientWidth, h = this.viewport.clientHeight;
    if (!w || !h) return;
    const resolution = this._resolution(w,h);
    if (this.mode === "live2d" && this.live2dModel) {
      const c = this.live2dCanvas;
      // The bundled renderer sets its drawing buffer back to CSS pixels on load.
      // Update its logical projection first, then allocate the physical buffer.
      if (this.logicalWidth !== w || this.logicalHeight !== h) {
        this.live2dModel.resize();
        this.logicalWidth = w;
        this.logicalHeight = h;
      }
      const width = Math.round(w*resolution), height = Math.round(h*resolution);
      if (c.width !== width) c.width = width;
      if (c.height !== height) c.height = height;
      // Rigs without a mask pass keep the original CSS-sized GL viewport.
      // Cover the actual drawing buffer after changing the canvas dimensions.
      const gl = c.getContext("webgl") || c.getContext("webgl2");
      gl?.viewport(0,0,c.width,c.height);
      this.baseScale = Math.min(w,h)/720;
      this.baseX = w/2;
      this.baseY = h*.22;
      this._applyTransform();
    } else if (this.mode === "spine" && this.spineApp?.renderer && this.spineObj) {
      this.spineApp.renderer.resize(w,h,resolution);
      const {bw,bh,standing} = this.spineFit;
      this.baseScale = Math.min(w*.78/bw,h*(standing ? .88 : .62)/bh,standing?1:1.6);
      this.baseX = w/2;
      this.baseY = h*(standing ? .94 : .78);
      this._applyTransform();
    }
  }

  _applyTransform() {
    if (this.mode === "live2d" && this.live2dModel) {
      this.live2dModel.scale = this.baseScale * this.zoom;
      const c = this.live2dCanvas, projection = this._projection();
      // The Cubism camera's X axis faces left. Keep all gesture math in CSS pixels.
      this.live2dModel.x = c.width/2 - this.panX/projection*(c.width/this.logicalWidth);
      this.live2dModel.y = (this.baseY + this.panY/projection)*(c.height/this.logicalHeight);
    } else if (this.mode === "spine" && this.spineObj) {
      const s = this.baseScale * this.zoom;
      this.spineObj.scale.set(s, s);
      this.spineObj.x = this.baseX + this.panX;
      this.spineObj.y = this.baseY + this.panY;
    }
  }

  fitPortrait(pet) {
    const width = this.logicalWidth, height = this.logicalHeight;
    if (!width || !height) return;
    // Measure the visible silhouette once. Rigs have different amounts of empty
    // space around the character, especially in tall companion windows.
    this.maxZoom = 12;
    this.zoom = .78/this.baseScale;
    this.panX = 0;
    this.panY = height*.34 - this.baseY*this._projection();
    this._applyTransform();
    const side=160, sample=document.createElement("canvas");
    sample.width=sample.height=side;
    const ctx=sample.getContext("2d");
    this.live2dModel.update();
    ctx.drawImage(this.live2dCanvas,0,0,side,side);
    const rgba=ctx.getImageData(0,0,side,side).data;
    let left=side, right=0, top=side, bottom=0;
    for(let i=0;i<side*side;i++){
      if(rgba[4*i+3]<90) continue;
      const x=i%side, y=Math.floor(i/side);
      left=Math.min(x,left); right=Math.max(x,right);
      top=Math.min(y,top); bottom=Math.max(y,bottom);
    }
    if(right-left<5 || bottom-top<8) return;
    const factor=Math.min(3,.91*side/(right-left+1),(pet ? .79 : .87)*side/(bottom-top+1));
    this.zoomBy(factor);
    this.panX+=width*factor*(.5-(left+right+1)/(2*side));
    this.panY+=height*(factor*(.5-(top+bottom+1)/(2*side))+(pet ? .045 : 0));
    this.maxZoom=Math.max(6,this.zoom*4);
    this._applyTransform();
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

  _trackBlobUrl(blob) {
    const url = URL.createObjectURL(blob);
    this.blobUrls.push(url);
    return url;
  }

  destroyCurrent() {
    this.stopVoice();
    this.pointers.clear();
    this.maxZoom = 6;
    this.logicalWidth = this.logicalHeight = 0;
    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls = [];
    this._motionCache.clear();
    this._exprCache.clear();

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

  async _resolveBaseUrls(localRelPath, upstreamDir, fileName, upstreamRawBase, upstreamCdnBase) {
    if (IS_LOCALHOST && localRelPath && (await urlExists(localRelPath))) {
      const full = new URL(localRelPath, window.location.href).href;
      return { primary: full, fallback: full, isLocal: true };
    }
    const cdnBase = upstreamCdnBase || DEFAULT_CDN_BASE;
    const rawBase = upstreamRawBase || DEFAULT_RAW_BASE;
    if (upstreamDir && fileName) {
      const spine = /\.(?:atlas|skel)$/i.test(fileName);
      return {
        primary: `${spine ? rawBase : cdnBase}/${upstreamDir}/${fileName}`,
        fallback: `${spine ? cdnBase : rawBase}/${upstreamDir}/${fileName}`,
        isLocal: false,
      };
    }
    return { primary: "", fallback: "", isLocal: false };
  }

  async _fetchMotionArrayBuffer(primaryUrl, fallbackUrl) {
    const key = primaryUrl;
    if (this._motionCache.has(key)) return this._motionCache.get(key);
    const { res } = await fetchWithFallback(primaryUrl, fallbackUrl);
    const rawJson = await res.json();
    const patched = patchMotionJson(rawJson);
    const buf = new TextEncoder().encode(JSON.stringify(patched)).buffer;
    this._motionCache.set(key, buf);
    return buf;
  }

  async _fetchExpression(entry) {
    if (this._exprCache.has(entry.primaryUrl)) return this._exprCache.get(entry.primaryUrl);
    const { res } = await fetchWithFallback(entry.primaryUrl, entry.fallbackUrl);
    const buf = await res.arrayBuffer();
    this._exprCache.set(entry.primaryUrl, buf);
    return buf;
  }

  stopVoice() {
    this._releaseVoice?.();
    this._releaseVoice = null;
  }

  followVoice({ clip, element, analyser }, ctrl) {
    this.stopVoice();
    const model = this.live2dModel;
    if (ctrl?.kind !== "live2d" || !model || element.ended) return;
    const load = (entry) => this._fetchMotionArrayBuffer(entry.primaryUrl, entry.fallbackUrl);
    const body = createVoiceTrack(model, clip.motion || [], ctrl.motions, "b_", load);
    const face = createVoiceTrack(model, clip.face || [], ctrl.expressions, "e_", (entry) => this._fetchExpression(entry));
    const mouth = createVoiceTrack(model, clip.mouth || [], ctrl.motions, "t_", load);
    const meter = createMouthMeter(model, analyser, ctrl.lipIds);
    if (!body && !face && !mouth && !meter) return;

    // The bundled renderer saves the base pose before expressionController.update
    // and restores it after drawing. Add audio layers only in that transient pose.
    const controller = model.expressionController;
    const update = controller.update;
    controller.update = (dt) => {
      update.call(controller, dt);
      if (element.ended) return;
      try {
        const time = element.currentTime;
        body?.update(time);
        face?.update(time);
        const shape = mouth?.update(time);
        meter?.(element.paused || /bizui/i.test(shape?.label || ""));
      } catch {
        this.stopVoice();
      }
    };
    this._releaseVoice = () => {
      controller.update = update;
      body?.release();
      face?.release();
      mouth?.release();
    };
  }

  async loadProfileLive2D(file) {
    const { resUrl } = await import("./reslib.js");
    // An imported ZIP exposes independent blob URLs, without a common
    // directory. Resolve each model reference by its path in the archive.
    const dir = file.slice(0, file.lastIndexOf("/") + 1);
    return this.loadLive2D({ profileFile: file, resolveFile: rel => resUrl(dir + rel) });
  }

  async loadLive2D(info, upstreamRawBase, upstreamCdnBase) {
    if (info.resourcePath) return this.loadProfileLive2D(info.resourcePath);
    const token = ++this.loadToken;
    this.destroyCurrent();
    const baseMsg = this.onCallbacks.loadingText || "Loading Live2D...";
    this.setOverlay(baseMsg);

    const [{ Live2DCubismModel }, resolved] = await Promise.all([
      loadLive2DRuntime(),
      info.resolveFile
        ? { primary: info.resolveFile(info.profileFile.split("/").pop()), fallback: "", isLocal: true }
        : this._resolveBaseUrls(info.localPath, info.upstreamDir, info.entryFile, upstreamRawBase, upstreamCdnBase),
    ]);
    if (token !== this.loadToken) return;
    if (!resolved.primary) {
      this.setOverlay("Live2D model URL unavailable.");
      return;
    }

    const { res: m3Res } = await fetchWithFallback(resolved.primary, resolved.fallback);
    if (token !== this.loadToken) return;
    const modelJson = await m3Res.json();
    const primaryDir = resolved.primary.slice(0, resolved.primary.lastIndexOf("/") + 1);
    const fallbackDir = resolved.fallback.slice(0, resolved.fallback.lastIndexOf("/") + 1);
    const resolve = info.resolveFile || ((rel, base) => new URL(rel, base).href);

    const fr = modelJson.FileReferences || {};
    const motionList = [];
    const expressionList = [];

    if (fr.Motions && typeof fr.Motions === "object") {
      for (const [grp, entries] of Object.entries(fr.Motions)) {
        (entries || []).forEach((entry, idx) => {
          const relFile = String(entry.File || "");
          const fname = relFile.split("/").pop().replace(/\.motion3\.json$/i, "");
          motionList.push({
            label: fname || `${grp || "Motion"} #${idx + 1}`,
            group: grp,
            index: idx,
            primaryUrl: resolve(relFile, primaryDir),
            fallbackUrl: resolve(relFile, fallbackDir),
          });
        });
      }
    }
    if (Array.isArray(fr.Expressions)) {
      fr.Expressions.forEach((e) => {
        expressionList.push({
          name: e.Name || e.File,
          primaryUrl: resolve(e.File, primaryDir),
          fallbackUrl: resolve(e.File, fallbackDir),
        });
      });
    }

    // Pick ONLY 1 Idle motion for instant first frame (all other motions lazy-load on click!)
    const idleItem =
      motionList.find((m) => m.group === "Idle" && /b_idle/i.test(m.label)) ||
      motionList.find((m) => m.group === "Idle") ||
      motionList.find((m) => /idle/i.test(m.label)) ||
      motionList[0] ||
      null;

    // Parallel prefetch: .moc3 + kept textures + Idle motion (all at once over HTTP/2!)
    const rawTextures = Array.isArray(fr.Textures) ? fr.Textures : [];
    const nonBloomExists = rawTextures.some((t) => !BLOOM_RE.test(t));

    let doneTasks = 0;
    const textureJobs = rawTextures.map((t) => ({
      rel: t,
      skip: !resolved.isLocal && nonBloomExists && BLOOM_RE.test(t),
    }));
    const totalTasks = 1 + textureJobs.filter((j) => !j.skip).length + (idleItem ? 1 : 0);
    const bumpProgress = () => {
      doneTasks += 1;
      if (token === this.loadToken) {
        const pct = Math.min(99, Math.round((doneTasks / Math.max(1, totalTasks)) * 100));
        this.setOverlay(`${baseMsg} (${pct}%)`);
      }
    };

    const fetchBlobUrl = async (relPath) => {
      try {
        const { res } = await fetchWithFallback(
          resolve(relPath, primaryDir),
          resolve(relPath, fallbackDir)
        );
        let blob = await res.blob();
        if (relPath.endsWith(".moc3.gz")) {
          const head = new Uint8Array(await blob.slice(0,2).arrayBuffer());
          if (head[0]===31 && head[1]===139) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
        }
        bumpProgress();
        return this._trackBlobUrl(blob);
      } catch {
        bumpProgress();
        return TRANSPARENT_1X1_DATA_URI;
      }
    };

    const [mocBlobUrl, idleBlobUrl, ...texUrls] = await Promise.all([
      fetchBlobUrl(fr.Moc),
      idleItem
        ? this._fetchMotionArrayBuffer(idleItem.primaryUrl, idleItem.fallbackUrl)
            .then((buf) => {
              bumpProgress();
              return this._trackBlobUrl(new Blob([buf], { type: "application/json" }));
            })
            .catch(() => {
              bumpProgress();
              return "";
            })
        : Promise.resolve(""),
      ...textureJobs.map((j) => (j.skip ? Promise.resolve(TRANSPARENT_1X1_DATA_URI) : fetchBlobUrl(j.rel))),
    ]);
    if (token !== this.loadToken) return;

    // Build minimal fast-boot model3.json referencing RAM Blob URLs!
    const fastModelJson = {
      Version: modelJson.Version || 3,
      FileReferences: {
        Moc: mocBlobUrl,
        Textures: texUrls,
        Physics: fr.Physics ? resolve(fr.Physics, primaryDir) : null,
        Pose: fr.Pose ? resolve(fr.Pose, primaryDir) : null,
        // Put 2 entries pointing to the same RAM idleBlobUrl because live2d-renderer's
        // MotionController.update() hardcodes `startMotion("Idle", 1, ...)` on idle loop!
        Motions: idleBlobUrl ? { Idle: [{ File: idleBlobUrl }, { File: idleBlobUrl }] } : {},
        Expressions: [],
      },
      Groups: modelJson.Groups || [],
      HitAreas: modelJson.HitAreas || [],
    };
    const fastModelUrl = this._trackBlobUrl(
      new Blob([JSON.stringify(fastModelJson)], { type: "application/json" })
    );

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
      enablePan: false, zoomEnabled: false, doubleClickReset: false,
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

    await model.load(fastModelUrl);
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
    this._handleResize();

    if (idleBlobUrl) {
      try {
        await model.startMotion("Idle", 0, 2);
      } catch {
        /* ignore */
      }
    }

    this.setOverlay("");
    if (this.onCallbacks.onReady) {
      this.onCallbacks.onReady({
        kind: "live2d",
        lipIds: modelJson.Groups?.find((g) => g.Name === "LipSync")?.Ids || [],
        motions: motionList,
        expressions: expressionList,
        activeMotion: idleItem?.label || "",
        playMotion: async (m) => {
          try {
            const buf = await this._fetchMotionArrayBuffer(m.primaryUrl, m.fallbackUrl);
            if (token !== this.loadToken || !this.live2dModel) return;
            const motionObj = model.loadMotion(buf, buf.byteLength, null);
            if (motionObj) {
              motionObj.setEffectIds(model.eyeBlinkIds, model.lipSyncIds);
              model.motionManager.startMotionPriority(motionObj, true, 3);
            }
          } catch {
            /* ignore */
          }
        },
        playExpression: async (exp) => {
          try {
            const buf = await this._fetchExpression(exp);
            if (token !== this.loadToken || !this.live2dModel) return;
            const expMotion = model.loadExpression(buf, buf.byteLength, exp.name);
            if (expMotion && model.expressionManager) {
              model.expressionManager.startMotionPriority(expMotion, true, 3);
            }
          } catch {
            /* ignore */
          }
        },
      });
    }
  }

  async loadSpine(info, upstreamRawBase, isStanding = false, upstreamCdnBase = "") {
    const token = ++this.loadToken;
    this.destroyCurrent();
    const baseMsg = this.onCallbacks.loadingText || "Loading Spine...";
    this.setOverlay(baseMsg);

    const asset = (local, file) => {
      if (info.resourceDir) {
        const url = new URL(info.resourceDir + file, window.location.href).href;
        return {primary:url, fallback:url};
      }
      return this._resolveBaseUrls(local, info.upstreamDir, file, upstreamRawBase, upstreamCdnBase);
    };
    const [{ Application, Assets, Spine }, skelResInfo, atlasResInfo] = await Promise.all([
      loadSpineRuntime(),
      asset(info.localSkel,info.skelFile),
      asset(info.localAtlas,info.atlasFile),
    ]);
    if (token !== this.loadToken) return;
    if (!skelResInfo.primary || !atlasResInfo.primary) {
      this.setOverlay("Spine model URL unavailable.");
      return;
    }

    // Fetch .atlas + .skel in parallel!
    const [{ res: atlasRes, usedUrl: usedAtlasUrl }, { usedUrl: usedSkelUrl }] = await Promise.all([
      fetchWithFallback(atlasResInfo.primary, atlasResInfo.fallback),
      fetchWithFallback(skelResInfo.primary, skelResInfo.fallback).then((r) => ({ ...r })),
    ]);
    if (token !== this.loadToken) return;

    const atlasText = await atlasRes.text();
    const pages = parseAtlasPages(atlasText);
    const baseDir = usedAtlasUrl.slice(0, usedAtlasUrl.lastIndexOf("/") + 1);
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
      resolution: this._resolution(w,h),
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
    Assets.add({ alias: `${key}-skel`, src: usedSkelUrl });
    Assets.add({ alias: `${key}-atlas`, src: usedAtlasUrl, data: { images: imageMap } });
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
    spine.update(0.016);
    const bounds = spine.getBounds();
    const bw = Math.max(100, bounds.width || 400);
    const bh = Math.max(100, bounds.height || 400);
    this.spineFit = {bw,bh,standing:isStanding};
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.spineObj = spine;
    this._handleResize();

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
