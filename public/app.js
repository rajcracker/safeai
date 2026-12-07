const get = (id) => document.getElementById(id);
const form = get('filters');
const select = get('service');
const from = get('from');
const to = get('to');
const search = get('search');
const status = get('status');
const canvas = get('chart');
const tooltip = get('tooltip');
const context = canvas.getContext('2d');
const number = new Intl.NumberFormat('en-US');
const shortNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dateRange = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const formatDate = (date) => shortDate.format(new Date(date));
const percent = (rate) => rate === null ? '—' : rate.toFixed(2) + '%';
const points = (value) => (value > 0 ? '+' : '') + (Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2)) + ' pp';
const set = (id, value) => { get(id).textContent = value; };
let data;
let metric = 'rate';
let highlight = null;
let chartLayout;
let activeRequest;

function element(tag, value, className) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (value !== undefined) item.textContent = value;
  return item;
}

function serviceButton(service) {
  const button = element('button', service.name, 'service-link');
  button.type = 'button';
  button.setAttribute('aria-label', 'Show ' + service.name + ' only');
  button.addEventListener('click', () => {
    select.value = service.id;
    from.value = data.filters.from;
    to.value = data.filters.to;
    search.value = '';
    select.focus();
    load(new URLSearchParams(new FormData(form)));
  });
  return button;
}

async function load(params = new URLSearchParams()) {
  activeRequest?.abort();
  const request = new AbortController();
  activeRequest = request;
  status.classList.remove('error');
  status.hidden = true;
  if (!data) {
    status.textContent = 'Loading service usage…';
    status.hidden = false;
  }
  get('dashboard').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/usage?' + params, { signal: request.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (request.signal.aborted) return;
    if (!data) {
      for (const item of result.catalog) select.add(new Option(item.name, item.id));
      for (const input of [from, to]) {
        input.min = result.bounds.from;
        input.max = result.bounds.to;
      }
    }
    data = result;
    select.value = data.filters.service;
    from.value = data.filters.from;
    to.value = data.filters.to;
    search.value = data.filters.q;
    highlight = null;
    status.hidden = true;
    get('dashboard').hidden = false;
    render();
  } catch (error) {
    if (request.signal.aborted) return;
    status.textContent = (data ? 'Showing the last loaded results. ' : '') + (error.message || 'Could not load usage.');
    status.hidden = false;
    status.classList.add('error');
  } finally {
    if (activeRequest === request) get('dashboard').setAttribute('aria-busy', 'false');
  }
}

function render() {
  const { summary, coverage, quality, services, alerts, filters, days } = data;
  const size = services.length;
  set('coverage', coverage.expected ? number.format(coverage.observed) + ' / ' +
    number.format(coverage.expected) + ' service-days reported' : '');
  get('coverage').hidden = !coverage.expected;
  set('requests', coverage.observed ? number.format(summary.requests) : '—');
  set('requests-detail', size ? days + ' days · ' + size + ' ' + (size === 1 ? 'service' : 'services') : 'No matching services');
  set('failure-rate', percent(summary.rate));
  set('failures-detail', coverage.observed ? number.format(summary.failures) + ' failed requests' : 'No reporting days');
  set('review-count', summary.compared ? summary.review : '—');
  set('review-detail', summary.compared ? summary.compared + ' of ' + size + ' services had enough data to compare' : 'No eligible 7-day comparison');
  set('range-label', dateRange.formatRange(new Date(filters.from), new Date(filters.to)));
  get('alerts').replaceChildren(...alerts.map((item) => {
    const card = element('li');
    const head = element('div', undefined, 'alert-head');
    head.append(serviceButton(item), element('span', points(item.comparison.change), 'change'));
    card.append(head, element('p', percent(item.comparison.recentRate) + ' latest week · ' +
      percent(item.comparison.previousRate) + ' prior week'));
    return card;
  }));
  get('alert-empty').hidden = alerts.length > 0;
  set('alert-empty', summary.compared ? 'No eligible services crossed the review threshold.' :
    'A comparison needs 14 days in the selected range and enough reporting in both weeks.');
  set('service-count', size + ' ' + (size === 1 ? 'service' : 'services') + ' · highest-priority first');
  get('table-empty').hidden = size > 0;
  get('service-rows').replaceChildren(...services.map((item) => {
    const row = element('tr');
    const title = element('th');
    title.scope = 'row';
    title.append(serviceButton(item), element('span', item.area, 'team'));
    row.append(title);
    const values = [
      item.observedDays ? number.format(item.requests) : '—',
      item.observedDays ? number.format(item.failures) : '—',
      percent(item.rate),
      item.comparison ? points(item.comparison.change) : '—',
      item.observedDays + ' / ' + days,
    ];
    for (const [index, value] of values.entries()) {
      const cell = element('td', undefined, 'numeric');
      cell.append(index === 3 && item.flagged ? element('span', value, 'change') : value);
      row.append(cell);
    }
    return row;
  }));
  set('quality', 'Across the demo dataset, ingestion skipped ' + quality.invalid + ' invalid rows and ' +
    quality.duplicates + ' duplicate rows, and excluded ' + quality.conflicts + ' conflicting service-day.');
  drawChart();
}

