import test from 'node:test';
import assert from 'node:assert/strict';
import { availableMarketGroups, filterMarketModels, marketModelKind, configuredGroupRatio, groupForMarketVendor, groupsForBalanceMode, marketGroupVendors, marketVendorDirectory, marketPriceDisplay, estimatedGroupCredit } from './model-marketplace.js';

const model = { name: 'test-model', vendor: '后台厂商', groups: ['all'], groupRatios: { basic: 1, discounted: 0.5, free: 0 }, pricing: { model_ratio: 2.5, completion_ratio: 5, cache_ratio: 0.1, create_cache_ratio: 1.25, supported_endpoint_types: ['anthropic'] } };

test('saved display order controls available groups without exposing hidden or deleted groups', () => {
  const usable = { '2': 'Two', '10': 'Ten', basic: '基础', free: '免费', auto: '自动' };
  const ratios = { '2': 0.2, '10': 0.1, basic: 1, free: 0, auto: 1, private: 2 };
  assert.deepEqual(availableMarketGroups(usable, ratios, ['private', 'deleted', '10', 'free', '10', '2']).map((group) => group.value), ['10', 'free', '2', 'basic']);
  assert.deepEqual(availableMarketGroups(usable, ratios, null).map((group) => group.value), ['2', '10', 'basic', 'free']);
  assert.deepEqual(availableMarketGroups({}, ratios, ['basic']), []);
});

test('only authorized groups with configured ratios are selectable; empty configured groups remain visible', () => {
  const usable = { default: 'User group', discounted: 'GPT-特价', unused: { desc: '尚未绑定渠道' }, free: '免费体验', auto: '自动', invalid: '无效' };
  assert.deepEqual(availableMarketGroups(usable, { discounted: 0.05, unused: 0.25, free: 0, auto: 1, invalid: null, 'admin-only': 1 }), [
    { value: 'discounted', label: 'discounted', description: 'GPT-特价' }, { value: 'unused', label: 'unused', description: '尚未绑定渠道' }, { value: 'free', label: 'free', description: '免费体验' },
  ]);
  assert.deepEqual(availableMarketGroups({ default: 'Default group' }, { default: 1 }), [{ value: 'default', label: '默认分组', description: 'Default group' }]);
  assert.deepEqual(availableMarketGroups({ default: '自定义说明' }, { default: 1 }), [{ value: 'default', label: '默认分组', description: '自定义说明' }]);
});

test('gift-only groups are hidden from paid balance while gift groups stay user-eligible', () => {
  const groups = ['trial', 'shared', 'paid'].map((value) => ({ value, label: value }));
  assert.deepEqual(groupsForBalanceMode(groups, 'paid', ['trial', 'shared'], ['trial']), [
    { value: 'shared', label: 'shared' },
    { value: 'paid', label: 'paid' },
  ]);
  assert.deepEqual(groupsForBalanceMode(groups, 'gift', ['trial', 'shared'], ['trial']), [
    { value: 'trial', label: 'trial' },
    { value: 'shared', label: 'shared' },
  ]);
  // Older servers do not send the optional gift-only field.
  assert.deepEqual(groupsForBalanceMode(groups, 'paid', ['trial']), groups);
  // The API's display-group list comes from the configured tier, not the
  // current wallet balance, so a $0 wallet can still browse its trial routes.
  assert.deepEqual(groupsForBalanceMode(groups, 'gift', ['trial'], ['trial']), [
    { value: 'trial', label: 'trial' },
  ]);
});

test('group descriptions remain separate from names and follow the selected group', () => {
  const groups = availableMarketGroups({
    deepseek: '适合日常对话\n支持缓存读取',
    'Claude Kiro低价': { desc: '低价线路，适合个人使用' },
    same: 'same',
    blank: '   ',
    missing: {},
    unsafe: '<img src=x onerror=alert(1)>',
  }, { deepseek: 0.07, 'Claude Kiro低价': 0.1, same: 1, blank: 1, missing: 1, unsafe: 1 }, ['Claude Kiro低价', 'deepseek']);
  assert.deepEqual(groups, [
    { value: 'Claude Kiro低价', label: 'Claude Kiro低价', description: '低价线路，适合个人使用' },
    { value: 'deepseek', label: 'deepseek', description: '适合日常对话\n支持缓存读取' },
    { value: 'same', label: 'same', description: 'same' },
    { value: 'blank', label: 'blank' },
    { value: 'missing', label: 'missing' },
    { value: 'unsafe', label: 'unsafe', description: '<img src=x onerror=alert(1)>' },
  ]);
});

