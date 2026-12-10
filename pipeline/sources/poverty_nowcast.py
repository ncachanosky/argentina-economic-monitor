"""Poverty nowcast: the Monitor's replication of Martín González-Rozada's (UTDT) method.

INDEC publishes poverty by semester, about three months after it ends. The nowcast estimates
it every month for the six months ending in that month (a rolling semester), with INDEC's own
method on the household survey (EPH): a household is poor when its total family income (ITF)
is below the basic total basket (CBT) of its region times its adult equivalents; the rate is
the share of persons in poor households, with the survey's income weights (PONDIH).

For each month m of the window:
  - quarter(m) has published microdata: those households, as surveyed;
  - it does not yet: the households of the same quarter a year earlier (the survey's seasonal
    pattern, mainly the June and December bonus, stays in), with each household's income
    raised by its income decile's growth over the year. That growth is the decile's growth in
    the latest published quarter plus the change in wage growth since then (INDEC's wage
    index, all workers): the nowcast assumes each decile keeps its income momentum relative to
    wages;
  - the basket is the month's (INDEC's GBA basket, monthly; other regions at their ratio to
    GBA in INDEC's latest regional values, stable within about one per cent).
The window's rate is the average of its six months.

The method follows the World Bank's note on it (Arakaki, Rodríguez Chamussy and Vezza, 2020,
written with González-Rozada's guidance), except for the income projection: the note fits an
autoregressive model to each decile's mean income; here wage growth moves it, which tracked
the survey better in 2024-25. Months covered by published microdata reproduce INDEC's
semester rates within about 0.3 points since 2017.

Inputs, refreshed by `fetch`:
  data/tables/poverty_nowcast/eph/eph_<yyyy>q<q>.csv.gz   households of each quarter (region,
        ITF, PONDIH, persons, adult equivalents), from INDEC's microdata (EPH_usu_<q>_Trim_<yyyy>_txt.zip);
        quarters not stored yet are downloaded, a few per run. Microdata from 2017 Q2.
        INDEC re-issues some quarters (re-weighted or corrected files): every run checks each stored
        quarter's file (HTTP HEAD: ETag and size, kept in eph/manifest.json) and downloads again
        the ones that changed.
  data/tables/poverty_nowcast/baskets.csv   INDEC's monthly basic food and total baskets (GBA),
        per adult equivalent (serie_cba_cbt.xls).
  data/manual/eph_regional_baskets.csv     regional baskets by quarter (INDEC), for the ratios.
  data/manual/eph_adult_equivalents.csv    INDEC's adult-equivalent scale by sex and age.
Also, with the 2017/18 spending survey (ENGHo): the same method with the poverty line that
INDEC's own rules give when the 2004/05 survey is replaced by the 2017/18 one. The food basket
(CBA) stays INDEC's; the total basket is CBA times the inverse Engel coefficient of the 2017/18
reference population (data/manual/engho1718_reference_shares.csv, from scripts/
engho1718_engel.py), set in May 2018 (the survey's middle month) and moved each month, as INDEC
moves its own, by the reference group's non-food prices relative to food, with INDEC's CPI by
region and division (serie_ipc_divisiones.csv, saved trimmed as ipc_divisions_regional.csv).
The same update with the 2004/05 shares reproduces INDEC's published coefficient for GBA within
about 1% (at most 4%) since 2017. Id nowcast:poverty_engho1718.

Ids: nowcast:poverty, nowcast:indigence (% of persons) and nowcast:projected (1 for windows
that include a quarter without microdata), each window dated at its first month, as the
poverty card dates INDEC's semesters: the window starting in January is INDEC's first semester.
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from .. import store
from ..registry import ROOT
from . import FetchResult

USER_AGENT = "argentina-economic-monitor (+https://github.com/ncachanosky/argentina-economic-monitor)"
EPH_URL = "https://www.indec.gob.ar/ftp/cuadros/menusuperior/eph/EPH_usu_{q}_Trim_{y}_txt.zip"
BASKETS_URL = "https://www.indec.gob.ar/ftp/cuadros/sociedad/serie_cba_cbt.xls"
DIVISIONS_URL = "https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_divisiones.csv"
DIR = ROOT / "data" / "tables" / "poverty_nowcast"
EPH_DIR = DIR / "eph"
BASKETS_CSV = DIR / "baskets.csv"
DIVISIONS_CSV = DIR / "ipc_divisions_regional.csv"
SHARES_CSV = ROOT / "data" / "manual" / "engho1718_reference_shares.csv"
ENGHO_BASE = pd.Timestamp("2018-05-01")   # middle month of the ENGHo 2017/18 (Nov 2017 - Nov 2018)
REGIONAL_CSV = ROOT / "data" / "manual" / "eph_regional_baskets.csv"
AE_CSV = ROOT / "data" / "manual" / "eph_adult_equivalents.csv"
WAGES = "149.1_TL_INDIIOS_OCTU_0_21"     # INDEC wage index, all workers
FIRST_Q = pd.Period("2017Q2")           # first quarter with microdata at the standard address
MAX_DOWNLOADS = 8                       # quarters fetched per run (the backfill takes a few runs)
MAX_AHEAD = 2                           # quarters projected past the latest microdata
VERSION = 3                             # 2: windows dated at their first month; 3: ENGHo 2017/18 line
REGIONS = {1: "GBA", 40: "NOA", 41: "NEA", 42: "Cuyo", 43: "Pampeana", 44: "Patagonia"}
LAST: dict | None = None


# ---------- microdata ----------------------------------------------------------------------

def adult_equivalents() -> dict[tuple[int, int], float]:
    t = pd.read_csv(AE_CSV, comment="#")
    return {(int(s), int(a)): float(v) for s, a, v in t[["sex", "age", "ae"]].itertuples(index=False)}


def extract(zip_bytes: bytes, ae: dict | None = None) -> pd.DataFrame:
    """One quarter's microdata zip -> one row per household: region, itf, pondih, n, ae."""
    ae = ae or adult_equivalents()
    z = zipfile.ZipFile(io.BytesIO(zip_bytes))
    files = [n for n in z.namelist() if not n.endswith("/")]
    base = lambda n: n.lower().rsplit("/", 1)[-1]
    hog = next(n for n in files if "hog" in base(n))
    ind = next(n for n in files if "ind" in base(n) or "pers" in base(n))

    def read(name, cols):
        df = pd.read_csv(z.open(name), sep=";", decimal=",", encoding="latin-1", low_memory=False,
                         usecols=lambda c: c.strip().upper() in cols)
        df.columns = [c.strip().upper() for c in df.columns]
        return df

    p = read(ind, {"CODUSU", "NRO_HOGAR", "CH04", "CH06"})
    h = read(hog, {"CODUSU", "NRO_HOGAR", "REGION", "ITF", "PONDIH"})
    top = max(a for _, a in ae)
    age = pd.to_numeric(p.CH06, errors="coerce").fillna(0).astype(int).clip(-1, top)
    sex = pd.to_numeric(p.CH04, errors="coerce").fillna(1).astype(int)
    p["ae"] = [ae.get((s, a), np.nan) for s, a in zip(sex, age)]
    g = p.groupby(["CODUSU", "NRO_HOGAR"]).agg(n=("ae", "size"), ae=("ae", "sum")).reset_index()
    out = h.merge(g, on=["CODUSU", "NRO_HOGAR"], how="inner")
    out = out.rename(columns=str.lower)[["region", "itf", "pondih", "n", "ae"]]
    for c in ("region", "pondih", "n"):
        out[c] = pd.to_numeric(out[c], errors="coerce").fillna(0).astype(int)
    out["itf"] = pd.to_numeric(out.itf, errors="coerce").fillna(0).round(0).astype(np.int64)
    out["ae"] = out.ae.round(2)
    return out


