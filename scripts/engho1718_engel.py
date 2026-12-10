"""Reference-population spending shares from the ENGHo 2017/18 (data/manual/engho1718_reference_shares.csv).

Usage: python scripts/engho1718_engel.py DIR
  DIR holds INDEC's microdata, unzipped: engho2018_hogares.txt and engho2018_gastos.txt
  (https://www.indec.gob.ar/ftp/cuadros/menusuperior/engho/engho2018_hogares.zip and _gastos.zip).

INDEC's method (Metodologia INDEC 22, 2016): the reference population is the urban households
between percentiles 29 and 48 of income net of rent (2004/05 survey); the Engel coefficient is
their food spending over their total spending, by region, within the national reference group.
Here: income per person net of rent paid (COICOP 04.1), deflated to May 2018 by the national CPI
of each survey quarter; food as the 2004/05 survey's "Alimentos y bebidas": food and non-alcoholic
drinks (01), alcoholic drinks (02.1) and meals out (11.1). Ratio of weighted sums (PONDERA).
Results (inverse Engel coefficient): national 3.01; GBA 3.02, Pampeana 3.07, NOA 2.63, NEA 2.80,
Cuyo 3.17, Patagonia 3.48. Food alone (01) would give 3.73 nationally.
"""
import csv
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import store  # noqa: E402

REG = {1: "GBA", 2: "Pampeana", 3: "NOA", 4: "NEA", 5: "Cuyo", 6: "Patagonia"}
OUT = Path(__file__).resolve().parents[1] / "data" / "manual" / "engho1718_reference_shares.csv"


def wq(x, w, p):
    o = np.argsort(x)
    c = np.cumsum(w[o]) / w.sum()
    return np.interp(p, c, x[o])


def main(d: Path):
    h = pd.read_csv(d / "engho2018_hogares.txt", sep="|", encoding="latin-1", low_memory=False).set_index("id")
    g = pd.read_csv(d / "engho2018_gastos.txt", sep="|", encoding="latin-1", usecols=["id", "articulo", "monto"])
    item = lambda pref: g[g.articulo.str.startswith(pref)].groupby("id").monto.sum().reindex(h.index).fillna(0)
    h = h.assign(alcohol=item("A021"), meals_out=item("A111"), rent=item("A041"))
    cpi = store.as_of("148.3_INIVELNAL_DICI_M_26").dropna()
    q = cpi.groupby([cpi.index.year, (cpi.index.month - 1) // 3 + 1]).mean()
    defl = pd.Series([cpi["2018-05-01"] / q[(a, t)] for a, t in zip(h.anio, h.trimestre)], index=h.index)
    inc = (h.ingtoth - h.rent) / h.cantmiem * defl
    lo, hi = wq(inc.values, h.pondera.values.astype(float), [0.29, 0.48])
    r = h[(inc >= lo) & (inc < hi)]
    comp = pd.DataFrame({"01": r.gc_01, "02a": r.alcohol, "11a": r.meals_out,
                         "02b": r.gc_02 - r.alcohol, "11b": r.gc_11 - r.meals_out,
                         **{f"{i:02d}": r[f"gc_{i:02d}"] for i in (3, 4, 5, 6, 7, 8, 9, 10, 12)}})
    rows = []
    for k, name in [(0, "National")] + list(REG.items()):
        m = r if k == 0 else r[r.region == k]
        c = comp.loc[m.index].mul(m.pondera, axis=0).sum()
        for comp_name, v in (c / c.sum()).items():
            rows.append((name, comp_name, f"{v:.5f}"))
    header = OUT.read_text(encoding="utf-8").split("region,component,share")[0] if OUT.exists() else ""
    with OUT.open("w", encoding="utf-8", newline="") as fh:
        fh.write(header)
        w = csv.writer(fh)
        w.writerow(["region", "component", "share"])
        w.writerows(rows)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
