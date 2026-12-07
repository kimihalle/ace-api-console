import test from 'node:test';
import assert from 'node:assert/strict';

import { accountProfile, createAccountDrawerActions, customerSupportChannels } from './account-profile.js';

test('account drawer action closes before navigating or signing out', () => {
  const events = [];
  const actions = createAccountDrawerActions({
    onClose: () => events.push('close'),
    onNavigate: (page) => events.push(`navigate:${page}`),
    onSignOut: () => events.push('signout'),
    onAdmin: () => events.push('admin'),
  });

  actions.recharge();
  actions.profile();
  actions.admin();
  actions.signOut();
  assert.deepEqual(events, [
    'close', 'navigate:plans',
    'close', 'navigate:profile',
    'close', 'admin',
    'close', 'signout',
  ]);
});

test('account profile includes public details and chooses the right password scope', () => {
  const profile = accountProfile({
    username: 'demo-user', email: 'demo@example.com', group: 'default',
    role: 10, created_at: 1765000000, has_password: true,
  });
  assert.equal(profile.username, 'demo-user');
  assert.equal(profile.email, 'demo@example.com');
  assert.equal(profile.group, 'default');
  assert.equal(profile.role, '管理员');
  assert.equal(profile.createdAt, 1765000000);
  assert.equal(profile.passwordScope, 'account.password.change');
  assert.equal(accountProfile({ has_password: false }).passwordScope, 'account.password.set');
});

test('customer support only returns configured safe contacts', () => {
  assert.deepEqual(customerSupportChannels({
    customer_support: {
      qq: '12345678',
      wechat: '25code_support',
      telegram: '@code_helper',
      telegram_enabled: false,
    },
  }), [
    { type: 'qq', label: 'QQ', value: '12345678', href: 'https://wpa.qq.com/msgrd?v=3&uin=12345678&site=qq&menu=yes' },
    { type: 'wechat', label: '微信', value: '25code_support', href: '' },
  ]);
  assert.deepEqual(customerSupportChannels({ customer_support: [{ type: 'tg', value: 'https://t.me/example' }] }), [
    { type: 'telegram', label: 'Telegram', value: 'https://t.me/example', href: 'https://t.me/example' },
  ]);
});

