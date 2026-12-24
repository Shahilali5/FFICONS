import { decodeMsgpack } from "./msgpack.js";

const REPO = "Shahilali5/FFICONS";
const CDN_BASE = `https://cdn.jsdelivr.net/gh/${REPO}@main`;
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/main`;
const FF_RES_BASE = "https://raw.githubusercontent.com/0xme/ff-resources/refs/heads/main/pngs/300x300";
const SHAH_ICON_BASE = "https://cdn.jsdelivr.net/gh/ShahGCreator/icon@main/PNG";
const SHAH_DATA_URL = "https://ff-item.pages.dev/data.msgpack.gz";
const PER_PAGE = 9;
const featured = new Map([
  "907192401", "710040006", "211039063",
  "904029011", "710037008", "907194206",
  "203000979", "710045007", "907292501",
].map((id, index) => [id, index]));

const RARITY_COLOR = {
  WHITE: "#94a3b8",
  GREEN: "#22c55e",
  BLUE: "#3b82f6",
  PURPLE: "#a855f7",
  PURPLE_PLUS: "#c084fc",
  ORANGE: "#f97316",
  ORANGE_PLUS: "#fb923c",
  RED: "#ef4444",
  CARD: "#eab308",
};

const state = {
  tab: "items",
  page: 1,
  search: "",
  az: "",
  sort: "featured",
  filters: { rarity: "", type: "", collection: "", version: "", hosted: "" },
  items: [],
  itemById: new Map(),
  cdnMap: new Map(),
  pngIds: [],
  pngSet: new Set(),
  profileIds: [],
  manifest: { counts: {}, chars: [], primes: [], fonts: [] },
  favorites: new Set(JSON.parse(localStorage.getItem("fficons:favs") || "[]")),
  liveLoaded: false,
  filtered: [],
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2000);
}

async function copyText(text, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label}: ${text}`);
  } catch {
    showToast("Copy failed — check browser permissions");
  }
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

function getUrlsForItem(item) {
  const id = String(item.itemID || item.id || "");
  const icon = item.icon || "";
  const urls = [];

  if (item._kind === "profile") {
    urls.push({ url: `${CDN_BASE}/profile/icons/${id}.png`, label: "FFICONS CDN" });
    urls.push({ url: `${RAW_BASE}/profile/icons/${id}.png`, label: "GitHub Raw" });
    return urls;
  }
  if (item._kind === "char") {
    urls.push({ url: `./chars/${id}.png`, label: "Local / Pages" });
    urls.push({ url: `${CDN_BASE}/chars/${id}.png`, label: "FFICONS CDN" });
    return urls;
  }
  if (item._kind === "prime") {
    urls.push({ url: `./prime/${id}`, label: "Local / Pages" });
    urls.push({ url: `${CDN_BASE}/prime/${id}`, label: "FFICONS CDN" });
    return urls;
  }

  if (state.pngSet.has(id) || item._kind === "png") {
    urls.push({ url: `${CDN_BASE}/PNG/${id}.png`, label: "FFICONS CDN" });
    urls.push({ url: `${RAW_BASE}/PNG/${id}.png`, label: "GitHub Raw" });
  }
  if (state.cdnMap.has(id)) {
    urls.push({ url: state.cdnMap.get(id), label: "Garena CDN" });
  }
  if (icon) {
    urls.push({ url: `${FF_RES_BASE}/${icon}.png`, label: "ff-resources" });
  }
  if (id) {
    urls.push({ url: `${SHAH_ICON_BASE}/${id}.png`, label: "ShahGCreator" });
  }
  return urls;
}

function attachImageWithFallback(img, candidates, onLoaded) {
  let idx = 0;
  const tryNext = () => {
    if (idx >= candidates.length) {
      img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ctext x='50%25' y='54%25' text-anchor='middle' fill='%2364748b' font-size='12' font-family='sans-serif'%3ENO IMG%3C/text%3E%3C/svg%3E";
      if (onLoaded) onLoaded("Missing");
      return;
    }
    const { url, label } = candidates[idx++];
    img.dataset.currentSrc = url;
    img.onerror = tryNext;
    img.onload = () => { if (onLoaded) onLoaded(label, url); };
    img.src = url;
  };
  tryNext();
}

