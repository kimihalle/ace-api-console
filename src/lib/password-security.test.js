import test from 'node:test';
import assert from 'node:assert/strict';
import { createPasswordSecurityProof, passwordPolicyError, updateAccountPassword } from './password-security.js';

test('password policy matches the server Unicode character bounds and confirmation rules', () => {
  assert.equal(passwordPolicyError('old-password', 'new-pass-01', 'new-pass-01'), '');
  assert.equal(passwordPolicyError('', '密码123456', '密码123456'), '');
  assert.equal(passwordPolicyError('', 'short', 'short'), '新密码需要为 8–128 个字符');
  assert.equal(passwordPolicyError('', 'long'.repeat(33), 'long'.repeat(33)), '新密码需要为 8–128 个字符');
  assert.equal(passwordPolicyError('', 'new-pass-01', 'new-pass-02'), '两次输入的新密码不一致');
  assert.equal(passwordPolicyError('same-password', 'same-password', 'same-password'), '新密码不能与当前密码相同');
});

test('password changes require a scope-matched, single-use security proof header', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const data = calls.length === 1
      ? { proof_token: 'proof-once', method: 'password', scope: 'account.password.change', expires_at: Math.floor(Date.now() / 1000) + 60 }
      : { access_token: 'rotated-session-token', has_password: true };
    return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const requirements = { scope: 'account.password.change', password_encryption_enabled: false, methods: [{ method: 'password', available: true }] };
    const proof = await createPasswordSecurityProof({ scope: requirements.scope, method: 'password', password: 'current-password', requirements });
    assert.equal(proof, 'proof-once');
    const result = await updateAccountPassword({ password: 'new-password', originalPassword: 'current-password', proofToken: proof });
    assert.equal(result.access_token, 'rotated-session-token');
    assert.equal(calls[0].url.endsWith('/api/verify'), true);
    assert.deepEqual(JSON.parse(calls[0].init.body), { method: 'password', scope: 'account.password.change', password: 'current-password' });
    assert.equal(calls[1].url.endsWith('/api/user/self'), true);
    assert.equal(calls[1].init.headers.get('X-Security-Proof'), proof);
    assert.deepEqual(JSON.parse(calls[1].init.body), { password: 'new-password', original_password: 'current-password' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('password security proof rejects a mismatched scope and unavailable method before sending credentials', async () => {
  const originalFetch = globalThis.fetch;
  let sent = false;
  globalThis.fetch = async () => { sent = true; throw new Error('must not send'); };
  try {
    await assert.rejects(createPasswordSecurityProof({
      scope: 'account.password.set', method: 'password', password: 'current-password',
      requirements: { scope: 'account.password.change', methods: [{ method: 'password', available: true }] },
    }), /安全验证范围无效/);
    await assert.rejects(createPasswordSecurityProof({
      scope: 'account.password.change', method: 'password', password: 'current-password',
      requirements: { scope: 'account.password.change', methods: [{ method: 'password', available: false }] },
    }), /安全验证方式当前不可用/);
    assert.equal(sent, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
