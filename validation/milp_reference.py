"""Optional second optimization method: a two-pass binary MILP using SciPy/HiGHS."""

import argparse
from collections import defaultdict
import json
from pathlib import Path

try:
    from .reference import options, verify_schedule
except ImportError:  # Direct invocation from validation/.
    from reference import options, verify_schedule


def solve_milp(scenario):
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import coo_matrix, csr_matrix, vstack

    by_meeting = options(scenario)
    if not by_meeting:
        return {"status": "optimal", "objective": {"moved": 0, "preference": 0}, "placements": []}
    if any(not domain for domain in by_meeting.values()):
        return {"status": "infeasible", "objective": None, "placements": None}
    columns = [placement for domain in by_meeting.values() for placement in domain]
    resources = defaultdict(list)
    meeting_columns = {key: [] for key in by_meeting}
    for index, placement in enumerate(columns):
        meeting_columns[placement.meeting].append(index)
        for cell in placement.occupied:
            resources[cell].append(index)
    rows, cols, lb, ub = [], [], [], []
    def constraint(entries, lower, upper):
        rows.extend([len(lb)] * len(entries))
        cols.extend(entries)
        lb.append(lower)
        ub.append(upper)
    for entries in meeting_columns.values():
        constraint(entries, 1, 1)
    for key in sorted(resources):
        constraint(resources[key], 0, 1)
    matrix = coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(len(lb), len(columns))).tocsr()
    moves = np.array([int(p.moved) for p in columns], dtype=float)
    costs = np.array([p.preference for p in columns], dtype=float)
    common = {"integrality": np.ones(len(columns), dtype=int), "bounds": Bounds(0, 1),
              "options": {"mip_rel_gap": 0.0}}
    first = milp(moves, constraints=LinearConstraint(matrix, lb, ub), **common)
    if first.status == 2:
        return {"status": "infeasible", "objective": None, "placements": None}
    if first.status != 0:
        raise RuntimeError(f"Move minimum not proven: {first.message}")
    optimum = round(first.fun)
    matrix = vstack([matrix, csr_matrix(moves.reshape(1, -1))], format="csr")
    second = milp(costs, constraints=LinearConstraint(matrix, lb + [optimum], ub + [optimum]), **common)
    if second.status != 0:
        raise RuntimeError(f"Preference minimum not proven: {second.message}")
    chosen = [p.as_dict() for p, indicator in zip(columns, second.x) if indicator > 0.5]
    score = verify_schedule(scenario, chosen)
    if score != {"moved": optimum, "preference": round(second.fun)}:
        raise AssertionError("The returned integer schedule does not realize the MILP optimum.")
    return {"status": "optimal", "objective": score, "placements": chosen}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenarios", type=Path, nargs="+")
    args = parser.parse_args()
    for path in args.scenarios:
        report = solve_milp(json.loads(path.read_text(encoding="utf-8-sig")))
        print(json.dumps({"file": path.name, **report}, ensure_ascii=True))