function normalizeItem(raw) {
  return {
    itemID: String(raw.itemID || ""),
    description: String(raw.description || raw.name || "").trim(),
    description2: String(raw.description2 || "").trim(),
    icon: String(raw.icon || "").trim(),
    Rare: String(raw.Rare || "NONE").toUpperCase(),
    itemType: String(raw.itemType || raw.type || "NONE").toUpperCase(),
    collectionType: String(raw.collectionType || "NONE").toUpperCase(),
    tag: String(raw.tag || "").trim(),
  };
}

function mergeItems(base, extra) {
  const byId = new Map();
  for (const r of base) {
    const it = normalizeItem(r);
    if (it.itemID) byId.set(it.itemID, it);
  }
  for (const r of extra) {
    const it = normalizeItem(r);
    if (!it.itemID) continue;
    const prev = byId.get(it.itemID);
    if (!prev) {
      byId.set(it.itemID, it);
    } else {
      if (!prev.tag && it.tag) prev.tag = it.tag;
      if (!prev.description && it.description) prev.description = it.description;
      if (!prev.description2 && it.description2) prev.description2 = it.description2;
      if (!prev.icon && it.icon) prev.icon = it.icon;
    }
  }
  state.itemById = byId;
  state.items = [...byId.values()];
}

function populateFilters() {
  const rarities = new Set();
  const types = new Set();
  const collections = new Set();
  const versions = new Set();

  for (const it of state.items) {
    if (it.Rare && it.Rare !== "NONE") rarities.add(it.Rare);
    if (it.itemType && it.itemType !== "NONE") types.add(it.itemType);
    if (it.collectionType && it.collectionType !== "NONE") collections.add(it.collectionType);
    if (/^OB\d+$/i.test(it.tag)) versions.add(it.tag.toUpperCase());
  }

  const fill = (id, vals, label) => {
    const sel = $(id);
    const cur = sel.value;
    sel.innerHTML = `<option value="">${label}</option>` +
      vals.map((v) => `<option value="${v}">${v}</option>`).join("");
    sel.value = cur;
  };

  fill("filter-rarity", [...rarities].sort(), "All Rarities");
  fill("filter-type", [...types].sort(), "All Types");
  fill("filter-collection", [...collections].sort(), "All Collections");
  fill("filter-version", [...versions].sort((a, b) => Number(b.slice(2)) - Number(a.slice(2))), "All Versions");
}

function matchesQuery(item, q) {
  if (!q) return true;
  const orGroups = q.split("&&").map((s) => s.trim()).filter(Boolean);
  const hay = `${item.itemID} ${item.description} ${item.description2} ${item.icon} ${item.Rare} ${item.itemType} ${item.tag}`.toLowerCase();

  return orGroups.some((group) => {
    const terms = group.split("&").map((s) => s.trim()).filter(Boolean);
    return terms.every((term) => {
      const m = term.match(/^([a-z]+):(.*)$/i);
      if (m) {
        const [, k, v] = m;
        const val = v.toLowerCase();
        if (k === "id") return item.itemID.toLowerCase().includes(val);
        if (k === "rarity" || k === "rare") return (item.Rare || "").toLowerCase().includes(val);
        if (k === "type") return (item.itemType || "").toLowerCase().includes(val);
        if (k === "tag" || k === "ob") return (item.tag || "").toLowerCase().includes(val);
        if (k === "icon") return (item.icon || "").toLowerCase().includes(val);
      }
      return hay.includes(term.toLowerCase());
    });
  });
}

