/* State Lobbyist Search: static, client-side search over sharded JSON.
   data/s/XX.json   registrations per state      data/sp/XX.json  spending report lines per state
   data/agg.json    spending totals per client, lobbyist and firm (one reporting side per state; see About) */
"use strict";
const PAGE = 50;
const F = { name: 0, firm: 1, client: 2, reg: 3, term: 4, type: 5, branch: 6, period: 7, pend: 8, status: 9, sid: 10, rid: 11, conf: 12, notes: 13, sName: 14, sFirm: 15, sClient: 16, sReg: 17, sTerm: 18, sFile: 19, qa: 20 };
const SF = { ps: 0, pe: 1, per: 2, rep: 3, role: 4, filer: 5, lob: 6, firm: 7, client: 8, comp: 9, exp: 10, tot: 11, asf: 12, src: 13, sfile: 14, notes: 15, id: 16, links: 17, side: 18, ck: 19, lk: 20, fk: 21, dup: 22, nx: 23 };
let META = null, AGG = null, ROWS = [], RES = [], LOADED = 0, NSTATES = 0;
const SP = { rows: [], res: [], loaded: new Set(), pending: new Map(), byRec: new Map() };
const ui = { view: "clients", page: 1, gpage: 1, sort: null, desc: false, states: new Set(), sppage: 1, spsort: null, spdesc: true, esort: { clients: ["sp", true], lobbyists: ["sp", true], firms: ["sp", true] }, csort: ["name", false] };
const $ = (s, el) => (el || document).querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const ESUF = new Set(["the", "inc", "incorporated", "llc", "corp", "corporation", "co", "company", "ltd", "limited", "lp", "llp", "pllc", "pc", "plc"]);
const PSUF = new Set(["jr", "sr", "ii", "iii", "iv", "mr", "mrs", "ms", "dr", "esq", "hon", "the"]);
const AFF = / (and )?(its )?(affiliates|subsidiaries|affiliated companies|affiliated entities)$/;
const ekOf = (n) => n.replace(AFF, "").replace(AFF, "").split(" ").filter((t) => t && !ESUF.has(t)).join(" ");           // organization key, from a normalized name
const pkOf = (n) => [...new Set(n.split(" ").filter((t) => t.length > 1 && !PSUF.has(t)))].sort().join(" "); // person key
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dash = '<span class="muted">—</span>';

function val(row, i) { const v = row.r[i]; return row.d[i] ? row.d[i][v] : v; }
function sval(s, i) { const v = s.r[i]; return s.d[i] ? s.d[i][v] : v; }

/* ---------- loading ---------- */
async function load() {
  META = await (await fetch("data/meta.json", { cache: "no-cache" })).json();
  const codes = Object.keys(META.states);
  NSTATES = codes.length;
  $("#built").textContent = `Data built ${META.built} · ${META.total.toLocaleString()} registrations in ${NSTATES} states · spending reports from ${Object.keys(META.spending.states).length} states`;
  buildStatePicker();
  readHash(true);
  renderCoverage();
  const aggP = fetch("data/agg.json").then((r) => r.json()).then((a) => { AGG = a; renderCoverage(); scheduleRun(); });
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
      $("#loadfill").style.width = Math.round((LOADED / NSTATES) * 100) + "%";
      $("#loadtext").textContent = LOADED < NSTATES ? `Loading states… ${LOADED} of ${NSTATES} (${ROWS.length.toLocaleString()} registrations ready)` : `All ${NSTATES} states loaded · ${ROWS.length.toLocaleString()} registrations`;
      scheduleRun();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), aggP]);
  fillSelects();
  if (ROWS.length !== META.total) $("#loadtext").textContent += ` — WARNING: expected ${META.total.toLocaleString()}`;
  setTimeout(() => { if (LOADED === NSTATES) $("#loadbar").hidden = true; }, 3000);
}
function addShard(sh) {
  const d = [];
  for (const k in sh.dict) d[+k] = sh.dict[k];
  for (const r of sh.rows) {
    const row = { s: sh.state, r, d };
    const n = norm(r[F.name]), c = norm(r[F.client]), f = norm(r[F.firm]);
    row.hn = " " + n + " "; row.hc = " " + c + " "; row.hf = " " + f + " ";
    row.ck = ekOf(c); row.pk = pkOf(n); row.fk = ekOf(f);
    ROWS.push(row);
  }
}

