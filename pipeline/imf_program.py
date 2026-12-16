"""The 2025 IMF program (Extended Fund Facility): targets, outcomes, benchmarks and two estimates.

Hand-kept files in data/imf_program/, each line with the report and page it comes from:
  targets.csv     every quantitative target at every test date: the target set at the first
                  review (IMF CR 25/219), the revisions at the second (CR 26/105) and third
                  (CR 26/317) reviews, the adjusted target, the outcome and the IMF's status, as printed (blank where the
                  report gives none)
  benchmarks.csv  the structural benchmarks and their status at the latest review
  purchases.csv   the schedule of reviews and purchases
  calendar.csv    the latest IMF documents and the next dates (board meetings, test dates)

Two estimates between reviews, the Monitor's own, tested against the IMF's reported outcomes:
  - Net international reserves, program definition: the IMF-style net reserves of the Net
    Reserves card (gross reserves minus dollar reserve requirements, the China swap, debts to
    international agencies, short repos and IMF purchases since April 2025) with gold held at
    its end-2024 value, since the program values gold at a fixed price; change since
    December 31, 2024. Reproduces the IMF's -12.1 (Dec 2025) and -10.5 (Mar 2026) to 0.1.
  - Federal primary balance, cumulative from January: the published primary balance in 2025
    (matches the IMF's 6,900.1 to May and 11,769.2 for the year) and, from 2026, the balance
    excluding property income (4,564 against the IMF's 4,426.8 for March 2026). The program
    excludes debt-related property income and intra-public interest; the IMF does not publish
    those items monthly, so each year uses the public series that matched its outcomes.
Each review's staff report replaces the estimate with the IMF's figure for its test dates.
"""
from __future__ import annotations

import csv
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "data" / "imf_program"
NIR_BASE = pd.Timestamp("2024-12-31")
FISCAL_2025 = "379.9_SUPERAVIT_017__23_94"            # primary balance, as published (millions of pesos)
FISCAL_2026 = "aif:resultados_primarios_sin_rentas"   # primary balance excluding property income

TARGETS = {
    "primary_balance": {"label": "Federal primary balance, cumulative from January (floor)", "units": "billions of pesos", "dir": "floor"},
    "domestic_arrears": {"label": "Federal domestic arrears, stock (ceiling)", "units": "billions of pesos", "dir": "ceiling"},
    "external_arrears": {"label": "New external payment arrears (ceiling, continuous)", "units": "billions of pesos", "dir": "ceiling"},
    "social_coverage": {"label": "AUH and Tarjeta Alimentar, % of the basic food basket (floor)", "units": "%", "dir": "floor"},
    "nir": {"label": "Net international reserves, change since end-2024 (floor)", "units": "billions of US dollars", "dir": "floor"},
    "cb_financing": {"label": "Net central bank financing of the Treasury (ceiling)", "units": "billions of pesos", "dir": "ceiling"},
    "nda": {"label": "BCRA net domestic assets, change (ceiling)", "units": "billions of pesos", "dir": "ceiling"},
}
KIND_LABEL = {"PC": "Performance criterion", "IT": "Indicative target", "CPC": "Continuous performance criterion"}


def _rows(name: str) -> list[dict]:
    with (DIR / name).open(encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def _f(v: str):
    return None if v in ("", None) else float(v)


def targets() -> dict:
    out = {k: {**meta, "key": k, "dates": []} for k, meta in TARGETS.items()}
    for r in _rows("targets.csv"):
        t = out[r["key"]]
        first, second, third, adj, act = (_f(r[c]) for c in ("target_first_review", "target_second_review",
                                                             "target_third_review", "adjusted", "actual"))
        latest = third if third is not None else second          # the latest revision, if any
        current = adj if adj is not None else (latest if latest is not None else first)
        gap = None
        if act is not None and current is not None:
            gap = round(act - current if t["dir"] == "floor" else current - act, 2)   # >= 0: on the right side
        t["dates"].append({"date": r["test_date"], "kind": r["kind"], "kind_label": KIND_LABEL[r["kind"]],
                           "first": first, "second": second, "third": third, "revised": latest, "adjusted": adj, "actual": act, "current": current,
                           "margin": gap, "status": r["status"] or None, "note": r["note"] or None, "source": r["source"]})
    return out


def calendar() -> list[dict]:
    """Latest IMF documents and the next dates (data/imf_program/calendar.csv)."""
    return _rows("calendar.csv")


def benchmarks() -> list[dict]:
    return [{**r, "id": int(r["id"])} for r in _rows("benchmarks.csv")]


def purchases() -> list[dict]:
    return [{**r, "sdr_m": int(r["sdr_m"]), "quota_pct": int(r["quota_pct"])} for r in _rows("purchases.csv")]


def nir_estimate(reg) -> pd.Series:
    """Change in program-definition NIR since end-2024, US$ billions, at each weekly balance."""
    from . import derive, store
    ind = next(i for i in reg.indicators if i.id == "net_reserves")
    inp = ind.derive["inputs"]
    frames = {sid: store.as_of(sid) for sid in set(inp.values()) if isinstance(sid, str)}
    import contextlib, io
    with contextlib.redirect_stdout(io.StringIO()):          # the card's own checks print notices
        df, _ = derive.net_reserves(ind, frames)
    col = ind.variants["imf"].source_id
    imf = df[col].dropna()
    gold = derive._asof(store.as_of(inp["gold"]), imf.index).fillna(0)
    level = imf - gold
    base = level[level.index <= NIR_BASE].iloc[-1]
    est = ((level - base) / 1000)[level.index >= NIR_BASE]
    return est.round(2)


def fiscal_estimate() -> pd.Series:
    """Cumulative primary balance from January of each year, billions of pesos, by month."""
    from . import store
    a = store.as_of(FISCAL_2025).dropna()
    b = store.as_of(FISCAL_2026).dropna()
    s = pd.concat([a[(a.index >= "2025-01-01") & (a.index < "2026-01-01")], b[b.index >= "2026-01-01"]]).sort_index()
    cum = s.groupby(s.index.year).cumsum() / 1000
    cum.index = cum.index + pd.offsets.MonthEnd(0)
    return cum.round(1)


def build(reg) -> dict:
    T = targets()
    nir = nir_estimate(reg)
    fis = fiscal_estimate()
    return {
        "targets": [T[k] for k in TARGETS],
        "benchmarks": benchmarks(),
        "purchases": purchases(),
        "calendar": calendar(),
        "nir": {"dates": [d.strftime("%Y-%m-%d") for d in nir.index], "values": nir.tolist(),
                "tests": T["nir"]["dates"], "latest": nir.index[-1].strftime("%Y-%m-%d")},
        "fiscal": {"dates": [d.strftime("%Y-%m-%d") for d in fis.index], "values": fis.tolist(),
                   "tests": T["primary_balance"]["dates"], "latest": fis.index[-1].strftime("%Y-%m-%d")},
    }
