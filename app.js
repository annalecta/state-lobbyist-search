/* State Lobbyist Search: static, client-side search over sharded JSON (data/s/XX.json). */
"use strict";
const PAGE = 50, GPAGE = 25;
const F = { name: 0, firm: 1, client: 2, reg: 3, term: 4, type: 5, branch: 6, period: 7, pend: 8, status: 9, sid: 10, rid: 11, conf: 12, notes: 13, sName: 14, sFirm: 15, sClient: 16, sReg: 17, sTerm: 18, sFile: 19, qa: 20 };
let META = null, ROWS = [], RES = [], LOADED = 0, NSTATES = 0;
const ui = { view: "records", page: 1, gpage: 1, sort: null, desc: false, states: new Set() };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

function val(row, i) { const v = row.r[i]; return row.d[i] ? row.d[i][v] : v; }

/* ---------- loading ---------- */
async function load() {
  META = await (await fetch("data/meta.json", { cache: "no-cache" })).json();
  const codes = Object.keys(META.states);
  NSTATES = codes.length;
  $("#built").textContent = `Data built ${META.built} · ${META.total.toLocaleString()} records · ${NSTATES} states with data`;
  buildStatePicker();
  readHash(true);
  renderCoverage();
  renderDownloads();
  // largest shards last so most states become searchable quickly
  codes.sort((a, b) => META.states[a].bytes - META.states[b].bytes);
  let i = 0;
  const worker = async () => {
    while (i < codes.length) {
      const c = codes[i++];
      for (let attempt = 0; attempt < 3; attempt++) {
        try { addShard(await (await fetch(`data/s/${c}.json`)).json()); break; }
        catch (e) { if (attempt === 2) console.error("failed", c, e); }
      }
      LOADED++;
      const pct = Math.round((LOADED / NSTATES) * 100);
      $("#loadfill").style.width = pct + "%";
      $("#loadtext").textContent = LOADED < NSTATES ? `Loading states… ${LOADED} of ${NSTATES} (${ROWS.length.toLocaleString()} records ready)` : `All ${NSTATES} states loaded · ${ROWS.length.toLocaleString()} records`;
      scheduleRun();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  fillSelects();
  if (ROWS.length !== META.total) $("#loadtext").textContent += ` — WARNING: expected ${META.total.toLocaleString()}`;
  setTimeout(() => { if (LOADED === NSTATES) $("#loadbar").hidden = true; }, 4000);
}

function addShard(sh) {
  const d = [];
  for (const k in sh.dict) d[+k] = sh.dict[k];
  for (const r of sh.rows) {
    const row = { s: sh.state, r, d };
    row.hn = " " + norm(r[F.name]) + " ";
    row.hc = " " + norm(r[F.client]) + " ";
    row.hf = " " + norm(r[F.firm]) + " ";
    ROWS.push(row);
  }
}

/* ---------- filters ---------- */
function readForm() {
  return {
    q: $("#q").value.trim(), field: $("#field").value, match: $("#match").value,
    status: $("#status").value, ltype: $("#ltype").value, rfrom: $("#rfrom").value, rto: $("#rto").value,
    acton: $("#acton").value, hasfirm: $("#hasfirm").checked, states: [...ui.states],
  };
}

function matcher(f) {
  if (!f.q) return null;
  if (f.field === "id") { const q = f.q.toLowerCase(); return (row) => String(row.r[F.rid]).toLowerCase().includes(q) || String(row.r[F.sid]).toLowerCase().includes(q); }
  const nq = norm(f.q); if (!nq) return null;
  const toks = nq.split(" ");
  const hay = f.field === "name" ? (r) => r.hn : f.field === "client" ? (r) => r.hc : f.field === "firm" ? (r) => r.hf : (r) => r.hn + r.hc + r.hf;
  if (f.match === "phrase") { const p = " " + nq + " "; return (r) => hay(r).includes(p); }
  if (f.match === "start") { const t2 = toks.map((t) => " " + t); return (r) => { const h = hay(r); return t2.every((t) => h.includes(t)); }; }
  return (r) => { const h = hay(r); return toks.every((t) => h.includes(t)); };
}

function run() {
  const f = readForm();
  const m = matcher(f);
  const sts = f.states.length ? new Set(f.states) : null;
  const out = [];
  for (const row of ROWS) {
    if (sts && !sts.has(row.s)) continue;
    if (m && !m(row)) continue;
    if (f.status && val(row, F.status) !== f.status) continue;
    if (f.ltype && val(row, F.type) !== f.ltype) continue;
    if (f.hasfirm && !row.r[F.firm]) continue;
    const reg = row.r[F.reg];
    if (f.rfrom && (!reg || reg < f.rfrom)) continue;
    if (f.rto && (!reg || reg > f.rto)) continue;
    if (f.acton) {
      const t = row.r[F.term], pe = val(row, F.pend);
      if ((reg && reg > f.acton) || (t && t < f.acton) || (pe && /^\d{4}-\d\d-\d\d$/.test(pe) && pe < f.acton)) continue;
    }
    out.push(row);
  }
  RES = out;
  if (ui.sort !== null) sortRes();
  render();
  writeHash();
}
let timer = null;
function scheduleRun() { clearTimeout(timer); timer = setTimeout(run, 160); }

function sortRes() {
  const k = ui.sort, dir = ui.desc ? -1 : 1;
  const key = k === "st" ? (r) => r.s : (r) => String(val(r, +k) || "￿").toLowerCase();
  RES.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
}

/* ---------- rendering ---------- */
function render() {
  const n = RES.length;
  const scope = LOADED < NSTATES ? ` (searching ${LOADED} of ${NSTATES} states loaded so far)` : "";
  $("#count").textContent = `${n.toLocaleString()} record${n === 1 ? "" : "s"}${scope}`;
  if (ui.view === "records") renderRecords();
  else if (["lobbyists", "clients", "firms"].includes(ui.view)) renderGroups(ui.view);
}

function statusPill(s) {
  const c = /^active/i.test(s) ? "ok" : /terminat|withdraw|ceas|cancel/i.test(s) ? "bad" : /expir|ended|inactive/i.test(s) ? "warn" : "";
  return `<span class="pill ${c}">${esc(s)}</span>`;
}

function renderRecords() {
  const pages = Math.max(1, Math.ceil(RES.length / PAGE));
  ui.page = Math.min(ui.page, pages);
  const start = (ui.page - 1) * PAGE;
  const html = RES.slice(start, start + PAGE).map((row, i) => {
    const r = row.r;
    return `<tr data-i="${start + i}"><td>${esc(r[F.name])}</td><td>${r[F.firm] ? esc(r[F.firm]) : '<span class="muted">—</span>'}</td><td>${r[F.client] ? esc(r[F.client]) : '<span class="muted">not published</span>'}</td><td class="st">${row.s}</td><td class="d">${esc(r[F.reg]) || '<span class="muted">—</span>'}</td><td class="d">${esc(r[F.term]) || '<span class="muted">—</span>'}</td><td>${statusPill(val(row, F.status))}</td></tr>`;
  }).join("");
  $("#tbl tbody").innerHTML = html || `<tr><td colspan="7" class="muted">No records match. Try fewer words, “Words starting with”, or clear the filters.</td></tr>`;
  document.querySelectorAll("#tbl th").forEach((th) => { th.classList.toggle("sorted", th.dataset.k === String(ui.sort)); th.classList.toggle("desc", th.dataset.k === String(ui.sort) && ui.desc); });
  pager($("#pager"), ui.page, pages, (p) => { ui.page = p; renderRecords(); writeHash(); window.scrollTo(0, $("#view-records").offsetTop - 10); });
}

function pager(el, page, pages, go) {
  if (pages <= 1) { el.innerHTML = ""; return; }
  el.innerHTML = `<button class="ghost" ${page <= 1 ? "disabled" : ""} data-p="1">« First</button><button class="ghost" ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">‹ Prev</button><span>Page ${page.toLocaleString()} of ${pages.toLocaleString()}</span><button class="ghost" ${page >= pages ? "disabled" : ""} data-p="${page + 1}">Next ›</button><button class="ghost" ${page >= pages ? "disabled" : ""} data-p="${pages}">Last »</button>`;
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => go(+b.dataset.p)));
}

