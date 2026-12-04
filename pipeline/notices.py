"""Warnings that outlive a run: data/warnings.json.

The update and the build print GitHub `::warning` lines for things a person must fix by
hand (a release calendar that has run out, a BCRA balance-sheet line the repo file does
not explain). Printed warnings only live in the run's log, so each one is also recorded
here with the time it was first seen. A warning that stops appearing is dropped, so the
file lists what is wrong now. pipeline/alerts.py puts the ones older than a couple of days
into the data-alert issue, and the issue closes once they clear.

Each run owns a scope ("update", "build"): saving replaces that scope's entries and keeps
the others. Only the first-seen time is stored, so the file changes (and is committed)
only when the warnings do.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

PATH = Path(__file__).resolve().parent.parent / "data" / "warnings.json"
_seen: dict[str, str] = {}


def warn(key: str, msg: str, title: str | None = None) -> None:
    """Print a GitHub warning and remember it for save()."""
    print(f"::warning title={title or key}::{msg}")
    _seen[key] = msg


def load(path: Path = PATH) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save(scope: str, path: Path = PATH, now: datetime | None = None, seen: dict[str, str] | None = None) -> dict:
    """Replace `scope`'s entries with this run's warnings, keeping first-seen times."""
    seen = _seen if seen is None else seen
    now = (now or datetime.now(timezone.utc)).isoformat(timespec="minutes")
    old = load(path)
    new = {k: v for k, v in old.items() if v.get("scope") != scope}
    for key, msg in seen.items():
        prev = old.get(f"{scope}:{key}", {})
        new[f"{scope}:{key}"] = {"scope": scope, "msg": msg, "first_seen": prev.get("first_seen") or now}
    if new != old:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(new, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
    if seen is _seen:
        _seen.clear()
    return new
