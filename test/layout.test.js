'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCoach, defaultFormation, summarise, SEAT_STATUS } = require('../src/layout');

test('standard coach uses 2+2 seating with window seats on each side', () => {
  const coach = buildCoach({ letter: 'B', coachClass: 'Standard' });
  assert.equal(coach.coachClass, 'Standard');
  assert.equal(coach.seatsPerRow, 4);
  assert.equal(coach.seats.length, 76);
  assert.deepEqual(
    coach.seats.slice(0, 4).map((s) => [s.id, s.row, s.position, s.type]),
    [
      ['B1', 1, 0, 'window'],
      ['B2', 1, 1, 'aisle'],
      ['B3', 1, 2, 'aisle'],
      ['B4', 1, 3, 'window'],
    ],
  );
});

test('first class coach uses 2+1 seating', () => {
  const coach = buildCoach({ letter: 'A', coachClass: 'First', seatCount: 6 });
  assert.equal(coach.seatsPerRow, 3);
  assert.equal(coach.seats.length, 6);
  assert.equal(coach.seats[5].row, 2);
});

test('default formations put first class at the expected coaches', () => {
  assert.deepEqual(
    defaultFormation(5).map((c) => `${c.letter}:${c.coachClass}`),
    ['A:First', 'B:Standard', 'C:Standard', 'D:Standard', 'E:Standard'],
  );
  const ten = defaultFormation(10);
  assert.equal(ten.length, 10);
  assert.deepEqual(ten.filter((c) => c.coachClass === 'First').map((c) => c.letter), ['A', 'F']);
});

test('summarise counts seats by status', () => {
  const coach = buildCoach({ letter: 'A', coachClass: 'Standard', seatCount: 4 });
  coach.seats[0].status = SEAT_STATUS.RESERVED;
  coach.seats[1].status = SEAT_STATUS.OCCUPIED_ESTIMATE;
  coach.seats[2].status = SEAT_STATUS.UNKNOWN;
  assert.deepEqual(summarise([coach]), {
    total: 4,
    reserved: 1,
    available: 1,
    occupiedEstimate: 1,
    unknown: 1,
  });
});
