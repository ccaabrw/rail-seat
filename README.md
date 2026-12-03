# rail-seat

Query UK railway data for particular trains and view their seat reservations
as a graphical seat map – for example the direct GWR trains from **Taunton
(TAU) to London Paddington (PAD)**.

## Features

- **Saved queries** – create, run and delete journeys (origin, destination and
  optional operator). A "Taunton to Paddington (GWR direct)" query is created
  on first run. Only direct trains (trains that call at the destination) are listed.
- **Train list** – departures, expected time, arrival, platform and number of coaches.
- **Graphical seat map** – every coach and seat of the selected train, coloured
  by status (available / reserved / estimated occupied / unknown), first class
  coaches highlighted, window seats outlined. Click a seat to see which part of the
  journey it is reserved for, or highlight reservations starting at a given station.
- **Up to date** – refresh the seat map manually or automatically every 60 seconds.

## Running

Requires Node.js 18 or later. There are no npm dependencies.

```sh
npm start          # http://127.0.0.1:3000
npm test           # run the test suite
```

| Environment variable       | Description                                                          |
| -------------------------- | -------------------------------------------------------------------- |
| `PORT` / `HOST`            | Listen address (default `127.0.0.1:3000`)                            |
| `QUERIES_FILE`             | Where saved queries are stored (default `data/queries.json`)         |
| `RAILDATA_API_KEY`         | Rail Data Marketplace consumer key – enables live data               |
| `RAILDATA_BOARD_URL`       | LDBWS departure board API base URL (`.../LDBWS/api/20220120`)        |
| `RAILDATA_SERVICE_URL`     | LDBWS service details API base URL                                   |
| `RAILDATA_SERVICE_API_KEY` | Key for the service details product (defaults to `RAILDATA_API_KEY`) |
| `RAIL_DATA_PROVIDER`       | Set to `demo` to force simulated data                                |

## Data sources

- **Live (`darwin`)** – used when `RAILDATA_API_KEY` is set. Trains come from
  the National Rail Darwin *Live Departure Board* JSON API on the
  [Rail Data Marketplace](https://raildata.org.uk) (`GetDepBoardWithDetails`,
  filtered to trains calling at the destination) and the train formation from
  `GetServiceDetails`. Subscribe to the products on the marketplace and copy
  their URLs and consumer keys into the environment variables above.

  Individual seat reservations are **not** published in the open National Rail
  data feeds (they are held in the operators' reservation systems). Darwin does
  provide each coach's class and live *loading* percentage for operators that
  report it, so in live mode the seat map shows estimated occupancy per coach.
- **Demo (`demo`)** – used when no API key is configured. Produces deterministic,
  realistic timetables (e.g. Taunton → Castle Cary → Westbury → Pewsey →
  Reading → Paddington) and per-seat reservations, including the journey
  segment each reservation covers, so the whole application can be used offline.

New providers only need to implement `getServices({ from, to, operator, date })`
and `getSeatMap(serviceId)` (see `src/providers/`).

## API

| Method & path                               | Description                           |
| ------------------------------------------- | ------------------------------------- |
| `GET /api/config`                           | Data provider, stations and operators |
| `GET/POST /api/queries`                     | List / create saved queries           |
| `GET/PUT/DELETE /api/queries/:id`           | Read / update / delete a saved query  |
| `GET /api/queries/:id/trains?date=`         | Run a saved query                     |
| `GET /api/trains?from=&to=&operator=&date=` | Ad-hoc train search                   |
| `GET /api/seats?serviceId=`                 | Seat map for a train                  |
