'use strict';

const { stationName, operatorName, normaliseCrs } = require('../stations');
const { buildCoach, defaultFormation, summarise, SEAT_STATUS, COACH_LETTERS } = require('../layout');

// Rail Data Marketplace (https://raildata.org.uk) - National Rail "Live
// Departure Board" (LDBWS) JSON API. Each product on the marketplace has its
// own URL and consumer key, so both are configurable.
const DEFAULT_BOARD_URL =
  'https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120';
const DEFAULT_SERVICE_URL =
  'https://api1.raildata.org.uk/1010-service-details1_2/LDBWS/api/20220120';

function toArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function firstLocation(list) {
  const loc = toArray(list)[0];
  return loc ? { crs: loc.crs || null, name: loc.locationName || stationName(loc.crs) } : null;
}

function callingPointsOf(groups) {
  // subsequentCallingPoints is a list of groups (one per train portion).
  const group = toArray(groups)[0];
  return toArray(group && group.callingPoint).map((cp) => ({
    crs: cp.crs || null,
    name: cp.locationName || stationName(cp.crs),
    time: cp.st || null,
    expected: cp.et || cp.at || null,
  }));
}

function coachesFromFormation(formation) {
  return toArray(formation && formation.coaches)
    .map((c, idx) => ({
      letter: c.number || COACH_LETTERS[idx] || String(idx + 1),
      coachClass: c.coachClass,
      loading:
        c.loadingSpecified === false || c.loading === undefined || c.loading === null
          ? null
          : Number(c.loading),
    }));
}

/**
 * Build a seat map from LDBWS formation data. LDBWS provides the coach
 * formation and (for some operators) the percentage loading of each coach,
 * but not individual seat reservations, so seats are marked as estimated
 * occupancy proportional to the coach loading.
 */
function seatMapFromFormation(formation) {
  let coaches = coachesFromFormation(formation);
  const hasFormation = coaches.length > 0;
  if (!hasFormation) coaches = defaultFormation(5).map((c) => ({ ...c, loading: null }));
  const built = coaches.map(({ letter, coachClass, loading }) => {
    const coach = buildCoach({ letter, coachClass, status: SEAT_STATUS.UNKNOWN });
    coach.loading = Number.isFinite(loading) ? Math.max(0, Math.min(100, loading)) : null;
    if (coach.loading !== null) {
      const occupied = Math.round((coach.seats.length * coach.loading) / 100);
      // Spread the estimated occupied seats evenly through the coach.
      const step = occupied > 0 ? coach.seats.length / occupied : 0;
      const occupiedIdx = new Set();
      for (let k = 0; k < occupied; k++) occupiedIdx.add(Math.floor(k * step));
      coach.seats.forEach((seat, i) => {
        seat.status = occupiedIdx.has(i) ? SEAT_STATUS.OCCUPIED_ESTIMATE : SEAT_STATUS.AVAILABLE;
      });
    }
    return coach;
  });
  return { coaches: built, hasFormation };
}

function createDarwinProvider({
  apiKey,
  serviceApiKey,
  boardUrl = DEFAULT_BOARD_URL,
  serviceUrl = DEFAULT_SERVICE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!apiKey) throw new Error('An API key is required for the Darwin provider');

  async function getJson(url, key) {
    const res = await fetchImpl(url, {
      headers: { 'x-apikey': key, Accept: 'application/json' },
    });
    if (!res.ok) {
      const err = new Error(`Rail data API request failed with status ${res.status}`);
      err.status = res.status === 404 ? 404 : 502;
      throw err;
    }
    return res.json();
  }

  return {
    name: 'darwin',
    description: 'Live data from National Rail Darwin (Rail Data Marketplace)',

    async getServices({ from, to, operator } = {}) {
      const f = normaliseCrs(from);
      const t = normaliseCrs(to);
      if (f === t) throw new Error('Origin and destination must be different');
      const op = operator ? String(operator).toUpperCase() : null;
      const params = new URLSearchParams({
        numRows: '20',
        filterCrs: t,
        filterType: 'to',
        timeOffset: '0',
        timeWindow: '120',
      });
      const board = await getJson(
        `${boardUrl}/GetDepBoardWithDetails/${encodeURIComponent(f)}?${params}`,
        apiKey,
      );
      const services = toArray(board && board.trainServices)
        .filter((s) => !op || s.operatorCode === op)
        .map((s) => {
          const points = callingPointsOf(s.subsequentCallingPoints);
          const idx = points.findIndex((p) => p.crs === t);
          const route = idx === -1 ? points : points.slice(0, idx + 1);
          const arrival = idx === -1 ? null : points[idx];
          const coachCount =
            coachesFromFormation(s.formation).length || (s.length ? Number(s.length) : null);
          return {
            serviceId: s.serviceID,
            operatorCode: s.operatorCode || null,
            operator: s.operator || operatorName(s.operatorCode),
            origin: { crs: f, name: (board && board.locationName) || stationName(f) },
            destination: { crs: t, name: stationName(t) },
            trainOrigin: firstLocation(s.origin),
            trainDestination: firstLocation(s.destination),
            std: s.std || null,
            etd: s.etd || null,
            sta: arrival ? arrival.time : null,
            platform: s.platform || null,
            // The board is filtered to trains calling at the destination,
            // so every service listed is a direct train.
            isDirect: true,
            isCancelled: Boolean(s.isCancelled),
            coachCount,
            callingPoints: [{ crs: f, name: stationName(f), time: s.std || null }, ...route],
          };
        });
      return { source: 'darwin', generatedAt: new Date().toISOString(), services };
    },

    async getSeatMap(serviceId) {
      if (!serviceId || typeof serviceId !== 'string') {
        const err = new Error('A service ID is required');
        err.status = 400;
        throw err;
      }
      const details = await getJson(
        `${serviceUrl}/GetServiceDetails/${encodeURIComponent(serviceId)}`,
        serviceApiKey || apiKey,
      );
      const { coaches, hasFormation } = seatMapFromFormation(details && details.formation);
      const crs = details && details.crs;
      const service = {
        serviceId,
        operatorCode: details.operatorCode || null,
        operator: details.operator || operatorName(details.operatorCode),
        origin: { crs: crs || null, name: details.locationName || stationName(crs) },
        std: details.std || null,
        etd: details.etd || null,
        platform: details.platform || null,
        isCancelled: Boolean(details.isCancelled),
        coachCount: coaches.length,
        callingPoints: [
          { crs, name: details.locationName || stationName(crs), time: details.std || null },
          ...callingPointsOf(details.subsequentCallingPoints),
        ],
      };
      const notes = [
        'Individual seat reservations are not published by the open National Rail data feeds. ' +
          'Seats are shown as estimated occupancy based on the live coach loading reported by Darwin.',
      ];
      if (!hasFormation) {
        notes.push('No formation data is available for this service; a default layout is shown.');
      } else if (coaches.every((c) => c.loading === null)) {
        notes.push('The operator has not reported coach loading for this service.');
      }
      return {
        source: 'darwin',
        generatedAt: new Date().toISOString(),
        service,
        coaches,
        summary: summarise(coaches),
        notes,
      };
    },
  };
}

module.exports = {
  createDarwinProvider,
  seatMapFromFormation,
  coachesFromFormation,
  DEFAULT_BOARD_URL,
  DEFAULT_SERVICE_URL,
};
