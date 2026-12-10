// WoA Route Profit Finder — front end. Data comes from site/data, built by scripts/build_data.py.
import { detectLang, rememberLang, translate } from "./i18n.js";

const DATA = "data";
const SOURCE_TITLE = "WoA - Airliner Routes and Profits";
const $ = (sel) => document.querySelector(sel);

// ------------------------------------------------------------------ language
let lang = detectLang();
let fmt0, regionName;
const t = (key, vars) => translate(lang, key, vars);

function setLocale() {
  const locale = lang === "en" ? "en-US" : "zh-TW";
  fmt0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  try { regionName = new Intl.DisplayNames([lang === "en" ? "en" : "zh-Hant"], { type: "region" }); }
  catch { regionName = null; }
}
setLocale();

// ------------------------------------------------------------------ state
const state = {
  meta: null,
  col: {},                 // column name -> index in a route row
  cache: new Map(),        // departure code -> rows
  rows: [],                // rows for the current departure(s), each tagged with its departure
  view: [],                // filtered + sorted rows
  open: null,              // row shown in the drawer
  f: {
    dep: "", to: "", ac: "", maker: "", load: "", size: "",
    min: "", max: "", tested: false, sort: "perHour", dir: "desc", page: 1, per: 100,
  },
};

const COLUMNS = [
  { key: "dep",   label: "colDep",     cls: "",            sort: "dep",  show: () => state.f.dep === "*" },
  { key: "to",    label: "colTo",      cls: "",            sort: "to" },
  { key: "ac",    label: "colAc",      cls: "",            sort: "ac" },
  { key: "dist",  label: "colDist",    cls: "num",         sort: "dist" },
  { key: "time",  label: "colTime",    cls: "num hide-sm", sort: "time" },
  { key: "conf",  label: "colConf",    cls: "hide-sm" },
  { key: "pred",  label: "colPred",    cls: "num hide-sm", sort: "pred" },
  { key: "profit", label: "colProfit", cls: "num",         sort: "profit" },
  { key: "perHour", label: "colPerHour", cls: "num",       sort: "perHour" },
  { key: "testProfit", label: "colTest", cls: "num",       sort: "testProfit" },
  { key: "by",    label: "colBy",      cls: "hide-sm" },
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
  const local = a[2] && regionName ? regionName.of(a[2]) : a[1];
  return { code, name: a[0], country: a[1], iso: a[2], localCountry: local || a[1] };
}
const aircraft = (code) => state.meta.aircraft[code] || { name: code };
const loadLabel = (l) => (l === "Cargo" ? t("cargo") : l === "Passenger" ? t("passenger") : "—");

function confText(row) {
  const cargo = v(row, "cargo");
  if (cargo != null) return `<span class="badge cargo">${t("cargoBadge")}</span> ${fmt0.format(cargo)} kg`;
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
  setLoading(true, deps.length > 1 ? t("loadingAll", { n: deps.length }) : t("loadingOne", { dep: deps[0] }));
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
  const zh = a.iso && zhRegion ? zhRegion.of(a.iso) : "";
  return [a.code, a.name, a.country, a.localCountry, zh].some((s) => s && s.toLowerCase().includes(q));
}
// Destination search accepts Chinese country names in either language.
const zhRegion = (() => { try { return new Intl.DisplayNames(["zh-Hant"], { type: "region" }); } catch { return null; } })();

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
  const out = state.rows.filter((r) => {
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
    return `<th class="${cls}" ${c.sort ? `data-sort="${c.sort}"` : ""} scope="col">${t(c.label)}</th>`;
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
      const x = v(r, "testProfit");
      return `<td class="num">${x == null ? '<span class="muted">—</span>' : `<span class="badge tested">${t("tested")}</span> ${money(x)}`}</td>`;
    }
    case "by": {
      const i = v(r, "by");
      return `<td class="${c.cls} muted">${i >= 0 ? esc(state.meta.contributors[i]) : ""}</td>`;
    }
  }
  return "<td></td>";
}

