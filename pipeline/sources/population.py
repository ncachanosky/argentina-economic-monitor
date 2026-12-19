"""Adapter for Argentina's population (pipeline/population.py): "pop:ARG", persons at the
midpoint of each quarter, from 1990 to the current quarter, for per-capita measures."""
from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd

from .. import population
from . import FetchResult


def fetch(ids) -> FetchResult:
    empty = pd.DataFrame(columns=["date", "series_id", "value"])
    try:
        today = datetime.now(timezone.utc)
        idx = pd.date_range("1990-01-01", pd.Timestamp(today.year, 3 * ((today.month - 1) // 3) + 1, 1), freq="QS")
        s = population.quarterly(idx).dropna()
    except Exception as exc:
        return FetchResult(data=empty, errors={sid: f"population: {exc}" for sid in ids})
    frames = [pd.DataFrame({"date": s.index, "series_id": sid, "value": s.values}) for sid in ids if sid == "pop:ARG"]
    errors = {sid: f"unknown series {sid!r}" for sid in ids if sid != "pop:ARG"}
    return FetchResult(data=pd.concat(frames, ignore_index=True) if frames else empty,
                       meta={"pop:ARG": {"units": "persons"}}, errors=errors)
