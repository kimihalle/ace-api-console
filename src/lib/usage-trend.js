export function dailyUsageWindow(days = 7, now = new Date()) {
  const count = days === 30 ? 30 : 7;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - count + 1);
  const dates = [];
  const cursor = new Date(start);
  for (let index = 0; index < count; index++) {
    dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return { dates, start: Math.floor(start.getTime() / 1000), end: Math.floor(now.getTime() / 1000) };
}

export function todayUsageWindow(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return { start: Math.floor(start.getTime() / 1000), end: Math.floor(now.getTime() / 1000) };
}

function localDateKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function aggregateDashboardUsage(rows, window) {
  if (!Array.isArray(rows)) throw new Error('Invalid usage trend response');
  const buckets = window.dates.map((date) => ({ date, quota: 0, count: 0, tokens: 0, recorded: false }));
  const byDate = new Map(buckets.map((bucket) => [localDateKey(bucket.date), bucket]));
  const byHour = new Map();
  for (const row of rows) {
    const timestamp = Number(row.created_at);
    // The server stores hourly buckets; keep today's in-progress hour.
    if (!(timestamp >= window.start && timestamp <= window.end)) continue;
    const values = [row.quota, row.count, row.token_used];
    if (values.some((value) => value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0)) throw new Error('Invalid usage trend totals');
    const bucket = byDate.get(localDateKey(new Date(timestamp * 1000)));
    if (!bucket) continue;
    const hour = Math.floor(timestamp / 3600) * 3600;
    if (!byHour.has(hour)) byHour.set(hour, { ts: hour, quota: 0, count: 0, tokens: 0 });
    for (const target of [bucket, byHour.get(hour)]) {
      target.quota += Number(row.quota);
      target.count += Number(row.count);
      target.tokens += Number(row.token_used);
    }
    bucket.recorded = true;
  }
  // Frame the most recent observed activity, not seven mostly empty day slots.
  // Keep the actual elapsed time (and gaps) between hourly observations.
  const hourly = [];
  if (byHour.size) {
    const hours = [...byHour.keys()];
    const end = Math.max(...hours);
    const start = Math.min(...hours.filter((hour) => hour >= end - 23 * 3600));
    for (let ts = start; ts <= end; ts += 3600) hourly.push(byHour.get(ts) ?? { ts });
  }
  return { daily: buckets, hourly };
}

export function aggregateDailyUsage(rows, window) {
  return aggregateDashboardUsage(rows, window).daily;
}

// Both charts use horizontal tangents bounded by adjacent observations.
function smoothRun(points) {
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], mid = (a.x + b.x) / 2;
    path += ` C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`;
  }
  return path;
}

export function sparklineRuns(hourly, field) {
  const peak = Math.max(0, ...hourly.map((p) => p[field] ?? 0));
  const runs = [];
  hourly.forEach((p, i) => {
    if (p[field] == null) return;
    if (i === 0 || hourly[i - 1][field] == null) runs.push([]);
    runs.at(-1).push({ x: hourly.length === 1 ? 80 : 3 + 154 * i / (hourly.length - 1), y: 32 - (peak ? p[field] / peak * 27 : 0) });
  });
  return runs.map((run) => {
    const first = run[0], last = run.at(-1);
    if (run.length === 1) return { dot: first };
    const line = smoothRun(run);
    return { line, area: `${line} L ${last.x} 34 L ${first.x} 34 Z` };
  });
}

export function summarizeDailyUsage(points) {
  let totalQuota = 0;
  let totalTokens = 0;
  let maxQuota = 0;
  for (const point of points) {
    if (!point.recorded) continue;
    totalQuota += point.quota;
    totalTokens += point.tokens;
    maxQuota = Math.max(maxQuota, point.quota);
  }
  return { totalQuota, totalTokens, maxQuota, averageQuota: points.length ? totalQuota / points.length : 0 };
}

// Keep unrecorded days as gaps. Bezier controls stay at the two measured values,
// so smoothing can never invent a negative charge or overshoot a daily peak.
export function buildUsageTrendChart(points) {
  const width = 1000;
  const height = 200;
  const top = 14;
  const baseline = 190;
  const maximum = Math.max(0, ...points.filter((point) => point.recorded).map((point) => point.quota));
  const magnitude = maximum > 0 ? 10 ** Math.floor(Math.log10(maximum / 4)) : 1;
  const step = maximum > 0 ? [1, 2, 2.5, 5, 10].find((value) => value * magnitude >= maximum / 4) * magnitude : 1;
  const ceiling = maximum > 0 ? Math.ceil(maximum / step) * step : 1;
  const ticks = maximum > 0
    ? Array.from({ length: Math.round(ceiling / step) + 1 }, (_, index) => ({ value: index * step, y: baseline - index * step / ceiling * (baseline - top) }))
    : [{ value: 0, y: baseline }];
  const plotted = points.map((point, index) => ({
    ...point,
    x: (index + 0.5) / points.length * width,
    y: point.recorded ? baseline - point.quota / ceiling * (baseline - top) : null,
  }));
  const segments = [];
  for (let index = 0; index < plotted.length; index++) {
    const point = plotted[index];
    if (!point.recorded) continue;
    const previous = plotted[index - 1];
    if (!previous?.recorded) segments.push([point]);
    else segments.at(-1).push(point);
  }
  const curves = segments.filter((segment) => segment.length > 1).map((segment) => {
    const line = smoothRun(segment);
    return { line, area: `${line} L ${segment.at(-1).x} ${baseline} L ${segment[0].x} ${baseline} Z` };
  });
  return { width, height, top, baseline, ticks, points: plotted, curves };
}