function renderTable() {
  const { per } = state.f;
  const pages = Math.max(1, Math.ceil(state.view.length / per));
  if (state.f.page > pages) state.f.page = pages;
  const start = (state.f.page - 1) * per;
  const slice = state.view.slice(start, start + per);
  const cols = COLUMNS.filter((c) => !c.show || c.show());

  renderHead();
  $("#tbody").innerHTML = slice.map((r, i) =>
    `<tr data-i="${start + i}">${cols.map((c) => cell(c, r)).join("")}</tr>`).join("");
  $("#empty").hidden = state.view.length > 0;

  const tested = state.view.reduce((n, r) => n + (v(r, "testProfit") != null ? 1 : 0), 0);
  $("#summary").innerHTML = state.view.length
    ? t("summary", { n: fmt0.format(state.view.length), tested: fmt0.format(tested),
        from: fmt0.format(start + 1), to: fmt0.format(start + slice.length) })
    : t("noMatch");
  renderPager(pages);
}

function renderPager(pages) {
  const p = state.f.page;
  if (pages <= 1) { $("#pager").innerHTML = ""; return; }
  const list = [...new Set([1, pages, p - 2, p - 1, p, p + 1, p + 2].filter((n) => n >= 1 && n <= pages))]
    .sort((a, b) => a - b);
  let html = `<button data-page="${p - 1}" ${p === 1 ? "disabled" : ""}>${t("prev")}</button>`;
  list.forEach((n, i) => {
    if (i && n - list[i - 1] > 1) html += "<span>…</span>";
    html += `<button data-page="${n}" class="${n === p ? "on" : ""}">${n}</button>`;
  });
  html += `<button data-page="${p + 1}" ${p === pages ? "disabled" : ""}>${t("next")}</button>`;
  $("#pager").innerHTML = html;
}

function renderDepChips() {
  const deps = state.meta.departures;
  const chips = Object.keys(deps).map((code) => {
    const a = airport(code);
    const on = state.f.dep === code;
    return `<button type="button" class="chip ${on ? "on" : ""}" data-dep="${code}" role="radio" aria-checked="${on}"
      title="${esc(t("depTitle", { name: a.name, country: a.localCountry, n: fmt0.format(deps[code]) }))}">
      <code>${code}</code><small>${esc(a.name)}</small></button>`;
  });
  const all = state.f.dep === "*";
  chips.push(`<button type="button" class="chip ${all ? "on" : ""}" data-dep="*" role="radio" aria-checked="${all}"
    title="${esc(t("allAirportsTitle"))}"><code>ALL</code><small>${t("allAirports")}</small></button>`);
  $("#depChips").innerHTML = chips.join("");
}

function renderAircraftOptions() {
  const byMaker = {};
  Object.entries(state.meta.aircraft)
    .filter(([code]) => acAllowed(code))
    .sort(([a], [b]) => a.localeCompare(b))
    .forEach(([code, a]) => (byMaker[a.maker || t("other")] ||= []).push([code, a]));
  if (state.f.ac && !acAllowed(state.f.ac)) state.f.ac = "";
  const sel = $("#acSelect");
  sel.innerHTML = `<option value="">${t("allAircraft", { n: Object.values(byMaker).flat().length })}</option>` +
    Object.keys(byMaker).sort().map((m) => `<optgroup label="${esc(m)}">` +
      byMaker[m].map(([code, a]) =>
        `<option value="${code}">${code} · ${esc(a.name || "")}${a.load === "Cargo" ? t("cargoSuffix") : ""}</option>`).join("") +
      "</optgroup>").join("");
  sel.value = state.f.ac;
}

function renderStaticControls() {
  const makers = [...new Set(Object.values(state.meta.aircraft).map((a) => a.maker).filter(Boolean))].sort();
  $("#makerSelect").innerHTML = `<option value="">${t("all")}</option>` +
    makers.map((m) => `<option>${esc(m)}</option>`).join("");
  const sizes = [...new Set(Object.values(state.meta.aircraft).map((a) => a.size).filter(Boolean))].sort();
  $("#sizeSeg").innerHTML = `<button type="button" data-v="">${t("all")}</button>` +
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

/** Text that does not depend on the data: [data-i18n*] attributes, title, badge, footer. */
function renderChrome() {
  document.documentElement.lang = lang;
  document.title = t("pageTitle");
  document.querySelector('meta[name="description"]').content = t("pageDescription");
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => (el.placeholder = t(el.dataset.i18nPlaceholder)));
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
  const btn = $("#langBtn");
  btn.textContent = t("switchTo");
  btn.title = t("switchToTitle");
  btn.lang = lang === "en" ? "zh-Hant" : "en";

  const m = state.meta;
  const url = m ? m.source.url : "https://docs.google.com/spreadsheets/d/1xPZPF4k-sLj20lAuRMT21fLLYmIyF7JqoBsyEC1a8R4";
  $("#footerData").innerHTML = t("footerData", {
    link: `<a href="${esc(url)}" target="_blank" rel="noopener">${SOURCE_TITLE}</a>`,
    n: m ? m.contributors.length : "…",
  });
  if (m) {
    $("#dataBadge").innerHTML = t("dataBadge", {
      version: esc(m.gameVersion || "?"), routes: fmt0.format(m.routeCount),
      date: new Date(m.builtAt).toLocaleDateString(lang === "en" ? "en-US" : "zh-TW"),
    });
  }
}

