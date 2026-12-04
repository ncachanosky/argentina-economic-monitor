"""INDEC's release calendar (Calendario de difusión), merged into registry/releases.yaml.

INDEC publishes each semester's calendar as a one-page PDF, months in two columns:

    Enero
    6 MI  Encuesta Nacional a Grandes Empresas. Año 2025
    7 JU  Índice de producción industrial minero (IPI minero). Noviembre de 2026
          Índice de producción industrial pesquero (IPI pesquero). Noviembre de 2026

Each run reads the current semester's and the next one's (once INDEC posts it, usually a
few weeks before the semester starts), picks the releases the site follows (KEYS) and
writes their dates into releases.yaml. A date INDEC moves replaces the old one for the
same reference period; dates the PDF does not list are kept. The file is edited line by
line so its comments survive.

Reference periods follow releases.yaml: a month is itself, a quarter its first month,
a semester January or July.
"""
from __future__ import annotations

import io
import re
from datetime import date
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[2]
PATH = ROOT / "registry" / "releases.yaml"
URL = "https://www.indec.gob.ar/ftp/cuadros/publicaciones/calendario_{s}sem{y}.pdf"
USER_AGENT = "argentina-economic-monitor (+https://github.com/ncachanosky/argentina-economic-monitor)"

MONTHS = {m: i + 1 for i, m in enumerate(
    "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split())}
DAYS = {"LU": 0, "MA": 1, "MI": 2, "JU": 3, "VI": 4, "SA": 5, "DO": 6}
ORD = {"primer": 1, "segundo": 2, "tercer": 3, "cuarto": 4}

# releases.yaml key: the start of the line in the calendar, up to the reference period.
KEYS = {
    "emae": r"Estimador mensual de actividad económica \(EMAE\)\.",
    "ipi_manufacturero": r"Índice de producción industrial manufacturero \(IPI manufacturero\)\.",
    "construccion": r"Indicadores de coyuntura de la actividad de la construcción\.",
    "ucii": r"Utilización de la capacidad instalada en la industria \(UCII\)\.",
    "pib": r"Informe de avance del nivel de actividad\.",
    "ipc": r"Índice de precios al consumidor \(IPC\)\. Cobertura nacional\.",
    "sipm": r"Sistema de índices de precios mayoristas \(SIPM\)\.",
    "ica": r"Intercambio comercial argentino \(ICA\)\. Bienes\.",
    "salarios": r"Índice de salarios\.",
    "pobreza": r"Incidencia de la pobreza y (?:de )?la indigencia en 31 aglomerados urbanos\.",
    "bop": r"Balanza de pagos, posición de inversión internacional y deuda externa\.",
    "eph": r"Mercado de trabajo\. Tasas e indicadores socioeconómicos\.",
    "ingreso_generacion": r"Cuenta de generación del ingreso e insumo de mano de obra\.",
    "distribucion": r"Evolución de la distribución del ingreso \(EPH\)\.",
}


class CalendarError(Exception):
    pass


def semesters(today: date) -> list[tuple[int, int]]:
    """(semester, year) of today and of the next semester."""
    s = 1 if today.month <= 6 else 2
    return [(s, today.year), (2, today.year) if s == 1 else (1, today.year + 1)]


def period(text: str) -> str | None:
    t = text.strip().rstrip(".").lower()
    if m := re.fullmatch(r"(\w+) de (\d{4})", t):
        return f"{m.group(2)}-{MONTHS[m.group(1)]:02d}" if m.group(1) in MONTHS else None
    if m := re.fullmatch(r"(primer|segundo|tercer|cuarto) trimestre de (\d{4})", t):
        return f"{m.group(2)}-{(ORD[m.group(1)] - 1) * 3 + 1:02d}"
    if m := re.fullmatch(r"(primer|segundo) semestre de (\d{4})", t):
        return f"{m.group(2)}-{1 if m.group(1) == 'primer' else 7:02d}"
    return None


def lines(pdf: bytes) -> list[str]:
    """The calendar's text, left column then right column, page by page."""
    import pdfplumber
    out = []
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        for pg in doc.pages:
            w, h = pg.width, pg.height
            for box in ((0, 0, w / 2, h), (w / 2, 0, w, h)):
                out += (pg.crop(box).extract_text() or "").split("\n")
    return out


def parse(text_lines: list[str]) -> tuple[int, dict[str, dict[str, str]]]:
    """Year of the calendar and {key: {period: date}}. Checks the days' weekdays."""
    head = " ".join(text_lines[:3])
    m = re.search(r"(primer|segundo) semestre de (\d{4})", head, re.I)
    if not m:
        raise CalendarError(f"no 'semestre de YYYY' in the title: {head[:120]!r}")
    year = int(m.group(2))
    out: dict[str, dict[str, str]] = {}
    month = day = None
    checked = []                           # weekday matches (INDEC's PDF has the odd typo)
    for raw in text_lines:
        s = raw.strip()
        if s.lower() in MONTHS:
            month, day = MONTHS[s.lower()], None
            continue
        if d := re.match(r"(\d{1,2}) (LU|MA|MI|JU|VI|SA|DO)\s+(.*)", s):
            day, s = int(d.group(1)), d.group(3)
            if month:
                checked.append(date(year, month, day).weekday() == DAYS[d.group(2)])
        if not (month and day):
            continue
        for key, rx in KEYS.items():
            if (k := re.match(rx + r" (.*)", s)) and (p := period(k.group(1))):
                out.setdefault(key, {})[p] = f"{year}-{month:02d}-{day:02d}"
    if not checked or sum(checked) < 0.9 * len(checked):
        raise CalendarError(f"{len(checked) - sum(checked)} of {len(checked)} days fall on another weekday "
                            "than listed: wrong year or column split")
    return year, out


def merge(text: str, found: dict[str, dict[str, str]], url: str) -> tuple[str, list[str]]:
    """releases.yaml with `found` merged in; also the list of changes."""
    lines_ = text.split("\n")
    changes = []
    for key, dates in found.items():
        start = next((i for i, l in enumerate(lines_) if l == f"{key}:"), None)
        if start is None:
            continue
        end = next((i for i in range(start + 1, len(lines_)) if lines_[i] and not lines_[i].startswith(" ")), len(lines_))
        block = lines_[start:end]
        rows = [i for i, l in enumerate(block) if re.match(r"\s+- \{date: ", l)]
        if not rows:
            continue
        indent = re.match(r"(\s+)-", block[rows[0]]).group(1)
        have = {}
        for i in rows:
            m = re.search(r'date: "([\d-]+)", period: "([\d-]+)"', block[i])
            have[m.group(2)] = m.group(1)
        merged = dict(have)
        for p, d in dates.items():
            if have.get(p) != d:
                changes.append(f"{key} {p}: {have[p]} → {d}" if p in have else f"{key} {p}: {d}")
                merged[p] = d
        if merged != have:
            new_rows = [f'{indent}- {{date: "{d}", period: "{p}"}}' for p, d in sorted(merged.items(), key=lambda x: (x[1], x[0]))]
            block = block[:rows[0]] + new_rows + block[rows[-1] + 1:]
        # The link points at the newest calendar that lists the release (refresh reads the
        # current semester first, then the next).
        block = [f"  calendar_url: {url}" if l.startswith("  calendar_url:") else l for l in block]
        lines_[start:end] = block
    return "\n".join(lines_), changes


def refresh(path: Path = PATH, today: date | None = None, get=None) -> list[str]:
    """Read this semester's and next semester's calendars into releases.yaml.
    Returns warnings (never raises). The next semester's PDF missing is normal."""
    today = today or date.today()
    get = get or _get
    warnings = []
    text = path.read_text(encoding="utf-8")
    for n, (s, y) in enumerate(semesters(today)):
        url = URL.format(s=s, y=y)
        try:
            pdf = get(url)
            if pdf is None:                        # not published (yet)
                if n == 0:
                    warnings.append(f"INDEC calendar for semester {s} of {y} not found at {url}")
                continue
            year, found = parse(lines(pdf))
            if year != y or not found:
                raise CalendarError(f"read year {year}, {len(found)} releases")
            text, changes = merge(text, found, url)
            for c in changes:
                print(f"  INDEC calendar: {c}")
        except Exception as exc:
            warnings.append(f"INDEC calendar {url} not read ({type(exc).__name__}: {exc}); releases.yaml left as is")
    if text != path.read_text(encoding="utf-8"):
        path.write_text(text, encoding="utf-8")
    return warnings


def _get(url: str) -> bytes | None:
    r = requests.get(url, timeout=60, headers={"User-Agent": USER_AGENT})
    if r.status_code == 404:
        return None
    r.raise_for_status()
    if not r.content.startswith(b"%PDF"):
        return None                                 # INDEC serves an HTML page for missing files
    return r.content
