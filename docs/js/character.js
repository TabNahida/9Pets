// Character Workbench page logic (Pure Vanilla ES Module)
import { applyStaticI18n, bindLangToggle, formatBytes, getLang, showToast, t } from "./i18n.js";
import { ModelStage } from "./viewer.js";

const params = new URLSearchParams(window.location.search);
const isEmbed = params.get("embed") === "1";

const state = {
  indexData: null,
  char: null,
  skinIndex: 0,
  mode: null, // "live2d" | "standing" | "room" | "fight"
  stage: null,
  currentControls: null,
};

const AFF_LABEL_KEY = {
  Mineral: "affMineral",
  Star: "affStar",
  Plant: "affPlant",
  Beast: "affBeast",
  Spirit: "affSpirit",
  Intellect: "affIntellect",
};

const AFF_ICON_SRC = {
  Mineral: "assets/icons/afflatus-mineral.webp",
  Star: "assets/icons/afflatus-star.webp",
  Plant: "assets/icons/afflatus-plant.webp",
  Beast: "assets/icons/afflatus-beast.webp",
  Spirit: "assets/icons/afflatus-spirit.webp",
  Intellect: "assets/icons/afflatus-intellect.webp",
};

const els = {
  avatar: document.getElementById("charAvatar"),
  title: document.getElementById("charTitle"),
  meta: document.getElementById("charMeta"),
  dossierTags: document.getElementById("dossierTags"),
  signatureWrap: document.getElementById("signatureWrap"),
  signatureImg: document.getElementById("signatureImg"),
  huijiLink: document.getElementById("huijiLink"),
  skinList: document.getElementById("skinList"),
  skinLore: document.getElementById("skinLore"),
  modeTabs: document.getElementById("modeTabs"),
  viewport: document.getElementById("stageViewport"),
  overlay: document.getElementById("stageOverlay"),
  motionChips: document.getElementById("motionChips"),
  exprWrap: document.getElementById("exprWrap"),
  exprChips: document.getElementById("exprChips"),
  downloadList: document.getElementById("downloadList"),
  techGrid: document.getElementById("techGrid"),
  bgButtons: [...document.querySelectorAll("[data-bg]")],
  resetBtn: document.getElementById("resetViewBtn"),
  snapBtn: document.getElementById("snapBtn"),
  obsBtn: document.getElementById("copyObsBtn"),
};

function availableModes(skin) {
  const m = skin.models || {};
  const list = [];
  if (m.live2d) list.push({ id: "live2d", labelKey: "modeLive2d", info: m.live2d });
  if (m.standingSpine) list.push({ id: "standing", labelKey: "modeStanding", info: m.standingSpine });
  if (m.chibiSpine?.variants) {
    const room = m.chibiSpine.variants.find((v) => v.name === "room");
    const fight = m.chibiSpine.variants.find((v) => v.name === "fight");
    if (room) {
      list.push({
        id: "room",
        labelKey: "modeRoom",
        info: { ...room, upstreamDir: m.chibiSpine.upstreamDir },
      });
    }
    if (fight) {
      list.push({
        id: "fight",
        labelKey: "modeFight",
        info: { ...fight, upstreamDir: m.chibiSpine.upstreamDir },
      });
    }
  }
  return list;
}

function currentSkin() {
  return state.char?.skins?.[state.skinIndex] || null;
}

function formatMetaFor(formatId) {
  switch (formatId) {
    case "live2d-std":
      return { title: t("fmtLive2dTitle"), targets: t("fmtLive2dTargets") };
    case "spine-standing":
      return { title: t("fmtStandingTitle"), targets: t("fmtStandingTargets") };
    case "spine-sd":
    case "spine-chibi":
      return { title: t("fmtChibiTitle"), targets: t("fmtChibiTargets") };
    case "codex-normal":
      return { title: t("fmtCodexNormalTitle"), targets: t("fmtCodexNormalTargets") };
    case "codex-cute":
      return { title: t("fmtCodexCuteTitle"), targets: t("fmtCodexCuteTargets") };
    default:
      return { title: formatId, targets: "" };
  }
}

