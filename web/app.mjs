import { compileScenario, verifySchedule } from './model.mjs';
import { calendar, scheduleCSV } from './export.mjs';
import { mountTradeoffs } from './tradeoffs.mjs';

const el = (id) => document.getElementById(id);
const s = {
  source: null,
  model: null,
  result: null,
  core: null,
  worker: null,
  serial: 0,
  load: 0,
  day: 0,
  selected: '',
  history: [],
  view: 'grid',
  sample: 'disruption',
  pending: false,
};
const counts = new Intl.NumberFormat('zh-CN');
const setTradeSource = mountTradeoffs(download);
const display = {
  optimal: '已证明最优',
  feasible: '找到可行课表',
  infeasible: '已证明无解',
  unknown: '预算内未找到解',
};
function status(text, error = false) {
  el('status').textContent = text;
  el('status').classList.toggle('error', error);
}
function node(tag, text, className) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function options(id, pairs, keep) {
  const box = el(id);
  box.replaceChildren(
    ...pairs.map(([v, t]) => {
      const o = node('option', t);
      o.value = String(v);
      return o;
    })
  );
  if ([...box.options].some((o) => o.value === String(keep))) box.value = String(keep);
}
function position(p) {
  if (!p) return '无参考位置';
  const room = s.model.rooms.find((r) => r.id === p.room);
  return s.model.days[p.day] + ' · 第 ' + (p.start + 1) + ' 节 · ' + (room?.name || p.room);
}
function select(id) {
  s.selected = id;
  const m = s.model?.meetings.find((x) => x.id === id),
    p = s.result?.placements?.find((x) => x.meeting === id);
  for (const b of document.querySelectorAll('[data-meeting]'))
    b.setAttribute('aria-pressed', String(b.dataset.meeting === id));
  el('chosen').textContent = m?.name || '—';
  el('people').textContent = m ? m.size + ' 人 · ' + [...m.teachers, ...m.groups].join('、') : '';
  el('was').textContent = m ? '参考：' + position(m.baseline) : '';
  el('now').textContent = m ? (p ? '建议：' + position(p) : '本次没有可用安排。') : '';
}
function showBoard() {
  if (!s.model || !s.result) return;
  const m = s.model,
    R = m.rooms.length,
    P = m.periods.length;
  const board = el('board'),
    list = el('list');
  board.replaceChildren();
  list.replaceChildren();
  board.style.gridTemplateColumns = '66px repeat(' + R + ', minmax(100px, 1fr))';
  board.style.gridTemplateRows = 'minmax(31px,auto) repeat(' + P + ', minmax(60px,auto))';
  board.style.minWidth = 66 + R * 100 + 'px';
  function tile(element, col, row, span = 1) {
    element.style.gridColumn = String(col);
    element.style.gridRow = row + ' / span ' + span;
    board.append(element);
  }
  tile(node('div', '时段', 'roomHead'), 1, 1);
  for (const [j, room] of m.rooms.entries()) tile(node('div', room.name, 'roomHead'), j + 2, 1);
  for (const [i, p] of m.periods.entries()) {
    const head = node('div', undefined, 'period');
    head.append(node('b', '第 ' + (i + 1) + ' 节'), node('span', p.start));
    tile(head, 1, i + 2);
    for (const [j, room] of m.rooms.entries()) {
      const blocked = room.blocked.has(s.day * P + i);
      tile(node('div', blocked ? '关闭' : '', 'blank' + (blocked ? ' blocked' : '')), j + 2, i + 2);
    }
  }
  const placements = (s.result.placements || [])
    .filter((p) => p.day === s.day)
    .sort((a, b) => a.start - b.start || a.room.localeCompare(b.room));
  for (const p of placements) {
    const c = m.meetings.find((x) => x.id === p.meeting),
      j = m.rooms.findIndex((r) => r.id === p.room);
    const b = node('button', undefined, 'slot' + (p.moved ? ' moved' : ''));
    b.dataset.meeting = c.id;
    b.setAttribute('aria-label', c.name + '，' + position(p) + (p.moved ? '，位置已变' : ''));
    b.append(node('b', (p.moved ? '↗ ' : '') + c.name), node('span', c.groups.join(' · ')));
    b.onclick = () => select(c.id);
    tile(b, j + 2, p.start + 2, c.duration);
    const item = node('button', undefined, 'listMeeting');
    item.dataset.meeting = c.id;
    item.append(node('b', c.name + ' '), node('span', (p.moved ? '↗ ' : '') + position(p)));
    item.onclick = () => select(c.id);
    list.append(item);
  }
  if (!placements.length)
    list.append(node('p', s.result.placements ? '这一天没有排课。' : '本次没有可用课表。'));
  el('boardWrap').hidden = s.view !== 'grid';
  list.hidden = s.view !== 'list';
  for (const b of el('views').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.view === s.view));
  for (const b of el('days').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(Number(b.dataset.day) === s.day));
  select(s.selected);
}
function controlText() {
  if (!s.model) return;
  const room = s.model.rooms.find((r) => r.id === el('room').value);
  const absolute = Number(el('day').value) * s.model.periods.length + Number(el('period').value);
  el('toggleBlock').textContent = room?.blocked.has(absolute) ? '重新开放这个时段' : '关闭这个时段';
}
function render() {
  const m = s.model,
    r = s.result;
  setTradeSource(s.source);
  el('name').textContent = s.source.name;
  el('sizes').textContent =
    m.meetings.length + ' 场 · ' + m.rooms.length + ' 间教室 · ' + m.days.length + ' 个教学日';
  el('proof').textContent = display[r.status];
  el('moveCount').textContent = r.objective ? r.objective.moved + ' 场' : '—';
  el('cost').textContent = r.objective ? r.objective.preference + ' 分' : '—';
  el('bound').textContent = r.lowerBound
    ? r.lowerBound.moved + ' 场 / ' + r.lowerBound.preference + ' 分'
    : '—';
  el('stats').textContent =
    '进入 ' +
    counts.format(r.nodes) +
    ' 个搜索节点，检查 ' +
    counts.format(r.checks) +
    ' 次位置可用性。输入共有 ' +
    counts.format(r.candidateCount) +
    ' 个合规候选位置。';
  s.day = Math.min(s.day, m.days.length - 1);
  const buttons = m.days.map((d, i) => {
    const b = node('button', d);
    b.dataset.day = i;
    b.onclick = () => {
      s.day = i;
      el('day').value = String(i);
      controlText();
      showBoard();
    };
    return b;
  });
  el('days').replaceChildren(...buttons);
  const priorRoom = el('room').value,
    priorPeriod = el('period').value;
  options(
    'room',
    m.rooms.map((r) => [r.id, r.name]),
    priorRoom
  );
  options(
    'day',
    m.days.map((d, i) => [i, d]),
    s.day
  );
  options(
    'period',
    m.periods.map((p, i) => [i, '第 ' + (i + 1) + ' 节 · ' + p.start]),
    priorPeriod || 1
  );
  controlText();
  const changed = r.placements?.filter((p) => p.moved) || [];
  const table = el('changes');
  table.replaceChildren();
  for (const p of changed) {
    const meeting = m.meetings.find((x) => x.id === p.meeting),
      tr = node('tr');
    const b = node('button', meeting.name);
    b.onclick = () => {
      s.day = p.day;
      el('day').value = String(p.day);
      controlText();
      s.selected = p.meeting;
      showBoard();
    };
    const first = node('td');
    first.append(b);
    tr.append(first, node('td', position(meeting.baseline)), node('td', position(p)));
    table.append(tr);
  }
  el('changesNote').textContent = r.placements
    ? changed.length
      ? '这些有参考位置的课程需要换时段或教室。'
      : '现有安排都能保留原参考位置。'
    : '求得可行安排后，这里将列出变化。';
  if (!m.meetings.some((x) => x.id === s.selected))
    s.selected = changed[0]?.meeting || m.meetings[0]?.id || '';
  el('conflict').hidden = r.status !== 'infeasible';
  el('coreList').replaceChildren();
  el('coreResult').textContent = '';
  if (s.core) {
    el('coreResult').textContent = s.core.irreducible
      ? '这组课程不可再删：去掉其中任意一场，其余课程便可同排。'
      : '已缩小冲突范围，搜索预算尚不足以证明每一场都必需。';
    for (const id of s.core.meetings)
      el('coreList').append(node('li', m.meetings.find((q) => q.id === id)?.name || id));
  }
  for (const id of ['ics', 'csv', 'rebase']) el(id).disabled = !r.placements;
  el('json').disabled = false;
  el('undo').disabled = !s.history.length;
  for (const b of document.querySelectorAll('[data-source]'))
    b.setAttribute('aria-pressed', String(b.dataset.source === s.sample));
  showBoard();
}
function solve(source, { history = false, replace = false, sample = s.sample, explain = false } = {}) {
  let model;
  try {
    model = compileScenario(source);
  } catch (e) {
    status('输入无效：' + e.message, true);
    return;
  }
  s.worker?.terminate();
  const id = ++s.serial,
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  s.worker = worker;
  s.pending = true;
  el('cancel').disabled = false;
  status(explain ? '正在逐场核对冲突组…' : '正在搜索可行课表和最优性界限…');
  for (const k of ['ics', 'csv', 'json', 'rebase', 'toggleBlock', 'undo', 'explain', 'saveInput'])
    el(k).disabled = true;
  function settle() {
    worker.terminate();
    if (id !== s.serial) return false;
    s.worker = null;
    s.pending = false;
    el('cancel').disabled = true;
    for (const k of ['toggleBlock', 'explain', 'saveInput']) el(k).disabled = false;
    return true;
  }
  worker.onmessage = ({ data }) => {
    if (!settle()) return;
    if (!data.ok) {
      if (s.result) render();
      status('求解失败：' + data.message, true);
      return;
    }
    try {
      if (data.result.placements) verifySchedule(source, data.result.placements);
    } catch (error) {
      if (s.result) render();
      status('课表校验未通过：' + error.message, true);
      return;
    }
    if (replace) {
      s.history = [];
      s.selected = '';
      s.day = 0;
    } else if (history && s.source) {
      s.history.push({ source: s.source, sample: s.sample });
      if (s.history.length > 30) s.history.shift();
    }
    s.model = model;
    s.source = source;
    s.sample = sample;
    s.result = data.result;
    s.core = data.core;
    render();
    status(
      source.name +
        ' · ' +
        display[s.result.status] +
        (s.result.limitReason
          ? '（达到' + (s.result.limitReason === 'nodes' ? '节点' : '位置检查') + '上限）'
          : '') +
        '。'
    );
  };
  worker.onerror = (e) => {
    if (settle()) {
      if (s.result) render();
      status('求解线程未能完成：' + e.message, true);
    }
  };
  worker.postMessage({ id, source, nodeLimit: Number(el('budget').value), explain });
}
async function sample(name) {
  const id = ++s.load;
  try {
    const response = await fetch('./examples/' + name + '.json');
    if (!response.ok) throw Error('样例未能读取。');
    const source = await response.json();
    if (id === s.load) solve(source, { replace: true, sample: name });
  } catch (e) {
    if (id === s.load) status(e.message, true);
  }
}
for (const b of document.querySelectorAll('[data-source]')) b.onclick = () => sample(b.dataset.source);
for (const b of el('views').querySelectorAll('button'))
  b.onclick = () => {
    s.view = b.dataset.view;
    showBoard();
  };
