"""Build the static site: one page per topic plus a home page, in English and Spanish.

    python -m pipeline.build --out _site [--tag BUILD_TAG]

Copies site/ to the output, renders site/index.html (a template) as the home
page, as <slug>/index.html for every topic, and as the methodology, about and
embed pages; then the same pages in Spanish under es/ (texts from
registry/i18n/es.yaml), and writes the data files with pipeline.export. Both
languages read the same data/ directory; data/i18n/es.json carries the Spanish
interface strings for the browser.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

import yaml

from . import export, registry
from . import summaries
from .registry import ROOT

SITE = ROOT / "site"
I18N_DIR = ROOT / "registry" / "i18n"

# English page texts; registry/i18n/<lang>.yaml `site:` overrides them for other languages.
EN = {
    "home_h1": "Argentina's economy, updated daily",
    "home_lede": ("Official statistics, checked twice a day against the source and charted as soon "
                  "as a new release lands. Every chart is interactive and exportable as an image or data file."),
    "home_desc": ("Interactive, daily-updated charts of Argentina's economy: activity, GDP, inflation and more. "
                  "From Economic Order."),
    "methodology_title": "Methodology",
    "methodology_lede": "Sources, checks and every calculation behind the charts.",
    "methodology_desc": "How the Argentina Economic Monitor gets, checks and transforms its data.",
    "about_title": "About",
    "about_lede": "What the Monitor is, how to use it, who is behind it, and how to cite it or report an error.",
    "about_desc": "About the Argentina Economic Monitor, a project of Economic Order.",
    "download_title": "Data",
    "download_lede": "Every chart's data with stable links, a catalog of every series, and everything in one download.",
    "download_desc": "Download the Argentina Economic Monitor's data: CSV and JSON for every chart, a catalog of every series, bulk downloads and revision histories.",
    "calendar_title": "Release calendar",
    "calendar_lede": "When the next official figures come out, and whether the latest ones are already on the Monitor.",
    "calendar_desc": "Release calendar for Argentina's official economic statistics (INDEC): upcoming dates and the latest releases.",
    "embed_title": "Chart",
    "embed_desc": "A chart from the Argentina Economic Monitor.",
    "loading": "Loading data…",
    "by": "by Economic Order",
    "home_aria": "Argentina Economic Monitor, home",
    "topics_aria": "Topics",
    "subscribe": "Subscribe",
    "theme": "Toggle dark mode",
    "share": "Share this page",
    "onpage": "On this page",
    "latest": "Latest readings",
    "switch_label": "Español",
    "switch_title": "Ver este sitio en español",
    "pending_note": "",
    "skip": "Skip to content",
    "rss_weekly": "weekly summary (RSS)",
    "rss_new": "new data (RSS)",
    "beta_note": ('Corrections and suggestions are welcome '
                  '<a href="__REPO__/issues" target="_blank" rel="noopener">on GitHub</a>. '
                  'New here? See <a href="about/#how">how to use the Monitor</a>.'),
    "notfound_title": "Page not found",
    "notfound_text": "This page does not exist, or it moved. Try one of these:",
    "footer": """      <div>
        <h4>About</h4>
        <p>The Argentina Economic Monitor is a project of <a id="eo-link" href="#">Economic Order</a>, by Nicolás Cachanosky. Data are pulled automatically from their sources twice a day, validated, and stored with their full revision history.</p>
        <p>Source data: INDEC, the BCRA, the Ministry of Economy and other official agencies; market quotes from market-data services, marked as unofficial. Charts and transformations are ours; errors are ours too. Corrections are welcome on <a id="repo-link" href="#">GitHub</a>. <a href="__ROOT__about/">More about the Monitor</a>.</p>
        <p class="social-links">Nicolás Cachanosky: <a href="https://x.com/n_cachanosky" rel="me noopener" target="_blank">X</a> · <a href="https://www.linkedin.com/in/ncachanosky/" rel="me noopener" target="_blank">LinkedIn</a> · <a href="https://www.ncachanosky.com/" rel="me noopener" target="_blank">ncachanosky.com</a></p>
      </div>
      <div>
        <h4>Data</h4>
        <p>Each chart offers the series as CSV; <a href="__ROOT__download/">every chart's data, with stable links and a single download</a>. Full revision histories (every published vintage) are in <code>data/vintages/</code>. How every number is calculated: <a href="__ROOT__methodology/">Methodology</a>. When the next figures come out: <a href="__ROOT__calendar/">Release calendar</a>. By RSS: <a href="__ROOT__feed.xml">weekly summary</a> (Mondays) or <a href="__ROOT__releases.xml">every release</a>.</p>
        <p class="site-version">Version __VERSION__ · <a href="__RELEASES__" target="_blank" rel="noopener">What's new</a></p>
      </div>""",
}

def _version() -> str:
    """The released version, from CITATION.cff (kept in step with the latest tag)."""
    try:
        import yaml
        return str(yaml.safe_load((ROOT / "CITATION.cff").read_text(encoding="utf-8"))["version"])
    except Exception:
        return ""


VERSION = _version()

ANALYTICS = ""   # set in build() from the registry's site.goatcounter


def analytics_tag(code: str) -> str:
    """GoatCounter's script (no cookies); empty when no code is configured."""
    if not code or not re.fullmatch(r"[a-z0-9-]+", code):
        return ""
    return (f'  <script data-goatcounter="https://{code}.goatcounter.com/count" '
            f'async src="//gc.zgo.at/count.js"></script>')


