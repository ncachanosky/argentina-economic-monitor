"""The quarter in data: one image a quarter with eight indicators, to share on social media.

For the last complete calendar quarter, eight tiles: inflation, activity (EMAE), the primary
balance, GDP, the real exchange rate (with the official rate and the CCL gap), gross reserves
(with net), country risk and real wages. Each shows its latest value within the quarter, the
same measure a quarter earlier, a small line of the last two years with the quarter shaded and
its first and last values labelled, and its own period, since the official releases lag the
calendar. Square (1080x1080) and portrait (1080x1350), English and Spanish, with a post to paste.

An edition is provisional until its freeze date (the 16th of the month after the quarter, once
the CPI for its last month is out); the first build from then on draws it one last time into
data/social/quarter/, which the workflow commits, and later builds serve that image unchanged.
Frozen editions make the archive on the About page. Written to <out>/social/quarter/.
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from .release_cards import (BG, COPPER, COPPER_INK, FONTS, INK, INK2, INK3, NAME, RULE, SHORT, _fonts, _load, _s,
                            num)

SIZES = {"square": (10.8, 10.8), "portrait": (10.8, 13.5)}
DPI = 100


def q_label(q: pd.Period, lang: str) -> str:
    m0, m1 = q.start_time.month, q.end_time.month
    return (f"Q{q.quarter} {q.year} ({SHORT[lang][m0 - 1]}–{SHORT[lang][m1 - 1]})" if lang == "en"
            else f"{q.quarter}.º trimestre de {q.year} ({SHORT[lang][m0 - 1]}–{SHORT[lang][m1 - 1]})")


def _upto(s: pd.Series, end: pd.Timestamp) -> pd.Series:
    return s[s.index <= end]


def _per_m(ts: pd.Timestamp, lang: str) -> str:
    return f"{SHORT[lang][ts.month - 1]} {ts.year}"


def tiles(out: Path, q: pd.Period, lang: str) -> list[dict]:
    """The eight tiles: {name, value, sub, prev, period, line (series), shade (start, end), kind, dec}.

    `prev` is the same headline measure one quarter earlier; `dec` the decimals for the labels
    on the first and last points of the small chart."""
    E = lang == "en"
    end, start = q.end_time.normalize(), q.start_time
    prev_end = (q - 1).end_time.normalize()
    out_t = []

    def at(s: pd.Series, t: pd.Timestamp):
        s = _upto(s.dropna(), t)
        return (s.index[-1], s.iloc[-1]) if len(s) else (None, None)

    def day(t: pd.Timestamp) -> str:
        return f"{t.day} {SHORT[lang][t.month - 1]} {t.year}"

    def pq(t: pd.Timestamp) -> pd.Timestamp:
        """The end of the quarter before the one `t` falls in: a tile's own previous quarter."""
        return (t.to_period("Q") - 1).end_time.normalize()

    def pct(x, sign=False):
        return None if x is None or pd.isna(x) else num(x, 1, lang, sign) + "%"

    # 1. Inflation: 12 months to the quarter's last month, and the quarter's monthly rates.
    p = _load(out, "cpi")
    if p:
        lv = _upto(_s(p, "headline"), end)
        mom = (lv / lv.shift(1) - 1) * 100
        yoy = (lv / lv.shift(12) - 1) * 100
        inq = mom[(mom.index >= start) & (mom.index <= end)]
        qcum = ((1 + inq / 100).prod() - 1) * 100 if len(inq) == 3 else None
        out_t.append({"name": "Inflation" if E else "Inflación", "value": pct(yoy.iloc[-1]),
                      "prev": pct(at(yoy, pq(lv.index[-1]))[1]),
                      "sub": (f"over 12 months · {' / '.join(num(x, 1, lang) for x in inq)}% a month" if E
                              else f"en 12 meses · {' / '.join(num(x, 1, lang) for x in inq)}% mensual")
                      + ((f" · {num(qcum, 1, lang)}% in the quarter" if E else f" · {num(qcum, 1, lang)}% en el trimestre") if qcum is not None else ""),
                      "period": _per_m(lv.index[-1], lang), "line": mom.iloc[-24:], "kind": "bars", "dec": 1})
    # 2. Activity: EMAE, seasonally adjusted, quarter average against the previous quarter.
    p = _load(out, "emae")
    if p:
        sa = _upto(_s(p, "sa"), end)
        qa = sa.groupby(sa.index.to_period("Q")).agg(["mean", "count"])
        qa = qa[qa["count"] == 3]["mean"]
        if len(qa) > 1:
            last_q = qa.index[-1]
            ch = (qa / qa.shift(1) - 1) * 100
            m_ch = (sa.iloc[-1] / sa.iloc[-2] - 1) * 100
            out_t.append({"name": "Activity (EMAE)" if E else "Actividad (EMAE)", "value": pct(ch.iloc[-1], True),
                          "prev": pct(ch.iloc[-2], True) if len(ch) > 2 else None,
                          "sub": (f"quarter on quarter, seasonally adjusted · {num(m_ch, 1, lang, True)}% in {SHORT[lang][sa.index[-1].month - 1]}" if E
                                  else f"trimestral, desestacionalizado · {num(m_ch, 1, lang, True)}% en {SHORT[lang][sa.index[-1].month - 1]}"),
                          "period": q_label(last_q, lang).split(" (")[0], "line": sa.iloc[-24:], "kind": "line", "dec": 0})
    # Order: the grid reads by rows, so activity and GDP stack in the right-hand column.
    # 3. Primary balance: 12 months as % of GDP, and the quarter's total.
    p, g = _load(out, "fiscal_balance_monthly"), _load(out, "fiscal_balance")
    if p and g:
        pr = _upto(_s(p, "primary"), end)
        gp = _upto(_s(g, "primary"), end)
        inq = pr[(pr.index >= start) & (pr.index <= end)]
        amt = (f"$ {num(inq.sum() / 1e6, 2, lang)} " + ("tn" if E else "billones")) if len(inq) == 3 else None
        out_t.append({"name": "Primary balance" if E else "Resultado primario", "value": pct(gp.iloc[-1], True),
                      "prev": pct(at(gp, pq(gp.index[-1]))[1], True),
                      "sub": ("of GDP over 12 months" if E else "del PIB en 12 meses")
                      + ((f" · {amt} in the quarter" if E else f" · {amt} en el trimestre") if amt else ""),
                      "period": _per_m(gp.index[-1], lang), "line": gp.iloc[-24:], "kind": "line", "zero": True, "dec": 1})
    # 4. GDP: the latest quarter published by the quarter's end (it comes out about 11 weeks later).
    p = _load(out, "gdp")
    if p:
        sa, og = _upto(_s(p, "sa"), end), _upto(_s(p, "original"), end)
        qoq = (sa / sa.shift(1) - 1) * 100
        yoy = (og / og.shift(4) - 1) * 100
        out_t.append({"name": "GDP" if E else "PIB", "value": pct(qoq.iloc[-1], True), "prev": pct(qoq.iloc[-2], True),
                      "sub": (f"quarter on quarter, seasonally adjusted · {num(yoy.iloc[-1], 1, lang, True)}% y/y" if E
                              else f"trimestral, desestacionalizado · {num(yoy.iloc[-1], 1, lang, True)}% interanual"),
                      "period": q_label(sa.index[-1].to_period("Q"), lang).split(" (")[0], "line": qoq.iloc[-8:], "kind": "bars",
                      "shade": (sa.index[-1], sa.index[-1] + pd.offsets.QuarterEnd(0)), "dec": 1})
    # 5. Real exchange rate: BCRA multilateral index at quarter-end; the official rate and the CCL gap.
    p = _load(out, "fx_rer")
    if p:
        rer = _s(p, "m")
        t1, v1 = at(rer, end)
        _, v0 = at(rer, prev_end)
        ctx = []
        f = _load(out, "fx_official")
        if f:
            fx = _s(f, "wholesale")
            _, n1 = at(fx, end)
            _, n0 = at(fx, prev_end)
            if n1 is not None and n0:
                ctx.append((f"official $ {num(n1, 0, lang)} ({num((n1 / n0 - 1) * 100, 1, lang, True)}%)" if E
                            else f"oficial $ {num(n1, 0, lang)} ({num((n1 / n0 - 1) * 100, 1, lang, True)}%)"))
        gp_ = _load(out, "fx_gaps")
        if gp_:
            _, gap = at(_s(gp_, "ccl"), end)
            if gap is not None:
                ctx.append((f"CCL gap {num(gap, 1, lang)}%" if E else f"brecha CCL {num(gap, 1, lang)}%"))
        if v1 is not None:
            out_t.append({"name": "Real exchange rate" if E else "Tipo de cambio real", "value": num(v1, 1, lang),
                          "prev": num(v0, 1, lang) if v0 is not None else None,
                          "sub": " · ".join([("index, Dec 2015 = 100; higher: weaker peso" if E
                                              else "índice, dic 2015 = 100; más alto: peso más débil")] + ctx),
                          "period": day(t1), "line": _upto(rer.resample("ME").last(), end).iloc[-24:], "kind": "line", "dec": 1})
    # 6. Reserves: gross at quarter-end; net (the standard definition) in the context line.
    p = _load(out, "net_reserves")
    if p:
        r = _s(p, "gross")
        t1, v1 = at(r, end)
        _, v0 = at(r, prev_end)
        tn, vn = at(_s(p, "standard"), end)
        bn = lambda v: f"US$ {num(v / 1e3, 1, lang)} " + ("bn" if E else "mil M")
        if v1 is not None and v0:
            net = ((f" · net {bn(vn)} ({tn.day} {SHORT[lang][tn.month - 1]})" if E else f" · netas {bn(vn)} ({tn.day} {SHORT[lang][tn.month - 1]})")
                   if vn is not None else "")
            out_t.append({"name": "Gross reserves" if E else "Reservas brutas", "value": bn(v1), "prev": bn(v0),
                          "sub": (f"{num((v1 - v0) / 1e3, 1, lang, True)} bn in the quarter" if E else f"{num((v1 - v0) / 1e3, 1, lang, True)} mil M en el trimestre") + net,
                          "period": day(t1), "line": _upto(r.resample("ME").last(), end).iloc[-24:] / 1e3, "kind": "line", "dec": 1})
    # 7. Country risk at quarter-end.
    p = _load(out, "country_risk")
    if p:
        c = _s(p, "embi")
        t1, v1 = at(c, end)
        _, v0 = at(c, prev_end)
        bp = " bp" if E else " pb"
        if v1 is not None and v0:
            out_t.append({"name": "Country risk" if E else "Riesgo país", "value": num(v1, 0, lang) + bp, "prev": num(v0, 0, lang) + bp,
                          "sub": (f"{num(v1 - v0, 0, lang, True)} bp in the quarter (JP Morgan EMBI)" if E else f"{num(v1 - v0, 0, lang, True)} pb en el trimestre (EMBI de JP Morgan)"),
                          "period": day(t1), "line": _upto(c.resample("ME").last(), end).iloc[-24:], "kind": "line", "dec": 0})
    # 8. Real wages: registered private sector, latest month against a year earlier.
    p = _load(out, "labor_wages_real")
    if p:
        # The card's indices are nominal; the chart deflates them with the CPI it carries.
        defl = pd.Series(p["deflator"]["values"], index=pd.to_datetime(p["dates"]), dtype=float)
        w = _upto((_s(p, "private") / defl).dropna(), end)
        yoy = (w / w.shift(12) - 1) * 100
        q3 = (w.iloc[-1] / w.iloc[-4] - 1) * 100 if len(w) > 3 else None
        out_t.append({"name": "Real wages" if E else "Salario real", "value": pct(yoy.iloc[-1], True),
                      "prev": pct(at(yoy, pq(w.index[-1]))[1], True),
                      "sub": ("registered private, against a year earlier" if E else "privados registrados, interanual")
                      + ((f" · {num(q3, 1, lang, True)}% in 3 months" if E else f" · {num(q3, 1, lang, True)}% en 3 meses") if q3 is not None else ""),
                      "period": _per_m(w.index[-1], lang), "line": (w / w.iloc[-24:].iloc[0] * 100).iloc[-24:], "kind": "line", "dec": 0})
    for t in out_t:
        t.setdefault("shade", (start, end))     # GDP: its own (earlier) quarter
    return out_t


