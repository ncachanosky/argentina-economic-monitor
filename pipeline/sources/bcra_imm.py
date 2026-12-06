"""How banks meet the peso reserve requirement, from the BCRA's Informe Monetario Mensual.

Each monthly report has a table "Requerimiento e Integración de Efectivo Mínimo" with the
last three months, as % of total peso deposits:

    Requerimiento e Integración de Efectivo Mínimo   oct-26 sept-26 ago-26
    Moneda Nacional % de depósitos totales en pesos
    Exigencia neta de deducciones          31,2 30,7 29,8
    Integración en cuentas corrientes      10,7 10,9 11,2
    Integración con títulos públicos       34,3 35,1 32,8
    Moneda Extranjera ...

The breakdown starts in November 2018. The lines change over time: LELIQ (until mid-2024),
BOTE (the Treasury bond the rules named: 2020, 2022, 2027), "Resto Títulos Públicos" (other
Treasury bonds bought at primary auctions, from mid-2021), and since August 2025 a single
"títulos públicos" line. They are kept in data/manual/bcra_reserve_requirements.csv with the
report each month comes from (`value` is the requirement); a later report replaces an earlier one's figure for a month.
Tables whose numbers do not match their months (bimonthly periods in 2019-2020) or that
merge LELIQ and BOTE in one line are skipped: other reports give those months.

The update reads the newest report each run (refresh) and adds what is new.
"""
from __future__ import annotations

import csv
import io
import re
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
PATH = ROOT / "data" / "manual" / "bcra_reserve_requirements.csv"
LIST_URL = "https://www.bcra.gob.ar/listado-informe-monetario-mensual/"
USER_AGENT = "argentina-economic-monitor (+https://github.com/ncachanosky/argentina-economic-monitor)"
FIELDS = ["date", "value", "current_accounts", "leliq", "bote", "other_bonds", "bonds", "source"]

MON = {"ene": 1, "feb": 2, "mar": 3, "abr": 4, "may": 5, "jun": 6, "jul": 7, "ago": 8,
       "sep": 9, "set": 9, "oct": 10, "nov": 11, "dic": 12}
MONTH_TOKEN = re.compile(r"\b(ene|feb|mar|abr|may|jun|jul|ago|sept?|set|oct|nov|dic)[a-z]*\.?-(\d{2})\b", re.I)


class TableError(Exception):
    pass


# Reports whose table is not used: the reports before and after give other figures for the
# same months, and the report's own text agrees with those.
SKIP_REPORTS = {
    "2020-10": "LELIQ line about 8 points of deposits below the August, November and December "
               "2020 reports for the same months; the report's text says LELIQ used for reserve "
               "requirements rose in October",
}


def _num(s: str) -> float:
    return float(s.replace(".", "").replace(",", "."))


def _field(label: str) -> str | None:
    lab = re.sub(r"\s+", " ", label.lower()).replace("bo te", "bote").strip()
    if lab.startswith("exigencia"):
        return "requirement"
    if not lab.startswith("integraci"):
        return None
    if "bimestral" in lab or "incluye defecto" in lab:
        return None
    if "cuentas corrientes" in lab:
        return "current_accounts"
    if "leliq" in lab and "bote" in lab:
        raise TableError("LELIQ and BOTE in one line")
    if "leliq" in lab:
        return "leliq"
    if "bote" in lab:
        return "bote"
    if "resto" in lab and "t" in lab:
        return "other_bonds"
    if "con títulos públicos" in lab or "con titulos publicos" in lab:
        return "bonds"
    return None


def parse_text(text: str) -> dict[str, dict[str, float]]:
    """{"YYYY-MM": {field: % of peso deposits}} from a report's text."""
    lines = [l.strip() for l in text.split("\n")]
    start = next((i for i, l in enumerate(lines) if l.lower().startswith("moneda nacional") and "pesos" in l.lower()), None)
    if start is None:
        raise TableError("no 'Moneda Nacional % de depósitos totales en pesos' line")
    head = next((lines[i] for i in range(start - 1, max(start - 8, -1), -1) if len(MONTH_TOKEN.findall(lines[i])) >= 2), None)
    if head is None:
        raise TableError("no month header above the table")
    months = [f"20{y}-{MON[m.lower()[:3]]:02d}" for m, y in MONTH_TOKEN.findall(head)]
    rows: dict[str, list[float]] = {}
    for l in lines[start + 1:start + 12]:
        low = l.lower()
        if low.startswith("moneda extranjera") or low.startswith("estructura de plazo"):
            break
        # label, then numbers with a decimal comma (a year in the label, "BOTE 2027", has none)
        m = re.match(r"(.*?\S)\s+((?:-?[\d.]+,\d+\s*)+)$", l)
        if not m:
            continue
        f = _field(m.group(1))
        if f in rows:
            break               # the dollar block (its heading is sometimes lost in the text)
        if f:
            rows[f] = [_num(x) for x in m.group(2).split()]
    if "requirement" not in rows or "current_accounts" not in rows:
        raise TableError(f"requirement or current accounts missing ({sorted(rows)})")
    if any(len(v) != len(months) for v in rows.values()):
        raise TableError(f"{len(months)} months but rows of {sorted({len(v) for v in rows.values()})} numbers")
    out = {}
    for j, mo in enumerate(months):
        rec = {f: v[j] for f, v in rows.items()}
        if "bonds" not in rec and ("bote" in rec or "other_bonds" in rec):
            rec["bonds"] = round(rec.get("bote", 0.0) + rec.get("other_bonds", 0.0), 2)
        out[mo] = rec
    return out


