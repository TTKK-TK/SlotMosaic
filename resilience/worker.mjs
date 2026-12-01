import { createSolver } from '../web/solve.mjs';
import { analyzeResilience } from '../web/resilience.mjs';

self.onmessage = async ({ data }) => {
  try {
    let source;
    if (data.file) {
      if (data.file.size > 2 * 1024 * 1024) throw Error('课表文件不能超过 2 MiB。');
      source = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await data.file.arrayBuffer()));
    } else {
      if (!['campus', 'disruption', 'impossible'].includes(data.example)) throw Error('没有这个示例。');
      const response = await fetch(new URL('../examples/' + data.example + '.json', import.meta.url));
      if (!response.ok) throw Error('无法读取示例。');
      source = await response.json();
    }
    const kernel = await createSolver();
    const report = await analyzeResilience(source, kernel, {
      ...data.budget,
      onProgress: (p) => {
        if (p.processed === p.total || p.processed % Math.max(1, Math.floor(p.total / 40)) === 0)
          self.postMessage({ type: 'progress', ...p });
      },
    });
    self.postMessage({ type: 'done', report });
  } catch (e) {
    self.postMessage({ type: 'error', message: e.message || String(e) });
  }
};
