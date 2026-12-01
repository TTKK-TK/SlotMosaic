import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
};
const server = createServer(async (req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const raw = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const path = (raw.endsWith('/') ? raw + 'index.html' : raw).slice(1);
    if (
      !/^(?:index\.html|style\.css|mark\.svg|resilience\/(?:index\.html|style\.css|[\w-]+\.mjs)|web\/[\w-]+\.(?:mjs|wasm)|examples\/[\w-]+\.json|docs\/[\w-]+\.png)$/.test(
        path
      )
    )
      throw Error();
    const data = await readFile(resolve(root, path));
    res.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});
server.listen(Number(process.env.PORT || 4180), '127.0.0.1', () =>
  console.log('SlotMosaic: http://127.0.0.1:' + server.address().port)
);
