import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidEmailVerificationCode, normalizeEmailVerificationCode } from './email-verification.js';

test('email verification input accepts the server six-character hexadecimal code', () => {
  assert.equal(normalizeEmailVerificationCode('a1b2c3'), 'a1b2c3');
  assert.equal(normalizeEmailVerificationCode('A1B2C3'), 'a1b2c3');
  assert.equal(normalizeEmailVerificationCode('a1-b2 c3xyz'), 'a1b2c3');
  assert.equal(normalizeEmailVerificationCode('a1b2c3d'), 'a1b2c3');
  assert.equal(isValidEmailVerificationCode('a1b2c3'), true);
  assert.equal(isValidEmailVerificationCode('123456'), true);
  assert.equal(isValidEmailVerificationCode('a1b2c'), false);
});

test('email verification input accepts all hexadecimal letters and no other letters', () => {
  assert.equal(normalizeEmailVerificationCode('abcdef'), 'abcdef');
  assert.equal(normalizeEmailVerificationCode('ABCDEF'), 'abcdef');
  assert.equal(normalizeEmailVerificationCode('gh1234'), '1234');
});
