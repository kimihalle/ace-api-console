// The upstream server generates six-character hexadecimal verification codes.
export function normalizeEmailVerificationCode(value) {
  return String(value ?? '').replace(/[^0-9a-f]/gi, '').slice(0, 6).toLowerCase();
}

export function isValidEmailVerificationCode(value) {
  return /^[0-9a-f]{6}$/i.test(String(value ?? ''));
}