// ------------------------------------------------------------------ drawer
function openDrawer(r) {
  state.open = r;
  const to = airport(v(r, "to")), from = airport(r.dep);
  const code = v(r, "ac"), a = aircraft(code);
  const by = v(r, "by");
  const others = (state.cache.get(r.dep) || [])
    .filter((x) => v(x, "to") === v(r, "to"))
    .sort((x, y) => (v(y, "perHour") ?? -1e9) - (v(x, "perHour") ?? -1e9));

  const stat = (label, val, hl) => `<div class="stat ${hl ? "hl" : ""}"><span>${t(label)}</span><b>${val}</b></div>`;
  const spec = (label, val) => (val == null || val === "" ? "" : `<dt>${t(label)}</dt><dd>${val}</dd>`);
  const n = (x, unit = "") => (x == null ? null : `${fmt0.format(x)}${unit}`);
  const dataBy = by >= 0 ? esc(state.meta.contributors[by])
    : `<span class="muted">${t(v(r, "testProfit") != null ? "testedAnon" : "estimateOnly")}</span>`;

  $("#drawerBody").innerHTML = `
    <div class="route-head">
      <span class="code">${from.code}</span><span class="arrow">✈</span><span class="code">${to.code}</span>
    </div>
    <p class="route-names">${esc(from.name)} (${esc(from.localCountry)}) → ${flag(to.iso)}${esc(to.name)} (${esc(to.localCountry)})</p>
    <h2 id="drawerTitle" style="margin:0;font-size:16px">${esc(code)} · ${esc(a.name || "")} <span class="muted">${esc(a.maker || "")}</span></h2>

    <h3>${t("profitHeading")}</h3>
    <div class="stats">
      ${stat("statProfit", money(v(r, "profit")), true)}
      ${stat("statPerHour", money(v(r, "perHour")), true)}
      ${stat("statRev", money(v(r, "rev")))}
      ${stat("statPred", money(v(r, "pred")))}
      ${stat("statTestRev", money(v(r, "testRev")))}
      ${stat("statTestProfit", money(v(r, "testProfit")))}
    </div>

    <h3>${t("routeHeading")}</h3>
    <dl class="kv">
      ${spec("colDist", n(v(r, "dist")))}
      ${spec("roundTrip", hm(v(r, "time")))}
      ${spec("bestConfig", confText(r))}
      ${spec("dataBy", dataBy)}
    </dl>

    <h3>${t("compareHeading", { n: others.length })}</h3>
    <table class="compare">
      <thead><tr><th>${t("colAc")}</th><th class="num">${t("colProfit")}</th><th class="num">${t("perHourShort")}</th><th class="num">${t("colTime")}</th></tr></thead>
      <tbody>${others.map((x) => `<tr class="${x === r ? "me" : ""}">
        <td><span class="code">${esc(v(x, "ac"))}</span><span class="sub">${esc(aircraft(v(x, "ac")).name || "")}</span></td>
        <td class="num">${money(v(x, "profit"))}</td><td class="num">${money(v(x, "perHour"))}</td>
        <td class="num">${hm(v(x, "time"))}</td></tr>`).join("")}</tbody>
    </table>

    <h3>${t("specHeading")}</h3>
    <dl class="kv">
      ${spec("family", esc(a.family))}
      ${spec("typeSize", `${loadLabel(a.load)} · ${t("sizeSuffix", { size: esc(a.size || "—") })}`)}
      ${spec("seats", a.seatsMax ? `${a.seatsMin}–${a.seatsMax}` : null)}
      ${spec("cargoHold", a.cargoKg ? n(a.cargoKg, " kg") : null)}
      ${spec("playerRange", a.rangeMax ? `${n(a.rangeMin)}–${n(a.rangeMax, " NM")}` : null)}
      ${spec("cruise", n(a.cruiseKt, " kt"))}
      ${spec("takeoff", n(a.takeoffM, " m"))}
      ${spec("crew", esc(a.crew))}
      ${spec("price", n(a.price, " Wollars"))}
      ${spec("checks", a.smallCheck != null ? `${n(a.smallCheck)} / ${n(a.largeCheck)} Wollars` : null)}
      ${spec("unlock", a.gold != null ? t("goldPlanes", { n: n(a.gold) }) : null)}
      ${spec("Deal Manager", a.silver != null ? t("silverPlanes", { n: n(a.silver) }) : null)}
      ${spec("handlingCrew", n(a.handlingCrew))}
      ${spec("handlingTime", a.handlingTime != null ? t("minutes", { n: Math.round(a.handlingTime / 60) }) : null)}
      ${spec("spRange", a.spMin != null ? `${n(a.spMin)}–${n(a.spMax)}` : null)}
      ${spec("since", esc(a.since))}
    </dl>
    <p class="note">${t("drawerNote")}</p>`;

  const d = $("#drawer");
  if (!d.classList.contains("open")) {
    d.classList.add("open");
    d.setAttribute("aria-hidden", "false");
    d.querySelector(".drawer-close").focus();
  }
}

