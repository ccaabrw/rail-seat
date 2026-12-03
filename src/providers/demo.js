'use strict';

const { stationName, operatorName, normaliseCrs } = require('../stations');
const { buildCoach, defaultFormation, summarise, SEAT_STATUS } = require('../layout');

// Known routes for realistic demo data. Times are minutes after departure
// from the first station. Reverse direction is derived automatically.
const ROUTES = {
  'TAU-PAD': {
    operator: 'GW',
    stops: [
      ['TAU', 0],
      ['CCY', 19],
      ['WSB', 39],
      ['PEW', 62],
      ['RDG', 96],
      ['PAD', 122],
    ],
    departureMinutes: [5, 45],
    firstHour: 6,
    lastHour: 20,
  },
  'BRI-PAD': {
    operator: 'GW',
    stops: [
      ['BRI', 0],
      ['BTH', 12],
      ['CPM', 25],
      ['SWI', 42],
      ['RDG', 67],
      ['PAD', 95],
    ],
    departureMinutes: [0, 30],
    firstHour: 6,
    lastHour: 21,
  },
};

function hashString(str) {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTime(totalMinutes) {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function londonToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function normaliseDate(date) {
  if (date === undefined || date === null || date === '') return londonToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new Error(`Invalid date: ${date}`);
  }
  return date;
}

/** Find the route between two stations, if both are on a known route. */
function findRoute(from, to) {
  for (const [key, route] of Object.entries(ROUTES)) {
    for (const reverse of [false, true]) {
      let stops = route.stops;
      if (reverse) {
        const total = stops[stops.length - 1][1];
        stops = [...stops].reverse().map(([crs, t]) => [crs, total - t]);
      }
      const i = stops.findIndex(([crs]) => crs === from);
      const j = stops.findIndex(([crs]) => crs === to);
      if (i !== -1 && j !== -1 && i < j) {
        return { key, operator: route.operator, route, stops: stops.slice(i), fullStops: stops };
      }
    }
  }
  return null;
}

/** Generic route for station pairs we do not know about. */
function genericRoute(from, to) {
  const h = hashString(`${from}-${to}`);
  const duration = 30 + (h % 150);
  return {
    key: `${from}-${to}`,
    operator: null,
    route: { departureMinutes: [h % 60], firstHour: 6, lastHour: 21 },
    stops: [
      [from, 0],
      [to, duration],
    ],
    fullStops: [
      [from, 0],
      [to, duration],
    ],
  };
}

function buildTimetable(from, to, operator) {
  const found = findRoute(from, to) || genericRoute(from, to);
  const op = operator || found.operator || 'GW';
  const { route } = found;
  // Offset of the first requested station within the full route.
  const offset = found.stops[0][1];
  const toIdx = found.stops.findIndex(([crs]) => crs === to);
  const stops = found.stops.slice(0, toIdx + 1);
  const departures = [];
  for (let hour = route.firstHour; hour <= route.lastHour; hour++) {
    for (const minute of route.departureMinutes) {
      departures.push(hour * 60 + minute + offset);
    }
  }
  return { operator: op, stops: stops.map(([crs, t]) => [crs, t - offset]), departures };
}

function serviceIdFor({ from, to, date, departure, operator }) {
  return `DEMO_${from}_${to}_${date.replace(/-/g, '')}_${formatTime(departure).replace(':', '')}_${operator}`;
}

function parseServiceId(serviceId) {
  const m = /^DEMO_([A-Z]{3})_([A-Z]{3})_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})_([A-Z0-9]{2})$/.exec(
    String(serviceId),
  );
  if (!m) return null;
  return {
    from: m[1],
    to: m[2],
    date: `${m[3]}-${m[4]}-${m[5]}`,
    departure: Number(m[6]) * 60 + Number(m[7]),
    operator: m[8],
  };
}

