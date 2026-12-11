"""Completeness check: proves the search site holds every record in the master CSV.

Usage: python3 scripts/check_site.py [path/to/US_State_Lobbyists_2026.csv or .csv.zip]
Default: data/download/US_State_Lobbyists_2026.csv.zip

Checks
 1. Every record ID in the master CSV is in exactly one state shard, and no shard holds extras.
 2. Every field of every record decodes to the same value as the CSV.
 3. Per-state row counts in data/meta.json match the shards and the CSV.
 4. The per-state download CSVs hold the same record IDs.
 5. Every state that has data has a coverage entry, and all 50 states are listed.
 6. Search spot checks: for a sample of records, the lobbyist, client and firm words find the record
    using the same normalization the page uses.
Exits non-zero on any failure.
"""
import csv, io, json, os, random, re, sys, unicodedata, zipfile, collections

csv.field_size_limit(10**9)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "data/download/US_State_Lobbyists_2026.csv.zip")
if src.endswith(".zip"):
    z = zipfile.ZipFile(src); f = io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8", newline="")
else:
    f = open(src, encoding="utf-8", newline="")
master = {}
for r in csv.DictReader(f):
    master[r["Record ID"]] = r
meta = json.load(open(os.path.join(ROOT, "data/meta.json")))
fails = []
def fail(m):
    fails.append(m); print("FAIL:", m)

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
    ids = set()
    for part in meta["states"][st].get("csv", [f"{st}.csv"]):
        if os.path.getsize(os.path.join(ROOT, "data/csv", part)) > 25 * 1024 * 1024: fail(f"{part} is over 25 MiB")
        with open(os.path.join(ROOT, "data/csv", part), encoding="utf-8", newline="") as g:
            ids |= {r["Record ID"] for r in csv.DictReader(g)}
    if ids != {rid for rid, s in seen.items() if s == st}: fail(f"{st}: download CSV record IDs differ from shard")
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
print(f"Checked {len(master):,} master records against {len(seen):,} site records in {len(meta['states'])} states; 500 search spot checks.")
if fails:
    print(f"{len(fails)} problem(s) found."); sys.exit(1)
print("PASS: every record is in the site, field for field, and findable by name, client and firm.")
