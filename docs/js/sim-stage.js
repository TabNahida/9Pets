import { actionTiming, createShot, shotTime, blockActors, shotCamera, bodyAnchor, clamp, ramp } from "./battle-direction.js";
import { drawDepth, drawAtmosphere } from "./stage-light.js";
import { mountCutins, syncCutins, removeCutins } from "./cutin-rigs.js";
import { drawSkillEffects } from "./skill-effects.js";
import { loadEffects, resolveTimeline, drawTimeline, damageParts, mountVideo, syncVideo } from "./native-effects.js";

export { actionTiming };

// 9Pets battle stage. Simulation outcomes are authoritative, presentation timing is optional.
const UPSTREAM_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master";
const UPSTREAM_RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master";

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
};

const TYPE_ICON_SRC = {
  attack: "assets/fight/type-attack.webp",
  debuff: "assets/fight/type-debuff.webp",
  buff: "assets/fight/type-buff.webp",
  counter: "assets/fight/type-counter.webp",
  heal: "assets/fight/type-heal.webp",
  channel: "assets/fight/type-channel.webp",
};

const AFF_THEME = {
  Star: { primary: "#84d2ff", secondary: "#f6d98a", glow: "rgba(132, 210, 255, 0.55)", style: "star" },
  Intellect: { primary: "#f2cd6b", secondary: "#7ec5ff", glow: "rgba(242, 205, 107, 0.55)", style: "intellect" },
  Plant: { primary: "#7be39b", secondary: "#d8f59a", glow: "rgba(123, 227, 155, 0.50)", style: "plant" },
  Mineral: { primary: "#e8a85c", secondary: "#fff0cb", glow: "rgba(232, 168, 92, 0.55)", style: "mineral" },
  Beast: { primary: "#f26b4e", secondary: "#ffb969", glow: "rgba(242, 107, 78, 0.58)", style: "beast" },
  Spirit: { primary: "#c79aff", secondary: "#e6dcff", glow: "rgba(199, 154, 255, 0.55)", style: "spirit" },
};

export const BATTLE_SCENES = {
  nightwoods: { img: "assets/fight/scene-nightwoods.webp", rain: true },
  riverside: { img: "assets/fight/scene-riverside.webp", rain: true },
  suitcase: { img: "assets/fight/scene-suitcase.webp", rain: false },
  storm: { img: "assets/fight/scene-storm.webp", rain: true },
};

function primaryAffName(afflatus) {
  if (!afflatus) return "Mineral";
  const raw = String(afflatus).split("&")[0].trim();
  const norm = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  return AFF_THEME[norm] ? norm : "Mineral";
}

// Lightweight procedural Web Audio SFX (opt-in toggle, zero external assets)
class BattleSfx {
  constructor(playEffect) {
    this.playEffect = playEffect;
    this.enabled = false;
    this.ctx = null;
  }
  _ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  play(kind) {
    try {
      if (this.playEffect?.(kind)) return;
      const ctx = this._ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (kind === "card") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.06);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.start(now);
        osc.stop(now + 0.08);
      } else if (kind === "merge") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(587, now);
        osc.frequency.setValueAtTime(880, now + 0.07);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (kind === "hit" || kind === "crit") {
        osc.type = kind === "crit" ? "sawtooth" : "triangle";
        osc.frequency.setValueAtTime(kind === "crit" ? 310 : 190, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
        gain.gain.setValueAtTime(kind === "crit" ? 0.14 : 0.10, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (kind === "ult") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.20);
        osc.frequency.exponentialRampToValueAtTime(165, now + 0.56);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
        osc.start(now);
        osc.stop(now + 0.60);
      } else if (kind === "heal") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.exponentialRampToValueAtTime(784, now + 0.22);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.26);
      }
    } catch {
      // ignore audio errors
    }
  }
}

