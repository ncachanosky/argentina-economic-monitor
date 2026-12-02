from pathlib import Path

from pipeline.sources import auctions as A, finanzas as F

FX = Path(__file__).parent / "fixtures"


def _a(name):
    return A.parse((FX / name).read_text(encoding="utf-8"), name)


def test_parse_announcement_totals_and_rows():
    a = _a("auction_2026-11-26.html")
    assert a["date"] == "2026-11-26" and a["fx"] == 1608.6204
    assert a["offered_ve"] == 29159783 and a["awarded_ve"] == 26713608
    assert abs(sum(r["ve_ars"] for r in a["rows"]) - 26713608) < 5          # the rows add up to the total
    s16f7 = next(r for r in a["rows"] if r["code"] == "S16F7")
    assert s16f7["kind"] == "fixed" and s16f7["tem"] == 2.2 and s16f7["tirea"] == 29.84 and s16f7["maturity"] == "2027-02-16"
    assert {r["kind"] for r in a["rows"]} == {"fixed", "cer", "floating", "dual", "dlinked"}


def test_split_name_cell_and_separate_bonar_auction():
    a = _a("auction_2026-07-29.html")
    dual = next(r for r in a["rows"] if r["maturity"] == "2028-12-15")
    assert dual["tirea"] == 5.4 and dual["price"] == 915.0
    assert a["usd"]["awarded_ve"] == 309.0
    bonar = next(r for r in a["rows"] if r["kind"] == "usd")
    assert round(bonar["ve_ars"] / a["fx"]) == 309


def test_summary_and_preliminary_rows():
    s = F.auction_summary(_a("auction_2026-11-26.html"))
    assert s["accepted"] == 91.6 and s["days"] == 257 and s["over_1y"] == 27.2 and s["fixed_tirea"] == 31.47
    rows = F.prelim_placements(_a("auction_2026-11-26.html"))
    assert rows[0]["name"] == "S16F7 (LECAP/$/16-02-2027)" and rows[0]["prelim"]
    d12 = next(r for r in rows if r["name"].startswith("D12M7"))
    assert d12["currency"] == "USD" and round(d12["ve"]) == 313


def test_links_skip_conversions():
    html = '<a href="/noticias/resultado-de-la-licitacion-por-efectivo-x-18"></a><a href="/noticias/resultado-de-la-licitacion-para-la-conversion-de-la-lelink"></a>'
    assert A.links(html) == ["https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-por-efectivo-x-18"]


def test_tasa_cero_boncap_is_fixed_rate():
    assert F.classify("BONCAP/$/TASA CERO/17-10-2025", "Tasa efectiva mensual capitalizable 3,90%.", "", "") == "fixed"
    assert F.classify("BONCER/$/TASA CERO/31-03-2026", "Cero cupón", "", "") == "cer"


def test_inflation_breakeven_pairs():
    pl = [{"settle": "2026-01-16", "kind": "fixed", "name": "LECAP", "maturity": "2026-11-30", "tea": 35.21},
          {"settle": "2026-01-16", "kind": "cer", "name": "BONCER", "maturity": "2026-11-30", "real": 6.79},
          {"settle": "2026-01-16", "kind": "cer", "name": "short", "maturity": "2026-02-27", "real": 1.0},     # too short
          {"settle": "2026-01-16", "kind": "cer", "name": "bad", "maturity": "2026-10-30", "real": -38.8}]    # not a real yield
    bi = F.inflation_breakevens(pl)
    assert len(bi) == 1 and bi[0]["be"] == round((1.3521 / 1.0679 - 1) * 100, 2)
