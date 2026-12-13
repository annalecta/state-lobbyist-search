# State Lobbyist Search 2026

A searchable database of lobbyists registered in US states at any point from **January 1 to December 10, 2026**, with the official source for every field. It is a static website, so it needs no server or database and runs free on GitHub Pages.

**Current build:** 268,477 records from 36 states, plus 211,320 lobbying spending report lines (compensation and expenditures) from 25 states (21 complete, 10 partial with the gap stated). The other 19 states are listed on the Coverage tab with the reason they are not yet included.

## What you can do

- Search by lobbyist, client, firm, or all three at once. Words match in any order, so `jane smith` finds “SMITH, JANE A”.
- Filter by state (one or many), status, lobbyist type, registration date range, “active on” date, and whether a firm is listed.
- Group the results by lobbyist, client or firm, for example every client of one lobbyist, or every lobbyist for one client across states.
- Open any record to see all fields, each with a link to the state page or file it came from.
- Download the current results as CSV, or copy a link that reopens the same search.
- Download the full database (Excel or zipped CSV) or one CSV per state.
- Search the **Spending** tab: lobbying compensation and expenditures that states publish, per report line, with totals, grouping by client, lobbyist, firm or state, and a link to each report. Open a registration record to see the spending reported for it.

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

The repository is about 210 MB; no single file is over 50 MB, so it is within GitHub's limits without Git LFS. To try it on your own computer first, run `python3 -m http.server` in this folder and open http://localhost:8000 (opening `index.html` directly from disk will not load the data).

## How completeness is guaranteed

`scripts/check_site.py` runs on every push (see `.github/workflows/check.yml`) and fails the build if anything is lost. It checks that:

1. every record ID in the master file is in exactly one state data file, with no extras;
2. every field of every record matches the master file exactly;
3. per-state counts in `data/meta.json`, the data files and the master file agree;
4. each per-state download CSV holds the same records;
5. all 50 states appear on the Coverage tab, and every state with data has an entry;
6. 500 sampled records can be found by their lobbyist, client and firm words;
7. every spending line in the spending file is in exactly one spending data file, field for field, its amounts are numbers, its period overlaps 2026, its per-state sums and download CSVs agree, and every registration record it links to exists in the same state.

The page also counts the records it loaded and shows a warning if the number differs from the build total.

## Updating the data

```
python3 scripts/coverage.py coverage.json                # edit the state notes in this script first
python3 scripts/build_site.py MASTER.csv coverage.json . SPENDING.csv  # rebuilds data/meta.json, data/s/, data/csv/, data/sp/, data/spcsv/
python3 scripts/check_site.py                                         # must print PASS
```
Then replace the files in `data/download/` and push.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `app.js`, `style.css` | The search page (plain HTML and JavaScript, no build step) |
| `data/meta.json` | Build date, totals, per-state counts, 50-state coverage table |
| `data/s/XX.json` | One compact data file per state (repeated values stored once) |
| `data/csv/XX.csv` | Full 24-column CSV per state |
| `data/sp/XX.json`, `data/spcsv/XX.csv` | Spending report lines per state (data file and CSV) |
| `data/download/` | Full database and spending file, each as Excel and zipped CSV |
| `scripts/` | Build, coverage and completeness-check scripts |

## Reading the data

Each record is one lobbyist–client registration in one state. Each spending line is one line of one compensation or expenditure report as filed; ranges and rates are kept as filed and are not added to totals, and where both a firm and its client report the same payment (California, for example) it appears on both reports. Dates are as filed; a blank date means the state does not publish it (the record's *Date confidence* says so). Names are kept as filed. States register on different cycles (calendar year, session, fiscal year), and the Coverage tab gives each state's source and known gaps.

## Terms

The data comes from public state records. Washington Public Disclosure Commission data carries a condition of release: it may not be used for commercial purposes (RCW 42.56.070(8)). Check each state's terms before reuse.
