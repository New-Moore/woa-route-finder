// WoA 航線利潤查詢 — front end. Data comes from site/data, built by scripts/build_data.py.

const DATA = "data";
const $ = (sel) => document.querySelector(sel);
const fmt0 = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const regionName = (() => {
  try { return new Intl.DisplayNames(["zh-Hant"], { type: "region" }); } catch { return null; }
})();

// ------------------------------------------------------------------ state
const state = {
  meta: null,
  col: {},                 // column name -> index in a route row
  cache: new Map(),        // departure code -> rows
  rows: [],                // rows for the current departure(s), each tagged with its departure
  view: [],                // filtered + sorted rows
  f: {
    dep: "", to: "", ac: "", maker: "", load: "", size: "",
    min: "", max: "", tested: false, sort: "perHour", dir: "desc", page: 1, per: 100,
  },
};

const COLUMNS = [
  { key: "dep",   label: "出發",     cls: "",          sort: "dep",  show: () => state.f.dep === "*" },
  { key: "to",    label: "目的地",   cls: "",          sort: "to" },
  { key: "ac",    label: "機型",     cls: "",          sort: "ac" },
  { key: "dist",  label: "距離 NM",  cls: "num",       sort: "dist" },
  { key: "time",  label: "往返時間", cls: "num hide-sm", sort: "time" },
  { key: "conf",  label: "座位 / 載貨", cls: "hide-sm" },
  { key: "pred",  label: "遊戲預估", cls: "num hide-sm", sort: "pred" },
  { key: "profit", label: "往返淨利", cls: "num",      sort: "profit" },
  { key: "perHour", label: "每小時淨利", cls: "num",   sort: "perHour" },
  { key: "testProfit", label: "實測淨利", cls: "num",  sort: "testProfit" },
  { key: "by",    label: "提供者",   cls: "hide-sm" },
];

// ------------------------------------------------------------------ helpers
const v = (row, name) => row[state.col[name]];
const money = (n) => (n == null ? "—" : fmt0.format(n));
const hm = (sec) => {
  if (sec == null) return "—";
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const flagSupported = (() => {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return false;
  c.font = "16px sans-serif";
  return c.measureText("🇯🇵").width < c.measureText("JP").width * 1.2 && c.measureText("🇯🇵").width > 0;
})();
function flag(iso) {
  if (!iso) return "";
  if (!flagSupported) return `<span class="badge flag muted">${esc(iso)}</span>`;
  const emoji = String.fromCodePoint(...[...iso.toUpperCase()].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));
  return `<span class="flag" aria-hidden="true">${emoji}</span>`;
}
function airport(code) {
  const a = state.meta.airports[code] || [code, "", null];
  const zhCountry = a[2] && regionName ? regionName.of(a[2]) : a[1];
  return { code, name: a[0], country: a[1], iso: a[2], zhCountry: zhCountry || a[1] };
}
const aircraft = (code) => state.meta.aircraft[code] || { name: code };
const loadLabel = (l) => (l === "Cargo" ? "貨機" : l === "Passenger" ? "客機" : "—");

function confText(row) {
  const cargo = v(row, "cargo");
  if (cargo != null) return `<span class="badge cargo">貨</span> ${fmt0.format(cargo)} kg`;
  return [v(row, "e"), v(row, "b"), v(row, "f")]
    .map((n, i) => (n ? `${n}${"EBF"[i]}` : null)).filter(Boolean).join(" / ") || "—";
}

