import pandas as pd

from pipeline import revisions as rv


def _q(values, start="2023-01-01"):
    return pd.Series(values, index=pd.date_range(start, periods=len(values), freq="QS"), dtype=float)


def test_real_time_signals_and_scaling(monkeypatch):
    # v1 shows two falling quarters (Q2, Q3 2023); v2 revises Q3 up (signal does not survive);
    # v3 adds a quarter and shows Q3-Q4 falling (signal from the latest release: untested).
    H = [("2023-12-01", _q([100, 99, 98])),
         ("2024-03-01", _q([100, 99, 99.5, 99.6])),
         ("2024-06-01", _q([100, 99, 99.5, 99.0, 98.0]))]
    monkeypatch.setattr(rv, "history", lambda sid: H)
    dates = [d.strftime("%Y-%m-%d") for d in _q([0] * 5).index]
    shown = [x / 10 for x in H[-1][1].values]          # the card shows the series at a tenth
    p = rv.payload("x", dates, "Q", shown)
    assert p["n_versions"] == 3 and p["first_version"] == "2023-12-01"
    assert p["versions"][0]["values"][:3] == [10.0, 9.9, 9.8] and p["versions"][0]["values"][3] is None
    sig = {s["quarters"][1]: s for s in p["signals"]}
    assert sig["2023-07-01"]["survived"] is False and sig["2023-07-01"]["first_in"] == "2023-12-01"
    assert sig["2024-01-01"]["survived"] is None          # only the latest release shows it


def test_reconstructed_versions_load():
    H = rv.history(rv.GDP_SA)
    assert len(H) >= 30 and H[0][0] < H[-1][0]
    E = rv.load_hist(rv.EMAE_SA)
    assert len(E) >= 100 and all(s.index.is_monotonic_increasing for _, s in E[:5])


def test_ipc_diffusion_measures():
    from pipeline.sources import ipc_diffusion as dif
    assert dif.leaves(["0", "01", "01.1", "01.1.1", "01.1.2", "02", "03", "03.1"]) == ["01.1.1", "01.1.2", "02", "03.1"]
    dates = pd.date_range("2020-01-01", periods=14, freq="MS")
    rows = []
    for k in range(60):                       # 60 items: half at 1% a month, then the last month 3%
        code, lvl = f"{k // 10:02d}.{k % 10}", 100.0
        for i, d in enumerate(dates):
            rows.append({"Codigo": code, "Region": "GBA", "date": d, "value": lvl})
            lvl *= 1.03 if (i == 12 and k < 30) else 1.01
    out = dif.measures(pd.DataFrame(rows))
    last = out.iloc[-1]
    assert last["ipcdif:accel"] == 50.0 and last["ipcdif:above2"] == 50.0 and last["ipcdif:rising"] == 100.0
