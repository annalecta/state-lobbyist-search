"""Build the static search site from the master CSV.

Usage: python3 build_site.py MASTER_CSV COVERAGE_JSON SITE_DIR [SPENDING_CSV]

Writes, under SITE_DIR:
  data/meta.json        build date, totals, per-state counts, 50-state coverage table
  data/s/XX.json        one compact shard per state (dictionary-encoded columns)
  data/manifest.json    record IDs per state (sha256), used by the completeness check
  data/sp/XX.json       spending shard per state (when SPENDING_CSV is given)
  data/agg.json         spending totals per client, lobbyist and firm (one reporting side per state, no double counting)
Every row of the master CSV must land in exactly one shard; the script stops if not.
"""
import csv, json, sys, os, hashlib, collections, datetime, io

MASTER, COVERAGE, SITE = sys.argv[1:4]
SPEND = sys.argv[4] if len(sys.argv) > 4 else None
csv.field_size_limit(10**9)

# Column order inside each shard row. "d" = dictionary-encoded within the shard.
FIELDS = [
    ("Lobbyist name", ""), ("Firm name", ""), ("Client / organization", ""),
    ("Registration date", ""), ("Termination date (filed)", ""),
    ("Lobbyist type", "d"), ("Branch", "d"), ("Registration period", "d"),
    ("Period end (statutory)", "d"), ("Status at capture", "d"),
    ("Lobbyist state ID", ""), ("Record ID", ""), ("Date confidence", "d"),
    ("Notes", "d"),
    ("Source – lobbyist name", "d"), ("Source – firm", "d"), ("Source – client", "d"),
    ("Source – registration date", "d"), ("Source – termination date", "d"),
    ("Source file and retrieved on", "d"), ("QA status", "d"),
]

rows_by_state = collections.defaultdict(list)
with open(MASTER, newline="", encoding="utf-8") as f:
    rd = csv.DictReader(f)
    header = rd.fieldnames
    for r in rd:
        rows_by_state[r["State"]].append(r)
total_in = sum(len(v) for v in rows_by_state.values())

os.makedirs(f"{SITE}/data/s", exist_ok=True)
import shutil
for dd in ("csv", "spcsv", "download"): shutil.rmtree(f"{SITE}/data/{dd}", ignore_errors=True)
coverage = json.load(open(COVERAGE))
meta = {"built": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), "window": ["2026-01-01", "2026-12-10"],
        "fields": [k for k, _ in FIELDS], "states": {}, "coverage": coverage, "total": 0}
manifest = {}
total_out = 0
for st in sorted(rows_by_state):
    rows = rows_by_state[st]
    dicts = {i: {} for i, (_, kind) in enumerate(FIELDS) if kind == "d"}
    out = []
    for r in rows:
        rec = []
        for i, (k, kind) in enumerate(FIELDS):
            v = r.get(k, "") or ""
            if kind == "d":
                d = dicts[i]
                if v not in d: d[v] = len(d)
                rec.append(d[v])
            else:
                rec.append(v)
        out.append(rec)
    shard = {"state": st, "dict": {str(i): list(d) for i, d in dicts.items()}, "rows": out}
    path = f"{SITE}/data/s/{st}.json"
    with open(path, "w", encoding="utf-8") as f:
        json.dump(shard, f, ensure_ascii=False, separators=(",", ":"))
    # read the shard back and decode it, to prove nothing was lost
    back = json.load(open(path, encoding="utf-8"))
    dec = []
    for rec in back["rows"]:
        dec.append({k: (back["dict"][str(i)][rec[i]] if kind == "d" else rec[i]) for i, (k, kind) in enumerate(FIELDS)})
    for a, b in zip(rows, dec):
        for k, _ in FIELDS:
            if (a.get(k) or "") != b[k]:
                sys.exit(f"MISMATCH {st} {a['Record ID']} field {k}")
    assert len(dec) == len(rows)
    ids = sorted(r["Record ID"] for r in rows)
    assert len(set(ids)) == len(ids), f"duplicate record IDs in {st}"
    manifest[st] = {"rows": len(ids), "ids_sha256": hashlib.sha256("\n".join(ids).encode()).hexdigest()}
    meta["states"][st] = {
        "rows": len(rows),
        "lobbyists": len({r["Lobbyist name (normalized)"] or r["Lobbyist name"] for r in rows}),
        "clients": len({r["Client (normalized)"] for r in rows if r["Client (normalized)"]}),
        "firms": len({r["Firm name"].strip().upper() for r in rows if r["Firm name"].strip()}),
        "bytes": os.path.getsize(path),
    }
    total_out += len(dec)
