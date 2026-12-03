'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createApp } = require('../src/app');
const { createDemoProvider } = require('../src/providers/demo');
const { createQueryStore } = require('../src/queryStore');
const { createProviderFromEnv } = require('../src/providers');

async function startServer(t, store = createQueryStore()) {
  const server = http.createServer(createApp({ provider: createDemoProvider(), store }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (urlPath, options = {}) => {
    const res = await fetch(base + urlPath, options);
    const text = await res.text();
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: res.status, headers: res.headers, body };
  };
}

test('serves the web page and static assets', async (t) => {
  const request = await startServer(t);
  const page = await request('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.body, /Rail Seat/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await request('/app.js')).status, 200);
  assert.equal((await request('/styles.css')).status, 200);
  assert.equal((await request('/../package.json')).status, 404);
});

test('manages saved queries', async (t) => {
  const request = await startServer(t);
  const initial = await request('/api/queries');
  assert.equal(initial.status, 200);
  assert.equal(initial.body.length, 1);
  assert.deepEqual(
    [initial.body[0].from, initial.body[0].to, initial.body[0].operator],
    ['TAU', 'PAD', 'GW'],
  );

  const created = await request('/api/queries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'bri', to: 'pad', operator: '' }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.from, 'BRI');
  assert.equal(created.body.operator, null);
  assert.equal(created.body.name, 'Bristol Temple Meads to London Paddington');

  const updated = await request(`/api/queries/${created.body.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: 'Bristol', from: 'BRI', to: 'PAD', operator: 'GW' }),
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.operator, 'GW');

  const bad = await request('/api/queries', {
    method: 'POST',
    body: JSON.stringify({ from: 'X', to: 'PAD' }),
  });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Invalid station/);

  const invalidJson = await request('/api/queries', { method: 'POST', body: '{' });
  assert.equal(invalidJson.status, 400);

  assert.equal((await request(`/api/queries/${created.body.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await request(`/api/queries/${created.body.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await request('/api/queries')).body.length, 1);
});

test('runs a saved query and returns the seat map for a train', async (t) => {
  const request = await startServer(t);
  const [query] = (await request('/api/queries')).body;
  const trains = await request(`/api/queries/${query.id}/trains?date=2026-12-03`);
  assert.equal(trains.status, 200);
  assert.equal(trains.body.query.id, query.id);
  assert.ok(trains.body.services.length > 0);

  const serviceId = trains.body.services[0].serviceId;
  const seats = await request(`/api/seats?serviceId=${encodeURIComponent(serviceId)}`);
  assert.equal(seats.status, 200);
  assert.equal(seats.body.service.serviceId, serviceId);
  assert.ok(seats.body.coaches.length >= 5);
  assert.ok(seats.body.summary.total > 0);

  assert.equal((await request('/api/seats')).status, 400);
  assert.equal((await request('/api/seats?serviceId=missing')).status, 404);
});

test('ad-hoc train search validates parameters', async (t) => {
  const request = await startServer(t);
  const ok = await request('/api/trains?from=TAU&to=PAD&operator=GW&date=2026-12-03');
  assert.equal(ok.status, 200);
  assert.ok(ok.body.services.every((s) => s.operatorCode === 'GW'));
  assert.equal((await request('/api/trains?from=TAU')).status, 400);
  assert.equal((await request('/api/config')).body.provider, 'demo');
});

test('query store persists to disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rail-seat-'));
  const filePath = path.join(dir, 'nested', 'queries.json');
  const store = createQueryStore({ filePath });
  const added = store.add({ from: 'EXD', to: 'PAD', operator: 'GW' });
  const reloaded = createQueryStore({ filePath });
  assert.deepEqual(reloaded.get(added.id), added);
  assert.equal(reloaded.list().length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('provider is selected from the environment', () => {
  assert.equal(createProviderFromEnv({}).name, 'demo');
  assert.equal(createProviderFromEnv({ RAILDATA_API_KEY: 'k' }).name, 'darwin');
  assert.equal(createProviderFromEnv({ RAILDATA_API_KEY: 'k', RAIL_DATA_PROVIDER: 'demo' }).name, 'demo');
});

test('malformed request URLs are rejected without crashing the server', async (t) => {
  const request = await startServer(t);
  const handler = createApp({ provider: createDemoProvider(), store: createQueryStore() });
  const res = {
    status: null,
    writeHead(status) {
      this.status = status;
    },
    end() {},
  };
  await handler({ url: '//', method: 'GET' }, res);
  assert.equal(res.status, 400);
  assert.equal((await request('/api/config')).status, 200);
});