// ------------------------------------------------------------------ data
async function getJSON(path) {
  const r = await fetch(`${DATA}/${path}`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

async function loadDeparture(dep) {
  if (!state.cache.has(dep)) {
    const { rows } = await getJSON(`routes/${dep}.json`);
    rows.forEach((r) => (r.dep = dep));
    state.cache.set(dep, rows);
  }
  return state.cache.get(dep);
}

async function loadRows() {
  const deps = state.f.dep === "*" ? Object.keys(state.meta.departures) : [state.f.dep];
  setLoading(true, deps.length > 1 ? `正在載入全部 ${deps.length} 個機場…` : `正在載入 ${deps[0]} 的航線…`);
  try {
    const parts = await Promise.all(deps.map(loadDeparture));
    state.rows = parts.flat();
  } finally {
    setLoading(false);
  }
}

// ------------------------------------------------------------------ filtering
function matchesDest(code, q) {
  if (!q) return true;
  const a = airport(code);
  return [a.code, a.name, a.country, a.zhCountry].some((s) => s && s.toLowerCase().includes(q));
}

function acAllowed(code) {
  const a = aircraft(code), f = state.f;
  return (!f.maker || a.maker === f.maker) && (!f.load || a.load === f.load) && (!f.size || a.size === f.size);
}

function applyFilters() {
  const f = state.f;
  const q = f.to.trim().toLowerCase();
  const min = f.min === "" ? -Infinity : Number(f.min);
  const max = f.max === "" ? Infinity : Number(f.max);
  const destOk = new Map();
  const acOk = new Map();
  let out = state.rows.filter((r) => {
    const to = v(r, "to"), ac = v(r, "ac"), d = v(r, "dist");
    if (f.ac && ac !== f.ac) return false;
    if (!acOk.has(ac)) acOk.set(ac, acAllowed(ac));
    if (!acOk.get(ac)) return false;
    if (d < min || d > max) return false;
    if (f.tested && v(r, "testProfit") == null) return false;
    if (!destOk.has(to)) destOk.set(to, matchesDest(to, q));
    return destOk.get(to);
  });

  const key = f.sort, dir = f.dir === "asc" ? 1 : -1;
  const get = key === "dep" ? (r) => r.dep : (r) => v(r, key);
  out.sort((a, b) => {
    const x = get(a), y = get(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;               // blanks always last
    if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir;
  });
  state.view = out;
}

// ------------------------------------------------------------------ rendering
function renderHead() {
  $("#headRow").innerHTML = COLUMNS.filter((c) => !c.show || c.show()).map((c) => {
    const sorted = c.sort && c.sort === state.f.sort;
    const cls = [c.cls, sorted ? "sorted" : "", sorted && state.f.dir === "asc" ? "asc" : ""].join(" ").trim();
    return `<th class="${cls}" ${c.sort ? `data-sort="${c.sort}"` : ""} scope="col">${c.label}</th>`;
  }).join("");
}

function cell(c, r) {
  switch (c.key) {
    case "dep": return `<td><span class="code">${r.dep}</span></td>`;
    case "to": {
      const a = airport(v(r, "to"));
      return `<td>${flag(a.iso)}<span class="code">${a.code}</span><span class="sub">${esc(a.name)}</span></td>`;
    }
    case "ac": {
      const a = aircraft(v(r, "ac"));
      return `<td><span class="code">${esc(v(r, "ac"))}</span><span class="sub">${esc(a.name || "")}</span></td>`;
    }
    case "dist": return `<td class="num">${fmt0.format(v(r, "dist"))}</td>`;
    case "time": return `<td class="${c.cls}">${hm(v(r, "time"))}</td>`;
    case "conf": return `<td class="${c.cls}">${confText(r)}</td>`;
    case "pred": return `<td class="${c.cls}">${money(v(r, "pred"))}</td>`;
    case "profit": {
      const p = v(r, "profit");
      return `<td class="num profit ${p < 0 ? "neg" : ""}">${money(p)}</td>`;
    }
    case "perHour": return `<td class="num">${money(v(r, "perHour"))}</td>`;
    case "testProfit": {
      const t = v(r, "testProfit");
      return `<td class="num">${t == null ? '<span class="muted">—</span>' : `<span class="badge tested">實測</span> ${money(t)}`}</td>`;
    }
    case "by": {
      const i = v(r, "by");
      return `<td class="${c.cls} muted">${i >= 0 ? esc(state.meta.contributors[i]) : ""}</td>`;
    }
  }
  return "<td></td>";
}

function renderTable() {
  const { page, per } = state.f;
  const pages = Math.max(1, Math.ceil(state.view.length / per));
  if (page > pages) state.f.page = pages;
  const start = (state.f.page - 1) * per;
  const slice = state.view.slice(start, start + per);
  const cols = COLUMNS.filter((c) => !c.show || c.show());

  renderHead();
  $("#tbody").innerHTML = slice.map((r, i) =>
    `<tr data-i="${start + i}">${cols.map((c) => cell(c, r)).join("")}</tr>`).join("");
  $("#empty").hidden = state.view.length > 0;

  const tested = state.view.reduce((n, r) => n + (v(r, "testProfit") != null ? 1 : 0), 0);
  $("#summary").innerHTML = state.view.length
    ? `找到 <b>${fmt0.format(state.view.length)}</b> 條航線，其中 <b>${fmt0.format(tested)}</b> 條有玩家實測` +
      ` · 第 ${fmt0.format(start + 1)}–${fmt0.format(start + slice.length)} 條`
    : "沒有符合條件的航線";
  renderPager(pages);
}

function renderPager(pages) {
  const p = state.f.page;
  if (pages <= 1) { $("#pager").innerHTML = ""; return; }
  const nums = new Set([1, pages, p - 2, p - 1, p, p + 1, p + 2].filter((n) => n >= 1 && n <= pages));
  const list = [...nums].sort((a, b) => a - b);
  let html = `<button data-page="${p - 1}" ${p === 1 ? "disabled" : ""}>‹ 上一頁</button>`;
  list.forEach((n, i) => {
    if (i && n - list[i - 1] > 1) html += "<span>…</span>";
    html += `<button data-page="${n}" class="${n === p ? "on" : ""}">${n}</button>`;
  });
  html += `<button data-page="${p + 1}" ${p === pages ? "disabled" : ""}>下一頁 ›</button>`;
  $("#pager").innerHTML = html;
}

function renderDepChips() {
  const deps = state.meta.departures;
  const chips = Object.keys(deps).map((code) => {
    const a = airport(code);
    return `<button type="button" class="chip ${state.f.dep === code ? "on" : ""}" data-dep="${code}" role="radio"
      aria-checked="${state.f.dep === code}" title="${esc(a.name)}，${esc(a.zhCountry)} · ${fmt0.format(deps[code])} 條航線">
      <code>${code}</code><small>${esc(a.name)}</small></button>`;
  });
  chips.push(`<button type="button" class="chip ${state.f.dep === "*" ? "on" : ""}" data-dep="*" role="radio"
    aria-checked="${state.f.dep === "*"}" title="一次載入所有機場（資料量較大）"><code>ALL</code><small>全部機場</small></button>`);
  $("#depChips").innerHTML = chips.join("");
}

function renderAircraftOptions() {
  const byMaker = {};
  Object.entries(state.meta.aircraft)
    .filter(([code]) => acAllowed(code))
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([code, a]) => (byMaker[a.maker || "其他"] ||= []).push([code, a]));
  if (state.f.ac && !acAllowed(state.f.ac)) state.f.ac = "";
  const sel = $("#acSelect");
  sel.innerHTML = `<option value="">全部機型（${Object.values(byMaker).flat().length}）</option>` +
    Object.keys(byMaker).sort().map((m) => `<optgroup label="${esc(m)}">` +
      byMaker[m].map(([code, a]) =>
        `<option value="${code}">${code} · ${esc(a.name || "")}${a.load === "Cargo" ? "（貨機）" : ""}</option>`).join("") +
      "</optgroup>").join("");
  sel.value = state.f.ac;
}

function renderStaticControls() {
  const makers = [...new Set(Object.values(state.meta.aircraft).map((a) => a.maker).filter(Boolean))].sort();
  $("#makerSelect").innerHTML = `<option value="">全部</option>` +
    makers.map((m) => `<option>${esc(m)}</option>`).join("");
  const sizes = [...new Set(Object.values(state.meta.aircraft).map((a) => a.size).filter(Boolean))].sort();
  $("#sizeSeg").innerHTML = `<button type="button" data-v="">全部</button>` +
    sizes.map((s) => `<button type="button" data-v="${s}">${s}</button>`).join("");
}

function syncControls() {
  const f = state.f;
  $("#destInput").value = f.to;
  $("#makerSelect").value = f.maker;
  $("#distMin").value = f.min;
  $("#distMax").value = f.max;
  $("#testedOnly").checked = f.tested;
  $("#pageSize").value = String(f.per);
  for (const [seg, val] of [["#loadSeg", f.load], ["#sizeSeg", f.size]]) {
    $(seg).querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.v === val));
  }
  renderDepChips();
  renderAircraftOptions();
}

