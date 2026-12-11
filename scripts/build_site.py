"""Build the static search site from the master CSV.

Usage: python3 build_site.py MASTER_CSV COVERAGE_JSON SITE_DIR

Writes, under SITE_DIR:
  data/meta.json        build date, totals, per-state counts, 50-state coverage table
  data/s/XX.json        one compact shard per state (dictionary-encoded columns)
  data/csv/XX.csv       full 24-column CSV per state, for download
  data/manifest.json    record IDs per state (sha256), used by the completeness check
Every row of the master CSV must land in exactly one shard; the script stops if not.
"""
import csv, json, sys, os, hashlib, collections, datetime, io

MASTER, COVERAGE, SITE = sys.argv[1:4]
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
os.makedirs(f"{SITE}/data/csv", exist_ok=True)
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
    with open(f"{SITE}/data/csv/{st}.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, header); w.writeheader(); w.writerows(rows)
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
    # split large CSVs so every file fits GitHub's 25 MiB browser-upload limit
    cpath = f"{SITE}/data/csv/{st}.csv"; parts = [f"{st}.csv"]
    LIM = 20 * 1024 * 1024
    if os.path.getsize(cpath) > LIM:
        parts = []; k = 0; cur = None; size = 0
        hdr = open(cpath, encoding="utf-8", newline="").readline()
        with open(cpath, encoding="utf-8", newline="") as src:
            rd2 = csv.reader(src); next(rd2)
            for rec in rd2:
                buf = io.StringIO(); csv.writer(buf).writerow(rec); line = buf.getvalue()
                if cur is None or size + len(line.encode()) > LIM:
                    if cur: cur.close()
                    k += 1; name = f"{st}-part{k}.csv"; parts.append(name)
                    cur = open(f"{SITE}/data/csv/{name}", "w", encoding="utf-8", newline=""); cur.write(hdr); size = len(hdr.encode())
                cur.write(line); size += len(line.encode())
        cur.close(); os.remove(cpath)
    meta["states"][st] = {"csv": parts,
        "rows": len(rows),
        "lobbyists": len({r["Lobbyist name (normalized)"] or r["Lobbyist name"] for r in rows}),
        "clients": len({r["Client (normalized)"] for r in rows if r["Client (normalized)"]}),
        "firms": len({r["Firm name"].strip().upper() for r in rows if r["Firm name"].strip()}),
        "bytes": os.path.getsize(path),
    }
    total_out += len(dec)
meta["total"] = total_out
assert total_out == total_in, (total_out, total_in)
json.dump(meta, open(f"{SITE}/data/meta.json", "w"), indent=1)
json.dump(manifest, open(f"{SITE}/data/manifest.json", "w"), indent=1)
print(f"{total_out} rows in {len(rows_by_state)} state shards; every row decoded and matched field by field")
print("shard MB:", round(sum(v["bytes"] for v in meta["states"].values()) / 1e6, 1))
