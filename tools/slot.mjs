import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createSolver } from '../web/solve.mjs';
import { verifySchedule } from '../web/model.mjs';
import { calendar, scheduleCSV } from '../web/export.mjs';
const help =
  'Usage: node tools/slot.mjs solve|core|frontier SCENARIO.json [--nodes 120000] [--checks 12000000] [--max-moves N] [--format json|csv|ics] [--first-day YYYY-MM-DD]\n       node tools/slot.mjs verify SCENARIO.json RESULT.json\n';
async function jsonFile(path) {
  const meta = await stat(path);
  if (!meta.isFile() || meta.size > 2 * 1024 * 1024)
    throw Error('Expected a local JSON file of at most 2 MiB.');
  return JSON.parse(await readFile(path, 'utf8'));
}
export async function run(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'max-moves': { type: 'string' },
      nodes: { type: 'string', default: '120000' },
      checks: { type: 'string', default: '12000000' },
      format: { type: 'string', default: 'json' },
      'first-day': { type: 'string' },
    },
  });
  if (values.help) return help;
  const [action, path, witness] = positionals;
  if (
    !['solve', 'core', 'verify', 'frontier'].includes(action) ||
    !path ||
    positionals.length !== (action === 'verify' ? 3 : 2)
  )
    throw Error(help);
  const source = await jsonFile(path);
  if (action === 'verify') {
    const result = await jsonFile(witness);
    const objective = verifySchedule(source, result.placements);
    if (
      result.objective &&
      (result.objective.moved !== objective.moved ||
        result.objective.preference !== objective.preference)
    )
      throw Error('The witness has mismatched objective totals.');
    return JSON.stringify({ feasible: true, objective }, null, 2) + '\n';
  }
  const kernel = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url)));
  const nodeLimit = Number(values.nodes),
    checkLimit = Number(values.checks);
  if (action === 'core') {
    if (values.format !== 'json') throw Error('A conflict core is exported as JSON.');
    return (
      JSON.stringify(kernel.conflictCore(source, { nodeLimit, totalChecks: checkLimit }), null, 2) + '\n'
    );
  }
  if (action === 'frontier') {
    if (values.format !== 'json') throw Error('The trade-off frontier is exported as JSON.');
    return (
      JSON.stringify(
        kernel.frontier(source, { totalNodes: nodeLimit, totalChecks: checkLimit }),
        null,
        2
      ) + '\n'
    );
  }
  const maxMoves = values['max-moves'] === undefined ? null : Number(values['max-moves']);
  const result = kernel.solve(source, { nodeLimit, checkLimit, maxMoves });
  if (values.format === 'json') return JSON.stringify(result, null, 2) + '\n';
  if (!result.placements) throw Error('This search has no feasible schedule to export.');
  if (values.format === 'csv') return scheduleCSV(source, result);
  if (values.format === 'ics') return calendar(source, result, { firstDay: values['first-day'] });
  throw Error('Choose json, csv or ics.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(await run(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
