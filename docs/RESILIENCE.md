# Single room-period closure atlas

The original campus timetable contains 16 meetings, five rooms, three teaching days and four periods per day. The roof is already closed on Wednesday in period 1. SlotMosaic solves the original situation once, then **59 independent one-period closures**. On the original fixture all 59 optimums are proven. [Open the closure atlas](https://ttkk-tk.github.io/SlotMosaic/resilience/)

![The campus single-closure matrix with Monday optics period 2 selected](../resilience/preview.png)

| Minimum meetings moved from recorded positions | Number of extra-closure scenarios |
| ---: | ---: |
| 0 | 34 |
| 1 | 22 |
| 2 | 1 |
| 3 | 2 |

Closing the optics room on Monday in period 2 affects the second half of the double-period dark-box lab. The minimum is **3 moves and 12 preference points**, against **0 moves and 3 points** with no added closure. The inspector shows the three proposed placements. With the original campus input, all 34 zero-move closures fall in room-periods unused by the original solution.

## What a cell measures

The heatmap initially displays **additional moves** attributable to an extra closure. Switch to **total moves** to include repairs that the original situation already requires. In the maintenance fixture, closing the unused roof room on Wednesday in period 4 shows **0 additional** or **3 total**. If the original minimum is unproven, the additional view shows an undetermined value.

Each solve receives the same rooms, people, candidate times and *declared* reference placements. Exactly one new `{day, period}` is appended to the selected room’s original blocked list. Existing closures stay in place. Neighboring periods of a double-period course are tested separately; closing either one disallows that placement. The ordinary moves-first Wasm kernel minimizes the number of meetings that move before comparing preference cost.

The no-extra-closure result is a separate solved schedule. The table calls it the **original plan**. Imported references can already conflict with the room calendar. For such an input, the minimum **total** moves can include repairs required before the added closure. If both move minima are known, **additional minimum moves** subtracts the original move minimum from the closure minimum. A closure can increase the move count and reduce the secondary preference cost. For example, closing the forum on Monday in period 1 yields 1 move and 0 preference points.

Original occupants come from one feasible original witness, including every period of each multi-period meeting. An empty circle means that witness leaves the room-period free. Recorded occupants come directly from the input’s reference placements. Missing references stay missing. A meeting without a reference contributes zero to the optimizer’s move objective; its changed assignment can still appear beside the original solved plan. When no meetings have references, the atlas leaves certified and additional move counts blank.

| Cell state | Interpretation |
| --- | --- |
| Optimal | Feasibility and the full moves-first objective are proven. A displayed number is the certified total move minimum. |
| Feasible | A valid schedule exists. A number prefixed with ≤ is an incumbent upper bound. An asterisk marks a proven move minimum whose tie-breaking cost remains open. |
| Infeasible | The solver proved that no complete schedule meets the constraints after this closure. |
| Unknown | The per-trial allowance expired before a witness was found. |
| Not run | The shared node or placement-check allowance was exhausted before this cell. |
| Originally blocked | The input already closes this room-period; no duplicate trial is run. |

Each feasible witness is independently checked against its modified schedule before being added to the report. The suggested-change table shows differences from the recorded positions or from the original solved plan. Another optimal witness can select different meetings to move. The minimum count applies to the objective, not necessarily to each named meeting individually.

## Budgets, order and cancellation

The default limits per solve are 30,000 search nodes and 1,000,000 placement checks. The entire atlas, including its no-extra-closure solve, has 1,000,000 nodes and 24,000,000 checks. Per-solve maxima are 400,000 and 20,000,000; whole-sweep maxima are 4,000,000 and 100,000,000. The UI exposes all four settings. The solver receives the smaller of the per-trial limit and the unused total.

The sweep follows input day, room and period order. One dedicated Web Worker owns the Wasm instance and reuses unused budget for later trials. Cancel terminates the worker immediately and keeps the previous completed atlas visible. Replacing an input stops the old worker before issuing another analysis. The command-line tool yields between trials, honors Ctrl+C, and uses the same deterministic order. It emits a completed report only after the sweep ends.

Imports are limited to 2 MiB and 512 currently open room-periods. A second bound estimates candidate preprocessing using input times, room count, meeting duration, equipment and preferred-room lists. Across all trials, the estimate for compiling and verifying witnesses must fit within 50 million units. The normal solver’s own input limits also apply.

## Export and reproduce

```sh
node tools/resilience.mjs examples/campus.json --format csv > campus-closures.csv
node tools/resilience.mjs examples/campus.json --format json > campus-closures.json
node tools/resilience.mjs examples/campus.json --nodes 17 --total-nodes 10000
python resilience/check_reference.py
node --test tests/resilience.test.mjs
node resilience/browser-smoke.mjs
```

The CSV has a row for every room-period, including originally blocked and untested cells. It identifies any incumbent, lower bound and certified minimum in separate columns. It includes the two occupant lists and per-cell suggested position changes. JSON also includes full feasible witnesses, the original plan, inputs needed to label placements and consumed budgets. Day and period indices are zero-based.

The standard-library Python checker reads the public campus input and independently solves the original and all 59 closures using the project's [enumeration reference](../validation/reference.py). It checks each status, objective and returned resource assignment. Unit cases cover multi-period occupancy, partially certified bounds, a genuinely impossible closure, missing references, exhausted aggregate budgets, input limits and cancellation. The browser suite opens local JSON, selects heatmap cells, exercises all proof states, cancels and restarts, checks CSV/JSON downloads, and covers 320- and 390-pixel viewports. Browser installation and environment variables match the [main workbench tests](BROWSER.md).
