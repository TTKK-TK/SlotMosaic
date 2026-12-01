"""Independent finite scheduling reference. Python 3.10+, standard library only."""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path


@dataclass(frozen=True)
class Option:
    meeting: str
    room: str
    day: int
    start: int
    duration: int
    moved: bool
    preference: int
    occupied: frozenset

    def as_dict(self):
        return {"meeting": self.meeting, "room": self.room, "day": self.day, "start": self.start,
                "duration": self.duration, "moved": self.moved, "preference": self.preference}


def options(scenario):
    """Build one admissible choice for each meeting × offered slot × suitable room."""
    by_meeting = {}
    for m in scenario["meetings"]:
        choices = []
        for slot in m["slots"]:
            day, start = slot["day"], slot["start"]
            end = start + m["duration"]
            if not (0 <= day < len(scenario["days"]) and 0 <= start < end <= len(scenario["periods"])):
                continue
            for r in scenario["rooms"]:
                if r["capacity"] < m["size"] or not set(m["requires"]).issubset(r["tags"]):
                    continue
                if any(b["day"] == day and start <= b["period"] < end for b in r.get("blocked", [])):
                    continue
                room = r["id"]
                baseline = m.get("baseline")
                moved = baseline is not None and baseline != {"day": day, "start": start, "room": room}
                preferred = m.get("preferredRooms", [])
                cost = slot["cost"] + (m.get("roomPenalty", 0) if preferred and room not in preferred else 0)
                entities = [("room", room), *(("teacher", t) for t in m["teachers"]),
                            *(("group", g) for g in m["groups"])]
                cells = frozenset((kind, key, day, p) for kind, key in entities for p in range(start, end))
                choices.append(Option(m["id"], room, day, start, m["duration"], moved, cost, cells))
        by_meeting[m["id"]] = sorted(choices, key=lambda x: (x.moved, x.preference, x.day, x.start, x.room))
    return by_meeting


def verify_schedule(scenario, placements):
    """Recalculate all hard constraints and both objective terms from a schedule."""
    meetings = {m["id"]: m for m in scenario["meetings"]}
    rooms = {r["id"]: r for r in scenario["rooms"]}
    seen = set()
    reservations = {}
    moved, cost = 0, 0
    for p in placements:
        key = p["meeting"]
        if key not in meetings or key in seen:
            raise ValueError(f"Missing, unknown or repeated meeting: {key}")
        seen.add(key)
        m = meetings[key]
        day, start = p["day"], p["start"]
        room = rooms.get(p["room"])
        if room is None or m["size"] > room["capacity"] or any(t not in room["tags"] for t in m["requires"]):
            raise ValueError(f"Unsuitable room for {key}")
        offered = [s for s in m["slots"] if (s["day"], s["start"]) == (day, start)]
        if len(offered) != 1 or not 0 <= day < len(scenario["days"]) or start < 0 or start + m["duration"] > len(scenario["periods"]):
            raise ValueError(f"Invalid time for {key}")
        if p.get("duration", m["duration"]) != m["duration"]:
            raise ValueError(f"Incorrect reported duration for {key}")
        for period in range(start, start + m["duration"]):
            if {"day": day, "period": period} in room.get("blocked", []):
                raise ValueError(f"Closed room for {key}")
            for kind, identifiers in (("room", [p["room"]]), ("group", m["groups"]), ("teacher", m["teachers"])):
                for entity in set(identifiers):
                    cell = (day, period, kind, entity)
                    if cell in reservations:
                        raise ValueError(f"{kind} conflict between {reservations[cell]} and {key}")
                    reservations[cell] = key
        point = {"day": day, "start": start, "room": p["room"]}
        changed = "baseline" in m and m["baseline"] != point
        extra = 0 if not m.get("preferredRooms") or p["room"] in m["preferredRooms"] else m.get("roomPenalty", 0)
        score = offered[0]["cost"] + extra
        if ("moved" in p and changed != p["moved"]) or ("preference" in p and score != p["preference"]):
            raise ValueError(f"Incorrect contribution for {key}")
        moved += int(changed)
        cost += score
    if seen != set(meetings):
        raise ValueError("Schedule omits meetings")
    return {"moved": moved, "preference": cost}


def solve_reference(scenario, node_limit=1_000_000):
    """Branch and bound over finite domains with lexicographically admissible bounds."""
    domains = options(scenario)
    meeting_order = sorted(domains, key=lambda name: (len(domains[name]), name))
    current = []
    best = best_rows = None
    nodes = 0
    stopped = False

    def visit(index, occupied, moved, preference):
        nonlocal nodes, best, best_rows, stopped
        if nodes >= node_limit:
            stopped = True
            return
        nodes += 1
        if index == len(meeting_order):
            result = (moved, preference)
            if best is None or result < best:
                best, best_rows = result, tuple(current)
            return
        next_choices = None
        lower_moved, lower_cost = moved, preference
        for key in meeting_order[index:]:
            possible = [p for p in domains[key] if occupied.isdisjoint(p.occupied)]
            if not possible:
                return
            # Relax conflicts among the remaining meetings. Each independently takes
            # its smallest pair, so their summed pair is a lower bound in lex order.
            lower_moved += int(possible[0].moved)
            lower_cost += possible[0].preference
            if next_choices is None:
                next_choices = possible
        if best is not None and (lower_moved, lower_cost) >= best:
            return
        for candidate in next_choices:
            current.append(candidate)
            visit(index + 1, occupied | candidate.occupied, moved + int(candidate.moved), preference + candidate.preference)
            current.pop()
            if stopped:
                return

    visit(0, frozenset(), 0, 0)
    if best is None:
        return {"status": "unknown" if stopped else "infeasible", "nodes": nodes, "objective": None, "placements": None}
    order = {m["id"]: i for i, m in enumerate(scenario["meetings"])}
    rows = [o.as_dict() for o in sorted(best_rows, key=lambda x: order[x.meeting])]
    score = verify_schedule(scenario, rows)
    assert (score["moved"], score["preference"]) == best
    return {"status": "feasible" if stopped else "optimal", "nodes": nodes, "objective": score, "placements": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", type=Path)
    parser.add_argument("--node-limit", type=int, default=1_000_000)
    parser.add_argument("--check-result", type=Path, help="Compare an engine result JSON with this exact reference.")
    args = parser.parse_args()
    if args.node_limit < 1:
        parser.error("node limit must be positive")
    scenario = json.loads(args.scenario.read_text(encoding="utf-8-sig"))
    ref = solve_reference(scenario, args.node_limit)
    if args.check_result:
        other = json.loads(args.check_result.read_text(encoding="utf-8-sig"))
        if ref["status"] not in ("optimal", "infeasible"):
            raise SystemExit("Reference exhausted its node budget before proving the result.")
        if other["status"] != ref["status"] or other["objective"] != ref["objective"]:
            raise SystemExit("Engine status or objective differs from reference.")
        if other["placements"] is not None and verify_schedule(scenario, other["placements"]) != ref["objective"]:
            raise SystemExit("Reported placements do not realize the objective.")
        if (other["placements"] is None) != (ref["placements"] is None):
            raise SystemExit("Missing or unexpected placement list.")
    print(json.dumps(ref, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