function renderHeader() {
  const ch = state.char;
  const lang = getLang();
  const primary = lang === "zh" ? ch.nameZh || ch.nameEn : ch.nameEn || ch.nameZh;
  const secondary = lang === "zh" ? ch.nameEn : ch.nameZh;
  document.title = `${primary} - 9Pets`;
  els.avatar.src = ch.thumb || "";
  els.avatar.alt = primary;
  els.title.textContent = primary;
  const bits = [];
  if (secondary && secondary !== primary) bits.push(secondary);
  bits.push(`NO.${ch.charId}`);
  if (ch.birthday) bits.push(ch.birthday);
  els.meta.textContent = bits.join(" · ");

  if (els.dossierTags) {
    els.dossierTags.textContent = "";
    if (ch.rarity) {
      const p = document.createElement("span");
      p.className = "dossier-pill";
      p.innerHTML = `<span class="rarity-stars r${ch.rarity}">${"★".repeat(ch.rarity)}</span>`;
      els.dossierTags.appendChild(p);
    }
    if (ch.afflatus && AFF_LABEL_KEY[ch.afflatus]) {
      const p = document.createElement("span");
      p.className = `dossier-pill aff aff-${ch.afflatus}`;
      const icon = AFF_ICON_SRC[ch.afflatus];
      p.innerHTML = icon
        ? `<img class="aff-icon" src="${icon}" alt="" width="15" height="15"><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`
        : `<span class="aff-dot"></span><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`;
      els.dossierTags.appendChild(p);
    }
    if (ch.releaseVersion) {
      const p = document.createElement("span");
      p.className = "dossier-pill";
      p.textContent = ch.releaseVersion.startsWith("S") ? ch.releaseVersion : `v${ch.releaseVersion}`;
      els.dossierTags.appendChild(p);
    }
  }

  if (els.signatureWrap) {
    const hasSig = Boolean(ch.signatureUrl);
    const hasWiki = Boolean(ch.huijiUrl);
    els.signatureWrap.style.display = hasSig || hasWiki ? "" : "none";
    if (els.signatureImg) {
      if (hasSig) {
        els.signatureImg.src = ch.signatureUrl;
        els.signatureImg.style.display = "";
        els.signatureImg.onerror = () => { els.signatureImg.style.display = "none"; };
      } else {
        els.signatureImg.style.display = "none";
      }
    }
    if (els.huijiLink) {
      if (hasWiki) {
        els.huijiLink.href = ch.huijiUrl;
        els.huijiLink.style.display = "";
      } else {
        els.huijiLink.style.display = "none";
      }
    }
  }
}

function renderSkins() {
  const ch = state.char;
  const lang = getLang();
  els.skinList.textContent = "";
  ch.skins.forEach((skin, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `skin-item${idx === state.skinIndex ? " active" : ""}`;

    const img = document.createElement("img");
    img.src = skin.thumb || ch.thumb || "";
    img.alt = skin.skinNameEn;

    const info = document.createElement("div");
    info.className = "skin-item-info";

    const title = document.createElement("span");
    title.className = "skin-item-title";
    title.textContent = lang === "zh" ? skin.skinNameZh || skin.skinNameEn : skin.skinNameEn || skin.skinNameZh;

    const sub = document.createElement("span");
    sub.className = "skin-item-sub";
    const tags = [];
    if (skin.models?.live2d) tags.push(lang === "zh" ? "Live2D 立绘" : "Live2D Portrait");
    if (skin.models?.standingSpine) tags.push(lang === "zh" ? "Spine 立绘" : "Spine Portrait");
    if (skin.models?.chibiSpine) tags.push(lang === "zh" ? "局内小人" : "In-Game SD");
    sub.textContent = `${skin.skinId} · ${tags.join(" / ") || "Static"}`;

    info.append(title, sub);
    btn.append(img, info);
    btn.addEventListener("click", () => {
      state.skinIndex = idx;
      renderSkins();
      renderSkinDetails();
      loadSelectedMode();
    });
    els.skinList.appendChild(btn);
  });
}