def draw(ts: list[dict], q: pd.Period, lang: str, fmt: str, path: Path, site: str,
         as_of: pd.Timestamp | None = None, provisional: bool = False) -> None:
    import textwrap

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    sans, serif = _fonts()
    w, h = SIZES[fmt]
    tall = fmt == "portrait"
    fig = plt.figure(figsize=(w, h), dpi=DPI, facecolor=BG)
    fig.add_artist(plt.Rectangle((0, 1 - 0.012 * 10.8 / h), 1, 0.012 * 10.8 / h, transform=fig.transFigure, color=COPPER))
    L = 0.055
    u = 10.8 / h                                   # vertical unit: fractions scaled to the square
    logo = Path(__file__).resolve().parents[1] / "site" / "img" / "icon-192.png"
    top = 1 - 0.075 * u
    lw = 0.065
    if logo.exists():
        a = fig.add_axes([L, top - lw * w / h + 0.012 * u, lw, lw * w / h])
        a.imshow(plt.imread(str(logo)))
        a.axis("off")
    x0 = L + lw + 0.015
    fig.text(x0, top - 0.005 * u, NAME[lang], fontsize=18, color=INK, family=sans, weight="bold", va="center")
    fig.text(x0, top - 0.042 * u, ("THE QUARTER IN DATA" if lang == "en" else "EL TRIMESTRE EN DATOS"), fontsize=13, color=COPPER_INK, family=sans, va="center")
    # A QR code to the Monitor's home page (the Spanish one on Spanish images), top right.
    try:
        import numpy as np
        import qrcode
        qr = qrcode.QRCode(border=1, box_size=8)
        qr.add_data(site + ("es/" if lang == "es" else ""))
        img = qr.make_image(fill_color=INK, back_color=BG).convert("RGB")
        qs = 0.11                                   # width, as a share of the figure
        qa = fig.add_axes([1 - L - qs, top - qs * w / h + 0.03 * u, qs, qs * w / h])
        qa.imshow(np.asarray(img), interpolation="nearest")
        qa.axis("off")
    except ImportError:                            # without the package, the image goes without it
        pass
    fig.text(L, top - 0.125 * u, q_label(q, lang), fontsize=34 if tall else 30, color=COPPER_INK, family=serif, weight="bold", va="center")
    if as_of is not None:
        d = f"{as_of.day} {SHORT[lang][as_of.month - 1]} {as_of.year}"
        fig.text(1 - L, top - 0.125 * u, (("Provisional · " if lang == "en" else "Provisorio · ") if provisional else "")
                 + (f"data as of {d}" if lang == "en" else f"datos al {d}"),
                 fontsize=10.5, color=COPPER_INK if provisional else INK3, family=sans, va="center", ha="right",
                 weight="bold" if provisional else "normal")
    # The grid: 2 columns x 4 rows.
    g_top, g_bot = top - 0.175 * u, 0.1 * u
    rows, cols = 4, 2
    gap_x, gap_y = 0.03, 0.018 * u
    tw = (1 - 2 * L - gap_x) / cols
    th = (g_top - g_bot - gap_y * (rows - 1)) / rows
    for k, t in enumerate(ts[:8]):
        r, c = divmod(k, cols)
        x = L + c * (tw + gap_x)
        y = g_top - (r + 1) * th - r * gap_y
        fig.add_artist(plt.Rectangle((x, y), tw, th, transform=fig.transFigure, facecolor="white", edgecolor=RULE, lw=1, zorder=0))
        pad = 0.018
        fig.text(x + pad, y + th - 0.022 * u, t["name"].upper(), fontsize=11.5, color=COPPER_INK, family=sans, va="top")
        fig.text(x + tw - pad, y + th - 0.022 * u, t["period"], fontsize=10.5, color=INK3, family=sans, va="top", ha="right")
        fig.text(x + pad, y + th - 0.058 * u, t["value"], fontsize=27 if tall else 24, color=INK, family=sans, weight="bold", va="top")
        sub = textwrap.wrap(t["sub"], 35 if not tall else 33)[:3]
        fig.text(x + pad, y + th * (0.4 if not tall else 0.5), "\n".join(sub), fontsize=9.5 if not tall else 10.5, color=INK2, family=sans, va="top", linespacing=1.25)
        # The same measure a quarter earlier, under the small chart.
        if t.get("prev"):
            fig.text(x + tw - pad, y + th * 0.07, ("previous quarter: " if lang == "en" else "trimestre anterior: ") + t["prev"],
                     fontsize=9.5 if not tall else 10.5, color=INK3, family=sans, va="bottom", ha="right")
        ax = fig.add_axes([x + tw * 0.58, y + th * 0.22, tw * 0.38, th * 0.42])
        ax.set_zorder(3)                           # above the tile's background
        _spark(ax, t, lang, sans)
    fig.text(L, 0.055 * u, site.replace("https://", "") + ("es/" if lang == "es" else ""), fontsize=13, color=INK, family=sans, weight="bold", va="center")
    fig.text(1 - L, 0.055 * u, "INDEC · BCRA · Hacienda · JP Morgan", fontsize=10.5, color=INK3, family=sans, va="center", ha="right")
    fig.savefig(path, dpi=DPI, facecolor=BG)
    plt.close(fig)


