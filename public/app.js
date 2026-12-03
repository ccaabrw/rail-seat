'use strict';

(function main() {
  const state = {
    config: null,
    queries: [],
    activeQueryId: null,
    services: [],
    activeServiceId: null,
    seatMap: null,
    refreshTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'className') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style') Object.assign(node.style, value);
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children) node.append(child);
    return node;
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    if (res.status === 204) return null;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    return body;
  }

  function stationLabel(crs) {
    const name = state.config && state.config.stations[crs];
    return name ? `${name} (${crs})` : crs;
  }

  // ---- Saved queries -------------------------------------------------------

  function renderQueries() {
    const list = $('query-list');
    list.replaceChildren();
    if (!state.queries.length) {
      list.append(el('li', { text: 'No saved queries yet.' }));
      return;
    }
    for (const q of state.queries) {
      const operator = q.operator
        ? (state.config.operators[q.operator] || q.operator)
        : 'Any operator';
      list.append(
        el('li', { className: q.id === state.activeQueryId ? 'active' : '' }, [
          el('div', { className: 'q-text' }, [
            el('strong', { text: q.name }),
            el('small', { text: `${stationLabel(q.from)} → ${stationLabel(q.to)} · ${operator}` }),
          ]),
          el('button', { type: 'button', text: 'Show trains', onclick: () => selectQuery(q.id) }),
          el('button', {
            type: 'button',
            className: 'secondary',
            text: 'Delete',
            'aria-label': `Delete ${q.name}`,
            onclick: () => deleteQuery(q.id),
          }),
        ]),
      );
    }
  }

  async function loadQueries() {
    state.queries = await api('/api/queries');
    renderQueries();
  }

  async function deleteQuery(id) {
    await api(`/api/queries/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (state.activeQueryId === id) {
      state.activeQueryId = null;
      $('trains-table').hidden = true;
      $('trains-status').textContent = 'Select a saved query to list trains.';
    }
    await loadQueries();
  }

  $('query-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const data = Object.fromEntries(new FormData(form).entries());
    $('form-error').textContent = '';
    try {
      const created = await api('/api/queries', { method: 'POST', body: JSON.stringify(data) });
      form.reset();
      await loadQueries();
      await selectQuery(created.id);
    } catch (err) {
      $('form-error').textContent = err.message;
    }
  });

  // ---- Trains --------------------------------------------------------------

  async function selectQuery(id) {
    state.activeQueryId = id;
    renderQueries();
    await loadTrains();
  }

  async function loadTrains() {
    const query = state.queries.find((q) => q.id === state.activeQueryId);
    if (!query) return;
    $('trains-title').textContent = `Trains: ${query.name}`;
    $('trains-status').textContent = 'Loading trains…';
    $('trains-table').hidden = true;
    const date = $('date').value;
    try {
      const params = date ? `?date=${encodeURIComponent(date)}` : '';
      const result = await api(`/api/queries/${encodeURIComponent(query.id)}/trains${params}`);
      state.services = result.services;
      renderTrains();
    } catch (err) {
      $('trains-status').textContent = `Could not load trains: ${err.message}`;
    }
  }

  function renderTrains() {
    const tbody = $('trains-table').querySelector('tbody');
    tbody.replaceChildren();
    if (!state.services.length) {
      $('trains-status').textContent = 'No direct trains found for this query.';
      return;
    }
    $('trains-status').textContent = `${state.services.length} direct train(s) found.`;
    for (const s of state.services) {
      const classes = [];
      if (s.serviceId === state.activeServiceId) classes.push('selected');
      if (s.isCancelled) classes.push('cancelled');
      tbody.append(
        el('tr', { className: classes.join(' ') }, [
          el('td', { text: s.std || '' }),
          el('td', { text: s.etd || '' }),
          el('td', { text: s.sta || '' }),
          el('td', { text: s.operator || s.operatorCode || '' }),
          el('td', { text: s.platform || '–' }),
          el('td', { text: s.coachCount ? String(s.coachCount) : '?' }),
          el('td', {}, [
            el('button', { type: 'button', text: 'Seats', onclick: () => selectService(s.serviceId) }),
          ]),
        ]),
      );
    }
    $('trains-table').hidden = false;
  }

  $('date').addEventListener('change', () => loadTrains());

  // ---- Seat map ------------------------------------------------------------

  async function selectService(serviceId) {
    state.activeServiceId = serviceId;
    renderTrains();
    $('refresh-seats').disabled = false;
    await loadSeats();
  }

  async function loadSeats() {
    if (!state.activeServiceId) return;
    $('seats-status').textContent = 'Loading seat reservations…';
    try {
      state.seatMap = await api(`/api/seats?serviceId=${encodeURIComponent(state.activeServiceId)}`);
      renderSeatMap();
      $('seats-status').textContent = `Updated ${new Date(state.seatMap.generatedAt).toLocaleTimeString()}`;
    } catch (err) {
      $('seats-status').textContent = `Could not load seats: ${err.message}`;
    }
  }

  function describeSeat(seat, coach) {
    const parts = [`Coach ${coach.letter}, seat ${seat.number} (${coach.coachClass}, ${seat.type})`];
    if (seat.status === 'reserved') {
      parts.push(
        seat.reservation
          ? `Reserved ${seat.reservation.fromName} → ${seat.reservation.toName}`
          : 'Reserved',
      );
    } else if (seat.status === 'occupied-estimate') {
      parts.push('Likely occupied (estimated from coach loading)');
    } else if (seat.status === 'unknown') {
      parts.push('Reservation status unknown');
    } else {
      parts.push('Available');
    }
    return parts.join(' – ');
  }

  function renderSummary(summary) {
    const items = [
      ['Seats', summary.total],
      ['Reserved', summary.reserved],
      ['Available', summary.available],
    ];
    if (summary.occupiedEstimate) items.push(['Occupied (est.)', summary.occupiedEstimate]);
    if (summary.unknown) items.push(['Unknown', summary.unknown]);
    const used = summary.reserved + summary.occupiedEstimate;
    if (summary.total) items.push(['Full', `${Math.round((used / summary.total) * 100)}%`]);
    $('summary').replaceChildren(
      ...items.map(([label, value]) => el('div', {}, [el('strong', { text: String(value) }), label])),
    );
  }

  function renderSegmentFilter(points) {
    const select = $('segment-filter');
    const previous = select.value;
    select.replaceChildren(el('option', { value: '', text: 'All stations' }));
    for (const p of points) {
      if (p.crs) select.append(el('option', { value: p.crs, text: p.name || p.crs }));
    }
    select.value = points.some((p) => p.crs === previous) ? previous : '';
  }

  function renderCoach(coach, filter) {
    const perRow = coach.seatsPerRow;
    const aisleAfter = perRow === 3 ? 0 : Math.floor(perRow / 2) - 1;
    const seatsGrid = el('div', { className: 'seats' });
    for (const seat of coach.seats) {
      const gridRow = seat.position + (seat.position > aisleAfter ? 2 : 1);
      const classes = ['seat', seat.status];
      if (seat.type === 'window') classes.push('window');
      if (filter && !(seat.reservation && seat.reservation.from === filter)) classes.push('dim');
      const node = el('button', {
        type: 'button',
        className: classes.join(' '),
        title: describeSeat(seat, coach),
        'aria-label': describeSeat(seat, coach),
        style: { gridRow: String(gridRow), gridColumn: String(seat.row) },
        onclick: () => {
          document.querySelectorAll('.seat.selected').forEach((n) => n.classList.remove('selected'));
          node.classList.add('selected');
          $('seat-detail').textContent = describeSeat(seat, coach);
        },
      });
      seatsGrid.append(node);
    }
    seatsGrid.append(el('div', { className: 'aisle', style: { gridRow: String(aisleAfter + 2), gridColumn: '1' } }));

    const used = coach.seats.filter((s) => s.status === 'reserved' || s.status === 'occupied-estimate').length;
    const pct = coach.loading !== undefined && coach.loading !== null
      ? coach.loading
      : Math.round((used / coach.seats.length) * 100);
    const known = coach.seats.some((s) => s.status !== 'unknown');
    return el('div', { className: `coach ${coach.coachClass.toLowerCase()}` }, [
      el('div', { className: 'coach-header' }, [
        el('span', { className: 'letter', text: coach.letter }),
        el('span', { text: coach.coachClass === 'First' ? '1st' : coach.coachClass === 'Mixed' ? '1st/Std' : 'Std' }),
        el('span', { text: known ? `${pct}% full` : 'no data' }),
      ]),
      el('div', { className: 'coach-bar' }, [el('span', { style: { width: `${known ? pct : 0}%` } })]),
      seatsGrid,
    ]);
  }

  function renderSeatMap() {
    const map = state.seatMap;
    const s = map.service;
    $('seats-title').textContent = `Seat map: ${s.std || ''} ${s.operator || ''}`.trim();
    $('service-route').textContent = (s.callingPoints || [])
      .map((p) => `${p.name || p.crs}${p.time ? ` ${p.time}` : ''}`)
      .join(' → ');
    renderSummary(map.summary);
    renderSegmentFilter(s.callingPoints || []);
    const filter = $('segment-filter').value;
    $('train').replaceChildren(...map.coaches.map((c) => renderCoach(c, filter)));
    $('notes').replaceChildren(...(map.notes || []).map((n) => el('li', { text: n })));
    $('seat-detail').textContent = '';
    $('seats-content').hidden = false;
  }

  $('segment-filter').addEventListener('change', () => state.seatMap && renderSeatMap());
  $('refresh-seats').addEventListener('click', () => loadSeats());
  $('auto-refresh').addEventListener('change', (event) => {
    clearInterval(state.refreshTimer);
    state.refreshTimer = event.target.checked ? setInterval(loadSeats, 60000) : null;
  });

  // ---- Initialisation -------------------------------------------------------

  async function init() {
    state.config = await api('/api/config');
    $('provider').textContent = state.config.providerDescription;
    $('stations').replaceChildren(
      ...Object.entries(state.config.stations).map(([crs, name]) =>
        el('option', { value: crs, text: name }),
      ),
    );
    $('operator-select').append(
      ...Object.entries(state.config.operators).map(([code, name]) =>
        el('option', { value: code, text: `${name} (${code})` }),
      ),
    );
    if (state.config.provider !== 'demo') {
      // Live boards only cover the next couple of hours.
      $('date').disabled = true;
      $('date').title = 'Live data only covers trains departing in the next two hours';
    }
    await loadQueries();
    if (state.queries.length) await selectQuery(state.queries[0].id);
  }

  init().catch((err) => {
    $('trains-status').textContent = `Failed to start: ${err.message}`;
  });
})();