function groupKey(view, row) {
  if (view === "lobbyists") return row.hn.trim() + "|" + row.s;
  if (view === "clients") return row.hc.trim();
  return row.hf.trim();
}

function renderGroups(view) {
  const sec = $(`#view-${view}`);
  const g = new Map();
  for (const row of RES) {
    const k = groupKey(view, row);
    if (view === "lobbyists" ? !row.hn.trim() : !k) continue;
    let e = g.get(k); if (!e) g.set(k, (e = { rows: [] }));
    e.rows.push(row);
  }
  const items = [...g.values()].sort((a, b) => b.rows.length - a.rows.length);
  const pages = Math.max(1, Math.ceil(items.length / GPAGE));
  ui.gpage = Math.min(ui.gpage, pages);
  const label = { lobbyists: "lobbyist registrations (lobbyist × state)", clients: "clients", firms: "firms" }[view];
  sec.querySelector(".gcount").textContent = `${items.length.toLocaleString()} ${label} in the current results, most records first` + (view === "firms" ? " (only states that publish firms)" : "");
  const html = items.slice((ui.gpage - 1) * GPAGE, ui.gpage * GPAGE).map((e) => {
    const f = e.rows[0];
    const states = [...new Set(e.rows.map((r) => r.s))].sort();
    if (view === "lobbyists") {
      const firms = [...new Set(e.rows.map((r) => r.r[F.firm]).filter(Boolean))];
      const cl = [...new Set(e.rows.map((r) => r.r[F.client]).filter(Boolean))].sort();
      return `<div class="gitem"><h3><a data-act="lob" data-v="${esc(f.r[F.name])}" data-s="${f.s}">${esc(f.r[F.name])}</a> · ${f.s}</h3><div class="meta">${e.rows.length} record${e.rows.length > 1 ? "s" : ""} · ${cl.length} client${cl.length === 1 ? "" : "s"}${firms.length ? " · Firm: " + esc(firms.join("; ")) : ""}</div>${listHtml(cl)}</div>`;
    }
    const nm = view === "clients" ? f.r[F.client] : f.r[F.firm];
    const lobs = [...new Set(e.rows.map((r) => `${r.r[F.name]} (${r.s})`))].sort();
    const extra = view === "firms" ? " · " + new Set(e.rows.map((r) => r.hc)).size + " clients" : "";
    return `<div class="gitem"><h3><a data-act="${view === "clients" ? "client" : "firm"}" data-v="${esc(nm)}">${esc(nm)}</a></h3><div class="meta">${e.rows.length} record${e.rows.length > 1 ? "s" : ""} · ${lobs.length} lobbyist${lobs.length === 1 ? "" : "s"}${extra} · ${states.join(", ")}</div>${listHtml(lobs)}</div>`;
  }).join("");
  sec.querySelector(".glist").innerHTML = html || '<p class="muted">Nothing to group in the current results.</p>';
  sec.querySelectorAll("a[data-act]").forEach((a) => (a.onclick = () => drill(a.dataset.act, a.dataset.v, a.dataset.s)));
  pager(sec.querySelector(".pager"), ui.gpage, pages, (p) => { ui.gpage = p; renderGroups(view); window.scrollTo(0, 0); });
}
function listHtml(arr) {
  const max = 14;
  return arr.length ? `<ul>${arr.slice(0, max).map((x) => `<li>${esc(x)}</li>`).join("")}${arr.length > max ? `<li class="muted">and ${arr.length - max} more</li>` : ""}</ul>` : "";
}
function drill(act, v, st) {
  $("#q").value = v; $("#match").value = "phrase";
  $("#field").value = act === "lob" ? "name" : act === "client" ? "client" : "firm";
  if (st) { ui.states = new Set([st]); syncStateButton(); }
  ui.page = 1; setView("records"); run();
}