def _spark(ax, t: dict, lang: str = "en", family: str | None = None) -> None:
    s = t["line"].dropna()
    ax.set_facecolor("none")
    for sp in ax.spines.values():
        sp.set_visible(False)
    ax.set_xticks([])
    ax.set_yticks([])
    if s.empty:
        return
    a, b = t["shade"]
    ax.axvspan(a, b, color=COPPER, alpha=0.10, lw=0)
    if t["kind"] == "bars":
        wdt = 22 if len(s) > 1 and (s.index[1] - s.index[0]).days < 40 else 60
        ax.bar(s.index, s.values, width=wdt, color=["#B9C1C7" if d < a else COPPER for d in s.index])
        ax.axhline(0, color=INK3, lw=0.6)
    else:
        ax.plot(s.index, s.values, color=COPPER, lw=1.8)
        ax.plot(s.index[-1:], s.values[-1:], "o", color=COPPER, ms=4)
        if t.get("zero"):
            ax.axhline(0, color=INK3, lw=0.6)
    ax.set_xlim(s.index[0] - pd.Timedelta(days=10), max(s.index[-1], b) + pd.Timedelta(days=10))
    # The first and last values, in small type, so the line has a scale.
    lo, hi = min(s.min(), 0) if t["kind"] == "bars" or t.get("zero") else s.min(), max(s.max(), 0) if t["kind"] == "bars" else s.max()
    ax.set_ylim(lo - (hi - lo) * 0.2, hi + (hi - lo) * 0.3)
    for i, ha in ((0, "left"), (-1, "right")):
        v = s.iloc[i]
        # On a line, clear the neighbouring points too.
        y = v if t["kind"] == "bars" else (s.iloc[:3].max() if i == 0 else s.iloc[-3:].max())
        ax.annotate(num(v, t.get("dec", 1), lang), (s.index[i], y), xytext=(0, 4 if v >= 0 or t["kind"] != "bars" else -4),
                    textcoords="offset points", ha=ha, va="bottom" if v >= 0 or t["kind"] != "bars" else "top",
                    fontsize=8, color=INK2, family=family)