// ------------------------------------------------------------------ drawer
function openDrawer(r) {
  const to = airport(v(r, "to")), from = airport(r.dep);
  const code = v(r, "ac"), a = aircraft(code);
  const by = v(r, "by");
  const others = (state.cache.get(r.dep) || [])
    .filter((x) => v(x, "to") === v(r, "to"))
    .sort((x, y) => (v(y, "perHour") ?? -1e9) - (v(x, "perHour") ?? -1e9));

  const stat = (label, val, hl) => `<div class="stat ${hl ? "hl" : ""}"><span>${label}</span><b>${val}</b></div>`;
  const spec = (label, val) => (val == null || val === "" ? "" : `<dt>${label}</dt><dd>${val}</dd>`);
  const n = (x, unit = "") => (x == null ? null : `${fmt0.format(x)}${unit}`);

  $("#drawerBody").innerHTML = `
    <div class="route-head">
      <span class="code">${from.code}</span><span class="arrow">✈</span><span class="code">${to.code}</span>
    </div>
    <p class="route-names">${esc(from.name)}（${esc(from.zhCountry)}） → ${flag(to.iso)}${esc(to.name)}（${esc(to.zhCountry)}）</p>
    <h2 id="drawerTitle" style="margin:0;font-size:16px">${esc(code)} · ${esc(a.name || "")} <span class="muted">${esc(a.maker || "")}</span></h2>

    <h3>利潤</h3>
    <div class="stats">
      ${stat("往返淨利", money(v(r, "profit")), true)}
      ${stat("每小時淨利", money(v(r, "perHour")), true)}
      ${stat("調整後往返營收", money(v(r, "rev")))}
      ${stat("遊戲內預估（下限）", money(v(r, "pred")))}
      ${stat("實測平均營收", money(v(r, "testRev")))}
      ${stat("實測平均淨利", money(v(r, "testProfit")))}
    </div>

    <h3>航線</h3>
    <dl class="kv">
      ${spec("距離", n(v(r, "dist"), " NM"))}
      ${spec("往返時間", hm(v(r, "time")))}
      ${spec("最佳配置", confText(r))}
      ${spec("資料提供", by >= 0 ? esc(state.meta.contributors[by])
        : v(r, "testProfit") != null ? '<span class="muted">社群實測（未署名）</span>'
        : '<span class="muted">預估值，尚無實測</span>')}
    </dl>

    <h3>同航線機型比較（${others.length}）</h3>
    <table class="compare">
      <thead><tr><th>機型</th><th class="num">往返淨利</th><th class="num">每小時</th><th class="num">往返時間</th></tr></thead>
      <tbody>${others.map((x) => `<tr class="${x === r ? "me" : ""}">
        <td><span class="code">${esc(v(x, "ac"))}</span><span class="sub">${esc(aircraft(v(x, "ac")).name || "")}</span></td>
        <td class="num">${money(v(x, "profit"))}</td><td class="num">${money(v(x, "perHour"))}</td>
        <td class="num">${hm(v(x, "time"))}</td></tr>`).join("")}</tbody>
    </table>

    <h3>機型規格</h3>
    <dl class="kv">
      ${spec("系列", esc(a.family))}
      ${spec("類型 / 尺寸", `${loadLabel(a.load)} · ${esc(a.size || "—")} 級`)}
      ${spec("座位", a.seatsMax ? `${a.seatsMin}–${a.seatsMax}` : null)}
      ${spec("貨艙", a.cargoKg ? n(a.cargoKg, " kg") : null)}
      ${spec("玩家航程", a.rangeMax ? `${n(a.rangeMin)}–${n(a.rangeMax, " NM")}` : null)}
      ${spec("巡航速度", n(a.cruiseKt, " kt"))}
      ${spec("起飛距離", n(a.takeoffM, " m"))}
      ${spec("機組", esc(a.crew))}
      ${spec("售價", n(a.price, " Wollars"))}
      ${spec("小檢 / 大檢", a.smallCheck != null ? `${n(a.smallCheck)} / ${n(a.largeCheck)} Wollars` : null)}
      ${spec("解鎖", a.gold != null ? `${n(a.gold)} 金飛機` : null)}
      ${spec("Deal Manager", a.silver != null ? `${n(a.silver)} 銀飛機` : null)}
      ${spec("地勤人數", n(a.handlingCrew))}
      ${spec("地勤時間", a.handlingTime != null ? `${Math.round(a.handlingTime / 60)} 分鐘` : null)}
      ${spec("SP 範圍", a.spMin != null ? `${n(a.spMin)}–${n(a.spMax)}` : null)}
      ${spec("加入版本", esc(a.since))}
    </dl>
    <p class="note">「往返淨利」為社群依迴歸公式校正後的估計；有「實測」標記的航線已由玩家實際飛行驗證。</p>`;

  const d = $("#drawer");
  d.classList.add("open");
  d.setAttribute("aria-hidden", "false");
  d.querySelector(".drawer-close").focus();
}

