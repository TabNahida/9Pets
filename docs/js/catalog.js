// Catalog page logic (Pure Vanilla ES Module — zero TypeScript, zero Vite)
import { applyStaticI18n, bindLangToggle, getLang, t } from "./i18n.js";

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

const state = {
  characters: [],
  stats: null,
  search: "",
  filter: "all",
  afflatus: "all",
  rarity: "all",
  sort: "version",
  renderToken: 0,
};

const els = {
  grid: document.getElementById("charGrid"),
  search: document.getElementById("searchInput"),
  sort: document.getElementById("sortSelect"),
  rarity: document.getElementById("raritySelect"),
  resultMeta: document.getElementById("resultMeta"),
  statChars: document.getElementById("statChars"),
  statSkins: document.getElementById("statSkins"),
  statLive2d: document.getElementById("statLive2d"),
  statSpine: document.getElementById("statSpine"),
  filterChips: [...document.querySelectorAll("[data-filter]")],
  affChips: [...document.querySelectorAll("[data-afflatus]")],
};

function matchesFilter(ch) {
  if (state.filter === "live2d" && !ch.hasLive2D) return false;
  if (state.filter === "standing" && !ch.hasStandingSpine) return false;
  if (state.filter === "chibi" && !ch.hasChibiSpine) return false;
  if (state.filter === "codex" && !ch.hasCodex) return false;
  if (state.afflatus !== "all" && ch.afflatus !== state.afflatus) return false;
  if (state.rarity !== "all" && String(ch.rarity || "") !== state.rarity) return false;
  return true;
}

function matchesSearch(ch, query) {
  if (!query) return true;
  const hay = [
    ch.nameEn,
    ch.nameZh,
    ch.charId,
    ch.slug,
    ch.afflatus,
    ch.releaseVersion,
    ...(ch.skinNames || []),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(query);
}

function getFilteredCharacters() {
  const q = state.search.trim().toLowerCase();
  const list = state.characters.filter((ch) => matchesFilter(ch) && matchesSearch(ch, q));
  if (state.sort === "version") {
    list.sort(
      (a, b) =>
        (b.releaseSortKey || 0) - (a.releaseSortKey || 0) ||
        (b.rarity || 0) - (a.rarity || 0) ||
        a.nameEn.localeCompare(b.nameEn)
    );
  } else if (state.sort === "rarity") {
    list.sort(
      (a, b) =>
        (b.rarity || 0) - (a.rarity || 0) ||
        (b.releaseSortKey || 0) - (a.releaseSortKey || 0) ||
        a.nameEn.localeCompare(b.nameEn)
    );
  } else if (state.sort === "skins") {
    list.sort((a, b) => b.skinCount - a.skinCount || a.nameEn.localeCompare(b.nameEn));
  } else if (state.sort === "id") {
    list.sort((a, b) => Number(a.charId) - Number(b.charId));
  } else {
    list.sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  }
  return list;
}

function createCard(ch) {
  const lang = getLang();
  const primaryName = lang === "zh" ? ch.nameZh || ch.nameEn : ch.nameEn || ch.nameZh;
  const secondaryName = lang === "zh" ? ch.nameEn : ch.nameZh;

  const card = document.createElement("a");
  card.className = "char-card";
  card.href = `character.html?id=${encodeURIComponent(ch.charId)}`;

  const media = document.createElement("div");
  media.className = "card-media";

  if (ch.thumb) {
    const img = document.createElement("img");
    img.src = ch.thumb;
    img.alt = primaryName;
    img.loading = "lazy";
    img.decoding = "async";
    media.appendChild(img);
  }

  if (ch.afflatus && AFF_LABEL_KEY[ch.afflatus]) {
    const aff = document.createElement("span");
    aff.className = `aff-pill aff-${ch.afflatus}`;
    const icon = AFF_ICON_SRC[ch.afflatus];
    aff.innerHTML = icon
      ? `<img class="aff-icon" src="${icon}" alt="" width="14" height="14"><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`
      : `<span class="aff-dot"></span><span>${t(AFF_LABEL_KEY[ch.afflatus])}</span>`;
    media.appendChild(aff);
  }

  const skinPill = document.createElement("span");
  skinPill.className = "skin-count-pill";
  skinPill.textContent = t("skinsBadge", ch.skinCount);
  media.appendChild(skinPill);

  if (ch.releaseVersion) {
    const ver = document.createElement("span");
    ver.className = "ver-pill";
    ver.textContent = ch.releaseVersion.startsWith("S") ? ch.releaseVersion : `v${ch.releaseVersion}`;
    media.appendChild(ver);
  }

  const body = document.createElement("div");
  body.className = "card-body";

  const topMeta = document.createElement("div");
  topMeta.className = "card-meta-top";
  if (ch.rarity) {
    const stars = document.createElement("span");
    stars.className = `rarity-stars r${ch.rarity}`;
    stars.textContent = "★".repeat(ch.rarity);
    topMeta.appendChild(stars);
  }
  const code = document.createElement("span");
  code.className = "card-id-code";
  code.textContent = `NO.${ch.charId}`;
  topMeta.appendChild(code);

  const titleEl = document.createElement("h2");
  titleEl.className = "card-name";
  titleEl.textContent = primaryName;

  const subEl = document.createElement("div");
  subEl.className = "card-subname";
  subEl.textContent = secondaryName && secondaryName !== primaryName ? secondaryName : `ID ${ch.charId}`;

  const badges = document.createElement("div");
  badges.className = "badge-row";

  if (ch.hasLive2D) {
    const b = document.createElement("span");
    b.className = "badge badge-live2d";
    b.textContent = lang === "zh" ? "Live2D 立绘" : "Live2D";
    badges.appendChild(b);
  }
  if (ch.hasStandingSpine) {
    const b = document.createElement("span");
    b.className = "badge badge-spine";
    b.textContent = lang === "zh" ? "Spine 立绘" : "Spine Portrait";
    badges.appendChild(b);
  }
  if (ch.hasChibiSpine) {
    const b = document.createElement("span");
    b.className = "badge badge-sd";
    b.textContent = lang === "zh" ? "局内小人" : "In-Game SD";
    badges.appendChild(b);
  }
  if (ch.hasCodex) {
    const b = document.createElement("span");
    b.className = "badge";
    b.textContent = "Codex";
    badges.appendChild(b);
  }

  body.append(topMeta, titleEl, subEl, badges);
  card.append(media, body);
  return card;
}

function renderGrid() {
  const token = ++state.renderToken;
  const list = getFilteredCharacters();
  els.resultMeta.textContent = t("showingCount", list.length, state.characters.length);
  els.grid.textContent = "";

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "empty-box";
    empty.textContent = t("emptySearch");
    els.grid.appendChild(empty);
    return;
  }

  let idx = 0;
  const step = () => {
    if (token !== state.renderToken) return;
    const frag = document.createDocumentFragment();
    const end = Math.min(idx + 30, list.length);
    for (; idx < end; idx++) {
      frag.appendChild(createCard(list[idx]));
    }
    els.grid.appendChild(frag);
    if (idx < list.length) requestAnimationFrame(step);
  };
  step();
}

