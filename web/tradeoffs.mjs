import { verifySchedule } from './model.mjs';
import { scheduleCSV } from './export.mjs';

export function mountTradeoffs(download) {
  const el = (id) => document.getElementById(id);
  let source = null,
    worker = null,
    report = null,
    selected = 0;
  function stop() {
    worker?.terminate();
    worker = null;
    el('tradeStop').disabled = true;
    el('tradeRun').disabled = !source;
  }
  function option(p) {
    if (!p) return '无参考位置';
    const room = source.rooms.find((x) => x.id === p.room);
    return source.days[p.day] + '第 ' + (p.start + 1) + ' 节，' + (room?.name || p.room);
  }
  function choose(i) {
    if (!report?.points[i]) return;
    selected = i;
    const row = report.points[i],
      moves = row.objective.moved;
    el('tradeTitle').textContent =
      '移动 ' + moves + ' 场 · 偏好代价 ' + row.objective.preference + ' 分';
    el('tradeChanges').replaceChildren();
    const byId = new Map(source.meetings.map((m) => [m.id, m]));
    for (const p of row.placements.filter((x) => x.moved)) {
      const m = byId.get(p.meeting),
        li = document.createElement('li');
      li.textContent = m.name + '：' + option(m.baseline) + ' → ' + option(p);
      el('tradeChanges').append(li);
    }
    if (!moves) {
      const li = document.createElement('li');
      li.textContent = '原参考位置均可保留。';
      el('tradeChanges').append(li);
    }
    for (const [j, b] of Array.from(el('tradePoints').children).entries())
      b.setAttribute('aria-pressed', String(i === j));
    el('tradeDetail').hidden = false;
  }
  function show(r) {
    report = r;
    el('tradePoints').replaceChildren();
    el('tradeDetail').hidden = true;
    el('tradeJSON').hidden = false;
    const parts = [];
    if (r.status === 'infeasible') parts.push('该场景没有可行课表。');
    else if (r.complete) parts.push('已证明完整，得到 ' + r.points.length + ' 组取舍。');
    else parts.push('预算已到，已证明 ' + r.points.length + ' 个取舍点，仍可能存在其他方案。');
    if (r.provisional) parts.push('另有一个尚未证明不被支配的可行解，记录于 JSON。');
    parts.push('搜索 ' + r.nodes.toLocaleString('zh-CN') + ' 个节点。');
    el('tradeStatus').textContent = parts.join('');
    for (const [i, p] of r.points.entries()) {
      verifySchedule(source, p.placements);
      const b = document.createElement('button');
      b.textContent = p.objective.moved + ' 场 / ' + p.objective.preference + ' 分';
      b.onclick = () => choose(i);
      el('tradePoints').append(b);
    }
    if (r.points.length) choose(0);
  }
  el('tradeRun').onclick = () => {
    if (!source) return;
    stop();
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    const w = worker;
    el('tradeRun').disabled = true;
    el('tradeStop').disabled = false;
    el('tradeStatus').textContent = '正在逐步收紧可移动场数…';
    w.onmessage = ({ data }) => {
      if (worker !== w) return;
      stop();
      if (data.ok) show(data.frontier);
      else el('tradeStatus').textContent = '计算失败：' + data.message;
    };
    w.onerror = (e) => {
      if (worker === w) {
        stop();
        el('tradeStatus').textContent = '求解线程停止：' + e.message;
      }
    };
    w.postMessage({ type: 'frontier', source, id: 1 });
  };
  el('tradeStop').onclick = () => {
    stop();
    el('tradeStatus').textContent = '本次取舍搜索已停止。';
  };
  el('tradeCSV').onclick = () => {
    if (report?.points[selected])
      download(
        'slotmosaic-alternative.csv',
        scheduleCSV(source, report.points[selected]),
        'text/csv;charset=utf-8'
      );
  };
  el('tradeJSON').onclick = () => {
    if (report)
      download('slotmosaic-frontier.json', JSON.stringify(report, null, 2) + '\n', 'application/json');
  };
  el('tradeRun').disabled = true;
  return function setSource(next) {
    if (source === next) return;
    stop();
    source = next;
    report = null;
    el('tradeRun').disabled = !source;
    el('tradePoints').replaceChildren();
    el('tradeDetail').hidden = true;
    el('tradeJSON').hidden = true;
    el('tradeStatus').textContent = '';
  };
}
