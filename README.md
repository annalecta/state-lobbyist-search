# State Lobbyist Search 2026

A searchable database of lobbyists registered in US states at any point from **January 1 to December 10, 2026**, with the official source for every field. It is a static website, so it needs no server or database and runs free on GitHub Pages.

**Current build:** 294,276 registrations from 40 states (28 complete, 12 partial with the gap stated), plus 214,822 lobbying spending report lines (compensation and expenditures) from 27 states. The other 10 states are listed on the Coverage tab with the reason they are not yet included.

## What you can do

- **Clients, Lobbyists and Firms tabs:** one row per client, lobbyist or firm, with the states, lobbyists, firms, registrations and reported spending for each. Every column sorts, so the biggest spenders, the clients registered in the most states or the firms with the most clients are one click away.
- **Profiles:** click a name for its profile. A client's profile shows spending state by state, each lobbyist and firm it hired with what was reported for that pairing, and the report lines behind the total. A lobbyist's or firm's profile shows each client with the compensation and expenditures reported for that client.
- **Registrations tab:** search by lobbyist, client or firm (words match in any order, so `jane smith` finds “SMITH, JANE A”), and filter by state, status, lobbyist type, registration dates, “active on” date and whether a firm is listed. Open a record for every field, a link to the state source for each, and the spending reported for it.
- **Spending reports tab:** every report line as filed, with totals, or totals by client, lobbyist, firm or state. Open a line to see the amounts as filed on the report and a link to the report.
- Every view has its own link (Copy link).

Spending totals never count the same money twice: where both a client and its lobbyists report (California, for example), a client's total uses the client's reports and a lobbyist's or firm's total uses theirs, and a payment reported by several lobbyists at one firm is counted once. Every total states the report periods and states it covers. The About tab explains the rules.

## Put it on GitHub Pages

1. Create a new repository on GitHub, for example `state-lobbyist-search`.
2. Upload the contents of this folder to it (keep the folder structure; include the hidden `.nojekyll` file and the `.github` folder). From a terminal:
   ```
   git init && git add . && git commit -m "State lobbyist search 2026"
   git branch -M main
   git remote add origin https://github.com/YOUR-ACCOUNT/state-lobbyist-search.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save.**
4. After a minute or two the site is live at `https://YOUR-ACCOUNT.github.io/state-lobbyist-search/`.

The repository is about 170 MB; no single file is over 50 MB, so it is within GitHub's limits without Git LFS. To try it on your own computer first, run `python3 -m http.server` in this folder and open http://localhost:8000 (opening `index.html` directly from disk will not load the data).

## How completeness is guaranteed

`scripts/check_site.py` runs on every push (see `.github/workflows/check.yml`) and fails the build if anything is lost. Run with the master files, it checks that:

1. every record ID in the master file is in exactly one state data file, with no extras;
2. every field of every record matches the master file exactly;
3. per-state counts in `data/meta.json`, the data files and the master file agree;
4. every client, lobbyist and firm spending total in `data/agg.json` adds up from the spending data files with the same rules the page uses;
5. all 50 states appear on the Coverage tab, and every state with data has an entry;
6. 500 sampled records can be found by their lobbyist, client and firm words;
7. every spending line in the spending file is in exactly one spending data file, field for field, its amounts are numbers, its period overlaps 2026, its per-state sums agree, and every registration record it links to exists in the same state.

On GitHub, where the master files are not stored, it checks the record and spending IDs in the data files against the SHA-256 manifests written at build time, and runs checks 3 to 7.

The page also counts the records it loaded and shows a warning if the number differs from the build total.

## Updating the data

```
python3 scripts/coverage.py coverage.json                              # edit the state notes in this script first
python3 scripts/build_site.py MASTER.csv coverage.json . SPENDING.csv  # rebuilds data/meta.json, data/s/, data/sp/, data/agg.json
python3 scripts/check_site.py MASTER.csv SPENDING.csv                  # must print PASS
```

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `app.js`, `style.css` | The search page (plain HTML and JavaScript, no build step) |
| `data/meta.json` | Build date, totals, per-state counts, 50-state coverage table |
| `data/s/XX.json` | One compact data file per state (repeated values stored once) |
| `data/sp/XX.json` | Spending report lines per state |
| `data/agg.json` | Spending totals per client, lobbyist and firm, and which reports each state's totals use |
| `data/manifest.json`, `data/spending_manifest.json` | Record and spending IDs per state (SHA-256), for the completeness check |
| `scripts/` | Build, coverage and completeness-check scripts |

## Reading the data

Each record is one lobbyist–client registration in one state. Each spending line is one line of one compensation or expenditure report as filed; ranges and rates are kept as filed and are not added to totals. Where both a firm and its client report the same payment (California, for example), both lines are kept, and totals use one side only. Dates are as filed; a blank date means the state does not publish it (the record's *Date confidence* says so). Names are kept as filed. States register on different cycles (calendar year, session, fiscal year), and the Coverage tab gives each state's source and known gaps.

## Terms

The data comes from public state records. Washington Public Disclosure Commission data carries a condition of release: it may not be used for commercial purposes (RCW 42.56.070(8)). Check each state's terms before reuse.