def load_i18n(lang: str) -> dict:
    p = I18N_DIR / f"{lang}.yaml"
    return yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else {}


def render(template: str, *, page: str, root: str, title: str, desc: str, h1: str, lede: str, tag: str,
           content: str | None = None, url: str = "", image: str = "", lang: str = "en", assets: str | None = None,
           data: str | None = None, texts: dict | None = None, alt_url: str = "", hreflang: str = "",
           switch: bool = False, jsonld: str = "", repo: str = "") -> str:
    T = {**EN, **(texts or {})}
    esc = lambda s: html.escape(" ".join(str(s).split()), quote=True)
    assets = root if assets is None else assets
    switch_html = (f'        <a class="btn lang-switch" href="{esc(alt_url)}" hreflang="{"en" if lang == "es" else "es"}" '
                   f'lang="{"en" if lang == "es" else "es"}" title="{esc(T["switch_title"])}">{esc(T["switch_label"])}</a>\n') if switch and alt_url else ""
    content = content if content is not None else f'<div class="loading">{esc(T["loading"])}</div>'
    if T.get("pending_note") and content and not content.startswith('<div class="loading">'):
        content = f'<p class="caveat">{esc(T["pending_note"])}</p>\n' + content
    vals = {
        "__TITLE__": esc(title), "__SITE_NAME__": esc(T.get("site_name") or "Argentina Economic Monitor"), "__DESC__": esc(desc), "__H1__": esc(h1), "__LEDE__": esc(lede),
        "__PAGE__": page, "__BUILD__": tag, "__URL__": esc(url), "__OGIMAGE__": esc(image),
        "__ANALYTICS__": ANALYTICS, "__LANG__": lang, "__DATA__": data if data is not None else f"{assets}data/",
        "__HREFLANG__": hreflang, "__LANGSWITCH__": switch_html,
        "__T_HOME_ARIA__": esc(T["home_aria"]), "__T_BY__": esc(T["by"]), "__T_TOPICS__": esc(T["topics_aria"]),
        "__T_SUBSCRIBE__": esc(T["subscribe"]), "__T_THEME__": esc(T["theme"]), "__T_SHARE__": esc(T["share"]), "__T_ONPAGE__": esc(T["onpage"]),
        "__T_LATEST__": esc(T["latest"]), "__T_SKIP__": esc(T["skip"]), "__T_RSS_WEEKLY__": esc(T["rss_weekly"]), "__T_RSS_NEW__": esc(T["rss_new"]), "__BETA__": (f'      <p class="beta-note">{T["beta_note"].replace("__REPO__", repo)}</p>' if page == "home" else ""), "__JSONLD__": jsonld, "__FOOTER__": T["footer"],
        "__CONTENT__": content,
        "__VERSION__": esc(VERSION), "__RELEASES__": esc(f"{repo}/releases" if repo else "#"),
    }
    out = template
    for key in ("__FOOTER__", "__CONTENT__"):     # blocks first: they contain __ROOT__ links
        out = out.replace(key, vals.pop(key))
    out = out.replace("__ASSETS__", assets).replace("__ROOT__", root)
    for key, val in vals.items():
        out = out.replace(key, val)
    return out


