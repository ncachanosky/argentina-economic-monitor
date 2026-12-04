"""Warnings that outlive a run (pipeline/notices.py) and their place in the alert issue."""
from datetime import datetime, timedelta, timezone

from pipeline import alerts, notices

T0 = datetime(2026, 12, 1, 10, 30, tzinfo=timezone.utc)


def test_first_seen_is_kept_and_cleared_warnings_drop_out(tmp_path):
    p = tmp_path / "warnings.json"
    notices.save("build", p, T0, {"net_reserves:repo_line": "moved by USD 1,600m"})
    notices.save("update", p, T0, {"emae:release": "no upcoming release"})
    later = T0 + timedelta(hours=10)
    out = notices.save("build", p, later, {"net_reserves:repo_line": "moved by USD 1,650m"})
    assert out["build:net_reserves:repo_line"]["first_seen"] == T0.isoformat(timespec="minutes")
    assert out["build:net_reserves:repo_line"]["msg"].endswith("1,650m")
    out = notices.save("update", p, later, {})            # the calendar was updated
    assert set(out) == {"build:net_reserves:repo_line"}
    assert notices.load(p) == out


def test_unchanged_warnings_leave_the_file_alone(tmp_path):
    p = tmp_path / "warnings.json"
    notices.save("build", p, T0, {"a": "x"})
    mtime = p.stat().st_mtime_ns
    notices.save("build", p, T0 + timedelta(hours=10), {"a": "x"})
    assert p.stat().st_mtime_ns == mtime


def test_alert_lists_warnings_only_after_two_days():
    w = {"build:net_reserves:repo_line": {"scope": "build", "msg": "repo line moved", "first_seen": T0.isoformat()}}
    ids, _ = alerts.report({}, T0 + timedelta(hours=30), warnings=w)
    assert ids == []
    ids, body = alerts.report({}, T0 + timedelta(hours=50), warnings=w)
    assert ids == ["build:net_reserves:repo_line"]
    assert "`net_reserves:repo_line`" in body and "repo line moved" in body
    assert alerts.report({}, T0 + timedelta(hours=50), warnings={})[0] == []
