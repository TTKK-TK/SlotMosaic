// Expand human timetable rules into concrete placements. Only this preprocessing
// knows names, days, features or preferences; the C++ search handles occupancy.
export const LIMITS = Object.freeze({
  days: 7,
  periods: 12,
  rooms: 24,
  meetings: 64,
  resources: 64,
  candidates: 16384,
  nodes: 2000000,
});
function integer(x, lo, hi, message) {
  if (!Number.isInteger(x) || x < lo || x > hi) throw RangeError(message);
  return x;
}
function list(x, lo, hi, message) {
  if (!Array.isArray(x) || x.length < lo || x.length > hi) throw TypeError(message);
  return x;
}
function label(x) {
  if (typeof x !== 'string' || !x.trim() || x.length > 120 || /[\u0000-\u001f]/u.test(x))
    throw TypeError('Expected a short, nonempty name.');
  return x;
}
function names(x, max = 64) {
  const a = list(x ?? [], 0, max, 'Invalid list of names.').map(label);
  if (new Set(a).size !== a.length) throw Error('Duplicate name in list.');
  return a;
}
function unique(items) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) throw Error('Duplicate ID: ' + item.id);
    seen.add(item.id);
  }
  return items;
}
export function clockMinutes(s) {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m || +m[1] > 23 || +m[2] > 59) throw RangeError('Expected a valid HH:MM clock time.');
  return +m[1] * 60 + +m[2];
}
export function compileScenario(source) {
  if (source?.version !== 1) throw Error('Expected SlotMosaic scenario version 1.');
  if (source.calendarId != null) label(source.calendarId);
  const title = label(source.name),
    days = names(source.days, 7);
  if (!days.length) throw Error('At least one day is required.');
  const periods = list(source.periods, 1, 12, 'Expected 1–12 daily periods.');
  let last = -1;
  for (const p of periods) {
    const start = clockMinutes(p.start),
      end = clockMinutes(p.end);
    if (start < last || end <= start) throw Error('Periods must be ordered and non-overlapping.');
    last = end;
  }
  const P = periods.length,
    numSlots = P * days.length;
  function day(x) {
    return integer(x, 0, days.length - 1, 'Day out of range.');
  }
  function period(x) {
    return integer(x, 0, P - 1, 'Period out of range.');
  }
  const rooms = unique(
    list(source.rooms, 1, LIMITS.rooms, 'Expected 1–24 rooms.').map((r) => {
      const blocked = new Set();
      for (const s of list(r.blocked ?? [], 0, numSlots, 'Invalid room closures.'))
        blocked.add(day(s.day) * P + period(s.period));
      return {
        id: label(r.id),
        name: label(r.name),
        capacity: integer(r.capacity, 1, 100000, 'Invalid room capacity.'),
        tags: names(r.tags),
        blocked,
      };
    })
  );
  const roomIndex = new Map(rooms.map((room, i) => [room.id, i]));
  const resources = new Map(),
    options = [];
  function resource(type, x) {
    const key = type + '|' + x;
    if (!resources.has(key)) {
      if (resources.size >= LIMITS.resources)
        throw RangeError('At most 64 distinct teachers and groups.');
      resources.set(key, resources.size);
    }
    return resources.get(key);
  }
  const meetings = unique(
    list(source.meetings, 0, LIMITS.meetings, 'Expected up to 64 meetings.').map((m, index) => {
      const id = label(m.id),
        name = label(m.name),
        duration = integer(m.duration, 1, 4, 'Duration must be 1–4 periods.');
      const size = integer(m.size, 1, 100000, 'Invalid class size.'),
        groups = names(m.groups),
        teachers = names(m.teachers),
        requires = names(m.requires);
      const preferred = names(m.preferredRooms),
        roomPenalty = integer(m.roomPenalty ?? 0, 0, 500000, 'Invalid room penalty.');
      if (preferred.some((r) => !roomIndex.has(r))) throw Error('Unknown preferred room.');
      let lo = 0,
        hi = 0;
      for (const [kind, ids] of [
        ['teacher', teachers],
        ['group', groups],
      ])
        for (const rid of ids) {
          const bit = resource(kind, rid);
          if (bit < 32) lo |= 1 << bit;
          else hi |= 1 << (bit - 32);
        }
      let baseline = null;
      if (m.baseline != null) {
        const b = m.baseline;
        if (!roomIndex.has(b.room) || period(b.start) + duration > P)
          throw Error('Invalid baseline placement.');
        baseline = { day: day(b.day), start: b.start, room: b.room };
      }
      const slots = list(m.slots, 0, numSlots, 'Invalid candidate times.'),
        used = new Set(),
        choices = [];
      for (const s of slots) {
        const d = day(s.day),
          p = period(s.start),
          absolute = d * P + p,
          penalty = integer(s.cost ?? 0, 0, 500000, 'Invalid slot penalty.');
        if (p + duration > P) throw Error('Meeting would run past the end of its day: ' + id);
        if (used.has(absolute)) throw Error('Duplicate candidate time: ' + id);
        used.add(absolute);
        for (const [r, room] of rooms.entries()) {
          if (room.capacity < size || requires.some((tag) => !room.tags.includes(tag))) continue;
          let blocked = false;
          for (let k = 0; k < duration; k++)
            if (room.blocked.has(absolute + k)) {
              blocked = true;
              break;
            }
          if (blocked) continue;
          const move =
            baseline && !(baseline.day === d && baseline.start === p && baseline.room === room.id)
              ? 1
              : 0;
          const cost = penalty + (preferred.length && !preferred.includes(room.id) ? roomPenalty : 0);
          choices.push({
            meeting: index,
            day: d,
            start: p,
            absolute,
            room: room.id,
            roomIndex: r,
            move,
            cost,
          });
        }
      }
      choices.sort(
        (a, b) =>
          a.move - b.move || a.cost - b.cost || a.absolute - b.absolute || a.roomIndex - b.roomIndex
      );
      const first = options.length;
      if (first + choices.length > LIMITS.candidates)
        throw RangeError('Scenario exceeds 16,384 room/time candidates.');
      options.push(...choices);
      return {
        id,
        name,
        duration,
        size,
        groups,
        teachers,
        requires,
        baseline,
        first,
        count: choices.length,
        lo,
        hi,
      };
    })
  );
  return { title, days, periods, rooms, meetings, options, numSlots };
}