function renderStats() {
  if (!state.stats) return;
  els.statChars.textContent = state.stats.characters ?? 0;
  els.statSkins.textContent = state.stats.skins ?? 0;
  els.statLive2d.textContent = state.stats.live2dModels ?? 0;
  els.statSpine.textContent = (state.stats.standingSpineModels ?? 0) + (state.stats.chibiSpineModels ?? 0);
}

function renderSkeletons() {
  els.grid.textContent = "";
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 12; i++) {
    const div = document.createElement("div");
    div.className = "skeleton-card";
    frag.appendChild(div);
  }
  els.grid.appendChild(frag);
}

function bindEvents() {
  els.search.addEventListener("input", (e) => {
    state.search = e.target.value;
    renderGrid();
  });

  els.sort.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderGrid();
  });

  if (els.rarity) {
    els.rarity.addEventListener("change", (e) => {
      state.rarity = e.target.value;
      renderGrid();
    });
  }

  for (const chip of els.filterChips) {
    chip.addEventListener("click", () => {
      state.filter = chip.dataset.filter;
      for (const other of els.filterChips) {
        other.classList.toggle("active", other === chip);
      }
      renderGrid();
    });
  }

  for (const chip of els.affChips) {
    chip.addEventListener("click", () => {
      state.afflatus = chip.dataset.afflatus;
      for (const other of els.affChips) {
        other.classList.toggle("active", other === chip);
      }
      renderGrid();
    });
  }
}

async function init() {
  applyStaticI18n();
  bindLangToggle(() => {
    renderGrid();
  });
  bindEvents();
  renderSkeletons();

  try {
    const res = await fetch("registry/v1/index.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.characters = data.characters || [];
    state.stats = data.stats || {};
    renderStats();
    renderGrid();
  } catch (err) {
    els.grid.innerHTML = `<div class="empty-box">Failed to load registry/v1/index.json: ${err.message}</div>`;
  }
}

init();
