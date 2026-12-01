"""Recompute the entire original-campus single-closure atlas using independent enumeration."""
import copy
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "validation"))
from reference import solve_reference, verify_schedule


def main():
    path = ROOT / "examples" / "campus.json"
    source = json.loads(path.read_text(encoding="utf-8"))
    proc = subprocess.run(["node", "tools/resilience.mjs", str(path)], cwd=ROOT,
                          check=True, encoding="utf-8", capture_output=True)
    report = json.loads(proc.stdout)
    original = solve_reference(source)
    assert report["original"]["objective"] == original["objective"]
    assert len(report["cells"]) == len(source["rooms"]) * len(source["days"]) * len(source["periods"])
    seen = set()
    solved = 0
    for row in report["cells"]:
        key = row["room"], row["day"], row["period"]
        assert key not in seen
        seen.add(key)
        case = copy.deepcopy(source)
        room = next(r for r in case["rooms"] if r["id"] == row["room"])
        closed = {"day": row["day"], "period": row["period"]}
        if closed in room.get("blocked", []):
            assert row["status"] == "blocked" and row["placements"] is None
            continue
        room.setdefault("blocked", []).append(closed)
        expected = solve_reference(case)
        assert row["status"] == expected["status"], key
        assert row["objective"] == expected["objective"], key
        if row["placements"] is not None:
            assert verify_schedule(case, row["placements"]) == expected["objective"], key
        solved += 1
    assert solved == report["attemptedClosures"] == 59
    print(f"Independent Python enumeration agrees on all {solved} added closures and the original plan.")


if __name__ == "__main__":
    main()