def report_text(pdf: bytes) -> str:
    import pdfplumber
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        for pg in doc.pages:
            t = pg.extract_text() or ""
            if "moneda nacional" in t.lower() and "efectivo m" in t.lower() and "exigencia" in t.lower():
                return t
    raise TableError("no page with the reserve-requirement table")


def load(path: Path = PATH) -> dict[str, dict]:
    if not path.exists():
        return {}
    with path.open(encoding="utf-8") as fh:
        rows = {r["date"][:7]: r for r in csv.DictReader(fh)}
    for r in rows.values():
        m = re.search(r"\((\d{4}-\d{2})\)\s*$", r.get("source", ""))
        r["report"] = m.group(1) if m else ""
    return rows


def merge(have: dict[str, dict], found: dict[str, dict[str, float]], source: str, report: str) -> list[str]:
    """Add months from a report; a report at least as new as the one on file replaces it."""
    changes = []
    if report in SKIP_REPORTS:
        return changes
    for mo, rec in found.items():
        old = have.get(mo)
        if old and old.get("report", "") > report:
            continue
        row = {"date": f"{mo}-01", "source": source, **{k: "" for k in FIELDS[1:-1]}}
        row.update({("value" if k == "requirement" else k): f"{v:g}" for k, v in rec.items()})
        if old is None or any(str(old.get(k, "")) != row[k] for k in FIELDS[1:-1]):
            changes.append(mo)
        row["report"] = report
        have[mo] = row
    return changes


def save(have: dict[str, dict], path: Path = PATH) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS, extrasaction="ignore")
        w.writeheader()
        for mo in sorted(have):
            w.writerow(have[mo])


def source_label(report: str) -> str:
    y, m = report.split("-")
    names = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
    return f"BCRA, Informe Monetario Mensual, {names[int(m) - 1]} de {y}, Requerimiento e Integración de Efectivo Mínimo ({report})"


def newest_reports(html: str, n: int = 2) -> list[tuple[str, str]]:
    """(YYYY-MM, publication page URL) of the newest reports on the BCRA's list page."""
    names = {m: i + 1 for i, m in enumerate("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split())}
    out = []
    for url, per in re.findall(r'<a href="(https://www\.bcra\.gob\.ar/publicaciones/informe-monetario-mensual-[^"]+)">[^<]*</a></td>\s*<td>[^<]*</td>\s*<td>([^<]+)</td>', html):
        m, y = per.strip().lower().split()
        out.append((f"{y}-{names[m]:02d}", url))
    return sorted(set(out), reverse=True)[:n]


def refresh(path: Path = PATH, get=None) -> list[str]:
    """Read the newest reports into the CSV. Returns warnings; never raises.

    The list page is drawn by script on the BCRA's new site; when its rows are not in the
    HTML, fall back to the report URL pattern for the last two months."""
    get = get or _get
    warnings = []
    try:
        have = load(path)
        last = max((r.get("report") or "" for r in have.values()), default="") or "2018-10"   # newest report read
        try:
            pages = newest_reports(get(LIST_URL).decode("utf-8", "replace"))
        except Exception:
            pages = []
        if pages:
            cands = []
            for rep, url in pages:
                if have and rep <= max(r.get("report", "") for r in have.values()):
                    continue
                page = get(url).decode("utf-8", "replace")
                pdf = re.search(r'href="([^"]+PublicacionesEstadisticas[^"]+\.pdf)"', page, re.I)
                if pdf:
                    cands.append((rep, requests.compat.urljoin("https://www.bcra.gob.ar/", pdf.group(1))))
        else:
            y, m = map(int, last.split("-"))
            cands = []
            for k in (1, 2):
                yy, mm = (y + (m + k - 1) // 12, (m + k - 1) % 12 + 1)
                cands.append((f"{yy}-{mm:02d}", f"https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/informes/informe-monetario-mensual-{yy}-{mm:02d}.pdf"))
        changed = []
        for rep, url in sorted(cands):
            pdf = get(url)
            if not pdf or not pdf.startswith(b"%PDF"):
                continue
            found = parse_text(report_text(pdf))
            changed += merge(have, found, source_label(rep), rep)
        if changed:
            save(have, path)
            print(f"  BCRA reserve requirements: {', '.join(sorted(set(changed)))}")
    except Exception as exc:
        warnings.append(f"BCRA monthly monetary report not read ({type(exc).__name__}: {exc}); "
                        "data/manual/bcra_reserve_requirements.csv left as is")
    return warnings


def _get(url: str) -> bytes | None:
    r = requests.get(url, timeout=60, headers={"User-Agent": USER_AGENT})
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.content
