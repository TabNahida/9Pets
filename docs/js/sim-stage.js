// Live WebGL Spine 4.2 Battle Demonstration Stage (Pure Vanilla ES Module)
// Uses exact exports `{ Application, Assets, Spine }` from ../vendor/spine-runtime.js.
// Left: selected team's *_fight.skel Spine models. Right: real upstream Monster/Boss *_fight.skel Spine models!

const UPSTREAM_CDN_BASE = "https://cdn.jsdelivr.net/gh/myssal/Reverse-1999-CN-Asset@master";
const UPSTREAM_RAW_BASE = "https://raw.githubusercontent.com/myssal/Reverse-1999-CN-Asset/master";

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
const SKILL1_PATS = [/^b_skill1$/i, /^skill1$/i, /skill_?1/i, /attack1/i, /attack/i, /skill/i];
const SKILL2_PATS = [/^b_skill2$/i, /^skill2$/i, /skill_?2/i, /attack2/i, /skill1/i, /attack/i];
const ULT_PATS = [/^b_unique$/i, /^unique$/i, /ult/i, /skill_?3/i, /big/i, /skill2/i, /skill1/i];
const HIT_PATS = [/^b_hit$/i, /^hit$/i, /hurt/i, /damage/i];

export class BattleStage {
  constructor(viewportEl, fxLayerEl, onStatus) {
    this.viewport = viewportEl;
    this.fxLayer = fxLayerEl;
    this.onStatus = onStatus || (() => {});
    this.app = null;
    this.allyUnits = [];
    this.enemyUnits = [];
    this.loadToken = 0;
    this._tickerFn = null;
    this._tweens = [];
    this._loadedAssets = new Map();
    this._ro = null;
    this._fallbackEls = [];
  }

  async ensureApp() {
    if (this.app) return;
    const { Application } = await loadSpineRuntime();
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(420, Math.round(rect.width || 720));
    const h = Math.max(260, Math.round(rect.height || 340));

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
    this._tickerFn = (ticker) => this._update(ticker.deltaMS / 1000);
    app.ticker.add(this._tickerFn);

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(this.viewport);
  }

  resize() {
    if (!this.app) return;
    const rect = this.viewport.getBoundingClientRect();
    const w = Math.max(360, Math.round(rect.width || 720));
    const h = Math.max(240, Math.round(rect.height || 340));
    this.app.renderer.resize(w, h);
    this._layoutUnits();
  }

