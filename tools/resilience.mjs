#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createSolver } from '../web/solve.mjs';
import { analyzeResilience, resilienceCSV } from '../web/resilience.mjs';

const help = `Usage: node tools/resilience.mjs SCENARIO.json|- [--format json|csv]
       [--nodes 30000] [--checks 1000000] [--total-nodes 1000000] [--total-checks 24000000]
Each trial independently closes one open room period; the initial plan also consumes budget.
Read a local JSON file or standard input (2 MiB maximum). Ctrl+C cancels the sweep.
`;
async function readSource(path) {
  if (path !== '-') {
    const info = await stat(path);
    if (!info.isFile() || info.size > 2 * 1024 * 1024)
      throw Error('Expected a regular JSON file up to 2 MiB.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of path === '-' ? process.stdin : createReadStream(path)) {
    length += chunk.length;
    if (length > 2 * 1024 * 1024) throw RangeError('Scenario exceeds 2 MiB.');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
}
export async function* runResilience(argv, signal) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      format: { type: 'string', default: 'json' },
      nodes: { type: 'string' },
      checks: { type: 'string' },
      'total-nodes': { type: 'string' },
      'total-checks': { type: 'string' },
    },
  });
  if (values.help) {
    yield help;
    return;
  }
  if (positionals.length !== 1 || !['csv', 'json'].includes(values.format)) throw Error(help.trim());
  const limits = { signal };
  for (const [cli, key] of [
    ['nodes', 'nodeLimit'],
    ['checks', 'checkLimit'],
    ['total-nodes', 'totalNodes'],
    ['total-checks', 'totalChecks'],
  ]) {
    if (values[cli] !== undefined) limits[key] = Number(values[cli]);
  }
  const source = await readSource(positionals[0]);
  const kernel = await createSolver(await readFile(new URL('../web/solver.wasm', import.meta.url)));
  const report = await analyzeResilience(source, kernel, limits);
  if (values.format === 'csv') yield* resilienceCSV(report);
  else yield JSON.stringify(report, null, 2) + '\n';
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const ac = new AbortController(),
    interrupt = () => ac.abort();
  process.once('SIGINT', interrupt);
  try {
    await pipeline(Readable.from(runResilience(process.argv.slice(2), ac.signal)), process.stdout);
  } catch (e) {
    if (e.code !== 'EPIPE') {
      console.error(e.name === 'AbortError' ? 'Sweep cancelled.' : e.message);
      process.exitCode = e.name === 'AbortError' ? 130 : 2;
    }
  } finally {
    process.removeListener('SIGINT', interrupt);
  }
}
