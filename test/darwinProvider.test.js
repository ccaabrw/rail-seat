'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDarwinProvider, seatMapFromFormation } = require('../src/providers/darwin');

function fakeFetch(routes, calls = []) {
  return async (url, options) => {
    calls.push({ url, options });
    for (const [pattern, body] of routes) {
      if (url.includes(pattern)) {
        return { ok: true, status: 200, json: async () => body };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

const board = {
  locationName: 'Taunton',
  crs: 'TAU',
  trainServices: [
    {
      std: '08:05',
      etd: 'On time',
      platform: '2',
      operator: 'Great Western Railway',
      operatorCode: 'GW',
      serviceID: 'abc123/+=',
      origin: [{ locationName: 'Plymouth', crs: 'PLY' }],
      destination: [{ locationName: 'London Paddington', crs: 'PAD' }],
      formation: { coaches: [{ number: 'A', coachClass: 'First' }, { number: 'B', coachClass: 'Standard' }] },
      subsequentCallingPoints: [
        {
          callingPoint: [
            { locationName: 'Reading', crs: 'RDG', st: '09:40', et: 'On time' },
            { locationName: 'London Paddington', crs: 'PAD', st: '10:07', et: 'On time' },
          ],
        },
      ],
    },
    { std: '08:20', operatorCode: 'XC', serviceID: 'xc1', subsequentCallingPoints: [] },
  ],
};

test('getServices queries the departure board filtered to the destination', async () => {
  const calls = [];
  const provider = createDarwinProvider({
    apiKey: 'key',
    boardUrl: 'https://board.example',
    fetchImpl: fakeFetch([['GetDepBoardWithDetails/TAU', board]], calls),
  });
  const result = await provider.getServices({ from: 'TAU', to: 'PAD', operator: 'gw' });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/board\.example\/GetDepBoardWithDetails\/TAU\?/);
  assert.match(calls[0].url, /filterCrs=PAD/);
  assert.match(calls[0].url, /filterType=to/);
  assert.equal(calls[0].options.headers['x-apikey'], 'key');

  assert.equal(result.source, 'darwin');
  assert.equal(result.services.length, 1);
  const s = result.services[0];
  assert.equal(s.serviceId, 'abc123/+=');
  assert.equal(s.std, '08:05');
  assert.equal(s.sta, '10:07');
  assert.equal(s.coachCount, 2);
  assert.equal(s.trainOrigin.crs, 'PLY');
  assert.deepEqual(s.callingPoints.map((p) => p.crs), ['TAU', 'RDG', 'PAD']);
});

test('getSeatMap estimates seat occupancy from coach loading', async () => {
  const calls = [];
  const provider = createDarwinProvider({
    apiKey: 'key',
    serviceApiKey: 'service-key',
    serviceUrl: 'https://service.example',
    fetchImpl: fakeFetch(
      [
        [
          'GetServiceDetails/',
          {
            locationName: 'Taunton',
            crs: 'TAU',
            operator: 'Great Western Railway',
            operatorCode: 'GW',
            std: '08:05',
            formation: {
              coaches: [
                { number: 'A', coachClass: 'First', loading: 50, loadingSpecified: true },
                { number: 'B', coachClass: 'Standard' },
              ],
            },
          },
        ],
      ],
      calls,
    ),
  });
  const map = await provider.getSeatMap('abc123/+=');
  assert.equal(calls[0].url, 'https://service.example/GetServiceDetails/abc123%2F%2B%3D');
  assert.equal(calls[0].options.headers['x-apikey'], 'service-key');
  assert.equal(map.coaches.length, 2);
  const [a, b] = map.coaches;
  assert.equal(a.loading, 50);
  const occupied = a.seats.filter((s) => s.status === 'occupied-estimate').length;
  assert.equal(occupied, Math.round(a.seats.length / 2));
  assert.equal(a.seats.length - occupied, a.seats.filter((s) => s.status === 'available').length);
  assert.ok(b.seats.every((s) => s.status === 'unknown'));
  assert.ok(map.notes.length >= 1);
});

test('seat map falls back to a default layout without formation data', () => {
  const { coaches, hasFormation } = seatMapFromFormation(undefined);
  assert.equal(hasFormation, false);
  assert.equal(coaches.length, 5);
});

test('API failures are reported as upstream errors', async () => {
  const provider = createDarwinProvider({
    apiKey: 'key',
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }),
  });
  await assert.rejects(provider.getServices({ from: 'TAU', to: 'PAD' }), (err) => err.status === 502);
});

test('an API key is required', () => {
  assert.throws(() => createDarwinProvider({}), /API key/);
});
