// Authentic Reverse: 1999 Live WebGL Spine 4.2 Battle Stage (v4 — Full-Duration Cinema Engine)
// - Monsters LEFT (facing RIGHT) / Player Squad RIGHT (facing LEFT)
// - Real full-length official Spine skill1/skill2/skill3/unique/born/hit/die choreography
// - Smooth 2D Cinema Camera (zoom/pan focus onto caster & targets, Ultimate SceneMask, hitstop, shake)
// - Signature 6-Afflatus multi-stage VFX, Projectile/Beam travel, multi-hit damage cascades,
//   official "uniqueskill" Cut-In Theatre with poetic descArt chant, and upward Storm rain.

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

function localSkillIconUrl(iconFile) {
  if (!iconFile) return "";
  return `assets/skills/${iconFile.replace(/\.[^.]+$/, "")}.webp`;
}

// Lightweight procedural Web Audio SFX (opt-in toggle, zero external assets)
class BattleSfx {
  constructor() {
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
    list.push({
      skelUrl: `${UPSTREAM_CDN_BASE}/${spineRef.dir}/${spineRef.skel}`,
      atlasUrl: `${UPSTREAM_CDN_BASE}/${spineRef.dir}/${spineRef.atlas}`,
    });
    list.push({
      skelUrl: `${UPSTREAM_RAW_BASE}/${spineRef.dir}/${spineRef.skel}`,
      atlasUrl: `${UPSTREAM_RAW_BASE}/${spineRef.dir}/${spineRef.atlas}`,
    });
  }
  return list;
}

