/* State Lobbyist Search: static, client-side search over sharded JSON (data/s/XX.json). */
"use strict";
const PAGE = 50, GPAGE = 25;
const F = { name: 0, firm: 1, client: 2, reg: 3, term: 4, type: 5, branch: 6, period: 7, pend: 8, status: 9, sid: 10, rid: 11, conf: 12, notes: 13, sName: 14, sFirm: 15, sClient: 16, sReg: 17, sTerm: 18, sFile: 19, qa: 20 };
const SF = { ps: 0, pe: 1, per: 2, rep: 3, role: 4, filer: 5, lob: 6, firm: 7, client: 8, comp: 9, exp: 10, tot: 11, asf: 12, src: 13, sfile: 14, notes: 15, id: 16, links: 17 };
let META = null, ROWS = [], RES = [], LOADED = 0, NSTATES = 0;
const SP = { rows: [], res: [], loaded: new Set(), pending: new Map(), byRec: new Map() };
const ui = { view: "records", page: 1, gpage: 1, sort: null, desc: false, states: new Set(), sppage: 1, spsort: null, spdesc: true };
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
    sprole: $("#sprole").value, spfrom: $("#spfrom").value, spto: $("#spto").value, spamt: $("#spamt").value, spgrp: $("#spgrp").value,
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
  if (ui.view === "spending") { runSpending(); writeHash(); return; }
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
  $("#dbody").dataset.rid = row.r[F.rid];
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
  $("#dbody").innerHTML = items.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join("") + `<div id="recspend" style="grid-column:1/-1"></div>`;
  $("#drawer").hidden = false;
  $("#dclose").focus();
  recordSpending(row);
}
async function recordSpending(row) {
  const box = $("#recspend"), rid = row.r[F.rid];
  const has = META.spending && META.spending.states[row.s];
  if (!has) { box.innerHTML = `<h3>Reported spending</h3><p class="small">${esc(spendNote(row.s))}</p>`; return; }
  box.innerHTML = `<h3>Reported spending</h3><p class="small">Loading ${row.s} spending reports…</p>`;
  await loadSpending([row.s]);
  if (!$("#recspend") || $("#dbody").dataset.rid !== rid) return;
  const list = SP.byRec.get(rid) || [];
  if (!list.length) { box.innerHTML = `<h3>Reported spending</h3><p class="small">No ${row.s} spending report line could be matched to this registration by name. ${esc(spendNote(row.s))}</p>`; return; }
  const t = sums(list);
  const max = 25;
  box.innerHTML = `<h3>Reported spending (${list.length} report line${list.length === 1 ? "" : "s"})</h3>
    <p class="small">Compensation ${money(t.comp)} · Expenditures ${money(t.exp)}${t.text ? ` · ${t.text} line${t.text === 1 ? "" : "s"} with no dollar figure (range, rate or scanned report)` : ""}. Matched to this registration by state, client and lobbyist name. ${t.roles > 1 ? "Includes reports by more than one kind of filer, which can count the same money twice." : ""}</p>
    <table class="mini"><thead><tr><th>Period</th><th>Filed by</th><th class="num">Comp.</th><th class="num">Exp.</th><th>As filed</th><th>Source</th></tr></thead><tbody>${list.slice(0, max).map((s) => `<tr><td>${esc(sval(s, SF.per))}</td><td>${esc(sval(s, SF.role))}</td><td class="num">${amt(s.r[SF.comp])}</td><td class="num">${amt(s.r[SF.exp])}</td><td>${esc(s.r[SF.asf])}</td><td>${srcLink(sval(s, SF.src))}</td></tr>`).join("")}</tbody></table>
    ${list.length > max ? `<p class="small">and ${list.length - max} more.</p>` : ""}<p><button type="button" class="ghost" id="recspall">Show in the Spending tab</button></p>`;
  $("#recspall").onclick = () => { $("#drawer").hidden = true; $("#q").value = rid; $("#field").value = "id"; ui.states = new Set([row.s]); syncStateButton(); $("#spgrp").value = ""; ui.sppage = 1; setView("spending"); run(); };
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
  const sp = META.spending ? META.spending.states : {};
  $("#covsum").innerHTML = `<b>${nOk}</b> states complete, <b>${nPart}</b> partial (gap stated), <b>${nPend}</b> not yet collected. Spending reports from <b>${Object.keys(sp).length}</b> states. Totals below are counted from the data in this site.`;
  $("#covtbl tbody").innerHTML = META.coverage.map((c) => {
    const s = has[c.code];
    const lab = !s ? '<span class="pill">Not yet collected</span>' : c.status === "partial" ? '<span class="pill warn">Partial</span>' : '<span class="pill ok">Complete</span>';
    return `<tr><td><b>${c.code}</b> ${esc(c.name)}</td><td>${lab}</td><td class="num">${s ? s.rows.toLocaleString() : ""}</td><td class="num">${s ? s.lobbyists.toLocaleString() : ""}</td><td class="num">${s ? s.clients.toLocaleString() : ""}</td><td>${esc(c.source)}</td><td>${esc(c.note)}</td><td>${s ? (s.csv || [c.code + ".csv"]).map((f, i, a) => `<a href="data/csv/${f}" download>${a.length > 1 ? "CSV part " + (i + 1) : "CSV"}</a>`).join("<br>") : ""}</td><td>${spendCell(c)}</td></tr>`;
  }).join("");
}
function spendNote(st) { const c = META.coverage.find((x) => x.code === st); return c ? c.spend_note || "" : ""; }
function spendCell(c) {
  const s = META.spending && META.spending.states[c.code];
  if (!s) return META.states[c.code] ? `<span class="muted">${esc(c.spend_note || "Not yet added.")}</span>` : "";
  return `<b>${s.rows.toLocaleString()}</b> report lines (${s.numeric.toLocaleString()} with amounts) · <a data-spst="${c.code}">search</a> · ${s.csv.map((f, i, a) => `<a href="data/spcsv/${f}" download>${a.length > 1 ? "CSV " + (i + 1) : "CSV"}</a>`).join(" ")}<br><span class="small">${esc(c.spend_source)}. ${esc(c.spend_note)}</span>`;
}
function renderDownloads() {
  if (META.spending) $("#spdl").innerHTML = `Spending reports: <a href="data/download/US_State_Lobbying_Spending_2026.xlsx" download>Excel workbook</a> · <a href="data/download/US_State_Lobbying_Spending_2026.csv.zip" download>CSV (zipped)</a> · one CSV per state on the Coverage tab. ${META.spending.total.toLocaleString()} report lines from ${Object.keys(META.spending.states).length} states.`;
  $("#dl").innerHTML = `Full database: <a href="data/download/US_State_Lobbyists_2026.xlsx" download>Excel workbook</a> · <a href="data/download/US_State_Lobbyists_2026.csv.zip" download>CSV (zipped)</a> · one CSV per state on the Coverage tab. ${META.total.toLocaleString()} records, built ${esc(META.built)}.`;
}

