// Authentic Reverse: 1999 Live WebGL Spine 4.2 Battle Stage (v3 — Cinematic Choreography)
// - Monsters LEFT (facing RIGHT) / Player Squad RIGHT (facing LEFT)
// - Official battleground scenes + subtle upward-falling "Storm" raindrops
// - Multi-phase combat choreography: Spotlight -> Dash -> Timed Impact -> Micro-Hitstop -> Layered VFX -> Recoil -> Return
// - Optional Web Audio API procedural SFX (zero external audio files, safe offline/headless)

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

export const BATTLE_SCENES = {
  nightwoods: { img: "assets/fight/scene-nightwoods.webp", rain: true },
  riverside: { img: "assets/fight/scene-riverside.webp", rain: true },
  suitcase: { img: "assets/fight/scene-suitcase.webp", rain: false },
  storm: { img: "assets/fight/scene-storm.webp", rain: true },
};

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
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.18);
        osc.frequency.exponentialRampToValueAtTime(165, now + 0.50);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
        osc.start(now);
        osc.stop(now + 0.55);
      } else if (kind === "heal") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.exponentialRampToValueAtTime(784, now + 0.2);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.24);
      }
    } catch {
      // ignore audio context errors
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

const IDLE_PATS = [/^b_idle$/i, /^idle$/i, /b_idle/i, /idle/i, /stand/i];
const SKILL1_PATS = [/^b_skill1$/i, /^skill1$/i, /skill_?1/i, /attack1/i, /attack/i, /skill/i];
const SKILL2_PATS = [/^b_skill2$/i, /^skill2$/i, /skill_?2/i, /attack2/i, /skill1/i, /attack/i];
const ULT_PATS = [/^b_unique$/i, /^unique$/i, /ult/i, /skill_?3/i, /big/i, /skill2/i, /skill1/i];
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
    this._raindrops = [];
    this._shake = 0;
    this._hitstop = 0;
    this._loadedAssets = new Map();
    this._ro = null;
    this._unitOverlays = [];

    this.setScene("nightwoods");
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
    const w = this.app?.screen?.width || 1100;
    const h = this.app?.screen?.height || 390;
    for (let i = 0; i < 34; i++) {
      this._raindrops.push({
        x: Math.random() * w,
        y: Math.random() * h,
        len: 10 + Math.random() * 18,
        vy: -(55 + Math.random() * 95), // Reverse: 1999 upward-falling "Storm" rain!
        alpha: 0.08 + Math.random() * 0.22,
      });
    }
  }

  async ensureApp() {
    if (this.app) return;
    const { Application } = await loadSpineRuntime();
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(460, Math.round(rect.width || 960));
    const h = Math.max(320, Math.round(rect.height || 390));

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
    if (!this.app) return;
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(380, Math.round(rect.width || 960));
    const h = Math.max(280, Math.round(rect.height || 390));
    this.app.renderer.resize(w, h);
    this._syncVfxCanvasSize(w, h);
    this._layoutUnits();
  }

  async _loadSpineInstance(spineRef, cacheKey) {
    const { Assets, Spine } = await loadSpineRuntime();
    const candidates = buildSpineCandidates(spineRef);
    let lastErr = null;

    for (let i = 0; i < candidates.length; i++) {
      const { skelUrl, atlasUrl } = candidates[i];
      const key = `sim3_${cacheKey}_${i}`;
      try {
        if (!this._loadedAssets.has(key)) {
          const [atlasRes, skelCheck] = await Promise.all([fetchOk(atlasUrl), fetchOk(skelUrl)]);
          await skelCheck.arrayBuffer();
          const atlasText = await atlasRes.text();
          const pages = parseAtlasPages(atlasText);
          const baseDir = atlasUrl.slice(0, atlasUrl.lastIndexOf("/") + 1);
          const imageMap = {};
          for (const page of pages) {
            imageMap[page] = new URL(page, baseDir).href;
          }
          Assets.add({ alias: `${key}-skel`, src: skelUrl });
          Assets.add({ alias: `${key}-atlas`, src: atlasUrl, data: { images: imageMap } });
          await Assets.load([`${key}-skel`, `${key}-atlas`]);
          this._loadedAssets.set(key, true);
        }
        const spine = Spine.from({
          skeleton: `${key}-skel`,
          atlas: `${key}-atlas`,
          scale: 1,
          autoUpdate: true,
        });
        const anims = (spine.skeleton?.data?.animations || []).map((a) => a.name);
        return { spine, anims };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("No valid Spine URL");
  }

  _clearUnits() {
    this._tweens = [];
    this._particles = [];
    this._vfxEffects = [];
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
      const frameSrc =
        meta.tier === "raid"
          ? "assets/fight/intent-boss.webp"
          : meta.tier === "limbo"
            ? "assets/fight/intent-elite.webp"
            : "assets/fight/intent-common.webp";
      el.innerHTML = `
        <div class="enemy-intent-badge js-intent" title="">
          <img class="intent-ring" src="${frameSrc}" alt="">
          <img class="intent-type js-intent-icon" src="assets/fight/type-attack.webp" alt="">
        </div>
        <div class="unit-fallback js-fb" style="display:none;">
          <div class="battle-fallback-glyph">${(meta.nameZh || "怪").slice(0, 2)}</div>
        </div>
        <img class="unit-ground-ring" src="assets/fight/ring-enemy.webp" alt="">
        <div class="unit-bar-plate">
          <div class="unit-bar-name">${affIcon}<span>${meta.nameZh}</span></div>
          <div class="unit-hp-track enemy"><div class="unit-hp-fill js-hp" style="width:100%"></div></div>
          <div class="unit-hp-num js-hp-txt">-</div>
        </div>
      `;
      el.style.pointerEvents = "auto";
      el.addEventListener("click", () => {
        this.setSelectedEnemy(idx);
        this.onSelectEnemy(idx);
      });
    } else {
      el.innerHTML = `
        <div class="unit-fallback js-fb" style="display:none;">
          <div class="battle-fallback-glyph">${(meta.nameZh || "角").slice(0, 2)}</div>
        </div>
        <img class="unit-ground-ring" src="assets/fight/ring-ally.webp" alt="">
        <div class="unit-bar-plate">
          <div class="unit-bar-name">${affIcon}<span>${meta.nameZh}</span></div>
          <div class="unit-hp-track ally">
            <div class="unit-hp-fill js-hp" style="width:100%"></div>
            <div class="unit-shield-fill js-sh" style="width:0%"></div>
          </div>
          <div class="unit-moxie-mini js-moxie"></div>
        </div>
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
    setTimeout(() => el.remove(), 950);
  }

  async loadScene(members, enemies) {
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
        this.app.stage.addChild(r.spine);
        this.enemyUnits.push({
          idx: r.idx,
          enemy: r.enemy,
          spine: r.spine,
          anims: r.anims,
          idleAnim,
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
        this.app.stage.addChild(r.spine);
        this.allyUnits.push({
          memberIdx: r.idx,
          member: r.member,
          spine: r.spine,
          anims: r.anims,
          idleAnim,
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

    this._layoutUnits();
    this.onStatus("ready", { alliesLoaded, enemiesLoaded });
  }

  _placeUnit(unit, x, y, targetH, faceRight) {
    unit.visualX = x;
    unit.visualY = y;
    const sp = unit.spine;
    if (sp) {
      sp.scale.set(1, 1);
      sp.position.set(0, 0);
      sp.update(0.016);
      const lb = sp.getLocalBounds();
      const bh = Math.max(80, lb.height || 300);
      const bw = Math.max(60, lb.width || 240);
      const s = Math.min(targetH / bh, (targetH * 1.18) / bw, 0.92);
      const dir = faceRight ? -1 : 1;
      sp.scale.set(s * dir, s);
      const bottomOffset = (lb.y + lb.height) * s;
      const centerOffset = (lb.x + lb.width * 0.5) * s * dir;
      unit.baseX = x - centerOffset;
      unit.baseY = y - bottomOffset;
      sp.position.set(unit.baseX, unit.baseY);
      sp.zIndex = Math.round(y);
    }
    if (unit.hudEl) {
      unit.hudEl.style.left = `${x}px`;
      unit.hudEl.style.top = `${y}px`;
    }
  }

  _layoutUnits() {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const groundY = h * 0.79;

    const nEnemies = this.enemyUnits.length;
    const enemyTargetH = nEnemies === 1 ? Math.min(h * 0.56, 220) : Math.min(h * 0.44, 170);
    this.enemyUnits.forEach((u, i) => {
      const x =
        nEnemies === 1
          ? w * 0.23
          : w * (0.10 + (i / Math.max(1, nEnemies - 1)) * 0.29);
      const y = groundY - (nEnemies === 1 ? 6 : i % 2 === 0 ? 22 : -10);
      this._placeUnit(u, x, y, enemyTargetH, !u.flipX);
    });

    const nAllies = this.allyUnits.length;
    const allyTargetH = Math.min(h * 0.48, 184);
    this.allyUnits.forEach((u, i) => {
      const t = nAllies > 1 ? i / (nAllies - 1) : 0.5;
      const x = w * (0.57 + t * 0.34);
      const y = groundY - (i % 2 === 0 ? 20 : -10);
      this._placeUnit(u, x, y, allyTargetH, false);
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
      if (hpFill) hpFill.style.width = `${hpPct.toFixed(1)}%`;
      if (hpTxt) hpTxt.textContent = st.hp <= 0 ? "KO" : `${Math.round(st.hp).toLocaleString()}`;

      const intentWrap = u.hudEl.querySelector(".js-intent");
      const intentIcon = u.hudEl.querySelector(".js-intent-icon");
      if (intentWrap && st.intent) {
        intentWrap.style.display = st.hp > 0 ? "" : "none";
        intentWrap.title = `${st.intent.nameZh} (${st.intent.mult > 0 ? Math.round(st.intent.mult * 100) + "%" : "辅助"})`;
        if (intentIcon) intentIcon.src = TYPE_ICON_SRC[st.intent.kind] || TYPE_ICON_SRC.attack;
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
            unit.spine.state.setAnimation(0, unit.idleAnim, true);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  _setSpotlight(activeUnit) {
    for (const u of [...this.allyUnits, ...this.enemyUnits]) {
      if (!u.spine || u.dead) continue;
      if (!activeUnit) u.spine.alpha = 1;
      else u.spine.alpha = u === activeUnit ? 1 : 0.72;
    }
  }

  /**
   * Dramatic multi-phase Reverse: 1999 combat choreography:
   * 1) Spotlight + Ultimate Cut-In -> 2) Dash toward target + Spine Skill Anim
   * 3) Timed Impact Frame (VFX + Hitstop + Enemy Hit/Flash + Damage Numbers) -> 4) Return Dash
   */
  playAction(event, speed = 1) {
    if (!this.app) return;
    const isEnemyAct = event.side === "enemy";
    const w = this.app.screen.width || 960;
    const h = this.app.screen.height || 390;
    const impactDelay = Math.round((event.skillSlot === "ult" ? 360 : 210) / speed);

    if (!isEnemyAct) {
      const ally = this.allyUnits.find((u) => u.memberIdx === event.actorIdx);
      const targetIdxs = event.targetIdxs?.length ? event.targetIdxs : [this.selectedEnemyIdx];
      const targets = targetIdxs
        .map((ti) => this.enemyUnits.find((e) => e.idx === ti))
        .filter(Boolean);
      const primaryTarget = targets[0] || this.enemyUnits.find((e) => !e.dead) || this.enemyUnits[0];

      if (ally) {
        this._setSpotlight(ally);
        setTimeout(() => this._setSpotlight(null), Math.round(720 / speed));
      }

      if (event.skillSlot === "ult") {
        this.sfx.play("ult");
        this._triggerUltCutIn(event, ally?.member);
      }

      if (ally?.spine) {
        const pats =
          event.skillSlot === "ult"
            ? ULT_PATS
            : event.skillSlot === "s2"
              ? SKILL2_PATS
              : SKILL1_PATS;
        const actAnim = pickAnim(ally.anims, pats);
        if (actAnim && actAnim !== ally.idleAnim) {
          try {
            ally.spine.state.setAnimation(0, actAnim, false);
            if (ally.idleAnim) ally.spine.state.addAnimation(0, ally.idleAnim, true, 0);
          } catch {
            // ignore
          }
        }
        // Dash smoothly toward enemy (melee dashes further, mental/support steps forward with cast sigil)
        const distToEnemy = primaryTarget ? (primaryTarget.visualX - ally.visualX) : -240;
        const dashDx =
          event.dmgTotal > 0
            ? event.dmgType === "reality"
              ? Math.max(-210, Math.min(-70, distToEnemy * 0.42))
              : -58
            : -18;
        this._tweens.push({
          unit: ally,
          t: 0,
          dur: 0.66 / speed,
          dx: dashDx,
          dy: event.dmgTotal > 0 ? -12 : -6,
          curve: "dash",
        });
        if (event.dmgType === "mental" || event.dmgTotal === 0) {
          this._spawnSupportVfx(ally.visualX, ally.visualY - 12, event.healTotal > 0 ? "heal" : "cast");
        }
      }

      // Synchronized Impact Frame!
      setTimeout(() => {
        if (!this.app) return;
        if (event.dmgTotal > 0) {
          this.sfx.play(event.isCrit ? "crit" : "hit");
          const hitTargets = targets.length ? targets : primaryTarget ? [primaryTarget] : [];
          for (const eu of hitTargets) {
            if (eu.spine && !eu.dead) {
              const hitAnim = pickAnim(eu.anims, HIT_PATS);
              if (hitAnim && hitAnim !== eu.idleAnim) {
                try {
                  eu.spine.state.setAnimation(0, hitAnim, false);
                  if (eu.idleAnim) eu.spine.state.addAnimation(0, eu.idleAnim, true, 0);
                } catch {
                  // ignore
                }
              }
              this._tweens.push({ unit: eu, t: 0, dur: 0.30, dx: -18, dy: -5, flash: true, curve: "recoil" });
            }
            const tx = eu.visualX || w * 0.24;
            const ty = Math.max(64, (eu.visualY || h * 0.74) - 108);
            this._spawnSkillVfx(tx, ty, event.dmgType, event.genesisDmg > 0, event.skillSlot === "ult");
          }
          if (event.isCrit || event.skillSlot === "ult") {
            this._shake = event.skillSlot === "ult" ? 11 : 5.5;
            this._hitstop = event.skillSlot === "ult" ? 0.065 : 0.04;
          }
          const fxTarget = hitTargets[0];
          const ex = (fxTarget?.visualX || w * 0.24) + (Math.random() - 0.5) * 32;
          const ey = Math.max(52, (fxTarget?.visualY || h * 0.74) - 128);
          this._spawnFloatDom(ex, ey, event);
        } else if (event.healTotal > 0) {
          this.sfx.play("heal");
          const ax = ally?.visualX || w * 0.74;
          const ay = Math.max(58, (ally?.visualY || h * 0.74) - 105);
          this._spawnSupportVfx(ax, ay, "heal");
          this._spawnSupportDom(ax, ay - 22, `+${Math.round(event.healTotal).toLocaleString()} HP`, "heal");
        } else if (event.buffs?.length) {
          this.sfx.play("heal");
          const ax = ally?.visualX || w * 0.74;
          const ay = Math.max(58, (ally?.visualY || h * 0.74) - 105);
          this._spawnSupportVfx(ax, ay, "buff");
          this._spawnSupportDom(ax, ay - 22, `✦ ${event.buffs[0]}`, "buff");
        }
      }, impactDelay);
    } else {
      // ENEMY (LEFT) dashes RIGHT toward Ally (RIGHT)!
      const enemyUnit = this.enemyUnits.find((e) => e.idx === event.actorIdx);
      const targetIdxs = event.targetIdxs?.length ? event.targetIdxs : [0];
      const targets = targetIdxs
        .map((ti) => this.allyUnits.find((a) => a.memberIdx === ti))
        .filter(Boolean);

      if (enemyUnit?.spine && !enemyUnit.dead) {
        const pats = event.skillSlot === "ult" ? ULT_PATS : event.skillSlot === "s2" ? SKILL2_PATS : SKILL1_PATS;
        const actAnim = pickAnim(enemyUnit.anims, pats);
        if (actAnim && actAnim !== enemyUnit.idleAnim) {
          try {
            enemyUnit.spine.state.setAnimation(0, actAnim, false);
            if (enemyUnit.idleAnim) enemyUnit.spine.state.addAnimation(0, enemyUnit.idleAnim, true, 0);
          } catch {
            // ignore
          }
        }
        this._tweens.push({ unit: enemyUnit, t: 0, dur: 0.56 / speed, dx: 92, dy: -8, curve: "dash" });
      }

      setTimeout(() => {
        if (!this.app) return;
        this.sfx.play("hit");
        for (const au of targets) {
          if (au.spine && !au.dead) {
            const hitAnim = pickAnim(au.anims, HIT_PATS);
            if (hitAnim && hitAnim !== au.idleAnim) {
              try {
                au.spine.state.setAnimation(0, hitAnim, false);
                if (au.idleAnim) au.spine.state.addAnimation(0, au.idleAnim, true, 0);
              } catch {
                // ignore
              }
            }
            this._tweens.push({ unit: au, t: 0, dur: 0.28, dx: 16, dy: -4, flash: true, curve: "recoil" });
          }
          const tx = au.visualX || w * 0.70;
          const ty = Math.max(60, (au.visualY || h * 0.74) - 102);
          this._spawnSkillVfx(tx, ty, "enemy", false, event.skillSlot === "ult");
        }
        if (event.dmgTotal > 0 && targets[0]) {
          this._shake = 4.2;
          this._spawnSupportDom(
            targets[0].visualX,
            Math.max(50, targets[0].visualY - 124),
            `-${Math.round(event.dmgTotal / Math.max(1, targets.length)).toLocaleString()}`,
            "enemy-dmg"
          );
        }
      }, Math.round(190 / speed));
    }
  }

  _triggerUltCutIn(event, member) {
    if (!this.fxLayer) return;
    const banner = document.createElement("div");
    banner.className = "ult-cutin-banner";
    const portrait = member?.thumb ? `<img class="ult-cutin-portrait" src="${member.thumb}" alt="">` : "";
    const cardUrl = event.skillIcon
      ? `${UPSTREAM_CDN_BASE}/singlebg/fight/skill/${event.skillIcon}`
      : "";
    const cardHtml = cardUrl
      ? `<div class="ult-cutin-card"><img src="${cardUrl}" alt="" onerror="this.style.display='none'"><img class="ult-cutin-frame" src="assets/fight/card-ult.webp" alt=""></div>`
      : "";
    banner.innerHTML = `
      <img class="ult-cutin-clock" src="assets/fight/clock-bg.webp" alt="">
      ${portrait}
      <div class="ult-cutin-text">
        <span class="ult-cutin-eyebrow">UNIQUE SKILL ▸ 至终的仪式</span>
        <strong>${event.actorNameZh} · ${event.skillNameZh}</strong>
      </div>
      ${cardHtml}
    `;
    this.fxLayer.appendChild(banner);
    setTimeout(() => banner.remove(), 1100);
  }

  _spawnSkillVfx(x, y, dmgType, hasGenesis, isUlt) {
    this._vfxEffects.push({
      type: dmgType === "mental" ? "mental" : dmgType === "enemy" ? "enemy" : "reality",
      x,
      y,
      t: 0,
      dur: isUlt ? 0.72 : 0.48,
      scale: isUlt ? 1.55 : 1.05,
      hasGenesis,
    });
    const count = isUlt ? 28 : 15;
    const color =
      dmgType === "mental"
        ? "#8ec9ff"
        : dmgType === "enemy"
          ? "#eb5d48"
          : hasGenesis
            ? "#d9b4ff"
            : "#f6cb72";
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = (90 + Math.random() * 170) * (isUlt ? 1.4 : 1);
      this._particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 24,
        r: 2 + Math.random() * 3,
        t: 0,
        dur: 0.36 + Math.random() * 0.32,
        color,
      });
    }
  }

  _spawnSupportVfx(x, y, kind) {
    this._vfxEffects.push({
      type: kind,
      x,
      y,
      t: 0,
      dur: 0.56,
      scale: 1.05,
      hasGenesis: false,
    });
  }

  _spawnFloatDom(x, y, event) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    const cls = ["float-dmg"];
    if (event.isCrit) cls.push("crit");
    if (event.dmgType === "mental") cls.push("mental");
    if (event.genesisDmg > event.directDmg) cls.push("genesis");
    el.className = cls.join(" ");
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const affTag = event.affState === "strong" ? " ▲" : event.affState === "weak" ? " ▼" : "";
    const mainVal = Math.round(event.dmgTotal).toLocaleString();
    let html = `${event.isCrit ? '<span class="crit-tag">CRIT</span>' : ""}<span>${mainVal}${affTag}</span>`;
    if (event.genesisDmg > 0 && event.directDmg > 0) {
      html += `<small><img src="assets/fight/icon-genesis.webp" alt="" width="12" height="12">+${Math.round(event.genesisDmg).toLocaleString()}</small>`;
    }
    el.innerHTML = html;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1120);
  }

  _spawnSupportDom(x, y, text, clsName) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    el.className = `float-dmg ${clsName}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1080);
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
      // Dash curve holds briefly at peak strike (0.28..0.62) before gliding back!
      let ease = Math.sin(p * Math.PI);
      if (tw.curve === "dash") {
        if (p < 0.28) ease = Math.sin((p / 0.28) * (Math.PI / 2));
        else if (p < 0.64) ease = 1.0;
        else ease = Math.cos(((p - 0.64) / 0.36) * (Math.PI / 2));
      }
      const sp = tw.unit.spine;
      if (sp) {
        sp.position.set(tw.unit.baseX + tw.dx * ease, tw.unit.baseY + tw.dy * ease);
        if (tw.flash && !tw.unit.dead) sp.alpha = p < 0.45 ? 0.52 : 1;
      }
      if (p >= 1) {
        if (sp) {
          sp.position.set(tw.unit.baseX, tw.unit.baseY);
          if (!tw.unit.dead) sp.alpha = 1;
        }
        this._tweens.splice(i, 1);
      }
    }

    // 2. Camera shake decay
    if (this._shake > 0.1 && this.app?.stage) {
      const ox = (Math.random() - 0.5) * this._shake;
      const oy = (Math.random() - 0.5) * this._shake * 0.7;
      this.app.stage.position.set(ox, oy);
      this._shake *= Math.pow(0.03, dt);
    } else if (this.app?.stage && (this.app.stage.x !== 0 || this.app.stage.y !== 0)) {
      this.app.stage.position.set(0, 0);
      this._shake = 0;
    }

    // 3. Render ambient upward "Storm" rain + Synchronized 2D Canvas Skill VFX
    if (!this.vfxCtx || !this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const ctx = this.vfxCtx;
    ctx.clearRect(0, 0, w, h);

    // Upward-falling Reverse: 1999 Storm Rain!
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
      ctx.globalAlpha = Math.min(1, alpha * 1.2);

      if (fx.type === "reality" || fx.type === "enemy") {
        const col = fx.type === "enemy" ? "#f05e48" : "#f6cc74";
        // Dual crescent blade ribbons + shockwave
        ctx.strokeStyle = col;
        ctx.lineWidth = (1 - p) * 8 + 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 24 + p * 58, -Math.PI * 0.9, -Math.PI * 0.9 + Math.PI * 1.25 * Math.min(1, p * 1.9));
        ctx.stroke();

        ctx.strokeStyle = "#fff8e6";
        ctx.lineWidth = (1 - p) * 4;
        ctx.beginPath();
        ctx.moveTo(-54 * (1 - p * 0.25), -38);
        ctx.lineTo(58 * Math.min(1, p * 2.2), 40);
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(0, 44, 24 + p * 48, 7 + p * 10, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.type === "mental") {
        // Rotating Arcanum Astrolabe + Cross Rays
        ctx.strokeStyle = "#8ec9ff";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 14 + p * 74, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "#dec0ff";
        ctx.lineWidth = 1.6;
        ctx.rotate(p * 1.8);
        const r = 18 + p * 50;
        ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
        ctx.rotate(Math.PI / 4);
        ctx.strokeRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      } else {
        // Rising Heal / Buff / Cast Arcanum Sigil
        ctx.strokeStyle = fx.type === "heal" ? "#7ee09b" : "#dbb468";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(0, 34 - p * 60, 42 + p * 20, 13 + p * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 46 - p * 38, 30 + p * 14, 9 + p * 4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (fx.hasGenesis) {
        ctx.strokeStyle = "#e6c4ff";
        ctx.lineWidth = 2.2;
        const gr = 16 + p * 52;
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
      pt.vy += 280 * dt;
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - p * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.loadToken += 1;
    this._ro?.disconnect();
    this._clearUnits();
    if (this.app) {
      if (this._tickerFn) this.app.ticker.remove(this._tickerFn);
      this.app.destroy(true);
      this.app = null;
    }
  }
}
