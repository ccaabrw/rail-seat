'use strict';

const http = require('node:http');
const path = require('node:path');
const { createApp } = require('./src/app');
const { createProviderFromEnv } = require('./src/providers');
const { createQueryStore } = require('./src/queryStore');

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
const provider = createProviderFromEnv();
const store = createQueryStore({
  filePath: process.env.QUERIES_FILE || path.join(__dirname, 'data', 'queries.json'),
});

http.createServer(createApp({ provider, store })).listen(port, host, () => {
  console.log(`rail-seat listening on http://${host}:${port} (data provider: ${provider.name})`);
});