function pickAnim(animNames, patterns) {
  for (const pat of patterns) {
    const hit = animNames.find((n) => pat.test(n));
    if (hit) return hit;
  }
  return animNames[0] || null;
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
    this.fxLayer = fxLayerEl;
    this.vfxCanvas = vfxCanvasEl;
    this.vfxCtx = vfxCanvasEl ? vfxCanvasEl.getContext("2d") : null;
    this.onStatus = callbacks.onStatus || (() => {});
    this.onSelectEnemy = callbacks.onSelectEnemy || (() => {});

    this.sfx = new BattleSfx();
    this.sceneKey = "nightwoods";
    this.app = null;
    this.allyUnits = [];
    this.enemyUnits = [];
    this.selectedEnemyIdx = 0;
    this.loadToken = 0;
    this._tickerFn = null;
    this._tweens = [];
    this._particles = [];
    this._vfxEffects = [];
    this._projectiles = [];
    this._raindrops = [];
    this._activeTimers = new Set();

    // Cinema Camera (zoom/pan focus onto caster & targets + SceneMask dim + Impact Flash)
    this._camZoom = 1;
    this._camX = 0;
    this._camY = 0;
    this._targetCamZoom = 1;
    this._targetCamX = 0;
    this._targetCamY = 0;
    this._sceneDim = 0;
    this._targetSceneDim = 0;
    this._screenFlash = 0;
    this._screenFlashColor = "#fff6e5";

    this._shake = 0;
    this._hitstop = 0;
    this._loadedAssets = new Map();
    this._ro = null;
    this._unitOverlays = [];

    this.setScene("nightwoods");
  }

  _sched(fn, ms) {
    const id = setTimeout(() => {
      this._activeTimers.delete(id);
      fn();
    }, Math.max(0, Math.round(ms)));
    this._activeTimers.add(id);
    return id;
  }

  clearPendingActions() {
    for (const id of this._activeTimers) clearTimeout(id);
    this._activeTimers.clear();
    this._setSpotlight(null);
    this._resetCamera();
    if (this.fxLayer) {
      this.fxLayer.classList.remove("cinematic-ult");
      for (const b of this.fxLayer.querySelectorAll(".ult-cutin-banner")) b.remove();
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
    this._initRain();
  }

  _initRain() {
    this._raindrops = [];
    const info = BATTLE_SCENES[this.sceneKey];
    if (!info?.rain) return;
    const w = this.app?.screen?.width || 1280;
    const h = this.app?.screen?.height || 520;
    for (let i = 0; i < 42; i++) {
      this._raindrops.push({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 12 + Math.random() * 20,
        vy: -(60 + Math.random() * 105), // Reverse: 1999 upward-falling "Storm" rain
        alpha: 0.08 + Math.random() * 0.22,
      });
    }
  }

  async ensureApp() {
    if (this.app) return;
    const { Application } = await loadSpineRuntime();
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(480, Math.round(rect.width || 1100));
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
    this._initRain();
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
  }

  resize() {
    if (!this.app || !this.viewport) return;
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(480, Math.round(rect.width || 1100));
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
          autoUpdate: true,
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
    this._tweens = [];
    this._particles = [];
    this._vfxEffects = [];
    this._projectiles = [];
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
      el.style.pointerEvents = "auto";
      el.addEventListener("click", () => {
        this.setSelectedEnemy(idx);
        this.onSelectEnemy(idx);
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
      if (u.hudEl) u.hudEl.classList.toggle("targeted", u.idx === idx);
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

    const [enemyRes, allyRes] = await Promise.all([
      Promise.all(enemyPromises),
      Promise.all(allyPromises),
    ]);
    if (token !== this.loadToken) return;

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

    // IMPORTANT: Measure bounds in idleAnim BEFORE optionally playing born entrance so nobody floats!
    this._layoutUnits();

    if (options.playBorn) {
      this.playBornEntrance(options.speed || 1.25);
    }

    this.onStatus("ready", { alliesLoaded, enemiesLoaded });
  }

  /**
   * Plays every fighter's official `born` Spine entrance choreography after layout is grounded.
   */
  playBornEntrance(speed = 1.35) {
    for (const u of [...this.allyUnits, ...this.enemyUnits]) {
      if (!u.spine || u.dead) continue;
      const bornAnim = u.anims.find((n) => BORN_PATS.some((p) => p.test(n)));
      if (bornAnim && bornAnim !== u.idleAnim) {
        try {
          u.spine.state.timeScale = speed;
          u.spine.state.setAnimation(0, bornAnim, false);
          if (u.idleAnim) {
            const idleTrack = u.spine.state.addAnimation(0, u.idleAnim, true, 0);
            if (idleTrack) idleTrack.timeScale = 1;
          }
        } catch {
          // ignore
        }
      }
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
    // Reverse: 1999 ground plane sits at ~66-69% height so bottom ~30% stays clear for floating cards!
    const groundY = h * 0.675;
    const worldScale = Math.max(0.56, Math.min(0.98, Math.min(h / 740, w / 1380) * 0.94));

    const nEnemies = this.enemyUnits.length;
    const enemyMaxH = nEnemies === 1 ? Math.min(h * 0.44, 340) : Math.min(h * 0.36, 265);
    const enemyScale = nEnemies === 1 ? worldScale * 1.04 : worldScale * 0.92;
    this.enemyUnits.forEach((u, i) => {
      const x =
        nEnemies === 1
          ? w * 0.24
          : w * (0.12 + (i / Math.max(1, nEnemies - 1)) * 0.25);
      const y = groundY + (nEnemies === 1 ? 4 : i % 2 === 0 ? -18 : 14);
      this._placeUnit(u, x, y, enemyScale, enemyMaxH, !u.flipX);
    });

    const nAllies = this.allyUnits.length;
    const allyMaxH = Math.min(h * 0.38, 290);
    // Authentic Reverse: 1999 staggered diagonal perspective on right ground plane
    const allyCoords =
      nAllies === 3
        ? [
            [0.62, -6],
            [0.74, -24],
            [0.86, 12],
          ]
        : [
            [0.57, -2],
            [0.68, -24],
            [0.79, 14],
            [0.90, -10],
          ];
    this.allyUnits.forEach((u, i) => {
      const [xr, dy] = allyCoords[i] || [0.60 + i * 0.10, 0];
      this._placeUnit(u, w * xr, groundY + dy, worldScale, allyMaxH, false);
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
    if (unit.hudEl) unit.hudEl.classList.toggle("is-dead", isDead);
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

  _setSpotlight(activeUnit, dimOthers = 0.65) {
    for (const u of [...this.allyUnits, ...this.enemyUnits]) {
      if (!u.spine || u.dead) continue;
      if (!activeUnit) {
        u.spine.alpha = 1;
        u.spine.zIndex = Math.round(u.visualY || 0);
      } else {
        u.spine.alpha = u === activeUnit ? 1 : dimOthers;
        u.spine.zIndex = u === activeUnit ? 2000 : Math.round(u.visualY || 0);
      }
    }
  }

  _focusCamera(focusX, focusY, zoom, dim = 0) {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this._targetCamZoom = zoom;
    this._targetCamX = (w * 0.5 - focusX) * (zoom - 1) * 0.62;
    this._targetCamY = (h * 0.55 - focusY) * (zoom - 1) * 0.52;
    this._targetSceneDim = dim;
  }

  _resetCamera() {
    this._targetCamZoom = 1;
    this._targetCamX = 0;
    this._targetCamY = 0;
    this._targetSceneDim = 0;
  }

  /**
   * Full-Duration Official Spine + Cinema Camera + Signature Afflatus VFX Choreography.
   * Returns `{ totalMs, impactMs }` based on the REAL loaded Spine `animation.duration`!
   */
  playAction(event, speed = 1) {
    if (!this.app) return { totalMs: 900, impactMs: 300 };
    const isEnemyAct = event.side === "enemy";
    const isUlt = event.skillSlot === "ult";
    const isExtra = event.skillSlot === "extra" || Boolean(event.isExtra);
    const w = this.app.screen.width || 1100;
    const h = this.app.screen.height || 500;
    const effSpeed = Math.max(0.75, Math.min(3, Number(speed) || 1));

    if (!isEnemyAct) {
      const ally = this.allyUnits.find((u) => u.memberIdx === event.actorIdx);
      const targetIdxs = event.targetIdxs?.length ? event.targetIdxs : [this.selectedEnemyIdx];
      const targets = targetIdxs
        .map((ti) => this.enemyUnits.find((e) => e.idx === ti))
        .filter(Boolean);
      const primaryTarget = targets[0] || this.enemyUnits.find((e) => !e.dead) || this.enemyUnits[0];

      const affKey = primaryAffName(event.actorAfflatus || ally?.member?.afflatus);
      const theme = AFF_THEME[affKey] || AFF_THEME.Mineral;

      // 1. Pick real official Spine animation & read its TRUE duration!
      let rawAnimDur = isUlt ? 2.8 : isExtra ? 1.7 : 1.9;
      let chosenAnim = null;
      if (ally?.spine) {
        const pats = isUlt
          ? ULT_PATS
          : isExtra
            ? EXTRA_PATS
            : event.skillSlot === "s2"
              ? SKILL2_PATS
              : SKILL1_PATS;
        chosenAnim = pickAnim(ally.anims, pats);
        if (chosenAnim && chosenAnim !== ally.idleAnim) {
          const d = ally.animDurations?.get(chosenAnim) || rawAnimDur;
          // Play full real animation (clamp rare 7-9s cinematic loops smoothly to 4.2s at 1x so combat stays snappy!)
          rawAnimDur = isUlt ? Math.max(2.1, Math.min(4.2, d)) : Math.max(1.25, Math.min(2.85, d));
          try {
            ally.spine.state.timeScale = effSpeed;
            ally.spine.state.setAnimation(0, chosenAnim, false);
            if (ally.idleAnim) {
              const idleEntry = ally.spine.state.addAnimation(0, ally.idleAnim, true, 0);
              if (idleEntry) idleEntry.timeScale = 1;
            }
          } catch {
            // ignore
          }
        }
      }

      const totalMs = Math.round((rawAnimDur * 1000) / effSpeed);
      const impactRatio = isUlt ? 0.56 : 0.48;
      const impactMs = Math.round(totalMs * impactRatio);

      // 2. Cinema Camera Focus + Spotlight + SceneMask!
      if (ally) {
        this._setSpotlight(ally, isUlt ? 0.35 : 0.68);
        if (isUlt) {
          this.sfx.play("ult");
          if (this.fxLayer) this.fxLayer.classList.add("cinematic-ult");
          this._focusCamera(ally.visualX, ally.visualY - 90, 1.24, 0.55);
          this._triggerUltCutIn(event, ally.member, theme, Math.min(1850, Math.round(totalMs * 0.62)));
          // Sweep camera toward target just before climax hit!
          if (primaryTarget && event.dmgTotal > 0) {
            this._sched(() => {
              this._focusCamera(
                (ally.visualX + primaryTarget.visualX) * 0.48,
                primaryTarget.visualY - 80,
                1.14,
                0.42
              );
            }, Math.round(impactMs * 0.72));
          }
        } else {
          const midX = primaryTarget && event.dmgTotal > 0 ? (ally.visualX * 0.45 + primaryTarget.visualX * 0.55) : ally.visualX;
          this._focusCamera(midX, ally.visualY - 80, 1.08, 0.22);
        }

        // Dash toward enemy for melee / step forward with cast halo for mental & support!
        const distToEnemy = primaryTarget ? primaryTarget.visualX - ally.visualX : -260;
        const dashDx =
          event.dmgTotal > 0
            ? event.dmgType === "reality"
              ? Math.max(-250, Math.min(-85, distToEnemy * 0.44))
              : -64
            : -24;
        this._tweens.push({
          unit: ally,
          t: 0,
          dur: Math.min(rawAnimDur * 0.88, 2.2) / effSpeed,
          dx: dashDx,
          dy: event.dmgTotal > 0 ? -12 : -6,
          curve: "dash",
        });

        // Casting aura sigil at caster's feet on windup!
        this._spawnCastSigil(ally.visualX, ally.visualY - 14, theme, isUlt ? 1.55 : 1.0);

        // Launch traveling Projectile / Energy Beam (`FightTLEventAtkFlyEffect`) right before impact!
        if (event.dmgTotal > 0 && (event.dmgType === "mental" || isUlt) && primaryTarget) {
          const launchDelay = Math.max(80, impactMs - Math.round(280 / effSpeed));
          const hitTargets = targets.length ? targets : [primaryTarget];
          this._sched(() => {
            for (const eu of hitTargets) {
              this._projectiles.push({
                x0: ally.visualX - 30,
                y0: Math.max(70, ally.visualY - 115),
                x1: eu.visualX || w * 0.24,
                y1: Math.max(70, (eu.visualY || h * 0.74) - 108),
                t: 0,
                dur: 0.26 / effSpeed,
                color: theme.primary,
                secondary: theme.secondary,
                isUlt,
              });
            }
          }, launchDelay);
        }
      }

      // 3. Synchronized Impact Climax (multi-hit cascade for Ultimates & multi-target hits!)
      this._sched(() => {
        if (!this.app) return;
        if (event.dmgTotal > 0) {
          const hitTargets = targets.length ? targets : primaryTarget ? [primaryTarget] : [];
          const hitWaves = isUlt ? 3 : event.rank >= 2 || event.genesisDmg > 0 ? 2 : 1;
          const waveWeights = hitWaves === 3 ? [0.25, 0.30, 0.45] : hitWaves === 2 ? [0.42, 0.58] : [1.0];

          waveWeights.forEach((weight, waveIdx) => {
            const subDelay = waveIdx * Math.round(135 / effSpeed);
            this._sched(() => {
              if (!this.app) return;
              const isFinalHit = waveIdx === waveWeights.length - 1;
              this.sfx.play(isFinalHit && (event.isCrit || isUlt) ? "crit" : "hit");

              for (const eu of hitTargets) {
                if (eu.spine && !eu.dead) {
                  const hitAnim = pickAnim(eu.anims, HIT_PATS);
                  if (hitAnim && hitAnim !== eu.idleAnim) {
                    try {
                      eu.spine.state.timeScale = effSpeed;
                      eu.spine.state.setAnimation(0, hitAnim, false);
                      if (eu.idleAnim) {
                        const it = eu.spine.state.addAnimation(0, eu.idleAnim, true, 0);
                        if (it) it.timeScale = 1;
                      }
                    } catch {
                      // ignore
                    }
                  }
                  this._tweens.push({
                    unit: eu,
                    t: 0,
                    dur: 0.28 / effSpeed,
                    dx: isFinalHit ? -24 : -14,
                    dy: -5,
                    flash: true,
                    curve: "recoil",
                  });
                }
                const tx = eu.visualX || w * 0.24;
                const ty = Math.max(70, (eu.visualY || h * 0.74) - 110);
                this._spawnSignatureVfx(
                  tx,
                  ty,
                  theme,
                  event.dmgType,
                  isFinalHit && event.genesisDmg > 0,
                  isUlt && isFinalHit
                );
              }

              if (isFinalHit) {
                if (event.isCrit || isUlt) {
                  this._shake = isUlt ? 14 : 6.5;
                  this._hitstop = isUlt ? 0.075 : 0.042;
                }
                if (isUlt) {
                  this._screenFlash = 0.42;
                  this._screenFlashColor = theme.primary;
                }
              }

              // Spawn crisp damage numbers per target (split cleanly across hit waves & targets!)
              const perTargetTotal = event.dmgTotal / Math.max(1, hitTargets.length);
              const subEv = {
                ...event,
                dmgTotal: Math.max(1, Math.round(perTargetTotal * weight)),
                directDmg: Math.round((event.directDmg / Math.max(1, hitTargets.length)) * weight),
                genesisDmg: isFinalHit ? Math.round(event.genesisDmg / Math.max(1, hitTargets.length)) : 0,
                isCrit: isFinalHit && event.isCrit,
              };
              const fxTarget = hitTargets[waveIdx % hitTargets.length] || hitTargets[0];
              const ex = (fxTarget?.visualX || w * 0.24) + (waveIdx - (hitWaves - 1) * 0.5) * 26 + (Math.random() - 0.5) * 18;
              const ey = Math.max(58, (fxTarget?.visualY || h * 0.74) - 135 - waveIdx * 24);
              this._spawnFloatDom(ex, ey, subEv, isFinalHit);
            }, subDelay);
          });
        } else if (event.healTotal > 0) {
          this.sfx.play("heal");
          for (const au of this.allyUnits) {
            if (au.dead) continue;
            this._spawnSupportVfx(au.visualX, au.visualY - 95, "heal", theme);
          }
          const ax = ally?.visualX || w * 0.74;
          const ay = Math.max(60, (ally?.visualY || h * 0.74) - 125);
          this._spawnSupportDom(ax, ay, `+${Math.round(event.healTotal).toLocaleString()} HP`, "heal");
        } else if (event.buffs?.length) {
          this.sfx.play("heal");
          for (const au of this.allyUnits) {
            if (au.dead) continue;
            this._spawnSupportVfx(au.visualX, au.visualY - 95, "buff", theme);
          }
          const ax = ally?.visualX || w * 0.74;
          const ay = Math.max(60, (ally?.visualY || h * 0.74) - 125);
          this._spawnSupportDom(ax, ay, `✦ ${event.buffs[0]}`, "buff");
        }
      }, impactMs);

      // 4. Clean camera & spotlight release at end of Spine animation!
      this._sched(() => {
        this._setSpotlight(null);
        this._resetCamera();
        if (this.fxLayer) this.fxLayer.classList.remove("cinematic-ult");
      }, Math.max(impactMs + 340, totalMs - 140));

      return { totalMs, impactMs };
    } else {
      // ENEMY (LEFT) executes full Spine attack RIGHT toward Ally (RIGHT)!
      const enemyUnit = this.enemyUnits.find((e) => e.idx === event.actorIdx);
      const targetIdxs = event.targetIdxs?.length ? event.targetIdxs : [0];
      const targets = targetIdxs
        .map((ti) => this.allyUnits.find((a) => a.memberIdx === ti))
        .filter(Boolean);

      let rawAnimDur = isUlt ? 2.2 : 1.5;
      if (enemyUnit?.spine && !enemyUnit.dead) {
        const pats = isUlt ? ULT_PATS : event.skillSlot === "s2" ? SKILL2_PATS : SKILL1_PATS;
        const actAnim = pickAnim(enemyUnit.anims, pats);
        if (actAnim && actAnim !== enemyUnit.idleAnim) {
          const d = enemyUnit.animDurations?.get(actAnim) || rawAnimDur;
          rawAnimDur = Math.max(1.05, Math.min(2.4, d));
          try {
            enemyUnit.spine.state.timeScale = effSpeed;
            enemyUnit.spine.state.setAnimation(0, actAnim, false);
            if (enemyUnit.idleAnim) {
              const it = enemyUnit.spine.state.addAnimation(0, enemyUnit.idleAnim, true, 0);
              if (it) it.timeScale = 1;
            }
          } catch {
            // ignore
          }
        }
        this._setSpotlight(enemyUnit, 0.72);
        this._focusCamera(enemyUnit.visualX + 120, enemyUnit.visualY - 75, 1.07, 0.2);
        this._tweens.push({ unit: enemyUnit, t: 0, dur: (rawAnimDur * 0.75) / effSpeed, dx: 112, dy: -8, curve: "dash" });
      }

      const totalMs = Math.round((rawAnimDur * 1000) / effSpeed);
      const impactMs = Math.round(totalMs * 0.44);

      this._sched(() => {
        if (!this.app) return;
        this.sfx.play("hit");
        for (const au of targets) {
          if (au.spine && !au.dead) {
            const hitAnim = pickAnim(au.anims, HIT_PATS);
            if (hitAnim && hitAnim !== au.idleAnim) {
              try {
                au.spine.state.timeScale = effSpeed;
                au.spine.state.setAnimation(0, hitAnim, false);
                if (au.idleAnim) {
                  const it = au.spine.state.addAnimation(0, au.idleAnim, true, 0);
                  if (it) it.timeScale = 1;
                }
              } catch {
                // ignore
              }
            }
            this._tweens.push({ unit: au, t: 0, dur: 0.28 / effSpeed, dx: 18, dy: -4, flash: true, curve: "recoil" });
          }
          const tx = au.visualX || w * 0.70;
          const ty = Math.max(66, (au.visualY || h * 0.74) - 108);
          this._spawnSignatureVfx(tx, ty, { primary: "#f05e48", secondary: "#ffb394", style: "enemy" }, "enemy", false, isUlt);
        }
        if (event.dmgTotal > 0 && targets[0]) {
          this._shake = isUlt ? 7.5 : 4.5;
          this._spawnSupportDom(
            targets[0].visualX,
            Math.max(54, targets[0].visualY - 128),
            `-${Math.round(event.dmgTotal / Math.max(1, targets.length)).toLocaleString()}`,
            "enemy-dmg"
          );
        }
      }, impactMs);

      this._sched(() => {
        this._setSpotlight(null);
        this._resetCamera();
      }, Math.max(impactMs + 280, totalMs - 100));

      return { totalMs, impactMs };
    }
  }

  _triggerUltCutIn(event, member, theme, durationMs = 1500) {
    if (!this.fxLayer) return;
    for (const old of this.fxLayer.querySelectorAll(".ult-cutin-banner")) old.remove();
    const banner = document.createElement("div");
    banner.className = "ult-cutin-banner";
    banner.style.setProperty("--ult-glow", theme?.primary || "#dbb468");

    const portraitSrc = member?.thumb || event.actorThumb || "";
    const portrait = portraitSrc ? `<img class="ult-cutin-portrait" src="${portraitSrc}" alt="">` : "";
    const cardUrl = localSkillIconUrl(event.skillIcon);
    const cardHtml = cardUrl
      ? `<div class="ult-cutin-card"><img src="${cardUrl}" alt="" onerror="this.style.display='none'"><img class="ult-cutin-frame" src="assets/fight/card-ult.webp" alt=""></div>`
      : "";
    const quoteHtml = event.skillDescArt ? `<div class="ult-cutin-quote">“${event.skillDescArt}”</div>` : "";

    banner.innerHTML = `
      <img class="ult-cutin-clock" src="assets/fight/clock-bg.webp" alt="">
      ${portrait}
      <div class="ult-cutin-text">
        <div class="ult-cutin-script-row">
          <img class="ult-cutin-script" src="assets/fight/ult-script.webp" alt="UNIQUE SKILL">
          <span class="ult-cutin-eyebrow">至终的仪式</span>
        </div>
        <strong>${event.actorNameZh} · ${event.skillNameZh}</strong>
        ${quoteHtml}
      </div>
      ${cardHtml}
    `;
    this.fxLayer.appendChild(banner);
    this._sched(() => banner.remove(), durationMs);
  }

  _spawnCastSigil(x, y, theme, scale = 1) {
    this._vfxEffects.push({
      style: "castSigil",
      x,
      y,
      t: 0,
      dur: 0.65,
      scale,
      color: theme.primary,
      secondary: theme.secondary,
      hasGenesis: false,
    });
  }

  _spawnSignatureVfx(x, y, theme, dmgType, hasGenesis, isUlt) {
    this._vfxEffects.push({
      style: theme.style || (dmgType === "mental" ? "star" : "mineral"),
      x,
      y,
      t: 0,
      dur: isUlt ? 0.88 : 0.56,
      scale: isUlt ? 1.7 : 1.12,
      color: theme.primary,
      secondary: theme.secondary,
      hasGenesis,
      isUlt,
    });
    const count = isUlt ? 34 : 18;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = (95 + Math.random() * 195) * (isUlt ? 1.45 : 1);
      this._particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        r: 2 + Math.random() * 3.2,
        t: 0,
        dur: 0.38 + Math.random() * 0.36,
        color: i % 3 === 0 ? theme.secondary : theme.primary,
      });
    }
  }

  _spawnSupportVfx(x, y, kind, theme) {
    this._vfxEffects.push({
      style: kind,
      x,
      y,
      t: 0,
      dur: 0.68,
      scale: 1.15,
      color: kind === "heal" ? "#7ee09b" : theme?.primary || "#dbb468",
      secondary: "#fff8df",
      hasGenesis: false,
    });
  }

  _spawnFloatDom(x, y, event, emphasize = true) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    const cls = ["float-dmg"];
    if (event.isCrit) cls.push("crit");
    if (event.dmgType === "mental") cls.push("mental");
    if (event.genesisDmg > event.directDmg) cls.push("genesis");
    if (!emphasize) cls.push("sub-hit");
    el.className = cls.join(" ");
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const affTag = emphasize ? (event.affState === "strong" ? " ▲" : event.affState === "weak" ? " ▼" : "") : "";
    const mainVal = Math.round(event.dmgTotal).toLocaleString();
    let html = `${event.isCrit ? '<span class="crit-tag">CRIT</span>' : ""}<span>${mainVal}${affTag}</span>`;
    if (event.genesisDmg > 0 && event.directDmg > 0) {
      html += `<small><img src="assets/fight/icon-genesis.webp" alt="" width="12" height="12">+${Math.round(event.genesisDmg).toLocaleString()}</small>`;
    }
    el.innerHTML = html;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1160);
  }

  _spawnSupportDom(x, y, text, clsName) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    el.className = `float-dmg ${clsName}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1120);
  }

  _update(dt) {
    // Micro-hitstop for heavy Crit / Ultimate impact punch
    if (this._hitstop > 0) {
      this._hitstop = Math.max(0, this._hitstop - dt);
      return;
    }

    // 1. Update unit Spine dashes & recoils
    for (let i = this._tweens.length - 1; i >= 0; i--) {
      const tw = this._tweens[i];
      tw.t += dt;
      const p = Math.min(1, tw.t / tw.dur);
      let ease = Math.sin(p * Math.PI);
      if (tw.curve === "dash") {
        if (p < 0.22) ease = Math.sin((p / 0.22) * (Math.PI / 2));
        else if (p < 0.70) ease = 1.0;
        else ease = Math.cos(((p - 0.70) / 0.30) * (Math.PI / 2));
      }
      const sp = tw.unit.spine;
      if (sp) {
        sp.position.set(tw.unit.baseX + tw.dx * ease, tw.unit.baseY + tw.dy * ease);
        if (tw.flash && !tw.unit.dead) sp.alpha = p < 0.42 ? 0.50 : 1;
      }
      if (p >= 1) {
        if (sp) {
          sp.position.set(tw.unit.baseX, tw.unit.baseY);
          if (!tw.unit.dead) sp.alpha = 1;
        }
        this._tweens.splice(i, 1);
      }
    }

    // 2. Smooth Cinema Camera Spring + Shake!
    const lerp = 1 - Math.exp(-7.5 * dt);
    this._camZoom += (this._targetCamZoom - this._camZoom) * lerp;
    this._camX += (this._targetCamX - this._camX) * lerp;
    this._camY += (this._targetCamY - this._camY) * lerp;
    this._sceneDim += (this._targetSceneDim - this._sceneDim) * lerp;
    if (this._screenFlash > 0) this._screenFlash = Math.max(0, this._screenFlash - dt * 1.9);

    let shakeX = 0;
    let shakeY = 0;
    if (this._shake > 0.1) {
      shakeX = (Math.random() - 0.5) * this._shake;
      shakeY = (Math.random() - 0.5) * this._shake * 0.72;
      this._shake *= Math.pow(0.025, dt);
    } else {
      this._shake = 0;
    }

    if (this.app?.stage) {
      const w = this.app.screen.width;
      const h = this.app.screen.height;
      this.app.stage.pivot.set(w * 0.5, h * 0.5);
      this.app.stage.scale.set(this._camZoom, this._camZoom);
      this.app.stage.position.set(w * 0.5 + this._camX + shakeX, h * 0.5 + this._camY + shakeY);
    }

    // 3. Render SceneMask dim + Upward Storm Rain + Projectiles + Signature 6-Afflatus VFX!
    if (!this.vfxCtx || !this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const ctx = this.vfxCtx;
    ctx.clearRect(0, 0, w, h);

    // SceneMask dramatic vignette during skill / Ultimate focus
    if (this._sceneDim > 0.01) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.55, w * 0.12, w * 0.5, h * 0.55, w * 0.65);
      grad.addColorStop(0, `rgba(10, 8, 12, ${(this._sceneDim * 0.25).toFixed(3)})`);
      grad.addColorStop(1, `rgba(6, 5, 8, ${(this._sceneDim * 0.88).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Upward-falling Reverse: 1999 Storm Rain
    if (this._raindrops.length) {
      ctx.save();
      ctx.lineWidth = 1;
      for (const rd of this._raindrops) {
        rd.y += rd.vy * dt;
        if (rd.y < -rd.len) {
          rd.y = h + rd.len;
          rd.x = Math.random() * w;
        }
        ctx.strokeStyle = `rgba(225, 200, 145, ${rd.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(rd.x, rd.y);
        ctx.lineTo(rd.x + 2, rd.y + rd.len);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Traveling Projectiles / Beams (`FightTLEventAtkFlyEffect`)
    for (let i = this._projectiles.length - 1; i >= 0; i--) {
      const pr = this._projectiles[i];
      pr.t += dt;
      const p = pr.t / pr.dur;
      if (p >= 1) {
        this._projectiles.splice(i, 1);
        continue;
      }
      const x = pr.x0 + (pr.x1 - pr.x0) * p;
      const y = pr.y0 + (pr.y1 - pr.y0) * p - Math.sin(p * Math.PI) * 28;
      const tx = pr.x0 + (pr.x1 - pr.x0) * Math.max(0, p - 0.22);
      const ty = pr.y0 + (pr.y1 - pr.y0) * Math.max(0, p - 0.22) - Math.sin(Math.max(0, p - 0.22) * Math.PI) * 28;
      ctx.save();
      const grad = ctx.createLinearGradient(tx, ty, x, y);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.6, pr.color);
      grad.addColorStop(1, "#ffffff");
      ctx.strokeStyle = grad;
      ctx.lineWidth = pr.isUlt ? 7 : 4.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(x, y, pr.isUlt ? 7 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Signature Afflatus & Skill Multi-Stage VFX
    for (let i = this._vfxEffects.length - 1; i >= 0; i--) {
      const fx = this._vfxEffects[i];
      fx.t += dt;
      const p = fx.t / fx.dur;
      if (p >= 1) {
        this._vfxEffects.splice(i, 1);
        continue;
      }
      const alpha = Math.sin(p * Math.PI);
      ctx.save();
      ctx.translate(fx.x, fx.y);
      ctx.scale(fx.scale, fx.scale);
      ctx.globalAlpha = Math.min(1, alpha * 1.25);

      if (fx.style === "castSigil") {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 34 + p * 34, 10 + p * 8, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, -14 * p, 22 + p * 22, 6 + p * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.style === "star") {
        // Sacred Geometry Equilateral Triangle + Rotating Astrolabe + Starlight Prism Rays!
        const r = 20 + p * 68;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(p * 1.6);
        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
          const px = Math.cos(a) * r * 0.92;
          const py = Math.sin(a) * r * 0.92;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        ctx.rotate(Math.PI);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
          const px = Math.cos(a) * r * 0.65;
          const py = Math.sin(a) * r * 0.65;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else if (fx.style === "intellect") {
        // Electric Dynamo Lightning Arcs + Kinetic Gear Halo!
        const r = 18 + p * 64;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([8, 6]);
        ctx.rotate(p * 2.4);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = 2.6;
        for (let b = 0; b < 3; b++) {
          ctx.beginPath();
          const a0 = b * 2.1 + p * 3;
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a0) * r * 0.5 + 8, Math.sin(a0) * r * 0.5 - 10);
          ctx.lineTo(Math.cos(a0) * r * 1.15, Math.sin(a0) * r * 1.15);
          ctx.stroke();
        }
      } else if (fx.style === "plant") {
        // Alchemical Emerald Sigil + Spiraling Leaf Petals!
        const r = 18 + p * 60;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + p * 2.2;
          ctx.fillStyle = k % 2 === 0 ? fx.color : fx.secondary;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, 9, 4, a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (fx.style === "beast" || fx.style === "enemy") {
        // Blazing Crimson Flame Pillar + Dual Sweeping Claw/Crescent Arcs!
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = (1 - p) * 9 + 2;
        ctx.beginPath();
        ctx.arc(0, 0, 26 + p * 62, -Math.PI * 0.92, -Math.PI * 0.92 + Math.PI * 1.35 * Math.min(1, p * 1.9));
        ctx.stroke();

        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = (1 - p) * 5 + 1;
        ctx.beginPath();
        ctx.arc(0, 0, 16 + p * 46, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 1.15 * Math.min(1, p * 2));
        ctx.stroke();
      } else if (fx.style === "spirit") {
        // Violet-Silver Spectral Cross Cleave + Ghostly Ring!
        const r = 24 + p * 64;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = (1 - p) * 7 + 1.5;
        ctx.beginPath();
        ctx.moveTo(-r, -r * 0.65);
        ctx.lineTo(r, r * 0.65);
        ctx.moveTo(r * 0.85, -r * 0.75);
        ctx.lineTo(-r * 0.85, r * 0.75);
        ctx.stroke();
        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.style === "heal" || fx.style === "buff") {
        // Radiant Rising Pillar + Twin Arcanum Halos!
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 34 - p * 68, 44 + p * 22, 13 + p * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = fx.secondary;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(0, 50 - p * 46, 30 + p * 16, 9 + p * 4, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Mineral / Reality: Heavy Golden Crescent Slash + Ground Monolith Shockwave!
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = (1 - p) * 8.5 + 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 24 + p * 60, -Math.PI * 0.9, -Math.PI * 0.9 + Math.PI * 1.3 * Math.min(1, p * 1.9));
        ctx.stroke();

        ctx.strokeStyle = "#fff8e6";
        ctx.lineWidth = (1 - p) * 4.2;
        ctx.beginPath();
        ctx.moveTo(-58 * (1 - p * 0.2), -42);
        ctx.lineTo(62 * Math.min(1, p * 2.2), 44);
        ctx.stroke();

        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(0, 48, 26 + p * 56, 8 + p * 12, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (fx.hasGenesis) {
        ctx.strokeStyle = "#e6c4ff";
        ctx.lineWidth = 2.4;
        const gr = 18 + p * 58;
        ctx.beginPath();
        ctx.moveTo(0, -gr);
        ctx.lineTo(gr * 0.68, 0);
        ctx.lineTo(0, gr);
        ctx.lineTo(-gr * 0.68, 0);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    for (let i = this._particles.length - 1; i >= 0; i--) {
      const pt = this._particles[i];
      pt.t += dt;
      const p = pt.t / pt.dur;
      if (p >= 1) {
        this._particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 290 * dt;
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - p * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }

    // Brief Ultimate Impact Chromatic Screen Flash
    if (this._screenFlash > 0.01) {
      ctx.globalAlpha = this._screenFlash * 0.45;
      ctx.fillStyle = this._screenFlashColor;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.clearPendingActions();
    if (this._ro) this._ro.disconnect();
    if (this.app) {
      if (this._tickerFn) this.app.ticker.remove(this._tickerFn);
      this.app.destroy(true, { children: true });
      this.app = null;
    }
  }
}
