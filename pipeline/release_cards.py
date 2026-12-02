"""Release cards: one image per major release, to post on X, LinkedIn and Facebook.

For five series (CPI, EMAE, GDP, the EFW index and the national budget) the latest release as a
headline figure, three supporting figures and a small chart, in English and Spanish, wide
(1200x675: X, and LinkedIn and Facebook link posts) and square (1080x1080: feed posts), with a
ready-to-paste post. Written to <out>/social/releases/ by pipeline.build from the exported card
data, so they always show the latest release; the About page lists them.

Figures are computed here from the same payloads the charts use, with the same definitions
(m/m and y/y of the published index, seasonally adjusted where the card says so).
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

INK, INK2, INK3, BG, COPPER, COPPER_INK, RULE, SKY, SAGE = "#36454F", "#5A6872", "#85909A", "#FBFAF7", "#B87333", "#8F5523", "#E3E0D9", "#5B9BD5", "#87A96B"
FONTS = Path(__file__).resolve().parent / "fonts"
SIZES = {"wide": (12.0, 6.75), "square": (10.8, 10.8)}
DPI = 100
MONTHS = {"en": ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
          "es": ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]}
SHORT = {"en": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
         "es": ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]}
NAME = {"en": "Argentina Economic Monitor", "es": "Monitor de la Economía Argentina"}


# ── numbers and dates ──────────────────────────────────────────────────────

def num(x: float, d: int, lang: str, sign: bool = False) -> str:
    s = f"{abs(x):,.{d}f}"
    if lang == "es":
        s = s.replace(",", "§").replace(".", ",").replace("§", ".")
    if sign:
        return ("+" if x > 0 else "−" if x < 0 else "") + s
    return ("−" if x < 0 else "") + s


def month(ts: pd.Timestamp, lang: str) -> str:
    return f"{MONTHS[lang][ts.month - 1]} {ts.year}" if lang == "en" else f"{MONTHS[lang][ts.month - 1]} de {ts.year}"


def quarter(ts: pd.Timestamp, lang: str) -> str:
    q = (ts.month - 1) // 3 + 1
    return f"Q{q} {ts.year}" if lang == "en" else f"{['primer', 'segundo', 'tercer', 'cuarto'][q - 1]} trimestre de {ts.year}"


def _s(p: dict, var: str) -> pd.Series:
    return pd.Series(p["variants"][var]["values"], index=pd.to_datetime(p["dates"]), dtype=float).dropna()


def _load(out: Path, cid: str) -> dict | None:
    f = out / "data" / f"{cid}.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None


# ── the five cards ─────────────────────────────────────────────────────────
# Each returns {id, card, date, headline, head_label, facts: [(value, label)], chart: (...), post}
# per language; `chart` is ("bars", series, highlight) or ("lines", [(series, label, color)]) or
# ("radar", axes, [(values, label, color)]).

def cpi(out: Path, lang: str) -> dict | None:
    p = _load(out, "cpi")
    if not p:
        return None
    lv, core = _s(p, "headline"), _s(p, "core")
    mom = (lv / lv.shift(1) - 1) * 100
    yoy = (lv / lv.shift(12) - 1) * 100
    t = lv.index[-1]
    cm = (core / core.shift(1) - 1) * 100
    facts = [(num(yoy.iloc[-1], 1, lang) + "%", "over 12 months" if lang == "en" else "en 12 meses"),
             (num(cm.iloc[-1], 1, lang) + "%", "core inflation" if lang == "en" else "inflación núcleo")]
    exp = None
    sp = _load(out, "cpi_surprise")
    if sp:
        su = _s(sp, "headline")
        if t in su.index:
            exp = round(mom.loc[t], 1) - su.loc[t]
            facts.append((num(exp, 1, lang) + "%", "expected in the REM survey" if lang == "en" else "esperado en el REM"))
    m = round(mom.iloc[-1], 1)
    if lang == "en":
        post = (f"Argentina's consumer prices rose {num(m, 1, lang)}% in {month(t, lang)} ({num(yoy.iloc[-1], 1, lang)}% over 12 months)"
                + (f", against {num(exp, 1, lang)}% expected in the BCRA's REM survey." if exp is not None else ".")
                + f" Core: {num(cm.iloc[-1], 1, lang)}%.")
    else:
        post = (f"Los precios al consumidor subieron {num(m, 1, lang)}% en {month(t, lang)} ({num(yoy.iloc[-1], 1, lang)}% en 12 meses)"
                + (f", frente a {num(exp, 1, lang)}% esperado en el REM del BCRA." if exp is not None else ".")
                + f" Núcleo: {num(cm.iloc[-1], 1, lang)}%.")
    return {"id": "cpi", "page": "prices", "date": t, "kicker": "Inflation" if lang == "en" else "Inflación",
            "headline": num(m, 1, lang) + "%", "head_label": (f"monthly inflation, {month(t, lang)}" if lang == "en" else f"inflación mensual, {month(t, lang)}"),
            "facts": facts, "chart": ("bars", mom.iloc[-25:], "%", "Monthly inflation, last two years" if lang == "en" else "Inflación mensual, últimos dos años"),
            "post": post}


def emae(out: Path, lang: str) -> dict | None:
    p = _load(out, "emae")
    if not p:
        return None
    sa, og = _s(p, "sa"), _s(p, "original")
    t = sa.index[-1]
    mom = (sa / sa.shift(1) - 1) * 100
    yoy = (og / og.shift(12) - 1) * 100
    ytd_now = og[(og.index.year == t.year) & (og.index.month <= t.month)].mean()
    ytd_prev = og[(og.index.year == t.year - 1) & (og.index.month <= t.month)].mean()
    ytd = (ytd_now / ytd_prev - 1) * 100
    peak = sa.idxmax()
    vs_peak = (sa.iloc[-1] / sa.max() - 1) * 100
    facts = [(num(yoy.iloc[-1], 1, lang, True) + "%", "over 12 months (original series)" if lang == "en" else "interanual (serie original)"),
             (num(ytd, 1, lang, True) + "%", (f"January–{SHORT[lang][t.month - 1]} against a year earlier" if lang == "en" else f"enero–{SHORT[lang][t.month - 1]} frente a un año antes")),
             (("record" if lang == "en" else "récord") if peak == t else num(vs_peak, 1, lang, True) + "%",
              (f"against the peak of {SHORT[lang][peak.month - 1]} {peak.year}" if lang == "en" else f"frente al máximo de {SHORT[lang][peak.month - 1]} {peak.year}") if peak != t else ("the highest level on record" if lang == "en" else "el nivel más alto de la serie"))]
    m = mom.iloc[-1]
    post = (f"Argentina's monthly activity index (EMAE) {'rose' if m > 0 else 'fell' if m < 0 else 'was flat'} {num(abs(m), 1, lang)}% in {month(t, lang)}, seasonally adjusted; {num(yoy.iloc[-1], 1, lang, True)}% over 12 months."
            if lang == "en" else
            f"La actividad (EMAE) {'subió' if m > 0 else 'cayó' if m < 0 else 'no varió'} {num(abs(m), 1, lang)}% en {month(t, lang)}, desestacionalizada; {num(yoy.iloc[-1], 1, lang, True)}% interanual.")
    return {"id": "emae", "page": "monthly-activity", "date": t, "kicker": "Economic activity (EMAE)" if lang == "en" else "Actividad económica (EMAE)",
            "headline": num(m, 1, lang, True) + "%", "head_label": (f"month on month, seasonally adjusted, {month(t, lang)}" if lang == "en" else f"mensual, desestacionalizado, {month(t, lang)}"),
            "facts": facts, "chart": ("line", sa.iloc[-61:], "", "Seasonally adjusted index, last five years" if lang == "en" else "Índice desestacionalizado, últimos cinco años"),
            "post": post}


def gdp(out: Path, lang: str) -> dict | None:
    p = _load(out, "gdp")
    if not p:
        return None
    sa, og = _s(p, "sa"), _s(p, "original")
    t = sa.index[-1]
    qoq = (sa / sa.shift(1) - 1) * 100
    yoy = (og / og.shift(4) - 1) * 100
    four = (og.iloc[-4:].mean() / og.iloc[-8:-4].mean() - 1) * 100
    ann = ((1 + qoq.iloc[-1] / 100) ** 4 - 1) * 100
    q = qoq.iloc[-1]
    facts = [(num(yoy.iloc[-1], 1, lang, True) + "%", "against a year earlier (original series)" if lang == "en" else "interanual (serie original)"),
             (num(ann, 1, lang, True) + "%", "the quarter's change at an annual rate" if lang == "en" else "la variación del trimestre, anualizada"),
             (num(four, 1, lang, True) + "%", "last four quarters against the four before" if lang == "en" else "últimos cuatro trimestres frente a los cuatro anteriores")]
    post = (f"Argentina's GDP {'grew' if q > 0 else 'fell' if q < 0 else 'was flat'} {num(abs(q), 1, lang)}% in {quarter(t, lang)} against the previous quarter, seasonally adjusted; {num(yoy.iloc[-1], 1, lang, True)}% against a year earlier."
            if lang == "en" else
            f"El PIB {'creció' if q > 0 else 'cayó' if q < 0 else 'no varió'} {num(abs(q), 1, lang)}% en el {quarter(t, lang)} frente al trimestre anterior, desestacionalizado; {num(yoy.iloc[-1], 1, lang, True)}% interanual.")
    return {"id": "gdp", "page": "national-accounts", "date": t, "kicker": "GDP" if lang == "en" else "PIB",
            "headline": num(q, 1, lang, True) + "%", "head_label": (f"quarter on quarter, seasonally adjusted, {quarter(t, lang)}" if lang == "en" else f"trimestral, desestacionalizado, {quarter(t, lang)}"),
            "facts": facts, "chart": ("bars", qoq.iloc[-21:], "%", "Quarterly growth, seasonally adjusted, last five years" if lang == "en" else "Variación trimestral desestacionalizada, últimos cinco años"),
            "post": post}


def efw(out: Path, lang: str) -> dict | None:
    p = _load(out, "inst_efw_areas")
    if not p:
        return None
    sm = _s(p, "summary")
    t = sm.index[-1]
    i = p["dates"].index(t.strftime("%Y-%m-%d"))
    rk = (p.get("radar_rank") or {})
    rank, count = (rk.get("rank") or [None])[i], (rk.get("count") or [None])[i]
    peer = next((q for q in p.get("radar_peers") or [] if q["key"] == "latam"), None)
    # Annual since 2000 (the index is five-yearly before), Argentina against the Latin American median.
    lines = [(sm[sm.index.year >= 2000], "Argentina", COPPER)]
    if peer and peer["values"].get("summary"):
        lm = pd.Series(peer["values"]["summary"], index=pd.to_datetime(p["dates"]), dtype=float).dropna()
        lines.append((lm[lm.index.year >= 2000], "Latin America (median)" if lang == "en" else "América Latina (mediana)", INK3))
    prev = sm.iloc[-2] if len(sm) > 1 else None
    facts = []
    if rank:
        facts.append((f"{int(rank)}", (f"rank of {int(count)} countries" if lang == "en" else f"puesto entre {int(count)} países")))
    if prev is not None:
        facts.append((num(sm.iloc[-1] - prev, 2, lang, True), (f"against {sm.index[-2].year}" if lang == "en" else f"frente a {sm.index[-2].year}")))
    if peer and peer["values"].get("summary") and peer["values"]["summary"][i] is not None:
        facts.append((num(peer["values"]["summary"][i], 2, lang), "Latin American median" if lang == "en" else "mediana latinoamericana"))
    post = (f"Economic Freedom of the World, Fraser Institute (data for {t.year}): Argentina rates {num(sm.iloc[-1], 2, lang)} out of 10"
            + (f", rank {int(rank)} of {int(count)}." if rank else ".") if lang == "en" else
            f"Libertad Económica en el Mundo, Fraser Institute (datos de {t.year}): la Argentina obtiene {num(sm.iloc[-1], 2, lang)} sobre 10"
            + (f", puesto {int(rank)} de {int(count)}." if rank else "."))
    return {"id": "inst_efw_areas", "page": "institutions", "date": t, "kicker": "Economic freedom" if lang == "en" else "Libertad económica",
            "headline": num(sm.iloc[-1], 2, lang), "head_label": (f"Argentina's rating out of 10, {t.year} data (Fraser Institute)" if lang == "en" else f"calificación de la Argentina sobre 10, datos de {t.year} (Fraser Institute)"),
            "facts": facts, "chart": ("lines", lines, "", "Summary rating, 0 to 10, since 2000" if lang == "en" else "Calificación general, de 0 a 10, desde 2000"), "post": post}


def budget(out: Path, lang: str) -> dict | None:
    p, q = _load(out, "fiscal_balance_monthly"), _load(out, "fiscal_balance")
    if not p or not q:
        return None
    pr, fi = _s(p, "primary"), _s(p, "financial")
    t = pr.index[-1]
    ytd_p = pr[(pr.index.year == t.year)].sum()
    ytd_f = fi[(fi.index.year == t.year)].sum()
    gp, gf = _s(q, "primary"), _s(q, "financial")
    # Millions of pesos as trillions (billones) when that is shorter, else billions (mil millones).
    def amt(x):
        if abs(x) >= 1e6:
            return f"$ {num(x / 1e6, 2, lang)} " + ("trillion" if lang == "en" else "billones")
        return f"$ {num(x / 1e3, 0, lang)} " + ("billion" if lang == "en" else "mil millones")
    facts = [(amt(fi.iloc[-1]), "financial balance, after interest" if lang == "en" else "resultado financiero, después de intereses"),
             (amt(ytd_p), (f"primary balance, January–{SHORT[lang][t.month - 1]}" if lang == "en" else f"resultado primario, enero–{SHORT[lang][t.month - 1]}")),
             (num(gp.iloc[-1], 1, lang, True) + "%", "of GDP, primary balance over 12 months" if lang == "en" else "del PIB, resultado primario en 12 meses")]
    sp = "surplus" if pr.iloc[-1] >= 0 else "deficit"
    post = (f"Argentina's national public sector ran a primary {sp} of {amt(abs(pr.iloc[-1]))} in {month(t, lang)} and a financial balance of {amt(fi.iloc[-1])} after interest; over 12 months, a primary balance of {num(gp.iloc[-1], 1, lang, True)}% of GDP."
            if lang == "en" else
            f"El sector público nacional tuvo un {'superávit' if pr.iloc[-1] >= 0 else 'déficit'} primario de {amt(abs(pr.iloc[-1]))} en {month(t, lang)} y un resultado financiero de {amt(fi.iloc[-1])} después de intereses; en 12 meses, un resultado primario de {num(gp.iloc[-1], 1, lang, True)}% del PIB.")
    return {"id": "fiscal_balance_monthly", "page": "fiscal", "date": t, "kicker": "Federal budget" if lang == "en" else "Presupuesto nacional",
            "headline": amt(pr.iloc[-1]), "head_label": (f"primary balance, {month(t, lang)}" if lang == "en" else f"resultado primario, {month(t, lang)}"),
            "facts": facts, "chart": ("lines", [(gp.iloc[-61:], "Primary" if lang == "en" else "Primario", COPPER), (gf.iloc[-61:], "Financial" if lang == "en" else "Financiero", SKY)], "%",
                                       "Balance over 12 months, % of GDP" if lang == "en" else "Resultado en 12 meses, % del PIB"),
            "post": post}


CARDS = [cpi, emae, gdp, efw, budget]


# ── drawing ────────────────────────────────────────────────────────────────

def _fonts():
    from matplotlib import font_manager
    for f in FONTS.glob("*.ttf"):
        font_manager.fontManager.addfont(str(f))
    return "AEM Sans", "AEM Serif"


def _date_ticks(ax, idx, lang, freq):
    import matplotlib.dates as mdates
    span = (idx[-1] - idx[0]).days
    years = span / 365.25
    loc = (mdates.YearLocator(base=max(1, int(round(years / 6)))) if span > 900 else mdates.MonthLocator(bymonth=[1, 4, 7, 10]))
    ax.xaxis.set_major_locator(loc)
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%Y") if span > 900 else
                                 __import__("matplotlib.ticker", fromlist=["FuncFormatter"]).FuncFormatter(
                                     lambda v, _: f"{SHORT[lang][mdates.num2date(v).month - 1]} {str(mdates.num2date(v).year)[2:]}"))


def draw(c: dict, lang: str, fmt: str, path: Path, site: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    sans, serif = _fonts()
    w, h = SIZES[fmt]
    sq = fmt == "square"
    fig = plt.figure(figsize=(w, h), dpi=DPI, facecolor=BG)
    fig.add_artist(plt.Rectangle((0, 1 - 0.012 * (12 / h) * (h / 6.75)), 1, 0.02, transform=fig.transFigure, color=COPPER, zorder=0))
    logo = Path(__file__).resolve().parents[1] / "site" / "img" / "icon-192.png"
    L, top = 0.055, 0.9 if not sq else 0.925
    lw = 0.06 if not sq else 0.07
    if logo.exists():
        ax_l = fig.add_axes([L, top - lw * w / h + 0.012, lw, lw * w / h])
        ax_l.imshow(plt.imread(str(logo)))
        ax_l.axis("off")
    x0 = L + lw + 0.015
    fig.text(x0, top - 0.005, NAME[lang], fontsize=17 if not sq else 19, color=INK, family=sans, weight="bold", va="center")
    fig.text(x0, top - (0.055 if not sq else 0.04), c["kicker"].upper(), fontsize=12.5 if not sq else 14, color=COPPER_INK, family=sans, va="center")
    # Headline figure and the facts: left column (wide) or top band (square).
    if not sq:
        hx, hy = L, 0.7
        fig.text(hx, hy, c["headline"], fontsize=60 if len(c["headline"]) < 9 else 40 if len(c["headline"]) < 16 else 34, color=COPPER_INK, family=serif, weight="bold", va="center")
        fig.text(hx, hy - 0.09, "\n".join(_wrap(c["head_label"], 40)[:2]), fontsize=14.5, color=INK2, family=sans, va="top", linespacing=1.3)
        y = hy - 0.235
        for v, lab in c["facts"]:
            fig.text(hx, y, v, fontsize=20, color=INK, family=sans, weight="bold", va="top")
            fig.text(hx, y - 0.055, _wrap(lab, 52)[0] if len(_wrap(lab, 52)) == 1 else "\n".join(_wrap(lab, 52)[:2]), fontsize=12, color=INK2, family=sans, va="top")
            y -= 0.12
        radar = c["chart"][0] == "radar"
        ax = fig.add_axes([0.5, 0.17, 0.45, 0.58] if not radar else [0.6, 0.2, 0.3, 0.5], polar=radar)
        cap_xy = (0.5, 0.79)
    else:
        hx, hy = L, 0.76
        fig.text(hx, hy, c["headline"], fontsize=72 if len(c["headline"]) < 9 else 54, color=COPPER_INK, family=serif, weight="bold", va="center")
        fig.text(hx, hy - 0.07, "\n".join(_wrap(c["head_label"], 70)[:2]), fontsize=16, color=INK2, family=sans, va="top", linespacing=1.25)
        xs = [L, L + 0.31, L + 0.62]
        for (v, lab), x in zip(c["facts"], xs):
            fig.text(x, hy - 0.16, v, fontsize=24, color=INK, family=sans, weight="bold", va="top")
            fig.text(x, hy - 0.205, "\n".join(_wrap(lab, 26)[:2]), fontsize=13, color=INK2, family=sans, va="top", linespacing=1.25)
        radar = c["chart"][0] == "radar"
        ax = fig.add_axes([0.1, 0.15, 0.82, 0.29] if not radar else [0.27, 0.15, 0.46, 0.27], polar=radar)
        cap_xy = (L, 0.465)
    fig.text(*cap_xy, c["chart"][-1], fontsize=12.5 if not sq else 14, color=INK3, family=sans, va="bottom")
    _chart(ax, c["chart"], lang, sans)
    url = site.replace("https://", "") + ("es/" if lang == "es" else "") + f"{c['page']}/"
    fig.text(L, 0.045 if not sq else 0.04, url, fontsize=12 if not sq else 13.5, color=INK, family=sans, weight="bold", va="center")
    src = {"en": "Source: ", "es": "Fuente: "}[lang] + c.get("source", "")
    if sq:
        fig.text(L, 0.08, src, fontsize=12, color=INK3, family=sans, va="center")
    else:
        fig.text(0.955, 0.045, src, fontsize=10.5, color=INK3, family=sans, va="center", ha="right")
    fig.savefig(path, dpi=DPI, facecolor=BG)
    plt.close(fig)


def _wrap(s: str, n: int) -> list[str]:
    import textwrap
    return textwrap.wrap(s, n) or [""]


def _chart(ax, ch: tuple, lang: str, sans: str) -> None:
    kind = ch[0]
    if kind == "radar":
        import numpy as np
        labels, webs = ch[1], ch[2]
        n = len(labels)
        ang = [2 * np.pi * j / n for j in range(n)]
        ax.set_theta_offset(np.pi / 2)        # first axis at the top, clockwise
        ax.set_theta_direction(-1)
        ax.set_ylim(0, 10)
        ax.set_yticks([2, 4, 6, 8, 10])
        ax.set_yticklabels(["2", "4", "6", "8", "10"], fontsize=9, color=INK3, family=sans)
        ax.set_rlabel_position(0)
        ax.set_xticks(ang)
        ax.set_xticklabels(labels, fontsize=11, color=INK, family=sans)
        ax.tick_params(axis="x", pad=14)
        ax.spines["polar"].set_color(RULE)
        ax.grid(color=RULE)
        ax.set_facecolor("none")
        for vals, lab, col in webs:
            a, v = ang + ang[:1], vals + vals[:1]
            main = col == COPPER
            ax.plot(a, v, color=col, lw=2.6 if main else 1.6, ls="-" if main else "--", label=lab, zorder=3 if main else 2)
            if main:
                ax.fill(a, v, color=col, alpha=0.15)
        ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.12), ncol=2, frameon=False, prop={"family": sans, "size": 11}, labelcolor=INK2)
        return
    for sp in ("top", "right"):
        ax.spines[sp].set_visible(False)
    ax.spines["left"].set_color(RULE)
    ax.spines["bottom"].set_color(RULE)
    ax.tick_params(colors=INK2, labelsize=10.5)
    for t in ax.get_xticklabels() + ax.get_yticklabels():
        t.set_family(sans)
    ax.grid(axis="y", color=RULE, lw=0.8)
    ax.set_axisbelow(True)
    ax.set_facecolor("none")
    dec = lambda v, _: num(v, 0 if abs(v) >= 10 or v == int(v) else 1, lang) + ch[2]
    from matplotlib.ticker import FuncFormatter
    ax.yaxis.set_major_formatter(FuncFormatter(dec))
    if kind == "bars":
        s = ch[1]
        wdt = 25 if (s.index[1] - s.index[0]).days < 40 else 70
        cols = [INK3 if i < len(s) - 1 else COPPER for i in range(len(s))]
        cols = [(COPPER if i == len(s) - 1 else ("#A9B2B9" if v >= 0 else "#C9CFD3")) for i, v in enumerate(s.values)]
        ax.bar(s.index, s.values, width=wdt, color=cols)
        ax.axhline(0, color=INK3, lw=0.8)
        ax.annotate(num(s.iloc[-1], 1, lang, s.iloc[-1] < 0 or ch[2] == "") + ch[2], (s.index[-1], s.iloc[-1]),
                    xytext=(0, 6 if s.iloc[-1] >= 0 else -16), textcoords="offset points", ha="center", color=COPPER_INK, fontsize=13, weight="bold", family=sans)
        _date_ticks(ax, s.index, lang, "M")
    elif kind == "line":
        s = ch[1]
        ax.plot(s.index, s.values, color=COPPER, lw=2.4)
        ax.plot(s.index[-1:], s.values[-1:], "o", color=COPPER, ms=7)
        ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: num(v, 0, lang)))
        _date_ticks(ax, s.index, lang, "M")
    elif kind == "lines":
        for s, lab, col in ch[1]:
            ax.plot(s.index, s.values, color=col, lw=2.4, label=lab)
            ax.plot(s.index[-1:], s.values[-1:], "o", color=col, ms=6)
        if ch[2] == "%":            # balances: zero matters; ratings: let the axis fit the data
            ax.axhline(0, color=INK3, lw=0.8)
        else:
            ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: num(v, 0 if v == int(v) else 1, lang)))
            last = ch[1][0][0]
            ax.annotate(num(last.iloc[-1], 2, lang), (last.index[-1], last.iloc[-1]), xytext=(6, -2), textcoords="offset points",
                        color=COPPER_INK, fontsize=13, weight="bold", family=sans, va="center")
        if ch[2] != "%":            # room above the lines for the legend
            lo, hi = ax.get_ylim()
            ax.set_ylim(lo, hi + (hi - lo) * 0.18)
        ax.legend(loc="upper left" if ch[2] == "%" else "upper right", frameon=False, prop={"family": sans, "size": 11}, labelcolor=INK2, ncol=2)
        _date_ticks(ax, ch[1][0][0].index, lang, "M")


def build(out: Path, site: str) -> list[dict]:
    """Draw every card in both languages and formats; write the list (with the posts) as JSON."""
    d = out / "social" / "releases"
    d.mkdir(parents=True, exist_ok=True)
    made = []
    for fn in CARDS:
        for lang in ("en", "es"):
            try:
                c = fn(out, lang)
            except Exception as exc:          # one card must not stop the build
                print(f"release card {fn.__name__} ({lang}): {exc}")
                continue
            if not c:
                continue
            p = _load(out, c["id"]) or {}
            c["source"] = (p.get("source_label") or "").split(";")[0].split(" (")[0].split(",")[0]
            files = {}
            for fmt in SIZES:
                name = f"{c['id']}-{lang}-{fmt}.png"
                draw(c, lang, fmt, d / name, site)
                files[fmt] = f"social/releases/{name}"
            link = site + ("es/" if lang == "es" else "") + f"{c['page']}/#ind-{c['id']}"
            made.append({"id": c["id"], "lang": lang, "kicker": c["kicker"], "date": c["date"].strftime("%Y-%m-%d"),
                         "headline": c["headline"], "head_label": c["head_label"], "files": files,
                         "post": f"{c['post']} {link}"})
    (d / "index.json").write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding="utf-8")
    return made


def about_html(cards: list[dict], lang: str, root: str) -> str:
    """The About page's list: each card's latest image, its downloads and the post to paste."""
    import html as H
    T = {"en": ("Release cards", "The latest figure of five main releases, ready to post: the image (wide for X and link posts, square for feeds) and the text, in English and Spanish. They update with each release.", "wide", "square", "Post"),
         "es": ("Tarjetas de publicación", "El último dato de cinco publicaciones principales, listo para compartir: la imagen (horizontal para X y para publicaciones con enlace, cuadrada para el feed) y el texto, en español y en inglés. Se actualizan con cada publicación.", "horizontal", "cuadrada", "Texto")}[lang]
    other = "es" if lang == "en" else "en"
    by = {(c["id"], c["lang"]): c for c in cards}
    rows = []
    for c in [c for c in cards if c["lang"] == lang]:
        o = by.get((c["id"], other))
        dl = (f'<a href="{root}{c["files"]["wide"]}" download>{T[2]}</a> · <a href="{root}{c["files"]["square"]}" download>{T[3]}</a>'
              + (f' · {"Spanish" if lang == "en" else "inglés"}: <a href="{root}{o["files"]["wide"]}" download>{T[2]}</a> · <a href="{root}{o["files"]["square"]}" download>{T[3]}</a>' if o else ""))
        rows.append(f'''<div class="rc">
  <a href="{root}{c["files"]["wide"]}"><img src="{root}{c["files"]["wide"]}" alt="{H.escape(c["kicker"])}: {H.escape(c["headline"])}" width="360" loading="lazy"></a>
  <div class="rc-body"><b>{H.escape(c["kicker"])}</b> · {H.escape(c["headline"])} <span class="rc-label">{H.escape(c["head_label"])}</span>
  <p class="rc-dl">{dl}</p>
  <label class="rc-post"><span>{T[4]}</span><textarea readonly rows="4">{H.escape(c["post"])}</textarea></label></div>
</div>''')
    return f'<h3 id="release-cards">{T[0]}</h3><p>{T[1]}</p><div class="rc-list">{"".join(rows)}</div>'
