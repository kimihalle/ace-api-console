const localDateKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/**
 * Aggregate the authenticated user's hourly quota_data records by local day
 * and model. This mirrors the fields emitted by model.QuotaData and keeps
 * missing days distinct from recorded zero-usage days.
 */
export function aggregateModelUsage(rows, period, { otherLabel = 'Other models', unknownLabel = 'Unspecified model', limit = 4 } = {}) {
  if (!Array.isArray(rows) || !Array.isArray(period?.dates) || !period.dates.length) {
    throw new Error('Invalid model usage response');
  }

  const days = period.dates.map((date) => ({ date, recorded: false, totalQuota: 0, totalCount: 0, models: new Map() }));
  const daysByDate = new Map(days.map((day) => [localDateKey(day.date), day]));
  const totalsByModel = new Map();

  for (const row of rows) {
    const timestamp = Number(row?.created_at);
    if (!Number.isFinite(timestamp) || timestamp < period.start || timestamp > period.end) continue;
    const quota = Number(row?.quota);
    const count = Number(row?.count);
    if (!Number.isFinite(quota) || quota < 0 || !Number.isFinite(count) || count < 0) {
      throw new Error('Invalid model usage totals');
    }
    const day = daysByDate.get(localDateKey(new Date(timestamp * 1000)));
    if (!day) continue;
    const name = typeof row?.model_name === 'string' && row.model_name.trim() ? row.model_name.trim() : unknownLabel;
    day.recorded = true;
    day.totalQuota += quota;
    day.totalCount += count;
    const current = day.models.get(name) || { quota: 0, count: 0 };
    current.quota += quota;
    current.count += count;
    day.models.set(name, current);
    const total = totalsByModel.get(name) || { quota: 0, count: 0 };
    total.quota += quota;
    total.count += count;
    totalsByModel.set(name, total);
  }

  const sortedModels = [...totalsByModel.entries()].sort((a, b) => b[1].quota - a[1].quota || b[1].count - a[1].count || a[0].localeCompare(b[0]));
  const modelLimit = Math.max(1, Math.floor(limit));
  const modelNames = sortedModels.slice(0, modelLimit).map(([name]) => name);
  const hasOther = sortedModels.length > modelNames.length;
  const chartNames = hasOther ? [...modelNames, otherLabel] : modelNames;
  const bars = days.map((day) => {
    const segments = Object.fromEntries(chartNames.map((name) => [name, 0]));
    for (const [name, usage] of day.models) {
      const key = modelNames.includes(name) ? name : otherLabel;
      segments[key] += usage.quota;
    }
    return { date: day.date, recorded: day.recorded, totalQuota: day.totalQuota, totalCount: day.totalCount, segments };
  });

  const totalQuota = days.reduce((sum, day) => sum + day.totalQuota, 0);
  const totalCount = days.reduce((sum, day) => sum + day.totalCount, 0);
  const requestModels = [...totalsByModel.entries()].sort((a, b) => b[1].count - a[1].count || b[1].quota - a[1].quota || a[0].localeCompare(b[0]));
  const requestNames = requestModels.slice(0, modelLimit).map(([name]) => name);
  const requestHasOther = requestModels.length > requestNames.length;
  const requests = requestNames.map((name) => ({ name, count: totalsByModel.get(name).count }));
  if (requestHasOther) {
    requests.push({
      name: otherLabel,
      count: requestModels.slice(modelLimit).reduce((sum, [name]) => sum + totalsByModel.get(name).count, 0),
    });
  }

  return { bars, chartNames, totalQuota, totalCount, requests, modelCount: totalsByModel.size, hasRecords: days.some((day) => day.recorded) };
}
