import test from 'node:test';
import assert from 'node:assert/strict';
import { getLanguage, getLocale, setLanguage, subscribeLanguage, t, LANGUAGE_KEY, formatDuration } from './i18n.js';
import { messages } from './messages.js';
import { usageColumns, usageCsvRow } from './usage-format.js';
import { availableMarketGroups } from './model-marketplace.js';

test('language switching updates copy, valid Intl locales, CSV and configured labels', () => {
  setLanguage('en');
  assert.equal(getLocale(), 'en-US');
  assert.equal(t('仪表盘'), 'Dashboard');
  assert.equal(t('{count} 个模型', { count: 12 }), '12 models');
  assert.equal(t('第 {page} / {pages} 页', { page: 2, pages: 3 }), 'Page 2 of 3');
  assert.equal(t('未来 7 天将过期 {amount} · 最近到期 {date}', { amount: '$2.00', date: 'Dec 8, 2026' }), 'Expiring in the next 7 days: $2.00 · next expiry Dec 8, 2026');
  assert.equal(usageColumns.map((column) => t(column))[0], 'Time');
  assert.equal(usageCsvRow({ type: 2 }, {}).at(-1), 'Succeeded');
  assert.deepEqual(availableMarketGroups({ default: 'Default group', custom: '自定义运营分组' }, { default: 1, custom: 0.5 }), [
    { value: 'default', label: 'Default group', description: 'Default group' }, { value: 'custom', label: 'custom', description: '自定义运营分组' },
  ]);
  assert.equal(t('自定义站点/模型名称'), '自定义站点/模型名称');
  assert.equal(t('__proto__'), '__proto__');
  assert.equal(formatDuration({ duration_unit: 'month', duration_value: 2 }), '2 months');
  setLanguage('zh');
  assert.equal(getLocale(), 'zh-CN');
  assert.equal(t('Invalid parameters'), '参数无效');
  assert.equal(formatDuration({ duration_unit: 'month', duration_value: 2 }), '2 月');
  assert.equal(t('Dashboard'), '仪表盘');
  assert.equal(t('第 {page} / {pages} 页', { page: 2, pages: 3 }), '第 2 / 3 页');
  assert.equal(t('未来 7 天将过期 {amount} · 最近到期 {date}', { amount: '$2.00', date: '2026/12/08' }), '未来 7 天将过期 $2.00 · 最近到期 2026/12/08');
});

test('usage duration header and export follow language changes without changing recorded seconds', () => {
  const previous = getLanguage();
  try {
    setLanguage('en');
    assert.equal(t('耗时'), 'Duration');
    assert.equal(t('首字 / 耗时'), 'First token / Duration');
    assert.equal(t('输入 / 输出 Token'), 'Input / Output tokens');
    assert.equal(t('每日消费曲线图'), 'Daily spending line chart');
    assert.equal(t('消耗额度（USD）'), 'Credits used (USD)');
    assert.equal(t('总消耗 Token'), 'Total tokens used');
    assert.equal(usageCsvRow({ type: 2, use_time: 5 }, {})[usageColumns.indexOf('耗时')], '5s');
    setLanguage('zh');
    assert.equal(t('耗时'), '耗时');
    assert.equal(t('首字 / 耗时'), '首字 / 耗时');
    assert.equal(usageCsvRow({ type: 2, use_time: 5 }, {})[usageColumns.indexOf('耗时')], '5s');
  } finally {
    setLanguage(previous);
  }
});

test('selection persists without reload and blocked storage has an in-memory fallback', async () => {
  const previous = globalThis.localStorage;
  const previousDocument = globalThis.document;
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  globalThis.document = { documentElement: { lang: '' } };
  let updates = 0;
  const unsubscribe = subscribeLanguage(() => updates++);
  try {
    setLanguage('en');
    setLanguage('en');
    setLanguage('unsupported');
    assert.equal(updates, 1);
    assert.equal(values.get(LANGUAGE_KEY), 'en');
    assert.equal(document.documentElement.lang, 'en-US');
    const reloaded = await import('./i18n.js?persisted-test');
    assert.equal(reloaded.getLanguage(), 'en');
    globalThis.localStorage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
    setLanguage('zh');
    assert.equal(getLanguage(), 'zh');
    const blocked = await import('./i18n.js?blocked-storage-test');
    assert.equal(blocked.getLanguage(), 'zh');
  } finally {
    unsubscribe();
    globalThis.localStorage = previous;
    globalThis.document = previousDocument;
    setLanguage('zh');
  }
});

test('every interface translation is nonempty and preserves interpolation parameters', () => {
  for (const [key, value] of Object.entries(messages)) {
    assert.ok(value.trim(), key);
    assert.deepEqual([...key.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), key);
  }
});

test('announcement counts and mark-read actions use announcement-specific translations', () => {
  const previous = getLanguage();
  try {
    setLanguage('en');
    assert.equal(t('共 {count} 条公告', { count: 9 }), '9 announcements');
    assert.equal(t('共 {count} 条', { count: 9 }), '9 orders');
    assert.equal(t('全部标为已读'), 'Mark all announcements as read');
    assert.equal(t('{count} 条未读', { count: 2 }), '2 unread');
    setLanguage('zh');
    assert.equal(t('共 {count} 条公告', { count: 9 }), '共 9 条公告');
  } finally {
    setLanguage(previous);
  }
});

test('usage summary translations distinguish lifetime spend from the filtered request metrics', () => {
  const previous = getLanguage();
  try {
    setLanguage('en');
    assert.equal(t('账户累计，不受下方筛选影响'), 'Account total, unaffected by the filters below');
    assert.equal(t('总请求数'), 'Total requests');
    assert.equal(t('平均耗时'), 'Average duration');
    assert.equal(t('当前筛选范围'), 'Current filters');
  } finally {
    setLanguage(previous);
  }
});

test('daily check-in labels and rewards follow the selected language', () => {
  const previous = getLanguage();
  try {
    setLanguage('en');
    assert.equal(t('每日签到'), 'Daily check-in');
    assert.equal(t('签到可随机领取 {v0}–{v1}', { v0: '$0.01', v1: '$0.10' }), 'Check in for a random reward of $0.01–$0.10');
    assert.equal(t('签到成功，获得 {v0}', { v0: '$0.05' }), 'Check-in complete · received $0.05');
    setLanguage('zh');
    assert.equal(t('每日签到'), '每日签到');
    assert.equal(t('You can only check in once per day'), '每天只能签到一次');
  } finally {
    setLanguage(previous);
  }
});

test('public landing and account screen copy is localized', () => {
  const previous = getLanguage();
  try {
    setLanguage('en');
    assert.equal(t('调用你需要的模型，从一个 API 开始'), 'One API for the models you need');
    assert.equal(t('模型服务账户'), 'Model service account');
    assert.equal(t('登录后可查看当前账户可调用的模型和价格。'), 'Sign in to see the models and pricing available to your account.');
    assert.equal(t('查看调用示例'), 'See an API example');
    assert.equal(t('连接多种模型。'), 'Connect every model you need.');
    setLanguage('zh');
    assert.equal(t('模型服务账户'), '模型服务账户');
  } finally {
    setLanguage(previous);
  }
});