function chartValue(day) {
  return day.observed ? day[metric] : null;
}

function drawChart() {
  if (!data) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const series = data.series;
  const values = series.map(chartValue);
  const largest = Math.max(0, ...values);
  const interval = largest / 4;
  const magnitude = 10 ** Math.floor(Math.log10(interval || 0.25));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * magnitude >= interval) ?? 10) * magnitude;
  const top = 12;
  const left = 47;
  const right = width - 21;
  const bottom = height - 26;
  const x = (index) => series.length === 1 ? (left + right) / 2 : left + (right - left) * index / (series.length - 1);
  const y = (value) => bottom - value / (step * 4) * (bottom - top);
  chartLayout = { left, right, x };
  context.font = '12px "Segoe UI", sans-serif';
  context.textBaseline = 'middle';
  context.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const value = i * step;
    context.strokeStyle = '#ebe8f1';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left, y(value));
    context.lineTo(right, y(value));
    context.stroke();
    context.fillStyle = '#6b647b';
    context.fillText(metric === 'rate' ? Number(value.toFixed(2)) + '%' : shortNumber.format(value), left - 8, y(value));
  }
  const ticks = Math.min(series.length, width < 465 ? 3 : 6);
  context.textAlign = 'center';
  for (let i = 0; i < ticks; i++) {
    const index = ticks === 1 ? 0 : Math.round(i * (series.length - 1) / (ticks - 1));
    const label = formatDate(series[index].date);
    const half = context.measureText(label).width / 2;
    context.fillText(label, Math.max(half, Math.min(width - half, x(index))), height - 9);
  }
  if (values.every((value) => value === null)) {
    context.fillStyle = '#625e74';
    context.fillText('No reported values for this selection', (left + right) / 2, (top + bottom) / 2);
  }
  context.strokeStyle = '#7652de';
  context.lineWidth = 2.5;
  context.lineJoin = 'round';
  context.beginPath();
  values.forEach((value, index) => {
    if (value === null) return;
    if (index === 0 || values[index - 1] === null) context.moveTo(x(index), y(value));
    else context.lineTo(x(index), y(value));
  });
  context.stroke();
  values.forEach((value, index) => {
    if (value === null) return;
    const partial = series[index].observed < series[index].expected;
    const isolated = values[index - 1] == null && values[index + 1] == null;
    if (!partial && !isolated && index !== highlight) return;
    context.beginPath();
    context.arc(x(index), y(value), 3.6, 0, 2 * Math.PI);
    context.fillStyle = partial ? '#fff' : '#7652de';
    context.fill();
    context.lineWidth = 1.7;
    context.stroke();
  });
  tooltip.hidden = highlight === null;
  if (highlight !== null) {
    const day = series[highlight];
    const value = values[highlight];
    const label = value === null ? (day.observed ? 'No requests' : 'No data') :
      metric === 'rate' ? percent(value) : number.format(value) + ' requests';
    tooltip.textContent = formatDate(day.date) + ' · ' + label + ' · ' + day.observed + '/' + day.expected + ' reported';
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = Math.max(half, Math.min(width - half, x(highlight))) + 'px';
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load(new URLSearchParams(new FormData(form)));
});
get('reset').addEventListener('click', () => load());
for (const button of document.querySelectorAll('[data-metric]')) {
  button.addEventListener('click', () => {
    metric = button.dataset.metric;
    for (const other of document.querySelectorAll('[data-metric]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    set('legend-label', metric === 'rate' ? 'Weighted failure rate' : 'Requests');
    drawChart();
  });
}
canvas.addEventListener('pointermove', (event) => {
  if (!chartLayout) return;
  const { left, right } = chartLayout;
  const index = Math.round((event.offsetX - left) / (right - left) * (data.series.length - 1));
  highlight = Math.max(0, Math.min(data.series.length - 1, index));
  drawChart();
});
function clearHighlight() {
  highlight = null;
  drawChart();
}
canvas.addEventListener('pointerleave', clearHighlight);
canvas.addEventListener('blur', clearHighlight);
canvas.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !data) return;
  event.preventDefault();
  const next = highlight === null ? 0 : highlight + (event.key === 'ArrowLeft' ? -1 : 1);
  highlight = Math.max(0, Math.min(data.series.length - 1, next));
  drawChart();
});
new ResizeObserver(drawChart).observe(canvas);
load();