function closeDrawer() {
  state.open = null;
  const d = $("#drawer");
  d.classList.remove("open");
  d.setAttribute("aria-hidden", "true");
}

// ------------------------------------------------------------------ CSV
function exportCSV() {
  const q = (s) => (s == null ? "" : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const lines = state.view.map((r) => {
    const a = airport(v(r, "to"));
    const by = v(r, "by");
    return [r.dep, a.code, a.name, a.localCountry, v(r, "ac"), aircraft(v(r, "ac")).name, v(r, "dist"), hm(v(r, "time")),
      v(r, "e"), v(r, "b"), v(r, "f"), v(r, "cargo"), v(r, "pred"), v(r, "rev"), v(r, "profit"), v(r, "perHour"),
      v(r, "testRev"), v(r, "testProfit"), by >= 0 ? state.meta.contributors[by] : ""].map(q).join(",");
  });
  const blob = new Blob(["﻿" + [t("csvHead").join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `woa-routes-${state.f.dep === "*" ? "ALL" : state.f.dep}${state.f.ac ? "-" + state.f.ac : ""}.csv`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ------------------------------------------------------------------ URL state
const HASH_KEYS = ["dep", "to", "ac", "maker", "load", "size", "min", "max", "tested", "sort", "dir", "page", "per"];
const DEFAULTS = { ...state.f };
function writeHash() {
  const p = new URLSearchParams();
  for (const k of HASH_KEYS) {
    const val = state.f[k];
    if (val === "" || val === false || (k !== "dep" && val === DEFAULTS[k])) continue;
    p.set(k, val === true ? "1" : val);
  }
  if (lang === "en") p.set("lang", "en");
  history.replaceState(null, "", `#${p}`);
}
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

function switchLang() {
  lang = lang === "en" ? "zh-Hant" : "en";
  rememberLang(lang);
  setLocale();
  renderChrome();
  renderStaticControls();
  syncControls();
  renderTable();
  writeHash();
  if (state.open) openDrawer(state.open);
}

function bindEvents() {
  $("#langBtn").addEventListener("click", switchLang);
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
    Object.assign(state.f, { ...DEFAULTS, dep: state.f.dep, per: state.f.per });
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
  // A pasted or edited link (replaceState does not fire this).
  window.addEventListener("hashchange", () => {
    const before = state.f.dep;
    readHash();
    if (!state.meta.departures[state.f.dep] && state.f.dep !== "*") state.f.dep = before;
    const wanted = new URLSearchParams(location.hash.slice(1)).get("lang") === "en" ? "en" : "zh-Hant";
    if (wanted !== lang) switchLang();
    syncControls();
    update({ reload: state.f.dep !== before, keepPage: true });
  });
  $("#exportBtn").addEventListener("click", exportCSV);
}

// ------------------------------------------------------------------ boot
async function main() {
  renderChrome();
  try {
    state.meta = await getJSON("meta.json");
  } catch (err) {
    $("#dataBadge").textContent = t("dataFailed");
    $("#summary").textContent = t("dataFailedDetail", { error: err.message });
    return;
  }
  const m = state.meta;
  m.columns.forEach((c, i) => (state.col[c] = i));
  renderChrome();

  readHash();
  if (!state.f.dep || (state.f.dep !== "*" && !m.departures[state.f.dep])) state.f.dep = Object.keys(m.departures)[0];
  renderStaticControls();
  syncControls();
  bindEvents();
  await loadRows();
  update({ keepPage: true });
}

main();
