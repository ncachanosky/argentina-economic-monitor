"""Population for per-capita measures: INDEC's 2022-census series, spliced to Maddison growth."""
import pandas as pd
import pytest

from pipeline import population


def test_indec_levels_from_2022_and_no_break_at_the_splice():
    a = population.annual()
    assert a[2026] == 46466688                      # INDEC, 1 July 2026
    m = pd.read_csv(population.MADDISON_FILE)
    m = m[m["iso3"] == "ARG"].set_index("year")["pop"]
    assert a[2021] / a[2022] == pytest.approx(m[2021] / m[2022])   # growth before 2022 is Maddison's
    assert a.index.min() <= 1993


def test_quarters_are_interpolated_between_mid_years():
    a = population.annual()
    q = population.quarterly(pd.DatetimeIndex(["2026-07-01"]))
    assert a[2026] < q.iloc[0] < a[2027]          # mid-August, after 1 July
    assert population.at(2026.5) == pytest.approx(a[2026])