/* ---------- filters ---------- */
function readForm() {
  return {
    q: $("#q").value.trim(), field: $("#field").value, match: $("#match").value,
    status: $("#status").value, ltype: $("#ltype").value, rfrom: $("#rfrom").value, rto: $("#rto").value,
    acton: $("#acton").value, hasfirm: $("#hasfirm").checked, states: [...ui.states],
    spfrom: $("#spfrom").value, spto: $("#spto").value, spamt: $("#spamt").value, spgrp: $("#spgrp").value, per: $("#per").value,
  };
}
function textMatcher(f) {
  const nq = norm(f.q); if (!nq) return null;
  const toks = nq.split(" ");
  if (f.match === "phrase") { const p = " " + nq + " "; return (h) => h.includes(p); }
  if (f.match === "start") { const t2 = toks.map((t) => " " + t); return (h) => t2.every((t) => h.includes(t)); }
  return (h) => toks.every((t) => h.includes(t));
}
function matcher(f) {
  if (!f.q) return null;
  if (f.field === "id") { const q = f.q.toLowerCase(); return (row) => String(row.r[F.rid]).toLowerCase().includes(q) || String(row.r[F.sid]).toLowerCase().includes(q); }
  const m = textMatcher(f); if (!m) return null;
  const hay = f.field === "name" ? (r) => r.hn : f.field === "client" ? (r) => r.hc : f.field === "firm" ? (r) => r.hf : (r) => r.hn + r.hc + r.hf;
  return (r) => m(hay(r));
}
const regFilters = (f) => !!(f.status || f.ltype || f.rfrom || f.rto || f.acton || f.hasfirm || f.field === "id");
function run() {
  if (ui.view === "spending") { runSpending(); writeHash(); return; }
  if (ui.view === "coverage" || ui.view === "about") return;
  const f = readForm(), m = matcher(f);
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

/* ---------- formatting ---------- */
function money(v) { return v == null ? "" : v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: Math.abs(v) < 100 && v % 1 ? 2 : 0 }); }
const nnum = (x) => (x === "" || x == null ? null : +x);
function amt(x) { const v = nnum(x); return v == null ? dash : money(v); }
function fmtDate(d) { if (!d || !/^\d{4}-\d\d-\d\d$/.test(d)) return esc(d || ""); return `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8)}, ${d.slice(0, 4)}`; }
function fmtRange(a, b) {
  if (!a && !b) return "";
  if (!a || !b) return fmtDate(a || b);
  const ya = a.slice(0, 4), yb = b.slice(0, 4), ma = MONTHS[+a.slice(5, 7) - 1], mb = MONTHS[+b.slice(5, 7) - 1];
  if (ya === yb) return ma === mb ? `${ma} ${ya}` : `${ma}–${mb} ${ya}`;
  return `${ma} ${ya}–${mb} ${yb}`;
}
// one way of writing a report period for every state: "Mar 4, 2026", "Mar 2026", "Q1 2026", "Jan–Jun 2026", "Nov 1, 2025 – Apr 30, 2026"
function fmtPeriod(a, b, asFiled) {
  const ok = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "");
  if (!ok(a) || !ok(b) || b < a) return esc(asFiled || "");
  const ya = a.slice(0, 4), yb = b.slice(0, 4), ma = +a.slice(5, 7), mb = +b.slice(5, 7), da = +a.slice(8), db = +b.slice(8);
  const last = new Date(Date.UTC(+yb, mb, 0)).getUTCDate();
  if (a === b) return fmtDate(a);
  if (da === 1 && db === last && ya === yb) {
    if (ma === mb) return `${MONTHS[ma - 1]} ${ya}`;
    if (ma % 3 === 1 && mb === ma + 2) return `Q${(ma + 2) / 3} ${ya}`;
    return `${MONTHS[ma - 1]}–${MONTHS[mb - 1]} ${ya}`;
  }
  if (da === 1 && db === last) return `${MONTHS[ma - 1]} ${ya} – ${MONTHS[mb - 1]} ${yb}`;
  return ya === yb ? `${MONTHS[ma - 1]} ${da} – ${MONTHS[mb - 1]} ${db}, ${ya}` : `${fmtDate(a)} – ${fmtDate(b)}`;
}
const perCell = (s) => `<span title="${esc(sval(s, SF.per))}">${fmtPeriod(s.r[SF.ps], s.r[SF.pe], sval(s, SF.per))}</span>`;
function stList(arr, max = 8) { const a = [...arr].sort(); return a.length <= max ? a.join(", ") : a.slice(0, max).join(", ") + ` +${a.length - max}`; }
function statusPill(s) {
  const c = /^active/i.test(s) ? "ok" : /terminat|withdraw|ceas|cancel/i.test(s) ? "bad" : /expir|ended|inactive/i.test(s) ? "warn" : "";
  return s ? `<span class="pill ${c}">${esc(s)}</span>` : "";
}
function srcLink(u, label) { return u && /^https?:/.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${label || "source"} ↗</a>` : esc(u || ""); }
function linkify(s) {
  if (!s) return dash;
  const m = String(s).match(/https?:\/\/[^\s)]+/);
  if (!m) return esc(s);
  const rest = String(s).replace(m[0], "").trim();
  const host = m[0].replace(/^https?:\/\//, "").split("/")[0];
  return `<a href="${esc(m[0])}" target="_blank" rel="noopener">${esc(host)} ↗</a>${rest ? " <span class='small'>" + esc(rest) + "</span>" : ""}`;
}
const isPlaceholder = (c) => /^\((not |no |lobbyist's )/i.test(c || "");
const NOAMT = `<span class="muted" title="No exact dollar amount: filed as a range or a rate, only in a scanned report, or not stated. See each report line.">no exact amount</span>`;
// what a line with no exact amount was filed with: a range, a rate, "In scanned report" or "Not stated"
function noAmt(s) { return `<span class="muted noamt" title="As filed: ${esc(s.r[SF.asf])}">${esc(sval(s, SF.nx) || "Not stated")}</span>`; }
function clientCell(c) { return !c ? '<span class="muted">not given</span>' : isPlaceholder(c) ? `<span class="muted">${esc(c.slice(1, -1))}</span>` : esc(c); }

/* ---------- spending sums ---------- */
const EMPTY = () => ({ comp: 0, exp: 0, tot: 0, n: 0, text: 0, from: "", to: "", states: new Set(), q: new Array(12).fill(0) });
const PER = ["", "Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026", "Jan–Jun 2026", "Jul–Dec 2026"];
const PERLONG = ["All 2026 reports", "Q1 2026 (Jan–Mar)", "Q2 2026 (Apr–Jun)", "Q3 2026 (Jul–Sep)", "Q4 2026 (Oct–Dec)", "first half of 2026 (Jan–Jun)", "second half of 2026 (Jul–Dec)"];
// the 2026 quarters (1-4) and half (5 = Jan-Jun, 6 = Jul-Dec) that a report period falls wholly inside; slots() in build_site.py
function periodSlots(a, b) {
  if (!a || !b || a.length !== 10 || b.length !== 10 || a.slice(0, 4) !== "2026" || b.slice(0, 4) !== "2026" || b < a) return [];
  const qa = Math.floor((+a.slice(5, 7) - 1) / 3) + 1, qb = Math.floor((+b.slice(5, 7) - 1) / 3) + 1, out = qa === qb ? [qa] : [];
  if (b.slice(5, 7) <= "06") out.push(5); else if (a.slice(5, 7) >= "07") out.push(6);
  return out;
}
const curPer = () => +($("#per") ? $("#per").value || 0 : 0);
function perVal(t, per) { // {tot, n} for a period (0 = all)
  if (!per) return { tot: t.tot, n: t.n - t.text, any: t.n };
  return { tot: t.q[2 * (per - 1)], n: t.q[2 * (per - 1) + 1], any: t.q[2 * (per - 1) + 1] };
}
function addE(t, st, e) { // e = agg entry [comp, exp, tot, lines, textlines, from, to, name]
  if (e[0]) t.hc = true; if (e[1]) t.he = true;
  if (e[8]) for (let i = 0; i < 12; i++) t.q[i] += e[8][i];
  t.comp += e[0]; t.exp += e[1]; t.tot += e[2]; t.n += e[3]; t.text += e[4]; t.states.add(st);
  if (e[5] && (!t.from || e[5] < t.from)) t.from = e[5];
  if (e[6] && (!t.to || e[6] > t.to)) t.to = e[6];
}
function aggFor(bucket, key, sts) { // bucket "c" or "f": key -> {st: entry}
  const t = EMPTY(); const by = AGG && AGG[bucket][key]; if (!by) return t;
  for (const st in by) if (!sts || sts.has(st)) addE(t, st, by[st]);
  return t;
}
function aggLob(st, pk) { const t = EMPTY(); const e = AGG && AGG.l[st + "|" + pk]; if (e && e[st]) addE(t, st, e[st]); return t; }
function spendCell(t, regStates, per) {
  if (per) { const v = perVal(t, per); if (v.n) return `<b>${money(v.tot)}</b>`; if (t.n) return `<span class="muted" title="No report line falls wholly inside ${PERLONG[per]}">—</span>`; }
  else if (t.n - t.text > 0) return `<b>${money(t.tot)}</b>`;
  if (t.n) return NOAMT;
  if (regStates && ![...regStates].some((s) => META.spending.states[s])) return `<span class="muted" title="${esc([...regStates].map((s) => s + ": " + (spendNote(s) || "not available")).join(" "))}">not available</span>`;
  return dash;
}
function lineTotal(s) { const t = nnum(s.r[SF.tot]); if (t != null) return t; const c = nnum(s.r[SF.comp]), e = nnum(s.r[SF.exp]); return c == null && e == null ? null : (c || 0) + (e || 0); }
function basisOf(st) { return (AGG && AGG.basis[st]) || null; }
function roleWords(st, side) {
  const b = basisOf(st); if (!b) return "";
  const r = side === "C" ? b.croles : b.lroles;
  return r.map((x) => x.toLowerCase()).join(" and ");
}
function basisText(st, kind) { // kind: client | lobbyist
  const b = basisOf(st); if (!b) return "";
  const side = kind === "client" ? b.client : b.lobbyist;
  return `${side === "C" ? "Reports by the client" : "Reports by the lobbyist or firm"} (${roleWords(st, side)})`;
}

/* ---------- views: entity tables ---------- */
function render() {
  const n = RES.length;
  const scope = LOADED < NSTATES ? ` (searching ${LOADED} of ${NSTATES} states loaded so far)` : "";
  $("#count").textContent = `${n.toLocaleString()} registration${n === 1 ? "" : "s"}${scope}`;
  if (ui.view === "records") renderRecords();
  else if (["lobbyists", "clients", "firms"].includes(ui.view)) renderEntities(ui.view);
}
function renderRecords() {
  const pages = Math.max(1, Math.ceil(RES.length / PAGE));
  ui.page = Math.min(ui.page, pages);
  const start = (ui.page - 1) * PAGE;
  const html = RES.slice(start, start + PAGE).map((row, i) => {
    const r = row.r;
    return `<tr data-i="${start + i}"><td>${esc(r[F.name])}</td><td>${r[F.firm] ? esc(r[F.firm]) : dash}</td><td>${r[F.client] ? esc(r[F.client]) : '<span class="muted">not published</span>'}</td><td class="st">${row.s}</td><td class="d">${esc(r[F.reg]) || dash}</td><td class="d">${esc(r[F.term]) || dash}</td><td>${statusPill(val(row, F.status))}</td></tr>`;
  }).join("");
  $("#tbl tbody").innerHTML = html || `<tr><td colspan="7" class="muted">No registrations match. Try fewer words, “Words starting with”, or clear the filters.</td></tr>`;
  document.querySelectorAll("#tbl th").forEach((th) => { th.classList.toggle("sorted", th.dataset.k === String(ui.sort)); th.classList.toggle("desc", th.dataset.k === String(ui.sort) && ui.desc); });
  pager($("#pager"), ui.page, pages, (p) => { ui.page = p; renderRecords(); writeHash(); window.scrollTo(0, $("#view-records").offsetTop - 10); });
}
function pager(el, page, pages, go) {
  if (pages <= 1) { el.innerHTML = ""; return; }
  el.innerHTML = `<button class="ghost" ${page <= 1 ? "disabled" : ""} data-p="1">« First</button><button class="ghost" ${page <= 1 ? "disabled" : ""} data-p="${page - 1}">‹ Prev</button><span>Page ${page.toLocaleString()} of ${pages.toLocaleString()}</span><button class="ghost" ${page >= pages ? "disabled" : ""} data-p="${page + 1}">Next ›</button><button class="ghost" ${page >= pages ? "disabled" : ""} data-p="${pages}">Last »</button>`;
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => go(+b.dataset.p)));
}
function topName(cnt) { let best = "", bn = -1; for (const [k, v] of cnt) if (v > bn) { best = k; bn = v; } return best; }

let ENT = [];
function buildEntities(view) {
  const f = readForm(), sts = f.states.length ? new Set(f.states) : null;
  const g = new Map();
  for (const row of RES) {
    let k, nm;
    if (view === "clients") { if (!row.ck) continue; k = row.ck; nm = row.r[F.client]; }
    else if (view === "firms") { if (!row.fk) continue; k = row.fk; nm = row.r[F.firm]; }
    else { if (!row.pk) continue; k = row.s + "|" + row.pk; nm = row.r[F.name]; }
    let e = g.get(k);
    if (!e) g.set(k, (e = { key: k, names: new Map(), states: new Set(), lobs: new Set(), firms: new Set(), clients: new Set(), n: 0, reg: "", end: "", active: 0 }));
    e.names.set(nm, (e.names.get(nm) || 0) + 1);
    e.states.add(row.s); e.n++;
    e.lobs.add(row.s + "|" + row.pk); if (row.fk) e.firms.add(row.fk); if (row.ck) e.clients.add(row.ck);
    const rg = row.r[F.reg]; if (rg && (!e.reg || rg < e.reg)) e.reg = rg;
    if (/^active/i.test(val(row, F.status))) e.active++;
  }
  // names that appear only in spending reports (no registration in the current results)
  if (AGG && !regFilters(f)) {
    const m = f.q ? textMatcher(f) : null;
    const okField = !f.q || f.field === "all" || (view === "clients" ? f.field === "client" : view === "firms" ? f.field === "firm" : f.field === "name");
    if (okField) {
      const bucket = view === "clients" ? AGG.c : view === "firms" ? AGG.f : AGG.l;
      for (const k in bucket) {
        const gk = k;
        if (g.has(gk)) continue;
        const by = bucket[k]; let nm = "", any = false; const stS = new Set();
        for (const st in by) { if (sts && !sts.has(st)) continue; any = true; stS.add(st); if (!nm) nm = by[st][7]; }
        if (!any || !nm) continue;
        if (m && !m(" " + norm(nm) + " ")) continue;
        g.set(gk, { key: gk, names: new Map([[nm, 1]]), states: new Set(), spStates: stS, lobs: new Set(), firms: new Set(), clients: new Set(), n: 0, reg: "", active: 0, spOnly: true });
      }
    }
  }
  const out = [];
  for (const e of g.values()) {
    e.name = topName(e.names);
    if (view === "lobbyists") { const [st, pk] = e.key.split("|"); e.st = st; e.sp = aggLob(st, pk); if (e.spOnly) e.states = new Set([st]); }
    else e.sp = aggFor(view === "clients" ? "c" : "f", e.key, sts);
    out.push(e);
  }
  return out;
}
const ECOLS = {
  clients: [["name", "Client"], ["states", "States", "num"], ["lobs", "Lobbyists", "num"], ["firms", "Firms", "num"], ["n", "Registr&shy;ations", "num"], ["sp", "Reported spending", "num"], ["q1", "Q1", "num q"], ["q2", "Q2", "num q"], ["q3", "Q3", "num q"], ["q4", "Q4", "num q"], ["spn", "Report lines", "num"], ["per", "Report periods"]],
  lobbyists: [["name", "Lobbyist"], ["st", "State"], ["firm", "Firm"], ["clients", "Clients", "num"], ["n", "Registr&shy;ations", "num"], ["sp", "Reported spending", "num"], ["q1", "Q1", "num q"], ["q2", "Q2", "num q"], ["q3", "Q3", "num q"], ["q4", "Q4", "num q"], ["spn", "Report lines", "num"], ["per", "Report periods"]],
  firms: [["name", "Firm"], ["states", "States", "num"], ["clients", "Clients", "num"], ["lobs", "Lobbyists", "num"], ["n", "Registr&shy;ations", "num"], ["sp", "Reported spending", "num"], ["q1", "Q1", "num q"], ["q2", "Q2", "num q"], ["q3", "Q3", "num q"], ["q4", "Q4", "num q"], ["spn", "Report lines", "num"], ["per", "Report periods"]],
};
function entKey(k) {
  return {
    name: (e) => e.name.toLowerCase(), states: (e) => e.states.size || (e.spStates ? e.spStates.size : 0), lobs: (e) => e.lobs.size, firms: (e) => e.firms.size, clients: (e) => e.clients.size,
    n: (e) => e.n, sp: (e) => { const v = perVal(e.sp, curPer()); return v.n ? v.tot : v.any ? -0.5 : -1; },
    q1: (e) => (e.sp.q[1] ? e.sp.q[0] : -1), q2: (e) => (e.sp.q[3] ? e.sp.q[2] : -1), q3: (e) => (e.sp.q[5] ? e.sp.q[4] : -1), q4: (e) => (e.sp.q[7] ? e.sp.q[6] : -1), spn: (e) => e.sp.n, per: (e) => e.sp.from || "~", st: (e) => e.st || "", firm: (e) => (e.firmName || "").toLowerCase(),
  }[k];
}
function renderEntities(view) {
  const sec = $(`#view-${view}`);
  ENT = buildEntities(view);
  if (view === "lobbyists") for (const e of ENT) e.firmName = firmNameOf(e);
  const [k, desc] = ui.esort[view]; const key = entKey(k) || entKey("sp"), dir = desc ? -1 : 1;
  ENT.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : a.name < b.name ? -1 : 1; });
  const pages = Math.max(1, Math.ceil(ENT.length / PAGE)); ui.gpage = Math.min(ui.gpage, pages);
  const lab = { clients: "clients", lobbyists: "lobbyists", firms: "firms" }[view];
  const per = curPer();
  const withSp = ENT.filter((e) => perVal(e.sp, per).n > 0).length;
  sec.querySelector(".gcount").textContent = `${ENT.length.toLocaleString()} ${lab}${LOADED < NSTATES ? " (still loading)" : ""} · ${withSp.toLocaleString()} with reported spending${per ? " in " + PERLONG[per] : ""}`;
  const f = readForm();
  const spSts = Object.keys(META.spending.states).filter((s) => !f.states.length || f.states.includes(s));
  const perNote = per ? (() => {
    const fit = spSts.filter((st) => (per <= 4 ? basisOf(st)?.quarterly : basisOf(st)?.halfyear) > 0), no = spSts.filter((st) => !fit.includes(st));
    return `<b>${PERLONG[per]}:</b> only report lines whose whole period falls inside it are counted, from ${fit.length} state${fit.length === 1 ? "" : "s"}${no.length ? `. Not included, because their reports cover other periods: ${no.map((st) => `<span title="${esc(cadOf(st))}">${st}</span>`).join(", ")}` : ""}. `;
  })() : "";
  sec.querySelector(".scope").innerHTML = perNote + (!spSts.length ? `No spending reports are in this database yet for the selected state${f.states.length === 1 ? "" : "s"}: ${esc(f.states.map((s) => s + ": " + (spendNote(s) || "not available")).join(" "))}` : `Reported spending: compensation and expenditures in state reports for periods overlapping Jan 1 – Dec 10, 2026, from ${spSts.length} state${spSts.length === 1 ? "" : "s"}${f.states.length ? " in your selection" : ""} (${stList(spSts, 30)}). ${view === "clients" ? "Each client's total uses its own reports where the state has them, otherwise its lobbyists' reports." : "Totals use the lobbyist's or firm's own reports where the state has them, otherwise what clients reported paying them."} Q1–Q4 columns count report lines that fall wholly inside each quarter of 2026. <a data-about="1">How totals are added up</a>`);
  const ab = sec.querySelector("[data-about]"); if (ab) ab.onclick = () => setView("about");
  sec.querySelector("thead").innerHTML = "<tr>" + ECOLS[view].map(([c, l, cls]) => `<th data-k="${c}" class="${cls || ""}${c === k ? " sorted" + (desc ? " desc" : "") : ""}"${c[0] === "q" && c.length === 2 ? ` title="${PERLONG[+c[1]]}: report lines whose whole period falls in this quarter"` : ""}>${c === "sp" && per ? "Reported spending, " + PER[per] : l}</th>`).join("") + "</tr>";
  const start = (ui.gpage - 1) * PAGE;
  sec.querySelector("tbody").innerHTML = ENT.slice(start, start + PAGE).map((e, i) => {
    const sp = e.sp, perTxt = sp.n ? fmtRange(sp.from, sp.to) : "";
    const sts = e.states.size ? e.states : e.spStates || new Set();
    const nm = `<a class="ename">${esc(e.name)}</a>${e.spOnly ? ' <span class="pill" title="Named in spending reports, with no registration in the current results">reports only</span>' : ""}`;
    const stcell = `<span title="${esc([...sts].sort().join(", "))}">${sts.size}</span>`;
    const qc = [0, 1, 2, 3].map((i) => `<td class="num q">${sp.q[2 * i + 1] ? money(sp.q[2 * i]) : ""}</td>`).join("");
    const spc = `<td class="num">${spendCell(sp, sts, per)}</td>${qc}<td class="num">${sp.n ? sp.n.toLocaleString() : ""}</td><td class="d small">${perTxt}${sp.states.size ? `<br><span class="muted">${esc(stList(sp.states, 4))}</span>` : ""}</td>`;
    if (view === "clients") return `<tr data-i="${start + i}"><td>${nm}</td><td class="num">${stcell}</td><td class="num">${e.lobs.size || ""}</td><td class="num">${e.firms.size || ""}</td><td class="num">${e.n || ""}</td>${spc}</tr>`;
    if (view === "firms") return `<tr data-i="${start + i}"><td>${nm}</td><td class="num">${stcell}</td><td class="num">${e.clients.size || ""}</td><td class="num">${e.lobs.size || ""}</td><td class="num">${e.n || ""}</td>${spc}</tr>`;
    return `<tr data-i="${start + i}"><td>${nm}</td><td class="st">${e.st}</td><td>${e.firmName ? esc(e.firmName) : dash}</td><td class="num">${e.clients.size || ""}</td><td class="num">${e.n || ""}</td>${spc}</tr>`;
  }).join("") || `<tr><td colspan="12" class="muted">${LOADED ? "Nothing matches. Clear some filters." : "Loading…"}</td></tr>`;
  pager(sec.querySelector(".pager"), ui.gpage, pages, (p) => { ui.gpage = p; renderEntities(view); writeHash(); window.scrollTo(0, 0); });
}
function firmNameOf(e) {
  if (!e.firms.size) return "";
  const c = new Map();
  for (const row of rowsOfLobbyist(e.st, e.key.split("|")[1])) if (row.r[F.firm]) c.set(row.r[F.firm], (c.get(row.r[F.firm]) || 0) + 1);
  const n = [...c.keys()]; return n.length > 2 ? topName(c) + ` +${n.length - 1}` : n.join("; ");
}
let LOBIDX = null, CLIIDX = null, FIRMIDX = null;
function indexes() {
  if (LOBIDX && LOBIDX.n === ROWS.length) return;
  LOBIDX = new Map(); CLIIDX = new Map(); FIRMIDX = new Map();
  const put = (m, k, r) => { let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(r); };
  for (const r of ROWS) { if (r.pk) put(LOBIDX, r.s + "|" + r.pk, r); if (r.ck) put(CLIIDX, r.ck, r); if (r.fk) put(FIRMIDX, r.fk, r); }
  LOBIDX.n = ROWS.length;
}
function rowsOfLobbyist(st, pk) { indexes(); return LOBIDX.get(st + "|" + pk) || []; }
function rowsOfClient(ck) { indexes(); return CLIIDX.get(ck) || []; }
function rowsOfFirm(fk) { indexes(); return FIRMIDX.get(fk) || []; }