def load_content(lang: str) -> dict:
    """Chart texts (titles, descriptions, notes, labels): registry/i18n/<lang>/*.json, English -> translation."""
    out = {}
    for p in sorted((I18N_DIR / lang).glob("*.json")):
        out.update(json.loads(p.read_text(encoding="utf-8")))
    return out


def translate_csv_headers(data_dir: Path, content: dict) -> int:
    """<id>.es.csv next to each card's "all data" CSV, with the column names translated."""
    import csv, io
    n = 0
    for p in data_dir.glob("*.csv"):
        if p.name.endswith(".es.csv"):
            continue
        text = p.read_text(encoding="utf-8")
        head, _, rest = text.partition("\n")
        cols = next(csv.reader([head]))
        cols = ["fecha" if c == "date" else content.get(c, c) for c in cols]
        buf = io.StringIO()
        csv.writer(buf, lineterminator="").writerow(cols)
        (p.with_name(p.stem + ".es.csv")).write_text(buf.getvalue() + "\n" + rest, encoding="utf-8")
        n += 1
    return n


def i18n_payload(i18n: dict) -> dict:
    """What the browser needs: interface strings, patterns, hover phrases, page names."""
    pats = []
    for item in i18n.get("patterns") or []:
        re.compile(item[0])          # fail the build on a bad pattern
        pats.append([item[0], item[1]])
    return {"ui": i18n.get("ui") or {}, "patterns": pats, "hover": i18n.get("hover") or [], "topics": i18n.get("topics") or {}, "nouns": i18n.get("nouns") or {},
            "content": load_content("es")}


