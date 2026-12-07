import test from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from './i18n.js';
import { marketPriceDisplay } from './model-marketplace.js';
import { readGroupTrend, summarizeMarketPrice } from './marketplace-results.js';

const start = 360000, end = start + 95 * 300;
const point = (slot, rate) => ({ ts: start + slot * 300, success_rate: rate });
test('all models inherit the same selected-group probe success rate and recent trend', () => {
  const result = readGroupTrend({ window_start: start, window_end: end, summary: { success_rate: 97.14 },
    success_series: [point(95, 100), point(93, 0), point(91, 50)] });
  assert.deepEqual(result, { rate: 97.14, bars: [null, null, null, 50, 0, 100] });
});
test('fully excluded groups display the default rate without inventing successful probe bars', () => {
  assert.deepEqual(readGroupTrend({ excluded: true, summary: { success_rate: 0 }, success_series: [point(95, 0)] }),
    { rate: 100, bars: [null, null, null, null, null, null], excluded: true });
});
test('fixed expression tiers use the per-call badge and group price, not the expression storage mode', () => {
  const model = { groups: ['trial'], groupRatios: { trial: 0.05 },
    pricing: { quota_type: 0, model_price: 0, billing_mode: 'tiered_expr', billing_expr: 'tier("base", fixed(0.1))' } };
  const tier = { billingUnit: 'request', fixedPrice: 0.1 };
  const display = (tiers) => marketPriceDisplay(model, 'trial', {}, { tiers });
  try {
    for (const language of ['zh', 'en']) {
      setLanguage(language);
      const perCall = display([{ tier }]);
      const { method, requestPrice } = summarizeMarketPrice(perCall);
      assert.equal(perCall.billingKind, 'request');
      assert.equal(method, language === 'zh' ? '按次计费' : 'Per request');
      assert.equal(requestPrice, '$0.005');
      assert.equal(display([{ tier }, { tier: { ...tier, fixedPrice: 0 } }]).billingKind, 'request');
      const perImage = display([{ tier: { ...tier, imageCount: true } }]);
      assert.equal(perImage.billingKind, 'image');
      assert.equal(summarizeMarketPrice(perImage).requestPrice, '');
      assert.equal(summarizeMarketPrice(perImage).imagePrice, '$0.005');
      const task = display([{ kind: 'task', usageSchema: { seconds: { unit: 'second' } },
        tier: { constant: 0.1, unitPrices: { seconds: 0.2 } } }]);
      assert.equal(task.billingKind, 'rule');
    }
  } finally { setLanguage('zh'); }
});
test('group trend requires a valid rate and at least one in-window probe', () => {
  assert.equal(readGroupTrend({ window_start: start, window_end: end, summary: { success_rate: 100 }, success_series: [] }), null);
  assert.equal(readGroupTrend({ window_start: start, window_end: end, summary: { success_rate: 101 }, success_series: [point(95, 100)] }), null);
  assert.equal(readGroupTrend({ window_start: start, window_end: end, summary: { success_rate: 100 }, success_series: [point(96, 100)] }), null);
});
test('market rows summarize flat, request, tiered and unavailable prices in both languages', () => {
  const makeModel = (pricing) => ({ pricing, groupRatios: { trial: 0.5 }, groups: ['trial'] });
  try {
    for (const language of ['en', 'zh']) {
      setLanguage(language);
      const m = makeModel({ model_ratio: 1, completion_ratio: 4 });
      const row = summarizeMarketPrice(marketPriceDisplay(m, 'trial', {}));
      assert.equal(row.method, language === 'en' ? 'Usage-based' : '按量计费');
      assert.equal(row.input, '$1.00'); assert.equal(row.output, '$4.00');
      assert.equal(row.inputUnit, language === 'en' ? 'Per million tokens' : '每百万 Tokens');
      const fixed = makeModel({ quota_type: 1, model_price: 0 });
      const request = summarizeMarketPrice(marketPriceDisplay(fixed, 'trial', {}));
      assert.equal(request.method, language === 'en' ? 'Per request' : '按次计费');
      assert.equal(request.input, '—'); assert.equal(request.inputUnit, '');
      assert.equal(request.requestPrice, '$0.00');
      const expr = makeModel({ billing_mode: 'tiered_expr' });
      const pricing = marketPriceDisplay(expr, 'trial', {}, { tiers: [
        { tier: { label: 'tier-a', inputPrice: 1 } }, { tier: { label: 'tier-b', inputPrice: 2 } },
        { tier: { label: 'fixed', billingUnit: 'request', fixedPrice: 0.02 } },
      ] });
      const varied = summarizeMarketPrice(pricing);
      assert.equal(varied.method, language === 'en' ? 'Rule-based' : '按规则计费');
      assert.notEqual(varied.input, '—'); assert.notEqual(varied.input, '$0.50');
      assert.equal(varied.output, '—'); assert.equal(varied.requestPrice, '$0.01');
      const unknown = summarizeMarketPrice(marketPriceDisplay(expr, 'trial', {}));
      assert.equal(unknown.input, '—'); assert.equal(unknown.output, '—'); assert.equal(unknown.requestPrice, '');
      assert.equal(unknown.method, language === 'en' ? 'Rule-based' : '按规则计费');
    }
  } finally { setLanguage('zh'); }
});
