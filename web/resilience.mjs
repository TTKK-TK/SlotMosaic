import { compileScenario, verifySchedule } from './model.mjs';

const bounds = Object.freeze({
  nodeLimit: 400000,
  checkLimit: 20000000,
  totalNodes: 4000000,
  totalChecks: 100000000,
});
export const defaults = Object.freeze({
  nodeLimit: 30000,
  checkLimit: 1000000,
  totalNodes: 1000000,
  totalChecks: 24000000,
});
export const maxClosures = 512;
const workCap = 50000000;
const pos = (p) => (p ? { room: p.room, day: p.day, start: p.start } : null);
const same = (a, b) => a && b && a.room === b.room && a.day === b.day && a.start === b.start;

function limits(input) {
  const result = {};
  for (const key of Object.keys(defaults)) {
    const v = input[key] ?? defaults[key];
    if (!Number.isSafeInteger(v) || v < 1 || v > bounds[key])
      throw RangeError(key + ' must be an integer from 1 to ' + bounds[key] + '.');
    result[key] = v;
  }
  return result;
}
export function closureScenario(source, room, day, period) {
  return {
    ...source,
    rooms: source.rooms.map((r) =>
      r.id === room ? { ...r, blocked: [...(r.blocked || []), { day, period }] } : r,
    ),
  };
}
function occupantIndex(entries) {
  const bySlot = new Map();
  for (const p of entries)
    if (p.room !== undefined) {
      for (let d = 0; d < p.duration; d++) {
        const key = JSON.stringify([p.room, p.day, p.start + d]);
        if (!bySlot.has(key)) bySlot.set(key, []);
        bySlot.get(key).push(p.meeting);
      }
    }
  return bySlot;
}
function summary(r) {
  return {
    status: r.status,
    objective: r.objective,
    lowerBound: r.lowerBound,
    nodes: r.nodes,
    checks: r.checks,
    limitReason: r.limitReason,
    placements: r.placements,
  };
}
function minimumMoves(result, hasReference) {
  if (!hasReference || !result.objective) return null;
  return result.status === 'optimal' || result.objective.moved === result.lowerBound?.moved
    ? result.objective.moved
    : null;
}
function untested(status, reason = null) {
  return {
    status,
    objective: null,
    lowerBound: null,
    nodes: 0,
    checks: 0,
    limitReason: reason,
    placements: null,
  };
}
const yieldTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** One added room/period closure per trial. Every solve receives the original references. */
export async function analyzeResilience(source, kernel, options = {}) {
  const { signal, onProgress } = options,
    budget = limits(options);
  signal?.throwIfAborted();
  const model = compileScenario(source),
    slots = model.days.length * model.periods.length;
  const closed = model.rooms.reduce((n, r) => n + r.blocked.size, 0),
    size = slots * model.rooms.length,
    open = size - closed;
  if (open > maxClosures)
    throw RangeError('At most ' + maxClosures + ' open room-period closure scenarios are supported.');
  const work = source.meetings.reduce(
    (n, m) =>
      n +
      m.slots.length *
        model.rooms.length *
        (1 + m.duration + (m.requires?.length ?? 0) + (m.preferredRooms?.length ?? 0)),
    0,
  );
  if (2 * (open + 1) * work > workCap)
    throw RangeError('The scenario sweep exceeds the candidate preprocessing budget.');
  const meetings = model.meetings.map((m) => ({
    id: m.id,
    name: m.name,
    duration: m.duration,
    reference: pos(m.baseline),
  }));
  const refs = meetings.filter((m) => m.reference),
    referenceIndex = occupantIndex(
      refs.map((m) => ({ ...m.reference, meeting: m.id, duration: m.duration })),
    );
  const counts = { optimal: 0, feasible: 0, infeasible: 0, unknown: 0, blocked: 0, 'not-run': 0 },
    used = { nodes: 0, checks: 0, solves: 0 };
  function solve(one) {
    const nodeLimit = Math.min(budget.nodeLimit, budget.totalNodes - used.nodes),
      checkLimit = Math.min(budget.checkLimit, budget.totalChecks - used.checks);
    if (nodeLimit < 1 || checkLimit < 1)
      return untested('not-run', nodeLimit < 1 ? 'totalNodes' : 'totalChecks');
    const result = kernel.solve(one, { nodeLimit, checkLimit });
    used.nodes += result.nodes;
    used.checks += result.checks;
    used.solves++;
    if (used.nodes > budget.totalNodes || used.checks > budget.totalChecks)
      throw Error('Solver exceeded its declared search allowance.');
    if (result.placements !== null) {
      const score = verifySchedule(one, result.placements);
      if (score.moved !== result.objective.moved || score.preference !== result.objective.preference)
        throw Error('Schedule witness differs from its objective.');
    }
    return summary(result);
  }
  const original = solve(source),
    originalMinimum = minimumMoves(original, refs.length > 0);
  const initialIndex = original.placements ? occupantIndex(original.placements) : null,
    cells = [];
  let attempted = 0;
  onProgress?.({ processed: 0, total: open, attempted });
  for (let day = 0; day < model.days.length; day++)
    for (const r of model.rooms)
      for (let period = 0; period < model.periods.length; period++) {
        signal?.throwIfAborted();
        const key = JSON.stringify([r.id, day, period]),
          wasClosed = r.blocked.has(day * model.periods.length + period);
        const before = initialIndex ? (initialIndex.get(key) ?? []) : null;
        const initial = used.solves;
        const result = wasClosed ? untested('blocked') : solve(closureScenario(source, r.id, day, period));
        if (used.solves !== initial) attempted++;
        const minMoves = minimumMoves(result, refs.length > 0),
          extraMoves = minMoves !== null && originalMinimum !== null ? minMoves - originalMinimum : null;
        cells.push({
          room: r.id,
          day,
          period,
          referenceOccupants: referenceIndex.get(key) ?? [],
          originalOccupants: before,
          ...result,
          minimumMoves: minMoves,
          additionalMoves: extraMoves,
        });
        counts[result.status]++;
        if (!wasClosed) {
          onProgress?.({ processed: cells.length - counts.blocked, total: open, attempted });
          await yieldTurn();
        }
      }
  signal?.throwIfAborted();
  return {
    format: 'slotmosaic-resilience',
    version: 1,
    scenario: source.name,
    days: [...model.days],
    periods: model.periods.map((p) => ({ start: p.start, end: p.end })),
    rooms: model.rooms.map((r) => ({ id: r.id, name: r.name })),
    meetings,
    referencedMeetings: refs.length,
    original: { ...original, minimumMoves: originalMinimum },
    budget,
    used,
    openClosures: open,
    attemptedClosures: attempted,
    counts,
    cells,
  };
}

