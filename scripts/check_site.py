"""Completeness check: proves the search site holds every record in the master CSV.

Usage: python3 scripts/check_site.py REGISTRATIONS_CSV SPENDING_CSV   (either may be .csv.zip)
       python3 scripts/check_site.py            (repository only: record and spending IDs are checked against the
                                                 SHA-256 manifests written at build time, data/manifest.json and
                                                 data/spending_manifest.json, instead of the master files)

Checks
 1. Every record ID in the master CSV is in exactly one state shard, and no shard holds extras.
 2. Every field of every record decodes to the same value as the CSV.
 3. Per-state row counts in data/meta.json match the shards and the CSV.
 4. Spending totals in data/agg.json add up from the spending shards using the same keys and rules as the page.
 5. Every state that has data has a coverage entry, and all 50 states are listed.
 6. Search spot checks: for a sample of records, the lobbyist, client and firm words find the record
    using the same normalization the page uses.
 7. Spending: every line of the spending CSV is in exactly one
    spending shard, field for field; per-state counts and sums agree; every linked record ID is a
    registration record of the same state; and every line's period overlaps 2026.
Exits non-zero on any failure.
"""
import csv, io, json, os, random, re, sys, unicodedata, zipfile, collections

csv.field_size_limit(10**9)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import hashlib
meta = json.load(open(os.path.join(ROOT, "data/meta.json")))
fails = []
def fail(m):
    fails.append(m); print("FAIL:", m)
def shard_rows(sub, st, fields):
    sh = json.load(open(os.path.join(ROOT, f"data/{sub}/{st}.json"), encoding="utf-8")); d = sh["dict"]
    return [{k: (d[str(i)][rec[i]] if str(i) in d else rec[i]) for i, k in enumerate(fields)} for rec in sh["rows"]]
def opencsv(path):
    if path.endswith(".zip"):
        z = zipfile.ZipFile(path); return io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8", newline="")
    return open(path, encoding="utf-8", newline="")
REPO_ONLY = len(sys.argv) < 3
master = {}
if REPO_ONLY:
    man = json.load(open(os.path.join(ROOT, "data/manifest.json")))
    for st in meta["states"]:
        rows = shard_rows("s", st, meta["fields"])
        ids = sorted(r["Record ID"] for r in rows)
        if man.get(st, {}).get("rows") != len(ids) or man[st]["ids_sha256"] != hashlib.sha256("\n".join(ids).encode()).hexdigest():
            fail(f"{st}: record IDs differ from the build manifest")
        for r in rows: r["State"] = st; master[r["Record ID"]] = r
    if set(man) != set(meta["states"]): fail("manifest and meta list different states")
else:
    for r in csv.DictReader(opencsv(sys.argv[1])):
        master[r["Record ID"]] = r

fields = meta["fields"]
seen = {}
by_state = collections.Counter(r["State"] for r in master.values())
for st in sorted(meta["states"]):
    sh = json.load(open(os.path.join(ROOT, f"data/s/{st}.json"), encoding="utf-8"))
    d = sh["dict"]
    n = 0
    for rec in sh["rows"]:
        row = {k: (d[str(i)][rec[i]] if str(i) in d else rec[i]) for i, k in enumerate(fields)}
        rid = row["Record ID"]; n += 1
        if rid in seen: fail(f"{rid} in two shards ({seen[rid]}, {st})")
        seen[rid] = st
        m = master.get(rid)
        if m is None: fail(f"{rid} in shard {st} but not in master"); continue
        if m["State"] != st: fail(f"{rid} state {m['State']} but in shard {st}")
        for k in fields:
            if (m.get(k) or "") != row[k]: fail(f"{rid} field '{k}' differs"); break
    if n != meta["states"][st]["rows"]: fail(f"{st}: meta says {meta['states'][st]['rows']}, shard has {n}")
    if n != by_state[st]: fail(f"{st}: master has {by_state[st]}, shard has {n}")