for (const id of ['period', 'room']) el(id).onchange = controlText;
el('day').onchange = () => {
  s.day = Number(el('day').value);
  showBoard();
  controlText();
};
el('toggleBlock').onclick = () => {
  if (!s.source || s.pending) return;
  const data = structuredClone(s.source),
    d = Number(el('day').value),
    p = Number(el('period').value);
  const room = data.rooms.find((r) => r.id === el('room').value);
  room.blocked ??= [];
  const i = room.blocked.findIndex((b) => b.day === d && b.period === p);
  if (i < 0) room.blocked.push({ day: d, period: p });
  else room.blocked.splice(i, 1);
  solve(data, { history: true, sample: 'custom' });
};
el('undo').onclick = () => {
  if (s.pending) return;
  const prior = s.history.pop();
  if (prior) solve(prior.source, { sample: prior.sample });
};
el('explain').onclick = () => {
  if (s.source && !s.pending) solve(s.source, { explain: true });
};
el('rebase').onclick = () => {
  if (!s.result?.placements || s.pending) return;
  const source = structuredClone(s.source),
    ps = new Map(s.result.placements.map((p) => [p.meeting, p]));
  for (const m of source.meetings) {
    const { day, start, room } = ps.get(m.id);
    m.baseline = { day, start, room };
  }
  solve(source, { history: true, sample: 'custom' });
};
el('budget').onchange = () => {
  if (s.source) solve(s.source);
};
el('cancel').onclick = () => {
  s.load++;
  s.serial++;
  s.worker?.terminate();
  s.worker = null;
  s.pending = false;
  el('cancel').disabled = true;
  for (const k of ['toggleBlock', 'explain', 'saveInput']) el(k).disabled = false;
  if (s.result) render();
  status('已停止本次搜索。');
};
function download(name, text, type) {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = node('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
el('saveInput').onclick = () => {
  if (s.source)
    download('slotmosaic-scenario.json', JSON.stringify(s.source, null, 2) + '\n', 'application/json');
};
el('json').onclick = () => {
  if (s.result)
    download('slotmosaic-result.json', JSON.stringify(s.result, null, 2) + '\n', 'application/json');
};
el('csv').onclick = () => {
  if (s.result?.placements)
    download('slotmosaic-schedule.csv', scheduleCSV(s.source, s.result), 'text/csv;charset=utf-8');
};
el('ics').onclick = async () => {
  try {
    download(
      'slotmosaic-schedule.ics',
      await calendar(s.source, s.result, { firstDay: el('date').value }),
      'text/calendar;charset=utf-8'
    );
  } catch (e) {
    status('日历无法生成：' + e.message, true);
  }
};
el('help').onclick = () => el('info').showModal();
el('open').onclick = () => el('file').click();
el('file').onchange = async (e) => {
  const file = e.target.files[0],
    id = ++s.load;
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw Error('JSON 上限为 2 MiB。');
    const source = JSON.parse(await file.text());
    if (id === s.load) solve(source, { replace: true, sample: 'file' });
  } catch (err) {
    if (id === s.load) status('文件读取失败：' + err.message, true);
  }
};
const date = new Date();
date.setDate(date.getDate() + ((8 - date.getDay()) % 7));
el('date').value = [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-');
for (const k of ['ics', 'csv', 'json', 'rebase', 'toggleBlock', 'saveInput']) el(k).disabled = true;
sample('disruption');