def build(out: Path, tag: str, with_data: bool = True) -> None:
    reg = registry.load()
    global ANALYTICS
    ANALYTICS = analytics_tag(str(reg.site.get("goatcounter") or ""))
    site_name = reg.site.get("title", "Argentina Economic Monitor")
    base = reg.site.get("site_url", "")
    spanish_live = bool(reg.site.get("spanish"))          # show the language switch
    img = lambda slug: f"{base}social/{slug}.png?v={tag}"
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(SITE, out, ignore=shutil.ignore_patterns("data"))
    template = (SITE / "index.html").read_text(encoding="utf-8")
    es = load_i18n("es")
    content_es = load_content("es")
    try:
        status = json.loads((ROOT / "data" / "status.json").read_text(encoding="utf-8"))
    except Exception:
        status = {}

    def pages(lang: str):
        """(path under the language root, page id, title, h1, lede, desc, content, image) for every page."""
        T = {**EN, **((es.get("site") or {}) if lang == "es" else {})}
        site_name = T.get("site_name") or reg.site.get("title", "Argentina Economic Monitor")
        tops = {t["id"]: {**t, **((es.get("topics") or {}).get(t["id"], {}) if lang == "es" else {})} for t in reg.topics}
        yield "", "home", site_name, T["home_h1"], T["home_lede"], T["home_desc"], None, img("home")
        for t in reg.topics:
            tt = tops[t["id"]]
            yield (f"{t['slug']}/", t["id"], f"{tt['title']} · {site_name}", tt["title"], tt.get("description", ""),
                   f"{tt['title']}: {tt.get('description', '')}", None, img(t["slug"]))
        for key in ("methodology", "about", "download"):
            src = SITE / (f"{key}.es.html" if lang == "es" and (SITE / f"{key}.es.html").exists() else f"{key}.html")
            yield (f"{key}/", key, f"{T[key + '_title']} · {site_name}", T[key + "_title"], T[key + "_lede"], T[key + "_desc"],
                   src.read_text(encoding="utf-8"), img("home"))
        yield ("calendar/", "calendar", f"{T['calendar_title']} · {site_name}", T["calendar_title"], T["calendar_lede"],
               T["calendar_desc"], summaries.calendar_html(reg, status, lang, content_es, "../"), img("home"))
        yield "embed/", "embed", f"{T['embed_title']} · {site_name}", "", "", T["embed_desc"], None, img("home")

    for lang, prefix in (("en", ""), ("es", "es/")):
        texts = (es.get("site") or {}) if lang == "es" else {}
        if lang == "es" and not es:
            continue
        for path, page, title, h1, lede, desc, content, image in pages(lang):
            depth = path.count("/") + prefix.count("/")
            assets = "../" * depth
            root = "../" * path.count("/")
            other = ("" if lang == "es" else "es/") + path
            hreflang = (f'  <link rel="alternate" hreflang="en" href="{base}{path}">\n'
                        f'  <link rel="alternate" hreflang="es" href="{base}es/{path}">') if page != "embed" and spanish_live else ""
            translated = page in ("methodology", "about", "download") and (SITE / f"{page}.es.html").exists()
            if lang == "es" and texts.get("pending_note") and (page not in ("methodology", "about", "download") or translated):
                t_use = {**texts, "pending_note": ""}
            else:
                t_use = texts
            d = out / prefix / path
            d.mkdir(parents=True, exist_ok=True)
            html_text = render(
                template, page=page, root=root, assets=assets, title=title, h1=h1, lede=lede, desc=desc, tag=tag,
                content=content, url=f"{base}{prefix}{path}" if page != "embed" else "", image=image, lang=lang,
                data=f"{assets}data/", texts=t_use, alt_url=f"{root}{'../' if lang == 'es' else ''}{other}" if lang == "es" else f"{root}{other}",
                hreflang=hreflang, switch=spanish_live, repo=str(reg.site.get("repo_url", "")).rstrip("/"),
                jsonld=dataset_jsonld(reg, base, lang, site_name if lang == "en" else (texts.get("site_name") or site_name), desc) if page == "home" else "")
            if page == "embed":   # chart embeds are for other sites, not for search results
                html_text = html_text.replace("<head>", '<head>\n  <meta name="robots" content="noindex">', 1)
            if lang == "es" and not spanish_live:   # in preparation: keep it out of search engines
                html_text = html_text.replace("<head>", '<head>\n  <meta name="robots" content="noindex">', 1)
            (d / "index.html").write_text(html_text, encoding="utf-8")
        # Renamed pages: a redirect from each old path keeps shared links working.
        for t in reg.topics:
            for old in t.get("old_slugs") or []:
                d = out / prefix / old
                d.mkdir(parents=True, exist_ok=True)
                target = f"../{t['slug']}/"
                (d / "index.html").write_text(
                    f'<!doctype html><meta charset="utf-8"><title>Moved</title>'
                    f'<meta http-equiv="refresh" content="0; url={target}">'
                    f'<link rel="canonical" href="{target}">'
                    f'<script>location.replace("{target}" + location.hash)</script>'
                    f'<a href="{target}">This page moved.</a>\n', encoding="utf-8")
    for key in ("methodology", "about", "download"):
        for f in (f"{key}.html", f"{key}.es.html"):
            (out / f).unlink(missing_ok=True)
    write_crawl_files(out, reg, base, spanish_live)
    write_404(out, reg, base, tag, es)
    if with_data:
        export.export(out / "data")
        from . import feed
        feed.render(out)
        if es:
            (out / "data" / "i18n").mkdir(parents=True, exist_ok=True)
            print(f"spanish csv: {translate_csv_headers(out / 'data', load_content('es'))} files")
            (out / "data" / "i18n" / "es.json").write_text(json.dumps(i18n_payload(es), ensure_ascii=False, separators=(",", ":")),
                                                         encoding="utf-8")
        # The data page's list: the files the export just wrote (pipeline/catalog.py).
        from . import catalog
        cat = catalog.build(out / "data", reg, status)
        cat["_out"] = str(out / "data")
        for lang, prefix in (("en", ""), ("es", "es/")):
            pg = out / prefix / "download" / "index.html"
            if pg.exists():
                root = "../" * (1 + prefix.count("/"))
                html_list = catalog.page_html(cat, reg, lang, content_es, "../", f"{root}data/", (es.get("topics") or {}) if es else {})
                pg.write_text(pg.read_text(encoding="utf-8").replace("<!--DATA_CATALOG-->", html_list), encoding="utf-8")
        from . import social
        print(f"social: {social.build(out, reg, base)} preview images")
        # Release cards (pipeline/release_cards.py), listed on the About page with their posts.
        from . import release_cards
        cards = release_cards.build(out, base)
        print(f"release cards: {len(cards)}")
        for lang, prefix in (("en", ""), ("es", "es/")):
            pg = out / prefix / "about" / "index.html"
            if pg.exists():
                root = "../" * (1 + prefix.count("/"))
                pg.write_text(pg.read_text(encoding="utf-8").replace("<!--RELEASE_CARDS-->", release_cards.about_html(cards, lang, root)), encoding="utf-8")
        # The quarter in data (pipeline/quarter_card.py): the last complete quarter.
        from . import quarter_card
        qc = quarter_card.build(out, base)
        print(f"quarter card: {qc[0]['quarter'] if qc else 'none'}")
        for lang, prefix in (("en", ""), ("es", "es/")):
            pg = out / prefix / "about" / "index.html"
            if pg.exists():
                root = "../" * (1 + prefix.count("/"))
                pg.write_text(pg.read_text(encoding="utf-8").replace("<!--QUARTER_CARD-->", quarter_card.about_html(qc, lang, root)), encoding="utf-8")
        # Plain-text latest values: a list on each topic page (read by crawlers before the charts
        # replace it) and /llms.txt for AI assistants.
        for lang, prefix in (("en", ""), ("es", "es/")):
            lines = summaries.latest_lines(out / "data", reg, lang, content_es)
            for t in reg.topics:
                f = out / prefix / t["slug"] / "index.html"
                if f.exists() and lines.get(t["id"]):
                    page = f.read_text(encoding="utf-8")
                    page = page.replace('<div class="loading">', summaries.topic_block(lines[t["id"]], lang) + '<div class="loading">', 1)
                    f.write_text(page, encoding="utf-8")
            if lang == "en" and base:
                (out / "llms.txt").write_text(summaries.llms_txt(lines, reg, base), encoding="utf-8")
    print(f"built {5 + len(reg.topics)} pages per language in {out}")



