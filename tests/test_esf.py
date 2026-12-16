from pipeline.sources import esf

OCT25 = """9.) The ESF has an exchange stabilization agreement with Mexico for $9 billion. No drawings are outstanding under this agreement.
On October 18, 2025, Treasury, through the ESF, entered into an Exchange Stabilization Agreement (ESA) with the Banco Central de la República
Argentina (BCRA) for $20 billion. Pursuant to the ESA, in October 2025 the United States Treasury, acting through the ESF, and the BCRA
executed a swap transaction whereby the BCRA exchanged pesos for $2.5 billion.
10.) Foreign currency denominated assets are revalued daily.
In October 2025, Treasury, through the ESF, sold SDR 641 million to Argentina in exchange for $872 million.
Argentine Pesos:
Total Argentine Pesos $ 2,541,240,955.36"""
DEC25 = """9.) Treasury has an Exchange Stabilization Agreement (ESA) with Mexico through the ESF for $9 billion. No drawings are outstanding under this agreement. On October 18, 2025, Treasury, through the ESF,
entered into an ESA with the Banco Central de la República Argentina (BCRA) for $20.0 billion. Pursuant to that ESA, in October 2025, the Treasury and the BCRA executed a swap transaction
whereby the BCRA exchanged pesos for $2.5 billion. In December 2025, BCRA fully repaid the $2.5 billion and the swap transaction was closed. No drawings are outstanding under this agreement.
10.) Foreign currency"""
OCT26 = """9.) Treasury has Exchange Stabilization Agreements (ESAs) through the ESF with Mexico for $9 billion and with the Banco Central de la República Argentina (BCRA) for $20 billion. No drawings are
outstanding under either agreement.
10.) Foreign currency"""


def test_drawn_month():
    r = esf.parse_text(OCT25)
    assert r["ceiling_usd_bn"] == 20 and r["outstanding_usd_bn"] == 2.5
    assert r["pesos_held_usd_m"] == 2541.2 and (r["sdr_sold_m"], r["sdr_usd_m"]) == (641, 872)
    assert r["note"].startswith("The ESF has") and "Mexico" in r["note"]


def test_repaid_and_renewed():
    assert esf.parse_text(DEC25)["outstanding_usd_bn"] == 0.0     # the Mexico sentence does not count
    r = esf.parse_text(OCT26)
    assert r["ceiling_usd_bn"] == 20 and r["outstanding_usd_bn"] == 0.0 and r["pesos_held_usd_m"] is None


def test_links():
    html = ('<a href="/system/files/206/ESF-October-2026-FS_Trunc_Notes.pdf">ESF Monthly Financial Statement for October 2026</a>'
            '<a href="/system/files/206/x.pdf">ESF Monthly Financial Statement for October 2024&#8203;</a>'
            '<a href="/system/files/206/FY24-25-Audi-Report.pdf">ESF Annual Report for Fiscal Year 2025</a>')
    assert esf.statement_links(html) == [("2026-10", "https://home.treasury.gov/system/files/206/ESF-October-2026-FS_Trunc_Notes.pdf"),
                                         ("2024-10", "https://home.treasury.gov/system/files/206/x.pdf")]


def test_links_unquoted():
    html = '<li><a href=/system/files/206/ESF-October-2026-FS_Trunc_Notes.pdf>ESF Monthly Financial Statement for October 2026</a>'
    assert esf.statement_links(html) == [("2026-10", "https://home.treasury.gov/system/files/206/ESF-October-2026-FS_Trunc_Notes.pdf")]


def test_refresh_flags_a_drawing(tmp_path):
    page = '<a href="/a.pdf">ESF Monthly Financial Statement for November 2026</a>'
    calls = {"https://home.treasury.gov/a.pdf": b"%PDF fake"}
    orig = esf.pdf_text
    esf.pdf_text = lambda pdf: OCT25
    try:
        w = esf.refresh(tmp_path / "s.csv", get=lambda u: calls.get(u, page.encode()))
    finally:
        esf.pdf_text = orig
    assert any("outstanding" in x for x in w)
    assert esf.load(tmp_path / "s.csv")["2026-11"]["outstanding_usd_bn"] == "2.5"


def test_saved_statements():
    rows = esf.load()
    assert rows["2025-10"]["outstanding_usd_bn"] == "2.5" and rows["2025-12"]["outstanding_usd_bn"] == "0.0"
    assert all(r["ceiling_usd_bn"] == "20.0" for k, r in rows.items() if k >= "2025-10")