meta["total"] = total_out
assert total_out == total_in, (total_out, total_in)

# ---------- spending ----------
# Extra computed fields (after the CSV fields) give the browser the same entity keys used for data/agg.json:
#   _side  C = filed by the client / principal / employer, L = filed by the lobbyist or firm
#   _ck    client key, _lk lobbyist keys ("|"-separated), _fk firm keys ("|"-separated)
#   _nx    for a line with no exact dollar amount, what was filed instead: a range, a rate, a scanned report, or nothing
#   _dup   "1" when the line repeats a payment already filed by a colleague at the same firm (same report, client,
#          period, amounts and wording): counted once in client and firm totals, still counted for each lobbyist
SFIELDS = [
    ("Period start", ""), ("Period end", ""), ("Period", "d"), ("Report", "d"), ("Filer role", "d"), ("Filer", ""),
    ("Lobbyist name", ""), ("Firm name", ""), ("Client / principal", ""), ("Compensation", ""), ("Expenditures", ""),
    ("Total", ""), ("Amounts as filed", ""), ("Source – report", "d"), ("Source file and retrieved on", "d"),
    ("Notes", "d"), ("Spending ID", ""), ("Linked record IDs", ""),
    ("_side", "d"), ("_ck", ""), ("_lk", ""), ("_fk", ""), ("_dup", "d"), ("_nx", "d"),
]
import re, unicodedata
def jnorm(x):  # same as norm() in app.js
    x = unicodedata.normalize("NFD", x or ""); x = "".join(c for c in x if not unicodedata.combining(c)).lower().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", x).strip()
ESUF = {"the", "inc", "incorporated", "llc", "corp", "corporation", "co", "company", "ltd", "limited", "lp", "llp", "pllc", "pc", "plc"}
PSUF = {"jr", "sr", "ii", "iii", "iv", "mr", "mrs", "ms", "dr", "esq", "hon", "the"}
AFF = re.compile(r" (and )?(its )?(affiliates|subsidiaries|affiliated companies|affiliated entities)$")
def ek(x):  # organization key: ekOf() in app.js
    n = AFF.sub("", AFF.sub("", jnorm(x)))
    return " ".join(t for t in n.split() if t not in ESUF)
def pk(x):  # person key: pkey() in app.js
    return " ".join(sorted({t for t in jnorm(x).split() if len(t) > 1 and t not in PSUF}))
CSIDE = {"Lobbyist employer", "Person spending $5,000 or more", "Client", "Employer", "Principal", "Client/employer", "Entity (client)", "Principal (client)"}
def realclient(c):
    return bool(c) and not (c.startswith("(") and c.endswith(")") and c[1:].split()[0].lower() in ("not", "no", "lobbyist's"))
UNIT = {"annual": "year", "annually": "year", "yearly": "year", "hourly": "hour", "monthly": "month", "weekly": "week", "daily": "day", "per diem": "day"}
def short(v):
    v = float(v.replace(",", "").rstrip(".")); return f"${v:,.0f}" if v == int(v) else f"${v:,.2f}"
def noamount(r):
    """label for a line without an exact dollar amount, from the wording as filed"""
    a = r["Amounts as filed"]; st = r["State"]
    m = re.search(r"from this principal: \$([\d,.]+)\s*-\s*\$([\d,.]+)", a)  # Florida
    if m: return f"{short(m.group(1))}–{short(m.group(2))} range"
    m = re.search(r"LOBBCOMP\d+: (less than|more than|over)? ?\$([\d,.]+)(?:\s*[–-]\s*\$([\d,.]+))?", a)  # Texas
    if m:
        if m.group(3): return f"{short(m.group(2))}–{short(m.group(3))} range"
        return f"{'Under' if m.group(1) == 'less than' else 'Over'} {short(m.group(2))} range"
    if re.search(r"pro[- ]?bono", a, re.I): return "Pro bono"
    if re.match(r"None \$0\.00", a): return "None"
    m = re.match(r"Compensation rate \$([\d,.]+) N/A", a)  # Rhode Island, no unit given
    if m: return f"{short(m.group(1))} rate, period not stated"
    m = re.search(r"\$([\d,.]+)\s*(annually|annual|yearly|hourly|monthly|weekly|daily|per diem)|(annual|hourly|monthly|weekly|daily) (?:wage|fee|rate|salary|retainer)? ?\$([\d,.]+)", a, re.I)
    if m:
        amt, unit = (m.group(1), m.group(2)) if m.group(1) else (m.group(4), m.group(3))
        return f"{short(amt)}/{UNIT[unit.lower()]} rate"
    if "scanned report" in a: return "In scanned report"
    if re.search(r"\$[\d,]+", a) and st in ("AK", "RI"): return "Terms only"
    return "Not stated"
