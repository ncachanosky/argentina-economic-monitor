import io
import zipfile

import numpy as np
import pandas as pd

from pipeline.sources import poverty_nowcast as P

AE = {(1, 35): 1.0, (2, 31): 0.77, (1, 8): 0.68, (2, 6): 0.64}
RATIOS = {k: pd.DataFrame({1: [1.0], 40: [0.8]}, index=pd.PeriodIndex(["2020Q1"], freq="Q")) for k in ("cba", "cbt")}


def _zip():
    hog = ('"CODUSU";"NRO_HOGAR";"REGION";"ITF";"PONDIH"\n'
           '"A";1;1;1000;10\n"B";1;40;500;20\n')
    ind = ('"CODUSU";"NRO_HOGAR";"CH04";"CH06"\n'
           '"A";1;1;35\n"A";1;2;31\n"A";1;1;8\n"A";1;2;6\n"B";1;1;35\n')
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("dir/", "")
        z.writestr("dir/usu_hogar_T126.txt", hog)
        z.writestr("dir/usu_individual_T126.txt", ind)
    return b.getvalue()


def test_extract_households_and_adult_equivalents():
    h = P.extract(_zip(), AE).set_index("itf")
    assert h.loc[1000, "n"] == 4 and abs(h.loc[1000, "ae"] - 3.09) < 1e-9      # INDEC's reference household
    assert h.loc[500, "region"] == 40 and h.loc[500, "ae"] == 1.0


def test_rates_count_persons_with_regional_lines():
    h = pd.DataFrame({"region": [1, 40], "itf": [1000, 500], "pondih": [10, 20], "n": [4, 1], "ae": [3.09, 1.0]})
    q = pd.Period("2020Q1")
    # GBA line 3.09 x 400 = 1236 > 1000: poor (40 persons); NOA line 0.8 x 400 = 320 < 500: not poor (20)
    pov, ind = P.rates(h, cba=200, cbt=400, ratios=RATIOS, q=q)
    assert abs(pov - 40 / 60 * 100) < 1e-9
    assert ind == 0.0                                    # GBA food line 618 < 1000


def test_nowcast_windows_projection_and_flag():
    rng = np.random.default_rng(0)
    quarters = {}
    for i, q in enumerate(pd.period_range("2020Q1", "2021Q2", freq="Q")):
        itf = rng.lognormal(7, 0.6, 400) * 1.1 ** i     # incomes grow 10% a quarter
        quarters[q] = pd.DataFrame({"region": 1, "itf": itf.round(), "pondih": 1, "n": 2, "ae": 2.0})
    months = pd.date_range("2020-01-01", "2021-12-01", freq="MS")
    b = pd.DataFrame({"cba": 300 * 1.032 ** np.arange(len(months)), "cbt": 600 * 1.032 ** np.arange(len(months))}, index=months)
    wages = pd.Series(1.03 ** np.arange(len(months)), index=months)
    out = P.nowcast(quarters, b, RATIOS, wages)
    assert min(out["poverty"]) == "2020-01-01"           # first full window, dated at its first month
    assert max(out["poverty"]) == "2021-07-01"           # Jul-Dec 2021: two quarters projected past 2021Q2
    assert out["projected"]["2021-01-01"] == 0 and out["projected"]["2021-02-01"] == 1
    assert all(0 <= v <= 100 for v in out["poverty"].values())


def test_parse_baskets_reads_month_rows():
    x = pd.DataFrame([["Canasta", None, None, None], ["Mes", "CBA", "Engel", "CBT"],
                      [pd.Timestamp("2026-09-01"), 239058.22, 2.21, 528318.67], [pd.Timestamp("2026-10-01"), 246362.93, 2.22, 546925.7],
                      ["Fuente: INDEC", None, None, None]])
    buf = io.BytesIO()
    x.to_excel(buf, header=False, index=False)
    b = P.parse_baskets(buf.getvalue())
    assert list(b.index.strftime("%Y-%m")) == ["2026-09", "2026-10"] and b.loc["2026-10-01", "cbt"] == 546925.7


def test_refresh_downloads_a_reissued_quarter_again(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "EPH_DIR", tmp_path)
    monkeypatch.setattr(P, "MANIFEST", tmp_path / "manifest.json")
    monkeypatch.setattr(P, "adult_equivalents", lambda: AE)
    q = pd.Period("2026Q1")
    pd.DataFrame({"region": [1], "itf": [1], "pondih": [1], "n": [1], "ae": [1.0]}).to_csv(P._qpath(q), index=False)
    ident = {"v": "a|10"}
    got = []
    head = lambda url: ident["v"]
    get = lambda url: got.append(url) or _zip()
    assert P.refresh(head, get) == [] and not got                 # first sight: recorded, not downloaded
    assert P.refresh(head, get) == []                             # unchanged
    ident["v"] = "b|12"                                            # INDEC re-issued the file
    assert P.refresh(head, get) == ["2026Q1"] and len(got) == 1
    assert len(P.load_quarter(q)) == 2                            # the new file's households
