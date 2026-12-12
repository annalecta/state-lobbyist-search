"""Write coverage.json: one entry per state, saying whether it is in the data and what is missing."""
import json, sys
S = [("AL","Alabama"),("AK","Alaska"),("AZ","Arizona"),("AR","Arkansas"),("CA","California"),("CO","Colorado"),("CT","Connecticut"),("DE","Delaware"),("FL","Florida"),("GA","Georgia"),("HI","Hawaii"),("ID","Idaho"),("IL","Illinois"),("IN","Indiana"),("IA","Iowa"),("KS","Kansas"),("KY","Kentucky"),("LA","Louisiana"),("ME","Maine"),("MD","Maryland"),("MA","Massachusetts"),("MI","Michigan"),("MN","Minnesota"),("MS","Mississippi"),("MO","Missouri"),("MT","Montana"),("NE","Nebraska"),("NV","Nevada"),("NH","New Hampshire"),("NJ","New Jersey"),("NM","New Mexico"),("NY","New York"),("NC","North Carolina"),("ND","North Dakota"),("OH","Ohio"),("OK","Oklahoma"),("OR","Oregon"),("PA","Pennsylvania"),("RI","Rhode Island"),("SC","South Carolina"),("SD","South Dakota"),("TN","Tennessee"),("TX","Texas"),("UT","Utah"),("VT","Vermont"),("VA","Virginia"),("WA","Washington"),("WV","West Virginia"),("WI","Wisconsin"),("WY","Wyoming")]
# status: complete = all registrations in the window from the official source; partial = known gap (stated)
INFO = {
 "AL": ("partial", "Alabama Ethics Commission lobbyist list", "Lobbyists only: Alabama publishes principals as a separate list, so the client column is blank."),
 "CA": ("complete", "CAL-ACCESS raw export (Secretary of State)", "2025–26 session. Includes subcontracted clients (Form 601 Part 2B)."),
 "CO": ("complete", "Colorado Secretary of State open data", "Fiscal years 2025–26 and 2026–27. Registration date = client start date."),
 "FL": ("complete", "Florida Lobbyist Registration Office / Commission on Ethics", "Legislative and executive 2026 registrations."),
 "GA": ("complete", "Georgia Ethics Commission PeachFile", "2026 registrations with client registered and terminated dates. 2027 registrations excluded."),
 "IN": ("complete", "Indiana Lobby Registration Commission", "Registration years 2026 (Nov 2025–Oct 2026) and 2027 (from Nov 1, 2026). Terminations are flagged but undated."),
 "IA": ("complete", "Iowa Legislature lobbyist filings", "2025 and 2026 sessions, both branches."),
 "KS": ("complete", "Kansas Secretary of State lobbyist directory", "2026 directory with registration and client termination dates."),
 "LA": ("partial", "Louisiana Board of Ethics current lobbyist list", "Current registrations only: representations that ended earlier in 2026 may be missing."),
 "MN": ("partial", "Minnesota Campaign Finance Board active-lobbyist download", "Active registrations only: lobbyists and associations terminated earlier in 2026 are missing."),
 "MD": ("complete", "Maryland State Ethics Commission lobbying registrations export", "Lobbying years Nov 2025–Oct 2026 and Nov 2026–Oct 2027 (registrations starting by Dec 10, 2026). Registration period start and end dates as filed."),
 "NE": ("complete", "Nebraska Clerk of the Legislature principal list", "2026 registrations with withdrawal dates."),
 "NV": ("complete", "Nevada Legislative Counsel Bureau", "2025–26 interim, 2025 special session and 2027-session registrations filed by Dec 10 (flagged)."),
 "NY": ("partial", "New York COELIG open data", "Feed last updated 2026-10-20; later filings are not yet included. No registration dates in open data."),
 "NC": ("complete", "NC Secretary of State lobbyist directories", "Union of eight 2026 directories; dates not published."),
 "TN": ("partial", "Tennessee Bureau of Ethics and Campaign Finance iLobby", "Current 2026 registrations with registration dates. About 526 registrations withdrawn during 2026 are hidden by the public site (clients unknown); 55 lobbyists whose registrations were all withdrawn are listed without clients."),
 "TX": ("complete", "Texas Ethics Commission", "2026 registrations."),
 "VT": ("complete", "Vermont Secretary of State 2025–2026 lobbyist book", "Employment start and end dates per employer."),
 "WA": ("complete", "Washington Public Disclosure Commission open data", "Not for commercial use (RCW 42.56.070(8))."),
 "WI": ("complete", "Wisconsin Ethics Commission", "2025–26 session; principal authorized and withdrawn dates."),
 "WV": ("partial", "West Virginia Ethics Commission lobbyist directory (Dec 11, 2026 spreadsheet) and June–July 2026 employer directories", "2025–2026 cycle. Dates are not published. Pairs that ended between January and June 2026 may be missing."),
 "WY": ("complete", "Wyoming Secretary of State", "2025–26 and 2026–27 registration years."),
}
TODO = {
 "AK": "Alaska APOC: site blocks automated download; needs browser export.",
 "AZ": "Arizona: site blocks automated download; needs browser export.",
 "IL": "Illinois: no direct response; needs browser export.",
 "MI": "Michigan: search app only; needs browser export.",
 "MO": "Missouri: Excel export works only in a browser.",
 "NJ": "New Jersey ELEC: bot protection blocks automated download.",
 "CT": "Connecticut: filing app refuses automated connections.",
 "ND": "North Dakota: site blocks automated download.",
 "NM": "New Mexico: no direct response; needs browser export.",
 "OH": "Ohio: needs dated snapshots of the active-engagement reports.",
 "OR": "Oregon: site blocks automated download.",
 "UT": "Utah: no direct response; needs browser export.",
 "MT": "Montana: public search returns no usable rows automatically.",
 "MA": "Massachusetts: public search refuses automated access (403); needs browser export.",
 "SC": "South Carolina: report pages fail when requested automatically; needs browser export.",
 "KY": "Kentucky: Legislative Ethics Commission lists block automated download; needs browser export. Executive-branch lobbyists are a separate list.",
 "OK": "Oklahoma: 2026 registrations are in the Guardian system; needs browser export.",
}
cov = []
for c, n in S:
    if c in INFO:
        st, src, note = INFO[c]
        cov.append({"code": c, "name": n, "status": st, "source": src, "note": note})
    else:
        cov.append({"code": c, "name": n, "status": "pending", "source": "", "note": TODO.get(c, "Not yet collected.")})
json.dump(cov, open(sys.argv[1], "w"), indent=1)
print(sum(1 for x in cov if x["status"] != "pending"), "states with data")