let spineRuntimePromise = null;
function loadSpineRuntime() {
  if (!spineRuntimePromise) {
    spineRuntimePromise = import("../vendor/spine-runtime.js");
  }
  return spineRuntimePromise;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
function isLocalServer() {
  return LOCAL_HOSTNAMES.has(window.location.hostname);
}

async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

function parseAtlasPages(atlasText) {
  const pages = [];
  for (const raw of atlasText.split(/\r?\n/)) {
    const line = raw.trim();
    if (/\.(png|webp|jpg|jpeg)$/i.test(line) && !line.includes(":")) {
      pages.push(line);
    }
  }
  return pages;
}

const BUNDLED_ENEMY_DIRS = new Set([
  "roles/420401_anliekantuo",
  "roles/410101_shoukabangkelu",
]);

function buildSpineCandidates(spineRef) {
  if (!spineRef) return [];
  const list = [];
  if (spineRef.resourceDir && spineRef.skel && spineRef.atlas) {
    const url=new URL(spineRef.resourceDir,window.location.href);
    list.push({skelUrl:new URL(spineRef.skel,url).href,atlasUrl:new URL(spineRef.atlas,url).href});
  }
  if (spineRef.dir && BUNDLED_ENEMY_DIRS.has(spineRef.dir) && spineRef.skel && spineRef.atlas) {
    const folder = spineRef.dir.split("/").pop();
    list.push({
      skelUrl: new URL(`assets/enemies/${folder}/${spineRef.skel}`, window.location.href).href,
      atlasUrl: new URL(`assets/enemies/${folder}/${spineRef.atlas}`, window.location.href).href,
    });
  }
  if (isLocalServer() && spineRef.localSkel && spineRef.localAtlas) {
    list.push({
      skelUrl: new URL(spineRef.localSkel, window.location.href).href,
      atlasUrl: new URL(spineRef.localAtlas, window.location.href).href,
    });
  }
  if (spineRef.dir && spineRef.skel && spineRef.atlas) {
    // Some atlas files get a 403 from the CDN even when the skeleton is cached.
    list.push({
      skelUrl: `${UPSTREAM_RAW_BASE}/${spineRef.dir}/${spineRef.skel}`,
      atlasUrl: `${UPSTREAM_RAW_BASE}/${spineRef.dir}/${spineRef.atlas}`,
    });
    list.push({
      skelUrl: `${UPSTREAM_CDN_BASE}/${spineRef.dir}/${spineRef.skel}`,
      atlasUrl: `${UPSTREAM_CDN_BASE}/${spineRef.dir}/${spineRef.atlas}`,
    });
  }
  return list;
}

function pickAnim(animNames, patterns) {
  for (const pat of patterns) {
    const hit = animNames.find((n) => pat.test(n));
    if (hit) return hit;
  }
  return patterns === IDLE_PATS ? animNames[0] || null : null;
}

const BORN_PATS = [/^b_born$/i, /^born$/i, /born/i];
const IDLE_PATS = [/^b_idle$/i, /^idle$/i, /b_idle/i, /idle/i, /stand/i];
const SKILL1_PATS = [/^b_skill1$/i, /^skill1$/i, /skill_?1/i, /attack1/i, /attack/i, /skill/i];
const SKILL2_PATS = [/^b_skill2$/i, /^skill2$/i, /skill_?2/i, /attack2/i, /skill1/i, /attack/i];
const EXTRA_PATS = [/^b_skill3$/i, /^skill3$/i, /^innate1$/i, /^skill1_1$/i, /^skill2_1$/i, /^skill2$/i, /^skill1$/i];
const ULT_PATS = [/^b_unique$/i, /^unique$/i, /ult/i, /unique_?1/i, /skill_?3/i, /big/i, /skill2/i, /skill1/i];
const HIT_PATS = [/^b_hit$/i, /^hit$/i, /hurt/i, /damage/i];
const DIE_PATS = [/^b_die$/i, /^die$/i, /dead/i];

function affIconsMarkup(afflatus) {
  if (!afflatus || afflatus === "Neutral") return "";
  if (AFF_ICON_SRC[afflatus]) {
    return `<img class="aff-icon" src="${AFF_ICON_SRC[afflatus]}" alt="" width="13" height="13">`;
  }
  if (afflatus.includes("&")) {
    return afflatus
      .split("&")
      .map((s) => {
        const k = s.trim();
        const norm = k.charAt(0).toUpperCase() + k.slice(1).toLowerCase();
        return AFF_ICON_SRC[norm] ? `<img class="aff-icon" src="${AFF_ICON_SRC[norm]}" alt="" width="13" height="13">` : "";
      })
      .join("");
  }
  return "";
}

export class BattleStage {
  constructor(viewportEl, fxLayerEl, vfxCanvasEl, callbacks = {}) {
    this.viewport = viewportEl;
    this._revealControls = () => {
      if (!this._shot?.ult) return;
      this.viewport.classList.add("show-controls");
      clearTimeout(this._controlsTimer);
      this._controlsTimer = setTimeout(() => this.viewport.classList.remove("show-controls"), 1800);
    };
    for (const type of ["pointermove","pointerdown","keydown"])
      viewportEl.addEventListener(type,this._revealControls);
    this.fxLayer = fxLayerEl;
    this.vfxCanvas = vfxCanvasEl;
    this.vfxCtx = vfxCanvasEl ? vfxCanvasEl.getContext("2d") : null;
    this.onStatus = callbacks.onStatus || (() => {});
    this.onSelectEnemy = callbacks.onSelectEnemy || (() => {});

    this.sfx = new BattleSfx(callbacks.playEffect);
    this.skillTimings = callbacks.skillTimings || {};
    this.sceneKey = "nightwoods";
    this.app = null;
    this.allyUnits = [];
    this.enemyUnits = [];
    this.selectedEnemyIdx = 0;
    this.loadToken = 0;
    this._tickerFn = null;
    this._units = [];
    this._activeTimers = new Set();
    this._reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    this._phase = 0;
    this._camZoom = 1;
    this._camX = this._camY = 0;
    this._set = document.createElement("div");
    this._set.className="battle-set";
    this._depth = document.createElement("canvas");
    this._depth.className="battle-depth";
    this._depthCtx=this._depth.getContext("2d");
    this.viewport.prepend(this._set,this._depth);
    this._loadedAssets = new Map();
    this._ro = null;
    this._unitOverlays = [];

    this.setScene("nightwoods");
  }

  _sched(fn, ms) {
    const timer = { fn, due: performance.now() + Math.max(0, ms) };
    this._activeTimers.add(timer);
    this._arm(timer);
  }

  _arm(timer) {
    timer.id = setTimeout(() => {
      this._activeTimers.delete(timer);
      timer.fn();
    }, Math.max(0, Math.round(timer.due - performance.now())));
  }

  setPaused(paused) {
    if (paused === (this._pausedAt != null)) return;
    this.viewport.classList.toggle("shot-paused", paused);
    if (this._shot?.movie) syncVideo(this._shot,paused);
    if (paused) {
      this._pausedAt = performance.now();
      for (const timer of this._activeTimers) clearTimeout(timer.id);
    } else {
      const delay = performance.now() - this._pausedAt;
      this._pausedAt = null;
      if (this._shot) this._shot.started += delay;
      for (const timer of this._activeTimers) {
        timer.due += delay;
        this._arm(timer);
      }
    }
  }

  clearPendingActions() {
    for (const timer of this._activeTimers) clearTimeout(timer.id);
    this._activeTimers.clear();
    this.setPaused(false);
    this._finishShot(true);
    for (const unit of [...this.allyUnits, ...this.enemyUnits]) {
      if (!unit.spine) continue;
      unit.spine.position.set(unit.baseX, unit.baseY);
      if (!unit.dead && unit.idleAnim) {
        unit.spine.state.timeScale = 1;
        unit.spine.state.setAnimation(0, unit.idleAnim, true);
      }
    }
    if (this.fxLayer) {
      for (const b of this.fxLayer.querySelectorAll(".ritual-title, .phase-banner, .float-dmg")) b.remove();
    }
  }

  setSfxEnabled(enabled) {
    this.sfx.enabled = Boolean(enabled);
  }

  setScene(sceneKey) {
    this.sceneKey = BATTLE_SCENES[sceneKey] ? sceneKey : "nightwoods";
    const info = BATTLE_SCENES[this.sceneKey];
    if (this.viewport) {
      this.viewport.style.setProperty("--arena-bg-img", `url("../${info.img}")`);
    }
  }

  async ensureApp() {
    if (this.app) return;
    const { Application } = await loadSpineRuntime();
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || 1100));
    const h = Math.max(320, Math.round(rect.height || 500));

    const app = new Application();
    await app.init({
      width: w,
      height: h,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preserveDrawingBuffer: true,
    });
    app.canvas.className = "battle-canvas";
    this.viewport.prepend(app.canvas);

    this.app = app;
    this._syncVfxCanvasSize(w, h);
    this._tickerFn = (ticker) => this._update(ticker.deltaMS / 1000);
    app.ticker.add(this._tickerFn);

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.viewport);
  }

  _syncVfxCanvasSize(w, h) {
    if (!this.vfxCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.vfxCanvas.width = Math.round(w * dpr);
    this.vfxCanvas.height = Math.round(h * dpr);
    if (this.vfxCtx) this.vfxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._depth.width=this.vfxCanvas.width;
    this._depth.height=this.vfxCanvas.height;
    this._depthCtx.setTransform(dpr,0,0,dpr,0,0);
  }

  resize() {
    if (!this.app || !this.viewport) return;
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || 1100));
    const h = Math.max(320, Math.round(rect.height || 500));
    this.app.renderer.resize(w, h);
    this._syncVfxCanvasSize(w, h);
    this._layoutUnits();
  }

  async _loadSpineInstance(spineRef, cacheKey) {
    const { Assets, Spine } = await loadSpineRuntime();
    const candidates = buildSpineCandidates(spineRef);
    let lastErr = null;

    for (const cand of candidates) {
      try {
        const skelKey = `${cacheKey}::skel`;
        const atlasKey = `${cacheKey}::atlas`;

        if (!this._loadedAssets.has(cacheKey)) {
          await fetchOk(cand.skelUrl);
          const atlasRes = await fetchOk(cand.atlasUrl);
          const atlasText = await atlasRes.text();
          const pages = parseAtlasPages(atlasText);
          for (const page of pages) {
            const pageUrl = new URL(page, cand.atlasUrl).href;
            await fetchOk(pageUrl);
          }

          if (!Assets.cache.has(skelKey)) {
            Assets.add({ alias: skelKey, src: cand.skelUrl });
          }
          if (!Assets.cache.has(atlasKey)) {
            Assets.add({ alias: atlasKey, src: cand.atlasUrl });
          }
          await Assets.load([skelKey, atlasKey]);
          this._loadedAssets.set(cacheKey, { skelKey, atlasKey });
        }

        const keys = this._loadedAssets.get(cacheKey);
        const spine = Spine.from({
          skeleton: keys.skelKey,
          atlas: keys.atlasKey,
          scale: 1,
          autoUpdate: false,
        });
        const animDurations = new Map();
        const anims = [];
        for (const a of spine.skeleton?.data?.animations || []) {
          anims.push(a.name);
          animDurations.set(a.name, Number(a.duration) || 1.2);
        }
        return { spine, anims, animDurations };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("No valid Spine URL");
  }

  _clearUnits() {
    this.clearPendingActions();
    this._units=[];
    for (const el of this._unitOverlays) el.remove();
    this._unitOverlays = [];

    if (this.app?.stage) {
      const old = this.app.stage.removeChildren();
      for (const child of old) {
        try {
          child.destroy({ children: true });
        } catch {
          // ignore
        }
      }
    }
    this.allyUnits = [];
    this.enemyUnits = [];
  }

  _createUnitHud(side, idx, meta) {
    if (!this.fxLayer) return null;
    const el = document.createElement("div");
    el.className = `unit-hud unit-hud-${side}${side === "enemy" && idx === this.selectedEnemyIdx ? " targeted" : ""}`;
    el.dataset.side = side;
    el.dataset.idx = String(idx);

    const affIcon = affIconsMarkup(meta.afflatus);

    if (side === "enemy") {
      el.innerHTML = `
        <div class="unit-overhead js-overhead">
          <div class="enemy-intent-row js-intent" title="">
            <div class="enemy-intent-card">
              <div class="intent-stars js-intent-stars">★</div>
              <img class="intent-type js-intent-icon" src="assets/fight/type-attack.webp" alt="">
            </div>
          </div>
          <div class="unit-hp-row">
            <span class="unit-aff-diamond">${affIcon}</span>
            <div class="unit-hp-col">
              <div class="unit-hp-track enemy"><div class="unit-hp-fill js-hp" style="width:100%"></div></div>
              <div class="unit-sub-meta">
                <div class="unit-moxie-mini js-moxie"></div>
                <span class="unit-hp-num js-hp-txt">-</span>
              </div>
            </div>
          </div>
        </div>
        <div class="enemy-reticle js-reticle" aria-hidden="true"><span></span></div>
        <div class="unit-fallback js-fb" style="display:none;">
          <div class="battle-fallback-glyph">${(meta.nameZh || "怪").slice(0, 2)}</div>
        </div>
        <img class="unit-ground-ring" src="assets/fight/ring-enemy.webp" alt="">
      `;
      // The visual model is drawn on the canvas. Cover its body, not only the ground ring.
      const target = document.createElement("button");
      target.type = "button";
      target.className = "unit-target";
      target.setAttribute("aria-label", `#${idx + 1} ${meta.nameZh || meta.nameEn || ""}`);
      target.setAttribute("aria-pressed", String(idx === this.selectedEnemyIdx));
      el.appendChild(target);
      el.style.pointerEvents = "auto";
      el.addEventListener("click", () => {
        if (this.onSelectEnemy(idx) !== false) this.setSelectedEnemy(idx);
      });
    } else {
      el.innerHTML = `
        <div class="unit-overhead js-overhead">
          <div class="unit-name-micro">${meta.nameZh}</div>
          <div class="unit-hp-row">
            <span class="unit-aff-diamond">${affIcon}</span>
            <div class="unit-hp-col">
              <div class="unit-hp-track ally">
                <div class="unit-hp-fill js-hp" style="width:100%"></div>
                <div class="unit-shield-fill js-sh" style="width:0%"></div>
              </div>
              <div class="unit-moxie-mini js-moxie"></div>
            </div>
          </div>
        </div>
        <div class="unit-fallback js-fb" style="display:none;">
          <div class="battle-fallback-glyph">${(meta.nameZh || "角").slice(0, 2)}</div>
        </div>
        <img class="unit-ground-ring" src="assets/fight/ring-ally.webp" alt="">
      `;
    }

    this.fxLayer.appendChild(el);
    this._unitOverlays.push(el);
    return el;
  }

  setSelectedEnemy(idx) {
    this.selectedEnemyIdx = idx;
    for (const u of this.enemyUnits) {
      u.hudEl?.classList.toggle("targeted", u.idx === idx);
      u.hudEl?.querySelector(".unit-target")?.setAttribute("aria-pressed", String(u.idx === idx));
    }
  }

  showPhaseBanner(title, subtitle = "") {
    if (!this.fxLayer) return;
    const old = this.fxLayer.querySelector(".phase-banner");
    if (old) old.remove();
    const el = document.createElement("div");
    el.className = "phase-banner";
    el.innerHTML = `<strong>${title}</strong>${subtitle ? `<span>${subtitle}</span>` : ""}`;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 980);
  }

  async loadScene(members, enemies, options = {}) {
    const token = ++this.loadToken;
    this.onStatus("loading", { alliesLoaded: 0, enemiesLoaded: 0 });
    // Load the selected timelines and backplates alongside Pixi startup.
    const sceneEffects=Promise.all(members.map(m=>loadEffects(m.id,m.skinId,this._reduced.matches)));
    await this.ensureApp();
    if (token !== this.loadToken) return;

    this._clearUnits();
    this.selectedEnemyIdx = 0;

    const enemyPromises = enemies.map(async (en, idx) => {
      try {
        const res = await this._loadSpineInstance(en.spine, `enemy_${en.skinId}`);
        return { ok: true, idx, enemy: en, ...res };
      } catch {
        return { ok: false, idx, enemy: en };
      }
    });

    const allyPromises = members.map(async (m, idx) => {
      try {
        const spineRef = m.skinFightSpine || m.fightSpine;
        const res = await this._loadSpineInstance(spineRef, `ally_${m.id}_${m.skinId || "0"}`);
        return { ok: true, idx, member: m, ...res };
      } catch {
        return { ok: false, idx, member: m };
      }
    });

    const [enemyRes, allyRes, effects] = await Promise.all([
      Promise.all(enemyPromises),
      Promise.all(allyPromises),
      sceneEffects,
    ]);
    if (token !== this.loadToken) return;
    this._effects = effects;

    let enemiesLoaded = 0;
    let alliesLoaded = 0;

    for (const r of enemyRes) {
      const hudEl = this._createUnitHud("enemy", r.idx, r.enemy);
      if (r.ok) {
        enemiesLoaded += 1;
        const idleAnim = pickAnim(r.anims, IDLE_PATS);
        if (idleAnim) {
          try {
            r.spine.state.setAnimation(0, idleAnim, true);
          } catch {
            // ignore
          }
        }
        r.spine.update(0.1);
        const lb = r.spine.getLocalBounds();
        const idleHeight = Math.max(150, lb.height || 300);
        const idleBottomOffset = lb.y + lb.height;
        this.app.stage.addChild(r.spine);
        this.enemyUnits.push({
          idx: r.idx,
          enemy: r.enemy,
          spine: r.spine,
          anims: r.anims,
          animDurations: r.animDurations,
          idleAnim,
          idleHeight,
          idleBottomOffset,
          idleWidth: lb.width,
          visualHeight: 240,
          flipX: Boolean(r.enemy.spine?.flipX),
          baseX: 0,
          baseY: 0,
          visualX: 0,
          visualY: 0,
          dead: false,
          hudEl,
        });
      } else {
        if (hudEl) {
          const fb = hudEl.querySelector(".js-fb");
          if (fb) {
            fb.style.display = "flex";
            if (r.enemy.headIcon) {
              const img = document.createElement("img");
              img.src = `${UPSTREAM_CDN_BASE}/singlebg/headicon_monster/${r.enemy.headIcon}`;
              img.className = "fallback-portrait enemy";
              img.onload = () => {
                fb.textContent = "";
                fb.appendChild(img);
              };
            }
          }
        }
        this.enemyUnits.push({
          idx: r.idx,
          enemy: r.enemy,
          spine: null,
          anims: [],
          animDurations: new Map(),
          idleAnim: null,
          flipX: false,
          baseX: 0,
          baseY: 0,
          visualX: 0,
          visualY: 0,
          dead: false,
          hudEl,
        });
      }
    }

    for (const r of allyRes) {
      const hudEl = this._createUnitHud("ally", r.idx, r.member);
      if (r.ok) {
        alliesLoaded += 1;
        const idleAnim = pickAnim(r.anims, IDLE_PATS);
        if (idleAnim) {
          try {
            r.spine.state.setAnimation(0, idleAnim, true);
          } catch {
            // ignore
          }
        }
        r.spine.update(0.1);
        const lb = r.spine.getLocalBounds();
        const idleHeight = Math.max(160, lb.height || 290);
        const idleBottomOffset = lb.y + lb.height;
        this.app.stage.addChild(r.spine);
        this.allyUnits.push({
          memberIdx: r.idx,
          member: r.member,
          spine: r.spine,
          anims: r.anims,
          animDurations: r.animDurations,
          idleAnim,
          idleHeight,
          idleBottomOffset,
          idleWidth: lb.width,
          idleAnchor: bodyAnchor(r.spine),
          visualHeight: 220,
          baseX: 0,
          baseY: 0,
          visualX: 0,
          visualY: 0,
          dead: false,
          hudEl,
        });
      } else {
        if (hudEl) {
          const fb = hudEl.querySelector(".js-fb");
          if (fb) {
            fb.style.display = "flex";
            if (r.member.thumb) {
              const img = document.createElement("img");
              img.src = r.member.thumb;
              img.className = "fallback-portrait ally";
              fb.textContent = "";
              fb.appendChild(img);
            }
          }
        }
        this.allyUnits.push({
          memberIdx: r.idx,
          member: r.member,
          spine: null,
          anims: [],
          animDurations: new Map(),
          idleAnim: null,
          baseX: 0,
          baseY: 0,
          visualX: 0,
          visualY: 0,
          dead: false,
          hudEl,
        });
      }
    }

    this._units=[...this.allyUnits,...this.enemyUnits];
    // IMPORTANT: Measure bounds in idleAnim BEFORE optionally playing born entrance so nobody floats!
    this._layoutUnits();

    if (options.playBorn) {
      this.playBornEntrance(options.speed || 1.25);
    }

    const effectsLoaded=effects.filter(pack=>pack?.atlas).length;
    this.viewport.dataset.effectActors=String(effectsLoaded);
    this.onStatus("ready", { alliesLoaded, enemiesLoaded, effectsLoaded });
  }

  // Apply the entrance speed to its own track, keeping idle at normal speed.
  playBornEntrance(speed = 1.35) {
    for (const u of [...this.allyUnits, ...this.enemyUnits]) {
      if (!u.spine || u.dead) continue;
      this._playOnce(u, pickAnim(u.anims, BORN_PATS), speed);
    }
  }

  /**
   * Places a unit using uniform Reverse: 1999 world scale & native ground pivot (0, 0).
   * Never calls getLocalBounds() during active animations (prevents born/skill shift & prop-width shrinking!).
   */
  _placeUnit(unit, x, y, worldScale, maxHeightPx, faceRight) {
    unit.visualX = x;
    unit.visualY = y;
    const sp = unit.spine;
    const rawH = unit.idleHeight || 290;
    const clampedScale = Math.min(worldScale, maxHeightPx / rawH);
    const visH = Math.round(rawH * clampedScale);
    unit.visualHeight = visH;
    unit.visualWidth = (unit.idleWidth || rawH * .6) * clampedScale;

    if (sp) {
      const dir = faceRight ? -1 : 1;
      sp.scale.set(clampedScale * dir, clampedScale);
      // Reverse: 1999 fight Spines place feet at local origin (0, 0); idleBottomOffset fine-grounds feet
      const bottomOffset = (unit.idleBottomOffset || 0) * clampedScale;
      unit.baseX = x;
      unit.baseY = y - bottomOffset;
      sp.position.set(unit.baseX, unit.baseY);
      sp.zIndex = Math.round(y);
    }
    if (unit.hudEl) {
      unit.hudEl.style.left = `${x}px`;
      unit.hudEl.style.top = `${y}px`;
      unit.hudEl.style.setProperty("--body-height", `${Math.max(visH, 44)}px`);
      const overhead = unit.hudEl.querySelector(".js-overhead");
      if (overhead) {
        overhead.style.bottom = `${Math.max(120, visH + 12)}px`;
      }
      const reticle = unit.hudEl.querySelector(".js-reticle");
      if (reticle) {
        reticle.style.bottom = `${Math.round(visH * 0.48)}px`;
      }
    }
  }

  _layoutUnits() {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // Measurements from two four-member training parties on a 1304 x 600
    // viewport. Keep the spacing proportional to stage height on wide screens.
    const nAllies = this.allyUnits.length;
    const party = nAllies === 4;
    const preview = nAllies === 1;
    const groundY = h * (party ? .65 : .675);
    // Props, actors and authored movement must scale together on a large display.
    const worldScale = Math.min(h / 740, w / 1380) * .94;

    const nEnemies = this.enemyUnits.length;
    // In multi-wave fights the opposing line also has a shared ground plane.
    // Bound each projected silhouette by its lane, including short wide rigs.
    const enemyMaxH = h * (nEnemies === 1 ? (party ? .36 : .44) : .275);
    const enemyScale = nEnemies === 1 ? worldScale * 1.04 : worldScale * 0.92;
    const lane = Math.min(h * .18, w * .25 / Math.max(1,nEnemies-1));
    this.enemyUnits.forEach((u, i) => {
      const x =
        nEnemies === 1
          ? (party ? w * .5 - Math.min(w * .235, h * .245) : w * .24)
          : w * .26 + (i - (nEnemies-1)/2) * lane;
      const y = groundY + h * (nEnemies === 1 ? .007 : i % 2 === 0 ? -.016 : .053);
      const fit = nEnemies === 1 ? enemyScale :
        Math.min(enemyScale, Math.max(lane * 1.28, w * .10) / (u.idleWidth || 180));
      this._placeUnit(u, x, y, fit, enemyMaxH, !u.flipX);
    });

    // Use one scale for the whole squad so short and tall rigs retain their
    // height differences. Narrow layouts need extra room for the HUD.
    // The individual outfit clips use a 16:9 frame. A standing hero takes up
    // roughly a quarter of its height, leaving space above for the effect.
    const allyScale = Math.min(worldScale,party ? h / 1450 : preview ? h / 1200 : worldScale);
    const allyMaxH = h * (party ? .28 : .38);
    const gap = clamp(.14*h/w,.062,.097);
    const front = .5 + Math.min(.245*h/w,.127);
    // Wide four-person formations use the same ground line against one
    // or several enemies. Keep the extra separation on narrow screens.
    const depth = nEnemies===1 ? 0 : nEnemies>=4 ? 1 : 1-ramp(1.34,1.92,w/h);
    const allyCoords =
      preview ? [[.665,0]]
        : nAllies === 2 ? [[.65,-8],[.815,12]]
        : nAllies === 3
        ? [
            [0.62, -6],
            [0.74, -24],
            [0.86, 12],
          ]
        : [
            [front, h*(.012+.071*depth)],
            [front + gap, h*(-.012+.055*depth)],
            [front + gap*2, h*(.017+.078*depth)],
            [front + gap*3, h*(-.008+.049*depth)],
          ];
    this.allyUnits.forEach((u, i) => {
      const [xr, dy] = allyCoords[i] || [0.60 + i * 0.10, 0];
      if (party) u.hudEl?.style.setProperty("--squad-label", Math.round(w*gap*.94)+"px");
      this._placeUnit(u, w * xr, groundY + dy, allyScale, allyMaxH, false);
    });

    this.app.stage.sortableChildren = true;
  }

  syncCombatBars(allyStates, enemyStates) {
    allyStates.forEach((st, idx) => {
      const u = this.allyUnits.find((a) => a.memberIdx === idx);
      if (!u || !u.hudEl) return;
      const hpPct = st.maxHp > 0 ? Math.max(0, Math.min(100, (st.hp / st.maxHp) * 100)) : 0;
      const shPct = st.maxHp > 0 ? Math.max(0, Math.min(100, ((st.shield || 0) / st.maxHp) * 100)) : 0;
      const hpFill = u.hudEl.querySelector(".js-hp");
      const shFill = u.hudEl.querySelector(".js-sh");
      const moxEl = u.hudEl.querySelector(".js-moxie");
      if (hpFill) hpFill.style.width = `${hpPct.toFixed(1)}%`;
      if (shFill) shFill.style.width = `${shPct.toFixed(1)}%`;
      if (moxEl) {
        moxEl.innerHTML = Array.from({ length: 5 }, (_, p) => {
          const filled = p < (st.moxie || 0);
          return `<span class="mox-dot${filled ? (st.moxie >= 5 ? " full" : " on") : ""}"></span>`;
        }).join("");
      }
      this._setDeadVisual(u, st.hp <= 0);
    });

    enemyStates.forEach((st, idx) => {
      const u = this.enemyUnits.find((e) => e.idx === idx);
      if (!u || !u.hudEl) return;
      const hpPct = st.maxHp > 0 ? Math.max(0, Math.min(100, (st.hp / st.maxHp) * 100)) : 0;
      const hpFill = u.hudEl.querySelector(".js-hp");
      const hpTxt = u.hudEl.querySelector(".js-hp-txt");
      const moxEl = u.hudEl.querySelector(".js-moxie");
      if (hpFill) hpFill.style.width = `${hpPct.toFixed(1)}%`;
      if (hpTxt) hpTxt.textContent = st.hp <= 0 ? "KO" : `${Math.round(st.hp).toLocaleString()}`;
      if (moxEl) {
        moxEl.innerHTML = Array.from({ length: 5 }, (_, p) => {
          const filled = p < (st.moxie || 0);
          return `<span class="mox-dot${filled ? (st.moxie >= 5 ? " full" : " on") : ""}"></span>`;
        }).join("");
      }

      const intentWrap = u.hudEl.querySelector(".js-intent");
      const intentIcon = u.hudEl.querySelector(".js-intent-icon");
      const intentStars = u.hudEl.querySelector(".js-intent-stars");
      if (intentWrap && !st.intent) intentWrap.style.display = "none";
      if (intentWrap && st.intent) {
        intentWrap.style.display = st.hp > 0 ? "" : "none";
        intentWrap.title = `${st.intent.nameZh} (${st.intent.mult > 0 ? Math.round(st.intent.mult * 100) + "%" : "辅助"})`;
        if (intentIcon) intentIcon.src = TYPE_ICON_SRC[st.intent.kind] || TYPE_ICON_SRC.attack;
        if (intentStars) intentStars.textContent = st.intent.isUlt ? "✦" : "★".repeat(st.intent.rank || 1);
      }
      this._setDeadVisual(u, st.hp <= 0);
    });
  }

  _setDeadVisual(unit, isDead) {
    if (unit.dead === isDead) return;
    unit.dead = isDead;
    if (unit.hudEl) {
      unit.hudEl.classList.toggle("is-dead", isDead);
      const target = unit.hudEl.querySelector(".unit-target");
      if (target) target.disabled = isDead;
    }
    if (unit.spine) {
      if (isDead) {
        const dieAnim = unit.anims.find((n) => DIE_PATS.some((p) => p.test(n)));
        if (dieAnim) {
          try {
            unit.spine.state.timeScale = 1;
            unit.spine.state.setAnimation(0, dieAnim, false);
          } catch {
            // ignore
          }
        }
        unit.spine.alpha = 0.24;
      } else {
        unit.spine.alpha = 1;
        if (unit.idleAnim) {
          try {
            unit.spine.state.timeScale = 1;
            unit.spine.state.setAnimation(0, unit.idleAnim, true);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  _playOnce(unit, animation, speed, seek=0) {
    if (!unit?.spine || unit.dead || !animation || animation === unit.idleAnim) return;
    try {
      const state = unit.spine.state;
      state.timeScale = 1;
      const entry = state.setAnimation(0, animation, false);
      entry.timeScale = speed;
      entry.trackTime = seek;
      entry.mixDuration = .052 / Math.max(.5,speed);
      if (unit.idleAnim) {
        const idle = state.addAnimation(0, unit.idleAnim, true, 0);
        idle.mixDuration = .12 / Math.max(.5,speed);
        idle.delay = Math.max(.02,entry.animation.duration-.10);
      }
    } catch {
      // A missing or incompatible animation must not prevent the damage event.
    }
  }

  _selectAnimation(caster, event, cue) {
    const names = caster?.anims || [];
    if (event.kind === "dot") return null;
    if (names.includes(cue.animation)) return cue.animation;
    const slot = event.skillSlot;
    if (slot === "ult") {
      if (String(event.actorId) === "3105" && names.includes("unique2")) return "unique2";
      return pickAnim(names, ULT_PATS);
    }
    if (event.isExtra) return pickAnim(names, EXTRA_PATS);
    const base = slot === "s2" ? "skill2" : "skill1";
    // A suffix may be an effect-only channel track. Only use rank variants
    // on actors with no base clip and a complete numbered triplet.
    if (!names.includes(base) && [1,2,3].every(i => names.includes(base+"_"+i))) {
      return base + "_" + (event.rank || 1);
    }
    return pickAnim(names, slot === "s2" ? SKILL2_PATS : SKILL1_PATS);
  }

  playAction(event, speed = 1, hooks = {}) {
    this._finishShot();
    this.fxLayer?.querySelector(".phase-banner")?.remove();
    const enemy = event.side === "enemy";
    const caster = enemy ? this.enemyUnits.find(u => u.idx === event.actorIdx)
      : this.allyUnits.find(u => u.memberIdx === event.actorIdx);
    const native = resolveTimeline(this._effects?.[event.actorIdx],event);
    const override = event.kind === "dot" ? {} :
      event.timing || this.skillTimings[event.timeline] || this.skillTimings[event.skillId] || {};
    const cue = {...native?.cue,...override};
    const anim = this._selectAnimation(caster,event,cue);
    const timing = actionTiming(event,caster?.animDurations?.get(anim),speed,cue);
    const theme = enemy ? {primary:"#ec6745",secondary:"#ffd391",style:"enemy"}
      : AFF_THEME[primaryAffName(event.actorAfflatus || caster?.member?.afflatus)];
    const hits = (event.results || []).map(result => ({
      result,
      unit: enemy ? this.allyUnits.find(u => u.memberIdx === result.targetIdx)
        : this.enemyUnits.find(u => u.idx === result.targetIdx),
    })).filter(t => t.unit && t.result.damage > 0);
    const group = event.skillTarget === "self" ? [caster] : enemy ? this.enemyUnits : this.allyUnits;
    const affected = group.filter(u=>u && !u.dead);
    const opponents = enemy ? this.allyUnits : this.enemyUnits;
    // Conditional attacks can have a target but no simulated damage (e.g.
    // the two branches of 3123's finisher). Still aim the camera and tracks
    // at the marked opponent without manufacturing a damage event.
    const aimed=event.kind==="debuff" || event.kind==="attack" && event.targetIdxs?.length;
    const targets = hits.length ? hits.map(h=>h.unit) : aimed
      ? opponents.filter(u => !u.dead && event.targetIdxs?.includes(enemy ? u.memberIdx : u.idx))
      : affected;
    const s = this._shot = createShot(event,caster,targets,theme,timing,speed,this._reduced.matches);
    if (native) {
      s.native = native;
      if (this.allyUnits.length >= 3 && !s.ult) s.squad = this.allyUnits;
      this.viewport.dataset.timeline = native.name;
      s.beats = native.hits.map(t=>t/native.length*s.end).filter(t=>t<s.hit-.04);
      timing.animationSpeed = s.rate*native.length/s.end;
      if (s.beats.length===native.hits.length-1 && !s.reduced) {
        for (const target of hits) target.parts=damageParts(native,target.result.damage);
      }
      mountVideo(this.fxLayer,s);
      mountCutins(s,this.app.stage);
    }
    this.viewport.classList.add("in-shot");
    this.viewport.classList.toggle("in-ultimate",s.ult);
    this.viewport.classList.toggle("enemy-cast",enemy);
    this.viewport.style.setProperty("--cast-tint",theme.primary);
    if (caster && !s.dot) {
      const schedule = (ms,fn) => this._sched(()=>{ if (this._shot===s) fn(); },ms);
      const toMs = t=>t/native.length*timing.totalMs;
      const start = native?.animations[0]?.start || 0;
      const play = ()=>this._playOnce(caster,anim,timing.animationSpeed);
      if (start) schedule(toMs(start),play);
      else play();
      for (const clip of native?.animations.slice(1) || []) {
        if (caster.anims.includes(clip.name)) {
          schedule(toMs(clip.start),()=>this._playOnce(caster,clip.name,timing.animationSpeed,clip.seek));
        }
      }
      for (const [i,t] of (s.beats || []).entries()) {
        schedule(t/s.rate*1000,()=>{
          this._advanceShot(s,t);
          for (const hit of hits) {
            this._playOnce(hit.unit,pickAnim(hit.unit.anims,HIT_PATS),s.rate);
            if (hit.parts) this._partDamage(s,hit,i);
          }
        });
      }
      if (caster.spine) caster.spine.zIndex=2000;
      if (!enemy) {
        const cues = hooks.cues?.(native) || [];
        const firstVoice = cues.find(c=>c.voice);
        // An effect-only prologue must not steal the later voice's slot.
        // An imported voice offset moves dialogue but never the impact sounds.
        for (const {time, effects, voice} of cues) {
          schedule(toMs(time),()=>{
            for (const id of effects) hooks.effect?.(id);
            if (voice && override.voiceMs==null) hooks.voice?.(voice);
          });
        }
        if (!firstVoice || override.voiceMs!=null) schedule(timing.voiceMs,()=>hooks.voice?.(firstVoice?.voice));
      }
      if (s.ult) {
        if (!native?.sounds.size) this.sfx.play("ult");
        this._styleTitle(s,event);
      }
    }
    this._advanceShot(s,0);
    this._sched(() => {
      if(this._shot!==s) return;
      this._advanceShot(s,s.hit);
      this.viewport.classList.add("at-contact");
      if (hits.length) this._impact(event,hits,s);
      if (s.kind === "debuff") {
        for (const target of s.targets) {
          this._spawnSupportDom(target.x, target.feet-target.height-10,
            event.buffs?.[0] || event.skillNameZh, "debuff");
        }
      } else if (event.healTotal > 0 || (!hits.length && event.buffs?.length)) {
        const heal = event.healTotal > 0;
        this.sfx.play("heal");
        if (caster && !s.theorem) this._spawnSupportDom(s.source.x,s.source.y-s.source.height*.5-14,
          heal ? "+" + Math.round(event.healTotal).toLocaleString() + " HP" : event.buffs[0], heal ? "heal" : "buff");
      }
      s.connected = true;
      hooks.impact?.();
    }, timing.impactMs);
    this._sched(()=>{ if(this._shot===s) this._finishShot(); },timing.totalMs);
    return timing;
  }

  _partDamage(s,hit,i) {
    hit.lastPartTime=s.t;
    if (!hit.stack) {
      hit.stack=document.createElement("div");
      hit.stack.className="hit-stack"+(hit.result.isCrit?" critical":"");
      this.fxLayer.append(hit.stack);
      (s.stacks??=[]).push(hit);
      s.stacks.sort((a,b)=>a.unit.visualX-b.unit.visualX);
    }
    const line=document.createElement("div");
    line.textContent=hit.parts[i].toLocaleString();
    hit.stack.append(line);
    if (hit.stack.childElementCount>5) hit.stack.firstChild.remove();
  }

  _impact(event, targets, s) {
    this.sfx.play(!s.dot && (s.ult || event.isCrit) ? "crit" : "hit");
    const labels=targets.filter(hit=>!hit.parts && !s.enemy)
      .sort((a,b)=>a.unit.visualX-b.unit.visualX);
    const width=this.app.screen.width;
    const lane=Math.min(width/Math.max(1,labels.length),clamp(width*.173,102,264));
    let previous=-Infinity;
    for (const [i,target] of labels.entries()) {
      const u=target.unit;
      const x=this._project(u.visualX+(u.spine ? u.spine.x-u.baseX : 0),0).x;
      target.labelX=clamp(x,Math.max(lane*.5,previous+lane),width-lane*(labels.length-i-.5));
      previous=target.labelX;
    }
    targets.forEach((target,i) => {
      const {result,unit,parts}=target;
      if(!s.dot) this._playOnce(unit,pickAnim(unit.anims || [], HIT_PATS),s.rate);
      const x = unit.visualX+(unit.spine ? unit.spine.x-unit.baseX : 0);
      const y = unit.visualY+(unit.spine ? unit.spine.y-unit.baseY : 0)-unit.visualHeight*1.035-8-(i%2)*34;
      if (s.enemy) {
        const absorbed = result.absorbed ? " · 护盾 " + result.absorbed.toLocaleString() : "";
        const actual = result.hpLoss ?? result.damage;
        this._spawnSupportDom(x, y, "−" + actual.toLocaleString() + absorbed, "enemy-dmg");
      } else if (parts) {
        this._partDamage(s,target,parts.length-1);
        const total=document.createElement("strong");
        total.textContent="TOTAL "+result.damage.toLocaleString();
        target.stack.append(total);
        target.stack.classList.add("float-dmg");
        this.fxLayer.append(target.stack);
        this._sched(()=>target.stack.remove(),Math.min(1350,1350/s.rate));
      } else {
        this._spawnFloatDom(x, y, {
          dmgTotal: result.damage, directDmg: result.direct, genesisDmg: result.genesis,
          isCrit: result.isCrit, affState: result.affState, dmgType: event.dmgType, kind: event.kind,
          labelX:labels.length>1 ? target.labelX : null,lane,
        });
      }
    });
  }

  _styleTitle(s,event) {
    if(!this.fxLayer) return;
    const el = s.title = document.createElement("div");
    el.className="ritual-title";
    const byline=document.createElement("div"), name=document.createElement("strong");
    const en=document.documentElement.lang.startsWith("en");
    byline.textContent=en ? event.actorNameEn || event.actorNameZh : event.actorNameZh;
    name.textContent=event.skillNameZh;
    el.append(byline,name);
    this.fxLayer.append(el);
  }

  _advanceShot(s,time) {
    const delta=Math.max(0,time-s.t)/s.rate;
    s.t=Math.max(time,s.t);
    const {width:w,height:h}=this.app.screen;
    // The camera must read the same pose that will be drawn in this frame.
    if (delta>0) for (const unit of this._units) unit.spine?.update(delta);
    blockActors(s,w,h);
    const cam=s.camera=shotCamera(s);
    this._camZoom=cam.zoom;
    this._camX=cam.x;
    this._camY=cam.y;
    syncCutins(s);
    syncVideo(s,this._pausedAt!=null);
    this.viewport.classList.toggle("movie-playing", Number(s.movie?.style.opacity) > .04);
    const stacks=s.stacks||[];
    const gap=Math.min(w/Math.max(1,stacks.length),clamp(w*.185,118,275));
    let prevX=-Infinity;
    for (let i=0;i<stacks.length;i++) {
      const {unit,stack,lastPartTime}=stacks[i];
      const p=this._project(unit.visualX+(unit.spine ? unit.spine.x-unit.baseX : 0),
        unit.visualY+(unit.spine ? unit.spine.y-unit.baseY : 0)-unit.visualHeight*.89);
      // Leave the target's face clear. Narrow screens have headroom above
      // the rig, wide shots have an open lane towards the middle.
      const narrow=h>w;
      const y=clamp(p.y-h*(narrow ? .091 : .074),h*.24,h*.6);
      // An early hit may be followed by a long cut back to the caster.
      // Avoid pinning detached damage numbers to the edge during the cut.
      const stale=!stack.classList.contains("float-dmg") && (s.t-lastPartTime>.96 || unit.spine?.visible===false);
      stack.style.visibility=stale || p.x<0 || p.x>w ? "hidden" : "";
      // Leave a separate column for each target even if a group converges.
      const offset=narrow || stacks.length>1 ? 0 :
        clamp((.5-p.x/w)*4,-1,1)*Math.min(w*.16,unit.visualWidth*.5*cam.zoom+gap*.33);
      const x=clamp(p.x+offset,Math.max(prevX+gap,gap*.5),w-gap*(stacks.length-i-.5));
      stack.style.left=x+"px";
      stack.style.setProperty("--hit-size",Math.min(42,h*.049,gap*.16)+"px");
      prevX=x;
      stack.style.top=y+"px";
    }
    if (s.title) {
      const titleEnd=Math.min(1.74,s.hit);
      s.title.style.opacity=ramp(0,.13,s.t)*(1-ramp(titleEnd*.71,titleEnd,s.t));
    }
    for(const u of this._units) {
      const sp=u.spine;
      if (!sp) continue;
      const participant=u===s.caster || s.units.includes(u);
      if(!u.dead){
        const dim=u===s.caster ? 0 : !participant ? (s.ult ? 1 : .22) : .18*(1-s.travel);
        // Alpha on a Spine rig exposes covered face parts. Light each rig
        // as a solid silhouette, then cut it out of the solo shot entirely.
        let shade=s.dot || s.reduced ? 0 : dim*s.intensity;
        sp.visible=shade<.98;
        if (s.mask && !s.reduced && !s.dot) {
          const ally=!!u.member;
          const mode=ally ? s.mask.allies : s.mask.opponents;
          const replacement=u===s.caster && s.replacement;
          // Type 13 selects the full team, caster, marked targets or a
          // separate animated rig. A missing replacement keeps its caster.
          sp.visible=!!replacement || mode===1 || (mode===2 && (ally ? u===s.caster : participant))
            || (mode===4 && participant) || (mode===3 && u!==s.caster);
          if (u===s.caster && mode===0 && s.mask.opponents===0 &&
              !s.native.plates?.length && !s.native.layers.some(l=>l.type===7 && s.clock>=l.start && s.clock<l.start+l.dur)) {
            sp.visible=true;
          }
          shade=0;
        }
        sp.tint=Math.round(255-218*shade)*0x010101;
      }
    }
  }

  _finishShot(cancelled = false) {
    const s=this._shot;
    if(!s) return;
    if (!cancelled) this._advanceShot(s,s.end);
    syncVideo(s,true,true);
    removeCutins(s);
    for (const {stack} of s.stacks || []) stack.remove();
    s.title?.remove();
    this._shot=null;
    delete this.viewport.dataset.timeline;
    this.viewport.classList.remove("in-shot","in-ultimate","enemy-cast","at-contact","movie-playing");
    for(const u of this._units) {
      const sp=u.spine;
      if (!sp) continue;
      sp.position.set(u.baseX,u.baseY);
      sp.zIndex=Math.round(u.visualY);
      sp.tint=0xffffff;
      sp.visible=true;
      if (!u.dead) sp.alpha=1;
    }
    this._camZoom=1;
    this._camX=this._camY=0;
    this._frame(0);
  }

  _project(x, y) {
    if (!this.app) return { x, y };
    const { width, height } = this.app.screen;
    return {
      x: width / 2 + (x - width / 2) * this._camZoom + this._camX,
      y: height / 2 + (y - height / 2) * this._camZoom + this._camY,
    };
  }

  _spawnFloatDom(x, y, event) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    const cls = ["float-dmg"];
    if (event.isCrit) cls.push("crit");
    if (event.dmgType === "mental") cls.push("mental");
    if (event.genesisDmg > event.directDmg) cls.push("genesis");
    if (event.kind === "dot") cls.push("dot-tick");
    el.className = cls.join(" ");
    const pos = this._project(x, y);
    el.style.left = (event.labelX ?? clamp(pos.x,52,this.app.screen.width-52))+"px";
    el.style.top = clamp(pos.y,Math.min(142,this.app.screen.height*.3),this.app.screen.height*.66)+"px";

    const affTag = event.affState === "strong" ? " ▲" : event.affState === "weak" ? " ▼" : "";
    const mainVal = Math.round(event.dmgTotal).toLocaleString();
    if (event.labelX!=null) {
      const fit=event.lane/(.67*(mainVal.length+affTag.length)+.8);
      el.style.fontSize=Math.min(fit,this.app.screen.width*(event.isCrit?.046:.0345)+3,65)+"px";
    }
    let html = `${event.isCrit ? '<span class="crit-tag">CRIT</span>' : ""}<span>${mainVal}${affTag}</span>`;
    if (event.genesisDmg > 0 && event.directDmg > 0) {
      html += `<small><img src="assets/fight/icon-genesis.webp" alt="" width="12" height="12">含 ${Math.round(event.genesisDmg).toLocaleString()}</small>`;
    }
    el.innerHTML = html;
    this.fxLayer.appendChild(el);
    const ms = Math.min(1080,Math.max(330,(this._shot.end-this._shot.hit)*1000/this._shot.rate));
    el.style.animationDuration=ms+"ms";
    this._sched(()=>el.remove(),ms);
  }

  _spawnSupportDom(x, y, text, clsName) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    el.className = `float-dmg ${clsName}`;
    const pos = this._project(x, y);
    el.style.left = clamp(pos.x,52,this.app.screen.width-52)+"px";
    el.style.top = clamp(pos.y,Math.min(142,this.app.screen.height*.3),this.app.screen.height*.66)+"px";
    el.textContent = text;
    this.fxLayer.appendChild(el);
    const ms = Math.min(1080,Math.max(330,(this._shot.end-this._shot.hit)*1000/this._shot.rate));
    el.style.animationDuration=ms+"ms";
    this._sched(()=>el.remove(),ms);
  }

  _update(dt) {
    if (this._pausedAt != null) return;
    const s=this._shot;
    if(s) {
      // Do not move past the contact pose until the simulation callback ran.
      const t=shotTime(s,performance.now());
      this._advanceShot(s,s.connected?t:Math.min(s.hit,t));
    } else {
      for (const u of this._units) u.spine?.update(dt);
    }
    this._frame(dt);
  }

  _frame(dt) {
    if(!this.app) return;
    const {width:w,height:h}=this.app.screen;
    const s=this._shot, z=this._camZoom;
    const stage=this.app.stage;
    stage.pivot.set(w*.5,h*.5);
    stage.scale.set(z,z);
    stage.position.set(w*.5+this._camX,h*.5+this._camY);

    // The distant painted set moves more slowly than the foreground; restrict
    // its travel to the overscan area even during a close-up on a flank.
    const bgScale=1.012+(z-1)*.38;
    const bx=clamp(this._camX*.31,-w*(bgScale-1)*.49,w*(bgScale-1)*.49);
    const by=clamp(this._camY*.34,-h*(bgScale-1)*.49,h*(bgScale-1)*.49);
    this._set.style.transform="translate3d("+bx+"px,"+by+"px,0) scale("+bgScale+")";
    for (const u of this._units) {
      if (!u.hudEl) continue;
      const dx = u.spine ? u.spine.x - u.baseX : 0;
      const dy = u.spine ? u.spine.y - u.baseY : 0;
      const p = this._project(u.visualX + dx, u.visualY + dy);
      u.hudEl.style.translate = (p.x-u.visualX).toFixed(1)+"px "+(p.y-u.visualY).toFixed(1)+"px";
    }
    const ctx=this.vfxCtx;
    if(!ctx) return;
    ctx.clearRect(0,0,w,h);
    drawDepth(this._depthCtx,w,h,s,this._units,(x,y)=>this._project(x,y),z);
    if (s) {
      for (const layer of s.native ? [this._depthCtx,ctx] : [ctx]) {
        layer.save();
        layer.translate(w/2+this._camX,h/2+this._camY);
        layer.scale(z,z);
        layer.translate(-w/2,-h/2);
        if (layer===ctx) drawSkillEffects(ctx,s);
        drawTimeline(layer,s,layer!==ctx);
        layer.restore();
      }
    }
    if (!this._reduced.matches) {
      this._phase+=dt;
      drawAtmosphere(ctx,w,h,s,this._phase,BATTLE_SCENES[this.sceneKey]);
    }
  }

  destroy() {
    clearTimeout(this._controlsTimer);
    for (const type of ["pointermove","pointerdown","keydown"])
      this.viewport.removeEventListener(type,this._revealControls);
    this.clearPendingActions();
    this._set.remove();
    this._depth.remove();
    if (this._ro) this._ro.disconnect();
    if (this.app) {
      if (this._tickerFn) this.app.ticker.remove(this._tickerFn);
      this.app.destroy(true, { children: true });
      this.app = null;
    }
  }
}
