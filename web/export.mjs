import { verifySchedule } from './model.mjs';
const escapeText = (s) =>
  String(s)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
function fold(line) {
  const encoder = new TextEncoder();
  let column = 0,
    current = '',
    lines = [];
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (column + bytes > 75) {
      lines.push(current);
      current = ' ';
      column = 1;
    }
    current += ch;
    column += bytes;
  }
  lines.push(current);
  return lines.join('\r\n');
}
function dateFor(first, offset) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) throw RangeError('Expected first day as YYYY-MM-DD.');
  const d = new Date(first + 'T00:00:00Z');
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== first)
    throw RangeError('Invalid first-day date.');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10).replaceAll('-', '');
}
const hex = (bytes) => Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');
export async function calendar(source, result, { firstDay, createdAt = new Date() }) {
  verifySchedule(source, result.placements);
  const timestamp = createdAt
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TTKK-TK//SlotMosaic 1.0//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:' + escapeText(source.name),
  ];
  const rooms = new Map(source.rooms.map((r) => [r.id, r.name]));
  const meetings = new Map(source.meetings.map((m) => [m.id, m]));
  dateFor(firstDay, 0);
  for (const p of result.placements) {
    const m = meetings.get(p.meeting),
      date = dateFor(firstDay, p.day);
    const times = (t) => date + 'T' + t.replace(':', '') + '00';
    const identity = new TextEncoder().encode(JSON.stringify([source.calendarId || source.name, m.id, firstDay]));
    const uid =
      hex(new Uint8Array(await crypto.subtle.digest('SHA-256', identity))).slice(0, 32) +
      '@slotmosaic.local';
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + uid,
      'DTSTAMP:' + timestamp,
      'DTSTART:' + times(source.periods[p.start].start),
      'DTEND:' + times(source.periods[p.start + m.duration - 1].end),
      'SUMMARY:' + escapeText(m.name),
      'LOCATION:' + escapeText(rooms.get(p.room)),
      'DESCRIPTION:' + escapeText([...(m.teachers || []), ...(m.groups || [])].join(' · ')),
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
function csvText(value) {
  let s = String(value);
  if (/^\s*[=+\-@]|^[\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function scheduleCSV(source, result) {
  verifySchedule(source, result.placements);
  const rooms = new Map(source.rooms.map((r) => [r.id, r.name])),
    meetings = new Map(source.meetings.map((m) => [m.id, m]));
  const rows = [
    ['meeting_id', 'meeting', 'day', 'start', 'end', 'room_id', 'room', 'moved', 'preference'],
  ];
  for (const p of result.placements) {
    const m = meetings.get(p.meeting);
    rows.push([
      m.id,
      m.name,
      source.days[p.day],
      source.periods[p.start].start,
      source.periods[p.start + m.duration - 1].end,
      p.room,
      rooms.get(p.room),
      p.moved ? 1 : 0,
      p.preference,
    ]);
  }
  return rows.map((r) => r.map(csvText).join(',')).join('\r\n') + '\r\n';
}
