"""Treasury auction results, one announcement per auction.

The Secretaría de Finanzas posts each cash auction's results as a news item on argentina.gob.ar
("Resultado de la licitación por efectivo de instrumentos del Tesoro Nacional ...") the day of
the auction: amounts offered and awarded, and for each instrument the face value offered and
awarded, the cash value, the cut-off price, rate or margin, and the yield (TIREA). The yearly
placements file (finanzas.py) has the same placements weeks later, by settlement date, but not
what was offered.

The announcements have no index of their own: the Finance Secretariat page and its news list
link the latest ones. Results already read are kept in data/tables/finanzas/auctions.json, so
the history grows with each update; `backfill()` reads the numbered announcements of a year.
"""
from __future__ import annotations

import datetime as dt
import json
import re
import unicodedata
from pathlib import Path

from lxml import html as LH

BASE = "https://www.argentina.gob.ar"
INDEX_PAGES = [f"{BASE}/economia/finanzas", f"{BASE}/economia/finanzas/noticias"]
SLUG = "/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados"
LINK = re.compile(r'href="((?:https://www\.argentina\.gob\.ar)?/noticias/resultado[^"]*licitacion[^"]*)"')
MONTHS = {m: i + 1 for i, m in enumerate(["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                                           "septiembre", "octubre", "noviembre", "diciembre"])}
MONTHS["setiembre"] = 9


def _plain(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s).strip()


def _num(s: str) -> float | None:
    """'$ 7.701.785', 'USD 1.307', '2,20%', '$ 1.287,00' -> float."""
    s = (s or "").replace("\xa0", " ")
    m = re.search(r"-?[\d.]+(?:,\d+)?", s)
    if not m:
        return None
    return float(m.group(0).replace(".", "").replace(",", "."))


def _date_es(s: str) -> dt.date | None:
    m = re.search(r"(\d{1,2}) de ([a-z]+),? (?:de )?(\d{4})", _plain(s))
    if not m or m.group(2) not in MONTHS:
        return None
    return dt.date(int(m.group(3)), MONTHS[m.group(2)], int(m.group(1)))


def links(page_html: str) -> list[str]:
    """Result announcements linked from a page (cash auctions only; not conversions or swaps)."""
    out = []
    for u in LINK.findall(page_html):
        u = u if u.startswith("http") else BASE + u
        p = _plain(u)
        if any(w in p for w in ("conversion", "canje", "segunda-vuelta")):
            continue
        if u not in out:
            out.append(u)
    return out


def kind_of(section: str) -> str | None:
    p = _plain(section)
    if "dual" in p:
        return "dual"
    if "linked" in p or "vinculad" in p:
        return "dlinked"
    if "cer" in p.split() or "ajuste por cer" in p:
        return "cer"
    if "tasa variable" in p or "tamar" in p or "badlar" in p:
        return "floating"
    if "tasa fija" in p or "capitalizable" in p:
        return "fixed"
    if "dolares estadounidenses" in p or "hard" in p:
        return "usd"
    return None


def parse(page_html: str, url: str = "") -> dict | None:
    """One announcement -> {date, offered, awarded, rows: [...]}, amounts in millions."""
    doc = LH.fromstring(page_html)
    title = " ".join(doc.xpath("//h1//text()")) or " ".join(doc.xpath("//title//text()"))
    if "resultado" not in _plain(title):
        return None
    text = doc.text_content()
    body = " ".join(doc.xpath("//p//text()"))
    date = None
    for t in doc.xpath("//time//text() | //*[contains(@class,'date')]//text()") + [text]:
        date = _date_es(t)
        if date:
            break
    if not date:
        return None
    fx = None
    m = re.search(r"Pesos\s*/\s*USD\s*([\d.,]+)", text)
    if m:
        fx = _num(m.group(1))
    tables = doc.xpath("//table")
    if not tables:
        return None
    out = {"date": date.isoformat(), "url": url, "fx": fx, "rows": []}
    # Totals: the first table; the last column is the total (pesos plus dollars at the reference rate).
    for tr in tables[0].xpath(".//tr"):
        cells = [c.text_content().strip() for c in tr.xpath("./th|./td")]
        if len(cells) < 2:
            continue
        lab = _plain(cells[0])
        key = ("n_offers" if "cantidad de ofertas" in lab else "offered_ve" if "ve ofertado" in lab
               else "awarded_ve" if "efectivo adjudicado" in lab else "offered_vn" if "vno ofertado" in lab
               else "awarded_vn" if "vno adjudicado" in lab else None)
        if key:
            out[key] = _num(cells[-1])
            if key in ("offered_ve", "awarded_ve"):
                out[key + "_ars"] = _num(cells[1])
    if out.get("awarded_ve") is None:
        return None
    out["usd"] = {}
    # Instruments: each later table, after a heading naming the kind ("a) Instrumentos licitados en pesos a tasa fija").
    for tb in tables[1:]:
        head = ""
        for prev in tb.itersiblings(preceding=True):
            t = prev.text_content().strip()
            if t and not t.startswith("("):
                head = t
                break
        cols = [_plain(c.text_content()) for c in tb.xpath(".//thead//th") or tb.xpath(".//tr[1]/*")]
        pc = _plain(" ".join(cols))
        # Conversions and swaps announced with the auction are not cash placements.
        if any(w in _plain(head) + " " + pc for w in ("conversion", "rescatad", "canje", "opcion")):
            continue
        if not cols or not cols[0]:
            # A separate auction's totals (hard-dollar BONAR): kept apart, in US$.
            for tr in tb.xpath(".//tr"):
                cells = [c.text_content().strip() for c in tr.xpath("./th|./td")]
                if len(cells) >= 2:
                    lab = _plain(cells[0])
                    if "ve ofertado" in lab:
                        out["usd"]["offered_ve"] = _num(cells[-1])
                    elif "efectivo adjudicado" in lab:
                        out["usd"]["awarded_ve"] = _num(cells[-1])
            continue
        kind = kind_of(head + " " + cols[0])
        for tr in tb.xpath(".//tbody/tr") or tb.xpath(".//tr")[1:]:
            cells = [c.text_content().strip() for c in tr.xpath("./td")]
            # A name broken over two cells (a stray cell in the page's table).
            while len(cells) > 1 and not re.match(r"^\s*(\$|USD|-?\d)", cells[1]):
                cells = [cells[0] + " " + cells[1]] + cells[2:]
            if len(cells) < 5 or not cells[0] or "opcion" in _plain(cells[0]):
                continue
            row = dict(zip(cols, cells))
            name = cells[0]
            pn = _plain(name)
            k = kind or ("dlinked" if "vinculada al dolar" in pn else "cer" if "cer" in pn.split() else "fixed")
            code = re.search(r"\(([A-Z][A-Z0-9]{3,5})\b", name)
            status = "new" if re.search(r"nuev[oa]", pn) else "reopening" if "reapertura" in pn else None
            mat = _date_es(pn.split("vencimiento", 1)[1]) if "vencimiento" in pn else None
            g = lambda *keys: next((v for c, v in row.items() if all(x in c for x in keys)), None)
            usd = (g("vno ofertado") or "").strip().upper().startswith("USD")
            ve = _num(g("valor efectivo"))
            if (g("valor efectivo") or "").strip().upper().startswith("USD") and out.get("fx"):
                ve = ve * out["fx"]          # hard-dollar bonds: cash value in US$, here in pesos
            cut = g("corte") or ""
            r = {"code": code.group(1) if code else None, "status": status,
                 "name": re.sub(r"\s*\(\*+\)\s*$", "", name), "kind": k, "maturity": mat.isoformat() if mat else None,
                 "currency": "USD" if usd else "ARS", "vn_offered": _num(g("vno ofertado")), "vn": _num(g("vno adjudicado")),
                 "ve_ars": ve, "tirea": _num(g("tirea")) if g("tirea") else None}
            if "tem" in pc and "%" in cut:
                r["tem"] = _num(cut)
            elif "margen" in pc:
                r["margin"] = _num(cut)
            elif cut:
                r["price"] = _num(cut)
            out["rows"].append(r)
    return out


def backfill(get, year_slugs: range = range(1, 40)) -> list[dict]:
    """Read the numbered announcements (SLUG, SLUG-1, SLUG-2, ...) until several are missing in a row."""
    got, miss = [], 0
    for n in year_slugs:
        u = f"{BASE}{SLUG}" + (f"-{n}" if n else "")
        try:
            a = parse(get(u).decode("utf-8", "ignore"), u)
        except Exception:
            a = None
        if a:
            got.append(a)
            miss = 0
        else:
            miss += 1
            if miss >= 4:
                break
    return got


def merge(stored: list[dict], new: list[dict]) -> list[dict]:
    """One entry per auction date; a newer read replaces an older one."""
    by = {a["date"]: a for a in stored}
    for a in new:
        by[a["date"]] = a
    return [by[d] for d in sorted(by)]


def load(path: Path) -> list[dict]:
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))["auctions"]
    except Exception:
        return []


def collect(get, stored: list[dict]) -> list[dict]:
    """Stored results plus any announcement the index pages link that is not stored yet."""
    seen = {a.get("url") for a in stored}
    new = []
    for page in INDEX_PAGES:
        try:
            html = get(page).decode("utf-8", "ignore")
        except Exception:
            continue
        for u in links(html):
            if u in seen:
                continue
            seen.add(u)
            try:
                a = parse(get(u).decode("utf-8", "ignore"), u)
            except Exception:
                a = None
            if a:
                new.append(a)
    return merge(stored, new)
