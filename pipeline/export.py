"""Write the JSON and CSV files the static site reads.

    python -m pipeline.export --out _site/data

Produces:
    manifest.json             site info, topics, indicator list, build time
    <indicator>.json          aligned dates + one value array per variant
    <indicator>.csv           same data, for download
    vintages/<indicator>.csv  full revision history (public real-time data)
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from . import derive, registry, store
from .registry import ROOT
from .update import STATUS_PATH

DATOS_GOB_SERIES_URL = "https://datos.gob.ar/series/api/series/?ids={id}"


def source_files_for(ind, meta: dict | None = None, status: dict | None = None,
                     extra_ids=()) -> list[dict] | None:
    """Where a card's series were last read from, with the time each was checked: the publisher
    files of pipeline/sources/primary.py, then the files and APIs of the other adapters
    (pipeline/source_links.py). Only sources whose latest read succeeded are listed."""
    try:
        from .sources import primary
        files = json.loads(primary.STATUS_FILE.read_text(encoding="utf-8"))
    except Exception:
        files = {}
    ids = set(ind.input_ids()) | set(extra_ids)
    if ind.source == "table" and ind.table and ind.table.get("status_id"):
        ids.add(ind.table["status_id"])
    ids |= {i.split(":", 1)[1] for i in ids if i.startswith("x13:")}     # Monitor's adjustment: the series it adjusts
    out = []
    out += _adapter_links(ids, ind, meta or {}, status or {})
    for p in primary.all_providers():
        e = files.get(p["name"]) or {}
        if not (ids & set(primary._ids(p))) or e.get("status") != "ok" or not e.get("url"):
            continue
        url = e["url"]
        name = url.rstrip("/").rsplit("/", 1)[-1] if url.lower().split("?")[0].endswith((".xls", ".xlsx", ".csv")) else None
        out.append({"name": name, "url": url, "page": e.get("page"), "checked": e.get("checked"),
                    "publisher": p["name"].split(" (")[0], "kind": "file"})
    return out or None


def _adapter_links(ids: set, ind, meta: dict, status: dict) -> list[dict]:
    """One entry per non-primary source behind the card, checked at the latest successful read."""
    from .source_links import link_for
    seen: dict[str, dict] = {}
    for sid in sorted(ids):
        adapter = (meta.get(sid) or {}).get("source")
        if not adapter and ind.source == "table" and sid == (ind.table or {}).get("status_id"):
            adapter = ind.table.get("source")
        st = status.get(sid) or {}
        link = link_for(adapter, sid, st) if adapter else None
        if not link or st.get("status") != "ok":
            continue
        e = seen.setdefault(link["url"], {**link, "checked": None})
        e["checked"] = max(filter(None, [e["checked"], st.get("last_checked")]), default=None)
    return list(seen.values())


def _clean(values) -> list:
    # Significant digits, not decimals: long-run price indices reach 1e-12.
    return [None if (v is None or (isinstance(v, float) and math.isnan(v))) else float(f"{float(v):.9g}")
            for v in values]


def contributions(ind, raw: pd.DataFrame) -> dict:
    """Contributions to y/y growth of the total, in percentage points.

    Fixed-base constant-price accounts are additive, so for each group
    contribution_t = (G_t - G_{t-k}) / Total_{t-k} * 100, with k = 4 quarters
    (12 months). The residual group closes the gap to total growth exactly.
    """
    spec = ind.contributions
    sid = {k: v.source_id for k, v in ind.variants.items()}
    if spec.get("precomputed"):
        # Variants already are contributions (pp); the total is their sum, or a
        # published total when one is given.
        valid = raw.dropna(how="all").index
        groups = [{"key": g["key"], "label": g["label"], "color": g.get("color"),
                   "values": _clean(raw[sid[g["add"][0]]].reindex(valid).tolist())} for g in spec["groups"]]
        tot = raw[sid[spec["total"]]] if spec.get("total") else raw[[sid[g["add"][0]] for g in spec["groups"]]].sum(axis=1)
        yearly = None
        if ind.yearly:
            # Yearly view: the same groups, or their twelve-month versions (variant key + suffix).
            sfx = ind.yearly.get("suffix", "")
            yv = raw[[sid[g["add"][0] + sfx] for g in spec["groups"]] + ([sid[spec["total"] + sfx]] if spec.get("total") else [])].dropna(how="all")
            ytot = raw[sid[spec["total"] + sfx]] if spec.get("total") else raw[[sid[g["add"][0] + sfx] for g in spec["groups"]]].sum(axis=1)
            yearly = {"how": ind.yearly.get("how", "december"), "dates": [d.strftime("%Y-%m-%d") for d in yv.index],
                      "groups": [_clean(raw[sid[g["add"][0] + sfx]].reindex(yv.index).tolist()) for g in spec["groups"]],
                      "total": _clean(ytot.reindex(yv.index).tolist()), "total_label": ind.yearly.get("total_label"), "note": ind.yearly.get("note"),
                      "overlays": [_clean(raw[sid[o["key"] + sfx]].reindex(yv.index).tolist()) for o in spec.get("overlays", [])]}
        # Quarterly view: the quarter-so-far versions of the groups (variant key + suffix); the
        # browser takes each quarter's last month.
        quarterly = None
        if spec.get("quarterly"):
            qs = spec["quarterly"].get("suffix", "_q")
            qv = raw[[sid[g["add"][0] + qs] for g in spec["groups"]]].dropna(how="all")
            qtot = raw[sid[spec["total"] + qs]] if spec.get("total") else raw[[sid[g["add"][0] + qs] for g in spec["groups"]]].sum(axis=1)
            quarterly = {"dates": [d.strftime("%Y-%m-%d") for d in qv.index],
                         "groups": [_clean(raw[sid[g["add"][0] + qs]].reindex(qv.index).tolist()) for g in spec["groups"]],
                         "total": _clean(qtot.reindex(qv.index).tolist())}
        # Overlays: lines drawn over the bars that are not part of the stack (e.g. a memo item).
        overlays = [{"key": o["key"], "label": o["label"], "color": o.get("color"), "dash": o.get("dash", "dash"),
                     "values": _clean(raw[sid[o["key"]]].reindex(valid).tolist())} for o in spec.get("overlays", [])]
        return {"dates": [d.strftime("%Y-%m-%d") for d in valid], "yearly": yearly, "quarterly": quarterly, "overlays": overlays,
                "total": {"label": spec.get("total_label", "Total"), "values": _clean(tot.reindex(valid).tolist())},
                "groups": groups, "lines": {}, "default_lines": [], "lines_title": spec.get("lines_title"),
                "units": spec.get("units", "pp"), "suffix": spec.get("suffix"), "precomputed": True,
                "hide_total": bool(spec.get("hide_total")), "style": spec.get("style", "bars"), "axis_title": spec.get("axis_title")}
    lag = 4 if ind.frequency == "Q" else 12
    total = raw[sid[spec["total"]]]
    base = total.shift(lag)
    total_yoy = (total / base - 1) * 100
    groups, explained = [], 0
    for g in spec.get("groups", []):
        if g.get("residual"):
            continue
        level = sum(raw[sid[k]].fillna(0) for k in g.get("add", [])) - sum(raw[sid[k]].fillna(0) for k in g.get("subtract", []))
        c = (level - level.shift(lag)) / base * 100
        explained = explained + c
        groups.append({"key": g["key"], "label": g["label"], "color": g.get("color"), "values": c})
    for g in spec.get("groups", []):
        if g.get("residual"):
            groups.append({"key": g["key"], "label": g["label"], "color": g.get("color"), "values": total_yoy - explained})
    valid = total_yoy.dropna().index
    yearly = None
    if ind.yearly and ind.yearly.get("how") == "levels" and ind.frequency == "Q":
        # Contributions to annual growth, from calendar-year sums of the levels (complete years only).
        def annual(s):
            q = s.dropna()
            n = q.groupby(q.index.year).count()
            return q.groupby(q.index.year).sum()[n == 4]
        at = annual(total)
        ayears = [y for y in at.index if y - 1 in at.index]
        ag = []
        for g in spec.get("groups", []):
            if g.get("residual"):
                continue
            lvl = sum(raw[sid[k]].fillna(0).where(total.notna()) for k in g.get("add", [])) - sum(raw[sid[k]].fillna(0).where(total.notna()) for k in g.get("subtract", []))
            a = annual(lvl)
            ag.append([round(float((a[y] - a[y - 1]) / at[y - 1] * 100), 4) for y in ayears])
        tg = [round(float((at[y] / at[y - 1] - 1) * 100), 4) for y in ayears]
        if any(g.get("residual") for g in spec.get("groups", [])):
            ag.append([round(t - sum(c[i] for c in ag), 4) for i, t in enumerate(tg)])
        yearly = {"how": "december", "dates": [f"{y}-10-01" for y in ayears], "groups": ag, "total": tg,
                  "total_label": ind.yearly.get("total_label")}
    lines = {}
    yoy = lambda s: _clean(((s / s.shift(lag) - 1) * 100).reindex(valid).tolist())
    if spec.get("lines") == "groups":
        # One line per (non-residual) group: y/y growth of the group's level.
        for g in spec.get("groups", []):
            if g.get("residual"):
                continue
            level = sum(raw[sid[k]].fillna(0) for k in g.get("add", [])) - sum(raw[sid[k]].fillna(0) for k in g.get("subtract", []))
            lines[g["key"]] = {"label": g["label"], "color": g.get("color"), "values": yoy(level)}
    else:
        colors = spec.get("line_colors", {})
        for k in spec.get("lines", []):
            lines[k] = {"label": ind.variants[k].label, "color": colors.get(k), "values": yoy(raw[sid[k]])}
    return {
        "dates": [d.strftime("%Y-%m-%d") for d in valid],
        "total": {"label": ind.variants[spec["total"]].label, "values": _clean(total_yoy.reindex(valid).tolist())},
        "groups": [{**{k: v for k, v in g.items() if k != "values"}, "values": _clean(g["values"].reindex(valid).tolist())} for g in groups],
        "lines": lines,
        "default_lines": spec.get("default_lines") or list(lines)[:3],
        "lines_title": spec.get("lines_title", "Components, year-over-year change"),
        "yearly": yearly,
        "axis_title": spec.get("axis_title"),
    }


def fitted_weights(ind, reg, target) -> dict | None:
    """Recover fixed-base Laspeyres weights from the published indices.

    With a common base period, total_t = sum_i w_i * component_i,t exactly (up
    to rounding), so least squares without intercept returns the weights.
    Reports the fit so a bad recovery is visible, and is skipped if poor.
    """
    import numpy as np
    tgt_ind = next((i for i in reg.indicators if i.id == target["indicator"]), None)
    if tgt_ind is None:
        return None
    y = store.as_of(tgt_ind.variants[target["variant"]].source_id)
    X = store.latest_frame([v.source_id for v in ind.variants.values()])
    X.columns = list(ind.variants)
    df = pd.concat([X, y.rename("_y")], axis=1).dropna()
    if len(df) < 24:
        return None
    w, *_ = np.linalg.lstsq(df[list(ind.variants)].values, df["_y"].values, rcond=None)
    fitted = df[list(ind.variants)].values @ w
    max_err = float(np.max(np.abs(fitted / df["_y"].values - 1)) * 100)
    if max_err > 0.5 or (w < 0).any():
        print(f"  weights for {ind.id}: poor fit (max error {max_err:.2f}%), skipped")
        return None
    w = w / w.sum() * 100
    return {"year": "Dec 2016 base", "method": "fit", "label": "CPI basket weight", "max_error_pct": round(max_err, 4),
            "values": {k: round(float(v), 4) for k, v in zip(ind.variants, w)}}


def sector_weights(ind, reg) -> dict | None:
    """Fixed-base sector weights (% of base-year GDP) for incidence calculations."""
    spec = ind.weights
    if not spec:
        return None
    if spec.get("fit_to"):
        return fitted_weights(ind, reg, spec["fit_to"])
    src = next((i for i in reg.indicators if i.id == spec["from"]), None)
    if src is None or not src.contributions:
        return None
    raw = store.latest_frame([v.source_id for v in src.variants.values()])
    year = raw.loc[str(spec["year"])]
    if len(year) == 0:
        return None
    tot = year[src.variants[src.contributions["total"]].source_id].sum()
    share = {k: year[v.source_id].sum() / tot * 100 for k, v in src.variants.items() if k != src.contributions["total"]}
    out = {k: share[sk] for k, sk in spec["map"].items() if sk in share}
    if spec.get("residual"):
        excl = set(spec.get("exclude_from_residual", []))
        out[spec["residual"]] = 100 - sum(v for k, v in share.items() if k not in excl)
    return {"year": str(spec["year"]), "label": f"share of {spec['year']} GDP", "values": {k: round(v, 4) for k, v in out.items()}}


_SERIES_CACHE: dict = {}


def indicator_series(reg, ind_id: str, variant: str) -> pd.Series:
    """One variant of an indicator as exported (derived ones computed once)."""
    key = (ind_id, variant)
    if key not in _SERIES_CACHE:
        ind = next(i for i in reg.indicators if i.id == ind_id)
        sid = ind.variants[variant].source_id
        s = derive.compute(ind, reg)[0][sid].dropna() if ind.derive else store.as_of(sid)
        if ind.variants[variant].lag:
            s = s.copy()
            s.index = s.index - pd.DateOffset(months=ind.variants[variant].lag)
        _SERIES_CACHE[key] = s
    return _SERIES_CACHE[key]


def deflator_for(ind, reg, dates: pd.DatetimeIndex) -> dict | None:
    """Price index aligned to the indicator's dates (each date takes its month's value)."""
    spec = ind.deflate_with
    if not spec:
        return None
    p = indicator_series(reg, spec["indicator"], spec["variant"])
    months = dates.to_period("M").to_timestamp()
    vals = p.reindex(months).tolist()
    last = p.index.max()
    return {"values": _clean(vals), "latest": last.strftime("%Y-%m-%d"), "latest_value": float(p.iloc[-1]),
            "label": spec.get("label", "CPI")}


REM_LABELS = {"cpi": "REM expectation (median)", "core": "REM expectation, core (median)", "fx": "REM expectation (median)",
              "tamar": "REM expectation (median)", "gdp": "REM expectation (median)", "unemp": "REM expectation (median)"}


def rem_forecast(ind) -> dict | None:
    """The latest REM survey's expected path for each of the card's `forecast` entries."""
    if not ind.forecast:
        return None
    from .update import TABLES_DIR
    p = TABLES_DIR / "rem" / "paths.json"
    if not p.exists():
        return None
    paths = json.loads(p.read_text(encoding="utf-8"))
    items = []
    for f in ind.forecast:
        v = paths["vars"].get(f["rem"])
        if v and v["points"]:
            items.append({**f, "label": f.get("label") or REM_LABELS.get(f["rem"], "REM expectation"), "points": v["points"]})
    return {"survey": paths["survey"], "items": items} if items else None


def rem_outcomes() -> dict:
    """Actual values for the calendar years the REM forecasts, for comparison with its forecasts."""
    out = {}
    cpi = store.as_of("148.3_INIVELNAL_DICI_M_26")
    if not cpi.empty:
        dec = cpi[cpi.index.month == 12]
        out["cpi"] = {str(d.year): 100 * (v / dec.get(d - pd.DateOffset(years=1)) - 1) for d, v in dec.items()
                      if dec.get(d - pd.DateOffset(years=1)) is not None}
    gdp = store.as_of("3.2_OGP_D_2004_T_17")
    if not gdp.empty:
        yr = gdp.groupby(gdp.index.year).agg(["sum", "count"])
        yr = yr[yr["count"] == 4]["sum"]
        out["gdp"] = {str(y): 100 * (yr[y] / yr[y - 1] - 1) for y in yr.index if y - 1 in yr.index}
    fx = store.as_of("bcra:5")
    if not fx.empty:
        dec = fx[fx.index.month == 12]
        full = [y for y in sorted(set(dec.index.year)) if dec[dec.index.year == y].index.max().day >= 28]
        out["fx"] = {str(y): float(dec[dec.index.year == y].mean()) for y in full}
    prim = store.as_of("379.9_SUPERAVIT_017__23_94")
    if not prim.empty:
        yr = prim.groupby(prim.index.year).agg(["sum", "count"])
        out["primary"] = {str(y): float(r["sum"]) / 1000 for y, r in yr.iterrows() if r["count"] == 12}
    return {k: {y: float(v) for y, v in d.items()} for k, d in out.items()}


def observed_last(wide, ind=None):
    """The card's latest observation: the default variant's last date with data (other variants can
    run ahead: the exchange-rate band's limits are scheduled in advance), never after today
    (Buenos Aires); the whole card's last date if the default variant has none."""
    idx = wide.dropna(how="all").index
    try:
        sid = ind.variants[ind.default["variant"]].source_id if ind is not None else None
    except Exception:
        sid = None
    if sid in getattr(wide, "columns", []) and wide[sid].notna().any():
        idx = wide[sid].dropna().index
    today = pd.Timestamp.now(tz="America/Argentina/Buenos_Aires").tz_localize(None).normalize()
    past = idx[idx <= today]
    return (past.max() if len(past) else idx.max())


def release_last_obs(ind, wide) -> str:
    """The latest period the card's release calendar has delivered. Usually the card's own last
    date; the quarter tracker is quarterly but follows the monthly EMAE calendar, and its last
    quarter is dated by its first month, so it would always look a month or two behind."""
    last = observed_last(wide, ind)
    m = (ind.derive or {}).get("monthly_sa") if (ind.derive or {}).get("method") == "tracker" else None
    if m:
        s = store.as_of(m).dropna()
        if len(s):
            last = max(last, s.index.max())
    return last.strftime("%Y-%m-%d")


def _meta_status() -> tuple[dict, dict]:
    """Series metadata and status, for cards built outside the main loop."""
    status = json.loads(STATUS_PATH.read_text(encoding="utf-8")) if STATUS_PATH.exists() else {}
    return registry.load().series_meta(), status


def export_turns(ind, out: Path) -> dict | None:
    """The EMAE trend-cycle in real time (pipeline/emae_turns.py)."""
    from . import emae_turns
    try:
        res = emae_turns.build()
    except Exception as exc:
        print(f"skip {ind.id}: {exc}")
        return None
    last = res["releases"][-1]["data_to"]
    payload = {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
               "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
               "frequency": "M", "units": ind.units, "method_links": ind.method_links, "status": "ok", "last_obs": last,
               "turns": res, "source_files": source_files_for(ind, *_meta_status(), extra_ids=[emae_turns.SID])}
    (out / f"{ind.id}.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": "ok", "last_obs": last, "headline": False}


def export_ngdp(ind, out: Path) -> dict | None:
    """Nominal GDP and its target paths (pipeline/ngdp.py)."""
    from . import ngdp
    try:
        res = ngdp.build()
    except Exception as exc:
        print(f"skip {ind.id}: {exc}")
        return None
    last = res["dates"][-1]
    payload = {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
               "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
               "frequency": "M", "units": ind.units, "method_links": ind.method_links, "status": "ok", "last_obs": last,
               "ngdp": {**res, **(ind.table.get("params") or {})},
               "source_files": source_files_for(ind, *_meta_status(), extra_ids=[ngdp.REAL_SA, ngdp.REAL, ngdp.NOM, ngdp.EMAE_SA,
                                                                             *ngdp.M2_PRIVATE, "rem:cpi12"])}
    (out / f"{ind.id}.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": "ok", "last_obs": last, "headline": False}


def recession_extras(ind) -> dict:
    """The recession card's shading (Bry-Boschan recessions, open phase) and its track record, from the model file."""
    from .update import TABLES_DIR
    p = TABLES_DIR / "recession" / "model.json"
    if not p.exists():
        return {}
    m = json.loads(p.read_text(encoding="utf-8"))
    bands = [dict(b, **({"key": "Recessions dated on EMAE (Bry-Boschan, peak to trough)"} if i == 0 else {}))
             for i, b in enumerate(m.get("bands", []))]
    if m.get("open_phase"):
        bands.append({"start": m["open_phase"], "style": "outline",
                      "key": "Current decline, too recent to date (needs six months after the peak)"})
    ev = m.get("evaluation") or {}
    # The four measures side by side (shading switch and comparison table on the card).
    methods = None
    try:
        from . import store, summary
        sa = store.as_of("143.3_NO_PR_2004_A_31")
        prob = store.as_of("recession:smoothed")
        if len(sa.dropna()) and len(prob.dropna()):
            methods = summary.compare_methods(sa, prob, m.get("bands", []), m.get("open_phase"))
    except Exception as exc:   # the comparison is extra: never block the card
        print(f"recession methods: {exc}")
    return {"bands": bands or None, "methods": methods, "recession": {
        "median_entry": ev.get("median_entry"), "median_exit": ev.get("median_exit"),
        "false_alarms": len(ev.get("false_alarm_months", [])), "open_phase": m.get("open_phase"),
        "from": ev.get("from"), "missed": ev.get("missed", 0), "recessions": len(ev.get("entry", [])),
        "factor_check": m.get("factor_check"), "params": m.get("params")}}


def trend_note() -> str | None:
    """One line for the EMAE card's trend-cycle view."""
    from . import emae_turns
    try:
        s = emae_turns.build()["summary"]
    except Exception:
        return None
    f = lambda x: f"{x:g}"
    return (f"In real time, the trend-cycle has needed a median of {f(s['median_first_data_lag'])} months of data "
            f"(about {f(s['median_first_lag'])} months after the turn, counting the release lag) to signal a reversal since 2016; "
            f"{s['n_reversed']} single signals later turned back. See \"How Fast the Trend-Cycle Calls a Turn\" below.")


def export_table(ind, out: Path, status: dict, reg_meta: dict | None = None) -> dict | None:
    """Copy a full table (data/tables/<source>/*.json) next to the site data and write the card's payload."""
    import shutil
    from .update import TABLES_DIR
    src = TABLES_DIR / ind.table["source"]
    main = src / ind.table.get("file", "index.json")
    if not main.exists():
        print(f"skip {ind.id}: no table yet")
        return None
    dst = out / "tables" / ind.table["source"]
    dst.mkdir(parents=True, exist_ok=True)
    for f in src.rglob("*.json"):
        target = dst / f.relative_to(src)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, target)
    index = json.loads(main.read_text(encoding="utf-8"))
    if isinstance(index.get("years"), dict):
        last = max(d for ds in index["years"].values() for d in ds)
    else:
        last = index.get("latest")
    st = status.get(ind.table.get("status_id", ""), {})
    payload = {
        "id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
        "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
        "frequency": ind.frequency, "units": ind.units, "table": {**ind.table, "path": f"tables/{ind.table['source']}/"},
        "method_links": ind.method_links, "forecast": rem_forecast(ind),
        "outcomes": rem_outcomes() if ind.kind == "rem_revisions" else None,
        "years": index.get("years") if isinstance(index.get("years"), dict) else None, "groups": index.get("groups"), "group_labels": index.get("group_labels"),
        "status": st.get("status", "ok"), "last_obs": last,
        "last_checked": st.get("last_checked"), "last_changed": st.get("last_changed"),
        "source_files": source_files_for(ind, reg_meta, status),
        "summary": country_summary(index) if ind.kind == "country_index" else None,
    }
    if ind.display:
        payload.update(ind.display)
    (out / f"{ind.id}.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": payload["status"], "last_obs": last, "headline": False}


