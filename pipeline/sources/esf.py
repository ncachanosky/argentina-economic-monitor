"""The US Treasury's swap line with the BCRA, from the Exchange Stabilization Fund's monthly statements.

The Treasury publishes the ESF's financial statements each month, with notes
(https://home.treasury.gov/policy-issues/international/exchange-stabilization-fund/esf-reports).
Since October 2025 the notes report the Exchange Stabilization Agreement (ESA) with the
Banco Central de la República Argentina: its ceiling, whether any drawing is outstanding,
the pesos the ESF holds from a drawing (Table 1) and any SDRs the ESF sold to Argentina.
The agreement itself is not public; these statements are the only official monthly record.

One row per statement in data/tables/esf/statements.csv. Statements already read are
kept; a new one is read when it is posted (about six weeks after the month ends).
"""
from __future__ import annotations

import csv
import io
import re
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
PATH = ROOT / "data" / "tables" / "esf" / "statements.csv"
LIST_URL = "https://home.treasury.gov/policy-issues/international/exchange-stabilization-fund/esf-reports"
FIRST = "2025-09"          # the last statement before the agreement (October 18, 2025)
USER_AGENT = "Mozilla/5.0 (compatible; argentina-economic-monitor; +https://github.com/ncachanosky/argentina-economic-monitor)"
FIELDS = ["month", "ceiling_usd_bn", "outstanding_usd_bn", "pesos_held_usd_m", "sdr_sold_m", "sdr_usd_m", "note", "url"]
MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                      "september", "october", "november", "december"], 1)}


class ParseError(ValueError):
    pass


def statement_links(html: str) -> list[tuple[str, str]]:
    """(YYYY-MM, absolute PDF url) for each monthly statement listed, newest first as on the page."""
    out = []
    # the page is minified: attribute values may be unquoted
    for href, label in re.findall(r'<a[^>]+href=["\']?([^"\'\s>]+\.pdf)["\']?[^>]*>(.*?)</a>', html, re.I | re.S):
        text = re.sub(r"<[^>]+>|&nbsp;|​", " ", label)
        m = re.search(r"Monthly Financial Statement for\s+([A-Za-z]+)\s+(\d{4})", text)
        if not m or m.group(1).lower() not in MONTHS:
            continue
        out.append((f"{m.group(2)}-{MONTHS[m.group(1).lower()]:02d}", requests.compat.urljoin("https://home.treasury.gov/", href)))
    return out


def _num(s: str) -> float:
    return float(s.replace(",", ""))


def parse_text(text: str) -> dict:
    """The Argentina items of one statement's notes."""
    t = re.sub(r"\s+", " ", text)
    row = {"ceiling_usd_bn": None, "outstanding_usd_bn": None, "pesos_held_usd_m": None,
           "sdr_sold_m": None, "sdr_usd_m": None, "note": ""}
    m = re.search(r"(?:Banco Central de la Rep\S+ Argentina|Central Bank of Argentina) \(BCRA\) for \$\s?([\d.]+) billion", t)
    if m:
        row["ceiling_usd_bn"] = float(m.group(1))
        # the note on the agreements: from its number to the next note
        start = t.rfind(" 9.)", 0, m.start())
        start = start if start >= 0 and m.start() - start < 600 else max(0, m.start() - 300)
        end = t.find(" 10.)", m.end())
        note = t[start: end if end > 0 else m.end() + 600].strip()
        note = re.sub(r"^\d+\.\)\s*", "", note)
        row["note"] = note
        arg = note[note.find("BCRA"):]
        drawn = re.search(r"exchanged pesos for \$\s?([\d.]+) billion", arg)
        if re.search(r"No drawings are outstanding", arg):
            row["outstanding_usd_bn"] = 0.0
        elif drawn and not re.search(r"repaid|closed", arg):
            row["outstanding_usd_bn"] = float(drawn.group(1))
    pesos = re.search(r"Total Argentine Pesos \$?\s*([\d,]+\.\d\d)", t)
    if pesos:
        row["pesos_held_usd_m"] = round(_num(pesos.group(1)) / 1e6, 1)
    sdr = re.search(r"sold SDR ([\d,]+) million to Argentina in exchange for \$([\d,]+) million", t)
    if sdr:
        row["sdr_sold_m"], row["sdr_usd_m"] = _num(sdr.group(1)), _num(sdr.group(2))
    return row


def pdf_text(pdf: bytes) -> str:
    import pdfplumber
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        return "\n".join(pg.extract_text() or "" for pg in doc.pages)


def load(path: Path = PATH) -> dict[str, dict]:
    if not path.exists():
        return {}
    with path.open(encoding="utf-8") as f:
        return {r["month"]: r for r in csv.DictReader(f)}


def save(rows: dict[str, dict], path: Path = PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        for k in sorted(rows):
            w.writerow({c: ("" if rows[k].get(c) is None else rows[k].get(c)) for c in FIELDS})


def _get(url: str) -> bytes:
    r = requests.get(url, timeout=60, headers={"User-Agent": USER_AGENT})
    r.raise_for_status()
    return r.content


def refresh(path: Path = PATH, get=None) -> list[str]:
    """Read statements not yet in the CSV. Returns warnings; never raises."""
    get = get or _get
    warnings = []
    try:
        have = load(path)
        links = [(mo, url) for mo, url in statement_links(get(LIST_URL).decode("utf-8", "replace")) if mo >= FIRST]
        if not links:
            return [f"ESF statements: no monthly statement found on {LIST_URL}"]
        new = []
        for mo, url in sorted(links):
            if mo in have:
                continue
            pdf = get(url)
            if not pdf.startswith(b"%PDF"):
                warnings.append(f"ESF statement {mo}: not a PDF ({url})")
                continue
            row = parse_text(pdf_text(pdf))
            if mo >= "2025-10" and row["ceiling_usd_bn"] is None:
                warnings.append(f"ESF statement {mo}: the note on the agreement with the BCRA was not found ({url})")
                continue
            have[mo] = {"month": mo, "url": url, **row}
            new.append(mo)
        if new:
            save(have, path)
            print(f"  ESF statements: {', '.join(new)}")
        latest = have[max(have)]
        if float(latest.get("outstanding_usd_bn") or 0) > 0:      # said on every run while it lasts
            warnings.append(f"ESF statement {max(have)}: a drawing on the swap with the BCRA is outstanding "
                            f"(US${float(latest['outstanding_usd_bn']):g} billion)")
    except Exception as exc:
        warnings.append(f"ESF statements not read ({type(exc).__name__}: {exc})")
    return warnings


def seed(pdf_dir: Path, path: Path = PATH) -> None:
    """Build the CSV from statements downloaded by hand (esf_YYYY_MM.pdf) and the urls on the list page."""
    have = load(path)
    for f in sorted(pdf_dir.glob("esf_20??_??.pdf")):
        mo = f.stem[4:].replace("_", "-")
        have[mo] = {"month": mo, "url": have.get(mo, {}).get("url", ""), **parse_text(pdf_text(f.read_bytes()))}
    save(have, path)


if __name__ == "__main__":
    import sys
    seed(Path(sys.argv[1]))
