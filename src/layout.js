'use strict';

// Approximate seating templates used to draw the seat map. Real seat
// numbering differs between train classes; these templates are modelled on
// GWR Intercity Express Train (Class 800/802) coaches.
const COACH_TEMPLATES = {
  First: { seatsPerRow: 3, seatCount: 45 }, // 2+1 seating
  Standard: { seatsPerRow: 4, seatCount: 76 }, // 2+2 seating
  Mixed: { seatsPerRow: 4, seatCount: 60 },
};

// Coach letters used on GWR IETs (the letter I is not used).
const COACH_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M'];

const SEAT_STATUS = Object.freeze({
  RESERVED: 'reserved',
  AVAILABLE: 'available',
  OCCUPIED_ESTIMATE: 'occupied-estimate',
  UNKNOWN: 'unknown',
});

function normaliseCoachClass(value) {
  const v = String(value || '').toLowerCase();
  if (v.startsWith('first')) return 'First';
  if (v.startsWith('mixed') || v.includes('composite')) return 'Mixed';
  return 'Standard';
}

/**
 * Build the seats for one coach.
 * Seats are numbered from 1 and laid out in rows; each seat records whether
 * it is a window or aisle seat so the UI can draw it in the right place.
 */
function buildCoach({ letter, coachClass, seatCount, status = SEAT_STATUS.AVAILABLE }) {
  const cls = normaliseCoachClass(coachClass);
  const template = COACH_TEMPLATES[cls];
  const count = Number.isInteger(seatCount) && seatCount > 0 ? seatCount : template.seatCount;
  const perRow = template.seatsPerRow;
  const seats = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / perRow) + 1;
    const position = i % perRow;
    const window = position === 0 || position === perRow - 1;
    seats.push({
      id: `${letter}${i + 1}`,
      number: i + 1,
      row,
      position,
      type: window ? 'window' : 'aisle',
      status,
    });
  }
  return { letter, coachClass: cls, seatsPerRow: perRow, seats };
}

/**
 * Default formation for a train with the given number of coaches.
 * 5-car: first class in coach A. 10-car (2 x 5-car units): first class in
 * coaches A and F. 9-car: first class in coaches A and B.
 */
function defaultFormation(coachCount = 5) {
  const firstClass = coachCount === 9 ? ['A', 'B'] : coachCount >= 10 ? ['A', 'F'] : ['A'];
  return COACH_LETTERS.slice(0, coachCount).map((letter) => ({
    letter,
    coachClass: firstClass.includes(letter) ? 'First' : 'Standard',
  }));
}

function summarise(coaches) {
  const summary = { total: 0, reserved: 0, available: 0, occupiedEstimate: 0, unknown: 0 };
  for (const coach of coaches) {
    for (const seat of coach.seats) {
      summary.total++;
      if (seat.status === SEAT_STATUS.RESERVED) summary.reserved++;
      else if (seat.status === SEAT_STATUS.AVAILABLE) summary.available++;
      else if (seat.status === SEAT_STATUS.OCCUPIED_ESTIMATE) summary.occupiedEstimate++;
      else summary.unknown++;
    }
  }
  return summary;
}

module.exports = {
  COACH_TEMPLATES,
  COACH_LETTERS,
  SEAT_STATUS,
  normaliseCoachClass,
  buildCoach,
  defaultFormation,
  summarise,
};