_IMF_CACHE: dict = {}


def export_imf(ind, out: Path, reg) -> dict | None:
    """The IMF program page (pipeline/imf_program.py): one payload per card, from one build."""
    from . import imf_program
    try:
        if "data" not in _IMF_CACHE:
            _IMF_CACHE["data"] = imf_program.build(reg)
        data = _IMF_CACHE["data"]
    except Exception as exc:
        print(f"skip {ind.id}: {exc}")
        return None
    view = (ind.display or {}).get("imf_view")
    last = {"nir": data["nir"]["latest"], "fiscal": data["fiscal"]["latest"]}.get(view, "2026-05-22")
    payload = {
        "id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
        "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
        "frequency": ind.frequency, "units": ind.units, "method_links": ind.method_links,
        "status": "ok", "last_obs": last, "imf_view": view, "imf": data,
        "source_files": [{"name": f"data/imf_program/{n}", "url": f"https://github.com/ncachanosky/argentina-economic-monitor/blob/main/data/imf_program/{n}"}
                         for n in {"benchmarks": ("benchmarks.csv",), "purchases": ("purchases.csv",), "status": ("calendar.csv",)}.get(view, ("targets.csv",))],
    }
    (out / f"{ind.id}.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": "ok", "last_obs": last, "headline": False}


