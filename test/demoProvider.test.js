'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDemoProvider, parseServiceId } = require('../src/providers/demo');

const provider = createDemoProvider();

test('lists direct GWR trains from Taunton to Paddington', async () => {
  const { source, services } = await provider.getServices({
    from: 'tau',
    to: 'PAD',
    operator: 'GW',
    date: '2026-12-03',
  });
  assert.equal(source, 'demo');
  assert.ok(services.length > 10);
  const first = services[0];
  assert.equal(first.operatorCode, 'GW');
  assert.equal(first.operator, 'Great Western Railway');
  assert.equal(first.origin.crs, 'TAU');
  assert.equal(first.destination.crs, 'PAD');
  assert.equal(first.isDirect, true);
  assert.equal(first.callingPoints[0].crs, 'TAU');
  assert.equal(first.callingPoints.at(-1).crs, 'PAD');
  assert.ok(first.callingPoints.some((p) => p.crs === 'RDG'));
  assert.match(first.std, /^\d{2}:\d{2}$/);
  assert.ok([5, 10].includes(first.coachCount));
});

test('supports the reverse direction and intermediate stations', async () => {
  const { services } = await provider.getServices({ from: 'RDG', to: 'TAU', date: '2026-12-03' });
  const points = services[0].callingPoints.map((p) => p.crs);
  assert.deepEqual(points, ['RDG', 'PEW', 'WSB', 'CCY', 'TAU']);
});

test('rejects invalid input', async () => {
  await assert.rejects(provider.getServices({ from: 'TAUNTON', to: 'PAD' }), /Invalid station/);
  await assert.rejects(provider.getServices({ from: 'PAD', to: 'PAD' }), /must be different/);
  await assert.rejects(provider.getServices({ from: 'TAU', to: 'PAD', date: 'tomorrow' }), /Invalid date/);
});

test('returns a deterministic seat map with reservations', async () => {
  const { services } = await provider.getServices({ from: 'TAU', to: 'PAD', operator: 'GW', date: '2026-12-03' });
  const id = services[3].serviceId;
  assert.deepEqual(parseServiceId(id).from, 'TAU');

  const a = await provider.getSeatMap(id);
  const b = await provider.getSeatMap(id);
  assert.deepEqual(a.coaches, b.coaches);
  assert.equal(a.service.serviceId, id);
  assert.equal(a.coaches.length, services[3].coachCount);
  assert.ok(a.summary.reserved > 0);
  assert.equal(a.summary.reserved + a.summary.available, a.summary.total);

  const crs = new Set(a.service.callingPoints.map((p) => p.crs));
  for (const coach of a.coaches) {
    for (const seat of coach.seats.filter((s) => s.status === 'reserved')) {
      assert.ok(crs.has(seat.reservation.from));
      assert.ok(crs.has(seat.reservation.to));
      assert.notEqual(seat.reservation.from, seat.reservation.to);
    }
  }
});

test('unknown service IDs are rejected with 404', async () => {
  await assert.rejects(provider.getSeatMap('nope'), (err) => err.status === 404);
});
