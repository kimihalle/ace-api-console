import { getLocale, t } from './i18n.js';

export function formatNumber(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 6 }).format(number) : '—';
}

// Dashboard token totals use short English suffixes in every interface
// language so large counts remain legible in the compact metric cards.
export function formatCompactTokenCount(value) {
  if (value == null || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return '—';
  const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  const unit = units.find(([threshold]) => number >= threshold);
  if (!unit) return formatNumber(number);
  const formatted = new Intl.NumberFormat(getLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  }).format(number / unit[0]);
  return `${formatted}${unit[1]}`;
}

// Logs expose use_time in seconds; other.frt is a separate millisecond metric.
export function formatLogDuration(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return '—';
  if (typeof value === 'string' && value.trim() === '') return '—';
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 3, useGrouping: false }).format(seconds)}s` : '—';
}

export function logTiming(row) {
  const milliseconds = readLogOther(row).frt;
  const isStream = row?.is_stream === true || row?.is_stream === 1 || row?.is_stream === 'true';
  const hasFirstToken = isStream
    && (typeof milliseconds === 'number' || typeof milliseconds === 'string')
    && Number.isFinite(Number(milliseconds)) && Number(milliseconds) > 0;
  return {
    firstToken: hasFirstToken ? formatLogDuration(Number(milliseconds) / 1000) : '—',
    total: formatLogDuration(row?.use_time),
  };
}

export function logTokensPerSecond(row) {
  const useTime = Number(row?.use_time);
  const outputTokens = tokenCount(readLogOther(row).completion_tokens) ?? tokenCount(row?.completion_tokens);
  return Number.isFinite(useTime) && useTime > 0 && outputTokens > 0 ? outputTokens / useTime : null;
}

export function decodeBillingExprB64(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const binary = globalThis.atob(value);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch { return ''; }
}

export function usageTimingTone(value, kind = 'total') {
  const seconds = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number(value.trim().replace(/s$/i, ''))
      : NaN;
  if (!Number.isFinite(seconds) || seconds < 0) return 'missing';

  // First-token latency has tighter limits than total completion time.
  if (kind === 'first') {
    if (seconds <= 5) return 'fast';
    if (seconds <= 10) return 'moderate';
    return 'slow';
  }
  if (seconds <= 30) return 'fast';
  if (seconds <= 60) return 'moderate';
  return 'slow';
}

export function formatMoney(value, symbol = '$') {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  const formatted = new Intl.NumberFormat(getLocale(), {
    minimumFractionDigits: 2, maximumFractionDigits: 6,
  }).format(amount);
  if (amount !== 0 && Math.abs(amount) < 0.000001) return `${amount < 0 ? '-' : ''}${symbol}<0.000001`;
  return `${symbol}${formatted}`;
}

export function formatQuotaDisplay(value, status) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  const displayType = status?.quota_display_type || (status?.display_in_currency === false ? 'TOKENS' : 'USD');
  if (displayType === 'TOKENS') return formatNumber(value);
  const configuredUnit = Number(status?.quota_per_unit);
  const unit = configuredUnit > 0 && Number.isFinite(configuredUnit) ? configuredUnit : 500000;
  const configuredRate = Number(displayType === 'CNY' ? status?.usd_exchange_rate
    : displayType === 'CUSTOM' ? status?.custom_currency_exchange_rate : 1);
  const rate = configuredRate > 0 && Number.isFinite(configuredRate) ? configuredRate : 1;
  const symbol = displayType === 'CNY' ? '¥' : displayType === 'CUSTOM' ? status?.custom_currency_symbol || '¤' : '$';
  return formatMoney(Number(value) / unit * rate, symbol);
}

// Account credits and settled usage share the same USD quota unit. Model prices
// and cash payments have their own units; do not apply their rates to usage again.
export function formatUsdQuota(value, status) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return '—';
  return formatQuotaDisplay(value, { quota_per_unit: status?.quota_per_unit, quota_display_type: 'USD' });
}

// Stored billing messages already contain the currency/unit used at purchase time.
// Never treat these amounts as internal quota or apply today's exchange rate again.
export function formatLoggedAmount(value, { payment = false } = {}) {
  if (value == null || value === '') return '—';
  const text = String(value).trim().replace(/＄/g, '$').replace(/￥/g, '¥');
  const match = text.match(/^([^\d+\-]*?)\s*([+\-]?[\d,]+(?:\.\d+)?)(\s*[^\d]*)$/u);
  if (!match) return text;
  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return text;
  const symbol = match[1].trim();
  const suffix = match[3].trim();
  const formatted = symbol || suffix || payment ? formatMoney(amount, symbol) : formatNumber(amount);
  return `${formatted}${suffix ? ` ${suffix}` : ''}`;
}

export function readLogOther(row) {
  const other = row?.other;
  if (other && typeof other === 'object' && !Array.isArray(other)) return other;
  try {
    const parsed = JSON.parse(other || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function tokenCount(value) {
  return value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
}

export function logUsage(row) {
  const other = readLogOther(row);
  const splitWrite = (tokenCount(other.cache_creation_tokens_5m) || 0) + (tokenCount(other.cache_creation_tokens_1h) || 0);
  const defaultValue = Number(row?.type) === 5 ? null : 0;
  return {
    input: tokenCount(other.input_tokens_total) ?? tokenCount(row?.prompt_tokens) ?? defaultValue,
    output: tokenCount(row?.completion_tokens) ?? defaultValue,
    cacheWrite: tokenCount(other.cache_write_tokens) ?? (splitWrite > 0 ? splitWrite : tokenCount(other.cache_creation_tokens)) ?? defaultValue,
    cacheRead: tokenCount(other.cache_tokens) ?? defaultValue,
    quota: other.billing_source === 'subscription' ? other.subscription_consumed ?? row?.quota : row?.quota,
    source: other.billing_source === 'subscription' ? '订阅' : '余额',
  };
}

// Prices and ratios are captured on each request log. Keep this view separate
// from current model configuration so historical records remain explainable.
export function logPricing(row) {
  const other = readLogOther(row);
  const finite = (value) => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  const modelPrice = finite(other.model_price);
  const fixedPrice = finite(other.fixed_price);
  const billingUnit = other.billing_unit || null;
  const modelRatio = finite(other.model_ratio);
  const completionRatio = finite(other.completion_ratio);
  const userGroupRatio = finite(other.user_group_ratio);
  const storedGroupRatio = finite(other.group_ratio);
  const groupRatio = userGroupRatio != null && userGroupRatio !== -1 ? userGroupRatio : storedGroupRatio;
  const hasFixedCallPrice = billingUnit === 'request' && fixedPrice != null;
  const perCall = hasFixedCallPrice || (modelPrice != null && modelPrice > 0);
  const callPrice = hasFixedCallPrice ? fixedPrice : modelPrice;
  const inputPrice = modelRatio == null ? null : modelRatio * 2;
  const outputPrice = inputPrice == null || completionRatio == null ? null : inputPrice * completionRatio;
  const multiplier = groupRatio == null ? null : groupRatio;

  return {
    mode: other.billing_mode || (perCall ? 'per_call' : 'ratio'),
    matchedTier: other.matched_tier || null,
    billingUnit,
    fixedPrice,
    modelPrice: perCall && !hasFixedCallPrice ? modelPrice : null,
    inputPrice,
    outputPrice,
    groupRatio: multiplier,
    perCall,
    actualCallPrice: perCall && callPrice != null && multiplier != null ? callPrice * multiplier : null,
    actualInputPrice: inputPrice != null && multiplier != null ? inputPrice * multiplier : null,
    actualOutputPrice: outputPrice != null && multiplier != null ? outputPrice * multiplier : null,
    groupRatioSource: userGroupRatio != null && userGroupRatio !== -1 ? 'user' : 'group',
  };
}

export function usageLogQuery(rangeQuery) {
  const params = new URLSearchParams(rangeQuery);
  params.set('usage_only', 'true');
  return params;
}

// Keep raw token counts in separate export columns for spreadsheet calculations.
export const usageColumns = ['时间', '模型', '分组', '输入 Token', '输出 Token', '缓存创建 Token', '缓存读取 Token', '消耗额度（USD）', '首字', '耗时', '状态'];
export const usageTableColumns = ['时间', '模型', '分组', '输入 / 输出 Token', '缓存创建 Token', '缓存读取 Token', '消耗额度（USD）', '首字 / 耗时', '状态'];

export function usageGroupLabel(value, groups = []) {
  if (value == null || value === '') return '—';
  const group = groups.find((item) => String(item.value) === String(value));
  return group?.label || String(value);
}

export function usageCsvRow(row, status, groups = []) {
  const usage = logUsage(row);
  const timing = logTiming(row);
  return [
    Number(row.created_at) > 0 ? new Date(Number(row.created_at) * 1000).toLocaleString(getLocale()) : '—',
    row.model_name || '—', usageGroupLabel(row.group, groups), usage.input, usage.output, usage.cacheWrite, usage.cacheRead,
    formatUsdQuota(usage.quota, status), timing.firstToken, timing.total, t(Number(row.type) === 5 ? '失败' : '成功'),
  ].map((value) => value == null ? '—' : String(value));
}

export function csvLine(cells) {
  return cells.map((value) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  }).join(',');
}

export function healthHours(metric, windowStart, windowEnd, bucketSeconds = 3600) {
  if (!(Number(windowStart) > 0) || !(Number(windowEnd) >= Number(windowStart))) return [];
  const points = new Map((metric?.recent_success_series || []).map((point) => [Number(point.ts), point]));
  const interval = Number.isFinite(Number(bucketSeconds)) && Number(bucketSeconds) > 0 ? Math.floor(Number(bucketSeconds)) : 3600;
  const endHour = Math.floor(Number(windowEnd) / interval) * interval;
  const startHour = Math.ceil(Number(windowStart) / interval) * interval;
  const buckets = [];
  for (let ts = startHour; ts <= endHour; ts += interval) {
    const point = points.get(ts);
    const rate = point?.success_rate;
    buckets.push({ ts, rate: rate != null && Number.isFinite(Number(rate)) ? Math.min(100, Math.max(0, Number(rate))) : null });
  }
  return buckets;
}

export function healthProbeSamples(metric, windowStart, windowEnd) {
  if (!(Number(windowStart) > 0) || !(Number(windowEnd) >= Number(windowStart))) return [];
  const samples = new Map();
  for (const point of metric?.recent_success_series || []) {
    const ts = Number(point?.ts);
    const rawRate = point?.success_rate;
    if (!Number.isFinite(ts) || ts < Number(windowStart) || ts > Number(windowEnd) || rawRate == null || !Number.isFinite(Number(rawRate))) continue;
    samples.set(ts, { ts, rate: Math.min(100, Math.max(0, Number(rawRate))) });
  }
  return [...samples.values()].sort((a, b) => a.ts - b.ts);
}

export function healthProbeTimeline(metric, windowEnd, bucketSeconds = 300, bucketCount = 96) {
  const interval = Number.isFinite(Number(bucketSeconds)) && Number(bucketSeconds) > 0 ? Math.max(1, Math.floor(Number(bucketSeconds))) : 300;
  const count = Math.min(256, Math.max(1, Math.floor(Number(bucketCount) || 96)));
  if (!Number.isFinite(Number(windowEnd)) || !(Number(windowEnd) > 0)) return [];
  const lastTs = Math.floor(Number(windowEnd) / interval) * interval;
  const firstTs = lastTs - (count - 1) * interval;
  const points = new Map();
  for (const point of metric?.recent_success_series || []) {
    const ts = Number(point?.ts);
    const rawRate = point?.success_rate;
    if (!Number.isFinite(ts) || rawRate == null || !Number.isFinite(Number(rawRate))) continue;
    const bucketTs = Math.floor(ts / interval) * interval;
    if (bucketTs < firstTs || bucketTs > lastTs) continue;
    points.set(bucketTs, Math.min(100, Math.max(0, Number(rawRate))));
  }
  return Array.from({ length: count }, (_, index) => {
    const ts = firstTs + index * interval;
    return { ts, rate: points.has(ts) ? points.get(ts) : null };
  });
}

export function healthDisplayBuckets(metric, windowStart, windowEnd, bucketSeconds = 3600) {
  if (!(Number(windowStart) > 0) || !(Number(windowEnd) >= Number(windowStart))) return [];
  const points = new Map((metric?.recent_success_series || []).map((point) => [Number(point.ts), point]));
  const interval = Number.isFinite(Number(bucketSeconds)) && Number(bucketSeconds) > 0 ? Math.floor(Number(bucketSeconds)) : 3600;
  const buckets = [];
  for (let ts = Number(windowStart); ts <= Number(windowEnd); ts += interval) {
    const rate = points.get(ts)?.success_rate;
    buckets.push({ ts, rate: rate != null && Number.isFinite(Number(rate)) ? Math.min(100, Math.max(0, Number(rate))) : null });
  }
  return buckets;
}