def export_swap(ind, out: Path) -> dict | None:
    """The US Treasury's swap line with the BCRA: the ESF's monthly statements and a timeline."""
    from .sources import esf
    rows = esf.load()
    events_path = Path(__file__).resolve().parent.parent / "data" / "manual" / "us_swap_events.csv"
    if not rows or not events_path.exists():
        print(f"skip {ind.id}: no ESF statements or events")
        return None
    num = lambda v: None if v in (None, "") else float(v)
    stm = [{"month": k, "url": r["url"], "note": r["note"], **{c: num(r[c]) for c in esf.FIELDS[1:6]}}
           for k, r in sorted(rows.items())]
    with events_path.open(encoding="utf-8") as f:
        events = [r for r in csv.DictReader(line for line in f if not line.startswith("#"))]
    last = stm[-1]["month"] + "-01"
    payload = {
        "id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
        "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
        "frequency": ind.frequency, "units": ind.units, "method_links": ind.method_links,
        "status": "ok", "last_obs": last, "swap": {"statements": stm, "events": events},
        "source_files": [{"name": n, "url": f"https://github.com/ncachanosky/argentina-economic-monitor/blob/main/{n}"}
                         for n in ("data/tables/esf/statements.csv", "data/manual/us_swap_events.csv")],
    }
    (out / f"{ind.id}.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": "ok", "last_obs": last, "headline": False}