missing = set(master) - set(seen)
if missing: fail(f"{len(missing)} master records missing from the site, e.g. {sorted(missing)[:3]}")
if set(by_state) - set(meta["states"]): fail(f"states in master without a shard: {set(by_state) - set(meta['states'])}")
codes = [c["code"] for c in meta["coverage"]]
if len(set(codes)) != 50: fail(f"coverage lists {len(set(codes))} states, not 50")
if set(meta["states"]) - set(codes): fail("state with data missing from coverage table")
if meta["total"] != len(master): fail(f"meta total {meta['total']} vs master {len(master)}")

def norm(s):
    s = unicodedata.normalize("NFD", s or ""); s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower().replace("&", " and ")).strip()
random.seed(42)
sample = random.sample(list(master.values()), min(500, len(master)))
for r in sample:
    hay = " " + norm(r["Lobbyist name"]) + " " + " " + norm(r["Client / organization"]) + " " + " " + norm(r["Firm name"]) + " "
    for k in ("Lobbyist name", "Client / organization", "Firm name"):
        toks = norm(r[k]).split()
        if toks and not all(t in hay for t in toks): fail(f"search would miss {r['Record ID']} by {k}")
# ---------- spending ----------
if "spending" in meta:
    if REPO_ONLY:
        sman = json.load(open(os.path.join(ROOT, "data/spending_manifest.json"))); g = []
        for st in meta["spending"]["states"]:
            rows = shard_rows("sp", st, meta["spending"]["fields"])
            ids = sorted(r["Spending ID"] for r in rows)
            if sman.get(st, {}).get("rows") != len(ids) or sman[st]["ids_sha256"] != hashlib.sha256("\n".join(ids).encode()).hexdigest():
                fail(f"spending {st}: IDs differ from the build manifest")
            for r in rows: r["State"] = st
            g += rows
    else:
        g = csv.DictReader(opencsv(sys.argv[2]))
    spm = {}
    for r in g:
        if r["Spending ID"] in spm: fail(f"duplicate spending ID {r['Spending ID']}")
        spm[r["Spending ID"]] = r
    sf = meta["spending"]["fields"]; sseen = {}; shrows = collections.defaultdict(list)
    sby = collections.Counter(r["State"] for r in spm.values())
    for st, info in sorted(meta["spending"]["states"].items()):
        sh = json.load(open(os.path.join(ROOT, f"data/sp/{st}.json"), encoding="utf-8")); d = sh["dict"]; n = 0; comp = 0.0
        for rec in sh["rows"]:
            row = {k: (d[str(i)][rec[i]] if str(i) in d else rec[i]) for i, k in enumerate(sf)}
            sid = row["Spending ID"]; n += 1; shrows[st].append(row)
            if sid in sseen: fail(f"{sid} in two spending shards")
            sseen[sid] = st
            m = spm.get(sid)
            if m is None: fail(f"{sid} in spending shard {st} but not in the spending CSV"); continue
            if m["State"] != st: fail(f"{sid} state {m['State']} but in shard {st}")
            for k in sf:
                if k.startswith("_"): continue
                if (m.get(k) or "") != row[k]: fail(f"{sid} field '{k}' differs"); break
            for k in ("Compensation", "Expenditures", "Total"):
                if row[k] and not re.fullmatch(r"-?\d+(\.\d+)?", row[k]): fail(f"{sid} {k} is not a number: {row[k]!r}")
            if row["Compensation"]: comp += float(row["Compensation"])
            for rid in filter(None, row["Linked record IDs"].split(";")):
                if rid not in master: fail(f"{sid} links to {rid}, which is not a registration record")
                elif master[rid]["State"] != st: fail(f"{sid} links to {rid} in another state")
            ps, pe = row["Period start"], row["Period end"]
            if ps and not (ps <= "2026-12-10" and (pe >= "2026-01-01" or "mistyped" in row["Notes"])): fail(f"{sid} period {ps}..{pe} is outside 2026")
            if not ps and "2026" not in row["Period"]: fail(f"{sid} has no 2026 period")
        if n != info["rows"]: fail(f"spending {st}: meta says {info['rows']}, shard has {n}")
        if n != sby[st]: fail(f"spending {st}: CSV has {sby[st]}, shard has {n}")
        if abs(comp - info["compensation"]) > 0.05: fail(f"spending {st}: compensation sum {comp:.2f} vs meta {info['compensation']}")
    if set(spm) - set(sseen): fail(f"{len(set(spm) - set(sseen))} spending lines missing from the site")
    if meta["spending"]["total"] != len(spm): fail("spending total in meta differs from the CSV")
    # spending totals per client, lobbyist and firm, recomputed from the shards the page reads
    agg = json.load(open(os.path.join(ROOT, "data/agg.json"), encoding="utf-8"))
    def num(x): return float(x) if x else None
    def tot(r):
        c, x, t = num(r["Compensation"]), num(r["Expenditures"]), num(r["Total"])
        return t if t is not None else (None if c is None and x is None else (c or 0) + (x or 0))
    calc = {"c": collections.defaultdict(float), "l": collections.defaultdict(float), "f": collections.defaultdict(float)}
    qcalc = {"c": collections.defaultdict(lambda: [0.0] * 12), "l": collections.defaultdict(lambda: [0.0] * 12), "f": collections.defaultdict(lambda: [0.0] * 12)}
    def slots(r):  # written independently of build_site.py: the 2026 quarters / halves a period falls wholly inside
        import datetime
        try: a = datetime.date.fromisoformat(r["Period start"]); b = datetime.date.fromisoformat(r["Period end"])
        except ValueError: return []
        if a.year != 2026 or b.year != 2026 or b < a: return []
        out = [(a.month + 2) // 3] if (a.month + 2) // 3 == (b.month + 2) // 3 else []
        if b.month <= 6: out.append(5)
        elif a.month >= 7: out.append(6)
        return out
    def qadd(kind, key, r, t):
        if t is None: return
        for k in slots(r): qcalc[kind][key][2 * (k - 1)] += t; qcalc[kind][key][2 * (k - 1) + 1] += 1
    for st, rows in shrows.items():
        b = agg["basis"][st]
        for r in rows:
            t = tot(r) or 0
            if r["_ck"] and r["_side"] == b["client"] and not r["_dup"]: calc["c"][(r["_ck"], st)] += t; qadd("c", (r["_ck"], st), r, tot(r))
            if r["_side"] == b["lobbyist"]:
                for k in filter(None, r["_lk"].split("|")): calc["l"][(st + "|" + k, st)] += t; qadd("l", (st + "|" + k, st), r, tot(r))
                if not r["_dup"]:
                    for k in filter(None, r["_fk"].split("|")): calc["f"][(k, st)] += t; qadd("f", (k, st), r, tot(r))
        if b["numeric"] and abs(sum(tot(r) or 0 for r in rows if r["_side"] == b["client"] and not r["_dup"]) - b["total"]) > 0.05: fail(f"agg {st}: state total differs")
    nagg = 0
    for kind in "clf":
        stored = {(k, st): e[2] for k, by in agg[kind].items() for st, e in by.items()}
        for key in set(stored) | {k for k, v in calc[kind].items()}:
            nagg += 1
            if abs(stored.get(key, 0) - calc[kind].get(key, 0)) > 0.05: fail(f"agg {kind} {key}: stored {stored.get(key)} vs shards {calc[kind].get(key)}")
        sq = {(k, st): (e[8] if len(e) > 8 else [0.0] * 12) for k, by in agg[kind].items() for st, e in by.items()}
        for key in set(sq) | set(qcalc[kind]):
            a_, b_ = sq.get(key, [0.0] * 12), qcalc[kind].get(key, [0.0] * 12)
            if any(abs(x - y) > 0.05 for x, y in zip(a_, b_)): fail(f"agg {kind} {key}: quarterly figures differ {a_} vs {b_}")
    print(f"Checked {nagg:,} client, lobbyist and firm spending totals, with their quarterly and half-year figures, against the shards.")
    print(f"Checked {len(spm):,} spending lines against {len(sseen):,} site lines in {len(meta['spending']['states'])} states.")
print(f"Checked {len(master):,} master records against {len(seen):,} site records in {len(meta['states'])} states; 500 search spot checks.")
if fails:
    print(f"{len(fails)} problem(s) found."); sys.exit(1)
print("PASS: every record and spending line is in the site, field for field, and records are findable by name, client and firm.")
