'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normaliseCrs, stationName } = require('./stations');

const DEFAULT_QUERIES = [
  { name: 'Taunton to Paddington (GWR direct)', from: 'TAU', to: 'PAD', operator: 'GW' },
];

function validateQuery(input) {
  if (!input || typeof input !== 'object') throw new Error('Query must be an object');
  const from = normaliseCrs(input.from);
  const to = normaliseCrs(input.to);
  if (from === to) throw new Error('Origin and destination must be different');
  let operator = null;
  if (input.operator !== undefined && input.operator !== null && input.operator !== '') {
    operator = String(input.operator).toUpperCase();
    if (!/^[A-Z0-9]{2}$/.test(operator)) throw new Error(`Invalid operator code: ${input.operator}`);
  }
  let name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : '';
  if (!name) name = `${stationName(from)} to ${stationName(to)}${operator ? ` (${operator})` : ''}`;
  return { name, from, to, operator };
}

/**
 * Saved train queries, persisted to a JSON file. If no file path is given
 * the queries are only kept in memory.
 */
function createQueryStore({ filePath } = {}) {
  let queries;

  function load() {
    if (queries) return queries;
    if (filePath && fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      queries = Array.isArray(parsed) ? parsed : [];
    } else {
      queries = DEFAULT_QUERIES.map((q) => ({
        id: crypto.randomUUID(),
        ...validateQuery(q),
        createdAt: new Date().toISOString(),
      }));
      save();
    }
    return queries;
  }

  function save() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(queries, null, 2));
  }

  return {
    list() {
      return load().map((q) => ({ ...q }));
    },
    get(id) {
      const q = load().find((item) => item.id === id);
      return q ? { ...q } : null;
    },
    add(input) {
      const query = { id: crypto.randomUUID(), ...validateQuery(input), createdAt: new Date().toISOString() };
      load().push(query);
      save();
      return { ...query };
    },
    update(id, input) {
      const list = load();
      const idx = list.findIndex((item) => item.id === id);
      if (idx === -1) return null;
      list[idx] = { ...list[idx], ...validateQuery(input) };
      save();
      return { ...list[idx] };
    },
    remove(id) {
      const list = load();
      const idx = list.findIndex((item) => item.id === id);
      if (idx === -1) return false;
      list.splice(idx, 1);
      save();
      return true;
    },
  };
}

module.exports = { createQueryStore, validateQuery };
