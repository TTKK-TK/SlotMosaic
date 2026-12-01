from itertools import permutations, product
import json
from pathlib import Path
import random
import shutil
import subprocess
import unittest

from make_examples import fixtures
from reference import options, solve_reference, verify_schedule

ROOT = Path(__file__).resolve().parents[1]
GOLD = {"campus": (0, 3), "disruption": (3, 12), "impossible": None}


def baseline(scenario):
    return [{"meeting": m["id"], **m["baseline"]} for m in scenario["meetings"]]


def small_cases():
    rng = random.Random(20261202)
    for index in range(24):
        s = {"version": 1, "name": f"Small {index}", "days": ["A"],
             "periods": [{"start": "09:00", "end": "09:30"}, {"start": "09:35", "end": "10:05"},
                         {"start": "10:10", "end": "10:40"}], "rooms": [], "meetings": []}
        for key in ("r", "s"):
            blocked = [{"day": 0, "period": rng.randrange(3)}] if rng.random() < 0.35 else []
            s["rooms"].append({"id": key, "name": key, "capacity": 8 if key == "r" else 12,
                               "tags": ["lab"] if key == "r" else [], "blocked": blocked})
        for i in range(3):
            duration = rng.choice([1, 1, 2])
            starts = list(range(4 - duration))
            selected = sorted(rng.sample(starts, rng.randint(1, len(starts))))
            m = {"id": f"m{i}", "name": f"M{i}", "duration": duration, "size": rng.choice([6, 10]),
                 "teachers": [rng.choice(["t", "u"])], "groups": [rng.choice(["g", "h"])],
                 "requires": ["lab"] if rng.random() < .25 else [],
                 "slots": [{"day": 0, "start": p, "cost": rng.randrange(4)} for p in selected],
                 "preferredRooms": ["s"], "roomPenalty": rng.randrange(3)}
            if rng.random() < .65:
                m["baseline"] = {"day": 0, "start": rng.choice(starts), "room": rng.choice(["r", "s"])}
            s["meetings"].append(m)
        yield s
        if index % 2 == 0:
            # A distinct period is always available for each meeting in room s.
            feasible = {**s, "name": f"Feasible {index}",
                        "rooms": [s["rooms"][0], {**s["rooms"][1], "tags": ["lab"], "blocked": []}],
                        "meetings": []}
            for i, m in enumerate(s["meetings"]):
                by_start = {slot["start"]: slot for slot in m["slots"]}
                by_start.setdefault(i, {"day": 0, "start": i, "cost": 2})
                feasible["meetings"].append({**m, "duration": 1, "slots": list(by_start.values())})
            yield feasible