def write_shards(rows_by, fields, sub):
    shutil.rmtree(f"{SITE}/data/{sub}", ignore_errors=True); os.makedirs(f"{SITE}/data/{sub}")
    out_meta = {}
    for st in sorted(rows_by):
        rows = rows_by[st]
        dicts = {i: {} for i, (_, kind) in enumerate(fields) if kind == "d"}
        out = []
        for r in rows:
            rec = []
            for i, (k, kind) in enumerate(fields):
                v = r.get(k, "") or ""
                if kind == "d":
                    d = dicts[i]
                    if v not in d: d[v] = len(d)
                    v = d[v]
                rec.append(v)
            out.append(rec)
        path = f"{SITE}/data/{sub}/{st}.json"
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"state": st, "dict": {str(i): list(d) for i, d in dicts.items()}, "rows": out}, f, ensure_ascii=False, separators=(",", ":"))
        back = json.load(open(path, encoding="utf-8"))
        for a, rec in zip(rows, back["rows"]):
            for i, (k, kind) in enumerate(fields):
                v = back["dict"][str(i)][rec[i]] if kind == "d" else rec[i]
                if (a.get(k) or "") != v: sys.exit(f"MISMATCH spending {st} {a['Spending ID']} {k}")
        assert len(back["rows"]) == len(rows)
        out_meta[st] = {"bytes": os.path.getsize(path)}
    return out_meta
