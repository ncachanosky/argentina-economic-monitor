"""Argentina's population, for per-capita measures (GDP per capita on the GDP card, the
long-run card's extension and the presidency scorecard).

  from 2022   INDEC's estimates and projections based on the 2022 census (population at 1 July,
              data/manual/population_indec_2022_2040.csv)
  before      the latest Maddison Project release's population (UN-based, mid-year), chained
              backwards from INDEC's 2022 level by its year-to-year growth, so the series has
              INDEC's level and no break at the splice

Mid-year figures are placed at year + 0.5 and interpolated geometrically: the population of
a quarter is its value at the quarter's midpoint (1 January = year + 0, so Q1 is at + 0.125).
"""
from __future__ import annotations

import math
from functools import lru_cache

import pandas as pd

from .registry import ROOT

INDEC_FILE = ROOT / "data" / "manual" / "population_indec_2022_2040.csv"
MADDISON_FILE = ROOT / "data" / "manual" / "maddison" / "mpd2023.csv"
SPLICE = 2022


@lru_cache(maxsize=1)
def annual() -> pd.Series:
    """Population at 1 July, persons, by year."""
    ind = pd.read_csv(INDEC_FILE, comment="#").set_index("year")["population"].astype(float)
    m = pd.read_csv(MADDISON_FILE)
    m = m[m["iso3"] == "ARG"].set_index("year")["pop"].dropna().astype(float)
    out = dict(ind)
    level = ind[SPLICE]
    for y in range(SPLICE - 1, int(m.index.min()) - 1, -1):
        if y not in m.index or y + 1 not in m.index:
            break
        level *= m[y] / m[y + 1]
        out[y] = level
    return pd.Series(out).sort_index()


def at(t: float) -> float | None:
    """Population at time t in years (2026.0 = 1 January 2026), geometric between mid-years."""
    a = annual()
    x = t - 0.5
    y0 = math.floor(x)
    if y0 not in a.index or y0 + 1 not in a.index:
        if x == y0 and y0 in a.index:
            return float(a[y0])
        return None
    return float(a[y0] * (a[y0 + 1] / a[y0]) ** (x - y0))


def quarterly(index: pd.DatetimeIndex) -> pd.Series:
    """Population at the midpoint of each quarter (dates are the quarter's first month)."""
    return pd.Series([at(d.year + (d.month - 1) / 12 + 0.125) for d in index], index=index, dtype=float)
