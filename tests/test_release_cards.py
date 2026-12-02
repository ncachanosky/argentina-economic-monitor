import json

import pandas as pd

from pipeline import release_cards as R


def test_number_and_date_formats():
    assert R.num(1234.567, 1, "en") == "1,234.6" and R.num(1234.567, 1, "es") == "1.234,6"
    assert R.num(-0.6, 1, "es", True) == "−0,6" and R.num(2.0, 1, "en", True) == "+2.0"
    assert R.month(pd.Timestamp("2026-10-01"), "es") == "octubre de 2026"
    assert R.quarter(pd.Timestamp("2026-04-01"), "en") == "Q2 2026"


def test_cpi_card_from_payload(tmp_path):
    d = tmp_path / "data"
    d.mkdir()
    dates = [x.strftime("%Y-%m-%d") for x in pd.date_range("2024-01-01", periods=24, freq="MS")]
    lv = [100 * 1.02 ** k for k in range(24)]
    json.dump({"dates": dates, "variants": {"headline": {"values": lv, "label": "Headline"}, "core": {"values": lv, "label": "Core"}}}, (d / "cpi.json").open("w"))
    json.dump({"dates": dates, "variants": {"headline": {"values": [0.1] * 24}}}, (d / "cpi_surprise.json").open("w"))
    c = R.cpi(tmp_path, "en")
    assert c["headline"] == "2.0%" and c["facts"][0][0] == "26.8%" and c["facts"][2][0] == "1.9%"
    assert "against 1.9% expected" in c["post"]


def test_last_complete_quarter_and_label():
    from pipeline import quarter_card as Q
    q = Q.last_complete_quarter(pd.Timestamp("2026-12-02"))
    assert str(q) == "2026Q3" and Q.q_label(q, "en") == "Q3 2026 (Jul–Sep)"
    assert Q.last_complete_quarter(pd.Timestamp("2027-01-05")) == pd.Period("2026Q4")


def test_quarter_card_freezes_once(tmp_path, monkeypatch):
    from pipeline import quarter_card as Q
    assert Q.freeze_date(pd.Period("2026Q4")) == pd.Timestamp("2027-02-25")
    calls = []

    def fake(out, d, q, site, as_of, provisional):
        calls.append((str(q), provisional))
        name = f"quarter-{q.year}q{q.quarter}-en-square.png"
        (d / name).write_bytes(b"png")
        return [{"quarter": f"{q.year}Q{q.quarter}", "lang": "en", "files": {"square": name, "portrait": name}, "post": "",
                 "as_of": as_of.date().isoformat(), "provisional": provisional}]

    monkeypatch.setattr(Q, "_render", fake)
    out, arc = tmp_path / "site", tmp_path / "archive"
    # Before the freeze date: provisional, nothing archived.
    m = Q.build(out, "s/", archive=arc, today=pd.Timestamp("2026-11-24"))
    assert m[0]["provisional"] and not (arc / "index.json").exists()
    # On or after it: drawn once more into the archive.
    m = Q.build(out, "s/", archive=arc, today=pd.Timestamp("2026-11-25"))
    assert not m[0]["provisional"] and (arc / "quarter-2026q3-en-square.png").exists()
    # Later builds serve the frozen image without drawing it again, and list it once the next quarter is current.
    n = len(calls)
    m = Q.build(out, "s/", archive=arc, today=pd.Timestamp("2026-12-02"))
    assert len(calls) == n and m[0]["as_of"] == "2026-11-25"
    m = Q.build(out, "s/", archive=arc, today=pd.Timestamp("2027-01-05"))
    assert [(x["quarter"], x["provisional"]) for x in m] == [("2026Q4", True), ("2026Q3", False)]
    assert (out / "social/quarter/quarter-2026q3-en-square.png").exists()
    assert "Past quarters" in Q.about_html(m, "en", "../")
