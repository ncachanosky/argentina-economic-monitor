"""The Monitor's flyer (PDF) and images for sharing it on social media (PNG), in English and Spanish.

    python tools/promo/build.py            # writes site/promo/

They describe the Monitor, not its latest numbers, so they stay valid; rebuild them when the
pages or the main features change. Rendered from HTML with Playwright (Chromium), in the site's
fonts and Economic Order palette. Outputs (published with the site, linked from About):

    site/promo/flyer-en.pdf        US Letter
    site/promo/flyer-es.pdf        A4
    site/promo/flyer-<lang>.png    first page, for previews
    site/promo/share-<lang>-<fmt>.png  wide (1200x675, X), link (1200x630, LinkedIn and Facebook),
                                       square (1080x1080) and portrait (1080x1350) feed posts
"""
from __future__ import annotations

import base64
import io
import sys
from pathlib import Path

import qrcode
import qrcode.image.svg

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "site" / "promo"
FONTS = (ROOT / "site" / "fonts").as_uri()
LOGO = (ROOT / "site" / "img" / "logo.svg").read_text(encoding="utf-8")
URL = "https://ncachanosky.github.io/argentina-economic-monitor/"

T = {
    "en": {
        "name": "Argentina Economic Monitor",
        "by": "A project of Economic Order",
        "tagline": "Argentina's economy in one place: official data, updated twice a day, free to explore and download.",
        "facts": [("Nearly 200", "charts on 13 topics"), ("Twice a day", "automatic updates from each source"), ("Every version", "kept, so any chart can be rebuilt as of an earlier date")],
        "topics_h": "What you will find",
        "topics": [
            ("Monthly Activity", "EMAE by sector, industry, construction, capacity use"),
            ("National Accounts", "quarterly GDP by expenditure and by industry"),
            ("Prices", "CPI by division and region, core and regulated, expectations"),
            ("Money & Central Bank", "base money, aggregates, rates, reserves, the BCRA balance sheet"),
            ("Exchange Rate", "official and parallel rates, gaps, the real exchange rate"),
            ("Banks", "deposits, loans, liquidity, exposure to the state"),
            ("Fiscal & Debt", "the national accounts, debt, maturities, Treasury auctions"),
            ("International Trade", "exports, imports, the energy balance, terms of trade"),
            ("Balance of Payments", "the current account and how it is financed"),
            ("Labor & Poverty", "jobs, real wages, poverty and indigence"),
            ("Institutions", "confidence surveys, economic freedom, democracy (V-Dem)"),
            ("Long Run", "two centuries of GDP per capita, trade and prices"),
            ("International", "Argentina against the world and its neighbors"),
        ],
        "apart_h": "What sets it apart",
        "apart": [
            ("By presidency.", "Any chart colored by term, with statistics for each president's full term."),
            ("Revisions.", "Earlier versions of GDP and EMAE, and how often a first estimate was wrong."),
            ("Recession signals.", "The two-quarter rule month by month, a Markov-switching probability, dated cycles."),
            ("Expectations against outcomes.", "Inflation surprises against the REM, and the inflation and devaluation priced in Treasury auctions."),
            ("Treasury auctions, one by one.", "What was placed, at what rates and maturities, and how much of what was offered was taken."),
            ("Argentina in context.", "Every country in the IMF and World Bank data, regional medians, and Maddison since 1820."),
        ],
        "take_h": "Take it with you",
        "take": "Every chart saves as an image or a CSV, embeds in another site, and comes with a citation and code that loads its data in Python, Stata or R. The method behind each chart is documented, and the code and data are public on GitHub.",
        "lang": "In English and Spanish.",
        "scan": "Scan or visit",
        "editorial": "The charts show what the sources publish; interpretation is in Economic Order (economicorder.substack.com).",
        "author": "Nicolás Cachanosky · x.com/n_cachanosky",
        "share_h": "Argentina's economy, in one place",
        "share_points": ["Nearly 200 charts from official sources", "Updated twice a day, free to download", "By presidency, revisions, expectations against outcomes"],
        "fig_cap": "GDP per capita since 1870, 2011 dollars, log scale: Argentina, the United States and Western Europe (Maddison Project).",
    },
    "es": {
        "name": "Monitor de la Economía Argentina",
        "by": "Un proyecto de Economic Order",
        "tagline": "La economía argentina en un solo lugar: datos oficiales, actualizados dos veces por día, para explorar y descargar libremente.",
        "facts": [("Casi 200", "gráficos en 13 temas"), ("Dos veces por día", "actualización automática desde cada fuente"), ("Cada versión", "guardada, para rehacer cualquier gráfico a una fecha anterior")],
        "topics_h": "Qué vas a encontrar",
        "topics": [
            ("Actividad mensual", "EMAE por sector, industria, construcción, uso de la capacidad"),
            ("Cuentas nacionales", "PIB trimestral por componente del gasto y por sector"),
            ("Precios", "IPC por división y región, núcleo y regulados, expectativas"),
            ("Dinero y Banco Central", "base monetaria, agregados, tasas, reservas, el balance del BCRA"),
            ("Tipo de cambio", "oficial y paralelos, brechas, tipo de cambio real"),
            ("Bancos", "depósitos, préstamos, liquidez, exposición al sector público"),
            ("Fiscal y deuda", "cuentas públicas nacionales, deuda, vencimientos, licitaciones"),
            ("Comercio exterior", "exportaciones, importaciones, balanza energética, términos del intercambio"),
            ("Balanza de pagos", "la cuenta corriente y cómo se financia"),
            ("Trabajo y pobreza", "empleo, salarios reales, pobreza e indigencia"),
            ("Instituciones", "encuestas de confianza, libertad económica, democracia (V-Dem)"),
            ("Largo plazo", "dos siglos de PIB per cápita, comercio y precios"),
            ("Internacional", "la Argentina frente al mundo y a sus vecinos"),
        ],
        "apart_h": "Lo que lo distingue",
        "apart": [
            ("Por presidencia.", "Cualquier gráfico coloreado por mandato, con estadísticas de cada mandato completo."),
            ("Revisiones.", "Versiones anteriores del PIB y del EMAE, y cuántas veces se equivocó la primera estimación."),
            ("Señales de recesión.", "La regla de dos trimestres mes a mes, una probabilidad de Markov, ciclos fechados."),
            ("Expectativas frente a resultados.", "Sorpresas inflacionarias frente al REM, y la inflación y la devaluación que descuentan las licitaciones."),
            ("Licitaciones del Tesoro, una por una.", "Qué se colocó, a qué tasas y plazos, y cuánto de lo ofertado se aceptó."),
            ("La Argentina en contexto.", "Todos los países de los datos del FMI y del Banco Mundial, medianas regionales y Maddison desde 1820."),
        ],
        "take_h": "Para llevar",
        "take": "Cada gráfico se guarda como imagen o CSV, se inserta en otro sitio y trae una cita y el código para cargar sus datos en Python, Stata o R. El método de cada gráfico está documentado, y el código y los datos son públicos en GitHub.",
        "lang": "En español y en inglés.",
        "scan": "Escaneá o visitá",
        "editorial": "Los gráficos muestran lo que publican las fuentes; la interpretación está en Economic Order (economicorder.substack.com).",
        "author": "Nicolás Cachanosky · x.com/n_cachanosky",
        "share_h": "La economía argentina, en un solo lugar",
        "share_points": ["Casi 200 gráficos de fuentes oficiales", "Actualizado dos veces por día, de descarga libre", "Por presidencia, revisiones, expectativas frente a resultados"],
        "fig_cap": "PIB per cápita desde 1870, dólares de 2011, escala logarítmica: la Argentina, Estados Unidos y Europa Occidental (Proyecto Maddison).",
    },
}