def dataset_jsonld(reg, base: str, lang: str, name: str, desc: str) -> str:
    """schema.org Dataset markup for the home page (Google Dataset Search)."""
    if not base:
        return ""
    url = base + ("es/" if lang == "es" else "")
    d = {
        "@context": "https://schema.org", "@type": "Dataset", "name": name, "description": " ".join(desc.split()),
        "url": url, "sameAs": reg.site.get("repo_url"), "inLanguage": lang, "isAccessibleForFree": True,
        "creator": {"@type": "Person", "name": "Nicolás Cachanosky", "url": "https://www.ncachanosky.com/"},
        "publisher": {"@type": "Organization", "name": reg.site.get("publisher", "Economic Order"), "url": reg.site.get("publisher_url")},
        "spatialCoverage": {"@type": "Place", "name": "Argentina"},
        "temporalCoverage": "1910/..",
        "keywords": ["Argentina", "economy", "inflation", "GDP", "exchange rate", "central bank", "fiscal", "INDEC", "BCRA"],
        "dateModified": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "distribution": [{"@type": "DataDownload", "encodingFormat": "text/csv", "contentUrl": base + "data/"}],
    }
    return '  <script type="application/ld+json">' + json.dumps(d, ensure_ascii=False) + "</script>"


def site_paths(reg) -> list[str]:
    return [""] + [f"{t['slug']}/" for t in reg.topics] + ["methodology/", "about/", "calendar/", "download/"]


