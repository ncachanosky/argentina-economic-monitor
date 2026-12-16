"""The IMF program page (pipeline/imf_program.py): files consistent, estimates still match the IMF."""
import csv

import pytest

from pipeline import imf_program as P, registry


def test_target_files_are_consistent():
    T = P.targets()
    assert set(T) == set(P.TARGETS)
    for t in T.values():
        dates = [d["date"] for d in t["dates"]]
        assert dates == sorted(dates)
        for d in t["dates"]:
            assert d["status"] in (None, "Met", "Not met")
            assert d["status"] is None or d["actual"] is not None or d["note"]   # a status needs an outcome, or a note on its source
            assert d["source"].startswith("IMF CR")
    nir = {d["date"]: d for d in T["nir"]["dates"]}
    assert nir["2025-12-31"]["actual"] == -12.1 and nir["2025-12-31"]["status"] == "Not met"
    assert nir["2026-06-30"]["first"] == 3.2 and nir["2026-06-30"]["second"] == -8.6
    assert len(P.benchmarks()) == 21
    pb = {d["date"]: d for d in T["primary_balance"]["dates"]}
    assert pb["2026-06-30"]["actual"] == 6287.1 and pb["2026-06-30"]["status"] == "Not met"
    assert pb["2027-06-30"]["third"] == 7691.5 and pb["2027-06-30"]["current"] == 7691.5   # third-review revision wins
    assert sum(p["sdr_m"] for p in P.purchases()) == 15267          # SDR 15.267 bn, 479% of quota


@pytest.fixture(scope="module")
def reg():
    return registry.load()


def test_reserve_estimate_reproduces_the_imf_outcomes(reg):
    est = P.nir_estimate(reg)
    for date, imf in (("2025-12-31", -12.1), ("2026-03-31", -10.5)):
        assert abs(est[est.index <= date].iloc[-1] - imf) < 0.3, date


def test_fiscal_estimate_reproduces_the_imf_outcomes():
    est = P.fiscal_estimate()
    at = lambda d: est[est.index <= d].iloc[-1]
    assert abs(at("2025-05-31") - 6900.1) < 1
    assert abs(at("2025-12-31") - 11769.2) < 1
    assert abs(at("2026-03-31") - 4426.8) < 250


def test_calendar_has_documents_with_links_and_dated_next_steps():
    cal = P.calendar()
    docs = [r for r in cal if r["kind"] == "document"]
    assert docs and all(r["url"].startswith("https://www.imf.org/") for r in docs)
    assert all(len(r["date"]) == 10 and r["label_es"] for r in cal)
