'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { STATIONS, OPERATORS } = require('./stations');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const STATIC_FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/styles.css': { file: 'styles.css', type: 'text/css; charset=utf-8' },
};
const MAX_BODY_BYTES = 10 * 1024;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(payload);
}

function sendError(res, err) {
  if (!err.status) return send(res, 500, { error: 'Internal server error' });
  return send(res, err.status, { error: err.message });
}

function clientError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(clientError('Request body too large', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(clientError('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/** Wrap validation errors thrown by providers/store as 400 responses. */
async function asClientErrors(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!err.status && /^(Invalid|Origin|Query|Unknown)/.test(err.message)) err.status = 400;
    throw err;
  }
}

function createApp({ provider, store }) {
  return async function handler(req, res) {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return send(res, 400, { error: 'Invalid URL' });
    }
    const { pathname } = url;
    try {
      if (req.method === 'GET' && STATIC_FILES[pathname]) {
        const { file, type } = STATIC_FILES[pathname];
        return send(res, 200, fs.readFileSync(path.join(PUBLIC_DIR, file)), type);
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        return send(res, 200, {
          provider: provider.name,
          providerDescription: provider.description,
          stations: STATIONS,
          operators: OPERATORS,
        });
      }

      if (pathname === '/api/queries') {
        if (req.method === 'GET') return send(res, 200, store.list());
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          return send(res, 201, await asClientErrors(() => store.add(body)));
        }
        return send(res, 405, { error: 'Method not allowed' });
      }

      const queryMatch = /^\/api\/queries\/([A-Za-z0-9-]+)(\/trains)?$/.exec(pathname);
      if (queryMatch) {
        const [, id, trains] = queryMatch;
        if (trains) {
          if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
          const query = store.get(id);
          if (!query) return send(res, 404, { error: 'Query not found' });
          const result = await asClientErrors(() =>
            provider.getServices({ ...query, date: url.searchParams.get('date') || undefined }),
          );
          return send(res, 200, { query, ...result });
        }
        if (req.method === 'GET') {
          const query = store.get(id);
          return query ? send(res, 200, query) : send(res, 404, { error: 'Query not found' });
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req);
          const updated = await asClientErrors(() => store.update(id, body));
          return updated ? send(res, 200, updated) : send(res, 404, { error: 'Query not found' });
        }
        if (req.method === 'DELETE') {
          return store.remove(id)
            ? send(res, 204, '')
            : send(res, 404, { error: 'Query not found' });
        }
        return send(res, 405, { error: 'Method not allowed' });
      }

      if (pathname === '/api/trains' && req.method === 'GET') {
        const p = url.searchParams;
        const result = await asClientErrors(() =>
          provider.getServices({
            from: p.get('from'),
            to: p.get('to'),
            operator: p.get('operator') || undefined,
            date: p.get('date') || undefined,
          }),
        );
        return send(res, 200, result);
      }

      if (pathname === '/api/seats' && req.method === 'GET') {
        const serviceId = url.searchParams.get('serviceId');
        if (!serviceId) throw clientError('serviceId is required');
        return send(res, 200, await provider.getSeatMap(serviceId));
      }

      return send(res, 404, { error: 'Not found' });
    } catch (err) {
      if (!err.status) console.error(err);
      return sendError(res, err);
    }
  };
}

module.exports = { createApp };
