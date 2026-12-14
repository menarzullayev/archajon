import { createServer, type Server } from 'node:http';

export function startHealth(port: number, status: () => Promise<Record<string, unknown>>): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    status().then(
      (s) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, ...s })),
      () => res.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false })),
    );
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
