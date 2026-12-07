import test from 'node:test';
import assert from 'node:assert/strict';
import { editImage } from './newapi.js';

test('image reference edits use multipart image data and retain the image-studio request marker', async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      headers: { get: (name) => name === 'X-Oneapi-Request-Id' ? 'edit-request-1' : null },
      json: async () => ({ data: [{ url: 'https://images.example/result.png' }] }),
    };
  };

  try {
    const image = new Blob(['reference-image-data'], { type: 'image/png' });
    const result = await editImage('sk-example', { model: 'image-model', prompt: 'change the sky', n: 2 }, image);
    assert.equal(captured.url, '/v1/images/edits');
    assert.equal(captured.options.method, 'POST');
    assert.equal(captured.options.headers.Authorization, 'Bearer sk-example');
    assert.equal(captured.options.headers['X-Ace-Image-Studio'], '1');
    assert.equal(captured.options.headers['Content-Type'], undefined);
    assert.ok(captured.options.body instanceof FormData);
    assert.equal(captured.options.body.get('model'), 'image-model');
    assert.equal(captured.options.body.get('prompt'), 'change the sky');
    assert.equal(captured.options.body.get('n'), '2');
    assert.equal(captured.options.body.get('image').name, 'reference.png');
    assert.equal(await captured.options.body.get('image').text(), 'reference-image-data');
    assert.equal(result.requestId, 'edit-request-1');
    assert.equal(result.data.data[0].url, 'https://images.example/result.png');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