def qr_svg(url: str) -> str:
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode()


BASE_CSS = f"""
@font-face {{ font-family: "AEM Sans"; src: url("{FONTS}/aem-sans-regular.woff2"); font-weight: 400; }}
@font-face {{ font-family: "AEM Sans"; src: url("{FONTS}/aem-sans-bold.woff2"); font-weight: 700; }}
@font-face {{ font-family: "AEM Serif"; src: url("{FONTS}/aem-serif-regular.woff2"); font-weight: 400; }}
@font-face {{ font-family: "AEM Serif"; src: url("{FONTS}/aem-serif-italic.woff2"); font-weight: 400; font-style: italic; }}
@font-face {{ font-family: "AEM Serif"; src: url("{FONTS}/aem-serif-bold.woff2"); font-weight: 700; }}
:root {{ --ink: #36454F; --ink2: #5A6872; --ink3: #85909A; --bg: #FBFAF7; --copper: #B87333; --copper-ink: #8F5523; --rule: #E3E0D9;
  --sage: #87A96B; --sky: #5B9BD5; --lav: #8E7AB5; --sans: "AEM Sans", Carlito, Arial, sans-serif; --serif: "AEM Serif", Georgia, serif; }}
* {{ box-sizing: border-box; }}
html, body {{ margin: 0; background: var(--bg); color: var(--ink); }}
"""