def _qpath(q: pd.Period) -> Path:
    return EPH_DIR / f"eph_{q.year}q{q.quarter}.csv.gz"


def stored_quarters() -> list[pd.Period]:
    out = []
    for p in EPH_DIR.glob("eph_*.csv.gz"):
        m = re.match(r"eph_(\d{4})q(\d)\.csv\.gz", p.name)
        if m:
            out.append(pd.Period(f"{m.group(1)}Q{m.group(2)}"))
    return sorted(out)


def sync(get, today: pd.Timestamp | None = None, limit: int = MAX_DOWNLOADS) -> list[str]:
    """Download the quarters not stored yet (oldest first, `limit` a run). Returns the ones added."""
    today = today or pd.Timestamp.today()
    have = set(stored_quarters())
    want = [q for q in pd.period_range(FIRST_Q, today.to_period("Q") - 1, freq="Q") if q not in have]
    EPH_DIR.mkdir(parents=True, exist_ok=True)
    added, ae = [], adult_equivalents()
    for q in want[:limit]:
        try:
            raw = get(EPH_URL.format(q=q.quarter, y=q.year))
            if raw[:2] != b"PK":
                continue                                    # not published yet (INDEC answers with a web page)
            df = extract(raw, ae)
        except Exception as exc:
            print(f"poverty_nowcast: {q}: {exc}")
            continue
        df.to_csv(_qpath(q), index=False, compression={"method": "gzip", "mtime": 0})
        added.append(str(q))
    return added