function buildActiveList() {
  const q = state.search.trim();
  const az = state.az;
  let list = [];

  if (state.tab === "items") {
    list = state.items.filter((it) => {
      if (state.filters.rarity && it.Rare !== state.filters.rarity) return false;
      if (state.filters.type && it.itemType !== state.filters.type) return false;
      if (state.filters.collection && it.collectionType !== state.filters.collection) return false;
      if (state.filters.version && it.tag.toUpperCase() !== state.filters.version) return false;
      if (state.filters.hosted === "local" && !state.pngSet.has(it.itemID)) return false;
      if (state.filters.hosted === "external" && state.pngSet.has(it.itemID)) return false;
      if (az && !(it.description || "").toUpperCase().startsWith(az)) return false;
      return matchesQuery(it, q);
    });
  } else if (state.tab === "pngs") {
    list = state.pngIds
      .filter((id) => !q || id.includes(q))
      .map((id) => {
        const meta = state.itemById.get(id);
        return { itemID: id, description: meta?.description || `PNG #${id}`, Rare: meta?.Rare || "NONE", itemType: meta?.itemType || "PNG", _kind: "png" };
      });
  } else if (state.tab === "profiles") {
    list = state.profileIds
      .filter((id) => !q || id.includes(q))
      .map((id) => ({ itemID: id, description: `Profile #${id}`, Rare: "NONE", itemType: "PROFILE_ICON", _kind: "profile" }));
  } else if (state.tab === "chars") {
    list = state.manifest.chars
      .map((id) => {
        const meta = state.itemById.get(id);
        return { itemID: id, description: meta?.description || `Character #${id}`, description2: meta?.description2 || "", Rare: meta?.Rare || "NONE", itemType: "CHARACTER", _kind: "char" };
      })
      .filter((it) => (!az || it.description.toUpperCase().startsWith(az)) && matchesQuery(it, q));
  } else if (state.tab === "primes") {
    list = state.manifest.primes
      .filter((f) => !q || f.toLowerCase().includes(q.toLowerCase()))
      .map((f) => ({ itemID: f, description: f.replace(".png", "").toUpperCase(), Rare: "ORANGE", itemType: "PRIME_BADGE", _kind: "prime" }));
  } else if (state.tab === "favorites") {
    list = [...state.favorites].map((id) => {
      const meta = state.itemById.get(id);
      if (meta) return meta;
      return { itemID: id, description: `Saved #${id}`, Rare: "NONE", itemType: state.pngSet.has(id) ? "PNG" : "PROFILE_ICON", _kind: state.pngSet.has(id) ? "png" : "profile" };
    }).filter((it) => matchesQuery(it, q));
  }

  const s = state.sort;
  if (s === "featured" && state.tab === "items") {
    const rank = item => featured.get(item.itemID) ?? featured.size;
    list.sort((a, b) => rank(a) - rank(b));
  } else if (s === "name-asc") list.sort((a, b) => (a.description || a.itemID).localeCompare(b.description || b.itemID));
  else if (s === "name-desc") list.sort((a, b) => (b.description || b.itemID).localeCompare(a.description || a.itemID));
  else if (s === "id-asc") list.sort((a, b) => a.itemID.localeCompare(b.itemID, undefined, { numeric: true }));
  else if (s === "id-desc") list.sort((a, b) => b.itemID.localeCompare(a.itemID, undefined, { numeric: true }));

  state.filtered = list;
}

function renderAZ() {
  const azEl = $("az-jump");
  if (state.tab !== "items" && state.tab !== "chars") {
    azEl.classList.add("hidden");
    return;
  }
  azEl.classList.remove("hidden");
  const letters = ["", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  azEl.innerHTML = letters
    .map((l) => `<button class="az-btn ${state.az === l ? "active" : ""}" data-az="${l}">${l || "ALL"}</button>`)
    .join("");
}

function renderGrid() {
  const grid = $("grid-view");
  const pag = $("pagination");
  const total = state.filtered.length;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  if (state.page > pages) state.page = pages;

  const start = (state.page - 1) * PER_PAGE;
  const slice = state.filtered.slice(start, start + PER_PAGE);

  $("status-text").textContent = `${total ? (start + 1).toLocaleString() : 0}–${(start + slice.length).toLocaleString()} of ${total.toLocaleString()} results`;
  grid.innerHTML = "";

  if (!slice.length) {
    grid.innerHTML = `<div class="panel" style="grid-column:1/-1;text-align:center;">No matching items found.</div>`;
    pag.classList.add("hidden");
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of slice) {
    const card = document.createElement("article");
    card.className = "card";
    const isFav = state.favorites.has(item.itemID);
    card.style.setProperty("--rarity", RARITY_COLOR[item.Rare] || "var(--border)");
    card.innerHTML = `
      <button class="card-open">
        <span class="card-thumb"><img alt="" /></span>
        <span class="card-title"></span>
        <span class="card-sub"></span>
      </button>
      <button class="card-fav ${isFav ? "saved" : ""}" aria-pressed="${isFav}" aria-label="Favorite" title="Toggle favorite">${isFav ? "★" : "☆"}</button>
    `;
    card.querySelector(".card-title").textContent = item.description || "(Unnamed)";
    card.querySelector(".card-sub").textContent = "#" + item.itemID;
    const urls = getUrlsForItem(item);
    if (featured.has(item.itemID) && (!item._kind || item._kind === "png")) {
      urls.unshift({ url: `./app/featured/${item.itemID}.webp` });
    }
    attachImageWithFallback(card.querySelector("img"), urls);

    card.querySelector(".card-fav").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(item.itemID);
      e.currentTarget.classList.toggle("saved", state.favorites.has(item.itemID));
      e.currentTarget.setAttribute("aria-pressed", state.favorites.has(item.itemID));
      e.currentTarget.textContent = state.favorites.has(item.itemID) ? "★" : "☆";
    });

    card.querySelector(".card-open").addEventListener("click", () => openModal(item));
    frag.appendChild(card);
  }
  grid.appendChild(frag);

  pag.classList.toggle("hidden", pages <= 1);
  $("page-number").value = state.page;
  $("page-number").max = pages;
  $("page-info").textContent = `/ ${pages.toLocaleString()}`;
  $("page-prev").disabled = state.page <= 1;
  $("page-next").disabled = state.page >= pages;
}