test('group vendor icons come from actual model membership, never from the group name', () => {
  const models = [
    { ...model, vendor: '后台厂商 A', vendorIcon: 'https://example.test/a.svg', groups: ['GPT-特价'] },
    { ...model, name: 'second', vendor: '后台厂商 A', vendorIcon: 'https://example.test/a.svg', groups: ['GPT-特价'] },
    { ...model, vendor: '后台厂商 B', vendorIcon: 'Gemini.Color', groups: ['GPT-特价', 'vip'] },
    { ...model, vendor: '通用厂商', vendorIcon: 'OpenAI', groups: ['all'] },
  ];
  assert.deepEqual(marketGroupVendors(models, 'GPT-特价'), [
    { name: '后台厂商 A', icon: 'https://example.test/a.svg' }, { name: '后台厂商 B', icon: 'Gemini.Color' }, { name: '通用厂商', icon: 'OpenAI' },
  ]);
  assert.deepEqual(marketGroupVendors(models.slice(0, 3), 'GPT-官KEY'), []);
  assert.deepEqual(marketGroupVendors(models, 'vip'), [{ name: '后台厂商 B', icon: 'Gemini.Color' }, { name: '通用厂商', icon: 'OpenAI' }]);
});

test('market filters combine configured endpoints, vendors, group availability and trimmed search', () => {
  const models = [model, { ...model, name: 'other', vendor: '另一厂商', groups: ['basic'] }];
  assert.deepEqual(filterMarketModels(models, { group: 'discounted', vendor: '后台厂商', endpoint: 'anthropic', search: ' TEST ' }), [model]);
  assert.equal(filterMarketModels(models, { endpoint: 'openai' }).length, 0);
  assert.equal(filterMarketModels(models, { group: 'discounted' }).length, 1);
});

test('balance provider directory counts unique visible model names across all eligible routes', () => {
  const options = ['cheap', 'standard', 'claude'].map((value) => ({ value }));
  const models = [
    { name: 'gpt', vendor: 'OpenAI', vendorIcon: '', groups: ['standard', 'cheap'] },
    { name: 'gpt', vendor: 'OpenAI', vendorIcon: 'OpenAI', groups: ['standard'] },
    { name: 'claude', vendor: 'Anthropic', groups: ['claude', 'private'] },
    { name: 'claude-mini', vendor: 'Anthropic', groups: ['claude'] },
    { name: 'universal', vendor: 'Public', groups: ['all'] },
    { name: 'internal', vendor: 'Internal Only', groups: ['private'] },
    { name: 'no-group', vendor: 'N/A', groups: [] },
  ];
  const directory = marketVendorDirectory(models, options);
  assert.deepEqual(directory, { modelCount: 4, vendors: [
    { name: 'OpenAI', icon: 'OpenAI', count: 1, groups: ['cheap', 'standard'] },
    { name: 'Anthropic', icon: '', count: 2, groups: ['claude'] },
    { name: 'Public', icon: '', count: 1, groups: ['cheap', 'standard', 'claude'] },
  ] });
  assert.equal(groupForMarketVendor(directory.vendors[0], 'standard'), 'standard');
  assert.equal(groupForMarketVendor(directory.vendors[0], 'claude'), 'cheap');
  assert.equal(groupForMarketVendor(directory.vendors[1], 'cheap'), 'claude');
  // A gift balance allowing only one route never leaks a paid-only or private provider.
  const gift = marketVendorDirectory(models, [options[0]]);
  assert.equal(gift.modelCount, 2);
  assert.deepEqual(gift.vendors.map(({ name }) => name), ['OpenAI', 'Public']);
  assert.deepEqual(marketVendorDirectory(models, []), { modelCount: 0, vendors: [] });
});

test('market category tabs classify actual supported endpoint types', () => {
  const rows = [
    { ...model, pricing: { supported_endpoint_types: ['anthropic'] } },
    { ...model, pricing: { supported_endpoint_types: ['image-generation'] } },
    { ...model, pricing: { supported_endpoint_types: ['embeddings'] } },
    { ...model, pricing: { supported_endpoint_types: ['jina-rerank'] } },
    { ...model, pricing: { supported_endpoint_types: [] } },
  ];
  assert.deepEqual(rows.map(marketModelKind), ['llm', 'image', 'embedding', 'other', 'llm']);
  assert.equal(filterMarketModels(rows, { kind: 'llm' }).length, 2);
  assert.equal(filterMarketModels(rows, { kind: 'image' }).length, 1);
});

test('upstream baseline and group price follow synced ratios, including zero', () => {
  const display = marketPriceDisplay(model, 'discounted', {});
  assert.equal(display.unit, '每百万 Tokens');
  assert.deepEqual(display.items, [['输入', '$5.00', '$2.50'], ['输出', '$25.00', '$12.50'], ['缓存创建', '$6.25', '$3.125'], ['缓存读取', '$0.50', '$0.25']]);
  assert.deepEqual(marketPriceDisplay(model, 'free', {}).items.map((item) => item.slice(1)), [['$5.00', '$0.00'], ['$25.00', '$0.00'], ['$6.25', '$0.00'], ['$0.50', '$0.00']]);
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, cache_ratio: 0, create_cache_ratio: null } }, 'basic', {}).items[2][1], '—');
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, cache_ratio: 0 } }, 'basic', {}).items[3][1], '$0.00');
  assert.equal(marketPriceDisplay(model, 'basic', { quota_display_type: 'CNY', usd_exchange_rate: 7 }).items[0][1], '¥35.00');
});