function closeDrawer() {
  const d = $("#drawer");
  d.classList.remove("open");
  d.setAttribute("aria-hidden", "true");
}

// ------------------------------------------------------------------ CSV
function exportCSV() {
  const head = ["出發", "目的地", "城市", "國家", "機型", "機型名稱", "距離(NM)", "往返時間", "經濟艙", "商務艙",
    "頭等艙", "貨艙(kg)", "遊戲預估", "調整後營收", "往返淨利", "每小時淨利", "實測營收", "實測淨利", "提供者"];
  const q = (s) => (s == null ? "" : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const lines = state.view.map((r) => {
    const a = airport(v(r, "to"));
    const by = v(r, "by");
    return [r.dep, a.code, a.name, a.zhCountry, v(r, "ac"), aircraft(v(r, "ac")).name, v(r, "dist"), hm(v(r, "time")),
      v(r, "e"), v(r, "b"), v(r, "f"), v(r, "cargo"), v(r, "pred"), v(r, "rev"), v(r, "profit"), v(r, "perHour"),
      v(r, "testRev"), v(r, "testProfit"), by >= 0 ? state.meta.contributors[by] : ""].map(q).join(",");
  });
  const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `woa-routes-${state.f.dep === "*" ? "ALL" : state.f.dep}${state.f.ac ? "-" + state.f.ac : ""}.csv`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ------------------------------------------------------------------ URL state
const HASH_KEYS = ["dep", "to", "ac", "maker", "load", "size", "min", "max", "tested", "sort", "dir", "page", "per"];
function writeHash() {
  const p = new URLSearchParams();
  for (const k of HASH_KEYS) {
    const val = state.f[k];
    if (val === "" || val === false || (k === "page" && val === 1) || (k === "per" && val === 100) ||
        (k === "sort" && val === "perHour") || (k === "dir" && val === "desc")) continue;
    p.set(k, val === true ? "1" : val);
  }
  history.replaceState(null, "", `#${p}`);
}
const DEFAULTS = { ...state.f };
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  Object.assign(state.f, DEFAULTS, { dep: state.f.dep });
  for (const k of HASH_KEYS) {
    if (!p.has(k)) continue;
    const val = p.get(k);
    state.f[k] = k === "tested" ? val === "1" : k === "page" || k === "per" ? Number(val) || state.f[k] : val;
  }
}

// ------------------------------------------------------------------ update loop
let timer;
function update({ reload = false, keepPage = false } = {}) {
  if (!keepPage) state.f.page = 1;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (reload) await loadRows();
    applyFilters();
    renderTable();
    writeHash();
  }, reload ? 0 : 120);
}