function renderFonts() {
  const el = $("fonts-view");
  const sample = state.search || "FFICONS · Free Fire A–Z 0123456789";
  el.innerHTML = state.manifest.fonts.map((f, i) => {
    const face = `ff_font_${i}`;
    const style = document.createElement("style");
    style.textContent = `@font-face { font-family: '${face}'; src: url('./fonts/${f}'); }`;
    document.head.appendChild(style);
    return `
      <div class="panel">
        <h3>${f}</h3>
        <div class="font-sample" style="font-family:'${face}',sans-serif">${sample}</div>
        <div class="modal-actions">
          <a class="pill-btn" href="./fonts/${f}" download>Download TTF</a>
          <button class="pill-btn outline" onclick="navigator.clipboard.writeText('${CDN_BASE}/fonts/${f}')">Copy CDN URL</button>
        </div>
      </div>`;
  }).join("");
  $("status-text").textContent = `${state.manifest.fonts.length} fonts available (type in search bar to preview custom text)`;
}

function renderApiDocs() {
  const el = $("api-view");
  el.innerHTML = `
    <div class="panel">
      <h3>Interactive CDN Endpoint Tester</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <input id="api-test-id" type="text" value="907092607" placeholder="Enter Item ID" style="padding:8px 12px;border-radius:8px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);" />
        <button id="api-test-btn" class="pill-btn">Test Icon</button>
      </div>
      <div id="api-test-out" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;"></div>
    </div>
    <div class="panel">
      <h3>CDN Endpoints (Zero Rate Limits)</h3>
      <pre>Item Icon (PNG):  ${CDN_BASE}/PNG/{itemID}.png
Profile Icon:     ${CDN_BASE}/profile/icons/{id}.png
Character Art:    ${CDN_BASE}/chars/{charID}.png
Prime Badge:      ${CDN_BASE}/prime/prime{0-8}.png
GitHub Raw:       ${RAW_BASE}/PNG/{itemID}.png</pre>
    </div>
    <div class="panel">
      <h3>Code Examples (JS / Python / cURL)</h3>
      <pre>// JavaScript
const iconUrl = \`${CDN_BASE}/PNG/\${itemID}.png\`;

# Python
url = f"${CDN_BASE}/PNG/{item_id}.png"

# cURL
curl -I "${CDN_BASE}/PNG/907092607.png"</pre>
    </div>
  `;

  const runTest = () => {
    const id = $("api-test-id").value.trim() || "907092607";
    const url = `${CDN_BASE}/PNG/${id}.png`;
    $("api-test-out").innerHTML = `
      <img src="${url}" style="width:72px;height:72px;object-fit:contain;background:var(--surface-2);border-radius:10px;padding:6px;" />
      <div>
        <div><strong>${url}</strong></div>
        <button class="pill-btn outline" style="margin-top:6px" id="api-copy-test">Copy URL</button>
      </div>`;
    $("api-copy-test").onclick = () => copyText(url, "CDN URL copied");
  };
  $("api-test-btn").onclick = runTest;
  runTest();
  $("status-text").textContent = "FFICONS CDN API & Developer Documentation";
}

