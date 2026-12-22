# Changelog

Versions mark changes to the code and the site, not data updates: the data are
refreshed twice a day between versions. Each tag is a snapshot of the code and
of the data stored on that date (`data/vintages/` keeps every published value).
Numbering: minor versions (1.1, 1.2) add cards or features; patch versions
(1.0.1) fix errors.

## Unreleased

Changes since the last release, recorded as they are made. At the next release this
section becomes its notes.

### Added

- GDP: a per-capita view on the GDP card ("Per capita" next to "Quarterly, since 2004" and
  "Since 1993"): real GDP in constant 2004 pesos per person, seasonally adjusted, original and
  since 1993. Population is INDEC's 2022-census estimates and projections (1 July of each year,
  interpolated to mid-quarter); before 2022 it follows the Maddison Project's population growth,
  chained back from INDEC's 2022 level. Methodology: #gdp-per-capita.
- Fiscal: US Treasury swap line with the BCRA (new card at the end of the page). The ceiling of the
  Exchange Stabilization Agreement, what is drawn at month-end and the pesos the ESF holds, read
  from every ESF monthly statement since September 2025 (`pipeline/sources/esf.py`, `data/tables/esf/statements.csv`), with a sourced timeline of the
  official statements (`data/manual/us_swap_events.csv`). A statement reporting a drawing raises a
  warning. Methodology section "US Treasury swap line with the BCRA".
