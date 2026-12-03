'use strict';

// A small lookup of common stations (CRS code -> name). Any valid 3-letter
// CRS code is accepted by the API; this list is only used for display names
// and the station picker on the web page.
const STATIONS = {
  PAD: 'London Paddington',
  RDG: 'Reading',
  SWI: 'Swindon',
  CPM: 'Chippenham',
  BTH: 'Bath Spa',
  BRI: 'Bristol Temple Meads',
  BPW: 'Bristol Parkway',
  TAU: 'Taunton',
  CCY: 'Castle Cary',
  PEW: 'Pewsey',
  TVP: 'Tiverton Parkway',
  EXD: 'Exeter St Davids',
  NTA: 'Newton Abbot',
  TOT: 'Totnes',
  PLY: 'Plymouth',
  PNZ: 'Penzance',
  WSB: 'Westbury',
  CDF: 'Cardiff Central',
  NWP: 'Newport (South Wales)',
  SWA: 'Swansea',
  OXF: 'Oxford',
  DID: 'Didcot Parkway',
  CHM: 'Cheltenham Spa',
  GCR: 'Gloucester',
  EUS: 'London Euston',
  KGX: 'London Kings Cross',
  BHM: 'Birmingham New Street',
  MAN: 'Manchester Piccadilly',
  EDB: 'Edinburgh',
  YRK: 'York',
  LDS: 'Leeds',
};

// Operator (TOC) codes -> names.
const OPERATORS = {
  GW: 'Great Western Railway',
  XC: 'CrossCountry',
  SW: 'South Western Railway',
  VT: 'Avanti West Coast',
  GR: 'London North Eastern Railway',
  EM: 'East Midlands Railway',
  TP: 'TransPennine Express',
  AW: 'Transport for Wales',
};

function isValidCrs(code) {
  return typeof code === 'string' && /^[A-Za-z]{3}$/.test(code);
}

function normaliseCrs(code) {
  if (!isValidCrs(code)) {
    throw new Error(`Invalid station code: ${code}`);
  }
  return code.toUpperCase();
}

function stationName(crs) {
  return STATIONS[crs] || crs;
}

function operatorName(code) {
  return OPERATORS[code] || code;
}

module.exports = { STATIONS, OPERATORS, isValidCrs, normaliseCrs, stationName, operatorName };
