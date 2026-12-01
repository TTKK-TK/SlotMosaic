import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSolver } from '../web/solve.mjs';
import { verifySchedule } from '../web/model.mjs';
import { run } from '../tools/slot.mjs';
import { fileURLToPath } from 'node:url';
const solver = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url)));
const file = fileURLToPath(new URL('../examples/disruption.json', import.meta.url));
const disruption = JSON.parse(await readFile(file));
const scores = (r) => r.points.map((p) => [p.objective.moved, p.objective.preference]);
test('all three exact repair trade-offs are nondominated and each has a complete witness', () => {
  const r = solver.frontier(disruption);
  assert.equal(r.complete, true);
  assert.deepEqual(scores(r), [
    [3, 12],
    [4, 9],
    [5, 6],
  ]);
  for (const point of r.points)
    assert.deepEqual(verifySchedule(disruption, point.placements), point.objective);
  for (let cap = 0; cap <= 16; cap++) {
    const candidate = solver.solve(disruption, { maxMoves: cap });
    const allowed = r.points.filter((p) => p.objective.moved <= cap);
    if (!allowed.length) assert.equal(candidate.status, 'infeasible');
    else assert.deepEqual(candidate.objective, allowed.at(-1).objective);
  }
});
test('search limits never turn an unproved incumbent into an efficient point', () => {
  for (let budget = 1; budget <= 80; budget++) {
    const r = solver.frontier(disruption, { totalNodes: budget });
    assert.ok(r.nodes <= budget);
    for (const p of r.points)
      assert.ok(
        [
          [3, 12],
          [4, 9],
          [5, 6],
        ].some(([a, b]) => a === p.objective.moved && b === p.objective.preference)
      );
    if (r.complete) assert.equal(r.points.length, 3);
    if (r.provisional)
      assert.deepEqual(verifySchedule(disruption, r.provisional.placements), r.provisional.objective);
  }
});
test('no baselines reduces the complete frontier to the lowest preference solution', () => {
  const data = structuredClone(disruption);
  for (const m of data.meetings) delete m.baseline;
  const r = solver.frontier(data);
  assert.equal(r.complete, true);
  assert.equal(r.points.length, 1);
  assert.equal(r.points[0].objective.moved, 0);
});
test('CLI supports verified frontier and a user-supplied move cap', async () => {
  assert.deepEqual(scores(JSON.parse(await run(['frontier', file]))), [
    [3, 12],
    [4, 9],
    [5, 6],
  ]);
  assert.deepEqual(JSON.parse(await run(['solve', file, '--max-moves', '4'])).objective, {
    moved: 4,
    preference: 9,
  });
  assert.equal(JSON.parse(await run(['solve', file, '--max-moves', '2'])).status, 'infeasible');
});
