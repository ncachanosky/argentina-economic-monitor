"""The quarter in data: one image a quarter with eight indicators, to share on social media.

For the last complete calendar quarter (or the one given), eight tiles: inflation, activity
(EMAE), GDP, the primary balance, the official exchange rate and the CCL gap, gross reserves,
country risk and real wages. Each shows its latest value within the quarter, the change over
it, a small line of the last two years with the quarter shaded, and its own period, since the
official releases lag the calendar. Square (1080x1080) and portrait (1080x1350), English and
Spanish, with a post to paste; written to <out>/social/quarter/ by pipeline.build.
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
    """The eight tiles: {name, value, sub, period, line (series), shade (start, end), fmt}."""
    E = lang == "en"
    end, start = q.end_time.normalize(), q.start_time
    prev_end = (q - 1).end_time.normalize()
    out_t = []

    def at(s: pd.Series, t: pd.Timestamp):
        s = _upto(s.dropna(), t)
        return (s.index[-1], s.iloc[-1]) if len(s) else (None, None)

    # 1. Inflation: the quarter's monthly rates, and 12 months to its last month.
    p = _load(out, "cpi")
    if p:
        lv = _upto(_s(p, "headline"), end)
        mom = (lv / lv.shift(1) - 1) * 100
        yoy = (lv / lv.shift(12) - 1) * 100
        inq = mom[(mom.index >= start) & (mom.index <= end)]
        qcum = ((1 + inq / 100).prod() - 1) * 100 if len(inq) == 3 else None
        out_t.append({"name": "Inflation" if E else "Inflación", "value": num(yoy.iloc[-1], 1, lang) + "%",
                      "sub": (f"over 12 months · {' / '.join(num(x, 1, lang) for x in inq)}% a month" if E
                              else f"en 12 meses · {' / '.join(num(x, 1, lang) for x in inq)}% mensual")
                      + ((f" · {num(qcum, 1, lang)}% in the quarter" if E else f" · {num(qcum, 1, lang)}% en el trimestre") if qcum is not None else ""),
                      "period": _per_m(lv.index[-1], lang), "line": mom.iloc[-24:], "kind": "bars"})
    # 2. Activity: EMAE, seasonally adjusted, quarter average against the previous quarter.
    p = _load(out, "emae")
    if p:
        sa = _upto(_s(p, "sa"), end)
        qa = sa.groupby(sa.index.to_period("Q")).agg(["mean", "count"])
        qa = qa[qa["count"] == 3]["mean"]
        if len(qa) > 1:
            last_q = qa.index[-1]
            ch = (qa.iloc[-1] / qa.iloc[-2] - 1) * 100
            m_ch = (sa.iloc[-1] / sa.iloc[-2] - 1) * 100
            out_t.append({"name": "Activity (EMAE)" if E else "Actividad (EMAE)", "value": num(ch, 1, lang, True) + "%",
                          "sub": (f"quarter against the previous one, seasonally adjusted · {num(m_ch, 1, lang, True)}% in {SHORT[lang][sa.index[-1].month - 1]}" if E
                                  else f"trimestre frente al anterior, desestacionalizado · {num(m_ch, 1, lang, True)}% en {SHORT[lang][sa.index[-1].month - 1]}"),
                          "period": q_label(last_q, lang).split(" (")[0], "line": sa.iloc[-24:], "kind": "line"})
    # Order: the grid reads by rows, so activity and GDP stack in the right-hand column.
    # 3. Primary balance: the quarter's total, and 12 months as % of GDP.
    p, g = _load(out, "fiscal_balance_monthly"), _load(out, "fiscal_balance")
    if p and g:
        pr = _upto(_s(p, "primary"), end)
        gp = _upto(_s(g, "primary"), end)
        inq = pr[(pr.index >= start) & (pr.index <= end)]
        amt = (f"$ {num(inq.sum() / 1e6, 2, lang)} " + ("tn" if E else "billones")) if len(inq) == 3 else "–"
        out_t.append({"name": "Primary balance" if E else "Resultado primario", "value": num(gp.iloc[-1], 1, lang, True) + "%",
                      "sub": (f"of GDP over 12 months · {amt} in the quarter" if E else f"del PIB en 12 meses · {amt} en el trimestre"),
                      "period": _per_m(gp.index[-1], lang), "line": gp.iloc[-24:], "kind": "line", "zero": True})
    # 4. GDP: the latest quarter published by the quarter's end (it comes out about 11 weeks later).
    p = _load(out, "gdp")
    if p:
        sa, og = _s(p, "sa"), _s(p, "original")
        sa, og = _upto(sa, end), _upto(og, end)
        qoq = (sa / sa.shift(1) - 1) * 100
        yoy = (og / og.shift(4) - 1) * 100
        out_t.append({"name": "GDP" if E else "PIB", "value": num(qoq.iloc[-1], 1, lang, True) + "%",
                      "sub": (f"quarter on quarter, seasonally adjusted · {num(yoy.iloc[-1], 1, lang, True)}% y/y" if E
                              else f"trimestral, desestacionalizado · {num(yoy.iloc[-1], 1, lang, True)}% interanual"),
                      "period": q_label(sa.index[-1].to_period("Q"), lang).split(" (")[0], "line": qoq.iloc[-8:], "kind": "bars",
                      "shade": (sa.index[-1], sa.index[-1] + pd.offsets.QuarterEnd(0))})
    # 5. Exchange rate: official wholesale at quarter-end, change over the quarter, CCL gap.
    p = _load(out, "fx_official")
    if p:
        fx = _s(p, "wholesale")
        t1, v1 = at(fx, end)
        t0, v0 = at(fx, prev_end)
        gap = None
        gp_ = _load(out, "fx_gaps")
        if gp_:
            _, gap = at(_s(gp_, "ccl"), end)
        if v1 is not None and v0:
            m = fx.resample("ME").last()
            out_t.append({"name": "Official exchange rate" if E else "Tipo de cambio oficial", "value": "$ " + num(v1, 0, lang),
                          "sub": (f"per dollar · {num((v1 / v0 - 1) * 100, 1, lang, True)}% in the quarter" if E else f"por dólar · {num((v1 / v0 - 1) * 100, 1, lang, True)}% en el trimestre")
                          + ((f" · CCL gap {num(gap, 1, lang)}%" if E else f" · brecha CCL {num(gap, 1, lang)}%") if gap is not None else ""),
                          "period": f"{t1.day} {SHORT[lang][t1.month - 1]} {t1.year}", "line": _upto(m, end).iloc[-24:], "kind": "line"})
    # 6. Gross reserves at quarter-end.
    p = _load(out, "net_reserves")
    if p:
        r = _s(p, "gross")
        t1, v1 = at(r, end)
        t0, v0 = at(r, prev_end)
        if v1 is not None and v0:
            out_t.append({"name": "Gross reserves" if E else "Reservas brutas", "value": f"US$ {num(v1 / 1e3, 1, lang)} " + ("bn" if E else "mil M"),
                          "sub": (f"{num((v1 - v0) / 1e3, 1, lang, True)} bn in the quarter" if E else f"{num((v1 - v0) / 1e3, 1, lang, True)} mil millones en el trimestre"),
                          "period": f"{t1.day} {SHORT[lang][t1.month - 1]} {t1.year}", "line": _upto(r.resample("ME").last(), end).iloc[-24:] / 1e3, "kind": "line"})
    # 7. Country risk at quarter-end.
    p = _load(out, "country_risk")
    if p:
        c = _s(p, "embi")
        t1, v1 = at(c, end)
        t0, v0 = at(c, prev_end)
        if v1 is not None and v0:
            out_t.append({"name": "Country risk" if E else "Riesgo país", "value": num(v1, 0, lang) + (" bp" if E else " pb"),
                          "sub": (f"{num(v1 - v0, 0, lang, True)} bp in the quarter (JP Morgan EMBI)" if E else f"{num(v1 - v0, 0, lang, True)} pb en el trimestre (EMBI de JP Morgan)"),
                          "period": f"{t1.day} {SHORT[lang][t1.month - 1]} {t1.year}", "line": _upto(c.resample("ME").last(), end).iloc[-24:], "kind": "line"})
    # 8. Real wages: registered private sector, latest month against a year earlier.
    p = _load(out, "labor_wages_real")
    if p:
        # The card's indices are nominal; the chart deflates them with the CPI it carries.
        defl = pd.Series(p["deflator"]["values"], index=pd.to_datetime(p["dates"]), dtype=float)
        w = _upto((_s(p, "private") / defl).dropna(), end)
        yoy = (w / w.shift(12) - 1) * 100
        q3 = (w.iloc[-1] / w.iloc[-4] - 1) * 100 if len(w) > 3 else None
        out_t.append({"name": "Real wages" if E else "Salario real", "value": num(yoy.iloc[-1], 1, lang, True) + "%",
                      "sub": (f"registered private, against a year earlier" if E else f"privados registrados, interanual")
                      + ((f" · {num(q3, 1, lang, True)}% in 3 months" if E else f" · {num(q3, 1, lang, True)}% en 3 meses") if q3 is not None else ""),
                      "period": _per_m(w.index[-1], lang), "line": w.iloc[-24:], "kind": "line"})
    for t in out_t:
        t.setdefault("shade", (start, end))     # GDP: its own (earlier) quarter
    return out_t


def draw(ts: list[dict], q: pd.Period, lang: str, fmt: str, path: Path, site: str) -> None:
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
        sub = textwrap.wrap(t["sub"], 30 if not tall else 30)[:3]
        fig.text(x + pad, y + th * 0.42, "\n".join(sub), fontsize=10 if not tall else 11, color=INK2, family=sans, va="top", linespacing=1.3)
        ax = fig.add_axes([x + tw * 0.56, y + th * 0.12, tw * 0.4, th * 0.42])
        ax.set_zorder(3)                           # above the tile's background
        _spark(ax, t)
    fig.text(L, 0.055 * u, site.replace("https://", "") + ("es/" if lang == "es" else ""), fontsize=13, color=INK, family=sans, weight="bold", va="center")
    fig.text(1 - L, 0.055 * u, "INDEC · BCRA · Hacienda · JP Morgan", fontsize=10.5, color=INK3, family=sans, va="center", ha="right")
    fig.savefig(path, dpi=DPI, facecolor=BG)
    plt.close(fig)


def _spark(ax, t: dict) -> None:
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


def last_complete_quarter(today: pd.Timestamp | None = None) -> pd.Period:
    today = today or pd.Timestamp.today()
    return today.to_period("Q") - 1


def build(out: Path, site: str, q: pd.Period | None = None) -> list[dict]:
    q = q or last_complete_quarter()
    d = out / "social" / "quarter"
    d.mkdir(parents=True, exist_ok=True)
    made = []
    for lang in ("en", "es"):
        ts = tiles(out, q, lang)
        if len(ts) < 6:
            continue
        files = {}
        for fmt in SIZES:
            name = f"quarter-{q.year}q{q.quarter}-{lang}-{fmt}.png"
            draw(ts, q, lang, fmt, d / name, site)
            files[fmt] = f"social/quarter/{name}"
        url = site + ("es/" if lang == "es" else "")
        post = ((f"Argentina, {q_label(q, lang)}, in eight numbers: " if lang == "en" else f"La Argentina, {q_label(q, lang)}, en ocho números: ")
                + "; ".join(f"{t['name'].lower() if lang == 'es' else t['name']} {t['value']}" for t in ts) + f". {url}")
        made.append({"quarter": f"{q.year}Q{q.quarter}", "lang": lang, "files": files, "post": post})
    (d / "index.json").write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding="utf-8")
    return made


def about_html(made: list[dict], lang: str, root: str) -> str:
    import html as H
    c = next((m for m in made if m["lang"] == lang), None)
    if not c:
        return ""
    o = next((m for m in made if m["lang"] != lang), None)
    T = {"en": ("The quarter in data", "Eight indicators for the last complete quarter, each with its own period (official releases lag the calendar), in one image to post. It changes when a quarter ends.", "square", "portrait", "Spanish", "Post"),
         "es": ("El trimestre en datos", "Ocho indicadores del último trimestre completo, cada uno con su propio período (las publicaciones oficiales llevan rezago), en una imagen para compartir. Cambia al terminar cada trimestre.", "cuadrada", "vertical", "inglés", "Texto")}[lang]
    dl = f'<a href="{root}{c["files"]["square"]}" download>{T[2]}</a> · <a href="{root}{c["files"]["portrait"]}" download>{T[3]}</a>'
    if o:
        dl += f' · {T[4]}: <a href="{root}{o["files"]["square"]}" download>{T[2]}</a> · <a href="{root}{o["files"]["portrait"]}" download>{T[3]}</a>'
    return (f'<h3 id="quarter-card">{T[0]}</h3><p>{T[1]}</p><div class="rc-list"><div class="rc">'
            f'<a href="{root}{c["files"]["square"]}"><img src="{root}{c["files"]["square"]}" alt="{T[0]}" width="360" loading="lazy"></a>'
            f'<div class="rc-body"><p class="rc-dl">{dl}</p><label class="rc-post"><span>{T[5]}</span><textarea readonly rows="6">{H.escape(c["post"])}</textarea></label></div></div></div>')
