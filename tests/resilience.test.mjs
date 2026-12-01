import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSolver } from '../web/solve.mjs';
import { verifySchedule } from '../web/model.mjs';
import {
  analyzeResilience,
  changesFor,
  closureScenario,
  resilienceCSV,
  maxClosures,
} from '../web/resilience.mjs';
import { runResilience } from '../tools/resilience.mjs';

const load = async (name) =>
  JSON.parse(await readFile(new URL('../examples/' + name + '.json', import.meta.url), 'utf8'));
const kernel = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url))),
  campus = await load('campus');
const cell = (report, room, day, period) =>
  report.cells.find((c) => c.room === room && c.day === day && c.period === period);
const one = () => ({
  version: 1,
  name: 'One course',
  days: ['D'],
  periods: [
    { start: '09:00', end: '09:30' },
    { start: '10:00', end: '10:30' },
  ],
  rooms: [{ id: 'r', name: '=Room, west', capacity: 8 }],
  meetings: [
    {
      id: 'm',
      name: 'Lesson',
      size: 1,
      duration: 1,
      slots: [
        { day: 0, start: 0, cost: 0 },
        { day: 0, start: 1, cost: 3 },
      ],
    },
  ],
});
const campusAtlas = await analyzeResilience(campus, kernel);

test('the original campus has 59 separate, verified closure trials; each matches the independent Python oracle', () => {
  const r = campusAtlas;
  assert.deepEqual(r.original.objective, { moved: 0, preference: 3 });
  assert.equal(r.used.solves, 60);
  assert.equal(r.openClosures, 59);
  assert.equal(r.attemptedClosures, 59);
  assert.deepEqual(r.counts, {
    optimal: 59,
    feasible: 0,
    infeasible: 0,
    unknown: 0,
    blocked: 1,
    'not-run': 0,
  });
  // Expected pairs were checked with resilience/check_reference.py on independent room copies.
  const golden = {
    prism: '3/12 3/12 2/8 0/3 1/6 0/3 0/3 0/3 1/3 0/3 0/3 0/3',
    ink: '1/5 1/5 1/4 1/4 0/3 1/4 1/4 0/3 0/3 0/3 0/3 0/3',
    studio: '0/3 1/4 1/4 0/3 1/5 1/5 0/3 0/3 0/3 1/5 1/5 0/3',
    forum: '1/0 1/4 0/3 0/3 1/5 1/5 0/3 0/3 0/3 0/3 1/4 1/4',
    yard: '0/3 1/5 0/3 0/3 0/3 0/3 1/4 0/3 blocked 0/3 0/3 0/3',
  };
  for (const [room, text] of Object.entries(golden)) {
    const actual = r.cells
      .filter((c) => c.room === room)
      .map((c) => (c.status === 'blocked' ? 'blocked' : c.objective.moved + '/' + c.objective.preference));
    assert.equal(actual.join(' '), text);
  }
  for (const c of r.cells)
    if (c.placements !== null)
      assert.deepEqual(
        verifySchedule(closureScenario(campus, c.room, c.day, c.period), c.placements),
        c.objective,
      );
  assert.deepEqual(cell(r, 'prism', 0, 0).originalOccupants, ['darkbox']);
  assert.deepEqual(cell(r, 'prism', 0, 1).referenceOccupants, ['darkbox']);
  const repair = cell(r, 'prism', 0, 1);
  assert.equal(repair.minimumMoves, 3);
  assert.equal(repair.additionalMoves, 3);
  assert.deepEqual(
    changesFor(r, repair)
      .map((m) => m.id)
      .sort(),
    ['darkbox', 'lenses', 'pinhole'],
  );
  assert.deepEqual(cell(r, 'prism', 0, 3).originalOccupants, []);
  assert.deepEqual(campus.rooms[0].blocked, []);
});

test('an already disturbed reference reports original and additional minimum moves separately', async () => {
  const source = await load('disruption'),
    old = JSON.stringify(source),
    r = await analyzeResilience(source, kernel);
  assert.deepEqual(r.original.objective, { moved: 3, preference: 12 });
  const blocked = cell(r, 'prism', 0, 1);
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual(blocked.referenceOccupants, ['darkbox']);
  const quiet = r.cells.find(
    (c) => c.status === 'optimal' && c.originalOccupants.length === 0 && c.minimumMoves === 3,
  );
  assert.equal(quiet.additionalMoves, 0);
  assert.equal(quiet.objective.preference, 12);
  assert.equal(JSON.stringify(source), old);
});