if SPEND:
    sp_by = collections.defaultdict(list)
    with open(SPEND, newline="", encoding="utf-8") as f:
        rd = csv.DictReader(f); sheader = rd.fieldnames
        for r in rd: sp_by[r["State"]].append(r)
    recs = {r["Record ID"]: r for v in rows_by_state.values() for r in v}
    def num(x): return float(x) if x not in ("", None) else None
    # entity keys, corrected by the registration records each line is linked to
    for st, rows in sp_by.items():
        for r in rows:
            r["_side"] = "C" if r["Filer role"] in CSIDE else "L"
            linked = [recs[i] for i in r["Linked record IDs"].split(";") if i]
            ck = ek(r["Client / principal"]) if realclient(r["Client / principal"]) else ""
            if ck:
                cands = {ek(x["Client / organization"]) for x in linked if x["Client / organization"]}
                if ck not in cands and len(cands) == 1: ck = cands.pop()
            r["_ck"] = ck
            names = [x.strip() for x in r["Lobbyist name"].split(";") if x.strip()]
            if not names and r["_side"] == "L" and not r["Firm name"] and r["Filer"]: names = [r["Filer"]]
            lks = []
            lcands = {pk(x["Lobbyist name"]) for x in linked if x["Lobbyist name"]}
            for n in names:
                k = pk(n)
                if k and k not in lcands and len(lcands) == 1 and len(names) == 1: k = next(iter(lcands))
                if k: lks.append(k)
            r["_lk"] = "|".join(dict.fromkeys(lks))
            r["_fk"] = "|".join(dict.fromkeys(k for k in (ek(x) for x in r["Firm name"].split(";")) if k))
        for r in rows:
            r["_nx"] = "" if (r["Compensation"] or r["Expenditures"] or r["Total"]) else noamount(r)
        seen = set()
        for r in rows:
            r["_dup"] = ""
            if r["_fk"] and any(r[k] and float(r[k]) != 0 for k in ("Compensation", "Expenditures", "Total")):
                key = (re.sub(r"\s+#?[A-Z]{0,3}-?\d{3,}$", "", r["Report"]), r["Filer role"], r["_ck"], r["Client / principal"].lower(), r["Period start"], r["Period end"],
                       r["Compensation"], r["Expenditures"], r["Total"], r["Amounts as filed"], r["_fk"])
                if key in seen: r["_dup"] = "1"
                seen.add(key)
    # which side's reports to add up, per state, so no payment is counted twice
    basis = {}
    for st, rows in sp_by.items():
        def has(side, key): return any(r["_side"] == side and r[key] and (r["Compensation"] or r["Expenditures"] or r["Total"]) for r in rows)
        def roles(side): return sorted({r["Filer role"] for r in rows if r["_side"] == side})
        def anyl(side, key): return any(r["_side"] == side and r[key] for r in rows)
        cb = "C" if has("C", "_ck") else "L" if has("L", "_ck") else "C" if anyl("C", "_ck") else "L"
        lb = ("L" if (has("L", "_lk") or has("L", "_fk")) else "C" if (has("C", "_lk") or has("C", "_fk"))
              else "L" if (anyl("L", "_lk") or anyl("L", "_fk")) else "C")
        sides = {r["_side"] for r in rows}
        ndup = sum(1 for r in rows if r["_dup"])
        cbx = "C" if has("C", "_ck") else "L" if has("L", "_ck") else "C" if anyl("C", "_ck") else "L"
        counted = [r for r in rows if r["_side"] == cbx and not r["_dup"]]
        def tot(r):
            c, x, t = num(r["Compensation"]), num(r["Expenditures"]), num(r["Total"])
            return t if t is not None else (None if c is None and x is None else (c or 0) + (x or 0))
        stotal = round(sum(tot(r) or 0 for r in counted), 2); snum = sum(1 for r in counted if tot(r) is not None)
        basis[st] = {"client": cb, "lobbyist": lb, "both": len(sides) > 1, "dups": ndup, "total": stotal, "numeric": snum, "croles": roles("C"), "lroles": roles("L"),
                     "comp": {sd: any(r["Compensation"] for r in rows if r["_side"] == sd) for sd in ("C", "L")},
                     "exp": {sd: any(r["Expenditures"] for r in rows if r["_side"] == sd) for sd in ("C", "L")}}
    # report periods: a line counts in a 2026 quarter (1-4) or half (5 = Jan-Jun, 6 = Jul-Dec) only if its whole
    # period falls inside it; this is periodSlots() in app.js
    def slots(r):
        a, b = r["Period start"], r["Period end"]
        if not (len(a) == 10 and len(b) == 10 and a[:4] == "2026" and b[:4] == "2026" and b >= a): return []
        qa, qb_ = (int(a[5:7]) - 1) // 3 + 1, (int(b[5:7]) - 1) // 3 + 1
        out = [qa] if qa == qb_ else []
        if b[5:7] <= "06": out.append(5)
        elif a[5:7] >= "07": out.append(6)
        return out
    def blank(): return [0.0, 0.0, 0.0, 0, 0, "", "", collections.Counter(), [0.0] * 12]
    agg = {"c": collections.defaultdict(dict), "l": collections.defaultdict(dict), "f": collections.defaultdict(dict)}
    def add(bucket, key, st, r, name):
        e = bucket[key].get(st)
        if e is None: e = bucket[key][st] = blank()
        c, x, t = num(r["Compensation"]), num(r["Expenditures"]), num(r["Total"])
        tot = t if t is not None else (None if c is None and x is None else (c or 0) + (x or 0))
        if c is not None: e[0] += c
        if x is not None: e[1] += x
        if tot is not None: e[2] += tot
        else: e[4] += 1
        e[3] += 1
        ok = lambda d: "2024-01-01" <= d <= "2027-12-31"  # ignore dates mistyped on the report (e.g. year 3026)
        if ok(r["Period start"]) and (not e[5] or r["Period start"] < e[5]): e[5] = r["Period start"]
        if ok(r["Period end"]) and (not e[6] or r["Period end"] > e[6]): e[6] = r["Period end"]
        if name: e[7][name] += 1
        if tot is not None:
            for k in slots(r): e[8][2 * (k - 1)] += tot; e[8][2 * (k - 1) + 1] += 1
    for st, rows in sp_by.items():
        b = basis[st]
        for r in rows:
            if r["_ck"] and r["_side"] == b["client"] and not r["_dup"]: add(agg["c"], r["_ck"], st, r, r["Client / principal"])
            if r["_side"] == b["lobbyist"]:
                names = [x.strip() for x in r["Lobbyist name"].split(";") if x.strip()] or [r["Filer"]]
                for i, k in enumerate(filter(None, r["_lk"].split("|"))): add(agg["l"], st + "|" + k, st, r, names[i] if i < len(names) else "")
                fnames = [x.strip() for x in r["Firm name"].split(";") if x.strip()]
                for i, k in enumerate(filter(None, r["_fk"].split("|"))):
                    if not r["_dup"]: add(agg["f"], k, st, r, fnames[i] if i < len(fnames) else "")
    def pack(bucket):
        out = {}
        for k, by in bucket.items():
            out[k] = {st: [round(e[0], 2), round(e[1], 2), round(e[2], 2), e[3], e[4], e[5], e[6], e[7].most_common(1)[0][0] if e[7] else ""]
                      + ([[round(v, 2) if i % 2 == 0 else int(v) for i, v in enumerate(e[8])]] if any(e[8]) else []) for st, e in by.items()}
        return out
    # how often each state's reports come: shown on the Coverage tab and in quarterly views
    MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    def plabel(a, b):
        if not (len(a) == 10 and len(b) == 10): return "dates not given"
        f = f"{MN[int(a[5:7]) - 1]} {int(a[8:])}, {a[:4]}"; t = f"{MN[int(b[5:7]) - 1]} {int(b[8:])}, {b[:4]}"
        return f"{f} – {t}"
    for st, rows in sp_by.items():
        n = len(rows); inq = sum(1 for r in rows if any(k <= 4 for k in slots(r)))
        inm = sum(1 for r in rows if r["Period start"][:7] == r["Period end"][:7] and r["Period start"])
        inh = sum(1 for r in rows if slots(r))
        if inm >= 0.8 * n: cad = "Monthly"
        elif inq >= 0.8 * n: cad = "Quarterly"
        elif inh >= 0.8 * n: cad = "Half-yearly (Jan–Jun, Jul–Dec)"
        else:
            top = collections.Counter((r["Period start"], r["Period end"]) for r in rows).most_common(3)
            cad = "Periods: " + "; ".join(plabel(a, b) for (a, b), _ in top) + ("; and others" if len(set((r["Period start"], r["Period end"]) for r in rows)) > 3 else "")
        basis[st]["cadence"] = cad
        basis[st]["quarterly"] = round(inq / n, 3) if n else 0
        basis[st]["halfyear"] = round(inh / n, 3) if n else 0
    aggout = {"fields": ["compensation", "expenditures", "total", "lines", "lines without a dollar figure", "from", "to", "name",
                         "by period: [Q1 total, Q1 lines, Q2, Q2 lines, Q3, Q3 lines, Q4, Q4 lines, Jan-Jun, lines, Jul-Dec, lines] for lines whose whole period falls inside (omitted when empty)"],
              "basis": basis, "c": pack(agg["c"]), "l": pack(agg["l"]), "f": pack(agg["f"])}
    with open(f"{SITE}/data/agg.json", "w", encoding="utf-8") as f:
        json.dump(aggout, f, ensure_ascii=False, separators=(",", ":"))
    print("agg.json MB:", round(os.path.getsize(f"{SITE}/data/agg.json") / 1e6, 2), {k: len(aggout[k]) for k in "clf"})
    sm = write_shards(sp_by, SFIELDS, "sp")
    smanifest = {}
    for st, rows in sp_by.items():
        f2 = lambda k: sum(float(r[k]) for r in rows if r[k])
        linked = 0
        for r in rows:
            ids = [i for i in r["Linked record IDs"].split(";") if i]
            assert all(i in recs for i in ids), f"spending row {r['Spending ID']} links to a record not in the master"
            linked += bool(ids)
        ps = sorted(r["Period start"] for r in rows if "2024-01-01" <= r["Period start"] <= "2027-12-31"); pe = sorted(r["Period end"] for r in rows if "2024-01-01" <= r["Period end"] <= "2027-12-31")
        sm[st].update({"rows": len(rows), "linked": linked, "compensation": round(f2("Compensation"), 2), "expenditures": round(f2("Expenditures"), 2),
                       "numeric": sum(1 for r in rows if r["Compensation"] or r["Expenditures"] or r["Total"]),
                       "roles": dict(collections.Counter(r["Filer role"] for r in rows)), "from": ps[0] if ps else "", "to": pe[-1] if pe else ""})
        ids = sorted(r["Spending ID"] for r in rows)
        assert len(set(ids)) == len(ids), f"duplicate spending IDs in {st}"
        smanifest[st] = {"rows": len(ids), "ids_sha256": hashlib.sha256("\n".join(ids).encode()).hexdigest()}
    meta["spending"] = {"fields": [k for k, _ in SFIELDS], "header": sheader, "states": sm, "total": sum(len(v) for v in sp_by.values())}
    json.dump(smanifest, open(f"{SITE}/data/spending_manifest.json", "w"), indent=1)
    print(f"{meta['spending']['total']} spending rows in {len(sp_by)} state shards; decoded and matched field by field")
json.dump(meta, open(f"{SITE}/data/meta.json", "w"), indent=1)
json.dump(manifest, open(f"{SITE}/data/manifest.json", "w"), indent=1)
print(f"{total_out} rows in {len(rows_by_state)} state shards; every row decoded and matched field by field")
print("shard MB:", round(sum(v["bytes"] for v in meta["states"].values()) / 1e6, 1))
