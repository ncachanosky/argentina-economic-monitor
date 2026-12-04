"""INDEC's release calendar PDFs merged into releases.yaml (pipeline/sources/indec_calendar.py)."""
from datetime import date
from pathlib import Path

import pytest

from pipeline.sources import indec_calendar as C

FIX = Path(__file__).parent / "fixtures" / "indec_calendar"
YAML = """# comment kept
emae:
  name: EMAE
  calendar_url: old
  dates:
    - {date: "2026-12-21", period: "2026-10"}
    - {date: "2027-01-20", period: "2026-11"}

ipc:
  name: IPC
  dates:
    - {date: "2026-12-11", period: "2026-11"}
"""


@pytest.mark.parametrize("name,year,key,period,day", [
    ("calendario_1sem2027.pdf", 2027, "emae", "2026-11", "2027-01-21"),
    ("calendario_1sem2027.pdf", 2027, "pib", "2026-10", "2027-03-18"),
    ("calendario_1sem2027.pdf", 2027, "pobreza", "2026-07", "2027-03-31"),
    ("calendario_2sem2026.pdf", 2026, "ipc", "2026-11", "2026-12-15"),
    ("calendario_2sem2026.pdf", 2026, "pobreza", "2026-01", "2026-09-24"),
])
def test_reads_both_columns_of_the_calendar(name, year, key, period, day):
    y, found = C.parse(C.lines((FIX / name).read_bytes()))
    assert y == year and found[key][period] == day
    assert len(found) == len(C.KEYS)


def test_merge_moves_a_rescheduled_date_and_keeps_comments():
    text, changes = C.merge(YAML, {"emae": {"2026-11": "2027-01-21", "2026-12": "2027-02-23"}}, "new.pdf")
    assert text.startswith("# comment kept\nemae:")
    assert '- {date: "2027-01-21", period: "2026-11"}' in text and "2027-01-20" not in text
    assert text.index('"2026-11"') < text.index('"2026-12"') < text.index("\nipc:")
    assert "calendar_url: new.pdf" in text
    assert changes == ["emae 2026-11: 2027-01-20 → 2027-01-21", "emae 2026-12: 2027-02-23"]
    assert C.merge(text, {"emae": {"2026-12": "2027-02-23"}}, "new.pdf") == (text, [])
    later, changes = C.merge(text, {"emae": {"2026-12": "2027-02-23"}}, "next.pdf")   # no new dates, newer calendar
    assert changes == [] and "calendar_url: next.pdf" in later


def test_refresh_reads_published_calendars_and_skips_the_missing_one(tmp_path):
    p = tmp_path / "releases.yaml"
    p.write_text(YAML, encoding="utf-8")
    files = {C.URL.format(s=2, y=2026): (FIX / "calendario_2sem2026.pdf").read_bytes(),
             C.URL.format(s=1, y=2027): (FIX / "calendario_1sem2027.pdf").read_bytes()}
    assert C.refresh(p, date(2026, 12, 4), get=files.get) == []
    text = p.read_text(encoding="utf-8")
    assert '- {date: "2027-06-29", period: "2027-04"}' in text          # EMAE, from next semester
    assert "calendar_url: old" not in text and "calendario_1sem2027.pdf" in text
    assert C.refresh(p, date(2027, 2, 1), get=files.get) == []          # 2nd semester 2027 not out: fine
    warn = C.refresh(p, date(2027, 8, 1), get=files.get)                 # the current one missing: not fine
    assert len(warn) == 1 and "semester 2 of 2027 not found" in warn[0]
