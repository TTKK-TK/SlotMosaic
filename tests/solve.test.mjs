import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSolver } from '../web/solve.mjs';
import { compileScenario, verifySchedule } from '../web/model.mjs';
import { calendar, scheduleCSV } from '../web/export.mjs';
const engine = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url)));
const load = async (name) =>
  JSON.parse(await readFile(new URL('../examples/' + name + '.json', import.meta.url)));
const [base, repair, impossible] = await Promise.all(['campus', 'disruption', 'impossible'].map(load));
test('the base and closure receive feasible witnesses with lexicographic optimal scores', () => {
  for (const [s, score] of [
    [base, { moved: 0, preference: 3 }],
    [repair, { moved: 3, preference: 12 }],
  ]) {
    const r = engine.solve(s);
    assert.equal(r.status, 'optimal');
    assert.deepEqual(r.objective, score);
    assert.deepEqual(r.lowerBound, score);
    assert.deepEqual(verifySchedule(s, r.placements), score);
    const wrong = structuredClone(r.placements);
    wrong[0].room = 'missing';
    assert.throws(() => verifySchedule(s, wrong), /placement/i);
  }
});
test('an infeasible core remains infeasible, and dropping any single retained meeting restores feasibility', () => {
  const r = engine.conflictCore(impossible);
  assert.equal(r.status, 'infeasible');
  assert.equal(r.irreducible, true);
  assert.equal(r.meetings.length, 3);
  const subset = impossible.meetings.filter((m) => r.meetings.includes(m.id));
  assert.equal(engine.solve({ ...impossible, meetings: subset }).status, 'infeasible');
  for (const m of subset)
    assert.equal(
      engine.solve({ ...impossible, meetings: subset.filter((x) => x.id !== m.id) }).status,
      'optimal'
    );
});
test('limited search reports unknown or a bounded feasible incumbent instead of a proof', () => {
  const limited = engine.solve(repair, { nodeLimit: 1 });
  assert.equal(limited.status, 'unknown');
  assert.equal(limited.limitReason, 'nodes');
  assert.equal(limited.placements, null);
  const work = engine.solve(repair, { checkLimit: 2 });
  assert.equal(work.status, 'unknown');
  assert.equal(work.limitReason, 'checks');
  assert.equal(work.checks, 2);
  assert.equal(engine.conflictCore(impossible, { totalNodes: 1 }).irreducible, false);
  const empty = engine.solve({ ...base, meetings: [] });
  assert.deepEqual(empty.placements, []);
  assert.deepEqual(empty.objective, { moved: 0, preference: 0 });
});
test('resource masks above bit 31, duration overlap and room closures cannot be silently missed', () => {
  const s = {
    version: 1,
    name: 'bits',
    days: ['Mon'],
    periods: [
      { start: '09:00', end: '09:45' },
      { start: '10:00', end: '10:45' },
    ],
    rooms: [
      { id: 'a', name: 'A', capacity: 5 },
      { id: 'b', name: 'B', capacity: 5 },
    ],
    meetings: [],
  };
  const prior = Array.from({ length: 33 }, (_, i) => 'id' + i);
  s.meetings.push(
    { id: 'one', name: 'one', size: 2, duration: 2, teachers: prior, slots: [{ day: 0, start: 0 }] },
    {
      id: 'two',
      name: 'two',
      size: 2,
      duration: 1,
      teachers: [prior[32]],
      slots: [{ day: 0, start: 1 }],
    }
  );
  assert.equal(engine.solve(s).status, 'infeasible');
  s.meetings[1].teachers = [];
  s.meetings[1].groups = [prior[32]];
  assert.equal(engine.solve(s).status, 'optimal');
  for (const r of s.rooms) r.blocked = [{ day: 0, period: 1 }];
  assert.equal(engine.solve(s).status, 'infeasible');
});
test('model validation rejects invalid periods, duplicate time choices, room references and runaway budgets', () => {
  const a = structuredClone(base);
  a.periods[1].start = '08:00';
  assert.throws(() => compileScenario(a), /overlapping/);
  const b = structuredClone(base);
  b.meetings[0].slots.push(b.meetings[0].slots[0]);
  assert.throws(() => compileScenario(b), /Duplicate/);
  assert.throws(() => engine.solve(base, { nodeLimit: 0 }), /limit/);
});
test('calendar uses one floating-time event per meeting, UTF-8-safe 75-octet folding, CRLF and stable UIDs', async () => {
  const source = structuredClone(base);
  source.meetings[0].name = '排班与展厅课程，'.repeat(10) + ',;\\';
  const r = engine.solve(source),
    opts = { firstDay: '2028-02-28', createdAt: new Date('2026-12-01T18:00:00Z') };
  const text = await calendar(source, r, opts);
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, source.meetings.length);
  assert.equal((text.match(/^UID:.+$/gm) || []).length, new Set(text.match(/^UID:.+$/gm)).size);
  assert.match(text, /DTSTART:20280229T/);
  assert.match(text, /DTSTAMP:20261201T180000Z/);
  for (const l of text.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
  assert.equal(await calendar(source, r, opts), text);
  await assert.rejects(calendar(source, r, { ...opts, firstDay: '2026-02-29' }), /date/i);
  const csv = scheduleCSV(source, r);
  assert.ok(csv.startsWith('"meeting_id","meeting"'));
  assert.equal(csv.trim().split('\r\n').length, source.meetings.length + 1);
});
