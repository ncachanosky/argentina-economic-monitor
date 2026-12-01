"""Inflation diffusion from INDEC's CPI breakdown by region.

  https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_aperturas.csv

The file has, for each of the six regions (no national figure), the index since December
2016 (= 100) of the twelve COICOP divisions and of some of their groups and classes. The
diffusion measures use the finest items: every class, every group with no class below it
and every division with no group below it (29 items in 2026), in each region: about 160
item-region pairs. Each pair counts once (INDEC publishes no weights at this level, so the
shares are unweighted).

Series (monthly, % of items):
  ipcdif:accel   monthly change above the item's own average monthly change over the
                 previous twelve months (inflation broadening upward if above 50)
  ipcdif:above2  monthly change above 2%
  ipcdif:rising  monthly change above zero
"""
from __future__ import annotations

import time

import pandas as pd
import requests

from . import FetchResult
from .indec_ipc import parse

URL = "https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_aperturas.csv"
TIMEOUT = 90
USER_AGENT = "argentina-economic-monitor (+https://github.com/ncachanosky/argentina-economic-monitor)"
IDS = ("ipcdif:accel", "ipcdif:above2", "ipcdif:rising")


def download(retries: int = 3) -> bytes:
    last = None
    for attempt in range(retries):
        try:
            r = requests.get(URL, timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            r.raise_for_status()
            return r.content
        except Exception as exc:
            last = exc
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"INDEC CPI breakdown file: {last}")


def leaves(codes) -> list[str]:
    """Items with no finer item below them (a class, or a group or division without one)."""
    codes = sorted({c for c in codes if c and c != "0" and c[0].isdigit()})
    return [c for c in codes if not any(o.startswith(c + ".") for o in codes)]


def measures(df: pd.DataFrame) -> pd.DataFrame:
    """Monthly diffusion measures from the long frame of `indec_ipc.parse`."""
    items = leaves(df["Codigo"].unique())
    w = (df[df["Codigo"].isin(items)].pivot_table(index="date", columns=["Region", "Codigo"], values="value")
         .sort_index())
    m = (w / w.shift(1) - 1) * 100
    n = m.notna().sum(axis=1)
    avg = m.rolling(12, min_periods=12).mean().shift(1)
    has = avg.notna() & m.notna()
    out = pd.DataFrame({
        "ipcdif:accel": ((m > avg) & has).sum(axis=1) / has.sum(axis=1) * 100,
        "ipcdif:above2": (m > 2).sum(axis=1) / n * 100,
        "ipcdif:rising": (m > 0).sum(axis=1) / n * 100,
    })
    out.loc[has.sum(axis=1) < 50, "ipcdif:accel"] = None
    out = out[n >= 50]
    return out.round(2)


def fetch(ids) -> FetchResult:
    wanted = [sid for sid in ids if sid in IDS]
    empty = pd.DataFrame(columns=["date", "series_id", "value"])
    try:
        out = measures(parse(download()))
    except Exception as exc:
        return FetchResult(data=empty, errors={sid: str(exc) for sid in wanted})
    frames, meta = [], {}
    for sid in wanted:
        s = out[sid].dropna()
        frames.append(pd.DataFrame({"date": s.index, "series_id": sid, "value": s.values}))
        meta[sid] = {"units": "%", "time_index_end": s.index.max().strftime("%Y-%m-%d"),
                     "dataset": "INDEC, serie_ipc_aperturas.csv"}
    data = pd.concat(frames, ignore_index=True) if frames else empty
    return FetchResult(data=data, meta=meta)