def export_scorecard(ind, out: Path, reg, status: dict) -> dict | None:
    """The economy under each presidency (pipeline/scorecard.py), from the cards just exported."""
    from . import scorecard
    try:
        table = scorecard.build(out, reg.presidencies)
        slugs = {tp["id"]: tp.get("slug", tp["id"]) for tp in reg.topics}
        for r in table["rows"]:
            r["slug"] = slugs.get(r["topic"], r["topic"])
    except Exception as exc:
        print(f"skip {ind.id}: {exc}")
        return None
    payload = {
        "id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
        "description": ind.description, "note": ind.note, "source_label": ind.source_label, "wide": True,
        "frequency": ind.frequency, "units": ind.units, "method_links": ind.method_links,
        "status": "ok", "last_obs": table["latest"], "scorecard": table,
    }
    (out / f"{ind.id}.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title, "short_title": ind.short_title,
            "status": "ok", "last_obs": table["latest"], "headline": False}


def country_summary(index: dict, iso: str = "ARG") -> dict | None:
    """Argentina's overall score and ranks in a cross-country index, for the page's tile."""
    c = next((x for x in index.get("countries", []) if x["iso"] == iso), None)
    if not c:
        return None
    region = [x for x in index["countries"] if x["region"] == c["region"]]
    return {"score": c["score"]["overall"], "rank": c["rank"]["overall"], "count": index["count"],
            "region_rank": c["region_rank"], "region_count": len(region), "year": c["year"]}