/* ---------- drawer & profiles ---------- */
const HIST = [];
const curKey = () => ($("#drawer").hidden || !HIST.length ? null : HIST[HIST.length - 1].key);
function openDrawer(title, sub, html, state) {
  if (!$("#drawer").hidden && state && HIST.length && HIST[HIST.length - 1].key !== state.key) { /* keep */ }
  if (state) { if (!HIST.length || HIST[HIST.length - 1].key !== state.key) HIST.push(state); }
  $("#dback").hidden = HIST.length < 2;
  $("#dtitle").textContent = title; $("#dsub").innerHTML = sub || "";
  $("#dbody").innerHTML = html;
  $("#drawer").hidden = false; $("#drawer").scrollTop = 0;
  wireDrawer();
}
function closeDrawer() { $("#drawer").hidden = true; HIST.length = 0; }
function wireDrawer() {
  const b = $("#dbody");
  b.querySelectorAll("[data-pc]").forEach((a) => (a.onclick = () => openClient(a.dataset.pc)));
  b.querySelectorAll("[data-pl]").forEach((a) => (a.onclick = () => { const [st, pk] = a.dataset.pl.split("|"); openLobbyist(st, pk); }));
  b.querySelectorAll("[data-pf]").forEach((a) => (a.onclick = () => openFirm(a.dataset.pf)));
  b.querySelectorAll("[data-rec]").forEach((a) => (a.onclick = () => { const r = recById(a.dataset.rec); if (r) openRecord(r); }));
  b.querySelectorAll("[data-sp]").forEach((a) => (a.onclick = () => { const s = SPIDX.get(a.dataset.sp); if (s) openSpLine(s); }));
  b.querySelectorAll("button[data-more]").forEach((x) => (x.onclick = () => { b.querySelectorAll(`[data-grp="${x.dataset.more}"]`).forEach((t) => (t.hidden = false)); x.remove(); }));
  b.querySelectorAll("table.sortable").forEach(makeSortable);
}
function makeSortable(tbl) {
  tbl.querySelectorAll("thead th").forEach((th, ci) => {
    th.onclick = () => {
      const tb = tbl.tBodies[0];
      const desc = th.classList.contains("sorted") ? !th.classList.contains("desc") : th.classList.contains("num");
      const rows = [...tb.rows].filter((r) => !r.classList.contains("sub"));
      const subs = new Map(rows.map((r) => [r, r.nextElementSibling && r.nextElementSibling.classList.contains("sub") ? r.nextElementSibling : null]));
      const v = (r) => { const c = r.cells[ci]; const d = c && c.dataset.v; return d !== undefined ? (isNaN(+d) ? d : +d) : (c ? c.textContent.trim().toLowerCase() : ""); };
      rows.sort((a, b) => { const x = v(a), y = v(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
      for (const r of rows) { tb.appendChild(r); if (subs.get(r)) tb.appendChild(subs.get(r)); }
      tbl.querySelectorAll("thead th").forEach((t) => t.classList.remove("sorted", "desc"));
      th.classList.add("sorted"); if (desc) th.classList.add("desc");
    };
  });
}
function tiles(list) { return `<div class="tiles">${list.map(([k, v, s]) => `<div class="tile"><div class="tk">${k}</div><div class="tv">${v}</div>${s ? `<div class="ts">${s}</div>` : ""}</div>`).join("")}</div>`; }
function spendTile(t, label) {
  if (t.n - t.text > 0) return [label, money(t.tot), `${fmtRange(t.from, t.to)} report periods · ${stList(t.states, 6)}${t.text ? ` · ${t.text} line${t.text === 1 ? "" : "s"} without an exact amount` : ""}`];
  if (t.n) return [label, '<span class="muted">No exact amount</span>', `${t.n} report line${t.n === 1 ? "" : "s"} filed as ranges or rates, scanned, or not stated · ${stList(t.states, 6)}`];
  return [label, '<span class="muted">None reported</span>', "in the states and periods covered"];
}
function lineAmounts(s) { const tot = lineTotal(s); return { c: nnum(s.r[SF.comp]), e: nnum(s.r[SF.exp]), t: tot }; }
function sumLines(list) {
  const t = EMPTY();
  for (const s of list) {
    const a = lineAmounts(s);
    if (a.c != null) { t.comp += a.c; t.hc = true; } if (a.e != null) { t.exp += a.e; t.he = true; }
    if (a.t != null) for (const k of periodSlots(s.r[SF.ps], s.r[SF.pe])) { t.q[2 * (k - 1)] += a.t; t.q[2 * (k - 1) + 1]++; } if (a.t != null) t.tot += a.t; else t.text++;
    t.n++; t.states.add(s.s);
    const ps = s.r[SF.ps], pe = s.r[SF.pe]; // dates outside 2024-2027 were mistyped on the report
    if (ps >= "2024-01-01" && ps <= "2027-12-31" && (!t.from || ps < t.from)) t.from = ps;
    if (pe >= "2024-01-01" && pe <= "2027-12-31" && (!t.to || pe > t.to)) t.to = pe;
  }
  return t;
}
function moneyCells(t) {
  const has = t.n - t.text > 0;
  return `<td class="num" data-v="${has && t.hc ? t.comp : -1}">${has && t.hc ? money(t.comp) : dash}</td><td class="num" data-v="${has && (t.he || !t.hc) ? t.exp : -1}">${has && (t.he || !t.hc) ? money(t.exp) : dash}</td><td class="num" data-v="${has ? t.tot : t.n ? -0.5 : -1}">${has ? `<b>${money(t.tot)}</b>` : t.n ? NOAMT : dash}</td>`;
}
// one table of report lines, each with its "as filed" wording and source underneath
function linesTable(list, opts = {}) {
  if (!list.length) return "";
  const max = opts.max || 40, gid = "g" + Math.random().toString(36).slice(2, 8);
  const sorted = [...list].sort((a, b) => (b.r[SF.ps] || "").localeCompare(a.r[SF.ps] || "") || (lineTotal(b) || 0) - (lineTotal(a) || 0));
  const body = sorted.map((s, i) => {
    const r = s.r, who = r[SF.lob] || r[SF.firm] || (r[SF.filer] !== r[SF.client] ? r[SF.filer] : "");
    const hide = i >= max ? ` hidden data-grp="${gid}"` : "";
    const a = lineAmounts(s);
    const dup = r[SF.dup] !== undefined && sval(s, SF.dup) === "1";
    return `<tr${hide}><td class="d" data-v="${esc(r[SF.ps])}">${perCell(s)}</td><td class="st">${s.s}</td>${opts.noClient ? "" : `<td>${clientCell(r[SF.client])}</td>`}${opts.noWho ? "" : `<td>${who ? esc(who) : dash}</td>`}<td class="num" data-v="${a.c ?? -1}">${amt(r[SF.comp])}</td><td class="num" data-v="${a.e ?? -1}">${amt(r[SF.exp])}</td><td class="num" data-v="${a.t ?? -1}">${a.t == null ? noAmt(s) : money(a.t)}</td></tr>
      <tr class="sub"${hide}><td colspan="${7 - (opts.noClient ? 1 : 0) - (opts.noWho ? 1 : 0)}"><span class="asf">As filed: ${esc(r[SF.asf]) || '<span class="muted">—</span>'}</span> <span class="small">· ${esc(sval(s, SF.rep))}, filed by ${esc(r[SF.filer])} (${esc(sval(s, SF.role).toLowerCase())}) · ${srcLink(sval(s, SF.src), "report")} · <a data-sp="${esc(r[SF.id])}">details</a>${dup ? " · same payment also reported by a colleague at the same firm; counted once in client and firm totals" : ""}</span></td></tr>`;
  }).join("");
  return `<table class="mini sortable lines"><thead><tr><th>Period</th><th>State</th>${opts.noClient ? "" : "<th>Client</th>"}${opts.noWho ? "" : "<th>Lobbyist / firm</th>"}<th class="num">Comp.</th><th class="num">Exp.</th><th class="num">Total</th></tr></thead><tbody>${body}</tbody></table>${list.length > max ? `<button type="button" class="ghost small" data-more="${gid}">Show all ${list.length.toLocaleString()} lines</button>` : ""}`;
}
let SPIDX = new Map();
function spLinesFor(states, test) { const out = []; for (const s of SP.rows) if (states.has(s.s) && test(s)) out.push(s); return out; }
const loading = '<p class="small">Loading spending reports…</p>';
function noSpendStates(sts) {
  const none = [...sts].filter((s) => !META.spending.states[s]).sort();
  if (!none.length) return "";
  return `<p class="small">Spending is not available here for ${none.map((s) => `<b>${s}</b>`).join(", ")}: ${none.map((s) => `${s}: ${esc(spendNote(s) || "not published")}`).join(" ")}</p>`;
}
function regTable(rows, cols) {
  const sorted = [...rows].sort((a, b) => a.s.localeCompare(b.s) || (b.r[F.reg] || "").localeCompare(a.r[F.reg] || ""));
  const max = 60, gid = "r" + Math.random().toString(36).slice(2, 8);
  return `<table class="mini sortable"><thead><tr>${cols.includes("lob") ? "<th>Lobbyist</th>" : ""}${cols.includes("firm") ? "<th>Firm</th>" : ""}${cols.includes("client") ? "<th>Client</th>" : ""}<th>State</th><th>Registered</th><th>Ended</th><th>Status</th></tr></thead><tbody>${sorted.map((x, i) => `<tr${i >= max ? ` hidden data-grp="${gid}"` : ""}>${cols.includes("lob") ? `<td><a data-pl="${esc(x.s + "|" + x.pk)}">${esc(x.r[F.name])}</a></td>` : ""}${cols.includes("firm") ? `<td>${x.fk ? `<a data-pf="${esc(x.fk)}">${esc(x.r[F.firm])}</a>` : dash}</td>` : ""}${cols.includes("client") ? `<td>${x.ck ? `<a data-pc="${esc(x.ck)}">${esc(x.r[F.client])}</a>` : '<span class="muted">not published</span>'}</td>` : ""}<td class="st">${x.s}</td><td class="d" data-v="${esc(x.r[F.reg])}">${x.r[F.reg] ? fmtDate(x.r[F.reg]) : dash}</td><td class="d" data-v="${esc(x.r[F.term])}">${x.r[F.term] ? fmtDate(x.r[F.term]) : dash}</td><td>${statusPill(val(x, F.status))} <a class="small" data-rec="${esc(x.r[F.rid])}">record</a></td></tr>`).join("")}</tbody></table>${sorted.length > max ? `<button type="button" class="ghost small" data-more="${gid}">Show all ${sorted.length.toLocaleString()}</button>` : ""}`;
}
// spending by quarter: every line with an exact amount lands in exactly one column, so each row adds up to its total
function quarterTable(lines, title) {
  const by = new Map(), per = new Map();
  for (const s of lines) {
    const a = lineTotal(s); if (a == null) continue;
    const sl = periodSlots(s.r[SF.ps], s.r[SF.pe]);
    const i = sl.find((k) => k <= 4) ? sl.find((k) => k <= 4) - 1 : sl.includes(5) ? 4 : sl.includes(6) ? 5 : 6;
    let c = by.get(s.s); if (!c) by.set(s.s, (c = { v: new Array(7).fill(0), n: new Array(7).fill(0) }));
    c.v[i] += a; c.n[i]++;
    if (i === 6) { let p = per.get(s.s); if (!p) per.set(s.s, (p = new Set())); p.add(fmtRange(s.r[SF.ps], s.r[SF.pe]) || "dates not given"); }
  }
  if (!by.size) return "";
  const used = [0, 1, 2, 3, 4, 5, 6].filter((i) => [...by.values()].some((c) => c.n[i]));
  const lab = ["Q1 (Jan–Mar)", "Q2 (Apr–Jun)", "Q3 (Jul–Sep)", "Q4 (Oct–Dec)", "Jan–Jun reports", "Jul–Dec reports", "Other periods"];
  const tot = { v: new Array(7).fill(0), n: new Array(7).fill(0) };
  const row = (name, c, cls) => `<tr class="${cls || ""}"><td>${name}</td>${used.map((i) => `<td class="num" data-v="${c.n[i] ? c.v[i] : -1}">${c.n[i] ? money(c.v[i]) : ""}</td>`).join("")}<td class="num"><b>${money(c.v.reduce((x, y) => x + y, 0))}</b></td></tr>`;
  const rows = [...by.entries()].sort().map(([st, c]) => { c.v.forEach((v, i) => { tot.v[i] += v; tot.n[i] += c.n[i]; }); return row(st, c); }).join("");
  const other = [...per.entries()].sort().map(([st, p]) => `${st}: ${[...p].slice(0, 4).join("; ")}${p.size > 4 ? "; …" : ""}`).join(" · ");
  return sec(title || "By quarter, 2026", `<table class="mini sortable qt"><thead><tr><th>State</th>${used.map((i) => `<th class="num">${lab[i]}</th>`).join("")}<th class="num">Total</th></tr></thead><tbody>${rows}</tbody>${by.size > 1 ? `<tfoot>${row("All states", tot, "tot")}</tfoot>` : ""}</table>`,
    `Each report line is placed in the quarter its whole period falls inside. ${used.some((i) => i >= 4) ? "Reports covering a half-year or another span cannot be split by quarter and have their own columns" + (other ? ` (other periods: ${esc(other)})` : "") + ". " : ""}Lines without an exact amount (ranges, rates, scanned or not stated) are left out.`);
}
function sec(title, html, note) { return `<section class="psec"><h3>${title}</h3>${note ? `<p class="small">${note}</p>` : ""}${html}</section>`; }

async function openClient(ck) {
  const regs = rowsOfClient(ck);
  const by = (AGG && AGG.c[ck]) || {};
  const name = topName(regs.reduce((m, r) => m.set(r.r[F.client], (m.get(r.r[F.client]) || 0) + 1), new Map())) || Object.values(by).map((e) => e[7]).find(Boolean) || ck;
  const regSts = new Set(regs.map((r) => r.s)), spSts = new Set(Object.keys(by)), allSts = new Set([...regSts, ...spSts]);
  const t = aggFor("c", ck, null);
  const key = "c:" + ck;
  const head = () => tiles([spendTile(t, "Reported lobbying spending"), ["States", allSts.size, stList(allSts, 10)], ["Lobbyists", new Set(regs.map((r) => r.s + "|" + r.pk)).size, "registered for this client"], ["Firms", new Set(regs.filter((r) => r.fk).map((r) => r.fk)).size, ""], ["Registrations", regs.length, ""]]);
  const stateRows = [...allSts].sort().map((st) => {
    const e = by[st]; const rs = regs.filter((r) => r.s === st);
    const tt = EMPTY(); if (e) addE(tt, st, e);
    const pub = META.spending.states[st];
    return `<tr><td class="st">${st}</td><td class="num" data-v="${new Set(rs.map((r) => r.pk)).size}">${new Set(rs.map((r) => r.pk)).size || ""}</td><td class="num">${rs.length || ""}</td>${pub ? moneyCells(tt) : `<td colspan="3" class="muted small">${esc(spendNote(st) || "Spending not available")}</td>`}<td class="d small">${e ? fmtRange(e[5], e[6]) : ""}</td><td class="small">${pub ? esc(basisText(st, "client")) : ""}</td></tr>`;
  }).join("");
  const base = head() + sec("By state", `<table class="mini sortable"><thead><tr><th>State</th><th class="num">Lobbyists</th><th class="num">Registrations</th><th class="num">Comp.</th><th class="num">Exp.</th><th class="num">Total</th><th>Report periods</th><th>Reports used</th></tr></thead><tbody>${stateRows}</tbody></table>`);
  openDrawer(name, `Client · ${stList(allSts, 12)}`, base + sec("Lobbyists and firms", loading), { key, fn: () => openClient(ck) });
  const need = [...allSts].filter((s) => META.spending.states[s]);
  await loadSpending(need);
  if (curKey() !== key) return;
  const lines = spLinesFor(new Set(need), (s) => s.r[SF.ck] === ck);
  // pay per lobbyist / firm for this client: lobbyist-side lines where the state has them, else the client's own lines that name them
  const per = new Map();
  for (const st of need) {
    const ls = lines.filter((s) => s.s === st);
    const lside = ls.filter((s) => sval(s, SF.side) === "L"), cside = ls.filter((s) => sval(s, SF.side) === "C" && (s.r[SF.lk] || s.r[SF.fk]));
    const use = lside.length ? lside.filter((s) => sval(s, SF.dup) !== "1") : cside;
    for (const s of use) {
      const ks = s.r[SF.fk] ? s.r[SF.fk].split("|").map((k) => "f|" + k) : s.r[SF.lk].split("|").filter(Boolean).map((k) => "l|" + st + "|" + k);
      for (const k of ks.slice(0, 1)) { let l = per.get(k); if (!l) per.set(k, (l = [])); l.push(s); }
    }
  }
  const pairs = new Map(); // one row per lobbyist (state) with their firm
  for (const r of regs) { const k = r.s + "|" + r.pk; let p = pairs.get(k); if (!p) pairs.set(k, (p = { st: r.s, pk: r.pk, name: r.r[F.name], firm: r.r[F.firm], fk: r.fk, reg: r.r[F.reg], end: r.r[F.term], status: val(r, F.status), rid: r.r[F.rid] })); }
  const used = new Set();
  const prow = [...pairs.values()].sort((a, b) => a.st.localeCompare(b.st) || a.name.localeCompare(b.name)).map((p) => {
    const lk = "l|" + p.st + "|" + p.pk, fk = "f|" + p.fk;
    let tt = null, via = "";
    const sk = "f|" + ekOf(norm(p.name)); // a firm registered as the lobbyist
    if (per.has(lk)) { tt = sumLines(per.get(lk)); used.add(lk); }
    else if (!p.fk && per.has(sk) && !used.has(sk + p.st)) { tt = sumLines(per.get(sk).filter((s) => s.s === p.st)); used.add(sk + p.st); }
    else if (p.fk && per.has(fk)) { tt = sumLines(per.get(fk).filter((s) => s.s === p.st)); if (!used.has(fk + p.st)) { used.add(fk + p.st); via = "firm"; } else { tt = null; via = "same firm, above"; } }
    return `<tr><td><a data-pl="${esc(p.st + "|" + p.pk)}">${esc(p.name)}</a></td><td>${p.fk ? `<a data-pf="${esc(p.fk)}">${esc(p.firm)}</a>` : dash}</td><td class="st">${p.st}</td><td class="d" data-v="${esc(p.reg)}">${p.reg ? fmtDate(p.reg) : dash}</td><td class="d" data-v="${esc(p.end)}">${p.end ? fmtDate(p.end) : dash}</td>${tt && tt.n ? moneyCells(tt) : `<td colspan="3" class="muted small">${via || (META.spending.states[p.st] ? "none reported for this pairing" : "spending not available for " + p.st)}</td>`}</tr>`;
  }).join("");
  const counted = lines.filter((s) => basisOf(s.s) && sval(s, SF.side) === basisOf(s.s).client && sval(s, SF.dup) !== "1");
  const other = lines.filter((s) => !counted.includes(s));
  openDrawer(name, `Client · ${stList(allSts, 12)}`, base +
    sec("Lobbyists and firms", `<table class="mini sortable"><thead><tr><th>Lobbyist</th><th>Firm</th><th>State</th><th>Registered</th><th>Ended</th><th class="num">Comp.</th><th class="num">Exp.</th><th class="num">Total</th></tr></thead><tbody>${prow || '<tr><td colspan="8" class="muted">No registrations name this client (it appears only in spending reports).</td></tr>'}</tbody></table>`, "Pay shown is what was reported for this client by that lobbyist or firm (or, where only clients file, what the client reported paying them). A firm's payment appears once, on the first of its lobbyists.") +
    quarterTable(counted) +
    sec(`Report lines used in the total (${counted.length.toLocaleString()})`, linesTable(counted) || '<p class="small muted">None.</p>') +
    (other.length ? sec(`Other report lines naming this client (${other.length.toLocaleString()})`, linesTable(other, { max: 15 }), "Filed by the other side, or repeating a payment already counted. Listed for reference and not added to the total, so the same money is not counted twice.") : "") +
    noSpendStates(allSts), null);
}
async function openLobbyist(st, pk) {
  const regs = rowsOfLobbyist(st, pk), e = (AGG && AGG.l[st + "|" + pk]) || {};
  const name = regs.length ? topName(regs.reduce((m, r) => m.set(r.r[F.name], (m.get(r.r[F.name]) || 0) + 1), new Map())) : (e[st] && e[st][7]) || pk;
  const firms = [...new Map(regs.filter((r) => r.fk).map((r) => [r.fk, r.r[F.firm]])).entries()];
  const t = aggLob(st, pk), key = "l:" + st + "|" + pk;
  const others = []; indexes(); for (const [k, l] of LOBIDX) if (k.endsWith("|" + pk) && !k.startsWith(st + "|")) others.push([k, l[0].r[F.name], l.length]);
  const sub = `Lobbyist · ${st}${firms.length ? " · " + firms.map(([k, n]) => `<a data-pf="${esc(k)}">${esc(n)}</a>`).join(", ") : ""}`;
  const head = tiles([spendTile(t, "Reported on their reports"), ["Clients", new Set(regs.filter((r) => r.ck).map((r) => r.ck)).size, "registered in " + st], ["Registrations", regs.length, ""], ["First registered", regs.some((r) => r.r[F.reg]) ? fmtDate(regs.map((r) => r.r[F.reg]).filter(Boolean).sort()[0]) : "—", ""]]);
  const tail = (others.length ? sec("Same name in other states", `<p class="small">May or may not be the same person.</p><ul class="inline">${others.sort().map(([k, n, c]) => `<li><a data-pl="${esc(k)}">${esc(n)}</a> (${k.split("|")[0]}, ${c} registration${c === 1 ? "" : "s"})</li>`).join("")}</ul>`) : "") + (META.spending.states[st] ? "" : noSpendStates(new Set([st])));
  openDrawer(name, sub, head + sec("Clients", loading) + tail, { key, fn: () => openLobbyist(st, pk) });
  if (META.spending.states[st]) await loadSpending([st]);
  if (curKey() !== key) return;
  const b = basisOf(st);
  const mine = META.spending.states[st] ? spLinesFor(new Set([st]), (s) => s.r[SF.lk] && s.r[SF.lk].split("|").includes(pk)) : [];
  const use = b ? mine.filter((s) => sval(s, SF.side) === b.lobbyist) : [];
  const byc = new Map();
  for (const s of use) { const k = s.r[SF.ck] || "~" + (s.r[SF.client] || ""); let l = byc.get(k); if (!l) byc.set(k, (l = [])); l.push(s); }
  const clients = new Map();
  for (const r of regs) { const k = r.ck || "~"; let c = clients.get(k); if (!c) clients.set(k, (c = { ck: r.ck, name: r.r[F.client], reg: r.r[F.reg], end: r.r[F.term], status: val(r, F.status), n: 0 })); c.n++; if (r.r[F.reg] && (!c.reg || r.r[F.reg] < c.reg)) c.reg = r.r[F.reg]; }
  for (const [k, l] of byc) if (!clients.has(k)) clients.set(k, { ck: k.startsWith("~") ? "" : k, name: l[0].r[F.client], reg: "", end: "", status: "", n: 0, spOnly: true });
  const crow = [...clients.entries()].map(([k, c]) => {
    const tt = byc.has(k) ? sumLines(byc.get(k)) : EMPTY();
    return `<tr><td>${c.ck ? `<a data-pc="${esc(c.ck)}">${esc(c.name)}</a>` : clientCell(c.name)}${c.spOnly ? ' <span class="pill" title="Named on reports only">reports only</span>' : ""}</td><td class="d" data-v="${esc(c.reg)}">${c.reg ? fmtDate(c.reg) : dash}</td><td class="d" data-v="${esc(c.end)}">${c.end ? fmtDate(c.end) : dash}</td><td>${statusPill(c.status)}</td>${tt.n ? moneyCells(tt) : `<td colspan="3" class="muted small">${META.spending.states[st] ? "none reported" : "spending not available for " + st}</td>`}<td class="d small">${tt.n ? fmtRange(tt.from, tt.to) : ""}</td></tr>`;
  }).sort().join("");
  const firmNote = !use.length && firms.length && b ? `In ${st}, payments are reported by the firm rather than each lobbyist: see ${firms.map(([k, n]) => `<a data-pf="${esc(k)}">${esc(n)}</a>`).join(", ")}.` : "";
  const t2 = sumLines(use);
  const head2 = tiles([spendTile(t2, b && b.lobbyist === "C" ? "Reported paid to them by clients" : "Reported on their reports"), ["Clients", [...clients.values()].filter((c) => c.ck).length, "in " + st], ["Registrations", regs.length, ""], ["First registered", regs.some((r) => r.r[F.reg]) ? fmtDate(regs.map((r) => r.r[F.reg]).filter(Boolean).sort()[0]) : "—", ""]]);
  openDrawer(name, sub, head2 +
    sec("Clients and reported spending", `<table class="mini sortable"><thead><tr><th>Client</th><th>Registered</th><th>Ended</th><th>Status</th><th class="num">Comp.</th><th class="num">Exp.</th><th class="num">Total</th><th>Report periods</th></tr></thead><tbody>${crow}</tbody></table>`, (b ? `${basisText(st, "lobbyist")}. ` : "") + firmNote) +
    quarterTable(use) +
    (use.length ? sec(`Report lines (${use.length.toLocaleString()})`, linesTable(use, { noWho: true })) : "") +
    sec("Registrations", regTable(regs, ["firm", "client"])) + tail, null);
}
async function openFirm(fk) {
  const regs = rowsOfFirm(fk), by = (AGG && AGG.f[fk]) || {};
  const name = regs.length ? topName(regs.reduce((m, r) => m.set(r.r[F.firm], (m.get(r.r[F.firm]) || 0) + 1), new Map())) : Object.values(by).map((e) => e[7]).find(Boolean) || fk;
  const allSts = new Set([...regs.map((r) => r.s), ...Object.keys(by)]);
  const t = aggFor("f", fk, null), key = "f:" + fk;
  const lobs = new Map(regs.map((r) => [r.s + "|" + r.pk, r.r[F.name]]));
  const head = tiles([spendTile(t, "Reported lobbying income and spending"), ["States", allSts.size, stList(allSts, 10)], ["Clients", new Set(regs.filter((r) => r.ck).map((r) => r.ck)).size, ""], ["Lobbyists", lobs.size, ""], ["Registrations", regs.length, ""]]);
  const lobHtml = sec("Lobbyists", `<ul class="inline">${[...lobs.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<li><a data-pl="${esc(k)}">${esc(n)}</a> <span class="muted">${k.split("|")[0]}</span></li>`).join("")}</ul>`);
  openDrawer(name, `Firm · ${stList(allSts, 12)}`, head + sec("Clients", loading) + lobHtml, { key, fn: () => openFirm(fk) });
  const need = [...allSts].filter((s) => META.spending.states[s]);
  await loadSpending(need);
  if (curKey() !== key) return;
  const lines = spLinesFor(new Set(need), (s) => s.r[SF.fk] && s.r[SF.fk].split("|").includes(fk) && sval(s, SF.side) === basisOf(s.s).lobbyist && sval(s, SF.dup) !== "1");
  const byc = new Map();
  for (const s of lines) { const k = s.s + "|" + (s.r[SF.ck] || "~" + s.r[SF.client]); let l = byc.get(k); if (!l) byc.set(k, (l = [])); l.push(s); }
  const cl = new Map();
  for (const r of regs) { const k = r.s + "|" + (r.ck || "~"); let c = cl.get(k); if (!c) cl.set(k, (c = { st: r.s, ck: r.ck, name: r.r[F.client], lobs: new Set(), reg: r.r[F.reg] })); c.lobs.add(r.pk); if (r.r[F.reg] && (!c.reg || r.r[F.reg] < c.reg)) c.reg = r.r[F.reg]; }
  for (const [k, l] of byc) if (!cl.has(k)) cl.set(k, { st: l[0].s, ck: l[0].r[SF.ck], name: l[0].r[SF.client], lobs: new Set(), reg: "", spOnly: true });
  const rows = [...cl.entries()].map(([k, c]) => {
    const tt = byc.has(k) ? sumLines(byc.get(k)) : EMPTY();
    return `<tr><td>${c.ck ? `<a data-pc="${esc(c.ck)}">${esc(c.name)}</a>` : clientCell(c.name)}${c.spOnly ? ' <span class="pill">reports only</span>' : ""}</td><td class="st">${c.st}</td><td class="num">${c.lobs.size || ""}</td><td class="d" data-v="${esc(c.reg)}">${c.reg ? fmtDate(c.reg) : dash}</td>${tt.n ? moneyCells(tt) : `<td colspan="3" class="muted small">${META.spending.states[c.st] ? "none reported" : "spending not available for " + c.st}</td>`}<td class="d small">${tt.n ? fmtRange(tt.from, tt.to) : ""}</td></tr>`;
  }).join("");
  const notes = need.map((st) => `${st}: ${basisText(st, "lobbyist")}`).join(" · ");
  openDrawer(name, `Firm · ${stList(allSts, 12)}`, head +
    sec("Clients and reported payments", `<table class="mini sortable"><thead><tr><th>Client</th><th>State</th><th class="num">Lobbyists</th><th>Registered</th><th class="num">Comp.</th><th class="num">Exp.</th><th class="num">Total</th><th>Report periods</th></tr></thead><tbody>${rows}</tbody></table>`, notes) +
    quarterTable(lines) + lobHtml + (lines.length ? sec(`Report lines (${lines.length.toLocaleString()})`, linesTable(lines, { noWho: false })) : "") + noSpendStates(allSts), null);
}
function openRecord(row) {
  const v = (i) => val(row, i), r = row.r;
  const fact = (k, x) => `<div class="fact"><div class="fk">${k}</div><div class="fv">${x}</div></div>`;
  const html = `<div class="facts">${[
    fact("Lobbyist", `<a data-pl="${esc(row.s + "|" + row.pk)}">${esc(r[F.name])}</a>`),
    fact("Client", r[F.client] ? `<a data-pc="${esc(row.ck)}">${esc(r[F.client])}</a>` : '<span class="muted">not published</span>'),
    fact("Firm", r[F.firm] ? `<a data-pf="${esc(row.fk)}">${esc(r[F.firm])}</a>` : '<span class="muted">none listed</span>'),
    fact("State", row.s), fact("Registered", r[F.reg] ? fmtDate(r[F.reg]) : '<span class="muted">not published</span>'),
    fact("Terminated", r[F.term] ? fmtDate(r[F.term]) : '<span class="muted">none filed</span>'), fact("Status when collected", statusPill(v(F.status))),
    fact("Lobbyist type", esc(v(F.type)) || dash), fact("Branch", esc(v(F.branch)) || dash), fact("Registration period", esc(v(F.period)) || dash),
  ].join("")}</div>
  <section class="psec"><h3>Sources</h3><table class="mini src"><tbody>
    <tr><td>Lobbyist</td><td>${linkify(v(F.sName))}</td></tr>${r[F.firm] ? `<tr><td>Firm</td><td>${linkify(v(F.sFirm))}</td></tr>` : ""}${r[F.client] ? `<tr><td>Client</td><td>${linkify(v(F.sClient))}</td></tr>` : ""}${r[F.reg] ? `<tr><td>Registration date</td><td>${linkify(v(F.sReg))}</td></tr>` : ""}${r[F.term] ? `<tr><td>Termination date</td><td>${linkify(v(F.sTerm))}</td></tr>` : ""}
    <tr><td>Source file</td><td class="small">${esc(v(F.sFile))}</td></tr></tbody></table>
    <p class="small">Dates: ${esc(v(F.conf))}${v(F.notes) ? ` · Notes: ${esc(v(F.notes))}` : ""}<br>Record ID ${esc(r[F.rid])}${r[F.sid] ? ` · State ID ${esc(r[F.sid])}` : ""}</p></section>
  <div id="recspend"></div>`;
  const key = "r:" + r[F.rid];
  openDrawer(`${r[F.name]}${r[F.client] ? " for " + r[F.client] : ""}`, `Registration · ${row.s}`, html, { key, fn: () => openRecord(row) });
  recordSpending(row, key);
}
async function recordSpending(row, key) {
  const box = () => $("#recspend"), rid = row.r[F.rid];
  if (!META.spending.states[row.s]) { box().innerHTML = sec("Reported spending", `<p class="small">${esc(spendNote(row.s))}</p>`); return; }
  box().innerHTML = sec("Reported spending", loading);
  await loadSpending([row.s]);
  if (curKey() !== key) return;
  const list = SP.byRec.get(rid) || [];
  if (!list.length) { box().innerHTML = sec("Reported spending", `<p class="small">No ${row.s} report line could be matched to this registration by name. ${esc(spendNote(row.s))}</p>`); return; }
  const t = sumLines(list);
  box().innerHTML = sec(`Reported spending (${list.length} report line${list.length === 1 ? "" : "s"})`, tiles([spendTile(t, "On these reports")]) + linesTable(list, { max: 25 }), "Report lines matched to this registration by state, client and lobbyist name. Lines filed by both the client and the lobbyist can describe the same money; the client, lobbyist and firm profiles add up one side only.");
  wireDrawer();
}
function openSpLine(s) {
  const v = (i) => sval(s, i), r = s.r;
  const links = r[SF.links] ? r[SF.links].split(";") : [];
  const recs = links.map(recById).filter(Boolean);
  const fact = (k, x) => `<div class="fact"><div class="fk">${k}</div><div class="fv">${x}</div></div>`;
  const ck = r[SF.ck], fk = (r[SF.fk] || "").split("|")[0], lk = (r[SF.lk] || "").split("|")[0];
  const html = `<div class="facts">${[
    fact("Client", ck ? `<a data-pc="${esc(ck)}">${esc(r[SF.client])}</a>` : clientCell(r[SF.client])),
    fact("Lobbyist", r[SF.lob] ? (lk ? `<a data-pl="${esc(s.s + "|" + lk)}">${esc(r[SF.lob])}</a>` : esc(r[SF.lob])) : dash),
    fact("Firm", r[SF.firm] ? (fk ? `<a data-pf="${esc(fk)}">${esc(r[SF.firm])}</a>` : esc(r[SF.firm])) : dash),
    fact("State", s.s), fact("Period", `${fmtPeriod(r[SF.ps], r[SF.pe], v(SF.per))}${v(SF.per) && v(SF.per) !== fmtPeriod(r[SF.ps], r[SF.pe], "") ? `<br><span class="small">As filed: ${esc(v(SF.per))}</span>` : ""}${r[SF.ps] ? `<br><span class="small">${fmtDate(r[SF.ps])} – ${fmtDate(r[SF.pe])}</span>` : ""}`),
    fact("Compensation", amt(r[SF.comp])), fact("Expenditures", amt(r[SF.exp])), fact("Total", amt(r[SF.tot]) !== dash ? amt(r[SF.tot]) : lineTotal(s) != null ? money(lineTotal(s)) : dash),
  ].join("")}</div>
  <section class="psec"><h3>As filed</h3><blockquote class="asfiled">${esc(r[SF.asf]) || '<span class="muted">—</span>'}</blockquote>
  <p class="small">${esc(v(SF.rep))}, filed by ${esc(r[SF.filer])} (${esc(v(SF.role).toLowerCase())}). ${srcLink(v(SF.src), "Open the report")}<br>${esc(v(SF.sfile))}${v(SF.notes) ? `<br>Notes: ${esc(v(SF.notes))}` : ""}${v(SF.dup) === "1" ? "<br>The same payment is also reported by a colleague at the same firm; it is counted once in client and firm totals." : ""}<br>Spending ID ${esc(r[SF.id])}</p></section>
  ${sec("Registrations this line belongs to", recs.length ? `<ul class="inline">${recs.slice(0, 40).map((x) => `<li><a data-rec="${esc(x.r[F.rid])}">${esc(x.r[F.name])}${x.r[F.client] ? " for " + esc(x.r[F.client]) : ""}</a></li>`).join("")}${recs.length > 40 ? `<li class="muted">and ${recs.length - 40} more</li>` : ""}</ul>` : '<p class="small muted">None matched by name.</p>')}`;
  openDrawer(`${r[SF.client] && !isPlaceholder(r[SF.client]) ? r[SF.client] : r[SF.filer]} — ${fmtPeriod(r[SF.ps], r[SF.pe], v(SF.per)).replace(/&[^;]+;/g, "")}`, `Spending report line · ${s.s}`, html, { key: "s:" + r[SF.id], fn: () => openSpLine(s) });
}

/* ---------- states, selects, coverage ---------- */
function buildStatePicker() {
  const box = $("#stlist");
  const has = META.states;
  box.innerHTML = `<div class="acts"><button type="button" class="ghost" data-a="all">All</button><button type="button" class="ghost" data-a="none">None</button></div>` +
    META.coverage.map((c) => `<label class="${has[c.code] ? "" : "nodata"}" title="${esc(has[c.code] ? c.name : c.name + " — not yet collected")}"><input type="checkbox" value="${c.code}" ${has[c.code] ? "" : "disabled"}> ${c.code} ${esc(c.name)}</label>`).join("");
  box.querySelectorAll("input").forEach((i) => (i.onchange = () => { i.checked ? ui.states.add(i.value) : ui.states.delete(i.value); syncStateButton(); ui.page = 1; ui.gpage = 1; scheduleRun(); }));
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
  const st = new Set(), ty = new Set(), seen = new Set();
  for (const row of ROWS) { if (seen.has(row.d)) continue; seen.add(row.d); row.d[F.status].forEach((x) => x && st.add(x)); row.d[F.type].forEach((x) => x && ty.add(x)); }
  const fill = (el, set) => { const cur = el.value; el.innerHTML = '<option value="">Any</option>' + [...set].sort().map((x) => `<option>${esc(x)}</option>`).join(""); el.value = cur; };
  fill($("#status"), st); fill($("#ltype"), ty);
  readHash(true);
}
function cadOf(st) { const c = META.coverage.find((x) => x.code === st); return (c && c.spend_cadence) || (basisOf(st) && basisOf(st).cadence) || ""; }
function spendNote(st) { const c = META.coverage.find((x) => x.code === st); return c ? c.spend_note || "" : ""; }
function renderCoverage() {
  const has = META.states, sp = META.spending.states;
  const nOk = META.coverage.filter((c) => c.status === "complete" && has[c.code]).length;
  const nPart = META.coverage.filter((c) => c.status === "partial" && has[c.code]).length;
  $("#covsum").innerHTML = `Registrations: <b>${nOk}</b> states complete, <b>${nPart}</b> partial (gap stated), <b>${50 - nOk - nPart}</b> not yet collected. Spending reports from <b>${Object.keys(sp).length}</b> states. Click a heading to sort.`;
  const rows = META.coverage.map((c) => {
    const s = has[c.code], p = sp[c.code], b = basisOf(c.code);
    return { c, name: c.name, status: !s ? 0 : c.status === "partial" ? 1 : 2, rows: s ? s.rows : -1, lobbyists: s ? s.lobbyists : -1, clients: s ? s.clients : -1, sp: p ? p.rows : -1, sptot: b && b.numeric ? b.total : p ? -0.5 : -1, cad: b ? c.spend_cadence || b.cadence : "~" };
  });
  const [k, desc] = ui.csort, dir = desc ? -1 : 1;
  rows.sort((a, b) => (a[k] < b[k] ? -dir : a[k] > b[k] ? dir : a.name < b.name ? -1 : 1));
  document.querySelectorAll("#covtbl th").forEach((th) => { th.classList.toggle("sorted", th.dataset.k === k); th.classList.toggle("desc", th.dataset.k === k && desc); });
  $("#covtbl tbody").innerHTML = rows.map(({ c }) => {
    const s = has[c.code], p = sp[c.code], b = basisOf(c.code);
    const lab = !s ? '<span class="pill">Not yet collected</span>' : c.status === "partial" ? '<span class="pill warn">Partial</span>' : '<span class="pill ok">Complete</span>';
    const tot = b && b.numeric ? `<b>${money(b.total)}</b><br><span class="small">${fmtRange(p.from, p.to)}</span>` : p ? `<span class="muted small" title="No exact dollar amount: filed as a range or a rate, only in a scanned report, or not stated. See each report line.">no exact amounts</span>` : "";
    return `<tr><td><b>${c.code}</b> ${esc(c.name)}</td><td>${lab}</td><td class="num">${s ? s.rows.toLocaleString() : ""}</td><td class="num">${s ? s.lobbyists.toLocaleString() : ""}</td><td class="num">${s ? s.clients.toLocaleString() : ""}</td><td class="num">${p ? `<a data-spst="${c.code}">${p.rows.toLocaleString()}</a>` : ""}</td><td class="num">${tot}</td><td class="small">${b ? esc(c.spend_cadence || b.cadence) : ""}</td><td class="small">${s ? `<b>Registrations:</b> ${esc(c.source)}. ` : "<b>Not yet collected:</b> "}${esc(c.note)}${p || c.spend_note ? `<br><b>Spending:</b> ${p ? esc(c.spend_source) + ". " : ""}${esc(c.spend_note || "")}${b ? ` Totals use ${esc(basisText(c.code, "client").toLowerCase())}.` : ""}` : ""}</td></tr>`;
  }).join("");
}

/* ---------- spending tab ---------- */
let RIDX = null;
function recById(id) { if (!RIDX || RIDX.size !== ROWS.length) { RIDX = new Map(); for (const x of ROWS) RIDX.set(x.r[F.rid], x); } return RIDX.get(id); }
function loadSpending(states) {
  const want = (states || Object.keys(META.spending.states)).filter((c) => META.spending.states[c] && !SP.loaded.has(c));
  want.sort((x, y) => META.spending.states[x].bytes - META.spending.states[y].bytes);
  return Promise.all(want.map((c) => {
    if (!SP.pending.has(c)) SP.pending.set(c, (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try { addSpShard(await (await fetch(`data/sp/${c}.json`)).json()); break; }
        catch (e) { if (attempt === 2) console.error("spending failed", c, e); }
      }
      SP.loaded.add(c);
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
    s.hn = " " + norm(r[SF.lob]) + " "; s.hc = " " + norm(r[SF.client]) + " "; s.hf = " " + norm(r[SF.firm]) + " "; s.hx = " " + norm(r[SF.filer]) + " ";
    SP.rows.push(s); SPIDX.set(r[SF.id], s);
    if (r[SF.links]) for (const id of r[SF.links].split(";")) { let l = SP.byRec.get(id); if (!l) SP.byRec.set(id, (l = [])); l.push(s); }
  }
}
function spMatcher(f) {
  if (!f.q) return null;
  if (f.field === "id") { const q = f.q.toLowerCase(); return (s) => String(s.r[SF.id]).toLowerCase().includes(q) || String(s.r[SF.links]).toLowerCase().includes(q); }
  const m = textMatcher(f); if (!m) return null;
  const hay = f.field === "name" ? (s) => s.hn : f.field === "client" ? (s) => s.hc : f.field === "firm" ? (s) => s.hf : (s) => s.hn + s.hc + s.hf + s.hx;
  return (s) => m(hay(s));
}
const counts = (s) => { const b = basisOf(s.s); return !!b && sval(s, SF.side) === b.client && sval(s, SF.dup) !== "1"; };
let SPGROUPS = [];
function runSpending() {
  const f = readForm(), m = spMatcher(f);
  const sts = f.states.length ? new Set(f.states) : null;
  const out = [];
  for (const s of SP.rows) {
    if (sts && !sts.has(s.s)) continue;
    if (f.spfrom && s.r[SF.pe] && s.r[SF.pe] < f.spfrom) continue;
    if (f.spto && s.r[SF.ps] && s.r[SF.ps] > f.spto) continue;
    if (f.spamt) {
      const c = nnum(s.r[SF.comp]), e = nnum(s.r[SF.exp]), t = lineTotal(s);
      if (f.spamt === "num" && t == null) continue;
      if (f.spamt === "comp" && c == null) continue;
      if (f.spamt === "exp" && e == null) continue;
      if (f.spamt === "text" && t != null) continue;
      if (f.spamt === "pos" && !(t > 0)) continue;
    }
    if (f.per && !periodSlots(s.r[SF.ps], s.r[SF.pe]).includes(+f.per)) continue;
    if (m && !m(s)) continue;
    out.push(s);
  }
  SP.res = out;
  const k = ui.spsort, dir = ui.spdesc ? -1 : 1;
  if (k && !f.spgrp) {
    const key = { ps: (s) => s.r[SF.ps] || "", st: (s) => s.s, lob: (s) => (s.r[SF.lob] || "").toLowerCase(), firm: (s) => s.r[SF.firm].toLowerCase(), client: (s) => s.r[SF.client].toLowerCase(), comp: (s) => nnum(s.r[SF.comp]) ?? -1, exp: (s) => nnum(s.r[SF.exp]) ?? -1, tot: (s) => lineTotal(s) ?? -1 }[k];
    if (key) out.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
  }
  renderSpending(f);
}
function renderSpending(f) {
  const total = Object.keys(META.spending.states).length;
  const scope = SP.loaded.size < total ? ` (loading: ${SP.loaded.size} of ${total} states ready)` : "";
  const res = SP.res, cnt = res.filter(counts), t = sumLines(cnt), skipped = res.length - cnt.length;
  $("#spcount").textContent = `${res.length.toLocaleString()} report line${res.length === 1 ? "" : "s"}${scope}`;
  const perTxt = f.per ? `<span class="small" style="flex-basis:100%"><b>${PERLONG[+f.per]}:</b> report lines whose whole period falls inside it. States whose reports cover longer or different periods are not included (see the Coverage tab).</span>` : "";
  const figs = t.n - t.text > 0 ? `<span>Compensation <b>${t.hc ? money(t.comp) : "—"}</b></span><span>Expenditures <b>${t.he || !t.hc ? money(t.exp) : "—"}</b></span><span>Total <b>${money(t.tot)}</b></span>` : `<span><b class="muted">No exact amounts in these report lines</b></span>`;
  $("#sptotals").innerHTML = perTxt + figs + `${res.length ? (() => { const all = sumLines(res); return `<span class="small">Report periods ${fmtRange(all.from, all.to)} · ${all.states.size} state${all.states.size === 1 ? "" : "s"}</span>`; })() : ""}<span class="small">${skipped ? `${skipped.toLocaleString()} line${skipped === 1 ? " is" : "s are"} listed but not added: filed by the other side in states where both clients and lobbyists report, or repeating a payment already counted. ` : ""}${t.text ? `${t.text.toLocaleString()} line${t.text === 1 ? " has" : "s have"} no exact amount (filed as a range or rate, only in a scanned report, or not stated) and ${t.text === 1 ? "is" : "are"} not added. ` : ""}<a data-about="1">How totals are added up</a></span>`;
  $("#sptotals [data-about]").onclick = () => setView("about");
  if (f.spgrp) return renderSpGroups(f);
  const th = (k, lab, cls) => `<th data-k="${k}" class="${cls || ""}${ui.spsort === k ? " sorted" + (ui.spdesc ? " desc" : "") : ""}">${lab}</th>`;
  $("#sptbl thead").innerHTML = `<tr>${th("ps", "Period")}${th("st", "State")}${th("client", "Client")}${th("lob", "Lobbyist")}${th("firm", "Firm")}${th("comp", "Compensation", "num")}${th("exp", "Expenditures", "num")}${th("tot", "Total", "num")}</tr>`;
  const pages = Math.max(1, Math.ceil(res.length / PAGE)); ui.sppage = Math.min(ui.sppage, pages);
  const start = (ui.sppage - 1) * PAGE;
  $("#sptbl tbody").innerHTML = res.slice(start, start + PAGE).map((s, i) => {
    const r = s.r, tot = lineTotal(s), c = counts(s);
    return `<tr data-i="${start + i}" class="${c ? "" : "nc"}" title="${c ? "" : "Listed but not added to totals"}"><td class="d">${perCell(s)}</td><td class="st">${s.s}</td><td>${clientCell(r[SF.client])}</td><td>${r[SF.lob] ? esc(r[SF.lob]) : dash}</td><td>${r[SF.firm] ? esc(r[SF.firm]) : dash}</td><td class="num">${amt(r[SF.comp])}</td><td class="num">${amt(r[SF.exp])}</td><td class="num">${tot == null ? noAmt(s) : money(tot)}</td></tr>`;
  }).join("") || `<tr><td colspan="8" class="muted">${SP.loaded.size ? "No spending reports match. Clear some filters, or check the Coverage tab for which states publish spending." : "Loading spending reports…"}</td></tr>`;
  pager($("#sppager"), ui.sppage, pages, (p) => { ui.sppage = p; renderSpending(readForm()); writeHash(); window.scrollTo(0, $("#view-spending").offsetTop - 10); });
}
function renderSpGroups(f) {
  const g = new Map(), how = f.spgrp;
  const QLAB = ["Q1 2026 (Jan–Mar)", "Q2 2026 (Apr–Jun)", "Q3 2026 (Jul–Sep)", "Q4 2026 (Oct–Dec)", "Reports for Jan–Jun 2026", "Reports for Jul–Dec 2026", "Reports for other periods"];
  for (const s of SP.res) {
    const b = basisOf(s.s); if (!b) continue;
    let keys = [];
    if (how === "client") { if (s.r[SF.ck] && sval(s, SF.side) === b.client && sval(s, SF.dup) !== "1") keys = [["c", s.r[SF.ck], s.r[SF.client]]]; }
    else if (how === "lob") { if (sval(s, SF.side) === b.lobbyist) { const n = (s.r[SF.lob] || s.r[SF.filer]).split(";"); keys = s.r[SF.lk].split("|").filter(Boolean).map((k, i) => ["l", s.s + "|" + k, (n[i] || n[0]).trim()]); } }
    else if (how === "firm") { if (sval(s, SF.side) === b.lobbyist && sval(s, SF.dup) !== "1") { const n = s.r[SF.firm].split(";"); keys = s.r[SF.fk].split("|").filter(Boolean).map((k, i) => ["f", k, (n[i] || n[0]).trim()]); } }
    else if (how === "quarter") { if (counts(s)) { const sl = periodSlots(s.r[SF.ps], s.r[SF.pe]); const i = sl.find((k) => k <= 4) ? sl.find((k) => k <= 4) - 1 : sl.includes(5) ? 4 : sl.includes(6) ? 5 : 6; keys = [["q", String(i), QLAB[i]]]; } }
    else if (counts(s)) keys = [["s", s.s, s.s]];
    for (const [kind, k, nm] of keys) { let e = g.get(k); if (!e) g.set(k, (e = { kind, key: k, names: new Map(), rows: [] })); e.names.set(nm, (e.names.get(nm) || 0) + 1); e.rows.push(s); }
  }
  SPGROUPS = [...g.values()].map((e) => Object.assign(e, { lab: topName(e.names) }, sumLines(e.rows)));
  const qkeys = { q1: 0, q2: 1, q3: 2, q4: 3 };
  const k = how === "quarter" && !ui.spsort ? "key" : ui.spsort && ["comp", "exp", "tot", "n", "lab", "st", "q1", "q2", "q3", "q4", "key"].includes(ui.spsort) ? ui.spsort : "tot", dir = k === "key" ? 1 : ui.spdesc ? -1 : 1;
  const key = { comp: (e) => e.comp, exp: (e) => e.exp, tot: (e) => e.tot, n: (e) => e.n, lab: (e) => String(e.lab).toLowerCase(), st: (e) => e.states.size, key: (e) => e.key }[k] || ((e) => (e.q[2 * qkeys[k] + 1] ? e.q[2 * qkeys[k]] : -1));
  SPGROUPS.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -dir : x > y ? dir : 0; });
  const th = (kk, lab, cls) => `<th data-k="${kk}" class="${cls || ""}${k === kk ? " sorted" + (ui.spdesc ? " desc" : "") : ""}">${lab}</th>`;
  const name = { client: "Client", lob: "Lobbyist", firm: "Firm", state: "State", quarter: "Report period" }[how];
  const showQ = how !== "quarter";
  $("#sptbl thead").innerHTML = `<tr>${th("lab", name)}${th("st", how === "state" ? "" : "States", "num")}${th("n", "Report lines", "num")}${th("comp", "Compensation", "num")}${th("exp", "Expenditures", "num")}${th("tot", "Total", "num")}${showQ ? ["q1", "q2", "q3", "q4"].map((q) => th(q, q.toUpperCase(), "num q")).join("") : ""}<th>Report periods</th></tr>`;
  const pages = Math.max(1, Math.ceil(SPGROUPS.length / PAGE)); ui.sppage = Math.min(ui.sppage, pages);
  const start = (ui.sppage - 1) * PAGE;
  const plural = { client: "clients", lob: "lobbyists", firm: "firms", state: "states", quarter: "report periods" }[how];
  $("#spcount").textContent = `${SPGROUPS.length.toLocaleString()} ${SPGROUPS.length === 1 ? name.toLowerCase() : plural} from ${SP.res.length.toLocaleString()} report lines` + (SP.loaded.size < Object.keys(META.spending.states).length ? " (still loading)" : "");
  $("#sptbl tbody").innerHTML = SPGROUPS.slice(start, start + PAGE).map((e, i) => `<tr data-i="${start + i}" data-g="1"><td><a class="ename">${esc(e.lab)}</a></td><td class="num">${how === "state" ? "" : `<span title="${esc([...e.states].sort().join(", "))}">${e.states.size}</span>`}</td><td class="num">${e.n.toLocaleString()}</td><td class="num">${e.hc ? money(e.comp) : dash}</td><td class="num">${e.he || !e.hc ? money(e.exp) : dash}</td><td class="num"><b>${e.n - e.text > 0 ? money(e.tot) : NOAMT}</b></td>${showQ ? [0, 1, 2, 3].map((q) => `<td class="num q">${e.q[2 * q + 1] ? money(e.q[2 * q]) : ""}</td>`).join("") : ""}<td class="d small">${how === "quarter" && e.key === "6" ? esc(stList(e.states, 12)) : fmtRange(e.from, e.to)}</td></tr>`).join("") || `<tr><td colspan="11" class="muted">Nothing to add up.</td></tr>`;
  pager($("#sppager"), ui.sppage, pages, (p) => { ui.sppage = p; renderSpGroups(readForm()); writeHash(); });
}
function openGroup(i) {
  const e = SPGROUPS[i]; if (!e) return;
  if (e.kind === "c") openClient(e.key);
  else if (e.kind === "l") { const [st, pk] = e.key.split("|"); openLobbyist(st, pk); }
  else if (e.kind === "f") openFirm(e.key);
  else if (e.kind === "q") { if (+e.key <= 5) $("#per").value = String(+e.key + 1); $("#spgrp").value = "state"; ui.sppage = 1; run(); }
  else { ui.states = new Set([e.key]); syncStateButton(); $("#spgrp").value = "client"; ui.sppage = 1; run(); }
}

/* ---------- URL state ---------- */
function writeHash() {
  const f = readForm(), p = new URLSearchParams();
  if (f.q) p.set("q", f.q); if (f.field !== "all") p.set("in", f.field); if (f.match !== "words") p.set("m", f.match);
  if (f.states.length) p.set("st", f.states.sort().join(","));
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) if (f[k]) p.set(k, f[k]);
  if (f.hasfirm) p.set("firm", "1"); if (ui.view !== "clients") p.set("v", ui.view);
  for (const k of ["spfrom", "spto", "spamt", "spgrp", "per"]) if (f[k]) p.set(k, f[k]);
  if (ui.view === "spending" && ui.sppage > 1) p.set("sp", ui.sppage); if (ui.spsort) p.set("ss", (ui.spdesc ? "-" : "") + ui.spsort);
  if (ui.page > 1) p.set("p", ui.page); if (ui.sort !== null) p.set("sort", (ui.desc ? "-" : "") + ui.sort);
  if (["clients", "lobbyists", "firms"].includes(ui.view)) { const [k, d] = ui.esort[ui.view]; if (k !== "sp" || !d) p.set("es", (d ? "-" : "") + k); if (ui.gpage > 1) p.set("gp", ui.gpage); }
  history.replaceState(null, "", "#" + p.toString());
}
function readHash(silent) {
  const p = new URLSearchParams(location.hash.slice(1));
  $("#q").value = p.get("q") || ""; $("#field").value = p.get("in") || "all"; $("#match").value = p.get("m") || "words";
  ui.states = new Set((p.get("st") || "").split(",").filter(Boolean)); syncStateButton();
  for (const k of ["status", "ltype", "rfrom", "rto", "acton"]) $("#" + k).value = p.get(k) || "";
  $("#hasfirm").checked = p.get("firm") === "1";
  for (const k of ["spfrom", "spto", "spamt", "spgrp", "per"]) $("#" + k).value = p.get(k) || "";
  ui.sppage = +(p.get("sp") || 1); const ss = p.get("ss"); ui.spsort = ss ? ss.replace("-", "") : null; ui.spdesc = !ss || ss.startsWith("-");
  ui.page = +(p.get("p") || 1); ui.gpage = +(p.get("gp") || 1);
  const s = p.get("sort"); ui.sort = s ? s.replace("-", "") : null; ui.desc = !!s && s.startsWith("-");
  const v = p.get("v") || "clients";
  const es = p.get("es"); if (es && ui.esort[v]) ui.esort[v] = [es.replace("-", ""), es.startsWith("-")];
  setView(v, true);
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
  document.querySelectorAll(".spper").forEach((e) => (e.hidden = v === "records"));
  if (v === "spending") loadSpending();
  if (v === "coverage") renderCoverage();
  if (!quiet) { ui.gpage = 1; if (v === "spending") run(); else { run(); } writeHash(); window.scrollTo(0, 0); }
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$("#q").addEventListener("input", () => { ui.page = 1; ui.gpage = 1; ui.sppage = 1; scheduleRun(); });
["#field", "#match", "#status", "#ltype", "#rfrom", "#rto", "#acton", "#hasfirm", "#spfrom", "#spto", "#spamt", "#spgrp", "#per"].forEach((s) => $(s).addEventListener("change", () => { ui.page = 1; ui.gpage = 1; ui.sppage = 1; scheduleRun(); }));
$("#reset").onclick = () => { location.hash = ui.view === "clients" ? "" : "v=" + ui.view; ui.sort = null; readHash(); };
$("#copylink").onclick = async () => { writeHash(); try { await navigator.clipboard.writeText(location.href); $("#copylink").textContent = "Link copied"; } catch { prompt("Copy this link:", location.href); } setTimeout(() => ($("#copylink").textContent = "Copy link to this view"), 2000); };
$("#tbl thead").onclick = (e) => { const th = e.target.closest("th"); if (!th) return; const k = th.dataset.k; if (String(ui.sort) === k) ui.desc = !ui.desc; else { ui.sort = k; ui.desc = false; } sortRes(); ui.page = 1; renderRecords(); writeHash(); };
$("#tbl tbody").onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) { HIST.length = 0; openRecord(RES[+tr.dataset.i]); } };
for (const v of ["clients", "lobbyists", "firms"]) {
  const sec = $(`#view-${v}`);
  sec.querySelector("thead").onclick = (e) => { const th = e.target.closest("th[data-k]"); if (!th) return; const k = th.dataset.k; const [ck, cd] = ui.esort[v]; ui.esort[v] = [k, ck === k ? !cd : ["sp", "spn", "states", "lobs", "firms", "clients", "n", "q1", "q2", "q3", "q4"].includes(k)]; ui.gpage = 1; renderEntities(v); writeHash(); };
  sec.querySelector("tbody").onclick = (e) => {
    const tr = e.target.closest("tr[data-i]"); if (!tr) return; const en = ENT[+tr.dataset.i]; if (!en) return; HIST.length = 0;
    if (v === "clients") openClient(en.key); else if (v === "firms") openFirm(en.key); else { const [st, pk] = en.key.split("|"); openLobbyist(st, pk); }
  };
}
$("#sptbl thead").onclick = (e) => { const th = e.target.closest("th[data-k]"); if (!th) return; const k = th.dataset.k; if (ui.spsort === k) ui.spdesc = !ui.spdesc; else { ui.spsort = k; ui.spdesc = ["comp", "exp", "tot", "n", "st"].includes(k); } ui.sppage = 1; runSpending(); writeHash(); };
$("#sptbl tbody").onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (!tr) return; HIST.length = 0; if (tr.dataset.g !== undefined) openGroup(+tr.dataset.i); else openSpLine(SP.res[+tr.dataset.i]); };
$("#covtbl thead").onclick = (e) => { const th = e.target.closest("th[data-k]"); if (!th) return; const k = th.dataset.k; ui.csort = [k, ui.csort[0] === k ? !ui.csort[1] : k !== "name"]; renderCoverage(); };
$("#covtbl").onclick = (e) => { const x = e.target.closest("a[data-spst]"); if (!x) return; $("#q").value = ""; ui.states = new Set([x.dataset.spst]); syncStateButton(); $("#spgrp").value = ""; ui.sppage = 1; setView("spending"); };
$("#dclose").onclick = closeDrawer;
$("#dback").onclick = () => { if (HIST.length < 2) return; HIST.pop(); const s = HIST.pop(); s.fn(); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
load().catch((e) => { $("#loadtext").textContent = "Could not load data: " + e.message; console.error(e); });
