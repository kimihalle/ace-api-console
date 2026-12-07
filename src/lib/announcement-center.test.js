import test from 'node:test';
import assert from 'node:assert/strict';
import { announcementPreview, announcementState, announcementTransition, sortAnnouncements } from './announcement-center.js';

const items = [{ version: 'new', published: '2026-11-07T12:00:00Z' }, { version: 'old', published: '2026-11-06T12:00:00Z' }];
const sync = (state, overrides = {}) => announcementTransition(state, { type: 'sync', userId: 1, items, read: new Set(), blocked: false, ...overrides });

test('only the latest unread is prompted: opening sets no read receipt and closing does not show the rest of the batch', () => {
  const read = new Set();
  const opened = sync(announcementState, { read });
  assert.equal(opened.selected, 'new');
  assert.equal(read.size, 0);
  assert.equal(sync(announcementState, { read: new Set(['new']) }).selected, 'old');
  const closed = announcementTransition(opened, { type: 'close' });
  assert.equal(sync(closed, { read }).selected, null);
  const updated = sync(closed, { items: [{ version: 'edited' }, ...items] });
  assert.equal(updated.selected, 'edited');
});

test('inbox visits suppress all versions offered there, without marking them read or suppressing the next publication', () => {
  const read = new Set(['old']);
  const visited = sync(sync(announcementState, { blocked: true }), { inboxActive: true, read });
  assert.equal(visited.selected, null);
  assert.equal(sync(visited, { read }).selected, null);
  const arrivals = [{ version: 'next' }, ...items];
  const refreshed = sync(visited, { inboxActive: true, read, items: arrivals });
  assert.equal(refreshed.selected, null);
  assert.equal(sync(refreshed, { items: arrivals, read }).selected, null);
  assert.deepEqual([...read], ['old']);
  assert.equal(sync(refreshed, { items: [{ version: 'after-visit' }, ...arrivals] }).selected, 'after-visit');
  assert.equal(sync(sync(announcementState), { inboxActive: true }).selected, null);
});

test('blocked pages defer reminders; removed and externally read entries do not remain selected', () => {
  const deferred = sync(announcementState, { blocked: true });
  assert.equal(deferred.selected, null);
  const initial = sync(deferred);
  assert.equal(initial.selected, 'new');
  assert.equal(sync(initial, { items: [items[1]] }).selected, null);
  assert.equal(sync(initial, { items: [] }).selected, null);
  assert.equal(sync(initial, { read: new Set(['new']) }).selected, null);
  assert.equal(sync(announcementState, { read: new Set(['new', 'old']) }).selected, null);
});

test('switching users resets prompt history without revealing a stale notice', () => {
  const visited = sync(announcementState, { inboxActive: true });
  const signedOut = sync(visited, { userId: null });
  assert.equal(signedOut.selected, null);
  assert.equal(signedOut.userId, null);
  const switched = sync(visited, { userId: 2 });
  assert.equal(switched.userId, 2);
  assert.equal(switched.selected, 'new');
  assert.equal(sync(switched, { userId: 1, read: new Set(['new', 'old']) }).selected, null);
});

test('dated notices are newest first, undated legacy Notice stays accessible without mutating input', () => {
  const input = [{ version: 'legacy', published: '' }, items[1], { version: 'invalid', published: 'unknown' }, items[0]];
  assert.deepEqual(sortAnnouncements(input).map((item) => item.version), ['new', 'old', 'legacy', 'invalid']);
  assert.equal(input[0].version, 'legacy');
});

test('list preview extracts readable titles and summaries, not Markdown syntax or link destinations', () => {
  assert.deepEqual(announcementPreview({ content: '# **视频模型上线**\n\n支持 [模型调用](https://example.test/secret) 与 `API`。' }), { title: '视频模型上线', summary: '支持 模型调用 与 API。' });
  assert.deepEqual(announcementPreview({ title: '价格调整', content: '新的计费方式\n更多说明' }), { title: '价格调整', summary: '新的计费方式 更多说明' });
  assert.deepEqual(announcementPreview({ content: '只有一句公告' }), { title: '只有一句公告', summary: '' });
  assert.deepEqual(announcementPreview({ content: '<h2>更新 &amp; 通知</h2><p>说明</p><script>alert(1)</script>' }), { title: '更新 & 通知', summary: '说明' });
  assert.deepEqual(announcementPreview({ content: '![模型图片](https://example.test/image.png)\n\n新增模型' }), { title: '模型图片', summary: '新增模型' });
  assert.ok(announcementPreview({ content: '很长的公告'.repeat(100) }).title.length <= 81);
});