  async _loadSpineInstance(spineRef, cacheKey) {
    const { Assets, Spine } = await loadSpineRuntime();
    const candidates = buildSpineCandidates(spineRef);
    let lastErr = null;

    for (let i = 0; i < candidates.length; i++) {
      const { skelUrl, atlasUrl } = candidates[i];
      const key = `sim_${cacheKey}_${i}`;
      try {
        if (!this._loadedAssets.has(key)) {
          const [atlasRes, skelCheck] = await Promise.all([fetchOk(atlasUrl), fetchOk(skelUrl)]);
          // Ensure binary response body was readable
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
    for (const el of this._fallbackEls) el.remove();
    this._fallbackEls = [];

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

  _addFallbackToken(side, idx, total, name, thumbUrl) {
    if (!this.fxLayer) return null;
    const el = document.createElement("div");
    el.className = `battle-fallback-unit ${side}`;
    const glyph = `<div class="battle-fallback-glyph">${name.slice(0, 2)}</div>`;
    el.innerHTML = `${glyph}<span>${name}</span>`;
    if (thumbUrl) {
      const img = document.createElement("img");
      img.src = thumbUrl;
      img.alt = name;
      img.onload = () => {
        const g = el.querySelector(".battle-fallback-glyph");
        if (g) g.replaceWith(img);
      };
    }
    const pctX =
      side === "ally"
        ? 11 + (total > 1 ? (idx / (total - 1)) * 27 : 13)
        : total === 1
          ? 76
          : 64 + (idx / Math.max(1, total - 1)) * 22;
    const pctY = side === "ally" ? (idx % 2 === 0 ? 58 : 66) : total === 1 ? 56 : idx === 1 ? 50 : 64;
    el.style.left = `${pctX}%`;
    el.style.top = `${pctY}%`;
    this.fxLayer.appendChild(el);
    this._fallbackEls.push(el);
    return el;
  }

  async loadScene(members, enemy) {
    const token = ++this.loadToken;
    this.onStatus("loading", { alliesLoaded: 0, enemiesLoaded: 0 });
    await this.ensureApp();
    if (token !== this.loadToken) return;

    this._clearUnits();

    const allyPromises = members.map(async (m, idx) => {
      try {
        const res = await this._loadSpineInstance(m.fightSpine, `ally_${m.id}`);
        return { ok: true, idx, member: m, ...res };
      } catch {
        return { ok: false, idx, member: m };
      }
    });

    const visualEnemyCount = Math.min(3, Math.max(1, Number(enemy.count) || 1));
    const enemyPromises = Array.from({ length: visualEnemyCount }, async (_, idx) => {
      try {
        const res = await this._loadSpineInstance(enemy.spine, `enemy_${enemy.skinId}`);
        return { ok: true, idx, enemy, ...res };
      } catch {
        return { ok: false, idx, enemy };
      }
    });

    const [allyRes, enemyRes] = await Promise.all([
      Promise.all(allyPromises),
      Promise.all(enemyPromises),
    ]);
    if (token !== this.loadToken) return;

    let alliesLoaded = 0;
    let enemiesLoaded = 0;

    for (const r of allyRes) {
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
        r.spine.update(0.016);
        this.app.stage.addChild(r.spine);
        this.allyUnits.push({
          memberIdx: r.idx,
          memberId: r.member.id,
          spine: r.spine,
          anims: r.anims,
          idleAnim,
          baseX: 0,
          baseY: 0,
          fallbackEl: null,
        });
      } else {
        const fb = this._addFallbackToken("ally", r.idx, members.length, r.member.nameZh, r.member.thumb);
        this.allyUnits.push({
          memberIdx: r.idx,
          memberId: r.member.id,
          spine: null,
          anims: [],
          idleAnim: null,
          baseX: 0,
          baseY: 0,
          fallbackEl: fb,
        });
      }
    }

    const headUrl = enemy.headIcon
      ? `${UPSTREAM_CDN_BASE}/singlebg/headicon_monster/${enemy.headIcon}`
      : "";
    for (const r of enemyRes) {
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
        r.spine.update(0.016);
        this.app.stage.addChild(r.spine);
        this.enemyUnits.push({
          idx: r.idx,
          spine: r.spine,
          anims: r.anims,
          idleAnim,
          flipX: Boolean(enemy.spine?.flipX),
          baseX: 0,
          baseY: 0,
          fallbackEl: null,
        });
      } else {
        const fb = this._addFallbackToken("enemy", r.idx, visualEnemyCount, enemy.nameZh, headUrl);
        this.enemyUnits.push({
          idx: r.idx,
          spine: null,
          anims: [],
          idleAnim: null,
          flipX: false,
          baseX: 0,
          baseY: 0,
          fallbackEl: fb,
        });
      }
    }

    this._layoutUnits();
    this.onStatus("ready", { alliesLoaded, enemiesLoaded });
  }

  _placeSpine(unit, x, y, targetH, faceRight) {
    unit.baseX = x;
    unit.baseY = y;
    const sp = unit.spine;
    if (!sp) return;
    sp.scale.set(1, 1);
    sp.position.set(0, 0);
    sp.update(0.016);
    const lb = sp.getLocalBounds();
    const bh = Math.max(80, lb.height || 300);
    const bw = Math.max(60, lb.width || 240);
    const s = Math.min(targetH / bh, (targetH * 1.15) / bw, 0.92);
    // Reverse: 1999 fight Spines natively face left; mirror X to face right
    const dir = faceRight ? -1 : 1;
    sp.scale.set(s * dir, s);
    const bottomOffset = (lb.y + lb.height) * s;
    const centerOffset = (lb.x + lb.width * 0.5) * s * dir;
    unit.baseX = x - centerOffset;
    unit.baseY = y - bottomOffset;
    unit.visualX = x;
    unit.visualY = y;
    sp.position.set(unit.baseX, unit.baseY);
    sp.zIndex = Math.round(y);
  }

  _layoutUnits() {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const groundY = h * 0.90;

    const allyTargetH = Math.min(h * 0.56, 195);
    const nAllies = this.allyUnits.length;
    this.allyUnits.forEach((u, i) => {
      const t = nAllies > 1 ? i / (nAllies - 1) : 0.5;
      const x = w * (0.11 + t * 0.29);
      const y = groundY - (i % 2 === 0 ? 14 : 2);
      this._placeSpine(u, x, y, allyTargetH, true);
    });

    const nEnemies = this.enemyUnits.length;
    const enemyTargetH = nEnemies === 1 ? Math.min(h * 0.68, 240) : Math.min(h * 0.52, 185);
    this.enemyUnits.forEach((u, i) => {
      const x =
        nEnemies === 1
          ? w * 0.76
          : w * (0.64 + (i / Math.max(1, nEnemies - 1)) * 0.23);
      const y = groundY - (nEnemies === 1 ? 6 : i === 1 ? 20 : 0);
      this._placeSpine(u, x, y, enemyTargetH, u.flipX);
    });

    this.app.stage.sortableChildren = true;
  }

  playAction(event) {
    if (!this.app) return;
    const w = this.app.screen.width || 720;
    const h = this.app.screen.height || 340;
    const ally = this.allyUnits.find((u) => u.memberIdx === event.actorIdx);
    const enemyCenter = this.enemyUnits[0];

    // 1. Trigger attacker Spine animation + lunge tween
    if (ally) {
      if (ally.spine) {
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
        this._tweens.push({
          unit: ally,
          t: 0,
          dur: 0.48,
          dx: event.dmgTotal > 0 ? 54 : 14,
          dy: -10,
          flash: false,
        });
      } else if (ally.fallbackEl) {
        ally.fallbackEl.classList.remove("lunge");
        void ally.fallbackEl.offsetWidth;
        ally.fallbackEl.classList.add("lunge");
      }
    }

    // 2. Trigger enemy hit animation + floating damage popup
    if (event.dmgTotal > 0) {
      for (const eu of this.enemyUnits) {
        if (eu.spine) {
          const hitAnim = pickAnim(eu.anims, HIT_PATS);
          if (hitAnim && hitAnim !== eu.idleAnim) {
            try {
              eu.spine.state.setAnimation(0, hitAnim, false);
              if (eu.idleAnim) eu.spine.state.addAnimation(0, eu.idleAnim, true, 0);
            } catch {
              // ignore
            }
          }
          this._tweens.push({
            unit: eu,
            t: 0,
            dur: 0.28,
            dx: 14,
            dy: -4,
            flash: true,
          });
        } else if (eu.fallbackEl) {
          eu.fallbackEl.classList.remove("hit");
          void eu.fallbackEl.offsetWidth;
          eu.fallbackEl.classList.add("hit");
        }
      }

      const ex = (enemyCenter?.visualX || w * 0.76) + (Math.random() - 0.5) * 46;
      const ey = Math.max(46, (enemyCenter?.visualY || h * 0.78) - 135 + (Math.random() - 0.5) * 28);
      this._spawnFloatDom(ex, ey, event);
    } else if (event.buffs && event.buffs.length) {
      const ax = ally?.visualX || w * 0.26;
      const ay = Math.max(48, (ally?.visualY || h * 0.78) - 120);
      this._spawnBuffDom(ax, ay, event.buffs[0]);
    }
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
      html += `<small>+${Math.round(event.genesisDmg).toLocaleString()} GENESIS</small>`;
    }
    el.innerHTML = html;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  _spawnBuffDom(x, y, label) {
    if (!this.fxLayer) return;
    const el = document.createElement("div");
    el.className = "float-dmg buff";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = `✦ ${label}`;
    this.fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  _update(dt) {
    for (let i = this._tweens.length - 1; i >= 0; i--) {
      const tw = this._tweens[i];
      tw.t += dt;
      const p = Math.min(1, tw.t / tw.dur);
      const ease = Math.sin(p * Math.PI);
      const sp = tw.unit.spine;
      if (sp) {
        sp.position.set(tw.unit.baseX + tw.dx * ease, tw.unit.baseY + tw.dy * ease);
        if (tw.flash) sp.alpha = p < 0.45 ? 0.65 : 1;
      }
      if (p >= 1) {
        if (sp) {
          sp.position.set(tw.unit.baseX, tw.unit.baseY);
          sp.alpha = 1;
        }
        this._tweens.splice(i, 1);
      }
    }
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
