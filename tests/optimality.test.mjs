import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSolver } from '../web/solve.mjs';
import { verifySchedule } from '../web/model.mjs';
const kernel = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url)));
const score = (a, b) => a[0] - b[0] || a[1] - b[1];
// Full Cartesian enumeration. It does not use the production candidate
// expander, bit masks, variable ordering, lower bounds or cutoff logic.
function brute(source, allScores) {
  let best = null;
  function place(i, used, cur) {
    if (i === source.meetings.length) {
      allScores.push(cur);
      if (!best || score(cur, best) < 0) best = cur;
      return;
    }
    const m = source.meetings[i];
    for (const s of m.slots)
      for (const room of source.rooms) {
        if (room.capacity < m.size || m.requires.some((tag) => !room.tags.includes(tag))) continue;
        let good = true;
        const next = new Set(used);
        for (let t = s.start; t < s.start + m.duration; t++) {
          if (room.blocked.some((b) => b.day === s.day && b.period === t)) good = false;
          for (const key of [
            'r' + room.id,
            ...m.groups.map((g) => 'g' + g),
            ...m.teachers.map((x) => 't' + x),
          ]) {
            const value = [s.day, t, key].join('/');
            if (next.has(value)) good = false;
            next.add(value);
          }
        }
        if (!good) continue;
        const b = m.baseline,
          move = b && !(b.day === s.day && b.start === s.start && b.room === room.id) ? 1 : 0;
        const cost =
          s.cost + (m.preferredRooms?.length && !m.preferredRooms.includes(room.id) ? m.roomPenalty : 0);
        place(i + 1, next, [cur[0] + move, cur[1] + cost]);
      }
  }
  place(0, new Set(), [0, 0]);
  return best;
}
test('180 deterministic small instances agree with independent Cartesian enumeration', () => {
  let seed = 319228;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  let feasible = 0,
    impossible = 0;
  for (let trial = 0; trial < 180; trial++) {
    const source = {
      version: 1,
      name: 'test',
      days: ['D'],
      periods: [
        { start: '08:00', end: '08:45' },
        { start: '09:00', end: '09:45' },
        { start: '10:00', end: '10:45' },
      ],
      rooms: [
        { id: 'a', name: 'A', capacity: 12, tags: ['wet'], blocked: [] },
        {
          id: 'b',
          name: 'B',
          capacity: 24,
          tags: [],
          blocked: random(5) === 0 ? [{ day: 0, period: random(3) }] : [],
        },
      ],
      meetings: [],
    };
    const N = 1 + random(5);
    for (let i = 0; i < N; i++) {
      const duration = 1 + random(2),
        slots = [];
      for (let t = 0; t <= 3 - duration; t++)
        if (random(4) !== 0) slots.push({ day: 0, start: t, cost: random(5) });
      source.meetings.push({
        id: 'm' + i,
        name: 'M' + i,
        duration,
        size: 5 + random(15),
        groups: random(2) ? ['g' + random(2)] : [],
        teachers: ['t' + random(3)],
        requires: random(5) === 0 ? ['wet'] : [],
        slots,
        baseline: random(2)
          ? { day: 0, start: random(4 - duration), room: random(2) ? 'a' : 'b' }
          : null,
        preferredRooms: ['a'],
        roomPenalty: 2,
      });
    }
    const allScores = [];
    const full = brute(source, allScores),
      result = kernel.solve(source);
    const nonDominated = [];
    for (const pair of allScores.sort(score)) {
      if (!nonDominated.length || pair[1] < nonDominated.at(-1)[1]) nonDominated.push(pair);
    }
    const frontier = kernel.frontier(source);
    assert.equal(frontier.complete, true);
    assert.deepEqual(
      frontier.points.map((x) => [x.objective.moved, x.objective.preference]),
      nonDominated
    );
    if (!full) {
      impossible++;
      assert.equal(result.status, 'infeasible');
      continue;
    }
    feasible++;
    assert.equal(result.status, 'optimal');
    assert.deepEqual([result.objective.moved, result.objective.preference], full);
    assert.deepEqual(verifySchedule(source, result.placements), result.objective);
    const bounded = kernel.solve(source, { nodeLimit: 1 + random(5) });
    if (bounded.lowerBound)
      assert.ok(score([bounded.lowerBound.moved, bounded.lowerBound.preference], full) <= 0);
    if (bounded.placements)
      assert.deepEqual(verifySchedule(source, bounded.placements), bounded.objective);
  }
  assert.ok(feasible > 20 && impossible > 20);
});
