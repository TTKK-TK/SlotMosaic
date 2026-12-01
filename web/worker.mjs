import { createSolver } from './solve.mjs';
const engine = createSolver();
self.onmessage = async ({ data }) => {
  try {
    const kernel = await engine;
    if (data.type === 'frontier') {
      const frontier = kernel.frontier(data.source, {
        totalNodes: data.totalNodes ?? 350000,
        totalChecks: data.totalChecks ?? 35000000,
      });
      self.postMessage({ ok: true, id: data.id, frontier });
      return;
    }
    const result = kernel.solve(data.source, { nodeLimit: data.nodeLimit });
    const core =
      data.explain && result.status === 'infeasible'
        ? kernel.conflictCore(data.source, { nodeLimit: data.nodeLimit })
        : null;
    self.postMessage({ ok: true, id: data.id, result, core });
  } catch (e) {
    self.postMessage({ ok: false, id: data.id, message: e.message });
  }
};
