"""Earlier versions of a series, for the "Revisions" view on the EMAE and GDP charts.

Versions ("vintages") come from three places:
  data/manual/gdp_vintages.csv          every quarterly GDP release since September 2016, read
                                        from INDEC's national-accounts workbooks
                                        (pipeline/gdp_vintages.py; column gdp_sa)
  data/manual/emae_trend_vintages.csv   Cuadro 2 of every EMAE report since August 2016, about
                                        three years of the seasonally adjusted index per report
                                        (pipeline/emae_vintages.py; column sa)
  data/vintages/<id>.csv                every value the Monitor has received since October 2026
                                        (the store)

The same files feed the revision tracker cards (How Much GDP / EMAE Gets Revised), which
measure first prints against today's figures; this module adds what the main chart needs:
each version on the card's dates, and the two-quarter rule in real time: every release whose
last two complete quarters both fell, and whether those quarters still fall today.
"""
from __future__ import annotations

import math

import pandas as pd

from . import store
from .registry import ROOT

MANUAL = ROOT / "data" / "manual"
GDP_SA = "3.2_OGP_D_2004_T_17"
EMAE_SA = "143.3_NO_PR_2004_A_31"
# series id -> (file, value column)
RECONSTRUCTED = {GDP_SA: ("gdp_vintages.csv", "gdp_sa", "period"), EMAE_SA: ("emae_trend_vintages.csv", "sa", "period")}


def load_hist(sid: str) -> list[tuple[str, pd.Series]]:
    """Versions read from INDEC's earlier publications, labelled by release date."""
    if sid not in RECONSTRUCTED:
        return []
    f, col, per = RECONSTRUCTED[sid]
    p = MANUAL / f
    if not p.exists():
        return []
    df = pd.read_csv(p, parse_dates=[per])
    out = []
    for rel, g in df.groupby("release", sort=True):
        s = g.set_index(per)[col].dropna().sort_index()
        s = s[~s.index.duplicated(keep="last")]
        out.append((str(rel)[:10], s))
    return out


def history(sid: str) -> list[tuple[str, pd.Series]]:
    """Every version of the series, oldest first: reconstructed, then as received by the Monitor."""
    out = load_hist(sid)
    for v in store.vintages(sid):
        out.append((v, store.as_of(sid, v)))
    clean: list[tuple[str, pd.Series]] = []
    for v, s in sorted(out, key=lambda x: x[0]):
        s = s.dropna()
        s = s[~s.index.duplicated(keep="last")]
        if clean:
            p = clean[-1][1]
            if len(p) == len(s) and p.index.equals(s.index) and (p - s).abs().max() < 1e-6:
                continue
        clean.append((v, s))
    return clean


def _growth(s: pd.Series, freq: str) -> pd.Series:
    s = s.dropna()
    step = pd.DateOffset(months=3 if freq == "Q" else 1)
    prev = s.reindex(s.index - step).values
    return pd.Series((s.values / prev - 1) * 100, index=s.index)


def _quarterly(s: pd.Series, freq: str) -> pd.Series:
    """Calendar-quarter averages for monthly data (complete quarters only); quarterly data as is."""
    if freq == "Q":
        return s.dropna()
    s = s.dropna()
    q = s.groupby(s.index.to_period("Q")).agg(["mean", "count"])
    q = q[q["count"] == 3]["mean"]
    q.index = q.index.to_timestamp()
    return q


def payload(sid: str, dates: list[str], freq: str, shown: list | None = None) -> dict | None:
    """Versions on the card's dates, plus the real-time two-quarter signals.

    `shown`: the values the card plots for this series. When the card shows the series on another
    scale (GDP in millions of pesos shown as an index, 2004 = 100), every version is multiplied by
    the same factor, so the versions keep their levels relative to one another."""
    H = history(sid)
    if len(H) < 2:
        return None
    idx = pd.to_datetime(dates)
    latest = H[-1][1]
    k = 1.0
    if shown is not None:
        card = pd.Series(shown, index=idx, dtype=float)
        r = (card / latest.reindex(idx)).dropna()
        if len(r):
            k = float(r.median())
    versions = [{"label": v, "last": s.index[-1].strftime("%Y-%m-%d"),
                 "values": [None if pd.isna(x) else round(float(x) * k, 4) for x in s.reindex(idx).values]} for v, s in H]
    # The two-quarter rule in real time: each version whose last two complete quarters both fell.
    q_now = _quarterly(latest, freq)
    gq_now = _growth(q_now, "Q")
    signals, seen = [], set()
    for v, s in H:
        q = _quarterly(s, freq)
        gq = _growth(q, "Q").dropna()
        if len(gq) >= 2 and gq.iloc[-1] < 0 and gq.iloc[-2] < 0:
            key = gq.index[-1]
            if key in seen:
                continue
            seen.add(key)
            a, b = gq.index[-2], gq.index[-1]
            now = [None if d not in gq_now.index or math.isnan(gq_now[d]) else round(float(gq_now[d]), 2) for d in (a, b)]
            signals.append({"quarters": [a.strftime("%Y-%m-%d"), b.strftime("%Y-%m-%d")], "first_in": v,
                            "then": [round(float(gq.iloc[-2]), 2), round(float(gq.iloc[-1]), 2)], "now": now,
                            # A signal from the latest release has not been tested by any later one.
                            "survived": None if None in now or v == H[-1][0] else bool(now[0] < 0 and now[1] < 0)})
    return {"versions": versions, "signals": signals, "n_versions": len(H), "first_version": H[0][0]}
