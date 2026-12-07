import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePelicanHistory, pelicanGalleryRecords, pelicanGalleryView, pelicanTargetKey, pelicanWorkKey, successfulPelicanRecords } from './pelican-preview.js';

const work = (id, hour = id, model = 'same', group = 'a') => ({ group, model, latest: { id, hour, checked_at: hour + 1, status: 'success' } });

test('pelican group tabs default to all groups and scope shelves to the selected group', () => {
  const targets = [work(1, 1, 'one', 'gpt'), work(2, 2, 'two', 'claude'), work(3, 3, 'three', 'gpt')];
  assert.deepEqual(pelicanGalleryView(targets, null), {
    tabs: [null, 'gpt', 'claude'], active: null, shelves: [['gpt', [targets[0], targets[2]]], ['claude', [targets[1]]]],
  });
  assert.deepEqual(pelicanGalleryView(targets, 'claude'), {
    tabs: [null, 'gpt', 'claude'], active: 'claude', shelves: [['claude', [targets[1]]]],
  });
  assert.deepEqual(pelicanGalleryView([targets[0]], null), {
    tabs: ['gpt'], active: 'gpt', shelves: [['gpt', [targets[0]]]],
  });
  assert.equal(pelicanGalleryView(targets, 'removed').active, null);
});

test('gallery merges actual history by model, orders generations newest first and uses catalog only until history loads', () => {
  const first = work(10, 10), second = work(30, 30, 'other');
  const history = { [pelicanTargetKey(first)]: { loaded: true, records: [work(2, 2).latest, work(11, 11).latest, work(11, 11).latest] } };
  assert.deepEqual(pelicanGalleryRecords([first, second], history).map((item) => item.latest.id), [30, 11, 2]);
  history[pelicanTargetKey(second)] = { loaded: true, records: [] };
  assert.deepEqual(pelicanGalleryRecords([first, second], history).map((item) => item.latest.id), [11, 2]);
  history[pelicanTargetKey(first)] = { error: true };
  assert.deepEqual(pelicanGalleryRecords([first, second], history).map((item) => item.latest.id), [10]);
});

test('keys distinguish groups, models with delimiters, and successive works by the same model', () => {
  assert.notEqual(pelicanTargetKey(work(1, 1, 'c', 'a/b')), pelicanTargetKey(work(2, 2, 'b/c', 'a')));
  assert.notEqual(pelicanTargetKey(work(1, 1, 'same', 'a')), pelicanTargetKey(work(2, 2, 'same', 'b')));
  assert.notEqual(pelicanWorkKey(work(1)), pelicanWorkKey(work(2)));
});

test('public gallery and history exclude failed, running and unknown records, including catalog fallback', () => {
  const success = work(10);
  const failed = { ...work(30), latest: { ...work(30).latest, status: 'failed' } };
  const running = { ...work(20, 20, 'running'), latest: { ...work(20).latest, status: 'running' } };
  const unknown = { ...work(40, 40, 'unknown'), latest: { ...work(40).latest, status: undefined } };
  const records = [failed.latest, running.latest, unknown.latest, success.latest];
  assert.deepEqual(successfulPelicanRecords(records), [success.latest]);
  assert.deepEqual(pelicanGalleryRecords([failed, running, unknown], {}), []);
  const histories = { [pelicanTargetKey(failed)]: { loaded: true, records } };
  assert.deepEqual(pelicanGalleryRecords([failed, running, unknown], histories), [success]);
  assert.deepEqual(records.map((sample) => sample.status), ['failed', 'running', undefined, 'success']);
});

test('legacy history pagination can pass a failed-only page to reach older successes', () => {
  const target = work(30);
  const failedPage = { records: [{ id: 30, hour: 30, status: 'failed' }, { id: 20, hour: 20, status: 'running' }], next_before: 20 };
  const history = { loaded: true, records: failedPage.records, next: failedPage.next_before };
  const histories = { [pelicanTargetKey(target)]: history };
  assert.deepEqual(pelicanGalleryRecords([target], histories), []);
  assert.equal(history.next, 20);
  history.records = mergePelicanHistory(history.records, [work(10).latest]);
  history.next = 0;
  assert.deepEqual(pelicanGalleryRecords([target], histories).map((item) => item.latest.id), [10]);
  assert.deepEqual(successfulPelicanRecords(history.records).map((item) => item.id), [10]);
});
