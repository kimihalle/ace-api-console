import { t } from './i18n.js';

export const groupTrendBarCount = 6;
const validRate = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;

// Every model row intentionally inherits the selected group's live probe trend.
// This avoids suggesting model-specific telemetry when only group probes are
// available in the page's canonical status request.
export function readGroupTrend(data) {
  if (data?.excluded === true) return { rate: 100, bars: Array(groupTrendBarCount).fill(null), excluded: true };
  const rate = data?.summary?.success_rate;
  const start = Number(data?.window_start), end = Number(data?.window_end);
  if (!validRate(rate) || !Number.isFinite(start) || start <= 0 || !Number.isFinite(end) || end < start ||
      !Array.isArray(data?.success_series)) return null;
  const points = data.success_series
    .filter((point) => Number.isFinite(point?.ts) && point.ts >= start && point.ts <= end && validRate(point.success_rate))
    .sort((a, b) => a.ts - b.ts)
    .slice(-groupTrendBarCount);
  if (!points.length) return null;
  const bars = Array(groupTrendBarCount).fill(null);
  points.forEach((point, index) => { bars[groupTrendBarCount - points.length + index] = point.success_rate; });
  return { rate, bars };
}

const billingLabels = { usage: '按量计费', request: '按次计费', rule: '按规则计费', image: '按张计费', neutral: '—' };

// Ratio prices have raw field labels; expression prices include localized
// labels, conditions and units. Don't mislabel request or task fees as token prices.
export function summarizeMarketPrice(pricing) {
  const rows = pricing.items || [];
  const lane = (field) => rows.filter(([label]) => {
    const name = String(label || '');
    return [field, t(field)].some((prefix) => name === prefix || name.startsWith(prefix + ' ·') || name.startsWith(prefix + '（') || name.startsWith(prefix + ' ('));
  });
  const requests = [...lane('请求价格'), ...lane('基础费用')], images = lane('单张价格');
  const inputs = lane('输入'), outputs = lane('输出');
  const value = (list) => list.length > 1 ? t('多档价格') : list[0]?.[2] || '—';
  return {
    method: t(billingLabels[pricing.billingKind] || '—'),
    input: value(inputs), output: value(outputs),
    inputUnit: inputs.length ? t('每百万 Tokens') : '', outputUnit: outputs.length ? t('每百万 Tokens') : '',
    requestPrice: requests.length ? value(requests) : '',
    imagePrice: images.length ? value(images) : '',
  };
}
