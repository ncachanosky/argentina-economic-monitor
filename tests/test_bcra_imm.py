"""How banks meet the peso reserve requirement (pipeline/sources/bcra_imm.py)."""
from pathlib import Path

import pytest

from pipeline.sources import bcra_imm as B

FIX = Path(__file__).parent / "fixtures" / "bcra_imm"


def test_reads_the_current_layout_from_the_pdf():
    t = B.report_text((FIX / "informe-monetario-mensual-2026-10.pdf").read_bytes())
    out = B.parse_text(t)
    assert sorted(out) == ["2026-08", "2026-09", "2026-10"]
    assert out["2026-10"] == {"requirement": 31.2, "current_accounts": 10.7, "bonds": 34.3}


def test_reads_leliq_bote_and_other_bonds():
    out = B.parse_text((FIX / "2022-06.txt").read_text())
    assert out["2022-06"] == {"requirement": 21.5, "current_accounts": 7.6, "leliq": 29.7,
                              "bote": 3.7, "other_bonds": 5.4, "bonds": 9.1}
    assert B.parse_text((FIX / "2023-01.txt").read_text())["2022-11"]["leliq"] == 32.3


@pytest.mark.parametrize("name,why", [("2019-08.txt", "numbers"), ("2021-06.txt", "LELIQ and BOTE")])
def test_skips_tables_it_cannot_read_safely(name, why):
    with pytest.raises(B.TableError, match=why):
        B.parse_text((FIX / name).read_text())


def test_later_reports_replace_earlier_ones(tmp_path):
    have = {}
    B.merge(have, {"2026-09": {"requirement": 30.0, "current_accounts": 11.0, "bonds": 35.0}}, B.source_label("2026-09"), "2026-09")
    B.merge(have, {"2026-09": {"requirement": 30.7, "current_accounts": 10.9, "bonds": 35.1}}, B.source_label("2026-10"), "2026-10")
    assert B.merge(have, {"2026-09": {"requirement": 1.0, "current_accounts": 1.0, "bonds": 1.0}}, B.source_label("2026-08"), "2026-08") == []
    p = tmp_path / "rr.csv"
    B.save(have, p)
    back = B.load(p)
    assert back["2026-09"]["value"] == "30.7" and back["2026-09"]["report"] == "2026-10"


def test_refresh_falls_back_to_the_url_pattern(tmp_path):
    p = tmp_path / "rr.csv"
    B.save({}, p)
    B.merge(have := {}, {"2026-07": {"requirement": 30.0, "current_accounts": 11.1, "bonds": 34.1}}, B.source_label("2026-09"), "2026-09")
    B.save(have, p)
    pdf = (FIX / "informe-monetario-mensual-2026-10.pdf").read_bytes()
    files = {B.LIST_URL: b"<html>drawn by script</html>",
             "https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/informes/informe-monetario-mensual-2026-10.pdf": pdf}
    assert B.refresh(p, get=files.get) == []
    rows = B.load(p)
    assert sorted(rows) == ["2026-07", "2026-08", "2026-09", "2026-10"] and rows["2026-10"]["bonds"] == "34.3"