def last_complete_quarter(today: pd.Timestamp | None = None) -> pd.Period:
    today = today or pd.Timestamp.today()
    return today.to_period("Q") - 1


FREEZE_DAY = 16     # of the month after the quarter: after the CPI for its last month (about the 13th-15th)
ARCHIVE = Path(__file__).resolve().parents[1] / "data" / "social" / "quarter"


def freeze_date(q: pd.Period) -> pd.Timestamp:
    """The day the quarter's edition is frozen: its last month's CPI is out by then."""
    return (q + 1).start_time.normalize() + pd.Timedelta(days=FREEZE_DAY - 1)


def _render(out: Path, d: Path, q: pd.Period, site: str, as_of: pd.Timestamp, provisional: bool) -> list[dict]:
    made = []
    for lang in ("en", "es"):
        ts = tiles(out, q, lang)
        if len(ts) < 6:
            continue
        files = {}
        for fmt in SIZES:
            name = f"quarter-{q.year}q{q.quarter}-{lang}-{fmt}.png"
            draw(ts, q, lang, fmt, d / name, site, as_of, provisional)
            files[fmt] = name
        url = site + ("es/" if lang == "es" else "")
        post = ((f"Argentina, {q_label(q, lang)}, in eight numbers: " if lang == "en" else f"La Argentina, {q_label(q, lang)}, en ocho números: ")
                + "; ".join(f"{t['name'].lower() if lang == 'es' else t['name']} {t['value']}" for t in ts) + f". {url}")
        made.append({"quarter": f"{q.year}Q{q.quarter}", "lang": lang, "files": files, "post": post,
                     "as_of": as_of.date().isoformat(), "provisional": provisional})
    return made


