"""Every monthly chart declares when its numbers are measured, which decides who gets the month of a
presidential handover (site/js/app.js handoverOf; pipeline/summary.py handover_of)."""
from pipeline import registry, summary

KINDS = ("variants", "contributions", "panel")


def test_every_monthly_chart_declares_its_timing():
    reg = registry.load()
    missing = [i.id for i in reg.indicators if i.topic and i.frequency == "M" and i.kind in KINDS and not (i.display or {}).get("timing")]
    assert not missing, f"add `timing: flow|average|stock|survey|survey_end` to: {missing}"


def test_timing_values_are_known():
    reg = registry.load()
    bad = [(i.id, (i.display or {}).get("timing")) for i in reg.indicators if (i.display or {}).get("timing") and (i.display or {})["timing"] not in summary.TIMINGS]
    assert not bad, bad


def test_survey_charts_name_their_handover_months_or_say_end_of_month():
    reg = registry.load()
    loose = [i.id for i in reg.indicators if (i.display or {}).get("timing") == "survey" and not (i.display or {}).get("handover_incoming")]
    assert not loose, f"a mid-month survey must list the handover months fielded after the inauguration (handover_incoming): {loose}"


def test_handover_from_timing():
    assert summary.handover_of({"timing": "stock"}) == "all"
    assert summary.handover_of({"timing": "flow"}) is None
    assert summary.handover_of({"timing": "survey", "handover_incoming": ["2023-12"]}) == ["2023-12"]
