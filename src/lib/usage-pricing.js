import { configuredGroupRatio } from './model-marketplace.js';
import { logPricing, readLogOther } from './usage-format.js';

const finite = (value) => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const normalizedTier = (value) => String(value ?? '').trim().replace(/\s+/g, '').toLocaleLowerCase();

function effectiveGroupRatio(row, model, loggedPricing) {
  if (loggedPricing.groupRatio != null) return loggedPricing.groupRatio;
  return configuredGroupRatio(model?.groupRatios, row?.group);
}

function selectTier(expressionPricing, label) {
  const tiers = expressionPricing?.tiers || [];
  if (!tiers.length) return null;
  const key = normalizedTier(label);
  if (key) return tiers.find((entry) => normalizedTier(entry?.tier?.label) === key) || null;
  return tiers.length === 1 ? tiers[0] : null;
}

function tokenPriceEntries(tier) {
  const definitions = [
    ['inputPrice', '输入'], ['outputPrice', '输出'], ['cacheCreatePrice', '缓存创建'],
    ['cacheReadPrice', '缓存读取'], ['cacheCreate1hPrice', '缓存创建（1 小时）'],
    ['imageCachePrice', '图像缓存'], ['imagePrice', '图像输入'], ['imageOutputPrice', '图像输出'],
    ['audioInputPrice', '音频输入'], ['audioOutputPrice', '音频输出'],
  ];
  return definitions.flatMap(([field, label]) => {
    const value = finite(tier?.[field]);
    return value == null || value < 0 ? [] : [{ label, value, unit: '1M Token' }];
  });
}

function tierEntries(entry) {
  if (entry?.kind !== 'task') return tokenPriceEntries(entry?.tier);
  const unitNames = { second: '秒', count: '次', token: 'Token', credit: '计费单位' };
  return Object.entries(entry.usageSchema || {}).flatMap(([field, definition]) => {
    const value = finite(entry?.tier?.unitPrices?.[field]);
    return value == null || value < 0 ? [] : [{
      label: field,
      value,
      unit: unitNames[definition?.unit] || definition?.unit || '单位',
    }];
  });
}

function modelConfiguredEntries(model) {
  const price = model?.pricing;
  if (!price) return [];
  if (Number(price.quota_type) === 1) {
    const value = finite(price.model_price);
    return value == null || value < 0 ? [] : [{ label: '请求价格', value, unit: '次' }];
  }
  const modelRatio = finite(price.model_ratio);
  if (modelRatio == null || modelRatio < 0) return [];
  const input = modelRatio * 2;
  const completionRatio = finite(price.completion_ratio);
  const cacheRatio = finite(price.cache_ratio);
  const createCacheRatio = finite(price.create_cache_ratio);
  return [
    { label: '输入', value: input, unit: '1M Token' },
    ...(completionRatio != null && completionRatio >= 0 ? [{ label: '输出', value: input * completionRatio, unit: '1M Token' }] : []),
    ...(createCacheRatio != null && createCacheRatio >= 0 ? [{ label: '缓存创建', value: input * createCacheRatio, unit: '1M Token' }] : []),
    ...(cacheRatio != null && cacheRatio >= 0 ? [{ label: '缓存读取', value: input * cacheRatio, unit: '1M Token' }] : []),
  ];
}

/** Resolve the prices for a log from its frozen billing snapshot first, then
 * from model administration settings. Never turn missing pricing into $0. */
export function usagePricingBreakdown(row, model, expressionPricing = null) {
  const other = readLogOther(row);
  const logged = logPricing(row);
  const groupRatio = effectiveGroupRatio(row, model, logged);
  const isTiered = other.billing_mode === 'tiered_expr' || model?.pricing?.billing_mode === 'tiered_expr';

  if (isTiered) {
    const selectedTier = selectTier(expressionPricing, other.matched_tier);
    if (selectedTier) {
      const unitPrice = finite(other.fixed_price);
      const requestPrice = other.billing_unit === 'request' && unitPrice != null
        ? [{ label: '请求价格', value: unitPrice, unit: '次' }]
        : tierEntries(selectedTier);
      return {
        source: other.expr_b64 ? 'log' : 'model',
        groupRatio,
        groupRatioSource: logged.groupRatioSource,
        matchedTier: selectedTier.tier?.label || other.matched_tier || null,
        entries: requestPrice.map((entry) => ({ ...entry, actual: groupRatio == null ? null : entry.value * groupRatio })),
      };
    }
    return {
      source: 'unavailable', groupRatio, groupRatioSource: logged.groupRatioSource,
      matchedTier: other.matched_tier || null, entries: [],
    };
  }

  const loggedModelRatio = finite(other.model_ratio);
  const configuredEntries = modelConfiguredEntries(model);
  if (logged.perCall) {
    const value = logged.billingUnit === 'request' ? finite(other.fixed_price) : finite(other.model_price);
    const base = value ?? configuredEntries.find((entry) => entry.unit === '次')?.value ?? null;
    return {
      source: value != null ? 'log' : (base != null ? 'model' : 'unavailable'),
      groupRatio, groupRatioSource: logged.groupRatioSource, matchedTier: logged.matchedTier,
      entries: base == null ? [] : [{ label: '请求价格', value: base, actual: groupRatio == null ? null : base * groupRatio, unit: '次' }],
    };
  }

  let baseEntries;
  let source;
  if (loggedModelRatio != null) {
    const baseInput = loggedModelRatio * 2;
    const completion = finite(other.completion_ratio);
    const cache = finite(other.cache_ratio);
    const cacheCreate = finite(other.create_cache_ratio ?? other.cache_creation_ratio);
    baseEntries = [
      { label: '输入', value: baseInput, unit: '1M Token' },
      ...(completion != null && completion >= 0 ? [{ label: '输出', value: baseInput * completion, unit: '1M Token' }] : []),
      ...(cacheCreate != null && cacheCreate >= 0 ? [{ label: '缓存创建', value: baseInput * cacheCreate, unit: '1M Token' }] : []),
      ...(cache != null && cache >= 0 ? [{ label: '缓存读取', value: baseInput * cache, unit: '1M Token' }] : []),
    ];
    source = 'log';
  } else {
    baseEntries = configuredEntries;
    source = baseEntries.length ? 'model' : 'unavailable';
  }
  return {
    source, groupRatio, groupRatioSource: logged.groupRatioSource, matchedTier: logged.matchedTier,
    entries: baseEntries.map((entry) => ({ ...entry, actual: groupRatio == null ? null : entry.value * groupRatio })),
  };
}