/* ---------- detail drawer ---------- */
function linkify(s) {
  if (!s) return '<span class="muted">—</span>';
  const m = String(s).match(/https?:\/\/[^\s)]+/);
  if (!m) return esc(s);
  const rest = String(s).replace(m[0], "").trim();
  return `<a href="${esc(m[0])}" target="_blank" rel="noopener">${esc(m[0].replace(/^https?:\/\//, "").slice(0, 70))}${m[0].length > 78 ? "…" : ""}</a>${rest ? " <span class='small'>" + esc(rest) + "</span>" : ""}`;
}
function openDetail(row) {
  const v = (i) => val(row, i);
  $("#dtitle").textContent = `${row.r[F.name]} — ${row.s}`;
  const items = [
    ["Lobbyist", esc(row.r[F.name])], ["Source", linkify(v(F.sName))],
    ["Firm", esc(row.r[F.firm]) || '<span class="muted">none listed / not published</span>'], ["Source", row.r[F.firm] ? linkify(v(F.sFirm)) : '<span class="muted">—</span>'],
    ["Client / organization", esc(row.r[F.client]) || '<span class="muted">not published</span>'], ["Source", row.r[F.client] ? linkify(v(F.sClient)) : '<span class="muted">—</span>'],
    ["State", row.s], ["Registered", esc(row.r[F.reg]) || '<span class="muted">not published</span>'], ["Source", row.r[F.reg] ? linkify(v(F.sReg)) : '<span class="muted">—</span>'],
    ["Terminated", esc(row.r[F.term]) || '<span class="muted">none filed</span>'], ["Source", row.r[F.term] ? linkify(v(F.sTerm)) : '<span class="muted">—</span>'],
    ["Status at capture", statusPill(v(F.status))], ["Lobbyist type", esc(v(F.type))], ["Branch", esc(v(F.branch))],
    ["Registration period", esc(v(F.period))], ["Period end", esc(v(F.pend))], ["Date confidence", esc(v(F.conf))],
    ["Lobbyist state ID", esc(row.r[F.sid]) || '<span class="muted">—</span>'], ["Record ID", esc(row.r[F.rid])],
    ["Source file", esc(v(F.sFile))], ["QA status", esc(v(F.qa))], ["Notes", esc(v(F.notes))],
  ];
  $("#dbody").innerHTML = items.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join("");
  $("#drawer").hidden = false;
  $("#dclose").focus();
}