MANIFEST = EPH_DIR / "manifest.json"


def _manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}


def refresh(head, get) -> list[str]:
    """Download again the stored quarters whose file INDEC has changed since we read it.

    `head(url)` returns the file's identity (ETag and size) or None. A quarter not yet in the
    manifest is recorded as it is (its extract was read from the current file)."""
    man, ae, redone = _manifest(), None, []
    for q in stored_quarters():
        url = EPH_URL.format(q=q.quarter, y=q.year)
        try:
            ident = head(url)
        except Exception as exc:
            print(f"poverty_nowcast: check {q}: {exc}")
            continue
        if not ident:
            continue
        key = str(q)
        if key in man and man[key] != ident:
            try:
                raw = get(url)
                if raw[:2] == b"PK":
                    ae = ae or adult_equivalents()
                    extract(raw, ae).to_csv(_qpath(q), index=False, compression={"method": "gzip", "mtime": 0})
                    redone.append(key)
                else:
                    continue
            except Exception as exc:
                print(f"poverty_nowcast: refresh {q}: {exc}")
                continue
        man[key] = ident
    MANIFEST.write_text(json.dumps(man, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return redone


def load_quarter(q: pd.Period) -> pd.DataFrame:
    return pd.read_csv(_qpath(q))


# ---------- baskets ------------------------------------------------------------------------

def parse_baskets(xls: bytes) -> pd.DataFrame:
    x = pd.read_excel(io.BytesIO(xls), header=None)
    rows = []
    for r in x.itertuples(index=False):
        d = pd.to_datetime(r[0], errors="coerce")
        if pd.notna(d) and pd.notna(r[1]) and pd.notna(r[3]):
            rows.append((d.to_period("M").to_timestamp(), float(r[1]), float(r[3])))
    return pd.DataFrame(rows, columns=["month", "cba", "cbt"]).drop_duplicates("month").set_index("month").sort_index()


def baskets() -> pd.DataFrame:
    b = pd.read_csv(BASKETS_CSV, parse_dates=["month"]).set_index("month")
    return b


def regional_ratios() -> dict[str, pd.DataFrame]:
    """Region / GBA basket ratios by quarter, food (cba) and total (cbt)."""
    t = pd.read_csv(REGIONAL_CSV, comment="#")
    t["quarter"] = pd.PeriodIndex(t.quarter, freq="Q")
    out = {}
    for k in ("cba", "cbt"):
        p = t.pivot(index="quarter", columns="region", values=k)
        out[k] = p.div(p[1], axis=0)
    return out


# ---------- the 2017/18 spending survey ----------------------------------------------------

DIV_REGIONS = {"GBA": "GBA", "Pampeana": "Pampeana", "Noroeste": "NOA", "Noreste": "NEA", "Cuyo": "Cuyo", "Patagonia": "Patagonia"}
EPH_CODE = {"GBA": 1, "NOA": 40, "NEA": 41, "Cuyo": 42, "Pampeana": 43, "Patagonia": 44}
FOOD = ("01", "02a", "11a")      # food and non-alcoholic drinks, alcoholic drinks, meals out


def parse_divisions(raw: bytes) -> pd.DataFrame:
    """INDEC's CPI by region and COICOP division: month x (region, division) index, Dec 2016 = 100."""
    d = pd.read_csv(io.BytesIO(raw), sep=";", encoding="latin-1", decimal=",")
    d = d[d.Clasificador.str.startswith("Nivel general") & d.Region.isin(DIV_REGIONS)]
    d = d.assign(month=pd.to_datetime(d.Periodo.astype(str), format="%Y%m"),
                 region=d.Region.map(DIV_REGIONS), division=d.Codigo.astype(str).str.zfill(2))
    d = d[d.division != "00"]
    if d.division.nunique() != 12 or d.region.nunique() != 6:
        raise ValueError(f"expected 12 divisions in 6 regions, got {d.division.nunique()} in {d.region.nunique()}")
    return d[["month", "region", "division", "Indice_IPC"]].rename(columns={"Indice_IPC": "index"})


def engho_ice(div: pd.DataFrame, shares: pd.DataFrame | None = None) -> pd.DataFrame:
    """Inverse Engel coefficient of the 2017/18 reference population, by region and month."""
    shares = pd.read_csv(SHARES_CSV, comment="#", dtype={"component": str}) if shares is None else shares
    div = div.assign(division=div.division.astype(str).str.zfill(2))
    out = {}
    for reg, g in div.groupby("region"):
        P = g.pivot(index="month", columns="division", values="index")
        P = P / P.loc[ENGHO_BASE]
        s = shares[shares.region == reg].set_index("component").share
        food = s[list(FOOD)].sum()
        total = sum(v * P[k[:2]] for k, v in s.items())
        food_p = sum(s[k] * P[k[:2]] for k in FOOD) / food
        out[reg] = (1 / food) * total / food_p
    return pd.DataFrame(out).dropna()


def engho_baskets(b: pd.DataFrame, ratios: dict, ice: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """GBA baskets and regional ratios with the 2017/18 total basket (the food basket unchanged)."""
    months = b.index.intersection(ice.index)
    b2 = b.loc[months].copy()
    b2["cbt"] = b2.cba * ice.loc[months, "GBA"]
    iq = ice.groupby(pd.PeriodIndex(ice.index, freq="Q")).mean()
    cbt = ratios["cba"].copy()
    common = cbt.index.intersection(iq.index)
    for reg, code in EPH_CODE.items():
        cbt.loc[common, code] = ratios["cba"].loc[common, code] * iq.loc[common, reg] / iq.loc[common, "GBA"]
    return b2, {"cba": ratios["cba"], "cbt": cbt.loc[common]}


# ---------- poverty -------------------------------------------------------------------------

def rates(h: pd.DataFrame, cba: float, cbt: float, ratios: dict, q: pd.Period) -> tuple[float, float]:
    """(poverty, indigence), % of persons, for households `h` at GBA baskets cba and cbt."""
    h = h[h.pondih > 0]
    out = []
    for k, v in (("cbt", cbt), ("cba", cba)):
        r = ratios[k]
        row = r.loc[min(q, r.index.max())] if q >= r.index.min() else r.iloc[0]
        line = h.region.map(row).fillna(1.0) * v * h.ae
        w = h.pondih * h.n
        out.append(float((w * (h.itf < line)).sum() / w.sum() * 100))
    return out[0], out[1]


def deciles(h: pd.DataFrame) -> pd.DataFrame:
    h = h[h.pondih > 0].sort_values("itf", kind="mergesort").copy()
    c = h.pondih.cumsum() / h.pondih.sum()
    h["dec"] = np.minimum(np.ceil(c * 10).astype(int), 10).clip(lower=1)
    return h


def decile_means(quarters: dict) -> pd.DataFrame:
    rows = {}
    for q, h in quarters.items():
        d = deciles(h)
        rows[q] = d.groupby("dec").apply(lambda g: np.average(g.itf, weights=g.pondih), include_groups=False)
    return pd.DataFrame(rows).T.sort_index()


def _wage_growth(w: pd.Series) -> pd.Series:
    w = w.dropna()
    w.index = pd.to_datetime(w.index)
    return np.log(w / w.shift(12)).dropna()


def quarter_wage_growth(wg: pd.Series, q: pd.Period) -> float:
    m = wg[(wg.index >= q.start_time) & (wg.index <= q.end_time)]
    return float(m.mean()) if len(m) else float(wg.iloc[-1])


def simulate(q: pd.Period, quarters: dict, growth: pd.DataFrame, wg: pd.Series) -> pd.DataFrame:
    """Households for a quarter without microdata: the same quarter of the latest year that has
    it, each income raised by its decile's projected growth (see the module docstring)."""
    last = max(quarters)
    shift = quarter_wage_growth(wg, q) - quarter_wage_growth(wg, last)
    g = {d: growth.loc[last, d] + shift for d in range(1, 11)}
    h = deciles(quarters[q - 4])
    h["itf"] = h.itf * np.exp(h.dec.map(g))
    return h


def nowcast(quarters: dict, b: pd.DataFrame, ratios: dict, wages: pd.Series) -> dict:
    """Rolling-semester poverty and indigence for each month with a basket, from the first full window."""
    means = decile_means(quarters)
    growth = np.log(means / means.shift(4)).dropna()
    wg = _wage_growth(wages)
    have = sorted(quarters)
    sims, monthly = {}, {}
    for m in b.index:
        q = pd.Period(m, "M").asfreq("Q")
        if q < have[0]:
            continue
        if q in quarters:
            h, proj = quarters[q], False
        elif have[-1] < q <= have[-1] + MAX_AHEAD and q - 4 in quarters and have[-1] in growth.index:
            if q not in sims:
                sims[q] = simulate(q, quarters, growth, wg)
            h, proj = sims[q], True
        else:
            continue
        pov, ind = rates(h, b.loc[m, "cba"], b.loc[m, "cbt"], ratios, q)
        monthly[m] = (pov, ind, proj)
    out = {"poverty": {}, "indigence": {}, "projected": {}}
    months = sorted(monthly)
    for i in range(5, len(months)):
        win = months[i - 5:i + 1]
        if (pd.Period(win[-1], "M") - pd.Period(win[0], "M")).n != 5:
            continue
        key = win[0].strftime("%Y-%m-%d")         # dated at its first month, as INDEC's semesters are
        out["poverty"][key] = round(float(np.mean([monthly[x][0] for x in win])), 2)
        out["indigence"][key] = round(float(np.mean([monthly[x][1] for x in win])), 2)
        out["projected"][key] = int(any(monthly[x][2] for x in win))
    return out


# ---------- adapter -------------------------------------------------------------------------

def _http_get(url: str) -> bytes:
    import requests
    r = requests.get(url, timeout=120, headers={"User-Agent": USER_AGENT})
    r.raise_for_status()
    return r.content


def _http_head(url: str) -> str | None:
    import requests
    r = requests.head(url, timeout=60, headers={"User-Agent": USER_AGENT}, allow_redirects=True)
    if r.status_code != 200 or "zip" not in r.headers.get("Content-Type", "zip"):
        return None
    return f"{r.headers.get('ETag', '')}|{r.headers.get('Content-Length', '')}"


def _hash(*parts) -> str:
    h = hashlib.sha256()
    for p in parts:
        h.update(str(p).encode())
    return h.hexdigest()[:16]


def fetch(ids, get=_http_get, head=_http_head) -> FetchResult:
    global LAST
    empty = pd.DataFrame(columns=["date", "series_id", "value"])
    try:
        added = sync(get)
        revised = refresh(head, get)
        try:
            b = parse_baskets(get(BASKETS_URL))
            if len(b):
                DIR.mkdir(parents=True, exist_ok=True)
                b.reset_index().to_csv(BASKETS_CSV, index=False, date_format="%Y-%m-%d")
        except Exception as exc:
            print(f"poverty_nowcast: baskets: {exc}")
        try:
            div = parse_divisions(get(DIVISIONS_URL))
            div.to_csv(DIVISIONS_CSV, index=False, date_format="%Y-%m-%d")
        except Exception as exc:
            print(f"poverty_nowcast: CPI divisions: {exc}")
        b = baskets()
        qs = stored_quarters()
        wages = store.as_of(WAGES).astype(float)
        cache_file = DIR / "nowcast.json"
        cached = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.exists() else {}
        div_text = DIVISIONS_CSV.read_text(encoding="utf-8") if DIVISIONS_CSV.exists() else ""
        key = _hash(VERSION, [str(q) for q in qs], [p.stat().st_size for p in map(_qpath, qs)],
                    b.round(2).to_csv(), wages.round(4).to_csv(), div_text, SHARES_CSV.read_text(encoding="utf-8"))
        if cached.get("inputs") == key:
            model = cached
        else:
            quarters = {q: load_quarter(q) for q in qs}
            series = nowcast(quarters, b, regional_ratios(), wages)
            if div_text:
                div = pd.read_csv(DIVISIONS_CSV, parse_dates=["month"])
                b2, r2 = engho_baskets(b, regional_ratios(), engho_ice(div))
                series["poverty_engho1718"] = nowcast(quarters, b2, r2, wages)["poverty"]
            model = {"version": VERSION, "inputs": key, "series": series,
                     "last_microdata": str(qs[-1]) if qs else None,
                     "last_basket": b.index.max().strftime("%Y-%m") if len(b) else None,
                     "downloaded": added, "revised": revised}
    except Exception as exc:
        return FetchResult(data=empty, errors={sid: f"poverty nowcast: {exc}" for sid in ids})
    LAST = model
    series = model["series"]
    frames, meta, errors = [], {}, {}
    for sid in ids:
        s = series.get(sid.split(":", 1)[1])
        if not s:
            errors[sid] = f"no values for {sid!r}"
            continue
        frames.append(pd.DataFrame({"date": pd.to_datetime(list(s)), "series_id": sid, "value": list(s.values())}))
        meta[sid] = {"units": "% of persons"}
    data = pd.concat(frames, ignore_index=True) if frames else empty
    return FetchResult(data=data, meta=meta, errors=errors)


def write_tables(directory) -> list[str]:
    if LAST is None:
        return []
    d = Path(directory)
    d.mkdir(parents=True, exist_ok=True)
    p = d / "nowcast.json"
    text = json.dumps(LAST, separators=(",", ":"))
    if p.exists() and p.read_text(encoding="utf-8") == text:
        return []
    p.write_text(text, encoding="utf-8")
    return ["nowcast.json"]
