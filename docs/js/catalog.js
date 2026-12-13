// Catalog page logic (Pure Vanilla ES Module — zero TypeScript, zero Vite)
import { applyStaticI18n, bindLangToggle, getLang, t } from "./i18n.js";
import { isCombatRole } from "./combat-roster.js";
import { profileImage } from "./profile-image.js";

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
  reset: document.getElementById("clearFilters"),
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
    ...(ch.charId === "3028" ? ["3999", "残留影像"] : []),
    ch.afflatus,
    ch.releaseVersion,
    ch.releaseVersion && "v" + ch.releaseVersion,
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
  if (AFF_LABEL_KEY[ch.afflatus]) card.classList.add("aff-" + ch.afflatus);
  card.dataset.id = ch.charId;
  card.href = `character.html?id=${encodeURIComponent(ch.charId)}`;

  const media = document.createElement("div");
  media.className = "card-media";

  if (ch.cardThumb || ch.thumb) {
    const img = document.createElement("img");
    if (ch.cardThumb && ch.thumb) {
      img.addEventListener("error", () => { img.src = ch.thumb; }, {once:true});
    }
    img.src = ch.cardThumb || ch.thumb;
    img.alt = primaryName;
    img.width = 480;
    img.height = 640;
    img.loading = "lazy";
    img.decoding = "async";
    media.appendChild(img);
  } else if (ch.profileOnly) {
    card.classList.add("profile-card");
    const emblem = new Image(54, 54);
    emblem.src = AFF_ICON_SRC[ch.afflatus];
    emblem.alt = t(AFF_LABEL_KEY[ch.afflatus]);
    media.append(emblem);
    profileImage(emblem, ch);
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
  const count = document.createElement("span");
  count.className = "garment-count";
  count.textContent = ch.profileModel ? (lang === "zh" ? "剧情 Live2D" : "Story Live2D") : ch.profileOnly
    ? (lang === "zh" ? "暂无模型" : "No model") : t("skinsBadge", ch.skinCount);
  topMeta.appendChild(count);

  const titleEl = document.createElement("h2");
  titleEl.className = "card-name";
  if (AFF_ICON_SRC[ch.afflatus]) {
    const icon = document.createElement("img");
    icon.src = AFF_ICON_SRC[ch.afflatus];
    icon.alt = t(AFF_LABEL_KEY[ch.afflatus]);
    icon.title = icon.alt;
    icon.className = "aff-icon";
    icon.width = icon.height = 21;
    titleEl.append(icon);
  }
  const name = document.createElement("span");
  name.textContent = primaryName;
  titleEl.append(name);

  const subEl = document.createElement("div");
  subEl.className = "card-subname";
  subEl.textContent = secondaryName && secondaryName !== primaryName ? secondaryName : `ID ${ch.charId}`;

  const badges = document.createElement("div");
  badges.className = "badge-row";

  if (ch.profileOnly) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = ch.hasSkills
      ? (lang === "zh" ? "技能与属性" : "Skills & stats")
      : (lang === "zh" ? "人物资料" : "Biography");
    badges.appendChild(badge);
  }

  if (ch.hasLive2D && !ch.profileModel) {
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

  const details = document.createElement("div");
  details.className = "file-info";
  const version = ch.releaseVersion && (ch.releaseVersion.startsWith("S") ? ch.releaseVersion : "v"+ch.releaseVersion);
  details.textContent = ["No. "+ch.charId, version].filter(Boolean).join("  /  ");
  card.title = [primaryName, secondaryName, details.textContent].filter(Boolean).join(" · ");
  body.append(topMeta, titleEl, subEl, badges, details);
  card.append(media, body);
  return card;
}

function renderGrid() {
  const token = ++state.renderToken;
  const list = getFilteredCharacters();
  els.resultMeta.textContent = t("showingCount", list.length, state.characters.length);
  els.reset.hidden = !state.search && state.filter === "all" && state.afflatus === "all" && state.rarity === "all";
  els.search.setAttribute("aria-label", t("searchPlaceholder"));
  for (const chip of [...els.filterChips, ...els.affChips]) {
    const active = chip.dataset.filter === state.filter || chip.dataset.afflatus === state.afflatus;
    chip.classList.toggle("active", active);
    chip.setAttribute("aria-pressed", String(active));
  }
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
  els.statLive2d.textContent = state.stats.live2d;
  els.statSpine.textContent = state.stats.spine;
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
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
      event.target.matches("input,textarea,select,[contenteditable]")) return;
    event.preventDefault();
    els.search.focus();
    els.search.select();
  });
  els.reset.addEventListener("click", () => {
    els.search.value = state.search = "";
    els.rarity.value = state.rarity = state.afflatus = state.filter = "all";
    renderGrid();
    els.search.focus({preventScroll:true});
  });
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
      renderGrid();
    });
  }

  for (const chip of els.affChips) {
    chip.addEventListener("click", () => {
      state.afflatus = chip.dataset.afflatus;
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
    const res = await fetch("registry/v1/index.json?v=cards42", {cache:"no-cache"});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // The registry retains shared records for historical links. The gallery
    // lists each character once, matching the roster used by the simulator.
    const entries = data.characters || [];
    state.characters = entries.filter(ch => isCombatRole(ch.charId));
    const duplicates = entries.filter(ch => !isCombatRole(ch.charId));
    const sharedSpine = duplicates.reduce((n, ch) =>
      n + ch.skinCount * (Number(ch.hasStandingSpine) + Number(ch.hasChibiSpine)), 0);
    state.stats = {
      characters: state.characters.length,
      skins: state.characters.reduce((n,ch) => n + ch.skinCount, 0),
      live2d: (data.stats.live2dModels ?? 0) + (data.stats.storyLive2dModels ?? 0),
      spine: (data.stats.standingSpineModels ?? 0) + (data.stats.chibiSpineModels ?? 0) - sharedSpine,
    };
    renderStats();
    renderGrid();
  } catch (err) {
    els.grid.innerHTML = `<div class="empty-box">Failed to load registry/v1/index.json: ${err.message}</div>`;
  }
}

init();