test('unreferenced meetings keep their witness changes without claiming a minimum move count', async () => {
  const source = one(),
    r = await analyzeResilience(source, kernel),
    c = cell(r, 'r', 0, 0);
  assert.equal(r.referencedMeetings, 0);
  assert.equal(c.minimumMoves, null);
  assert.equal(c.additionalMoves, null);
  assert.deepEqual(c.originalOccupants, ['m']);
  assert.deepEqual(c.referenceOccupants, []);
  assert.deepEqual(c.objective, { moved: 0, preference: 3 });
  const [change] = changesFor(r, c);
  assert.equal(change.reference, null);
  assert.equal(change.differsFromOriginal, true);
  assert.equal(change.proposed.start, 1);
  const csv = [...resilienceCSV(r)].join('');
  assert.ok(csv.includes('"\'=Room, west"'));
  source.meetings[0].slots.pop();
  const impossible = cell(await analyzeResilience(source, kernel), 'r', 0, 0);
  assert.equal(impossible.status, 'infeasible');
  assert.equal(impossible.placements, null);
});

test('incumbents and untested closures never become certified by formatting', async () => {
  const r = await analyzeResilience(campus, kernel, { nodeLimit: 17 });
  const c = cell(r, 'prism', 0, 1);
  assert.equal(c.status, 'feasible');
  assert.equal(c.minimumMoves, null);
  assert.ok(c.objective.moved > c.lowerBound.moved);
  assert.ok(c.placements);
  const moveOnly = cell(r, 'prism', 1, 0);
  assert.equal(moveOnly.status, 'feasible');
  assert.equal(moveOnly.minimumMoves, 1);
  assert.equal(moveOnly.objective.moved, moveOnly.lowerBound.moved);
  assert.ok(moveOnly.objective.preference > moveOnly.lowerBound.preference);
  const batch = await analyzeResilience(campus, kernel, { totalNodes: 1 });
  assert.equal(batch.original.status, 'unknown');
  assert.equal(batch.used.nodes, 1);
  assert.equal(batch.counts['not-run'], 59);
  assert.equal(batch.attemptedClosures, 0);
  assert.equal(batch.counts.blocked, 1);
  assert.equal(cell(batch, 'prism', 0, 1).originalOccupants, null);
  const capped = await analyzeResilience(campus, kernel, { totalChecks: 6 });
  assert.ok(capped.used.checks <= 6);
  assert.ok(capped.counts['not-run'] > 0);
});

test('aborts before or during a sweep, bounds imports and catches corrupt witnesses', async () => {
  const ac = new AbortController(),
    seen = [];
  await assert.rejects(
    analyzeResilience(campus, kernel, {
      signal: ac.signal,
      onProgress(p) {
        seen.push(p.processed);
        if (p.processed === 2) ac.abort();
      },
    }),
    { name: 'AbortError' },
  );
  assert.deepEqual(seen, [0, 1, 2]);
  await assert.rejects(analyzeResilience(campus, kernel, { signal: ac.signal }), { name: 'AbortError' });
  await assert.rejects(analyzeResilience(campus, kernel, { nodeLimit: 0 }), /nodeLimit/);
  const large = {
    ...campus,
    days: Array.from({ length: 7 }, (_, i) => 'D' + i),
    rooms: Array.from({ length: 24 }, (_, i) => ({ id: 'r' + i, name: 'R' + i, capacity: 8 })),
    meetings: [],
  };
  assert.ok(7 * 24 * 4 > maxClosures);
  await assert.rejects(analyzeResilience(large, kernel), /open room-period/);
  const periods = Array.from({ length: 12 }, (_, i) => ({
    start: String(i).padStart(2, '0') + ':00',
    end: String(i).padStart(2, '0') + ':30',
  }));
  const hard = {
    ...large,
    periods,
    rooms: large.rooms.slice(0, 6),
    meetings: Array.from({ length: 64 }, (_, i) => ({
      id: 'm' + i,
      name: 'M' + i,
      size: 1,
      duration: 4,
      requires: ['absent equipment'],
      slots: large.days.flatMap((_, day) =>
        Array.from({ length: 9 }, (_, start) => ({ day, start, cost: 0 })),
      ),
    })),
  };
  await assert.rejects(analyzeResilience(hard, kernel), /preprocessing budget/);
  const corrupt = {
    solve(src, opts) {
      const r = kernel.solve(src, opts);
      r.objective.moved++;
      return r;
    },
  };
  await assert.rejects(analyzeResilience(one(), corrupt), /witness/);
});

test('CLI exports the entire matrix in JSON or CSV and enforces scalar budgets', async () => {
  const out = async (args) => {
    let b = '';
    for await (const s of runResilience(args)) b += s;
    return b;
  };
  const r = JSON.parse(await out(['examples/campus.json', '--total-nodes', '1']));
  assert.equal(r.cells.length, 60);
  assert.equal(r.counts['not-run'], 59);
  const csv = await out(['examples/campus.json', '--format', 'csv']);
  assert.equal(csv.trimEnd().split('\r\n').length, 61);
  await assert.rejects(out(['examples/campus.json', '--checks', '0']), /checkLimit/);
});
