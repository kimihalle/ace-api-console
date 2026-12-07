import test from 'node:test';
import assert from 'node:assert/strict';
import { usagePricingBreakdown } from './usage-pricing.js';

test('tiered log prices use its matched backend tier and the logged group multiplier', () => {
  const row = {
    model_name: 'gpt-6.2-astra',
    group: 'GPT-特价',
    other: { billing_mode: 'tiered_expr', expr_b64: 'snapshot', matched_tier: 'base', group_ratio: 0.05, model_ratio: 0 },
  };
  const model = { groupRatios: { 'GPT-特价': 0.05 }, pricing: { model_ratio: 37.5, billing_mode: 'tiered_expr' } };
  const expressionPricing = { tiers: [{ kind: 'token', tier: { label: 'base', inputPrice: 8, outputPrice: 10 } }] };

  assert.deepEqual(usagePricingBreakdown(row, model, expressionPricing), {
    source: 'log', groupRatio: 0.05, groupRatioSource: 'group', matchedTier: 'base',
    entries: [
      { label: '输入', value: 8, unit: '1M Token', actual: 0.4 },
      { label: '输出', value: 10, unit: '1M Token', actual: 0.5 },
    ],
  });
});

test('unknown expression tiers are shown as unavailable instead of fabricated zero prices', () => {
  const row = { group: 'paid', other: { billing_mode: 'tiered_expr', matched_tier: 'removed-tier', model_ratio: 0 } };
  const model = { groupRatios: { paid: 0.05 }, pricing: { billing_mode: 'tiered_expr', model_ratio: 37.5 } };
  const expressionPricing = { tiers: [{ kind: 'token', tier: { label: 'base', inputPrice: 8, outputPrice: 10 } }] };

  assert.deepEqual(usagePricingBreakdown(row, model, expressionPricing), {
    source: 'unavailable', groupRatio: 0.05, groupRatioSource: 'group', matchedTier: 'removed-tier', entries: [],
  });
});

test('legacy ratio logs retain historical prices and missing metadata falls back to model administration pricing', () => {
  const logged = usagePricingBreakdown({
    other: { model_ratio: 1.5, completion_ratio: 4, group_ratio: 2 },
  }, { groupRatios: { default: 1 }, pricing: { model_ratio: 99 } });
  assert.deepEqual(logged.entries.map(({ label, value, actual }) => [label, value, actual]), [
    ['输入', 3, 6], ['输出', 12, 24],
  ]);

  const configured = usagePricingBreakdown({ group: 'default', other: {} }, {
    groupRatios: { default: 0.5 },
    pricing: { quota_type: 0, model_ratio: 2.5, completion_ratio: 6, create_cache_ratio: 1.25, cache_ratio: 0.1 },
  });
  assert.deepEqual(configured.entries.map(({ label, value, actual }) => [label, value, actual]), [
    ['输入', 5, 2.5], ['输出', 30, 15], ['缓存创建', 6.25, 3.125], ['缓存读取', 0.5, 0.25],
  ]);
});