function describeService({ from, to, date, departure, operator, stops }) {
  const serviceId = serviceIdFor({ from, to, date, departure, operator });
  const rng = mulberry32(hashString(`${serviceId}:formation`));
  const hour = Math.floor(departure / 60);
  const peak = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 18);
  const coachCount = rng() < (peak ? 0.7 : 0.3) ? 10 : 5;
  return {
    serviceId,
    date,
    operatorCode: operator,
    operator: operatorName(operator),
    origin: { crs: from, name: stationName(from) },
    destination: { crs: to, name: stationName(to) },
    std: formatTime(departure),
    etd: 'On time',
    sta: formatTime(departure + stops[stops.length - 1][1]),
    platform: null,
    isDirect: true,
    isCancelled: false,
    coachCount,
    callingPoints: stops.map(([crs, t]) => ({
      crs,
      name: stationName(crs),
      time: formatTime(departure + t),
    })),
  };
}

/**
 * Demo provider. Produces deterministic, realistic looking timetable and seat
 * reservation data so the application can be used without API credentials.
 */
function createDemoProvider() {
  return {
    name: 'demo',
    description: 'Simulated data (no API key configured)',

    async getServices({ from, to, operator, date } = {}) {
      const f = normaliseCrs(from);
      const t = normaliseCrs(to);
      if (f === t) throw new Error('Origin and destination must be different');
      const d = normaliseDate(date);
      const op = operator ? String(operator).toUpperCase() : null;
      if (op && !/^[A-Z0-9]{2}$/.test(op)) throw new Error(`Invalid operator code: ${operator}`);
      const timetable = buildTimetable(f, t, op);
      const services = timetable.departures.map((departure) =>
        describeService({
          from: f,
          to: t,
          date: d,
          departure,
          operator: timetable.operator,
          stops: timetable.stops,
        }),
      );
      return { source: 'demo', generatedAt: new Date().toISOString(), services };
    },

    async getSeatMap(serviceId) {
      const parsed = parseServiceId(serviceId);
      if (!parsed) {
        const err = new Error(`Unknown service: ${serviceId}`);
        err.status = 404;
        throw err;
      }
      const timetable = buildTimetable(parsed.from, parsed.to, parsed.operator);
      const service = describeService({ ...parsed, stops: timetable.stops });
      const rng = mulberry32(hashString(`${serviceId}:seats`));
      const hour = Math.floor(parsed.departure / 60);
      const peak = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 18);
      const baseLoad = (peak ? 0.65 : 0.4) + (rng() - 0.5) * 0.3;
      const points = service.callingPoints;

      const coaches = defaultFormation(service.coachCount).map(({ letter, coachClass }) => {
        const coach = buildCoach({ letter, coachClass });
        const load = Math.max(0, Math.min(0.95, baseLoad * (coach.coachClass === 'First' ? 0.6 : 1)));
        for (const seat of coach.seats) {
          if (rng() < load) {
            seat.status = SEAT_STATUS.RESERVED;
            if (points.length > 1) {
              // Most reservations cover the whole journey; some are partial.
              const fromIdx = rng() < 0.75 ? 0 : Math.floor(rng() * (points.length - 1));
              const toIdx =
                rng() < 0.75
                  ? points.length - 1
                  : fromIdx + 1 + Math.floor(rng() * (points.length - 1 - fromIdx));
              seat.reservation = {
                from: points[fromIdx].crs,
                fromName: points[fromIdx].name,
                to: points[toIdx].crs,
                toName: points[toIdx].name,
              };
            }
          }
        }
        return coach;
      });

      return {
        source: 'demo',
        generatedAt: new Date().toISOString(),
        service,
        coaches,
        summary: summarise(coaches),
        notes: [
          'Demo data: seat reservations are simulated. Configure a Rail Data Marketplace API key to see live train formation and coach loading.',
        ],
      };
    },
  };
}

module.exports = { createDemoProvider, parseServiceId, hashString, mulberry32, formatTime, findRoute };
