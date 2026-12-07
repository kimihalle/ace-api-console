const CONTACT_KEYS = {
  qq: ['qq', 'QQ', 'qq_number', 'qqNumber', 'qq_contact'],
  wechat: ['wechat', 'weChat', 'weixin', 'weixin_id', 'wechat_id', 'wechat_contact'],
  telegram: ['telegram', 'Telegram', 'tg', 'telegram_url', 'telegram_link'],
};

function contactText(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (!value || typeof value !== 'object' || value.enabled === false) return '';
  for (const key of ['value', 'account', 'id', 'username', 'url', 'link', 'contact', 'number']) {
    const item = value[key];
    if ((typeof item === 'string' || typeof item === 'number') && String(item).trim()) return String(item).trim();
  }
  return '';
}

function readValue(source, keys) {
  for (const key of keys) {
    const value = contactText(source?.[key]);
    if (value) return value;
  }
  return '';
}

function supportHref(type, value) {
  if (type === 'qq' && /^\d{5,12}$/.test(value)) {
    return `https://wpa.qq.com/msgrd?v=3&uin=${encodeURIComponent(value)}&site=qq&menu=yes`;
  }
  if (type === 'telegram') {
    if (/^https:\/\//i.test(value)) return value;
    const username = value.replace(/^@/, '');
    if (/^[A-Za-z0-9_]{5,32}$/.test(username)) return `https://t.me/${username}`;
  }
  return '';
}

/** Read the optional public support object across current/legacy field shapes. */
export function customerSupportChannels(status) {
  const support = status?.customer_support || status?.customerSupport || status?.CustomerSupport;
  if (!support || typeof support !== 'object') return [];

  const list = Array.isArray(support) ? support : Array.isArray(support.channels) ? support.channels : [];
  const normalized = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object' || item.enabled === false) continue;
    const rawType = String(item.type || item.key || item.platform || '').toLowerCase();
    const type = /^(qq|q{2})$/.test(rawType) ? 'qq' : /^(wechat|weixin|wechatpay)$/.test(rawType) ? 'wechat' : /^(telegram|tg)$/.test(rawType) ? 'telegram' : '';
    const value = contactText(item);
    if (type && value) normalized.set(type, value);
  }

  if (!Array.isArray(support)) {
    for (const [type, keys] of Object.entries(CONTACT_KEYS)) {
      const enabled = support[`${type}_enabled`] ?? support[`${type}Enabled`];
      if (enabled === false) continue;
      const value = readValue(support, keys);
      if (value) normalized.set(type, value);
    }
  }

  return [...normalized].map(([type, value]) => ({
    type,
    label: type === 'qq' ? 'QQ' : type === 'wechat' ? '微信' : 'Telegram',
    value,
    href: supportHref(type, value),
  }));
}

export function accountProfile(user = {}) {
  const role = Number(user.role) >= 10 || user.role === 'admin' || user.is_admin === true
    ? '管理员'
    : '用户';
  return {
    username: user.username || user.display_name || '—',
    email: user.email || '—',
    group: user.group || '—',
    role,
    createdAt: Number(user.created_at || user.createdAt) || 0,
    hasPassword: user.has_password !== false,
    passwordScope: user.has_password === false ? 'account.password.set' : 'account.password.change',
  };
}

export function createAccountDrawerActions({ onClose, onNavigate, onSignOut, onAdmin }) {
  const navigate = (page) => () => {
    onClose?.();
    onNavigate?.(page);
  };
  return {
    home: navigate('home'),
    dashboard: navigate('dashboard'),
    recharge: navigate('plans'),
    profile: navigate('profile'),
    admin: () => { onClose?.(); onAdmin?.(); },
    signOut: () => { onClose?.(); onSignOut?.(); },
  };
}