/** Keep the supplied reference and the no-extra-closure witness distinct. */
export function changesFor(report, cell) {
  if (!cell.placements) return [];
  const old = new Map((report.original.placements || []).map((p) => [p.meeting, p]));
  const final = new Map(cell.placements.map((p) => [p.meeting, p]));
  return report.meetings
    .map((m) => {
      const prior = pos(old.get(m.id)),
        after = pos(final.get(m.id));
      return {
        id: m.id,
        name: m.name,
        reference: m.reference,
        original: prior,
        proposed: after,
        differsFromReference: m.reference ? !same(m.reference, after) : null,
        differsFromOriginal: prior ? !same(prior, after) : null,
      };
    })
    .filter(
      (m) =>
        m.differsFromReference === true || m.differsFromOriginal === true || (!m.reference && !m.original),
    );
}
function csvField(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let s = String(value);
  if (/^[\s]*[=+@-]|^[\t\r\n]/u.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function* resilienceCSV(report) {
  const titles = [
    'room_id',
    'room',
    'day_index',
    'day',
    'period_index',
    'start',
    'end',
    'status',
    'reference_count',
    'original_occupants',
    'reference_occupants',
    'minimum_total_moves',
    'additional_minimum_moves',
    'incumbent_moves',
    'incumbent_preference',
    'lower_moves',
    'lower_preference',
    'nodes',
    'checks',
    'limit_reason',
    'recommended_changes_json',
  ];
  yield titles.join(',') + '\r\n';
  const rooms = new Map(report.rooms.map((r) => [r.id, r.name]));
  for (const row of report.cells) {
    const p = report.periods[row.period],
      names = (xs) => (xs === null ? null : JSON.stringify(xs));
    yield (
      [
        row.room,
        rooms.get(row.room),
        row.day,
        report.days[row.day],
        row.period,
        p.start,
        p.end,
        row.status,
        report.referencedMeetings,
        names(row.originalOccupants),
        names(row.referenceOccupants),
        row.minimumMoves,
        row.additionalMoves,
        row.objective?.moved,
        row.objective?.preference,
        row.lowerBound?.moved,
        row.lowerBound?.preference,
        row.nodes,
        row.checks,
        row.limitReason,
        row.placements === null ? null : JSON.stringify(changesFor(report, row)),
      ]
        .map(csvField)
        .join(',') + '\r\n'
    );
  }
}
