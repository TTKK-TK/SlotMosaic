import { compileScenario, LIMITS } from './model.mjs';

export async function createSolver(binary) {
  if (!binary) {
    const r = await fetch(new URL('./solver.wasm', import.meta.url));
    if (!r.ok) throw Error('求解模块未能载入。');
    binary = await r.arrayBuffer();
  }
  const { instance } = await WebAssembly.instantiate(binary, {}),
    kernel = instance.exports;
  const codes = ['infeasible', 'optimal', 'feasible', 'unknown'];
  function solve(source, { nodeLimit = 120000, checkLimit = 12000000, maxMoves = null } = {}) {
    if (!Number.isSafeInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > LIMITS.nodes)
      throw RangeError('Node limit must be 1–2,000,000.');
    if (!Number.isSafeInteger(checkLimit) || checkLimit < 1 || checkLimit > 200000000)
      throw RangeError('Placement-check limit must be 1–200,000,000.');
    const p = compileScenario(source),
      M = p.meetings.length,
      C = p.options.length;
    if (maxMoves !== null && (!Number.isInteger(maxMoves) || maxMoves < 0 || maxMoves > LIMITS.meetings))
      throw RangeError('Move cap must be an integer from 0 to 64.');
    let choices = p.options;
    if (maxMoves !== null) {
      choices = [];
      for (const m of p.meetings) {
        const group = p.options
          .slice(m.first, m.first + m.count)
          .sort(
            (a, b) =>
              a.cost - b.cost || a.move - b.move || a.absolute - b.absolute || a.roomIndex - b.roomIndex
          );
        choices.push(...group);
      }
    }
    const input = new Int32Array(kernel.memory.buffer, kernel.sm_input(), 5 * M + 4 * C);
    let k = 0;
    for (const m of p.meetings) {
      input[k++] = m.first;
      input[k++] = m.count;
      input[k++] = m.lo;
      input[k++] = m.hi;
      input[k++] = m.duration;
    }
    for (const c of choices) {
      input[k++] = c.absolute;
      input[k++] = c.roomIndex;
      input[k++] = c.move;
      input[k++] = c.cost;
    }
    const code =
      maxMoves === null
        ? kernel.sm_solve(M, p.numSlots, p.rooms.length, C, nodeLimit, checkLimit)
        : kernel.sm_capped(M, p.numSlots, p.rooms.length, C, nodeLimit, checkLimit, maxMoves);
    if (!codes[code]) throw Error('Invalid search ABI: ' + code);
    const result = new Int32Array(kernel.memory.buffer, kernel.sm_output(), 10 + M);
    const read = (a) => ({ moved: result[a], preference: result[a + 1] });
    const placements =
      code === 1 || code === 2
        ? p.meetings.map((m, i) => {
            const c = choices[result[10 + i]];
            return {
              meeting: m.id,
              room: c.room,
              day: c.day,
              start: c.start,
              duration: m.duration,
              moved: !!c.move,
              preference: c.cost,
            };
          })
        : null;
    return {
      format: 'slotmosaic-result',
      version: 1,
      scenario: p.title,
      status: codes[code],
      nodes: result[1],
      nodeLimit,
      checks: result[8],
      checkLimit,
      limitReason: [null, 'nodes', 'checks'][result[9]],
      candidateCount: C,
      priority: maxMoves === null ? 'moves-first' : 'preference-first',
      maxMoves,
      objective: placements ? read(2) : null,
      lowerBound: code === 0 ? null : read(4),
      independentBound: code === 0 ? null : read(6),
      placements,
    };
  }
  // Deletion-based irreducibility over meeting identities. An unresolved trial
  // stays in the core, and is never reported as a proof of necessity.
  function conflictCore(
    source,
    { nodeLimit = 120000, totalNodes = 500000, totalChecks = 40000000 } = {}
  ) {
    if (!Number.isInteger(totalNodes) || totalNodes < 1 || totalNodes > 5000000)
      throw RangeError('Invalid core budget.');
    if (!Number.isInteger(totalChecks) || totalChecks < 1 || totalChecks > 200000000)
      throw RangeError('Invalid core placement-check budget.');
    let remaining = totalNodes,
      checksLeft = totalChecks,
      used = 0,
      complete = true;
    const proofs = [];
    const run = (meetings) => {
      if (!remaining || !checksLeft) return null;
      const result = solve(
        { ...source, meetings },
        { nodeLimit: Math.min(nodeLimit, remaining), checkLimit: Math.min(12000000, checksLeft) }
      );
      remaining -= result.nodes;
      checksLeft -= result.checks;
      used += result.nodes;
      return result;
    };
    const first = run(source.meetings);
    if (first.status !== 'infeasible')
      return { status: first.status, irreducible: false, meetings: [], nodes: used, trials: [] };
    let core = source.meetings.slice();
    for (const m of source.meetings) {
      const subset = core.filter((x) => x.id !== m.id),
        trial = run(subset);
      if (!trial) {
        complete = false;
        break;
      }
      proofs.push({ removed: m.id, status: trial.status, nodes: trial.nodes });
      if (trial.status === 'infeasible') core = subset;
      else if (!trial.placements) complete = false;
    }
    return {
      status: 'infeasible',
      irreducible: complete,
      meetings: core.map((x) => x.id),
      nodes: used,
      trials: proofs,
    };
  }
  function frontier(source, { totalNodes = 350000, totalChecks = 35000000 } = {}) {
    if (
      !Number.isSafeInteger(totalNodes) ||
      totalNodes < 1 ||
      totalNodes > 5000000 ||
      !Number.isSafeInteger(totalChecks) ||
      totalChecks < 1 ||
      totalChecks > 200000000
    )
      throw RangeError('Invalid trade-off search budget.');
    let nodes = 0,
      checks = 0,
      cap = source.meetings.length,
      complete = false,
      status = 'unknown';
    const points = [],
      trials = [];
    let provisional = null;
    while (cap >= 0 && nodes < totalNodes && checks < totalChecks) {
      const r = solve(source, {
        maxMoves: cap,
        nodeLimit: Math.min(LIMITS.nodes, totalNodes - nodes),
        checkLimit: Math.min(200000000, totalChecks - checks),
      });
      nodes += r.nodes;
      checks += r.checks;
      trials.push({ cap, status: r.status, nodes: r.nodes, checks: r.checks, lowerBound: r.lowerBound });
      if (r.status === 'infeasible') {
        complete = true;
        status = points.length ? 'optimal' : 'infeasible';
        break;
      }
      if (r.status !== 'optimal') {
        if (r.placements) provisional = { objective: r.objective, placements: r.placements, cap };
        status = points.length ? 'partial' : provisional ? 'bounded' : 'unknown';
        break;
      }
      // A preference-optimal result, breaking ties by moves, cannot be dominated
      // even by solutions outside this cap: those necessarily move more meetings.
      points.push({ objective: r.objective, placements: r.placements, cap });
      cap = r.objective.moved - 1;
      if (cap < 0) {
        complete = true;
        status = 'optimal';
      } else status = 'partial';
    }
    return {
      format: 'slotmosaic-frontier',
      version: 1,
      scenario: source.name,
      status,
      complete,
      nodes,
      checks,
      points: points.reverse(),
      provisional,
      trials,
    };
  }
  return { solve, conflictCore, frontier };
}
