// Authentic Reverse: 1999 Live WebGL Spine 4.2 Battle Stage (Pure Vanilla ES Module)
// Layout matches in-game Reverse: 1999:
//   LEFT  = Enemy formation (1-4 custom monsters, facing RIGHT, clickable target lock + Intent icons + HP bars)
//   RIGHT = Player squad    (1-4 arcanists in chosen Garment skins, facing LEFT, HP/Shield bars + Moxie pips)
// Includes real Spine skill1/skill2/unique/hit/die/born animations, synchronized Canvas VFX, & Ultimate Cut-In!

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

function buildSpineCandidates(spineRef) {
  if (!spineRef) return [];
  const list = [];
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
const BORN_PATS = [/^b_born$/i, /^born$/i, /appear/i];
const SKILL1_PATS = [/^b_skill1$/i, /^skill1$/i, /skill_?1/i, /attack1/i, /attack/i, /skill/i];
const SKILL2_PATS = [/^b_skill2$/i, /^skill2$/i, /skill_?2/i, /attack2/i, /skill1/i, /attack/i];
const ULT_PATS = [/^b_unique$/i, /^unique$/i, /ult/i, /skill_?3/i, /big/i, /skill2/i, /skill1/i];
const HIT_PATS = [/^b_hit$/i, /^hit$/i, /hurt/i, /damage/i];
const DIE_PATS = [/^b_die$/i, /^die$/i, /dead/i];

export class BattleStage {
  constructor(viewportEl, fxLayerEl, vfxCanvasEl, callbacks = {}) {
    this.viewport = viewportEl;
    this.fxLayer = fxLayerEl;
    this.vfxCanvas = vfxCanvasEl;
    this.vfxCtx = vfxCanvasEl ? vfxCanvasEl.getContext("2d") : null;
    this.onStatus = callbacks.onStatus || (() => {});
    this.onSelectEnemy = callbacks.onSelectEnemy || (() => {});

    this.app = null;
    this.allyUnits = [];
    this.enemyUnits = [];
    this.selectedEnemyIdx = 0;
    this.loadToken = 0;
    this._tickerFn = null;
    this._tweens = [];
    this._particles = [];
    this._vfxEffects = [];
    this._shake = 0;
    this._loadedAssets = new Map();
    this._ro = null;
    this._unitOverlays = [];
  }

  async ensureApp() {
    if (this.app) return;
    const { Application } = await loadSpineRuntime();
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(460, Math.round(rect.width || 860));
    const h = Math.max(300, Math.round(rect.height || 370));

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
  }

  resize() {
    if (!this.app) return;
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(380, Math.round(rect.width || 860));
    const h = Math.max(260, Math.round(rect.height || 370));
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
      const key = `sim2_${cacheKey}_${i}`;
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

    const affIcon = AFF_ICON_SRC[meta.afflatus]
      ? `<img class="aff-icon" src="${AFF_ICON_SRC[meta.afflatus]}" alt="" width="13" height="13">`
      : (meta.afflatus || "").includes("&")
        ? meta.afflatus
            .split("&")
            .map((s) => {
              const k = s.trim();
              const norm = k.charAt(0).toUpperCase() + k.slice(1).toLowerCase();
              return AFF_ICON_SRC[norm] ? `<img class="aff-icon" src="${AFF_ICON_SRC[norm]}" alt="" width="13" height="13">` : "";
            })
            .join("")
        : "";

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

  /**
   * Load live Spine models:
   * - enemies: array of 1-4 monster objects (rendered on LEFT, facing RIGHT)
   * - members: array of 1-4 arcanist combatants with chosen skin fightSpine (rendered on RIGHT, facing LEFT)
   */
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
      const s = Math.min(targetH / bh, (targetH * 1.18) / bw, 0.90);
      // Reverse: 1999 fight Spines natively face LEFT (+scale.x = facing LEFT, -scale.x = facing RIGHT)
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
    const groundY = h * 0.78;

    // LEFT SIDE: ENEMIES (facing RIGHT toward player squad!)
    const nEnemies = this.enemyUnits.length;
    const enemyTargetH = nEnemies === 1 ? Math.min(h * 0.58, 225) : Math.min(h * 0.44, 168);
    this.enemyUnits.forEach((u, i) => {
      const x =
        nEnemies === 1
          ? w * 0.23
          : w * (0.10 + (i / Math.max(1, nEnemies - 1)) * 0.27);
      const y = groundY - (nEnemies === 1 ? 4 : i % 2 === 0 ? 16 : -6);
      // Enemies face RIGHT (faceRight = !u.flipX)
      this._placeUnit(u, x, y, enemyTargetH, !u.flipX);
    });

    // RIGHT SIDE: PLAYER SQUAD (facing LEFT toward enemies — native Spine direction!)
    const nAllies = this.allyUnits.length;
    const allyTargetH = Math.min(h * 0.48, 178);
    this.allyUnits.forEach((u, i) => {
      const t = nAllies > 1 ? i / (nAllies - 1) : 0.5;
      const x = w * (0.59 + t * 0.31);
      const y = groundY - (i % 2 === 0 ? 14 : -6);
      // Allies face LEFT (faceRight = false -> native +scale.x!)
      this._placeUnit(u, x, y, allyTargetH, false);
    });

    this.app.stage.sortableChildren = true;
  }

  syncCombatBars(allyStates, enemyStates) {
    // Update ally HP, shield, moxie pips & dead state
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

    // Update enemy HP, intent icon & dead state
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
        if (intentIcon) {
          intentIcon.src = TYPE_ICON_SRC[st.intent.kind] || TYPE_ICON_SRC.attack;
        }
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
        unit.spine.alpha = 0.26;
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

  playAction(event) {
    if (!this.app) return;
    const isEnemyAct = event.side === "enemy";
    const w = this.app.screen.width || 860;
    const h = this.app.screen.height || 370;

    if (!isEnemyAct) {
      // ALLY (RIGHT) acts toward ENEMY (LEFT)
      const ally = this.allyUnits.find((u) => u.memberIdx === event.actorIdx);
      const targetIdxs = event.targetIdxs?.length ? event.targetIdxs : [this.selectedEnemyIdx];
      const targets = targetIdxs
        .map((ti) => this.enemyUnits.find((e) => e.idx === ti))
        .filter(Boolean);
      const fallbackTarget = targets[0] || this.enemyUnits.find((e) => !e.dead) || this.enemyUnits[0];

      // Trigger Ultimate Cut-In Banner!
      if (event.skillSlot === "ult") {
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
        // Lunge LEFT toward enemy!
        this._tweens.push({
          unit: ally,
          t: 0,
          dur: 0.50,
          dx: event.dmgTotal > 0 ? -62 : -14,
          dy: -10,
          flash: false,
        });
      }

      if (event.dmgTotal > 0) {
        const hitTargets = targets.length ? targets : fallbackTarget ? [fallbackTarget] : [];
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
            this._tweens.push({ unit: eu, t: 0, dur: 0.28, dx: -15, dy: -4, flash: true });
          }
          const tx = eu.visualX || w * 0.22;
          const ty = Math.max(56, (eu.visualY || h * 0.72) - 108);
          this._spawnSkillVfx(tx, ty, event.dmgType, event.genesisDmg > 0, event.skillSlot === "ult");
        }
        if (event.isCrit || event.skillSlot === "ult") this._shake = event.skillSlot === "ult" ? 9 : 4.5;

        const fxTarget = hitTargets[0];
        const ex = (fxTarget?.visualX || w * 0.22) + (Math.random() - 0.5) * 34;
        const ey = Math.max(48, (fxTarget?.visualY || h * 0.72) - 125);
        this._spawnFloatDom(ex, ey, event);
      } else if (event.healTotal > 0) {
        const ax = ally?.visualX || w * 0.74;
        const ay = Math.max(56, (ally?.visualY || h * 0.72) - 105);
        this._spawnSupportVfx(ax, ay, "heal");
        this._spawnSupportDom(ax, ay - 20, `+${Math.round(event.healTotal).toLocaleString()} HP`, "heal");
      } else if (event.buffs?.length) {
        const ax = ally?.visualX || w * 0.74;
        const ay = Math.max(56, (ally?.visualY || h * 0.72) - 105);
        this._spawnSupportVfx(ax, ay, "buff");
        this._spawnSupportDom(ax, ay - 20, `✦ ${event.buffs[0]}`, "buff");
      }
    } else {
      // ENEMY (LEFT) counterattacks toward ALLY (RIGHT)!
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
        // Enemy lunges RIGHT toward allies!
        this._tweens.push({ unit: enemyUnit, t: 0, dur: 0.46, dx: 56, dy: -8, flash: false });
      }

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
          this._tweens.push({ unit: au, t: 0, dur: 0.28, dx: 14, dy: -4, flash: true });
        }
        const tx = au.visualX || w * 0.70;
        const ty = Math.max(56, (au.visualY || h * 0.72) - 102);
        this._spawnSkillVfx(tx, ty, "enemy", false, event.skillSlot === "ult");
      }
      if (event.dmgTotal > 0 && targets[0]) {
        this._shake = 3.5;
        this._spawnSupportDom(
          targets[0].visualX,
          Math.max(48, targets[0].visualY - 122),
          `-${Math.round(event.dmgTotal / Math.max(1, targets.length)).toLocaleString()}`,
          "enemy-dmg"
        );
      }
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
      <div class="ult-cutin-slash"></div>
      ${portrait}
      <div class="ult-cutin-text">
        <span class="ult-cutin-eyebrow">UNIQUE SKILL ▸ 至终的仪式</span>
        <strong>${event.actorNameZh} · ${event.skillNameZh}</strong>
      </div>
      ${cardHtml}
    `;
    this.fxLayer.appendChild(banner);
    setTimeout(() => banner.remove(), 1050);
  }

  _spawnSkillVfx(x, y, dmgType, hasGenesis, isUlt) {
    this._vfxEffects.push({
      type: dmgType === "mental" ? "mental" : dmgType === "enemy" ? "enemy" : "reality",
      x,
      y,
      t: 0,
      dur: isUlt ? 0.65 : 0.44,
      scale: isUlt ? 1.45 : 1.0,
      hasGenesis,
    });
    const count = isUlt ? 24 : 13;
    const color =
      dmgType === "mental"
        ? "#8ec9ff"
        : dmgType === "enemy"
          ? "#e85d4a"
          : hasGenesis
            ? "#d9b4ff"
            : "#f2c66d";
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (80 + Math.random() * 140) * (isUlt ? 1.35 : 1);
      this._particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        r: 2 + Math.random() * 2.8,
        t: 0,
        dur: 0.35 + Math.random() * 0.3,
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
      dur: 0.52,
      scale: 1.0,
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
    setTimeout(() => el.remove(), 1100);
  }

  _spawnSupportDom(x, y, text, clsName) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    el.className = `float-dmg ${clsName}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1050);
  }

  _update(dt) {
    // 1. Update unit Spine lunges & recoils
    for (let i = this._tweens.length - 1; i >= 0; i--) {
      const tw = this._tweens[i];
      tw.t += dt;
      const p = Math.min(1, tw.t / tw.dur);
      const ease = Math.sin(p * Math.PI);
      const sp = tw.unit.spine;
      if (sp) {
        sp.position.set(tw.unit.baseX + tw.dx * ease, tw.unit.baseY + tw.dy * ease);
        if (tw.flash && !tw.unit.dead) sp.alpha = p < 0.45 ? 0.60 : 1;
      }
      if (p >= 1) {
        if (sp) {
          sp.position.set(tw.unit.baseX, tw.unit.baseY);
          if (!tw.unit.dead) sp.alpha = 1;
        }
        this._tweens.splice(i, 1);
      }
    }

    // 2. Subtle screen shake decay
    if (this._shake > 0.1 && this.app?.stage) {
      const ox = (Math.random() - 0.5) * this._shake;
      const oy = (Math.random() - 0.5) * this._shake * 0.7;
      this.app.stage.position.set(ox, oy);
      this._shake *= Math.pow(0.04, dt);
    } else if (this.app?.stage && (this.app.stage.x !== 0 || this.app.stage.y !== 0)) {
      this.app.stage.position.set(0, 0);
      this._shake = 0;
    }

    // 3. Render synchronized 2D Canvas Skill VFX
    if (!this.vfxCtx || !this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const ctx = this.vfxCtx;
    ctx.clearRect(0, 0, w, h);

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
      ctx.globalAlpha = Math.min(1, alpha * 1.15);

      if (fx.type === "reality" || fx.type === "enemy") {
        // Sweeping geometric blade slash arcs
        const col = fx.type === "enemy" ? "#eb5c48" : "#f5ca74";
        ctx.strokeStyle = col;
        ctx.lineWidth = (1 - p) * 7 + 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 26 + p * 52, -Math.PI * 0.85, -Math.PI * 0.85 + Math.PI * 1.15 * Math.min(1, p * 1.8));
        ctx.stroke();

        ctx.strokeStyle = "#fff5dc";
        ctx.lineWidth = (1 - p) * 3.5;
        ctx.beginPath();
        ctx.moveTo(-48 * (1 - p * 0.3), -34);
        ctx.lineTo(54 * Math.min(1, p * 2.2), 38);
        ctx.stroke();
      } else if (fx.type === "mental") {
        // Astral arcanum concentric rings + 4-point star
        ctx.strokeStyle = "#8ec9ff";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 14 + p * 68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#d9b4ff";
        ctx.lineWidth = 1.5;
        ctx.rotate(p * 1.4);
        const r = 18 + p * 46;
        ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      } else {
        // Buff / Heal rising rings
        ctx.strokeStyle = fx.type === "heal" ? "#7ee09b" : "#dbb468";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(0, 35 - p * 55, 38 + p * 18, 12 + p * 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (fx.hasGenesis) {
        // Prismatic Genesis diamond flash
        ctx.strokeStyle = "#e3c0ff";
        ctx.lineWidth = 2;
        const gr = 14 + p * 48;
        ctx.beginPath();
        ctx.moveTo(0, -gr);
        ctx.lineTo(gr * 0.7, 0);
        ctx.lineTo(0, gr);
        ctx.lineTo(-gr * 0.7, 0);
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
      pt.vy += 260 * dt;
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
