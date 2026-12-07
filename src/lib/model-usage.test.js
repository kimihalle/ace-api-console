import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateModelUsage } from './model-usage.js';

const period = {
  dates: [new Date(2026, 11, 1), new Date(2026, 11, 2)],
  start: new Date(2026, 11, 1).getTime() / 1000,
  end: new Date(2026, 11, 2, 23, 59, 59).getTime() / 1000,
};
const ts = (day, hour = 0) => new Date(2026, 11, day, hour).getTime() / 1000;

test('groups daily model spend and request counts from quota_data fields', () => {
  const result = aggregateModelUsage([
    { created_at: ts(1), model_name: 'alpha', quota: 500000, count: 3 },
    { created_at: ts(1, 15), model_name: 'beta', quota: 250000, count: 2 },
    { created_at: ts(2), model_name: 'alpha', quota: 250000, count: 4 },
  ], period);
  assert.deepEqual(result.chartNames, ['alpha', 'beta']);
  assert.equal(result.bars[0].segments.alpha, 500000);
  assert.equal(result.bars[0].segments.beta, 250000);
  assert.equal(result.bars[1].segments.alpha, 250000);
  assert.equal(result.totalQuota, 1000000);
  assert.equal(result.totalCount, 9);
  assert.deepEqual(result.requests, [{ name: 'alpha', count: 7 }, { name: 'beta', count: 2 }]);
  assert.equal(result.hasRecords, true);
});

test('keeps unknown labels, folds lower models into other, and distinguishes no rows', () => {
  const result = aggregateModelUsage([
    { created_at: ts(1), model_name: '', quota: 0, count: 1 },
    { created_at: ts(1), model_name: 'b', quota: 2, count: 1 },
    { created_at: ts(1), model_name: 'c', quota: 1, count: 1 },
    { created_at: ts(1), model_name: 'd', quota: 0, count: 1 },
  ], period, { limit: 2, otherLabel: 'Other', unknownLabel: 'Unknown' });
  assert.deepEqual(result.chartNames, ['b', 'c', 'Other']);
  assert.equal(result.bars[0].segments.Other, 0);
  assert.equal(result.requests.at(-1).name, 'Other');
  assert.equal(result.requests.at(-1).count, 2);
  assert.equal(result.modelCount, 4);
  assert.equal(result.hasRecords, true);
  assert.equal(aggregateModelUsage([], period).hasRecords, false);
});

test('ignores records outside the supplied date window and rejects malformed totals', () => {
  assert.equal(aggregateModelUsage([{ created_at: ts(3), model_name: 'x', quota: 1, count: 1 }], period).totalCount, 0);
  assert.throws(() => aggregateModelUsage([{ created_at: ts(1), model_name: 'x', quota: -1, count: 1 }], period));
  assert.throws(() => aggregateModelUsage({}, period));
});
