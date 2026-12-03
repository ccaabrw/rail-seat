'use strict';

const { createDemoProvider } = require('./demo');
const { createDarwinProvider, DEFAULT_BOARD_URL, DEFAULT_SERVICE_URL } = require('./darwin');

/** Choose a data provider from environment variables. */
function createProviderFromEnv(env = process.env) {
  if (env.RAIL_DATA_PROVIDER !== 'demo' && env.RAILDATA_API_KEY) {
    return createDarwinProvider({
      apiKey: env.RAILDATA_API_KEY,
      serviceApiKey: env.RAILDATA_SERVICE_API_KEY,
      boardUrl: env.RAILDATA_BOARD_URL || DEFAULT_BOARD_URL,
      serviceUrl: env.RAILDATA_SERVICE_URL || DEFAULT_SERVICE_URL,
    });
  }
  return createDemoProvider();
}

module.exports = { createProviderFromEnv, createDemoProvider, createDarwinProvider };