function openModal(item) {
  const dlg = $("detail-modal");
  const id = item.itemID;
  const cdnUrl = item._kind === "profile"
    ? `${CDN_BASE}/profile/icons/${id}.png`
    : item._kind === "char"
      ? `${CDN_BASE}/chars/${id}.png`
      : item._kind === "prime"
        ? `${CDN_BASE}/prime/${id}`
        : `${CDN_BASE}/PNG/${id}.png`;
  const rawUrl = cdnUrl.replace(CDN_BASE, RAW_BASE);

  $("modal-title").textContent = item.description || `Item #${id}`;
  $("modal-id-row").textContent = `ID: ${id}`;
  $("modal-desc").textContent = item.description2 || "No description available.";
  $("modal-tags").innerHTML = [item.Rare, item.itemType, item.tag]
    .filter((t) => t && t !== "NONE")
    .map((t) => `<span class="tag-pill">${t}</span>`)
    .join("");

  $("modal-meta").innerHTML = `
    <div><dt>Icon Key</dt><dd>${item.icon || "—"}</dd></div>
    <div><dt>Collection</dt><dd>${item.collectionType || "NONE"}</dd></div>
    <div><dt>Hosted in PNG/</dt><dd>${state.pngSet.has(id) ? "Yes" : "Fallback"}</dd></div>
    <div><dt>Version</dt><dd>${item.tag || "—"}</dd></div>
  `;

  const img = $("modal-img");
  $("modal-src-badge").textContent = "Loading…";
  attachImageWithFallback(img, getUrlsForItem(item), (label, resolvedUrl) => {
    $("modal-src-badge").textContent = label;
    $("act-download").href = resolvedUrl || cdnUrl;
    $("act-lens").href = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(resolvedUrl || cdnUrl)}`;
  });

  $("act-copy-id").onclick = () => copyText(id, "ID copied");
  $("act-copy-cdn").onclick = () => copyText(cdnUrl, "CDN URL copied");
  $("act-copy-raw").onclick = () => copyText(rawUrl, "Raw URL copied");
  $("act-fav").textContent = state.favorites.has(id) ? "★ Saved" : "☆ Favorite";
  $("act-fav").onclick = () => {
    toggleFavorite(id);
    if (state.tab !== "favorites") renderGrid();
    $("act-fav").textContent = state.favorites.has(id) ? "★ Saved" : "☆ Favorite";
  };

  dlg.showModal();
}

function toggleFavorite(id) {
  if (state.favorites.has(id)) state.favorites.delete(id);
  else state.favorites.add(id);
  localStorage.setItem("fficons:favs", JSON.stringify([...state.favorites]));
  $("count-favorites").textContent = state.favorites.size;
  if (state.tab === "favorites") render();
}

function render() {
  const isItems = state.tab === "items";
  const isFonts = state.tab === "fonts";
  const isApi = state.tab === "api";

  $("section-title").textContent = document.querySelector(".tab.active").firstChild.textContent.trim();
  $("filter-toggle").classList.toggle("hidden", !isItems && state.tab !== "chars");
  $("filter-panel").classList.toggle("hidden", $("filter-toggle").getAttribute("aria-expanded") !== "true");
  $("toolbar").classList.toggle("hidden", isFonts || isApi);
  $("filters-row").classList.toggle("hidden", !isItems);
  $("grid-view").classList.toggle("hidden", isFonts || isApi);
  $("fonts-view").classList.toggle("hidden", !isFonts);
  $("api-view").classList.toggle("hidden", !isApi);
  $("pagination").classList.toggle("hidden", isFonts || isApi);

  const activeFilters = state.az || (isItems && Object.values(state.filters).some(Boolean));
  const hasFilters = state.search || activeFilters;
  $("filter-toggle").classList.toggle("active", Boolean(activeFilters));
  $("btn-reset").classList.toggle("hidden", !hasFilters);

  renderAZ();
  if (isFonts) return renderFonts();
  if (isApi) return renderApiDocs();

  buildActiveList();
  renderGrid();
}

async function syncLiveOB(silent = false) {
  try {
    if (!silent) showToast("Fetching live OB index…");
    const res = await fetch(SHAH_DATA_URL);
    if (!res.ok) throw new Error(res.status);
    let buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream === "function") {
      buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }
    const decoded = decodeMsgpack(buf);
    if (Array.isArray(decoded)) {
      mergeItems(state.items, decoded);
      state.liveLoaded = true;
      $("count-items").textContent = state.items.length.toLocaleString();
      populateFilters();
      render();
      if (!silent) showToast(`Synced ${state.items.length.toLocaleString()} total items`);
    }
  } catch {
    if (!silent) showToast("Live OB sync unavailable right now");
  }
}

async function init() {
  const savedTheme = localStorage.getItem("fficons:theme") || "dark";
  document.documentElement.dataset.theme = savedTheme;
  $("count-favorites").textContent = state.favorites.size;

  try {
    const [manifest, pngIds, profileIds, items, cdn, shahLocal] = await Promise.all([
      fetchJson("./data/manifest.json"),
      fetchJson("./data/png_ids.json"),
      fetchJson("./data/profile_ids.json"),
      fetchJson("./data/itemid2/itemData.json"),
      fetchJson("./data/itemid2/cdn.json"),
      fetchJson("./data/shah_items.json").catch(() => []),
    ]);

    state.manifest = manifest;
    state.pngIds = pngIds;
    state.pngSet = new Set(pngIds);
    state.profileIds = profileIds;
    for (const obj of cdn) {
      for (const [k, v] of Object.entries(obj)) state.cdnMap.set(k, v);
    }

    mergeItems(items, shahLocal);
    $("count-items").textContent = state.items.length.toLocaleString();
    $("count-pngs").textContent = pngIds.length.toLocaleString();
    $("count-profiles").textContent = profileIds.length.toLocaleString();
    $("count-chars").textContent = manifest.chars.length;
    $("count-primes").textContent = manifest.primes.length;
    $("count-fonts").textContent = manifest.fonts.length;

    populateFilters();
    render();
  } catch (err) {
    $("status-text").textContent = `Error loading data: ${err.message}`;
  }
}

// Event listeners
$("filter-toggle").addEventListener("click", e => {
  const hidden = $("filter-panel").classList.toggle("hidden");
  e.currentTarget.setAttribute("aria-expanded", String(!hidden));
});
$("brand-home").addEventListener("click", () => {
  document.querySelector('[data-tab="items"]').click();
  $("btn-reset").click();
});
$("page-form").addEventListener("submit", e => {
  e.preventDefault();
  state.page = $("page-number").valueAsNumber;
  renderGrid();
  window.scrollTo({ top: 0, behavior: "smooth" });
});
$("nav-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
  btn.classList.add("active");
  state.tab = btn.dataset.tab;
  $("filter-toggle").setAttribute("aria-expanded", "false");
  $("sort-select").options[0].hidden = state.tab !== "items";
  if (state.tab !== "items" && state.sort === "featured") state.sort = "default";
  else if (state.tab === "items" && state.sort === "default") state.sort = "featured";
  $("sort-select").value = state.sort;
  state.page = 1;
  state.az = "";
  render();
});

let searchTimer;
$("search-input").addEventListener("input", (e) => {
  state.search = e.target.value;
  $("search-clear").classList.toggle("hidden", !state.search);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.page = 1; render(); }, 160);
});

$("search-clear").addEventListener("click", () => {
  $("search-input").value = "";
  state.search = "";
  $("search-clear").classList.add("hidden");
  state.page = 1;
  render();
});

$("az-jump").addEventListener("click", (e) => {
  const btn = e.target.closest(".az-btn");
  if (!btn) return;
  state.az = btn.dataset.az;
  state.page = 1;
  render();
});

for (const [elId, key] of [
  ["filter-rarity", "rarity"],
  ["filter-type", "type"],
  ["filter-collection", "collection"],
  ["filter-version", "version"],
  ["filter-hosted", "hosted"],
]) {
  $(elId).addEventListener("change", (e) => {
    state.filters[key] = e.target.value;
    state.page = 1;
    render();
  });
}

$("sort-select").addEventListener("change", (e) => {
  state.sort = e.target.value;
  state.page = 1;
  render();
});

$("btn-reset").addEventListener("click", () => {
  $("search-input").value = "";
  state.search = "";
  state.az = "";
  state.filters = { rarity: "", type: "", collection: "", version: "", hosted: "" };
  ["filter-rarity", "filter-type", "filter-collection", "filter-version", "filter-hosted"].forEach((id) => ($(id).value = ""));
  $("search-clear").classList.add("hidden");
  state.page = 1;
  render();
});

$("page-prev").addEventListener("click", () => { state.page--; renderGrid(); window.scrollTo({ top: 0, behavior: "smooth" }); });
$("page-next").addEventListener("click", () => { state.page++; renderGrid(); window.scrollTo({ top: 0, behavior: "smooth" }); });
$("btn-theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("fficons:theme", next);
});
$("btn-live-sync").addEventListener("click", () => syncLiveOB(false));
$("modal-close").addEventListener("click", () => $("detail-modal").close());
$("detail-modal").addEventListener("click", (e) => { if (e.target === $("detail-modal")) $("detail-modal").close(); });
document.querySelector(".bg-switcher").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  document.querySelectorAll(".bg-switcher .chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active");
  $("modal-preview-box").className = `preview-box ${chip.dataset.bg}`;
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== $("search-input")) {
    e.preventDefault();
    $("search-input").focus();
  } else if (e.key === "Escape" && $("detail-modal").open) {
    $("detail-modal").close();
  }
});

init();