def build(out: Path, site: str, q: pd.Period | None = None, archive: Path | None = ARCHIVE,
          today: pd.Timestamp | None = None) -> list[dict]:
    """The current edition and the archive of frozen ones, into <out>/social/quarter/.

    Until its freeze date the last complete quarter's image is redrawn on each build and marked
    provisional. On the first build on or after that date it is drawn once more and kept in
    `archive` (data/social/quarter/, committed by the workflow); from then on that image is
    served as it is, so a shared edition does not change under revisions. Returns the entries,
    the current quarter's first, each {quarter, lang, files, post, as_of, provisional}."""
    today = (today or pd.Timestamp.today()).normalize()
    q = q or last_complete_quarter(today)
    d = out / "social" / "quarter"
    d.mkdir(parents=True, exist_ok=True)
    key = f"{q.year}Q{q.quarter}"
    frozen = []
    if archive is not None and (archive / "index.json").exists():
        frozen = json.loads((archive / "index.json").read_text(encoding="utf-8"))
    if not any(m["quarter"] == key for m in frozen):
        if archive is not None and today >= freeze_date(q):
            archive.mkdir(parents=True, exist_ok=True)
            new = _render(out, archive, q, site, today, False)
            if new:
                frozen = [m for m in frozen if m["quarter"] != key] + new
                (archive / "index.json").write_text(json.dumps(frozen, ensure_ascii=False, indent=1), encoding="utf-8")
            current = new
        else:
            current = _render(out, d, q, site, today, True)
    else:
        current = [m for m in frozen if m["quarter"] == key]
    if archive is not None:
        import shutil
        for m in frozen:
            for name in m["files"].values():
                if (archive / name).exists():
                    shutil.copy2(archive / name, d / name)
    past = sorted((m for m in frozen if m["quarter"] != key and m["quarter"] < key), key=lambda m: m["quarter"], reverse=True)
    made = [dict(m, files={f: f"social/quarter/{n}" for f, n in m["files"].items()}) for m in current + past]
    (d / "index.json").write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding="utf-8")
    return made