- IMF Program: a "Where the Program Stands" card with links to the latest IMF documents and the
  next dates (board meeting, test dates, reviews; `data/imf_program/calendar.csv`), and status
  colors across the page: green met, red not met, amber to be assessed, gray where the IMF printed
  no status (also on the IMF's outcome dots in the two estimate charts).
- IMF Program page (Public Sector). Argentina's 2025 Extended Fund Facility: every quantitative
  target at every test date (first-review target, second-review revision, adjusted target,
  outcome and the IMF's status as printed), the 19 structural benchmarks with their status, and
  the schedule of reviews and disbursements, in hand-kept files with page references
  (`data/imf_program/`). Two estimates between reviews, labelled as the Monitor's and not the
  IMF's assessment, each tested against the IMF's reported outcomes before publishing: net
  international reserves under the program's definition (-12.0 and -10.5 against the IMF's -12.1
  and -10.5 for end-2025 and end-March 2026) and the federal primary balance (exact for 2025;
  4,564 against 4,427 for end-March 2026) (`pipeline/imf_program.py`).
- Banks: Reserve Requirements: How Banks Meet Them. The peso reserve requirement and what banks
  hold against it (current accounts at the BCRA, LELIQ until 2024, Treasury bonds bought at primary
  auctions), % of peso deposits, monthly since October 2018. From the BCRA's monthly monetary
  report (table "Requerimiento e Integración de Efectivo Mínimo"): 94 months read from 127 past
  reports, each month from the latest report that has it, kept with its source in
  `data/manual/bcra_reserve_requirements.csv`; the update reads each new report
  (`pipeline/sources/bcra_imm.py`). In October 2026 Treasury bonds were 34.3% of peso deposits
  against a requirement of 31.2%.
- Poverty and Indigence: poverty with the 2017/18 spending survey (Monitor estimate). INDEC's
  method for the poverty line (Metodología 22) applied to the ENGHo 2017/18 microdata instead of
  the 2004/05 survey INDEC still uses: the reference population (percentiles 29-48 of income net
  of rent) spends 33.2% on food against 38.4%, so the inverse Engel coefficient is 3.01 against
  2.52 in May 2018 (Equilibra: 33.4%). Regional coefficients updated monthly with INDEC's CPI by
  region and division (the same update reproduces INDEC's official coefficient within about 1%),
  applied to the EPH microdata as in the nowcast. H1 2025: 40.3% against INDEC's 31.5%.
  Indigence unchanged. Shares in `data/manual/engho1718_reference_shares.csv`, from
  `scripts/engho1718_engel.py`; methodology section "Poverty with the 2017/18 spending survey".

### Changed

- Population after 2022 now comes from INDEC's 2022-census projections (about 0.2% a year)
  instead of the Maddison release's last growth rate (0.52% a year), in the presidency table's
  GDP per capita and the long-run card's extension. Milei's annualized GDP per capita growth goes
  from 0.9% to 1.2%; Alberto Fernández's from 0.2% to 0.3%; earlier terms are unchanged.
- Fiscal: Financial Balance: Cash, Accrual and Operational no longer shades presidential terms
  behind the lines. A "Presidential terms" toggle (off by default) draws a dotted line at each
  change of president, with the names in their party's color.
- IMF Program: third-review staff report (Country Report 26/317). End-March and end-June 2026
  outcomes and statuses as printed (end-June: primary balance missed by ARS 574 billion, waived;
  social assistance coverage missed; reserves met by US$3.9 billion; net domestic assets met),
  targets modified at the third review (a new "target_third_review" column; the table shows the
  latest revision), the IFRS benchmark marked not met and reset to end-June 2027, the 2027
  budget and tax-data benchmarks met, two new benchmarks, the fourth review available from
  March 31, 2027, and the report in the calendar.
- IMF Program: third review completed by the Executive Board on 15 December 2026 (Press Release
  26/412). The about US$900 million purchase is marked disbursed (about US$16.7 billion to date);
  end-June 2026 net reserves marked met (substantially exceeded) and the primary balance not met
  (waiver approved); the other end-June performance criteria marked met, since the primary balance
  was the only one waived. Outcomes and the indicative targets wait for the staff report.
- Poverty and Indigence: a second switch, Poverty | Indigence, next to Persons | Households (four
  views). The indigence view for persons has the same alternatives as poverty: CEDLAS's comparable
  series and the UCA-ODSA survey (both from the files already kept, which carry indigence) and the
  monthly nowcast. A switch can now have several dimensions (`switch.dims` in the registry).

### Fixed
- Balance of payments and international investment position: both now come from INDEC's own
  workbook (cin_QUARTER_YYYY.xls) on release day, ahead of datos.gob.ar, which stays as the
  fallback. The third quarter of 2026 (current account surplus of US$790 million) was missing
  after INDEC's December 22 release.
- Labor: the EPH rates (activity, employment, unemployment, underemployment) now come from
  INDEC's own file (cuadros_eph_informe_MM_YY.xls) on release day, ahead of datos.gob.ar,
  which republishes them days late. The third quarter of 2026 (unemployment 8.3%) was
  missing after INDEC's December 18 release.
- Home page "New data" and the releases feed listed a card with a new month when only one of
  its inputs had one: on 11 December the budget table, the adjusted balance, interest on the
  debt and the CER adjustment were announced as November 2026 (the Secretaría de Finanzas lines
  had November) while their charts end in October, waiting for Hacienda's November accounts. A
  card is now listed only for a period its chart shows.
- Charts: hiding a line from the legend now also removes its latest-value label (or dashed line),
  and the marks for the remaining lines are redone.
- Page counts go to the GoatCounter site meant for the Monitor (`argentina`); since October 20
  they had gone to `ncachanosky`, which nobody was looking at. The earlier counts stay there.

## 1.3.0 (2026-12-04)

Two new pages and a set of new measures. **Long Run** puts Argentina's GDP per capita since 1820
against the world (Maddison Project) and gathers the long series, with a table of the economy under
each presidency since 1983. **International** compares Argentina with about 195 countries (IMF World
Economic Outlook and World Bank), with regional and monetary-regime groups. New measures: a monthly
**poverty nowcast** (the Monitor's replication of González-Rozada's method on INDEC's microdata), a
**probability of recession** with its real-time track record, **revision trackers** for GDP and
EMAE, **inflation surprises** against the REM, **how broad inflation is**, **breakeven inflation**
from Treasury auctions and **what moved the real exchange rate**. To use and share the data: a
**Data** page with stable links to every file, a **Code** button (Python, Stata, R), **RSS feeds**,
and ready-made images (the quarter in data, release cards). Behind the scenes, INDEC's release
calendar is now read automatically and lasting warnings open a GitHub issue.

### Added

#### New pages

- Long Run page: GDP per capita since 1820, Argentina and the world, from the Maddison Project
  Database (releases 2023, 2020, 2018 and 2013, the latest by default; a second release can be
  drawn for comparison). Views: level (log scale), world percentile (share of countries or of
  world population poorer than Argentina; all countries with data, or fixed samples with data
  since 1950 or since 1913) and relative to selected countries and regions (Western Europe 12,
  Latin America); optional base year = 100. Sixteen numbered events of Argentina's economic
  history. Argentina extended past 2022 with INDEC's real GDP growth (dotted). Original
  sources listed for the countries drawn, as the releases' citation policy asks. Five long series
  moved here from other pages, in menu order: trade since 1910 (from International Trade),
  consumer prices since 1943 (Prices), Central Bank financing of the government, two cards
  (Money & Central Bank), and the minimum wage since 1965 (Labor). Their old pages end with a
  line pointing to Long Run, and old links to them (/prices/#ind-cpi_long) go to their new
  place. Registry: `also_on` can show a card on a second page; `see_also` adds a pointer to a
  page.
- Long Run: The Economy under Each Presidency, a table of sixteen measures (inflation, GDP per
  capita, real wages and the minimum wage, unemployment, poverty, the real exchange rate, the
  exchange-rate gap, reserves, country risk, the primary balance, economic freedom, V-Dem) for
  each term since December 1983, from the cards' own data and the site's term convention (the
  handover month belongs to the outgoing president, explained in the card's note). No score,
  ranking or colors. Each row links to its card. Methodology: "The economy under each presidency".
- Long Run: a Table view on the GDP per capita card: Argentina's GDP per capita and world rank in
  benchmark years (1870, 1913, 1929, 1950, 1975, 2000, 2015, the release's last year, and the
  latest year of the INDEC extension), as % of nine comparison countries or regions, each column
  chosen from a menu; or levels. Shares the card's release selector; years are tagged with the
  chart's numbered events.
- International page: Argentina against every country covered by the IMF's World Economic Outlook
  and the World Bank (about 195), annual: growth, GDP per capita (PPP), inflation, investment,
  general government revenue, expenditure, balance and debt, current account, trade openness, FDI,
  unemployment, Gini, and an institutions section (economic freedom, V-Dem, Social Mobility Index).
  IMF projections dashed. Compare with a region, sub-region or bloc (its median and largest
  economies, any country addable); the choice applies to every card. A snapshot table at the top;
  each card also ranks the group for a chosen year. New sources: IMF SDMX API, World Bank API;
  the EFW, V-Dem and SMI adapters also write all-country tables.
- International page: monetary-regime groups, dollarized economies (Panama, Ecuador, El Salvador;
  each member's line, no median) and Latin American inflation targeters (Brazil, Chile, Colombia
  1999; Mexico 2001; Peru 2002; Uruguay 2007). A country counts in a regime group only from its year
  of adoption; before it, its line is dotted.
- International page: each chart's summary line gives Argentina's value (with the IMF's projection
  for the next year), its rank in the chosen group and the group median; the charts now have a PNG
  download (over time, or the ranking: up to 41 bars, centered on Argentina in large groups).
- International page: the y axis fits the years shown (Brazil's early-1990s inflation no longer
  flattens the "Since 2000" view).
- International: general government revenue, expenditure and balance share one card with a switch;
  the view, range, year and added countries carry over between them.
- Data page (/download/, in the menu as "Data"): every chart's CSV and JSON with stable links,
  grouped by page, with source, frequency and latest observation; a catalog of every chart and
  every stored series (catalog.json); one-download archives of all the data (all_data.zip) and of
  every revision history (vintages.zip), rebuilt at each update. A stated promise that the file
  addresses stay stable.

#### Activity and GDP

- Monthly Activity: Probability of Recession (EMAE-based, Monitor estimate), below the EMAE
  card. A two-regime Markov-switching model of the seasonally adjusted EMAE's three-month
  growth (switching mean, common variance, 2020 outliers), shown as the real-time track record
  (re-estimated each month since 2008 on data up to that month) and today's full-sample
  estimate. Shaded: recessions dated on EMAE with the Bry-Boschan rule; outlined: a decline too
  recent to date. The card says what "recession" means here (a regime of falling activity, not
  two quarters of falling GDP), its track record (a median of four months of data to signal a
  recession, two to signal its end; one false month since 2008) and a cross-check from a factor
  model of EMAE, industry, construction and registered employment. New methodology section.
  Re-estimated only when EMAE changes; statsmodels added to the requirements.
- Recession probability: the real-time line is now the model as it read when each EMAE
  release came out, estimated on that release's data as published (since August 2016), each
  reading kept as it was. Its track record (a median of five months of data to signal a
  recession and three to signal its end, none missed, four false months) replaces the
  earlier one, which re-estimated the model on today's revised data and flattered it.
- Recession probability chart: a switch shades any of four measures (Bry-Boschan turning points,
  two quarters of decline on calendar quarters or monthly rolling, probability above 50%), with a
  table comparing them on a common sample. Quarterly GDP gets the two-quarter switch and spell table.
- Revision tracker: "How Much GDP Gets Revised" (GDP page) and "How Much EMAE Gets Revised"
  (Monthly Activity). First print against today's figure for every quarter or month since
  mid-2016 (q/q or m/m seasonally adjusted, or y/y original), one period's path across
  releases, and the average size and direction of revisions and the sign changes. GDP from
  all 41 releases of INDEC's national-accounts workbooks since September 2016, read once
  (`pipeline/gdp_vintages.py`, stored in data/manual); EMAE from the 121 archived reports;
  later releases from the series the update stores. New methodology section.
- "Revisions" button on the EMAE and GDP charts: every earlier version of the seasonally
  adjusted series as faint grey lines (dots on growth charts), from the archived releases the
  revision trackers use (124 EMAE versions, 38 GDP) plus the versions the Monitor stores, and
  the two-quarter rule in real time: each release whose last two complete quarters both fell,
  the growth then and now, and whether both still fall (7 of 10 tested signals for each series;
  EMAE about a month ahead of GDP). Registry `revisions`; `pipeline/revisions.py`; methodology
  section `#real-time-signals`.
- Tracking the current quarter: before GDP is published, an error bar on the quarter in
  progress and a line saying how close INDEC's first GDP print has landed to the EMAE bar
  with as many months published (two quarters in three, nine in ten), from the archived EMAE
  releases since 2016 (about ±1.0, ±0.8 and ±0.4 points with one, two and three months). A
  factor-model nowcast was tested and did no better against the first print, so it was not
  added. The card's summary line is now translated on Spanish pages.
- EMAE: a toggle shades spells of two or more quarters of falling seasonally adjusted activity
  (the two-quarter rule), on calendar quarters or on rolling quarters month by month (when the quarter ending in month t
  and the quarter before both fell, the six months t-5 to t are shaded), with the
  spells listed under the chart, with summary statistics (number of spells, share of months,
  median length, longest, shortest, deepest and mildest; the spell under way apart) and a table of
  every spell's length and fall (quarterly averages, from the quarter before to the lowest quarter
  inside) and its recovery (the first quarter back at the pre-spell level and how long after the low,
  or not before the next spell). Methodology: under the recession probability.

#### Prices

- How Broad Is Inflation (Prices): the share of about 160 CPI item-region pairs (the finest
  groups and classes in INDEC's regional breakdown, `serie_ipc_aperturas.csv`) whose monthly
  inflation is above their own previous-twelve-month average, above 2%, or above zero, monthly
  since 2017. New source adapter `ipc_diffusion`. Methodology section `#inflation-diffusion`.
- Inflation Surprises (Prices): monthly CPI inflation, headline and core, minus the REM median
  for the same month, both at one decimal, as bars coloured by sign, since 2019. Summary: the
  latest surprise, the last twelve months by sign, the average surprise (bias) and its average
  size (accuracy). Registry `level_bars`; formula function `r1` (round to one decimal);
  methodology section `#inflation-surprises`.
- Inflation Priced in Treasury Auctions (Prices): breakeven inflation from fixed-rate and
  CER-linked instruments of similar maturity placed on the same date (yearly placements file,
  and the auction announcements after it), against the REM's twelve-month median and the
  inflation that followed. New series `fin:col|be_infl`; pairs in
  `data/tables/finanzas/breakeven_inflation.json`. Methodology section `#inflation-breakeven`.
- Prices: goods and services. INDEC's national CPI for goods and for services (inflation, with a
  switch to the price of services relative to goods, a rough inside-the-basket gauge of the real
  exchange rate that also moves with regulated tariffs). New series from datos.gob.ar.
- Prices: a year × month view of the CPI (switch on the CPI card): monthly, year-to-date or 12-month
  inflation for headline, core, regulated and seasonal prices, shaded on a log scale, with each year's
  December-to-December inflation (year to date for the current year) and its average monthly rate
  (geometric mean).
  CSV of the view. New card kind `year_month`.
- CPI data table: a fixed table of the headline's monthly, year-to-date and 12-month inflation,
  the same whatever the chart shows; oldest month first (it opens at the latest months), with
  a rule at each year change. Other cards can opt in with `data_table` in the registry.

#### Money, exchange rate, trade and fiscal

- What Moved the Real Exchange Rate (Exchange Rate): the twelve-month log change of the
  multilateral real exchange rate split exactly into the peso against the dollar, US minus
  Argentine inflation (the BCRA's US bilateral index net of the nominal rate) and the other
  partners against the US (multilateral net of the US bilateral), monthly since 2003, as stacked
  bars with the total as a marker. Contributions cards accept `signed` with a custom `suffix`.
  Methodology section `#fx-rer-sources`.
- Money and Banking: "Money Growth and Inflation", twelve-month growth of base money and private M2
  next to CPI inflation, with a switch that shifts money growth 6 to 24 months forward. Descriptive:
  no fitted line. New display option `lag_shift`.
- International Trade: commodity prices. The BCRA's export commodity price index (IPMP, weighted by
  Argentina's exports) and its three groups, in dollars or in real terms (one card with a switch),
  and world benchmark prices from the IMF (soybeans, soybean meal and oil, corn, wheat, beef,
  Brent, natural gas in the US and Europe). New sources: the BCRA's IPMP workbook and the IMF's
  Primary Commodity Prices.
- Treasury Auctions and Placements: an "Auction by auction" view, the new default. From the
  Finance Secretariat's results announcement of each cash auction (new parser
  `pipeline/sources/auctions.py`; history kept in `data/tables/finanzas/auctions.json`, from
  April 2026): the last twelve auctions by type of instrument, the yields by maturity against
  the previous auction (fixed rate, CER, TAMAR, dollar-linked), the weighted maturity, the share
  of offers accepted, and tiles for the auction chosen. The announcements also fill the
  placements table, marked preliminary and dated by auction, until Finanzas posts the next
  yearly file (November was missing: the file runs to October 30). Methodology section
  `#treasury-auctions`.
- Overlay charts mark the points of a series with many gaps (auction breakevens, here and on
  Expected and Actual Devaluation), so isolated months show.
- Fiscal: the National Budget card (renamed from "Month by Month") gains a Year by year view: each
  line for every calendar year since 2015 and the latest twelve months, as % of GDP, real change on
  the previous year, or millions of pesos, including the Monitor's adjustments. Registry option
  `year_table` for statement cards.

#### Labor and social

- Poverty nowcast, on the poverty chart: poverty and indigence for six-month windows every
  month, shown at each window's first month (so the January and July windows are INDEC's
  semesters), the Monitor's replication of Martín González-Rozada's (UTDT) nowcast as documented
  by the World Bank (Arakaki, Rodríguez Chamussy and Vezza, 2020). INDEC's definitions on the EPH
  microdata, which a new adapter (`pipeline/sources/poverty_nowcast.py`) downloads each quarter
  from Q2 2017 into `data/tables/poverty_nowcast/eph/`, checking on every update for quarters INDEC
  re-issues (ETag and size) and downloading those again; INDEC's monthly baskets; up to two
  quarters past the latest microdata, incomes projected by decile from their latest growth and
  the change in wage growth. INDEC's semesters reproduced within about 0.3 points; against
  González-Rozada's published figures for 2024-26, a correlation of 0.94. Methodology section with
  links to his page and repository. On half-yearly charts, a series observed in other months is
  drawn as a rolling window, labelled with its six months.

#### Institutions

- Institutions: the Latin American Left-Leaning Populism Index (Cachanosky, Bastos and Padilla,
  V2025.1), 22 countries, 2000-2019. Three views: over time (any measure, Argentina and chosen
  countries, regional median), a map of the region by year with a year slider and Play, and a
  country's policy path (economic against institutional populist policy, colored by head of
  government). Hover shows each year's head of government (added from public records) and party.
  The card states that the site's editor is one of the index's authors.
- Radar view on Economic Freedom by area, V-Dem (six indices) and Confidence in Government
  (five dimensions): a Lines/Radar switch draws the components on one web for a chosen date
  against a comparison date, by default the last observation of the previous presidency, with
  the largest gain and loss in the summary line; PNG and CSV export the web. Registry `radar`
  (axes, scale, short labels, inverted axes). Methodology section `#radar`.
- Economic Freedom radar: compare Argentina with another country or the Latin American median in
  the same year (14 countries and the median; the default), as well as with another year. The
  summary line gives Argentina's summary rating and world rank and the areas with the widest
  lead and gap; the legend shows each summary rating. Registry `radar.peers`, `radar.rank`,
  `radar.summary`; export adds `radar_peers` and `radar_rank`. The radar PNG puts the legend
  under the web.

#### Sharing and using the data

- The quarter in data: one image a quarter with eight tiles (inflation, EMAE, the ex-ante real
  interest rate, real wages, the BCRA multilateral real exchange rate, the primary balance,
  gross reserves with net reserves, country risk), each with its value, an arrow for the
  direction of the change, the same measure a quarter earlier, a two-year line with the quarter
  shaded and its first and last values labelled, and its own period. The real exchange rate
  tile states the quarter's real appreciation or depreciation against the official dollar's
  change and the quarter's inflation, and the CCL gap. A QR code to the site and a "data as of"
  date. Square and portrait, English and Spanish, with a post and an image description (alt
  text) (`pipeline/quarter_card.py`), listed on About. An edition is marked provisional until
  the 25th of the second month after the quarter (once the EMAE and wages for its last month,
  the slowest series, are out); the first
  build from then on freezes it in `data/social/quarter/`, which the workflow commits, and past
  editions stay on About as an archive.
- Release cards: an image and a ready-to-paste post for the latest release of five series
  (monthly inflation, EMAE, quarterly GDP, the Economic Freedom of the World rating and the
  national budget's monthly balance), in English and Spanish, wide (1200 × 675: X and link
  posts on LinkedIn and Facebook) and square (1080 × 1080: feed posts). Drawn by the build from
  the charts' own data (`pipeline/release_cards.py`, in the site's fonts), so they update with
  each release; listed on About under "Release cards". The Economic Freedom card plots Argentina's summary
  rating against the Latin American median since 2000, in the same layout as the others.
- A flyer and images to share the Monitor, in English and Spanish, linked from About ("Share
  the Monitor"): a one-page PDF (US Letter in English, A4 in Spanish) with what the Monitor
  covers, what sets it apart and a QR code to the site; and post images for X (1200 × 675),
  LinkedIn and Facebook links (1200 × 630) and feed posts (1080 × 1080, 1080 × 1350), with
  the long-run GDP per capita chart. They describe the Monitor, not its latest figures, so
  they do not go stale with each release. Built from HTML with `tools/promo/build.py`.
- RSS feeds, in English and Spanish: a weekly summary every Monday at about 07:30 Buenos Aires
  time (`feed.xml`: last week's new data grouped by page, with the latest m/m and y/y changes
  where the home table has them, the cards that are late, and the coming week's releases) and
  one item per release (`releases.xml`). Linked in each page's header for feed readers and in
  the footer. Links carry `?ref=rss`, so visits from the feeds show in the site's analytics.
- "Code" button on every card with an "All data" file: Python (pandas) and Stata lines that
  load the file straight from the site, with the date parsed and, in Stata, set as a monthly,
  quarterly, yearly or daily time variable (`tsset`). Spanish pages load the English file, so
  variable names stay the same. The manifest now lists each card's frequency and units.
- "Code" button: R alongside Python and Stata. Base R `read.csv` (column names kept as
  published), the date as `Date`, and for monthly, quarterly and yearly data a `ts` object with
  any missing periods filled with NA (the five-yearly EFW years before 2000, for instance);
  `jsonlite` for the few cards whose data come as JSON.
- PNG downloads follow the site's theme: in dark mode the image comes out dark.
- Exported PNG charts carry the Economic Order logo next to the credit line (bottom right).

#### Behind the scenes

- INDEC release calendar read automatically. Each update reads INDEC's calendar PDFs for the
  current and next semester (`calendario_{1|2}semYYYY.pdf`) and merges the dates of the releases
  the site follows into `registry/releases.yaml`: a date INDEC moves replaces the old one for the
  same period, and the file's comments are kept (`pipeline/sources/indec_calendar.py`). The "no
  upcoming release" warning now only fires when INDEC has not posted the next calendar.
- Lasting warnings go to the alert issue. Warnings the update and the build print for a person to
  act on (a release calendar that ran out, the BCRA repo line the repo file does not explain, the
  BCRA or INDEC calendar not read) are recorded with the time first seen in `data/warnings.json`
  (`pipeline/notices.py`); after 48 hours they are listed in the "data-alert" issue, which closes
  once they clear. The alert step now runs after the build.
- Monthly report draft: each section ends with the Monitor's summary line for its card, computed by
  the same rules as the site (new `pipeline/summary.py`, a Python port of the summary line and the
  two-quarter rule, with tests). The activity section reports the two-quarter rule (calendar and
  monthly rolling), and whether INDEC's GDP confirms it or when GDP is due; the EMAE chart shades
  two-quarter declines.

### Changed

- Net reserves: the check that compared the BCRA's weekly repo line with the hand-kept repo file
  no longer raises a GitHub alert, only a note in the run log. The line also carries other dollar
  items (USD 0.7-3.4 bn above the bank repos since 2024) and moves by more than USD 500m in about a
  third of months with no repo news, so it cannot verify the file; the card's note says so. The
  November 2026 move (+USD 725m) had no new repo behind it: the bank repo is still USD 6 bn to
  September 2028, and the BIS credit-line draw at the end of November is in the international
  agencies line, which net reserves already deducts.
- Charts: the latest value by the number of lines shown. One or two lines: a dashed line back
  to the y-axis with the value by the axis ("Latest: ..." with one line); a line that stopped more
  than a year before the other gets none. Three or more lines: the value at each line's end, in
  its color, so it stays by its line and shows where each one stops. Bars: none.
- Summary line on most charts: three numbers chosen by rule from the kind of series shown (flows:
  total over the range, latest vs. a year earlier, this year's average vs. last year's; rates:
  latest, a year earlier or the 12-month change, average of the current presidency; levels:
  latest, change over the range, change since the current president took office), recomputed
  with the range and view; marked breaks start totals and changes. Per-card overrides in the
  registry (`stats`). The same numbers are tiles in the PNG download. Downloads also highlight
  the latest bar (single-series bar charts, with values on the bars up to 25 bars) and mark the
  last point of each line with a dot and its value. Methodology: "Summary line and chart tiles".
- Phone legends behind a button. On screens up to 600 px, a chart whose legend would wrap past one
  line starts with it hidden behind a "Series (n)" button above the plot, so the plot keeps its
  height; the button shows and hides it. Exports keep the full legend.
- Poverty and Indigence: a Persons / Households switch. Persons shows INDEC's poverty and
  indigence with the alternatives (CEDLAS, UCA, the monthly nowcast); Households, INDEC's
  household rates (new card `poverty_households`, in the same place).
- Eleven pairs of related cards share one card with a switch: capacity utilization (total, by
  industry), GDP (quarterly, since 1993), banks' public-sector exposure (system, by bank
  group), concentration (ten largest, HHI), real and dollar wages, Central Bank financing of the
  government (share of assets, real pesos), exports and imports (level, growth), trade prices
  (exports, imports), spending and revenue drivers, and debt / GDP (ratio, why it changes).
- Institutions: the V-Dem cards are one card with a View menu: Argentina's six indices, or any
  one index for Argentina and the comparison countries (electoral democracy and legislative
  constraints on the executive are new in this view). The economic freedom cards are likewise
  one card: the summary rating by country (with Argentina's rank), Argentina's summary and five
  areas, or any one area by country (new). Switching views keeps the time range and the
  countries shown. V-Dem lines now break at missing years (no legislature under military rule)
  instead of joining across them. Links to the old cards still open the right view.
- Economic freedom and V-Dem cards: Argentina's line in one color by default; "Color by president" turns the
  presidency colors on (and stays on across the card's views). Registry option `term_toggle`.
- Fiscal: "Interest on the Debt, Paid and Capitalized" and "Interest Paid by the Treasury and
  the Central Bank" are now one card, "Interest on the Debt: Treasury and Central Bank"
  (`fiscal_interest`), since 2018: bars for the Treasury's interest paid and capitalized and
  the BCRA's interest on its liabilities, the total, a dashed line for the Treasury alone and
  the dotted real component of capitalized interest. Links and embeds of the old card
  (`fiscal_interest_consolidated`) open the new one. Derived formulas gain `since(x, date)`.
- Country risk: Argentina's spread is now shown by default against the median of ten other
  Latin American countries (EMBI Global Diversified, daily from 2007); each country can still
  be added. Chart downloads: a legend too long for one line (presidency colors, many countries)
  now goes under the plot instead of running into the subtitle; levels use the card's digits
  ("Latest: 1,070", not "1,070.0").
- Every monthly chart declares its timing (registry `timing`: flow, average, stock, survey,
  survey_end), and the handover rule follows from it; a test fails when a monthly chart lacks one.
- Presidential terms on survey charts: a handover month counts for the incoming president when the
  survey was fielded after the inauguration (registry `handover_incoming`). UTDT confidence in
  government and consumer confidence: December 2023 (fielded Dec 11-15) now counts for Milei, not
  Alberto Fernández; REM expectations: every handover month counts for the incoming president.
  End-of-month stocks (BCRA balance sheet, banks' balance-sheet ratios, public debt, Treasury
  deposits): the handover month counts for the incoming president too. Flows and monthly averages
  keep the general rule.
- Where would the exchange rate be (two dates): the span behind the yearly productivity
  change reads in years and months ("10 years and 10 months") instead of decimal years.
- Registry: an `inputs` entry now sets its series' source and frequency also when a card of
  another source shows it.
- Small fixes: summary-table tooltips read "higher/lower than usual"; the header's last data check
  is in Buenos Aires time and says so, like the chart footers; a card's "Latest" is its main series'
  last observation, never a date scheduled ahead (the exchange-rate band, the announced minimum-wage
  steps); the language switch keeps the chart anchor; "FX market flows" and "Capacity utilization
  (UCII) by industry" in the English section names; the RER calculator exports PNG and CSV with the
  reference, dates and α; search matches whole-word beginnings and drops description-only hits
  when titles already give five or more.

### Fixed

- Trade by partner read again from INDEC's release tables. In November INDEC moved `ica_cuadros`
  to a long layout (year and month down the rows, monthly and cumulative blocks side by side) and
  put Brazil, China, the United States and India together in Cuadro 33; the reader handles both
  layouts (the old file stays a test fixture). Since Nov 19 those series had been filled from
  datos.gob.ar.
- Charts with several series cut every series at the last date of the main one, so a series
  that is more current was hidden at its end: the UCA's poverty survey for the third quarter of
  2026 (INDEC's latest is the first half) and the dollar futures in expected devaluation. Now
  each series runs to its own latest observation.
- Treasury placements: zero-coupon fixed-rate BONCAPs ("BONCAP/$/TASA CERO/…") were classed
  as CER-linked, because "CERO" contains "CER": about $15 trillion placed in 2024–2025 now counts
  as fixed rate in the composition, rollover and placements views, and those bonds no longer get
  a (meaningless) real yield.
- Radar view: it drew empty axes on the live site, because the site loads Plotly's basic bundle,
  which has no polar charts. The web is now drawn on plain axes (spokes, rings and labels drawn
  by the Monitor), so it works with the basic bundle, in dark mode and in the PNG.
- Phones: no page scrolls sideways any more at phone width (the navigation and each card's
  buttons wrap).
- Spanish pages: the note under each table by presidency, "present", bank ownership in the ten
  largest banks, the source "various" and several series labels were in English; the fiscal
  balance note lost its translation when the interest card was renamed.
- UCA-ODSA poverty (poverty card, "UCA" variant): added the third quarter of 2025 (36.3%,
  indigence 6.8%) and 2026 (43.4%, 9.8%, released on 2 December 2026); 2024 takes the UCA's
  revised figure (45.6% and 11.2%, first published as 49.9% and 12.3%), and the first
  publication is kept in the series' vintages.
- Release calendar: INDEC's dates for the first half of 2027 added (the warnings about cards
  with no upcoming release are gone).

## 1.2.0 (2026-11-12)

### Added
- Institutions: Conditions for Social Mobility, the Archbridge Institute's Social Mobility Index
  (2026 edition, 132 countries, data for 2024). Three views: a map of Latin America shaded by
  any of the index's ten measures (overall, three pillars, six sub-pillars), the ranking for
  the region or the world, and Argentina's profile by sub-pillar against the regional median,
  with the 25 components. Argentina: 5.75 of 10, 61st of 132, 10th of 21 in the region. The
  edition file is kept in data/manual; the update warns when Archbridge publishes a newer one.
  Framed as conditions for mobility, not mobility outcomes. A tile at the top of the
  Institutions page shows Argentina's score and ranks.
- Today's releases: on days with a scheduled release, a strip above the home dashboard names
  each one, its publisher and the month it covers, links to its chart and says whether the new
  figures are already on the Monitor ("Due today" / "On the Monitor"). Buenos Aires date; no
  time of day.
- BCRA release dates: the update now reads the BCRA's calendar of reports
  (bcra.gob.ar/calendario-de-informes) for the REM survey, the banking report and the FX
  market report, stored in data/calendar_bcra.json. They appear on the home page's "Coming up"
  list and on the release calendar page, with a publisher tag (INDEC or BCRA). They are not tied
  to cards' freshness tags, so they never mark a chart "Late".
- Last-value labels: line charts write each line's latest value just right of its last point,
  in the line's color, pushed apart when close (up to eight lines; none on bars or bands).
- Summary boxes on every dashboard page: Money and Central Bank, Banks, Exchange Rate,
  International Trade, Balance of Payments, Labor and Social, and Institutions now open
  with three or four boxes, like Activity, GDP, Prices and Fiscal.
- Monetary aggregates: the CPI's change over the same period as a dashed reference (a
  vertical line on the bars, a line on the chart), with a button to hide it. When the
  latest month has no CPI yet, the latest CPI month is used and named.
- Every card now carries an update status ("Up to date" in green; "Late" or "Stale" when
  not), including cards without an INDEC release calendar and cards with their own layout.
- Cards built from sources other than INDEC and datos.gob.ar files now also say where their
  data were read from and when they were last checked: the BCRA's API and files, A3
  Mercados, ArgentinaDatos, the REM, the Secretaría de Finanzas and the US Treasury. Cards with their
  own layout (futures curve, balance sheets, debt schedule, placements, REM revisions,
  tenure) show the line too (issue #3). The remaining cards now have it as well: bank
  archives, hand-kept files (linked on GitHub), the Fraser Institute and V-Dem files, and
  the cards the Monitor computes (monthly nominal GDP, EMAE turning points, seasonally
  adjusted EMAE by sector), which name the files they are built from.
- Country risk: Brazil, Chile, Colombia, Mexico, Peru and Uruguay drawn with Argentina on
  the same card (log scale), with Ecuador, Bolivia, Paraguay and Panama one click away.
  From the Banco Central de la República Dominicana's daily file of JP Morgan's EMBI Global
  Diversified subindices, since 2007; that file's Argentina column is also the fallback if
  ArgentinaDatos fails. The Latin America aggregate is left out because of breaks when
  countries enter or leave the index (issue #3).
- Three measures of inflation: 2Y and 5Y ranges.
- `python -m pipeline.update --only <source>` updates a single source (for local runs).

### Changed
- Institutions: simpler defaults for first-time readers. Consumer confidence opens with the
  national index only; Economic Freedom with Argentina and the Latin American median;
  V-Dem (Argentina) with liberal democracy only; the four V-Dem comparison cards with
  Argentina only. The other lines stay one click away.
- Last-value labels show two decimals for indices below 1 (V-Dem).
- Home table: every row now has a number in "Latest", in bold with its date below: the level
  where the series has one, otherwise the latest change in the view shown (m/m, q/q or
  y/y). On phones the sparkline column gives way so the latest month stays in view, and
  the group names (Activity, Prices...) stay visible when the table is scrolled sideways.
- Log-scale charts spanning less than three orders of magnitude label the axis at 1, 2 and
  5 times powers of ten instead of every unit, with finer steps (1,000, 1,200, 1,500...)
  when the window is narrow, such as two years of the exchange rate.

### Fixed
- Tracking the current quarter: marked "Late" although it had August's EMAE. The card is
  quarterly and its last quarter is dated by its first month (July), so the release check
  thought August was missing; it now uses the latest EMAE month.
- Dollar futures curve: did not load. A3 Mercados stopped sending the implied rate, and
  the missing values were written as NaN, which is not valid JSON. They are now null.
- CPI: the REM expectations disappeared in the "By presidency" view; they are now drawn
  in every view.
- Downloaded PNGs: a long source note ran into the "Argentina Economic Monitor" brand in the
  bottom-right corner (48 of 141 cards). The note now wraps to the space left of the brand
  and the bottom margin grows to fit. On Spanish pages, "Latest observation" in the note
  is now translated, and log-scale exports get the same tick labels as the page.
- Real exchange rate (ITCRM and bilateral indices): the BCRA renamed its workbook
  (ITCRMSerie.xlsx to itcrm-serie.xlsx) and left the old file frozen on October 16, so
  the series stopped updating. The link is now read from the BCRA's page.

## 1.1.0 (2026-10-23)

### Added
- Yearly view: GDP by industry and investment by type (contributions to annual growth),
  the net investment position by sector and what firms and households hold abroad
  (end-of-year stocks).
- Quarterly and yearly views of what creates base money (each period's change, over the
  stock at the end of the previous period).
- The national budget by presidency: each line's real change over each term (its last
  twelve months against the twelve months before the term began).
- New chart: the BCRA's credit to the government in real terms, and how it changes.
- Interest rates: the policy rate (until it was discontinued in July 2025).
- EMAE by sector, seasonally adjusted by the Monitor (X-13ARIMA-SEATS; not official data),
  with month-on-month, year-to-date, year-over-year and by-presidency views. The method is
  on the methodology page.
- New chart: why debt / GDP changes, split into new debt, the exchange rate, real GDP
  growth and inflation.
- International reserves: all three net measures drawn by default.

### Changed
- Trade by partner (exports, imports and balance) is read from the tables of INDEC's own
  release (ica_cuadros and its annex) for the current and previous year, so the cards update
  on release day instead of waiting a month for datos.gob.ar, whose file stays the source
  for earlier months and the fallback. From January 2025 the United States includes its
  associated territories (Puerto Rico above all), as INDEC's tables do: about 2.4% more
  than the United States alone. Noted on the cards and in the methodology.
- The footer shows the site's version, linked to the release notes.
- The beta label and the beta note on the home page are removed.
- The table by presidency shows in every view of a chart, not only "By presidency"; the
  seasonally adjusted views (EMAE, GDP, IPI, ISAC) also show the original series as a
  faint dashed line.
- Revenue and spending, by presidency: all four lines with the terms shaded behind, and
  a table of each line's average by term.
- Financial balance (cash, accrual, operational): terms shaded behind the lines instead
  of a by-presidency view.
- Real exchange rate calculator: both questions show the same four results (the change in
  the real exchange rate, the rate that restores the first date or reference, the required
  change in relative productivity, the terms of trade).
- Poverty and indigence: ranges "Since 2016" (INDEC's current method) and "Max".

### Fixed
- Trade by partner: switching between exports, imports and the balance keeps the chosen
  frequency and range.
- Contribution charts: the component lines below no longer leave an empty chart in the
  yearly view.

## 1.0.0 (2026-10-20)

First release.

### Coverage
- 135 charts in 11 topics: monthly activity, national accounts, international
  trade, balance of payments, prices, money and the central bank, the exchange
  rate, banks, labor and poverty, fiscal accounts and debt, and institutions.
- Constructed series: a long-run CPI spliced across bases (with a private
  composite for 2007–2015), long-run GDP chain-linked across the 1993 and 2004
  bases, fiscal balances over twelve-month GDP, real wages, and a real exchange
  rate calculator.
- Release calendar, freshness tag on every chart, and a link to the source
  file each chart was read from.
- Full English and Spanish sites; `/llms.txt` summary of the latest values.

### Data sources and checks
- Series are read from the publishers' own files where there is a reader:
  INDEC (CPI, EMAE and its sectors, wages, IPI, ISAC, national accounts, foreign
  trade, wholesale prices, capacity utilization, the generation-of-income
  account, the Gini), the Secretaría de Trabajo (registered employment),
  Seguridad Social (RIPTE) and the BCRA.
- Every other datos.gob.ar series is read from its full CSV download
  (`registry/datos_catalog.json`); the time-series API is only a last fallback.
- Each update is compared with the stored history before publication; a
  series that fails keeps its last good data. A changed or missing source file
  opens a GitHub issue.
- Discontinued series are kept as fixed snapshots in `data/manual/`.