/** Check a witness independently from the search kernel and recompute its objective. */
export function verifySchedule(source, placements) {
  const model = compileScenario(source);
  if (!Array.isArray(placements) || placements.length !== model.meetings.length)
    throw Error('Expected exactly one placement per meeting.');
  const byId = new Map(placements.map((p) => [p.meeting, p]));
  const reservations = new Map();
  let moved = 0,
    preference = 0;
  for (const m of model.meetings) {
    const given = byId.get(m.id);
    const area = model.options.slice(m.first, m.first + m.count);
    const choice =
      given && area.find((c) => c.day === given.day && c.start === given.start && c.room === given.room);
    if (!choice) throw Error('Unpermitted or missing placement for ' + m.id);
    if (
      (given.duration !== undefined && given.duration !== m.duration) ||
      (given.moved !== undefined && given.moved !== !!choice.move) ||
      (given.preference !== undefined && given.preference !== choice.cost)
    )
      throw Error('Placement details disagree for ' + m.id);
    moved += choice.move;
    preference += choice.cost;
    const keys = [
      'room|' + choice.room,
      ...m.teachers.map((t) => 'teacher|' + t),
      ...m.groups.map((g) => 'group|' + g),
    ];
    for (let t = choice.absolute; t < choice.absolute + m.duration; t++)
      for (const key of keys) {
        const item = t + '|' + key;
        if (reservations.has(item))
          throw Error('Overlap: ' + m.id + ' and ' + reservations.get(item) + ' (' + key + ')');
        reservations.set(item, m.id);
      }
  }
  return { moved, preference };
}