def about_html(made: list[dict], lang: str, root: str) -> str:
    import html as H
    if not made:
        return ""
    key = made[0]["quarter"]
    c = next((m for m in made if m["lang"] == lang and m["quarter"] == key), None)
    if not c:
        return ""
    o = next((m for m in made if m["lang"] != lang and m["quarter"] == key), None)
    T = {"en": ("The quarter in data", "Eight indicators for the last complete quarter, each with its own period (official releases lag the calendar), in one image to post. Each edition is provisional until the CPI for the quarter's last month is out, around the 15th of the next month; then it is frozen and kept below.",
                "square", "portrait", "Spanish", "Post", "Past quarters", "data as of", "provisional"),
         "es": ("El trimestre en datos", "Ocho indicadores del último trimestre completo, cada uno con su propio período (las publicaciones oficiales llevan rezago), en una imagen para compartir. Cada edición es provisoria hasta que sale el IPC del último mes del trimestre, alrededor del 15 del mes siguiente; entonces queda fija y se guarda abajo.",
                "cuadrada", "vertical", "inglés", "Texto", "Trimestres anteriores", "datos al", "provisoria")}[lang]
    v = lambda m: f'?v={m.get("as_of", "")}'
    day = lambda m: (lambda t: f"{t.day} {SHORT[lang][t.month - 1]} {t.year}")(pd.Timestamp(m["as_of"])) if m.get("as_of") else ""
    link = lambda m, f, lab: f'<a href="{root}{m["files"][f]}{v(m)}" download>{lab}</a>'
    dl = f'{link(c, "square", T[2])} · {link(c, "portrait", T[3])}'
    if o:
        dl += f' · {T[4]}: {link(o, "square", T[2])} · {link(o, "portrait", T[3])}'
    state = f'{T[7]} {day(c)}' + (f' ({T[8]})' if c.get("provisional") else "")
    html = (f'<h3 id="quarter-card">{T[0]}</h3><p>{T[1]}</p><div class="rc-list"><div class="rc">'
            f'<a href="{root}{c["files"]["square"]}{v(c)}"><img src="{root}{c["files"]["square"]}{v(c)}" alt="{T[0]}" width="360" loading="lazy"></a>'
            f'<div class="rc-body"><p class="rc-meta">{H.escape(state)}</p><p class="rc-dl">{dl}</p><label class="rc-post"><span>{T[5]}</span><textarea readonly rows="6">{H.escape(c["post"])}</textarea></label></div></div></div>')
    past = [m for m in made if m["quarter"] != key and m["lang"] == lang]
    if past:
        items = "".join(f'<li>{H.escape(q_label(pd.Period(m["quarter"], "Q"), lang))}: {link(m, "square", T[2])} · {link(m, "portrait", T[3])}'
                        f' <span class="rc-meta">({T[7]} {day(m)})</span></li>' for m in past)
        html += f'<h4 id="quarter-archive">{T[6]}</h4><ul class="qc-archive">{items}</ul>'
    return html