def flyer_html(lang: str) -> str:
    t = T[lang]
    size = "letter" if lang == "en" else "A4"
    topics = "".join(f'<li><b>{a}</b><span>{b}</span></li>' for a, b in t["topics"])
    apart = "".join(f'<li><b>{a}</b> {b}</li>' for a, b in t["apart"])
    facts = "".join(f'<div class="fact"><b>{a}</b><span>{b}</span></div>' for a, b in t["facts"])
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><style>{BASE_CSS}
@page {{ size: {size}; margin: 0; }}
body {{ width: 100%; }}
.page {{ height: {"11in" if lang == "en" else "297mm"}; overflow: hidden; padding: 0.6in 0.65in 0.75in; display: flex; flex-direction: column; gap: 0.15in; }}
header {{ display: flex; align-items: center; gap: 0.2in; border-bottom: 3px solid var(--copper); padding-bottom: 0.16in; }}
header svg {{ width: 0.78in; height: 0.78in; flex: none; }}
.name {{ font-family: var(--sans); font-weight: 700; font-size: 26pt; line-height: 1.05; letter-spacing: .005em; }}
.by {{ font-family: var(--sans); font-size: 10.5pt; color: var(--copper-ink); text-transform: uppercase; letter-spacing: .12em; margin-top: 4pt; }}
.tagline {{ font-family: var(--serif); font-size: 14pt; line-height: 1.35; margin: 0; max-width: 6.6in; }}
.facts {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.14in; }}
.fact {{ background: #fff; border: 1px solid var(--rule); border-radius: 8px; padding: 9pt 11pt; }}
.fact b {{ display: block; font-family: var(--sans); font-size: 15pt; color: var(--copper-ink); }}
.fact span {{ font-family: var(--sans); font-size: 9.5pt; color: var(--ink2); line-height: 1.3; display: block; margin-top: 2pt; }}
h2 {{ font-family: var(--sans); font-size: 11pt; text-transform: uppercase; letter-spacing: .12em; color: var(--copper-ink); margin: 0 0 6pt; }}
.cols {{ display: grid; grid-template-columns: 1fr 1fr; gap: 0.3in; }}
ul {{ list-style: none; margin: 0; padding: 0; }}
.topics li {{ font-family: var(--sans); font-size: 9.4pt; line-height: 1.22; padding: 2.4pt 0; border-bottom: 1px solid var(--rule); }}
.topics li b {{ display: block; font-size: 10.2pt; }}
.topics li span {{ color: var(--ink2); }}
.apart li {{ font-family: var(--serif); font-size: 10.2pt; line-height: 1.3; padding: 0 0 5pt 13pt; position: relative; }}
.apart li::before {{ content: ""; position: absolute; left: 0; top: 6pt; width: 6pt; height: 6pt; border-radius: 50%; background: var(--copper); }}
.apart li b {{ font-family: var(--sans); }}
.take {{ font-family: var(--serif); font-size: 10.4pt; line-height: 1.38; margin: 0; }}
.lang {{ font-family: var(--sans); font-size: 9.6pt; color: var(--ink2); margin: 5pt 0 0; }}
footer {{ margin-top: auto; display: flex; align-items: center; gap: 0.25in; border-top: 1px solid var(--rule); padding-top: 0.16in; }}
footer img {{ width: 1.05in; height: 1.05in; flex: none; }}
.scan {{ font-family: var(--sans); font-size: 9.5pt; color: var(--ink2); text-transform: uppercase; letter-spacing: .1em; }}
.url {{ font-family: var(--sans); font-weight: 700; font-size: 12.5pt; margin: 2pt 0 6pt; word-break: break-all; }}
.small {{ font-family: var(--sans); font-size: 8.8pt; color: var(--ink2); line-height: 1.35; margin: 0; }}
</style></head><body><div class="page">
<header>{LOGO}<div><div class="name">{t["name"]}</div><div class="by">{t["by"]}</div></div></header>
<p class="tagline">{t["tagline"]}</p>
<div class="facts">{facts}</div>
<div class="cols">
  <section><h2>{t["topics_h"]}</h2><ul class="topics">{topics}</ul></section>
  <section><h2>{t["apart_h"]}</h2><ul class="apart">{apart}</ul>
    <h2 style="margin-top:8pt">{t["take_h"]}</h2><p class="take">{t["take"]}</p><p class="lang">{t["lang"]}</p></section>
</div>
<footer><img src="{qr_svg(URL + ('es/' if lang == 'es' else ''))}" alt="QR code">
  <div><div class="scan">{t["scan"]}</div><div class="url">{URL.replace("https://", "")}{"es/" if lang == "es" else ""}</div>
  <p class="small">{t["editorial"]}</p><p class="small">{t["author"]}</p></div></footer>
</div></body></html>"""


SHARE = {"wide": (1200, 675), "link": (1200, 630), "square": (1080, 1080), "portrait": (1080, 1350)}


def _img(path: Path) -> str:
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()


def share_html(lang: str, fmt: str) -> str:
    """A post image: the name, a headline and three points, the address, and one of the Monitor's
    own charts (the long-run one, which does not go out of date with each release)."""
    t = T[lang]
    fig = _img(ROOT / "tools" / "promo" / "assets" / f"lr_plot_{lang}.png")
    w, h = SHARE[fmt]
    tall = h / w > 0.9
    s = w / 1200                     # scale type with the width
    pts = "".join(f"<li>{p}</li>" for p in t["share_points"])
    url = URL.replace("https://", "") + ("es/" if lang == "es" else "")
    # A decorative band of the palette's series colors, as on the site's charts.
    band = "".join(f'<i style="background:{c}"></i>' for c in ("#B87333", "#5B9BD5", "#87A96B", "#8E7AB5"))
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><style>{BASE_CSS}
body {{ width: {w}px; height: {h}px; overflow: hidden; }}
.card {{ width: {w}px; height: {h}px; padding: {60 * s}px {70 * s}px {54 * s}px; display: flex; flex-direction: column; gap: {(30 if tall else 22) * s}px; position: relative; }}
.top {{ display: flex; align-items: center; gap: {22 * s}px; }}
.top svg {{ width: {(96 if tall else 84) * s}px; height: {(96 if tall else 84) * s}px; flex: none; }}
.name {{ font-family: var(--sans); font-weight: 700; font-size: {(50 if tall else 40) * s}px; line-height: 1.05; }}
.by {{ font-family: var(--sans); font-size: {(19 if tall else 16) * s}px; text-transform: uppercase; letter-spacing: .12em; color: var(--copper-ink); margin-top: {6 * s}px; }}
h1 {{ font-family: var(--serif); font-weight: 700; font-size: {(64 if tall else 48) * s}px; line-height: 1.08; margin: 0; }}
ul {{ list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: {(14 if tall else 9) * s}px; }}
li {{ font-family: var(--sans); font-size: {(32 if tall else 23) * s}px; color: var(--ink2); padding-left: {30 * s}px; position: relative; line-height: 1.25; }}
li::before {{ content: ""; position: absolute; left: 0; top: .42em; width: {13 * s}px; height: {13 * s}px; border-radius: 50%; background: var(--copper); }}
.foot {{ margin-top: auto; display: flex; align-items: flex-end; justify-content: space-between; gap: {20 * s}px; }}
.url {{ font-family: var(--sans); font-weight: 700; font-size: {(30 if tall else 25) * s}px; color: var(--ink); }}
.band {{ display: flex; gap: {8 * s}px; }}
.band i {{ display: block; width: {(64 if tall else 54) * s}px; height: {10 * s}px; border-radius: {5 * s}px; }}
.main {{ display: flex; flex-direction: {"column" if tall else "row"}; gap: {(30 if tall else 34) * s}px; align-items: {"stretch" if tall else "center"}; flex: 1; min-height: 0; }}
.txt {{ display: flex; flex-direction: column; gap: {(26 if tall else 20) * s}px; {"" if tall else f"flex: 0 0 {500 * s}px;"} }}
figure {{ margin: {"auto 0" if tall else "0"}; background: #fff; border: 1px solid var(--rule); border-radius: {12 * s}px; padding: {14 * s}px {14 * s}px {10 * s}px; {"flex: 0 1 auto; min-height: 0;" if tall else "flex: 1;"} min-width: 0; display: flex; flex-direction: column; }}
figure img {{ width: 100%; height: auto; {"min-height: 0; object-fit: contain;" if tall else ""} display: block; }}
figcaption {{ font-family: var(--sans); font-size: {(19 if tall else 14) * s}px; color: var(--ink3); line-height: 1.3; margin-top: {8 * s}px; }}
.rule {{ position: absolute; left: 0; top: 0; width: 100%; height: {12 * s}px; background: var(--copper); }}
</style></head><body><div class="card"><div class="rule"></div>
<div class="top">{LOGO}<div><div class="name">{t["name"]}</div><div class="by">{t["by"]}</div></div></div>
<div class="main"><div class="txt"><h1>{t["share_h"]}</h1><ul>{pts}</ul></div>
<figure><img src="{fig}" alt=""><figcaption>{t["fig_cap"]}</figcaption></figure></div>
<div class="foot"><div class="url">{url}</div><div class="band">{band}</div></div>
</div></body></html>"""


def build() -> list[Path]:
    from playwright.sync_api import sync_playwright
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = ROOT / "tools" / "promo" / ".render"
    tmp.mkdir(exist_ok=True)
    made = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        for lang in T:
            f = tmp / f"flyer-{lang}.html"
            f.write_text(flyer_html(lang), encoding="utf-8")
            pg = b.new_page()
            pg.goto(f.as_uri())
            pg.wait_for_timeout(400)
            # The page is a fixed sheet with hidden overflow: stop if the content no longer fits.
            over = pg.evaluate("(() => { const p = document.querySelector('.page'); return p.scrollHeight - p.clientHeight; })()")
            if over > 0:
                raise SystemExit(f"flyer-{lang}: the content is {over}px taller than the page")
            pdf = OUT / f"flyer-{lang}.pdf"
            pg.pdf(path=str(pdf), format="Letter" if lang == "en" else "A4", print_background=True, prefer_css_page_size=True)
            made.append(pdf)
            # A preview of the flyer's page, for the About page and for checking the layout.
            wpx, hpx = (816, 1056) if lang == "en" else (794, 1123)
            pv = b.new_page(viewport={"width": wpx, "height": hpx}, device_scale_factor=1.5)
            pv.goto(f.as_uri())
            pv.wait_for_timeout(400)
            png = OUT / f"flyer-{lang}.png"
            pv.screenshot(path=str(png), full_page=False)
            made.append(png)
            for fmt, (w, h) in SHARE.items():
                f = tmp / f"share-{lang}-{fmt}.html"
                f.write_text(share_html(lang, fmt), encoding="utf-8")
                sp = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
                sp.goto(f.as_uri())
                sp.wait_for_timeout(300)
                out = OUT / f"share-{lang}-{fmt}.png"
                sp.screenshot(path=str(out))
                made.append(out)
        b.close()
    return made


if __name__ == "__main__":
    for m in build():
        print(m.relative_to(ROOT))
    sys.exit(0)