/* ---------- export ---------- */
function exportCsv() {
  const cols = META.fields.slice(0, 5).concat(["State"], META.fields.slice(5));
  const q = (s) => { s = String(s ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [cols.map(q).join(",")];
  for (const row of RES) {
    const vals = META.fields.map((_, i) => val(row, i));
    lines.push(vals.slice(0, 5).concat([row.s], vals.slice(5)).map(q).join(","));
  }
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lobbyist_search_${new Date().toISOString().slice(0, 10)}_${RES.length}_records.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- states, selects, coverage ---------- */
function buildStatePicker() {
  const box = $("#stlist");
  const has = META.states;
  box.innerHTML = `<div class="acts"><button type="button" class="ghost" data-a="all">All</button><button type="button" class="ghost" data-a="none">None</button></div>` +
    META.coverage.map((c) => `<label class="${has[c.code] ? "" : "nodata"}" title="${esc(has[c.code] ? c.name : c.name + " — not yet collected")}"><input type="checkbox" value="${c.code}" ${has[c.code] ? "" : "disabled"}> ${c.code} ${esc(c.name)}</label>`).join("");
  box.querySelectorAll("input").forEach((i) => (i.onchange = () => { i.checked ? ui.states.add(i.value) : ui.states.delete(i.value); syncStateButton(); ui.page = 1; scheduleRun(); }));
  box.querySelector('[data-a="all"]').onclick = () => { ui.states.clear(); syncStateButton(); scheduleRun(); };
  box.querySelector('[data-a="none"]').onclick = () => { ui.states.clear(); syncStateButton(); scheduleRun(); };
  $("#stbtn").onclick = () => { box.hidden = !box.hidden; $("#stbtn").setAttribute("aria-expanded", String(!box.hidden)); };
  document.addEventListener("click", (e) => { if (!e.target.closest(".statepick")) box.hidden = true; });
}
function syncStateButton() {
  const s = [...ui.states].sort();
  $("#stbtn").textContent = s.length ? (s.length <= 6 ? s.join(", ") : `${s.length} states`) : "All states";
  document.querySelectorAll("#stlist input").forEach((i) => (i.checked = ui.states.has(i.value)));
}
function fillSelects() {
  const st = new Set(), ty = new Set();
  const seen = new Set();
  for (const row of ROWS) { if (seen.has(row.d)) continue; seen.add(row.d); row.d[F.status].forEach((x) => x && st.add(x)); row.d[F.type].forEach((x) => x && ty.add(x)); }
  const fill = (el, set) => { const cur = el.value; el.innerHTML = '<option value="">Any</option>' + [...set].sort().map((x) => `<option>${esc(x)}</option>`).join(""); el.value = cur; };
  fill($("#status"), st); fill($("#ltype"), ty);
  readHash(true);
}
function renderCoverage() {
  const has = META.states;
  const nOk = META.coverage.filter((c) => c.status === "complete" && has[c.code]).length;
  const nPart = META.coverage.filter((c) => c.status === "partial" && has[c.code]).length;
  const nPend = 50 - nOk - nPart;
  $("#covsum").innerHTML = `<b>${nOk}</b> states complete, <b>${nPart}</b> partial (gap stated), <b>${nPend}</b> not yet collected. Totals below are counted from the data in this site.`;
  $("#covtbl tbody").innerHTML = META.coverage.map((c) => {
    const s = has[c.code];
    const lab = !s ? '<span class="pill">Not yet collected</span>' : c.status === "partial" ? '<span class="pill warn">Partial</span>' : '<span class="pill ok">Complete</span>';
    return `<tr><td><b>${c.code}</b> ${esc(c.name)}</td><td>${lab}</td><td class="num">${s ? s.rows.toLocaleString() : ""}</td><td class="num">${s ? s.lobbyists.toLocaleString() : ""}</td><td class="num">${s ? s.clients.toLocaleString() : ""}</td><td>${esc(c.source)}</td><td>${esc(c.note)}</td><td>${s ? (s.csv || [c.code + ".csv"]).map((f, i, a) => `<a href="data/csv/${f}" download>${a.length > 1 ? "CSV part " + (i + 1) : "CSV"}</a>`).join("<br>") : ""}</td></tr>`;
  }).join("");
}
function renderDownloads() {
  $("#dl").innerHTML = `Full database: <a href="data/download/US_State_Lobbyists_2026.xlsx" download>Excel workbook</a> · <a href="data/download/US_State_Lobbyists_2026.csv.zip" download>CSV (zipped)</a> · one CSV per state on the Coverage tab. ${META.total.toLocaleString()} records, built ${esc(META.built)}.`;
}

/* ---------- URL state ---------- */
function writeHash() {
  const f = readForm(), p = new URLSearchParams();
  if (f.q) p.set("q", f.q); if (f.field !== "all") p.set("in", f.field); if (f.match !== "words") p.set("m", f.match);
  if (f.states.length) p.set("st", f.states.sort().join(","));
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) if (f[k]) p.set(k, f[k]);
  if (f.hasfirm) p.set("firm", "1"); if (ui.view !== "records") p.set("v", ui.view);
  if (ui.page > 1) p.set("p", ui.page); if (ui.sort !== null) p.set("sort", (ui.desc ? "-" : "") + ui.sort);
  history.replaceState(null, "", "#" + p.toString());
}
function readHash(silent) {
  const p = new URLSearchParams(location.hash.slice(1));
  $("#q").value = p.get("q") || ""; $("#field").value = p.get("in") || "all"; $("#match").value = p.get("m") || "words";
  ui.states = new Set((p.get("st") || "").split(",").filter(Boolean)); syncStateButton();
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) $("#" + k).value = p.get(k) || "";
  $("#hasfirm").checked = p.get("firm") === "1";
  ui.page = +(p.get("p") || 1);
  const s = p.get("sort"); ui.sort = s ? s.replace("-", "") : null; ui.desc = !!s && s.startsWith("-");
  setView(p.get("v") || "records", true);
  if (!silent) run(); else scheduleRun();
}

/* ---------- wiring ---------- */
function setView(v, quiet) {
  ui.view = v;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  document.querySelectorAll(".view").forEach((s) => (s.hidden = s.id !== "view-" + v));
  $("#searchpanel").hidden = v === "coverage" || v === "about";
  if (!quiet) { ui.gpage = 1; render(); writeHash(); }
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
["#q"].forEach((s) => $(s).addEventListener("input", () => { ui.page = 1; ui.gpage = 1; scheduleRun(); }));
["#field", "#match", "#status", "#ltype", "#rfrom", "#rto", "#acton", "#hasfirm"].forEach((s) => $(s).addEventListener("change", () => { ui.page = 1; ui.gpage = 1; scheduleRun(); }));
$("#reset").onclick = () => { location.hash = ""; ui.sort = null; readHash(); };
$("#export").onclick = exportCsv;
$("#copylink").onclick = async () => { writeHash(); try { await navigator.clipboard.writeText(location.href); $("#copylink").textContent = "Link copied"; } catch { prompt("Copy this link:", location.href); } setTimeout(() => ($("#copylink").textContent = "Copy link to this search"), 2000); };
$("#tbl thead").onclick = (e) => { const th = e.target.closest("th"); if (!th) return; const k = th.dataset.k; if (String(ui.sort) === k) ui.desc = !ui.desc; else { ui.sort = k; ui.desc = false; } sortRes(); ui.page = 1; renderRecords(); writeHash(); };
$("#tbl tbody").onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) openDetail(RES[+tr.dataset.i]); };
$("#dclose").onclick = () => ($("#drawer").hidden = true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#drawer").hidden = true; });
window.addEventListener("hashchange", () => {});
load().catch((e) => { $("#loadtext").textContent = "Could not load data: " + e.message; });