function renderModeTabs() {
  const skin = currentSkin();
  const modes = availableModes(skin);
  els.modeTabs.textContent = "";
  if (!modes.some((m) => m.id === state.mode)) {
    state.mode = modes[0]?.id || null;
  }
  for (const m of modes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn${m.id === state.mode ? " active" : ""}`;
    btn.textContent = t(m.labelKey);
    btn.addEventListener("click", () => {
      state.mode = m.id;
      renderModeTabs();
      loadSelectedMode();
    });
    els.modeTabs.appendChild(btn);
  }
}

function renderDownloads() {
  const skin = currentSkin();
  const arts = skin?.artifacts || [];
  els.downloadList.textContent = "";

  if (!arts.length) {
    const empty = document.createElement("div");
    empty.className = "empty-box";
    empty.style.padding = "20px";
    empty.textContent = t("noDownloads");
    els.downloadList.appendChild(empty);
    return;
  }

  for (const a of arts) {
    const meta = formatMetaFor(a.formatId);
    const card = document.createElement("div");
    card.className = "dl-card";

    const head = document.createElement("div");
    head.className = "dl-card-head";
    head.innerHTML = `<div><div class="dl-title">${meta.title}</div><div class="dl-targets">${meta.targets}</div></div>`;

    const metaRow = document.createElement("div");
    metaRow.className = "dl-meta";
    metaRow.innerHTML = `<span>${a.releaseTag}</span><span>${formatBytes(a.bytes)}</span>`;

    const actions = document.createElement("div");
    actions.className = "dl-actions";

    const dlLink = document.createElement("a");
    dlLink.className = "btn btn-primary";
    dlLink.href = a.downloadUrl;
    dlLink.target = "_blank";
    dlLink.rel = "noreferrer";
    dlLink.textContent = `${t("downloadBtn")} (${formatBytes(a.bytes)})`;

    const shaBtn = document.createElement("button");
    shaBtn.type = "button";
    shaBtn.className = "btn";
    shaBtn.style.flex = "0 0 auto";
    shaBtn.textContent = "SHA256";
    shaBtn.title = a.sha256;
    shaBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(a.sha256);
        showToast(t("copied"));
      } catch {
        showToast(a.sha256.slice(0, 16));
      }
    });

    actions.append(dlLink, shaBtn);
    card.append(head, metaRow, actions);
    els.downloadList.appendChild(card);
  }
}

function renderTechInfo() {
  const skin = currentSkin();
  const qa = skin?.qa || {};
  const cells = [
    ["Skin ID", skin.skinId],
    ["QA Grade", qa.grade || "B"],
    ["Standing Type", qa.standingType || "none"],
    ["Spine Version", (qa.spineVersions || []).join(", ") || "N/A"],
    ["Auto Fixes", (qa.fixesApplied || []).join(", ") || "Clean source"],
    ["API Endpoint", `registry/v1/characters/${state.char.charId}.json`],
  ];
  els.techGrid.textContent = "";
  for (const [k, v] of cells) {
    const div = document.createElement("div");
    div.className = "tech-cell";
    div.innerHTML = `<span>${k}</span><strong>${v}</strong>`;
    els.techGrid.appendChild(div);
  }
}

function renderSkinDetails() {
  const skin = currentSkin();
  if (els.skinLore) {
    const desc = (skin?.skinDescription || "").trim();
    if (desc) {
      els.skinLore.textContent = `“${desc}”`;
      els.skinLore.style.display = "";
    } else {
      els.skinLore.style.display = "none";
    }
  }
  renderModeTabs();
  renderDownloads();
  renderTechInfo();
}

function renderMotionControls(ctrl) {
  state.currentControls = ctrl;
  els.motionChips.textContent = "";
  for (const m of ctrl.motions || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `motion-chip${m.label === ctrl.activeMotion ? " active" : ""}`;
    btn.textContent = m.label;
    btn.addEventListener("click", () => {
      for (const b of els.motionChips.querySelectorAll(".motion-chip")) {
        b.classList.remove("active");
      }
      btn.classList.add("active");
      ctrl.playMotion(m);
    });
    els.motionChips.appendChild(btn);
  }

  if (ctrl.expressions?.length) {
    els.exprWrap.style.display = "";
    els.exprChips.textContent = "";
    for (const exp of ctrl.expressions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "motion-chip";
      btn.textContent = exp.name;
      btn.addEventListener("click", () => {
        for (const b of els.exprChips.querySelectorAll(".motion-chip")) {
          b.classList.remove("active");
        }
        btn.classList.add("active");
        ctrl.playExpression(exp);
      });
      els.exprChips.appendChild(btn);
    }
  } else {
    els.exprWrap.style.display = "none";
  }
}

async function loadSelectedMode() {
  const skin = currentSkin();
  const modes = availableModes(skin);
  const chosen = modes.find((m) => m.id === state.mode) || modes[0];
  els.motionChips.textContent = "";
  els.exprWrap.style.display = "none";

  if (!chosen) {
    state.stage.destroyCurrent();
    state.stage.setOverlay(t("noPreview"));
    return;
  }

  const rawBase = state.indexData?.upstreamRawBase || "";
  const cdnBase = state.indexData?.upstreamCdnBase || "";
  try {
    if (chosen.id === "live2d") {
      await state.stage.loadLive2D(chosen.info, rawBase, cdnBase);
    } else {
      await state.stage.loadSpine(chosen.info, rawBase, chosen.id === "standing", cdnBase);
    }
  } catch (err) {
    state.stage.setOverlay(`Preview failed: ${err.message}`);
  }
}

function setBg(bg) {
  els.viewport.classList.remove("bg-checker", "bg-dark", "bg-light", "bg-green");
  els.viewport.classList.add(`bg-${bg}`);
  for (const b of els.bgButtons) {
    b.classList.toggle("active", b.dataset.bg === bg);
  }
}

function bindStageTools() {
  for (const b of els.bgButtons) {
    b.addEventListener("click", () => setBg(b.dataset.bg));
  }
  els.resetBtn.addEventListener("click", () => state.stage.resetView());
  els.snapBtn.addEventListener("click", () => {
    const skin = currentSkin();
    const ok = state.stage.snapshotPng(`9Pets-${state.char.slug}-${skin?.skinId || "snap"}.png`);
    if (!ok) showToast("Snapshot unavailable");
  });
  els.obsBtn.addEventListener("click", async () => {
    const skin = currentSkin();
    const url = new URL(window.location.href);
    url.searchParams.set("embed", "1");
    if (skin) url.searchParams.set("skin", skin.skinId);
    if (state.mode) url.searchParams.set("mode", state.mode);
    try {
      await navigator.clipboard.writeText(url.toString());
      showToast(t("copied"));
    } catch {
      showToast(url.toString());
    }
  });
}

async function resolveCharacterId(indexData) {
  const q = (params.get("id") || params.get("pet") || params.get("slug") || "").trim().toLowerCase();
  if (!q) return indexData.characters?.[0]?.charId || null;
  const hit = (indexData.characters || []).find(
    (c) =>
      c.charId.toLowerCase() === q ||
      c.slug.toLowerCase() === q ||
      c.nameEn.toLowerCase() === q ||
      c.nameZh.toLowerCase() === q ||
      q.includes(c.slug.toLowerCase())
  );
  return hit ? hit.charId : null;
}

async function init() {
  if (isEmbed) {
    document.body.classList.add("embed-mode");
  }
  applyStaticI18n();
  bindLangToggle(() => {
    if (!state.char) return;
    renderHeader();
    renderSkins();
    renderSkinDetails();
  });

  state.stage = new ModelStage(els.viewport, els.overlay, {
    loadingText: t("loadingModel"),
    onReady: (ctrl) => renderMotionControls(ctrl),
  });
  bindStageTools();

  try {
    const idxRes = await fetch("registry/v1/index.json");
    if (!idxRes.ok) throw new Error(`HTTP ${idxRes.status}`);
    state.indexData = await idxRes.json();

    const charId = await resolveCharacterId(state.indexData);
    if (!charId) throw new Error("Character not found in registry.");

    const charRes = await fetch(`registry/v1/characters/${encodeURIComponent(charId)}.json`);
    if (!charRes.ok) throw new Error(`HTTP ${charRes.status}`);
    const payload = await charRes.json();
    state.char = payload.character;

    const reqSkin = params.get("skin");
    if (reqSkin) {
      const foundIdx = state.char.skins.findIndex((s) => s.skinId === reqSkin);
      if (foundIdx >= 0) state.skinIndex = foundIdx;
    }
    const reqMode = params.get("mode");
    if (reqMode) state.mode = reqMode;

    renderHeader();
    renderSkins();
    renderSkinDetails();
    await loadSelectedMode();
  } catch (err) {
    state.stage.setOverlay(err.message);
  }
}

init();
