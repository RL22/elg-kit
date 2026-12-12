/** Local demo server. Binds to 127.0.0.1 only. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Demo } from './demo.js';
import { RELEASE } from './fixtures.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public');

const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/request.js': ['request.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
  [RELEASE.path]: ['request.html', 'text/html'],
};

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new Error('Request too large');
  }
  return JSON.parse(body || '{}');
}

export async function startDemo(port = 4173) {
  let demo: Demo;
  let base = '';

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify(body));
  };

  const server = createServer(async (req, res) => {
    try {
      // Rejects DNS rebinding and cross-site writes.
      const host = req.headers.host ?? '';
      const { host: expected, port: boundPort } = new URL(base);
      if (req.method === 'GET' && host === `localhost:${boundPort}`) {
        res.writeHead(302, { location: base + (req.url ?? '/') });
        return res.end();
      }
      if (host !== expected) return send(res, 403, { error: 'Unknown host' });
      const url = new URL(req.url ?? '/', base);

      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (
          (origin && origin !== base) ||
          !req.headers['content-type']?.startsWith('application/json')
        ) {
          return send(res, 403, { error: 'Cross-site request refused' });
        }
        const input = await readJson(req);
        if (url.pathname === '/api/approve') {
          return send(res, 200, demo.approve(String(input.role), String(input.text ?? '')));
        }
        if (url.pathname === '/api/visits') return send(res, 200, await demo.simulateVisits());
        if (url.pathname === '/api/demo-request') {
          return send(res, 200, await demo.requestDemo(input));
        }
        if (url.pathname === '/api/reset') {
          demo = new Demo(base);
          return send(res, 200, {});
        }
        return send(res, 404, { error: 'Not found' });
      }

      if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });

      if (url.pathname.startsWith('/e/')) {
        const result = await demo.visit(url.href, req.headers['user-agent'] ?? '');
        res.writeHead(result.status, result.location ? { location: result.location } : {});
        return res.end();
      }
      if (url.pathname === '/api/state') return send(res, 200, await demo.state());

      const file = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : undefined;
      if (!file) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, {
        'content-type': `${file[1]}; charset=utf-8`,
        'content-security-policy':
          "default-src 'self'; img-src data:; style-src 'self' 'unsafe-inline'",
      });
      res.end(await readFile(path.join(PUBLIC_DIR, file[0])));
    } catch (err) {
      send(res, 400, { error: (err as Error).message });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  demo = new Demo(base);
  return { server, base };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { base } = await startDemo(Number(process.env.PORT) || 4173);
  console.log(`elg-kit demo (sample data, nothing is posted): ${base}`);
}
