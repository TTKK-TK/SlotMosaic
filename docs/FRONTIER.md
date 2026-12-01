# How many moves buy a better timetable?

The default solver strictly prioritizes stability. The optional trade-off explorer answers a different question: which combinations of moves and preference penalty are Pareto efficient? A point is efficient if no feasible schedule is at least as good on both objectives and strictly better on either. One scheduling witness is returned per efficient objective pair; several equally good schedules may exist.

| Changed meetings | Preference penalty | Result for the optical-room closure |
| ---: | ---: | --- |
| 3 | 12 | Fewest possible moves. |
| 4 | 9 | One additional move saves three preference points. |
| 5 | 6 | No timetable can improve the preference sum below six. |

## Exact enumeration by a move cap

Begin with a cap large enough for every meeting to move. Minimize preference penalty and break ties by the number moved, using the same hard constraints and C++ kernel. When a capped solve is proved optimal with witness **(m, p)**, the pair is globally efficient: a dominating solution would have at most m moves, and therefore would have been available in that solve.

Now cap moves at **m − 1** and repeat. All remaining efficient pairs must use fewer moves. When a tighter cap is proven infeasible, or m reaches zero, the list is complete. On the repair example the sequence of caps is 16, 4, 3, 2. The last cap is infeasible. Selecting a different point in the browser reveals the complete list of changed meetings and allows downloading that schedule without changing the source data.

Each solve prunes if the number of moves already made plus the least additional moves required by individually available choices exceeds the cap. The branch-and-bound objective lower bound uses the capped solve's preference-first ordering. Node and placement-check budgets are shared across the sequence. Any point labelled efficient came from a completed proof. If a subsequent solve times out, its feasible incumbent may be exported separately as `provisional`; completeness stays false.

```sh
node tools/slot.mjs frontier examples/disruption.json
node tools/slot.mjs solve examples/disruption.json --max-moves 4
node tools/slot.mjs solve examples/disruption.json --max-moves 5 --format csv
node --test tests/frontier.test.mjs tests/optimality.test.mjs
```

The tests enumerate every allowed Cartesian combination on 180 small generated instances, construct the efficient pairs directly and compare them with the ordered list produced by the solver. Time-limited tests separately check that any certified point is present on the complete frontier.
