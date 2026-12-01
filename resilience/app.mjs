import { changesFor, resilienceCSV } from '../web/resilience.mjs';

const el = (id) => document.getElementById(id),
  num = (x) => new Intl.NumberFormat('zh-CN').format(x);
const names = {
  optimal: '已证明最优',
  feasible: '已有可行课表，完整最优性未定',
  infeasible: '已证明无解',
  unknown: '预算内没有得到可行课表',
  blocked: '原来已经关闭',
  'not-run': '全局预算已用完，此格未运行',
};
let worker = null,
  report = null,
  selected = null,
  filterDay = -1;
let source = { example: 'campus' };
let metric = 'extra';
const n = (tag, text) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
};
function notice(message, error = false) {
  el('notice').textContent = message;
  el('notice').classList.toggle('error', error);
}
function scores(r) {
  return r?.objective
    ? r.objective.moved + ' 场 / ' + r.objective.preference + ' 分'
    : names[r?.status] || '—';
}
function labelPosition(p) {
  return p
    ? report.days[p.day] +
        ' · 第 ' +
        (p.start + 1) +
        ' 节 · ' +
        report.rooms.find((r) => r.id === p.room).name
    : '—';
}
function meetingNames(ids) {
  if (ids === null) return '原方案没有可行见证';
  if (!ids.length) return '无';
  const people = new Map(report.meetings.map((m) => [m.id, m.name]));
  return ids.map((id) => people.get(id)).join('、');
}
function cellStyle(c) {
  switch (c.status) {
    case 'blocked':
      return ['blocked', '—'];
    case 'not-run':
      return ['not-run', '未算'];
    case 'unknown':
      return ['limited', '?'];
    case 'infeasible':
      return ['failed', '×'];
  }
  const partial = c.status === 'feasible';
  if (!report.referencedMeetings) return [partial ? 'limited' : 'occupied', partial ? '可排*' : '可排'];
  const base = metric === 'total' ? 0 : report.original.minimumMoves;
  if (base === null) return ['limited', '未定'];
  const value = metric === 'total' ? c.minimumMoves : c.additionalMoves;
  if (partial) return ['limited', value === null ? '≤' + (c.objective.moved - base) : value + '*'];
  if (value === null) return ['limited', '未定'];
  if (value > 0) return ['impact' + (value >= 3 ? ' severe' : ''), String(value)];
  return [c.originalOccupants?.length === 0 ? 'free' : 'occupied', '0'];
}
function renderMatrix() {
  if (!report) return;
  el('metricHint').textContent =
    metric === 'extra'
      ? '额外移动等于本次最少总移动减去原方案的最少总移动。'
      : '总移动按录入的参考位置计算，包含原方案本来就需要的调整。';
  const table = el('matrix'),
    D = report.days.map((_, i) => i).filter((i) => filterDay < 0 || i === filterDay),
    P = report.periods.length,
    R = report.rooms.length;
  table.replaceChildren();
  table.style.setProperty('--table-min', String(83 + D.length * P * 38) + 'px');
  const thead = n('thead'),
    days = n('tr'),
    rooms = n('th', '教室');
  rooms.rowSpan = 2;
  rooms.scope = 'col';
  rooms.className = 'room';
  days.append(rooms);
  for (const d of D) {
    const h = n('th', report.days[d]);
    h.colSpan = P;
    h.scope = 'colgroup';
    days.append(h);
  }
  thead.append(days);
  const periods = n('tr');
  for (const d of D)
    for (let p = 0; p < P; p++) {
      const h = n('th', String(p + 1));
      h.scope = 'col';
      h.title = report.days[d] + ' ' + report.periods[p].start;
      periods.append(h);
    }
  thead.append(periods);
  table.append(thead);
  const tbody = n('tbody');
  for (const [j, room] of report.rooms.entries()) {
    const tr = n('tr'),
      th = n('th', room.name);
    th.scope = 'row';
    th.className = 'room';
    tr.append(th);
    for (const d of D)
      for (let p = 0; p < P; p++) {
        const index = (d * R + j) * P + p,
          c = report.cells[index],
          [style, value] = cellStyle(c),
          td = n('td'),
          btn = n('button', value);
        btn.type = 'button';
        btn.className = 'cell ' + style;
        btn.dataset.cell = String(index);
        btn.dataset.vacant = String(c.status !== 'blocked' && c.originalOccupants?.length === 0);
        btn.setAttribute('aria-pressed', String(index === selected));
        btn.setAttribute(
          'aria-label',
          room.name + ' ' + report.days[d] + ' 第' + (p + 1) + '节：' + names[c.status] + '，' + value,
        );
        btn.title = btn.getAttribute('aria-label');
        btn.onclick = () => select(index);
        td.append(btn);
        tr.append(td);
      }
    tbody.append(tr);
  }
  table.append(tbody);
  for (const b of el('days').children)
    b.setAttribute('aria-pressed', String(Number(b.dataset.day) === filterDay));
}
function select(index) {
  selected = index;
  const c = report.cells[index],
    room = report.rooms.find((r) => r.id === c.room),
    p = report.periods[c.period];
  for (const b of el('matrix').querySelectorAll('[data-cell]'))
    b.setAttribute('aria-pressed', String(Number(b.dataset.cell) === index));
  el('which').textContent =
    room.name + ' · ' + report.days[c.day] + ' · 第 ' + (c.period + 1) + ' 节 ' + p.start + '–' + p.end;
  el('proof').textContent = names[c.status];
  el('objective').textContent = c.objective ? scores(c) : '—';
  let message = '';
  if (c.status === 'blocked') message = '输入中已有这次关闭，因此没有重复求解。';
  else if (c.status === 'not-run') message = '提高总预算后可重新计算。';
  else if (c.status === 'unknown') message = '还不能判断该关闭情景是否可排。';
  else if (c.status === 'infeasible') message = '当前其他约束下，增加这项关闭后没有完整课表。';
  else if (!report.referencedMeetings) message = '没有录入参考位置；移动数不能用于衡量扰动。';
  else if (c.minimumMoves === null) message = '当前移动数是一个可行上界。';
  else if (c.additionalMoves !== null)
    message = '相对原方案的最少移动数，额外需要 ' + c.additionalMoves + ' 场。';
  else message = '已确定最少移动 ' + c.minimumMoves + ' 场；原方案的最少移动尚未确定。';
  el('difference').textContent = message;
  el('occupants').textContent = meetingNames(c.originalOccupants);
  el('references').textContent = c.referenceOccupants.length
    ? meetingNames(c.referenceOccupants)
    : report.referencedMeetings < report.meetings.length
      ? '未记录此格有课'
      : '无';
  el('bound').textContent = c.lowerBound
    ? c.lowerBound.moved + ' 场 / ' + c.lowerBound.preference + ' 分'
    : '—';
  el('usage').textContent = num(c.nodes) + ' 节点 · ' + num(c.checks) + ' 检查';
  const tbody = el('rows'),
    changes = changesFor(report, c);
  tbody.replaceChildren();
  for (const m of changes) {
    const tr = n('tr');
    for (const value of [
      m.name,
      labelPosition(m.reference),
      labelPosition(m.original),
      labelPosition(m.proposed),
    ])
      tr.append(n('td', value));
    tbody.append(tr);
  }
  if (!changes.length) {
    const tr = n('tr'),
      td = n('td', c.placements ? '没有相对参考或原方案发生变化的课程。' : '该情景没有可展示的课表。');
    td.colSpan = 4;
    tr.append(td);
    tbody.append(tr);
  }
  el('explain').textContent = c.placements
    ? '显示相对录入参考或原方案发生变化的课程；表中仅列本次找到的一份安排。'
    : '';
}
function display(next, sourceAtStart) {
  report = next;
  el('title').textContent = report.scenario;
  el('context').textContent =
    report.rooms.length +
    ' 间教室 · ' +
    report.days.length +
    ' 天 · ' +
    report.referencedMeetings +
    '/' +
    report.meetings.length +
    ' 场有录入参考';
  el('base').textContent = scores(report.original);
  el('baseClass').textContent = report.original.objective ? names[report.original.status] : '';
  el('tested').textContent = report.attemptedClosures + ' / ' + report.openClosures;
  el('proved').textContent = String(report.counts.optimal);
  el('impossible').textContent = String(report.counts.infeasible);
  const best = report.cells.reduce(
    (best, c, i, arr) =>
      c.minimumMoves !== null && (arr[best].minimumMoves === null || c.minimumMoves > arr[best].minimumMoves)
        ? i
        : best,
    0,
  );
  const demo =
    sourceAtStart.example === 'campus'
      ? report.cells.findIndex((c) => c.room === 'prism' && c.day === 0 && c.period === 1)
      : -1;
  selected = demo >= 0 ? demo : best;
  filterDay =
    innerWidth < 700 || report.days.length * report.periods.length > 24 ? report.cells[selected].day : -1;
  el('days').replaceChildren();
  for (const [day, text] of [[-1, '全部日期'], ...report.days.map((d, i) => [i, d])]) {
    const b = n('button', text);
    b.type = 'button';
    b.dataset.day = day;
    b.onclick = () => {
      filterDay = day;
      if (day >= 0 && report.cells[selected].day !== day)
        selected = report.cells.findIndex((c) => c.day === day);
      renderMatrix();
      select(selected);
    };
    el('days').append(b);
  }
  renderMatrix();
  select(selected);
  el('csv').disabled = false;
  el('json').disabled = false;
  notice(
    '已完成 · ' +
      report.counts.blocked +
      ' 格原已关闭，' +
      report.counts.feasible +
      ' 格仅有可行解，' +
      report.counts.unknown +
      ' 格预算内未知，' +
      report.counts['not-run'] +
      ' 格未运行。',
  );
}
function stop(show) {
  worker?.terminate();
  worker = null;
  el('cancel').disabled = true;
  el('progress').hidden = true;
  el('csv').disabled = el('json').disabled = !report;
  if (show) notice(report ? '已取消计算，保留上一次完整结果。' : '已取消计算。');
}
function start() {
  const ids = {
      nodes: 'nodeLimit',
      checks: 'checkLimit',
      totalNodes: 'totalNodes',
      totalChecks: 'totalChecks',
    },
    budget = {};
  for (const [id, key] of Object.entries(ids)) {
    const f = el(id);
    if (!f.value || !f.checkValidity()) {
      el('settings').open = true;
      f.reportValidity();
      return;
    }
    budget[key] = Number(f.value);
  }
  stop(false);
  const here = source;
  const w = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  worker = w;
  el('csv').disabled = el('json').disabled = true;
  el('cancel').disabled = false;
  el('progress').hidden = false;
  el('progress').removeAttribute('value');
  notice('正在计算未加关闭的原方案…');
  w.onmessage = ({ data: d }) => {
    if (worker !== w) return;
    if (d.type === 'progress') {
      el('progress').max = Math.max(1, d.total);
      el('progress').value = d.processed;
      notice('逐格计算 ' + d.processed + ' / ' + d.total + '，已启动 ' + d.attempted + ' 次关闭求解。');
    } else {
      stop(false);
      if (d.type === 'error')
        notice(
          '无法分析：' + d.message + (report ? ' 当前保留「' + report.scenario + '」的结果。' : ''),
          true,
        );
      else display(d.report, here);
    }
  };
  w.onerror = () => {
    if (worker === w) {
      stop(false);
      notice('计算线程未能完成，可重新计算。', true);
    }
  };
  w.postMessage({ ...here, budget });
}
function sourceButtons() {
  for (const b of document.querySelectorAll('[data-example]'))
    b.setAttribute('aria-pressed', String(source.example === b.dataset.example));
}
for (const b of document.querySelectorAll('[data-example]'))
  b.onclick = () => {
    source = { example: b.dataset.example };
    sourceButtons();
    start();
  };
el('file').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) {
    source = { file };
    sourceButtons();
    start();
  }
};
el('cancel').onclick = () => stop(true);
for (const b of document.querySelectorAll('[data-metric]'))
  b.onclick = () => {
    metric = b.dataset.metric;
    for (const option of document.querySelectorAll('[data-metric]'))
      option.setAttribute('aria-pressed', String(option === b));
    renderMatrix();
  };
el('run').onclick = start;
function save(suffix, parts, type) {
  const a = n('a'),
    u = URL.createObjectURL(new Blob(parts, { type }));
  a.href = u;
  a.download = 'slotmosaic-resilience.' + suffix;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
el('csv').onclick = () => {
  if (report) save('csv', [...resilienceCSV(report)], 'text/csv;charset=utf-8');
};
el('json').onclick = () => {
  if (report) save('json', [JSON.stringify(report, null, 2) + '\n'], 'application/json');
};
start();
