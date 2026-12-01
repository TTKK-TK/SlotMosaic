# Model, optimization bounds and exports

## What counts as a placement

Days and periods use zero-based indices. Each room has a fixed capacity, equipment tags and optional unavailable day/period pairs. A meeting spans one to four adjacent period indices and must finish on the same day. Between-period breaks remain part of the real-world calendar event from first start to last end. Teachers, cohorts and rooms cannot overlap in any occupied period.

The source lists permitted start slots and a nonnegative cost for each. Room preference can add a further nonnegative cost. If a meeting has a reference placement, moving its day, starting period or room counts as one move. Sessions without reference positions contribute zero moves. Among feasible schedules minimize the ordered pair **(reference meetings moved, sum of preference costs)** lexicographically. The two components are compared separately; lower preference cannot compensate for moving another meeting.

The JSON initializer supports 1–7 days, 1–12 periods per day, 1–24 rooms and up to 64 sessions. Teachers and cohorts share a 64-bit resource mask, with separate namespaces. Up to 16,384 hard-feasible room/time options can enter one search. Room closures, capacity, equipment and day boundaries are checked before search.

## Why the lower bound is valid

At each partial timetable the engine counts feasible options for each unplaced meeting. It expands the meeting with the fewest remaining options. Summing the cheapest option of each unplaced meeting, even when those choices conflict with each other, gives an optimistic lower bound. Future assignments can only remove choices. A branch can stop when this optimistic pair already cannot improve the best feasible timetable.

A state with no available option is impossible. When all meetings have positions, the engine records an incumbent. It can prove optimality by exhausting every improving branch or by attaining a valid root bound. Occupancy changes use room and resource bit sets per time slot. Undoing one assignment touches only the periods it occupied. The JSON layer independently rechecks the returned witness period by period.

| Result | Meaning |
| --- | --- |
| `optimal` | A scheduling witness exists, and no lexicographically better result is possible. Its objective is also the certified lower bound. |
| `feasible` | A verified incumbent exists, but the search stopped on a budget. The root relaxation remains a conservative lower bound. |
| `infeasible` | Every candidate branch was ruled out. No valid schedule exists for this specific input. |
| `unknown` | The budget was reached before a witness or infeasibility proof. Removing constraints or increasing the budget may change the outcome. |

By default the engine visits at most 120,000 nodes and performs at most 12,000,000 placement checks. A node is one recursive state. A placement check tests one room/resource combination against occupancy. If the initial relaxation cannot finish within the check budget, (0, 0) is still a valid lower bound because costs are nonnegative. Read the two numbers as an ordered pair, not independent performance targets.

## Conflict explanations

Starting from proven infeasibility, the diagnosis removes one meeting and solves the smaller problem. If the smaller problem remains infeasible, the removed meeting is dispensable. If it becomes feasible, that meeting is necessary for the current set and any subsequently reduced subset containing it. When all required trials conclude, dropping any single retained meeting restores feasibility. This proves irreducibility by inclusion, not minimum possible cardinality. Incomplete diagnoses are labelled accordingly.

## Calendar and CSV

ICS exports one event per meeting in a particular week; the given date corresponds to day zero, then dates advance one calendar day per entry. Event times are floating local times. Every event carries a UTC generation timestamp, a stable UID, a room location, a non-inclusive end time and its display text. If related scenarios share a `calendarId`, moving a meeting preserves its UID for a given week. Otherwise the scenario name identifies the series.

Text is escaped and lines are folded at 75 UTF-8 octets without splitting Unicode characters. The optional third-party `icalendar` 6.3.1 parser independently read all 16 events of the repair fixture for the week beginning 2028-02-28: 7, 6 and 3 events on the three dates, including February 29. Spreadsheet CSV fields are quoted and formula-like text receives a literal prefix.