class ReferenceTests(unittest.TestCase):
    def test_fixture_regeneration_and_optima(self):
        for key, s in fixtures().items():
            self.assertEqual(json.loads((ROOT / "examples" / (key + ".json")).read_text(encoding="utf-8")), s)
            r = solve_reference(s)
            score = GOLD[key]
            if score is None:
                self.assertEqual(r["status"], "infeasible")
            else:
                self.assertEqual(r["status"], "optimal")
                self.assertEqual(r["objective"], {"moved": score[0], "preference": score[1]})
                self.assertEqual(verify_schedule(s, r["placements"]), r["objective"])

    def test_single_period_closure_and_cheaper_four_move_witness(self):
        normal, closed = fixtures()["campus"], fixtures()["disruption"]
        self.assertEqual(normal["meetings"], closed["meetings"])
        self.assertEqual(normal["rooms"][1:], closed["rooms"][1:])
        self.assertEqual(closed["rooms"][0]["blocked"], [{"day": 0, "period": 1}])
        assignments = baseline(normal)
        self.assertEqual(verify_schedule(normal, assignments), {"moved": 0, "preference": 3})
        with self.assertRaisesRegex(ValueError, "Closed room for darkbox"):
            verify_schedule(closed, assignments)
        alternate = {"darkbox": (0, 2), "pinhole": (1, 0), "lenses": (2, 0), "sundial": (2, 1)}
        for placement in assignments:
            if placement["meeting"] in alternate:
                placement["day"], placement["start"] = alternate[placement["meeting"]]
        self.assertEqual(verify_schedule(closed, assignments), {"moved": 4, "preference": 9})

    def test_impossible_group_is_irreducible(self):
        s = fixtures()["impossible"]
        for i in range(3):
            subset = {**s, "meetings": s["meetings"][:i] + s["meetings"][i + 1:]}
            result = solve_reference(subset)
            self.assertEqual(result["status"], "optimal")
            self.assertEqual(verify_schedule(subset, result["placements"]), {"moved": 0, "preference": 0})
        for order in permutations(s["meetings"]):
            self.assertEqual(solve_reference({**s, "meetings": order})["status"], "infeasible")

    def test_partial_search_does_not_grant_an_optimality_proof(self):
        self.assertEqual(solve_reference(fixtures()["campus"], node_limit=1)["status"], "unknown")

    def test_auditor_rejects_conflicting_or_misreported_placements(self):
        s = fixtures()["impossible"]
        rows = [{"meeting": m["id"], "day": 0, "start": 0, "room": room}
                for m, room in zip(s["meetings"][:2], ["east", "west"])]
        with self.assertRaisesRegex(ValueError, "group conflict"):
            verify_schedule({**s, "meetings": s["meetings"][:2]}, rows)
        normal = fixtures()["campus"]
        data = baseline(normal)
        data[0]["moved"] = True
        with self.assertRaisesRegex(ValueError, "Incorrect contribution"):
            verify_schedule(normal, data)
        with self.assertRaisesRegex(ValueError, "omits meetings"):
            verify_schedule(normal, [])

    def test_unpruned_cartesian_product_agrees_on_small_inputs(self):
        for s in small_cases():
            candidates = options(s)
            best = None
            for assignment in product(*candidates.values()):
                try:
                    score = verify_schedule(s, [p.as_dict() for p in assignment])
                except ValueError:
                    continue
                pair = score["moved"], score["preference"]
                best = pair if best is None else min(best, pair)
            result = solve_reference(s)
            self.assertEqual(result["status"], "infeasible" if best is None else "optimal")
            if best is not None:
                self.assertEqual(result["objective"], {"moved": best[0], "preference": best[1]})

    @unittest.skipUnless(shutil.which("node"), "Node is needed for the independent WASM cross-check")
    def test_wasm_outputs_meet_original_constraints_and_match_exact_optima(self):
        cases = [*fixtures().values(), *small_cases()]
        runner = """
import { readFile } from 'node:fs/promises';
import { createSolver } from './web/solve.mjs';
const engine = await createSolver(await readFile('web/solver.wasm'));
const chunks = [];
for await (const data of process.stdin) chunks.push(data);
const cases = JSON.parse(Buffer.concat(chunks));
console.log(JSON.stringify({ results: cases.map(s => engine.solve(s)), core: engine.conflictCore(cases[2]) }));
"""
        process = subprocess.run(["node", "--input-type=module", "-e", runner], cwd=ROOT,
                                 input=json.dumps(cases).encode(), capture_output=True, check=True)
        result = json.loads(process.stdout)
        for s, actual in zip(cases, result["results"]):
            expected = solve_reference(s)
            self.assertEqual(actual["status"], expected["status"])
            self.assertEqual(actual["objective"], expected["objective"])
            if actual["placements"] is not None:
                self.assertEqual(verify_schedule(s, actual["placements"]), expected["objective"])
                self.assertEqual(actual["lowerBound"], expected["objective"])
        self.assertTrue(result["core"]["irreducible"])
        self.assertEqual(set(result["core"]["meetings"]), {"map", "fold", "log"})


if __name__ == "__main__":
    unittest.main()
