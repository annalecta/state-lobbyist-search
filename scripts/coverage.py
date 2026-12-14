"""Write coverage.json: one entry per state, saying whether it is in the data and what is missing."""
import json, sys
S = [("AL","Alabama"),("AK","Alaska"),("AZ","Arizona"),("AR","Arkansas"),("CA","California"),("CO","Colorado"),("CT","Connecticut"),("DE","Delaware"),("FL","Florida"),("GA","Georgia"),("HI","Hawaii"),("ID","Idaho"),("IL","Illinois"),("IN","Indiana"),("IA","Iowa"),("KS","Kansas"),("KY","Kentucky"),("LA","Louisiana"),("ME","Maine"),("MD","Maryland"),("MA","Massachusetts"),("MI","Michigan"),("MN","Minnesota"),("MS","Mississippi"),("MO","Missouri"),("MT","Montana"),("NE","Nebraska"),("NV","Nevada"),("NH","New Hampshire"),("NJ","New Jersey"),("NM","New Mexico"),("NY","New York"),("NC","North Carolina"),("ND","North Dakota"),("OH","Ohio"),("OK","Oklahoma"),("OR","Oregon"),("PA","Pennsylvania"),("RI","Rhode Island"),("SC","South Carolina"),("SD","South Dakota"),("TN","Tennessee"),("TX","Texas"),("UT","Utah"),("VT","Vermont"),("VA","Virginia"),("WA","Washington"),("WV","West Virginia"),("WI","Wisconsin"),("WY","Wyoming")]
# status: complete = all registrations in the window from the official source; partial = known gap (stated)
INFO = {
 "MI": ("complete", "Michigan Department of State MiTN Lobby Search (registrants and their Employees lists)", "Every lobbyist (client) registration active at any point in 2026, with each lobbyist agent it listed: individual agents directly, and agent firms expanded to the firm's own listed agents. Dates are the dates the agent was added to or removed from the lobbyist's registration. Non-registered employees are left out."),
 "MO": ("complete", "Missouri Ethics Commission lobbyist pages (active and terminated lobbyist lists, each lobbyist's principals)", "Every lobbyist–principal pairing in force at any point from Jan 1 to Dec 10, 2026, with the From and To dates on the lobbyist's page. Missouri registers lobbyists with principals but not with firms, so no firm is shown. Contact details are left out."),
 "MA": ("complete", "Massachusetts Secretary of the Commonwealth Lobbyist Public Search (registration year 2026 account summaries)", "Every 2026 lobbyist and lobbyist entity, with each client's employed and terminated dates. Clients are registered with the entity, and the entity's lobbyists are listed separately, so each of an entity's lobbyists is shown for each of its clients for the dates both relationships were in force. Contact details are left out."),
 "AK": ("complete", "Alaska Public Offices Commission Lobbyist Directory (report year 2026)", "Every 2026 lobbyist–employer registration, with start and termination dates as filed. Contact details are left out."),
 "OR": ("complete", "Oregon Government Ethics Commission EFS public records (Registrations export, 2026-2027)", "Registrations for the 2026-2027 period that were active, terminated, pending or awaiting client confirmation (cancelled and declined registrations left out). Registration dates as filed; the export gives no termination dates."),
 "KY": ("partial", "Kentucky Legislative Ethics Commission (agents list Dec 8, 2026; 2026 compensation report) and Executive Branch Ethics Commission (executive agency lobbyist list, Mar 30, 2026)", "Legislative agents: pairs on the Legislative Ethics Commission's current list plus pairs with 2026 compensation that have since ended (no dates published). Executive agency lobbyists: the Executive Branch Ethics Commission's most recent list (March 30, 2026), with registration dates; registrations made or ended after March 30 are not reflected."),
 "NM": ("complete", "New Mexico Secretary of State CFIS lobbyist–employer index (2026) and lobbyist client lists", "2026 registrations. Registration date is the employment date each lobbyist filed for the employer; termination dates where filed."),
 "OH": ("partial", "Ohio Joint Legislative Ethics Committee (JLEC) agent activity lists", "Every agent–employer engagement JLEC lists as active in 2026 (legislative, executive and retirement system), with status on 2026-12-10 from JLEC's list of agents active on that date. JLEC does not publish engagement start or end dates, so dates are blank."),
 "PA": ("complete", "Pennsylvania Department of State lobbying disclosure, public search Registration export", "2025–2026 registration period. One record per lobbyist–principal affiliation in force at any point in 2026, with the affiliation start and end dates as filed; firm shown where the lobbyist and the principal are both affiliated with it. Principals that list only a firm are shown with the firm's lobbyists."),
 "AL": ("partial", "Alabama Ethics Commission 2026 Registered Lobbyist List (Excel and PDF with principals)", "Lobbyist–principal pairs from the state's list. Registration dates are not published, and lobbyists terminated earlier in 2026 may not appear."),
 "CA": ("complete", "CAL-ACCESS raw export (Secretary of State)", "2025–26 session. Includes subcontracted clients (Form 601 Part 2B). The raw export is missing the registration filings of about 120 firms and 300 employers (including some large Sacramento firms); 9,804 lobbyist–client records for them were added from their 2026 Form 625/635 reports and their lobbyists' 2026 Form 615 reports. Those records have no registration date, because the filing that holds it is missing from the export."),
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
 "NY": ("partial", "New York COELIG open data", "Feed last updated 2026-10-20; later filings are not yet included. Registration and end dates are the contract start and end dates filed on each statement of registration."),
 "NC": ("complete", "NC Secretary of State lobbyist directories", "Union of eight 2026 directories (Jan 31 – Nov 23); dates not published. Rebuilt Dec 11 to remove page-footer text that had been read as part of client names."),
 "TN": ("partial", "Tennessee Bureau of Ethics and Campaign Finance iLobby", "Current 2026 registrations with registration dates. About 526 registrations withdrawn during 2026 are hidden by the public site (clients unknown); 55 lobbyists whose registrations were all withdrawn are listed without clients."),
 "TX": ("complete", "Texas Ethics Commission", "2026 registrations."),
 "VT": ("complete", "Vermont Secretary of State 2025–2026 lobbyist book", "Employment start and end dates per employer."),
 "WA": ("complete", "Washington Public Disclosure Commission open data", "Not for commercial use (RCW 42.56.070(8))."),
 "WI": ("complete", "Wisconsin Ethics Commission Eye on Lobbying", "2025–26 session; every licensed lobbyist's page re-read Dec 11 (764 lobbyists), with principal authorized and withdrawn dates and the lobbyist's firm or employer."),
 "WV": ("partial", "West Virginia Ethics Commission lobbyist directory (Dec 11, 2026 spreadsheet) and June–July 2026 employer directories", "2025–2026 cycle. Dates are not published. Pairs that ended between January and June 2026 may be missing."),
 "ME": ("partial", "Maine Ethics Commission lobbying disclosure site (mainelobbying.com)", "Lobbying years Dec 2025–Nov 2026 and Dec 2026–Nov 2027 (registrations filed by Dec 10). Principal lobbyists and lobbyist associates. Registration and termination dates are not shown publicly, and it is not stated whether terminated registrations stay listed."),
 "ID": ("complete", "Idaho Secretary of State Sunshine lobbyist data", "2026 lobbying year. Lobbyist registration date and employer termination dates as filed. Idaho does not record lobbying firms."),
 "AR": ("complete", "Arkansas Secretary of State Financial Disclosure lobbyist and client search", "2026 lobbying year. Client affiliation start and end dates; firm clients are listed under each of the firm's lobbyists."),
 "MS": ("partial", "Mississippi Secretary of State lobbying portal, Lobbyist Directory Search", "2026 registrations with filing dates. Terminations are filed as separate reports and are not included."),
 "DE": ("complete", "Delaware Public Integrity Commission, Public Integrity Reporting System API", "Lobbyist–employer links active at any time from Jan 1 to Dec 10, 2026, with start and end dates. Delaware registrations do not expire annually."),
 "SD": ("complete", "South Dakota Secretary of State lobbyist search (2026 export and registration detail pages)", "2026 private lobbyists with employer registration and withdrawal dates, plus public employee lobbyists for state agencies and tribes (no dates published for those)."),
 "UT": ("complete", "Utah Lieutenant Governor, Lobbyist lookup by Principal Organization", "Lobbyist–principal links active at any time from Jan 1 to Dec 10, 2026, with begin and end dates. Firm = the lobbyist's business organization."),
 "RI": ("partial", "Rhode Island Department of State Lobby Tracker", "2026 session lobbyist → firm → entity links, with relationship start and end dates from entity profiles where they match (about 90%). One lobbyist (William J. Murphy) could not be loaded because the state site returned an error."),
 "OK": ("partial", "Oklahoma Ethics Commission Guardian system", "Lobbyist–principal links for lobbyists active in 2026. Registration date is the lobbyist's 2026 registration filing date; principal-level start and end dates are not published."),
 "WY": ("complete", "Wyoming Secretary of State", "2025–26 and 2026–27 registration years. Registration date is the lobbyist's original registration date."),
}
TODO = {
 "AZ": "Arizona: site blocks automated download; needs browser export.",
 "IL": "Illinois: the Secretary of State's lobbyist search could not be reached; needs a browser export.",
 "NJ": "New Jersey ELEC: bot protection blocks automated download.",
 "CT": "Connecticut: filing app refuses automated connections.",
 "ND": "North Dakota: the FirstStop lobbyist search sits behind a security check; needs a browser.",
 "VA": "Virginia: the Ethics Council site could not be reached, and its public search sits behind a CAPTCHA; needs a person to open it.",
 "NH": "New Hampshire: the Secretary of State site blocks automated access; needs browser export.",
 "HI": "Hawaii: registrations are in the Ethics Commission's Salesforce portal, which renders only in a browser; needs a browser export.",
 "MT": "Montana: the public search refuses automated connections; needs a browser export.",
 "SC": "South Carolina: the list and compilation reports render only in a browser; needs a browser export.",
}
# Spending (compensation and expenditures) by state: (what the state publishes and what is included, gaps)
SPEND = {
 "AR": ("Arkansas Secretary of State Financial Disclosure, lobbyist activity reports", "Expenditures per transaction from 2026 monthly (General Assembly) and quarterly lobbyist reports, per client. Arkansas does not require lobbyists to report compensation."),
 "CA": ("CAL-ACCESS raw export (Secretary of State)", "Form 625 payments each lobbying firm received from each client; Form 635 and 645 quarterly totals for lobbyist employers. The same money can appear on both a firm's 625 and the client's 635; client totals here use the 635s and firm totals the 625s, so nothing is counted twice. Every report is placed in its calendar quarter of 2026. About 440 reports had mistyped period dates (for example 3026, 2036 or a two-year range); each was placed from its valid start date or, failing that, the quarter that had just ended when it was first filed, and the dates as filed are kept in its notes. Amendments filed in 2026 to reports for earlier years are left out."),
 "CO": ("Colorado Secretary of State open data", "Monthly income each professional lobbyist reports from each client, monthly lobbyist expenditures, and state agency lobbyist funds."),
 "DE": ("Delaware Public Integrity Commission (PIRS)", "Lobbyist quarterly expense totals per employer for 2026, for lobbyists registered in 2026 (the state's employer list also names past lobbyists; those with no 2026 registration and no 2026 spending are left out). Delaware does not require compensation to be reported."),
 "FL": ("Florida Lobbyist Registration Office compensation reports", "Quarterly compensation per firm and principal, legislative and executive branch, Q1–Q3 2026 plus Q4 reports already filed (Q4 is due Feb 2027). Amounts under $50,000 are filed as ranges and kept as filed."),
 "GA": ("Georgia Ethics Commission PeachFile", "Itemized lobbyist expenditures on public officers in 2026. Georgia does not require compensation to be reported."),
 "IA": ("Iowa Legislature lobbyist client reports", "Amount each client reports paying each lobbyist for July 2025 – June 2026 (filed by July 31, 2026). The July 2026 – June 2027 reports are not due until 2027."),
 "ID": ("Idaho Secretary of State Sunshine", "2026 lobbyist expenditures by category and client. Idaho does not require compensation to be reported."),
 "MD": ("Maryland State Ethics Commission activity reports", "Compensation and expenses per lobbyist and employer for the reports covering Nov 2025 – Apr 2026 and May – Oct 2026."),
 "ME": ("Maine Ethics Commission lobbying disclosure", "Monthly compensation and expenditures each lobbyist reports per client in 2026."),
 "NY": ("New York COELIG open data (client semi-annual reports)", "Compensation and expenses each client reports paying each lobbyist, January–June 2026. Jul–Dec reports are due Jan 2027. The bi-monthly lobbyist report feed did not respond and is not yet included."),
 "OK": ("Oklahoma Ethics Commission Guardian bulk download", "2026 lobbyist expenditures (gifts, meals, events) per lobbyist, with the client where given. The state file was last refreshed Oct 7, 2026. Oklahoma does not require compensation to be reported."),
 "RI": ("Rhode Island Lobby Tracker", "Agreed compensation rate on each 2026 lobbyist–client relationship, as text (not an amount paid)."),
 "TX": ("Texas Ethics Commission", "Compensation range per lobbyist and client from 2026 registrations, plus monthly activity report totals per lobbyist. Ranges are kept as filed."),
 "WA": ("Washington PDC open data (L2 monthly reports)", "Monthly compensation and expenses each lobbyist reports per employer, January–October 2026 and the November reports filed so far. Not for commercial use (RCW 42.56.070(8))."),
 "WI": ("Wisconsin Ethics Commission Eye on Lobbying", "Half-year lobbying expenditure totals each principal reports (includes compensation; not split by lobbyist)."),
 "KY": ("Kentucky Legislative Ethics Commission compensation and employer statement reports", "Compensation each legislative agent reported per employer per period, and each employer's statement totals, January–August 2026 (Sep–Dec is reported in January 2027). The employer totals include the agents' compensation; client totals here use the employer statements and lobbyist totals the agents' reports, so nothing is counted twice."),
 "OR": ("Oregon Government Ethics Commission EFS expenditure exports", "Quarterly expenditure totals for Q1–Q3 2026 reported by each client/employer (which include amounts paid to lobbyists) and by each lobbyist. Q4 is due January 2027."),
 "NE": ("Nebraska Clerk of the Legislature quarterly reports of principals and lobbyists", "April–June 2026 quarterly reports by principal, with each lobbyist's compensation received and each principal's lobbyist compensation paid and other expenditures. The Clerk publishes only the current quarter's file, which was April–June 2026 (printed Aug 13, 2026) when collected; the principal and lobbyist rows can describe the same payments."),
 "MA": ("Massachusetts Secretary of the Commonwealth Lobbyist Public Search", "Compensation each lobbyist or lobbyist entity disclosed from each client on its 2026 reports filed so far (January–June 2026; the July–December report is due January 15, 2027), from the 2026 account summaries. Expenditures are not yet included."),
 "AK": ("Alaska Public Offices Commission Lobbyist Directory", "Compensation terms filed on each 2026 registration (rate or fee and type), as text. Amounts actually paid, from monthly lobbyist and quarterly employer reports, are not yet included."),
 "OH": ("Ohio JLEC expenditure searches (CSV exports)", "Itemized and non-itemized agent expenditures (gifts, meals, events) on 2026 activity reports, all branches. Ohio does not require compensation to be reported; the Sep–Dec 2026 reports are due January 2027."),
 "PA": ("Pennsylvania Department of State quarterly expense reports (Expenses export)", "Total lobbying cost on each 2026 quarterly expense report (Q1–Q3; Q4 is due Jan 2027), mainly by principals, with the direct, indirect and gift parts as filed. Compensation is not reported separately; it is part of direct communication costs."),
 "IN": ("Indiana Lobby Registration Commission activity reports", "Compensation and expenditures from each compensated lobbyist's activity report per client and each employer's activity report, for the first (Nov 2025 – Apr 2026) and second (May – Oct 2026) periods of registration year 2026; latest version of each report. An employer's report and its lobbyists' reports can cover the same payments."),
 "LA": ("Louisiana Board of Ethics expenditure report search", "Itemized lobbyist expenditures on public servants and group events from monthly reports, January 2026 on. Louisiana does not require compensation to be reported, and the reports do not name the client for each expenditure."),
 "SD": ("South Dakota Secretary of State lobbyist registration pages", "Each 2026 lobbyist and employer expense report filed, linked to the state's copy. The state publishes these only as scanned documents, so amounts are not entered."),
 "UT": ("Utah Lieutenant Governor lobbyist disclosures", "Quarterly expenditure totals each lobbyist reported for 2026, with the itemized expenditures. Utah does not require compensation to be reported, and the reports do not name the principal."),
}
SPEND_TODO = {
 "MO": "Missouri lobbyists file monthly expenditure reports, published one report at a time on each lobbyist's page; not yet added.",
 "AL": "Quarterly lobbyist reports are filed as individual PDF forms; not yet added.",
 "KS": "The Public Disclosure Commission publishes lobbyist expenditure summaries as PDFs months after each period; none for 2026 were posted when this was collected, and the state's search tool holds only older years.",
 "MN": "Principal reports for 2026 are due March 2027. The 2026 lobbyist disbursement reports are available only through the Campaign Finance Board's report viewer, which could not be used here.",
 "MS": "Lobbyist and client reports are published as PDFs; not yet added.",
 "NC": "2026 expense reports are individual filings on each lobbyist's and principal's page; the state's compilation for 2026 is published after the year ends (the 2025 compilation is the latest).",
 "NV": "Nevada lobbyists report expenditures only for months the Legislature is in session. There was no session in 2026 (the 2025 special session was in November 2025), so there are no 2026 reports.",
 "TN": "Employer disclosure reports (compensation in ranges); the state's search site was down for maintenance when this was collected.",
 "VT": "The Secretary of State's compensation and expenditure search is an interactive app that could not be read automatically; not yet added.",
 "WV": "Lobbyist activity reports are published as individual documents; not yet added.",
 "WY": "The state's lobbyist data download contains no expenditure data.",
}
# how each state's spending reports are dated, where it is not simply monthly, quarterly or half-yearly
SPEND_CADENCE = {
 "AK": "Registration terms for 2026 (rates and fees as text, no amounts paid)",
 "DE": "One period: Jan 1 – Dec 31, 2026",
 "IA": "Fiscal year: Jul 1, 2025 – Jun 30, 2026",
 "IN": "Nov 1, 2025 – Apr 30, 2026 and May 1 – Oct 31, 2026",
 "MD": "Nov 1, 2025 – Apr 30, 2026 and May 1 – Oct 31, 2026 (some reports start later)",
 "OH": "Four-month periods: Jan–Apr, May–Aug, Sep–Dec 2026",
 "RI": "Registration year 2026 (compensation rates as text, no amounts paid)",
 "TX": "Monthly expenditure reports; compensation filed as ranges for the registration year",
 "KY": "Monthly Jan–Apr 2026, then May 1 – Aug 31, 2026",
}
cov = []
for c, n in S:
    if c in INFO:
        st, src, note = INFO[c]
        e = {"code": c, "name": n, "status": st, "source": src, "note": note}
        e["spend_source"], e["spend_note"] = SPEND.get(c, ("", SPEND_TODO.get(c, "Not yet added.")))
        if c in SPEND_CADENCE: e["spend_cadence"] = SPEND_CADENCE[c]
        cov.append(e)
    else:
        cov.append({"code": c, "name": n, "status": "pending", "source": "", "note": TODO.get(c, "Not yet collected.")})
json.dump(cov, open(sys.argv[1], "w"), indent=1)
print(sum(1 for x in cov if x["status"] != "pending"), "states with data")