def first_seen(series_id: str) -> tuple[str, str] | None:
    """(latest period, vintage when it first appeared) for a stored series; None if it came with the first load."""
    h = store.load(series_id)
    if h.empty:
        return None
    last = h["date"].max()
    seen = h.loc[h["date"] == last, "vintage"].min()
    if seen == h["vintage"].min():          # part of the initial history, not a release we saw
        return None
    return pd.Timestamp(last).strftime("%Y-%m-%d"), str(seen)


SPAN_MONTHS = {"Q": 2, "S": 5, "Y": 11, "A": 11}


def updates(reg, days_back: int = 21, days_ahead: int = 21, card_last: dict | None = None) -> dict:
    """Recent releases (new periods seen in the last weeks) and scheduled releases ahead (INDEC and the BCRA's reports).

    `card_last` (card id -> its last observation, as exported) keeps a card from being listed
    with a period its chart does not show yet: an input that runs ahead of the card (the
    Finanzas interest lines of the budget table, say) is a new month for that input only."""
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    recent = []
    meta = reg.series_meta()
    for ind in reg.indicators:
        if ind.hidden or ind.unlisted or ind.frequency == "D" or ind.kind in registry.TABLE_KINDS:
            continue
        # Only releases of monthly or slower source series (daily inputs change every day).
        ids = [sid for sid in ind.input_ids() if sid in meta and meta[sid]["frequency"] != "D"]
        seen = [x for x in (first_seen(sid) for sid in ids) if x]
        if card_last and card_last.get(ind.id):
            limit = (pd.Timestamp(card_last[ind.id]) + pd.DateOffset(months=SPAN_MONTHS.get(ind.frequency, 0))).strftime("%Y-%m-%d")
            seen = [x for x in seen if x[0] <= limit]
        if not seen:
            continue
        period, vintage = max(seen, key=lambda x: (x[1], x[0]))
        if pd.Timestamp(vintage) >= today - pd.Timedelta(days=days_back):
            recent.append({"id": ind.id, "title": ind.short_title, "topic": ind.topic, "frequency": ind.frequency,
                           "period": period, "seen": vintage})
    recent.sort(key=lambda r: (r["seen"], r["title"]), reverse=True)
    ahead = []
    status = json.loads(STATUS_PATH.read_text(encoding="utf-8")) if STATUS_PATH.exists() else {}
    for key, cal in reg.releases.items():
        inds = reg.release_cards(key)
        cards = [{"id": i.id, "title": i.short_title, "topic": i.topic} for i in inds][:3]
        last = max((status.get(i, {}).get("last_obs") or "" for ind in inds for i in ind.input_ids()), default="")
        for d in cal.get("dates", []):
            day = pd.Timestamp(d["date"])
            # From yesterday (UTC): the home page picks "today" in Buenos Aires time.
            if today - pd.Timedelta(days=1) <= day <= today + pd.Timedelta(days=days_ahead):
                ahead.append({"date": d["date"], "period": d["period"], "name": cal.get("name"), "frequency": cal.get("frequency", "M"),
                              "publisher": cal.get("publisher", "INDEC"), "key": key, "indicators": cards,
                              "in_monitor": bool(last) and last[:7] >= d["period"]})
    ahead.sort(key=lambda r: (r["date"], r["name"]))
    # The home page lists the latest twelve; the RSS feeds use them all.
    return {"today": today.strftime("%Y-%m-%d"), "recent": recent[:12], "recent_all": recent, "ahead": ahead}


