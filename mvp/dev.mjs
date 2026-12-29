import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { makeHandler, memoryStore } from './lib/server.mjs';

const api = makeHandler(memoryStore());
const staticFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
]);
const port = Number(process.env.PORT || 4173);
createServer(async (request, response) => {
  try {
    const origin = 'http://' + request.headers.host;
    const url = new URL(request.url, origin);
    if (url.pathname === '/api/workspace') {
      const options = { method: request.method, headers: request.headers };
      if (request.method === 'POST') {
        options.body = Readable.toWeb(request);
        options.duplex = 'half';
      }
      const result = await api(new Request(url, options));
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(Buffer.from(await result.arrayBuffer()));
      return;
    }
    const file = staticFiles.get(url.pathname);
    if (!file) { response.writeHead(404).end('Not found'); return; }
    const [name, type] = file;
    response.writeHead(200, { 'content-type': type + '; charset=utf-8' });
    response.end(await readFile(new URL('public/' + name, import.meta.url)));
  } catch {
    response.writeHead(500).end('Internal error');
  }
}).listen(port, '127.0.0.1', () => console.log('ClearPath demo: http://localhost:' + port));
