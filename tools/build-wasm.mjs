import { spawnSync } from 'node:child_process';
import { chmod, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)),
  output = new URL('../web/solver.wasm', import.meta.url);
const args = [
  'c++',
  '-target',
  'wasm32-freestanding',
  '-std=c++20',
  '-O3',
  '-ffreestanding',
  '-fno-exceptions',
  '-fno-rtti',
  '-fno-builtin',
  '-nostdlib',
  '-Wl,--no-entry',
  '-Wl,--strip-all',
  '-Wl,--export-memory',
  '-Wl,--export=sm_input',
  '-Wl,--export=sm_output',
  '-Wl,--export=sm_solve',
  '-Wl,--export=sm_capped',
  'core/solver.cpp',
  '-o',
  'web/solver.wasm',
];
const result = spawnSync(process.env.ZIG_BIN || 'zig', args, {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
await chmod(output, 0o644);
const binary = await readFile(output),
  m = await WebAssembly.compile(binary);
if (WebAssembly.Module.imports(m).length) throw Error('Unexpected native runtime dependency');
console.log(binary.length + ' bytes; zero WASM imports');