def export(out: Path) -> None:
    reg = registry.load()
    status = json.loads(STATUS_PATH.read_text(encoding="utf-8")) if STATUS_PATH.exists() else {}
    meta = reg.series_meta()
    out.mkdir(parents=True, exist_ok=True)
    (out / "vintages").mkdir(exist_ok=True)

    manifest_inds = []
    deferred = []
    for ind in reg.indicators:
        if ind.hidden:
            continue
        if ind.kind == "scorecard":        # built from the other cards' exported data, after them
            deferred.append((len(manifest_inds), ind))
            continue
        if ind.kind == "swap":
            entry = export_swap(ind, out)
            if entry:
                manifest_inds.append(entry)
            continue
        if ind.kind == "imf":
            entry = export_imf(ind, out, reg)
            if entry:
                manifest_inds.append(entry)
            continue
        if ind.kind in registry.TABLE_KINDS:
            entry = export_turns(ind, out) if ind.kind == "turns" else export_ngdp(ind, out) if ind.kind == "ngdp" else export_table(ind, out, status, meta)
            if entry:
                if ind.display and ind.display.get("also_on"):
                    entry["also_on"] = ind.display["also_on"]
                manifest_inds.append(entry)
            continue
        ids = [v.source_id for v in ind.variants.values()]
        derived_info = None
        if ind.derive:
            try:
                wide, derived_info = derive.compute(ind, reg)
            except Exception as exc:
                print(f"skip {ind.id}: {exc}")
                continue
        else:
            wide = store.latest_frame(ids)
        if wide.empty:
            print(f"skip {ind.id}: no data yet")
            continue

        for v in ind.variants.values():
            if v.lag and v.source_id in wide:
                # The source dates the value at its release month; place it at the month it measures.
                s = wide[v.source_id].dropna()
                s.index = s.index - pd.DateOffset(months=v.lag)
                wide[v.source_id] = s.reindex(wide.index)
        raw_wide = wide.copy()
        if ind.index_base:
            # Show levels as an index: the base year's average = 100 (per series).
            yr = wide.loc[str(ind.index_base)]
            wide = wide.apply(lambda col: col / yr[col.name].mean() * 100 if yr[col.name].notna().any() else col)

        status_ids = ind.input_ids()
        if ind.derive and ind.derive["method"] == "reweight":
            comp = next(i for i in reg.indicators if i.id == ind.derive["components"])
            status_ids += [v.source_id for v in comp.variants.values()]
        st = [status.get(sid, {}) for sid in status_ids]
        worst = "error" if any(s.get("status") == "error" for s in st) else (
            "stale" if any(s.get("status") == "stale" for s in st) else "ok")
        changed = [s.get("last_changed") for s in st if s.get("last_changed")]
        checked = [s.get("last_checked") for s in st if s.get("last_checked")]

        payload = {
            "id": ind.id,
            "topic": ind.topic,
            "kind": ind.kind,
            "title": ind.title,
            "short_title": ind.short_title,
            "description": ind.description,
            "units": ind.units,
            "measure": ind.measure,
            "transforms": ind.transforms,
            "component_noun": ind.component_noun,
            "wide": ind.wide,
            "bar_transform": ind.bar_transform,
            "frequency": ind.frequency,
            "source_units": ind.source_units,
            "note": ind.note,
            "caveat": ind.caveat,
            "plain_level": ind.plain_level,
            "yearly": ind.yearly,
            "ref_line": ind.ref_line,
            "method_links": ind.method_links,
            "statement": ind.statement,
            "overlay_default": ind.overlay_default,
            "muted": ind.muted,
            "term_shading": ind.term_shading,
            "term_marks": ind.term_marks,
            "term_colored": ind.term_colored,
            "forecast": rem_forecast(ind),
            "fan": ind.fan,
            "secondary_bar": ind.secondary_bar,
            "source_label": ind.source_label,
            "source_files": source_files_for(ind, meta, status),
            "default": ind.default,
            "headline": ind.headline,
            "overlay": ind.overlay,
            "log_level": ind.log_level,
            "bands": ind.bands,
            "summary_windows": ind.summary_windows,
            "annual_table": ind.annual_table,
            "bar_transforms": ind.bar_transforms,
            "view_start": ind.view_start,
            "emphasis": ind.emphasis,
            "composition": ind.composition,
            "episodes": reg.episodes_for(ind.id) or None,
            "ranges": ind.ranges,
            "derived": derived_info,
            "status": worst,
            "last_obs": observed_last(wide, ind).strftime("%Y-%m-%d"),
            "last_changed": max(changed) if changed else None,
            "last_checked": max(checked) if checked else None,
            "next_release": reg.next_release(ind, release_last_obs(ind, wide)),
            "dates": [d.strftime("%Y-%m-%d") for d in wide.index],
            "variants": {
                k: {
                    "label": v.label,
                    "source_id": v.source_id,
                    "source_url": DATOS_GOB_SERIES_URL.format(id=v.source_id)
                    if ind.source == "datos_gob" and not v.source_id.startswith("indec_") else None,
                    "values": _clean(wide[v.source_id].tolist()),
                }
                for k, v in ind.variants.items()
            },
        }
        if ind.deflate_with:
            payload["deflator"] = deflator_for(ind, reg, wide.index)
        if ind.kind == "contributions":
            payload["contributions"] = contributions(ind, raw_wide)
        if ind.weights:
            payload["weights"] = sector_weights(ind, reg)
        if ind.display:
            payload.update(ind.display)
        if ind.id == "emae":
            tn = trend_note()
            if tn:
                payload["variant_notes"] = {"trend": tn, "trend_link": "ind-emae_turns"}
        if ind.source == "recession":
            payload.update(recession_extras(ind))
        rd = (ind.display or {}).get("radar") or {}
        if rd.get("peers") or rd.get("rank"):
            # Radar comparisons: the same components for other countries (registry `radar.peers`), and
            # a rank for the summary line (`radar.rank`), on the card's dates.
            idx = pd.to_datetime(payload["dates"])
            def _on(sid):
                try:
                    v = store.as_of(sid).reindex(idx)
                except Exception:
                    return None
                return None if v.isna().all() else [None if pd.isna(x) else round(float(x), 4) for x in v.values]
            peers = []
            for pr in rd.get("peers") or []:
                vals = {k: _on(f"{pr['prefix']}:{k}") for k in rd["axes"] + ([rd["summary"]] if rd.get("summary") else [])}
                if all(vals[k] for k in rd["axes"]):
                    peers.append({"key": pr["key"], "label": pr["label"], "values": vals})
            payload["radar_peers"] = peers
            if rd.get("rank"):
                payload["radar_rank"] = {k: _on(v) for k, v in rd["rank"].items()}
        if (ind.display or {}).get("revisions"):
            # Earlier versions of the series and how its first prints were revised (pipeline/revisions.py).
            try:
                from . import revisions
                rv = ind.display["revisions"]
                vid = ind.variants[rv.get("variant", "sa")].source_id
                key = rv.get("variant", "sa")
                shown = (payload.get("variants") or {}).get(key, {}).get("values")
                payload["revisions"] = revisions.payload(vid, payload["dates"], ind.frequency, shown)
            except Exception as exc:   # extra: never block the card
                print(f"revisions for {ind.id}: {exc}")
        (out / f"{ind.id}.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")

        # The downloadable "all data" CSV keeps the source units (e.g. millions of 2004 pesos).
        csv = raw_wide.rename(columns={v.source_id: v.label for v in ind.variants.values()})
        csv.index.name = "date"
        csv.to_csv(out / f"{ind.id}.csv", float_format="%.6g", date_format="%Y-%m-%d")

        hist = []
        for k, v in ind.variants.items():
            h = store.load(v.source_id)
            if not h.empty:
                hist.append(h.assign(variant=k, series_id=v.source_id))
        if hist:
            pd.concat(hist)[["variant", "series_id", "vintage", "date", "value"]].to_csv(
                out / "vintages" / f"{ind.id}.csv", index=False, date_format="%Y-%m-%d"
            )

        if ind.unlisted:
            continue
        manifest_inds.append({
            "id": ind.id, "topic": ind.topic, "kind": ind.kind, "title": ind.title,
            "short_title": ind.short_title, "status": worst, "last_obs": payload["last_obs"],
            "headline": bool(ind.headline), "frequency": ind.frequency, "units": ind.units,
            **({"also_on": ind.display["also_on"]} if ind.display and ind.display.get("also_on") else {}),
        })

    for pos, ind in reversed(deferred):
        entry = export_scorecard(ind, out, reg, status)
        if entry:
            manifest_inds.insert(pos, entry)

    # Each card's description, for the site search (site/js/app.js, setupSearch).
    desc = {ind.id: " ".join((ind.description or "").split()) for ind in reg.indicators}
    for e in manifest_inds:
        e.setdefault("description", desc.get(e["id"], ""))
    manifest = {
        "site": reg.site,
        "topics": reg.topics,
        "presidencies": reg.presidencies,
        "party_colors": reg.party_colors,
        "indicators": manifest_inds,
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"exported {len(manifest_inds)} indicators to {out}")
    from . import dashboard
    dashboard.write(out)
    card_last = {e["id"]: e["last_obs"] for e in manifest_inds if e.get("last_obs")}
    (out / "updates.json").write_text(json.dumps(updates(reg, card_last=card_last), separators=(",", ":")), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=ROOT / "site" / "data")
    args = ap.parse_args(argv)
    export(args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