/* ---------- spending ---------- */
function sval(s, i) { const v = s.r[i]; return s.d[i] ? s.d[i][v] : v; }
const nnum = (x) => (x === "" || x == null ? null : +x);
function money(v, cents) { return v == null ? "" : v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: cents && v % 1 ? 2 : 0 }); }
function amt(x) { const v = nnum(x); return v == null ? '<span class="muted">—</span>' : money(v, true); }
function srcLink(u) { return u && /^https?:/.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">report</a>` : esc(u || ""); }
function combined(s) { const t = nnum(s.r[SF.tot]); if (t != null) return t; const c = nnum(s.r[SF.comp]), e = nnum(s.r[SF.exp]); return c == null && e == null ? null : (c || 0) + (e || 0); }
const CLIENTSIDE = /client|principal|employer|entity|person/i;
function sums(list) {
  let comp = 0, exp = 0, tot = 0, text = 0; const sides = new Map();
  for (const s of list) {
    const c = nnum(s.r[SF.comp]), e = nnum(s.r[SF.exp]), t = combined(s);
    if (c != null) comp += c; if (e != null) exp += e; if (t != null) tot += t;
    if (t == null && s.r[SF.asf]) text++;
    const side = CLIENTSIDE.test(sval(s, SF.role)) ? 1 : 2;
    sides.set(s.s, (sides.get(s.s) || 0) | side);
  }
  // both a client-side filer and a lobbyist-side filer in the same state: the same payment can be in both
  const roles = [...sides.values()].some((x) => x === 3) ? 2 : 1;
  return { comp, exp, tot, text, roles };
}
let RIDX = null;
function recById(id) { if (!RIDX || RIDX.size !== ROWS.length) { RIDX = new Map(); for (const x of ROWS) RIDX.set(x.r[F.rid], x); } return RIDX.get(id); }
function loadSpending(states) {
  if (!META.spending) return Promise.resolve();
  const want = (states || Object.keys(META.spending.states)).filter((c) => META.spending.states[c] && !SP.loaded.has(c));
  want.sort((x, y) => META.spending.states[x].bytes - META.spending.states[y].bytes);
  return Promise.all(want.map((c) => {
    if (!SP.pending.has(c)) SP.pending.set(c, (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try { addSpShard(await (await fetch(`data/sp/${c}.json`)).json()); break; }
        catch (e) { if (attempt === 2) console.error("spending failed", c, e); }
      }
      SP.loaded.add(c);
      fillSpRoles();
      if (ui.view === "spending") scheduleRun();
    })());
    return SP.pending.get(c);
  }));
}
function addSpShard(sh) {
  const d = [];
  for (const k in sh.dict) d[+k] = sh.dict[k];
  for (const r of sh.rows) {
    const s = { s: sh.state, r, d };
    const role = d[SF.role][r[SF.role]];
    s.hn = " " + norm(r[SF.lob] || (/client|principal|employer|entity|person/i.test(role) ? "" : r[SF.filer])) + " ";
    s.hc = " " + norm(r[SF.client]) + " ";
    s.hf = " " + norm(r[SF.firm]) + " ";
    s.hx = " " + norm(r[SF.filer]) + " ";
    SP.rows.push(s);
    if (r[SF.links]) for (const id of r[SF.links].split(";")) { let l = SP.byRec.get(id); if (!l) SP.byRec.set(id, (l = [])); l.push(s); }
  }
}
function fillSpRoles() {
  const set = new Set(); const seen = new Set();
  for (const s of SP.rows) { if (seen.has(s.d)) continue; seen.add(s.d); s.d[SF.role].forEach((x) => x && set.add(x)); }
  const el = $("#sprole"), cur = el.value;
  el.innerHTML = '<option value="">Anyone</option>' + [...set].sort().map((x) => `<option>${esc(x)}</option>`).join("");
  if (cur && !set.has(cur)) el.add(new Option(cur, cur));
  el.value = cur;
}
function spMatcher(f) {
  if (!f.q) return null;
  if (f.field === "id") { const q = f.q.toLowerCase(); return (s) => String(s.r[SF.id]).toLowerCase().includes(q) || String(s.r[SF.links]).toLowerCase().includes(q); }
  const nq = norm(f.q); if (!nq) return null;
  const toks = nq.split(" ");
  const hay = f.field === "name" ? (s) => s.hn : f.field === "client" ? (s) => s.hc : f.field === "firm" ? (s) => s.hf : (s) => s.hn + s.hc + s.hf + s.hx;
  if (f.match === "phrase") { const p = " " + nq + " "; return (s) => hay(s).includes(p); }
  if (f.match === "start") { const t2 = toks.map((t) => " " + t); return (s) => { const h = hay(s); return t2.every((t) => h.includes(t)); }; }
  return (s) => { const h = hay(s); return toks.every((t) => h.includes(t)); };
}
let SPGROUPS = [];
function runSpending() {
  const f = readForm(), m = spMatcher(f);
  const sts = f.states.length ? new Set(f.states) : null;
  const out = [];
  for (const s of SP.rows) {
    if (sts && !sts.has(s.s)) continue;
    if (f.sprole && sval(s, SF.role) !== f.sprole) continue;
    if (f.spfrom && s.r[SF.pe] && s.r[SF.pe] < f.spfrom) continue;
    if (f.spto && s.r[SF.ps] && s.r[SF.ps] > f.spto) continue;
    if (f.spamt) {
      const c = nnum(s.r[SF.comp]), e = nnum(s.r[SF.exp]), t = combined(s);
      if (f.spamt === "num" && t == null) continue;
      if (f.spamt === "comp" && c == null) continue;
      if (f.spamt === "exp" && e == null) continue;
      if (f.spamt === "text" && t != null) continue;
      if (f.spamt === "pos" && !(t > 0)) continue;
    }
    if (m && !m(s)) continue;
    out.push(s);
  }
  SP.res = out;
  const k = ui.spsort, dir = ui.spdesc ? -1 : 1;
  if (k && !f.spgrp) {
    const key = { ps: (s) => s.r[SF.ps] || "", st: (s) => s.s, role: (s) => sval(s, SF.role), lob: (s) => (s.r[SF.lob] || s.r[SF.filer]).toLowerCase(), firm: (s) => s.r[SF.firm].toLowerCase(), client: (s) => s.r[SF.client].toLowerCase(), comp: (s) => nnum(s.r[SF.comp]) ?? -1, exp: (s) => nnum(s.r[SF.exp]) ?? -1, tot: (s) => combined(s) ?? -1 }[k];
    if (key) out.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
  }
  renderSpending(f);
}
function renderSpending(f) {
  const total = META.spending ? Object.keys(META.spending.states).length : 0;
  const scope = SP.loaded.size < total ? ` (loading spending: ${SP.loaded.size} of ${total} states ready)` : "";
  const res = SP.res, t = sums(res);
  $("#spcount").textContent = `${res.length.toLocaleString()} report line${res.length === 1 ? "" : "s"}${scope}`;
  $("#sptotals").innerHTML = `<span>Compensation <b>${money(t.comp)}</b></span><span>Expenditures <b>${money(t.exp)}</b></span><span>Combined <b>${money(t.tot)}</b></span>${t.text ? `<span class="small">${t.text.toLocaleString()} line${t.text === 1 ? " has" : "s have"} no dollar figure here (filed as a range or rate, or only as a scanned report) and ${t.text === 1 ? "is" : "are"} not in these totals.</span>` : ""}${t.roles > 1 ? `<span class="warnline">These results include reports by more than one kind of filer in the same state (for example a lobbying firm and its client). The same payment can be counted twice; choose one type under “Filed by” before adding up.</span>` : ""}`;
  const thead = $("#sptbl thead"), tbody = $("#sptbl tbody");
  if (f.spgrp) return renderSpGroups(f);
  const th = (k, lab, cls) => `<th data-k="${k}" class="${cls || ""}${ui.spsort === k ? " sorted" + (ui.spdesc ? " desc" : "") : ""}">${lab}</th>`;
  thead.innerHTML = `<tr>${th("ps", "Period")}${th("st", "State")}${th("role", "Filed by")}${th("lob", "Lobbyist / filer")}${th("firm", "Firm")}${th("client", "Client / principal")}${th("comp", "Compensation", "num")}${th("exp", "Expenditures", "num")}${th("tot", "Total", "num")}<th>As filed</th></tr>`;
  const pages = Math.max(1, Math.ceil(res.length / PAGE)); ui.sppage = Math.min(ui.sppage, pages);
  const start = (ui.sppage - 1) * PAGE;
  tbody.innerHTML = res.slice(start, start + PAGE).map((s, i) => {
    const r = s.r, who = r[SF.lob] || (r[SF.filer] !== r[SF.client] && r[SF.filer] !== r[SF.firm] ? r[SF.filer] : "");
    const tot = combined(s);
    return `<tr data-i="${start + i}"><td class="d">${esc(sval(s, SF.per))}</td><td class="st">${s.s}</td><td>${esc(sval(s, SF.role))}</td><td>${who ? esc(who) : '<span class="muted">—</span>'}</td><td>${r[SF.firm] ? esc(r[SF.firm]) : '<span class="muted">—</span>'}</td><td>${r[SF.client] ? esc(r[SF.client]) : '<span class="muted">not given</span>'}</td><td class="num">${amt(r[SF.comp])}</td><td class="num">${amt(r[SF.exp])}</td><td class="num">${tot == null ? '<span class="muted">—</span>' : money(tot, true)}</td><td class="asf">${esc(r[SF.asf].length > 110 ? r[SF.asf].slice(0, 108) + "…" : r[SF.asf])}</td></tr>`;
  }).join("") || `<tr><td colspan="10" class="muted">${SP.loaded.size ? "No spending reports match. Clear some filters, or check the Coverage tab for which states publish spending." : "Loading spending reports…"}</td></tr>`;
  pager($("#sppager"), ui.sppage, pages, (p) => { ui.sppage = p; renderSpending(readForm()); writeHash(); window.scrollTo(0, $("#view-spending").offsetTop - 10); });
}
function renderSpGroups(f) {
  const g = new Map(), how = f.spgrp;
  const keyOf = { client: (s) => s.hc.trim() && s.s + "|" + s.hc.trim(), lob: (s) => (s.hn.trim() || s.hx.trim()) && s.s + "|" + (s.hn.trim() || s.hx.trim()), firm: (s) => s.hf.trim() && s.s + "|" + s.hf.trim(), state: (s) => s.s, role: (s) => s.s + "|" + sval(s, SF.role) }[how];
  const labOf = { client: (s) => s.r[SF.client], lob: (s) => s.r[SF.lob] || s.r[SF.filer], firm: (s) => s.r[SF.firm], state: (s) => s.s, role: (s) => sval(s, SF.role) }[how];
  for (const s of SP.res) { const k = keyOf(s); if (!k) continue; let e = g.get(k); if (!e) g.set(k, (e = { lab: labOf(s), st: s.s, rows: [] })); e.rows.push(s); }
  SPGROUPS = [...g.values()].map((e) => Object.assign(e, sums(e.rows)));
  const k = ui.spsort && ["comp", "exp", "tot", "n", "lab", "st"].includes(ui.spsort) ? ui.spsort : "tot", dir = ui.spdesc ? -1 : 1;
  const key = { comp: (e) => e.comp, exp: (e) => e.exp, tot: (e) => e.tot, n: (e) => e.rows.length, lab: (e) => String(e.lab).toLowerCase(), st: (e) => e.st }[k];
  SPGROUPS.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
  const th = (kk, lab, cls) => `<th data-k="${kk}" class="${cls || ""}${k === kk ? " sorted" + (ui.spdesc ? " desc" : "") : ""}">${lab}</th>`;
  const name = { client: "Client / principal", lob: "Lobbyist or filer", firm: "Firm", state: "State", role: "Filed by" }[how];
  $("#sptbl thead").innerHTML = `<tr>${th("lab", name)}${how === "state" ? "" : th("st", "State")}${th("n", "Report lines", "num")}${th("comp", "Compensation", "num")}${th("exp", "Expenditures", "num")}${th("tot", "Combined", "num")}<th class="num">No dollar figure</th></tr>`;
  const pages = Math.max(1, Math.ceil(SPGROUPS.length / PAGE)); ui.sppage = Math.min(ui.sppage, pages);
  const start = (ui.sppage - 1) * PAGE;
  $("#spcount").textContent = `${SPGROUPS.length.toLocaleString()} groups from ${SP.res.length.toLocaleString()} report lines` + (SP.loaded.size < Object.keys(META.spending.states).length ? " (still loading)" : "");
  $("#sptbl tbody").innerHTML = SPGROUPS.slice(start, start + PAGE).map((e, i) => `<tr data-i="${start + i}" data-g="1"><td>${esc(e.lab)}${e.roles > 1 ? ' <span class="pill warn" title="Reported by more than one kind of filer">mixed filers</span>' : ""}</td>${how === "state" ? "" : `<td class="st">${e.st}</td>`}<td class="num">${e.rows.length.toLocaleString()}</td><td class="num">${money(e.comp)}</td><td class="num">${money(e.exp)}</td><td class="num">${money(e.tot)}</td><td class="num">${e.text ? e.text.toLocaleString() : ""}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">Nothing to group.</td></tr>`;
  pager($("#sppager"), ui.sppage, pages, (p) => { ui.sppage = p; renderSpGroups(readForm()); writeHash(); });
}
function drillGroup(i) {
  const e = SPGROUPS[i], how = $("#spgrp").value; if (!e) return;
  ui.states = new Set([e.st]); syncStateButton();
  if (how === "role") $("#sprole").value = e.lab;
  else if (how !== "state") { $("#q").value = e.lab; $("#match").value = "phrase"; $("#field").value = how === "client" ? "client" : how === "firm" ? "firm" : "all"; }
  $("#spgrp").value = ""; ui.sppage = 1; ui.spsort = null; run();
}
function openSpDetail(s) {
  const v = (i) => sval(s, i), r = s.r;
  $("#dtitle").textContent = `${r[SF.filer] || r[SF.client]} — ${s.s} spending`;
  $("#dbody").dataset.rid = "";
  const links = r[SF.links] ? r[SF.links].split(";") : [];
  const recs = links.map(recById).filter(Boolean);
  const items = [
    ["State", s.s], ["Period", esc(v(SF.per)) + (r[SF.ps] ? ` <span class="small">(${esc(r[SF.ps])} to ${esc(r[SF.pe])})</span>` : "")],
    ["Report", esc(v(SF.rep))], ["Filed by", esc(v(SF.role))], ["Filer", esc(r[SF.filer])],
    ["Lobbyist", esc(r[SF.lob]) || '<span class="muted">not given</span>'], ["Firm", esc(r[SF.firm]) || '<span class="muted">—</span>'],
    ["Client / principal", esc(r[SF.client]) || '<span class="muted">not given</span>'],
    ["Compensation", amt(r[SF.comp])], ["Expenditures", amt(r[SF.exp])], ["Total", amt(r[SF.tot])],
    ["As filed", esc(r[SF.asf])], ["Source", linkify(v(SF.src))], ["Source file", esc(v(SF.sfile))], ["Notes", esc(v(SF.notes))],
    ["Spending ID", esc(r[SF.id])],
    ["Registration records", links.length ? `${links.length} linked` + (recs.length ? `<ul>${recs.slice(0, 30).map((x) => `<li><a data-rec="${esc(x.r[F.rid])}">${esc(x.r[F.name])}${x.r[F.client] ? " for " + esc(x.r[F.client]) : ""}</a></li>`).join("")}${recs.length > 30 ? `<li class="muted">and ${recs.length - 30} more</li>` : ""}</ul>` : ` <span class="small">${esc(links.slice(0, 5).join(", "))} (still loading)</span>`) : '<span class="muted">none matched by name</span>'],
  ];
  $("#dbody").innerHTML = items.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join("");
  $("#dbody").querySelectorAll("a[data-rec]").forEach((x) => (x.onclick = () => { const row = recById(x.dataset.rec); if (row) openDetail(row); }));
  $("#drawer").hidden = false; $("#dclose").focus();
}
function exportSpending() {
  const cols = META.spending.header, idx = Object.fromEntries(META.spending.fields.map((k, i) => [k, i]));
  const q = (s) => { s = String(s ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [cols.map(q).join(",")];
  for (const s of SP.res) lines.push(cols.map((k) => (k === "State" ? s.s : sval(s, idx[k]))).map(q).join(","));
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const el = document.createElement("a"); el.href = URL.createObjectURL(blob);
  el.download = `lobbying_spending_${new Date().toISOString().slice(0, 10)}_${SP.res.length}_lines.csv`;
  el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 5000);
}

/* ---------- URL state ---------- */
function writeHash() {
  const f = readForm(), p = new URLSearchParams();
  if (f.q) p.set("q", f.q); if (f.field !== "all") p.set("in", f.field); if (f.match !== "words") p.set("m", f.match);
  if (f.states.length) p.set("st", f.states.sort().join(","));
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) if (f[k]) p.set(k, f[k]);
  if (f.hasfirm) p.set("firm", "1"); if (ui.view !== "records") p.set("v", ui.view);
  for (const k of ["sprole", "spfrom", "spto", "spamt", "spgrp"]) if (f[k]) p.set(k, f[k]);
  if (ui.view === "spending" && ui.sppage > 1) p.set("sp", ui.sppage); if (ui.spsort) p.set("ss", (ui.spdesc ? "-" : "") + ui.spsort);
  if (ui.page > 1) p.set("p", ui.page); if (ui.sort !== null) p.set("sort", (ui.desc ? "-" : "") + ui.sort);
  history.replaceState(null, "", "#" + p.toString());
}
function readHash(silent) {
  const p = new URLSearchParams(location.hash.slice(1));
  $("#q").value = p.get("q") || ""; $("#field").value = p.get("in") || "all"; $("#match").value = p.get("m") || "words";
  ui.states = new Set((p.get("st") || "").split(",").filter(Boolean)); syncStateButton();
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) $("#" + k).value = p.get(k) || "";
  $("#hasfirm").checked = p.get("firm") === "1";
  for (const k of ["spfrom", "spto", "spamt", "spgrp"]) $("#" + k).value = p.get(k) || "";
  if (p.get("sprole")) { const o = $("#sprole"); if (![...o.options].some((x) => x.value === p.get("sprole"))) o.add(new Option(p.get("sprole"), p.get("sprole"))); o.value = p.get("sprole"); } else $("#sprole").value = "";
  ui.sppage = +(p.get("sp") || 1); const ss = p.get("ss"); ui.spsort = ss ? ss.replace("-", "") : null; ui.spdesc = !ss || ss.startsWith("-");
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
  document.querySelectorAll(".regonly").forEach((e) => (e.hidden = v === "spending"));
  document.querySelectorAll(".sponly").forEach((e) => (e.hidden = v !== "spending"));
  if (v === "spending") loadSpending();
  if (!quiet) { ui.gpage = 1; if (v === "spending") run(); else render(); writeHash(); }
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
["#q"].forEach((s) => $(s).addEventListener("input", () => { ui.page = 1; ui.gpage = 1; scheduleRun(); }));
["#field", "#match", "#status", "#ltype", "#rfrom", "#rto", "#acton", "#hasfirm", "#sprole", "#spfrom", "#spto", "#spamt", "#spgrp"].forEach((s) => $(s).addEventListener("change", () => { ui.page = 1; ui.gpage = 1; scheduleRun(); }));
$("#reset").onclick = () => { location.hash = ""; ui.sort = null; readHash(); };
$("#export").onclick = exportCsv;
$("#copylink").onclick = async () => { writeHash(); try { await navigator.clipboard.writeText(location.href); $("#copylink").textContent = "Link copied"; } catch { prompt("Copy this link:", location.href); } setTimeout(() => ($("#copylink").textContent = "Copy link to this search"), 2000); };
$("#tbl thead").onclick = (e) => { const th = e.target.closest("th"); if (!th) return; const k = th.dataset.k; if (String(ui.sort) === k) ui.desc = !ui.desc; else { ui.sort = k; ui.desc = false; } sortRes(); ui.page = 1; renderRecords(); writeHash(); };
$("#spexport").onclick = exportSpending;
$("#spcopylink").onclick = async () => { writeHash(); try { await navigator.clipboard.writeText(location.href); $("#spcopylink").textContent = "Link copied"; } catch { prompt("Copy this link:", location.href); } setTimeout(() => ($("#spcopylink").textContent = "Copy link to this search"), 2000); };
$("#sptbl thead").onclick = (e) => { const th = e.target.closest("th[data-k]"); if (!th) return; const k = th.dataset.k; if (ui.spsort === k) ui.spdesc = !ui.spdesc; else { ui.spsort = k; ui.spdesc = ["comp", "exp", "tot", "n"].includes(k); } ui.sppage = 1; runSpending(); writeHash(); };
$("#sptbl tbody").onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) { if (tr.dataset.g !== undefined) drillGroup(+tr.dataset.i); else openSpDetail(SP.res[+tr.dataset.i]); } };
$("#covtbl").onclick = (e) => { const x = e.target.closest("a[data-spst]"); if (!x) return; $("#q").value = ""; ui.states = new Set([x.dataset.spst]); syncStateButton(); $("#spgrp").value = ""; ui.sppage = 1; setView("spending"); };
$("#tbl tbody").onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) openDetail(RES[+tr.dataset.i]); };
$("#dclose").onclick = () => ($("#drawer").hidden = true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#drawer").hidden = true; });
window.addEventListener("hashchange", () => {});
load().catch((e) => { $("#loadtext").textContent = "Could not load data: " + e.message; });