function setLoading(on, text) {
  $("#loading").hidden = !on;
  if (text) $("#loadingText").textContent = text;
}

function bindEvents() {
  $("#depChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dep]");
    if (!b || b.dataset.dep === state.f.dep) return;
    state.f.dep = b.dataset.dep;
    if (state.f.sort === "dep" && state.f.dep !== "*") state.f.sort = "perHour";
    renderDepChips();
    update({ reload: true });
  });
  $("#destInput").addEventListener("input", (e) => { state.f.to = e.target.value; update(); });
  $("#acSelect").addEventListener("change", (e) => { state.f.ac = e.target.value; update(); });
  $("#makerSelect").addEventListener("change", (e) => { state.f.maker = e.target.value; renderAircraftOptions(); update(); });
  for (const [id, key] of [["#loadSeg", "load"], ["#sizeSeg", "size"]]) {
    $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      state.f[key] = b.dataset.v;
      $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      renderAircraftOptions();
      update();
    });
  }
  $("#distMin").addEventListener("input", (e) => { state.f.min = e.target.value; update(); });
  $("#distMax").addEventListener("input", (e) => { state.f.max = e.target.value; update(); });
  $("#testedOnly").addEventListener("change", (e) => { state.f.tested = e.target.checked; update(); });
  $("#pageSize").addEventListener("change", (e) => { state.f.per = Number(e.target.value); update(); });
  $("#resetBtn").addEventListener("click", () => {
    Object.assign(state.f, { to: "", ac: "", maker: "", load: "", size: "", min: "", max: "", tested: false,
      sort: "perHour", dir: "desc" });
    syncControls();
    update();
  });
  $("#headRow").addEventListener("click", (e) => {
    const th = e.target.closest("[data-sort]");
    if (!th) return;
    const key = th.dataset.sort;
    if (state.f.sort === key) state.f.dir = state.f.dir === "desc" ? "asc" : "desc";
    else { state.f.sort = key; state.f.dir = ["to", "ac", "dep"].includes(key) ? "asc" : "desc"; }
    update();
  });
  $("#pager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (!b || b.disabled) return;
    state.f.page = Number(b.dataset.page);
    update({ keepPage: true });
    $(".results").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("#tbody").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]");
    if (tr) openDrawer(state.view[Number(tr.dataset.i)]);
  });
  $("#drawer").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeDrawer(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
  // A pasted / edited link (replaceState above does not fire this).
  window.addEventListener("hashchange", () => {
    const before = state.f.dep;
    readHash();
    if (!state.meta.departures[state.f.dep] && state.f.dep !== "*") state.f.dep = before;
    syncControls();
    update({ reload: state.f.dep !== before, keepPage: true });
  });
  $("#exportBtn").addEventListener("click", exportCSV);
}

// ------------------------------------------------------------------ boot
async function main() {
  try {
    state.meta = await getJSON("meta.json");
  } catch (err) {
    $("#dataBadge").textContent = "資料載入失敗";
    $("#summary").textContent = `無法載入資料：${err.message}`;
    return;
  }
  const m = state.meta;
  m.columns.forEach((c, i) => (state.col[c] = i));
  const built = new Date(m.builtAt);
  $("#dataBadge").innerHTML = `遊戲 <b>${esc(m.gameVersion || "?")}</b> · ${fmt0.format(m.routeCount)} 條航線 · 更新於 ${built.toLocaleDateString("zh-TW")}`;
  $("#contribCount").textContent = m.contributors.length;
  $("#sourceLink").href = m.source.url;

  readHash();
  if (!state.f.dep || (state.f.dep !== "*" && !m.departures[state.f.dep])) state.f.dep = Object.keys(m.departures)[0];
  renderStaticControls();
  syncControls();
  bindEvents();
  await loadRows();
  update({ keepPage: true });
}

main();