def write_crawl_files(out: Path, reg, base: str, spanish: bool) -> None:
    """robots.txt and sitemap.xml, with the English and Spanish version of each page linked."""
    if not base:
        return
    (out / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /embed/\nSitemap: {base}sitemap.xml\n", encoding="utf-8")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rows = []
    for path in site_paths(reg):
        for lang in (("en", "es") if spanish else ("en",)):
            loc = base + ("es/" if lang == "es" else "") + path
            alts = "".join(f'<xhtml:link rel="alternate" hreflang="{l}" href="{base}{"es/" if l == "es" else ""}{path}"/>'
                           for l in ("en", "es")) if spanish else ""
            rows.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod>{alts}</url>")
    (out / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        + "\n".join(rows) + "\n</urlset>\n", encoding="utf-8")


def write_404(out: Path, reg, base: str, tag: str, es: dict) -> None:
    """GitHub Pages serves /404.html for any missing path, so links use the site's absolute base path."""
    from urllib.parse import urlparse
    root = urlparse(base).path if base else "/"
    S = (es.get("site") or {})
    tops_es = es.get("topics") or {}
    links_en = "".join(f'<li><a href="{root}{t["slug"]}/">{html.escape(t["title"])}</a></li>' for t in reg.topics)
    links_es = "".join(f'<li><a href="{root}es/{t["slug"]}/">{html.escape(tops_es.get(t["id"], {}).get("title", t["title"]))}</a></li>' for t in reg.topics)
    page = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>{EN["notfound_title"]} · Argentina Economic Monitor</title>
  <link rel="stylesheet" href="{root}css/theme.css?v={tag}">
  <link rel="icon" href="{root}img/logo.svg" type="image/svg+xml">
  <link rel="icon" href="{root}img/favicon-32.png" sizes="32x32" type="image/png">
</head>
<body>
  <header class="site-header"><div class="wrap"><a class="brand" href="{root}"><span class="brand-name">Argentina Economic Monitor</span><span class="brand-by">{EN["by"]}</span></a></div></header>
  <main class="wrap notfound">
    <h1>{EN["notfound_title"]}</h1>
    <p>{EN["notfound_text"]}</p>
    <ul><li><a href="{root}">Home</a></li>{links_en}<li><a href="{root}methodology/">Methodology</a></li></ul>
    <h2 lang="es">{html.escape(S.get("notfound_title", "Página no encontrada"))}</h2>
    <p lang="es">{html.escape(S.get("notfound_text", "Esta página no existe o cambió de lugar. Pruebe con alguna de estas:"))}</p>
    <ul lang="es"><li><a href="{root}es/">Inicio</a></li>{links_es}<li><a href="{root}es/methodology/">Metodología</a></li></ul>
  </main>
</body>
</html>
"""
    (out / "404.html").write_text(page, encoding="utf-8")

def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=ROOT / "_site")
    ap.add_argument("--tag", default=datetime.now(timezone.utc).strftime("%Y%m%d%H%M"))
    ap.add_argument("--notices", action="store_true",
                    help="record the build's warnings in data/warnings.json (pipeline/notices.py)")
    args = ap.parse_args(argv)
    build(args.out, args.tag)
    if args.notices:
        from . import notices
        notices.save("build")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