test('missing prices or ratios are never silently presented as free; dynamic modes are not guessed', () => {
  assert.equal(configuredGroupRatio({ basic: null }, 'basic'), null);
  assert.equal(configuredGroupRatio({ basic: -1 }, 'basic'), null);
  assert.equal(marketPriceDisplay(model, 'missing', {}).items[0][1], '—');
  assert.equal(marketPriceDisplay({ ...model, pricing: { quota_type: 1 } }, 'basic', {}).items[0][1], '—');
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, quota_type: 1, model_price: 0.2 } }, 'discounted', {}).items[0][2], '$0.10');
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, billing_mode: 'expression', quota_type: 1, model_price: 0 } }, 'basic', {}).mode, '动态计费价格需按规则计算');
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, quota_type: 1, model_price: 0.2 } }, 'discounted', {}).unit, '每次请求');
  assert.equal(marketPriceDisplay({ ...model, pricing: { ...model.pricing, billing_mode: 'expression' } }, 'discounted', {}).unit, '动态计费');
  assert.equal(estimatedGroupCredit(50000000, 0.5, { quota_per_unit: 500000 }), '$200.00');
  assert.equal(estimatedGroupCredit(50000000, 0, {}), '不扣额度');
  assert.equal(estimatedGroupCredit(null, 1, {}), '—');
});

test('expression tier prices are multiplied by the selected group ratio', () => {
  const expressionPricing = {
    tiers: [{ tier: { label: '基础档', conditions: [], inputPrice: 2, outputPrice: 8, cacheReadPrice: 0.2 }, kind: 'token' }],
    hasRequestRules: false,
  };
  const display = marketPriceDisplay({
    ...model,
    pricing: { ...model.pricing, billing_mode: 'tiered_expr' },
  }, 'discounted', {}, expressionPricing);
  assert.equal(display.unit, '每百万 Tokens');
  assert.deepEqual(display.items, [
    ['输入 · 基础档', '$2.00', '$1.00'],
    ['输出 · 基础档', '$8.00', '$4.00'],
    ['缓存读取 · 基础档', '$0.20', '$0.10'],
  ]);
  assert.deepEqual(marketPriceDisplay({
    ...model,
    pricing: { ...model.pricing, billing_mode: 'tiered_expr' },
  }, 'free', {}, expressionPricing).items.map((item) => item[2]), ['$0.00', '$0.00', '$0.00']);
});

test('expression price display preserves conditional tiers and request prices', () => {
  const expressionPricing = {
    tiers: [
      { tier: { label: '短上下文', conditions: [{ var: 'len', op: '<', value: 1000 }], inputPrice: 1, outputPrice: 3 }, kind: 'token' },
      { tier: { label: '长上下文', conditions: [], billingUnit: 'request', fixedPrice: 0.02 }, kind: 'token' },
    ],
    hasRequestRules: true,
  };
  const display = marketPriceDisplay({
    ...model,
    pricing: { ...model.pricing, billing_mode: 'tiered_expr' },
  }, 'discounted', {}, expressionPricing);
  assert.equal(display.unit, '价格单位见项目');
  assert.equal(display.items[0][0], '输入 · 短上下文 · 上下文长度 < 1000');
  assert.equal(display.items.at(-1)[2], '$0.01');
  assert.equal(display.note, '展示基础价格，实际费用可能受请求规则影响');
});

test('task expression prices use task units and the current group ratio', () => {
  const display = marketPriceDisplay({
    ...model,
    pricing: { ...model.pricing, billing_mode: 'tiered_expr' },
  }, 'discounted', {}, {
    tiers: [{
      kind: 'task',
      usageSchema: { seconds: { unit: 'second' } },
      tier: { label: '标准档', conditions: [], constant: 0, unitPrices: { seconds: 0.4 } },
    }],
    hasRequestRules: false,
  });
  assert.equal(display.unit, '任务用量价格（单位见项目）');
  assert.deepEqual(display.items, [['seconds（每秒） · 标准档', '$0.40', '$0.20']]);
});

test('unrecognized expression structures still fall back instead of guessing a price', () => {
  assert.equal(marketPriceDisplay({
    ...model,
    pricing: { ...model.pricing, billing_mode: 'tiered_expr' },
  }, 'discounted', {}, null).mode, '动态计费价格需按规则计算');
});
