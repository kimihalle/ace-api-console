import { encryptPassword, newApi, request } from './newapi.js';

const PASSWORD_SCOPES = new Set(['account.password.change', 'account.password.set']);
const POPUP_CALLBACK = 'oauth:popup:callback';
const POPUP_RESULT = 'oauth:popup:result';

export async function getPasswordVerificationRequirements(scope, signal) {
  if (!PASSWORD_SCOPES.has(scope)) throw new Error('安全验证范围无效');
  const requirements = await request(`/verify/methods?scope=${encodeURIComponent(scope)}`, {
    cache: 'no-store', signal,
  });
  if (requirements?.scope !== scope || !Array.isArray(requirements.methods)) {
    throw new Error('服务器未返回有效的安全验证方式');
  }
  return requirements;
}

export async function createPasswordSecurityProof({ scope, method, password, code, provider, requirements, signal }) {
  if (!PASSWORD_SCOPES.has(scope)) throw new Error('安全验证范围无效');
  if (requirements?.scope !== scope) throw new Error('安全验证范围无效');
  if (!requirements?.methods?.some((item) => item.method === method && item.available)) {
    throw new Error('该安全验证方式当前不可用');
  }

  let proof;
  if (method === 'password' || method === '2fa' || method === 'session') {
    const fields = method === 'password'
      ? (requirements.password_encryption_enabled ? await encryptPassword(password) : { password })
      : method === '2fa' ? { code: String(code || '').trim() } : {};
    if (method === 'password' && !password) throw new Error('请输入当前密码以完成身份验证');
    if (method === '2fa' && !fields.code) throw new Error('请输入身份验证器代码');
    proof = await request('/verify', {
      method: 'POST', signal, retry: false, cache: 'no-store',
      body: JSON.stringify({ method, scope, ...fields }),
    });
  } else if (method === 'passkey') {
    proof = await verifyPasskey(scope, signal);
  } else if (method === 'oauth') {
    proof = await verifyOAuth(scope, provider, signal);
  } else {
    throw new Error('不支持该安全验证方式');
  }

  if (!proof?.proof_token || proof.scope !== scope || proof.method !== method || Number(proof.expires_at) * 1000 <= Date.now()) {
    throw new Error('安全验证未返回有效凭证，请重新验证');
  }
  return proof.proof_token;
}

export async function updateAccountPassword({ password, originalPassword, proofToken, signal }) {
  if (!proofToken) throw new Error('缺少安全验证凭证');
  return request('/user/self', {
    method: 'PUT', signal, retry: false, cache: 'no-store',
    headers: { 'X-Security-Proof': proofToken },
    body: JSON.stringify({ password, ...(originalPassword ? { original_password: originalPassword } : {}) }),
  });
}

async function verifyPasskey(scope, signal) {
  if (!window.isSecureContext || !navigator.credentials?.get) {
    throw new Error('当前浏览器环境不支持通行密钥验证');
  }
  const begin = await request('/user/passkey/verify/begin', {
    method: 'POST', signal, retry: false, cache: 'no-store',
    body: JSON.stringify({ scope }),
  });
  if (!begin?.flow_token) throw new Error('通行密钥验证流程已失效，请重试');
  const options = begin.options?.publicKey || begin.options?.PublicKey || begin.options || begin;
  const publicKey = {
    ...options,
    challenge: base64UrlToArrayBuffer(options.challenge),
    ...(Array.isArray(options.allowCredentials) ? {
      allowCredentials: options.allowCredentials.map((item) => ({ ...item, id: base64UrlToArrayBuffer(item.id) })),
    } : {}),
  };
  const credential = await navigator.credentials.get({ publicKey, signal });
  if (!credential) throw new Error('通行密钥验证已取消');
  const assertion = buildAssertion(credential);
  return request('/user/passkey/verify/finish', {
    method: 'POST', signal, retry: false, cache: 'no-store',
    body: JSON.stringify({ flow_token: begin.flow_token, credential: assertion }),
  });
}

async function verifyOAuth(scope, provider, signal) {
  if (!provider) throw new Error('请选择已绑定的验证账户');
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('浏览器拦截了验证窗口，请允许弹出窗口后重试');
  const closePopup = () => { if (!popup.closed) popup.close(); };
  try {
    const [authorization, status] = await Promise.all([
      request('/oauth/state', {
        method: 'POST', signal, retry: false, cache: 'no-store',
        body: JSON.stringify({ provider, intent: 'verify', scope }),
      }),
      newApi.publicStatus(),
    ]);
    const state = typeof authorization === 'string' ? authorization : authorization?.flow_token || authorization?.state;
    const url = authorization?.authorization_url || oauthAuthorizationUrl(provider, state, status);
    if (!state || !url || !popup.sessionStorage) throw new Error('无法初始化第三方安全验证');
    const markerKey = `oauth_popup_flow:${provider}`;
    popup.sessionStorage.setItem(markerKey, JSON.stringify({ state, intent: 'verify' }));
    popup.location.replace(url);
    const callback = await waitForOAuthCallback(popup, provider, state, signal);
    const query = new URLSearchParams({ state });
    if (callback.code) query.set('code', callback.code);
    if (callback.error) query.set('error', callback.error);
    if (callback.errorDescription) query.set('error_description', callback.errorDescription);
    const proof = await request(`/oauth/${encodeURIComponent(provider)}?${query}`, {
      signal, retry: false, cache: 'no-store',
    });
    popup.postMessage({ type: POPUP_RESULT, intent: 'verify', provider, state, success: true }, window.location.origin);
    return proof;
  } catch (error) {
    try { popup.postMessage({ type: POPUP_RESULT, intent: 'verify', provider, success: false, message: '验证未完成，请返回页面重试。' }, window.location.origin); } catch { /* the popup may already be navigating */ }
    throw error;
  } finally {
    window.setTimeout(closePopup, 120);
  }
}

function waitForOAuthCallback(popup, provider, state, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      window.clearInterval(closedCheck);
      window.clearTimeout(timer);
    };
    const fail = (error) => { cleanup(); reject(error); };
    const onAbort = () => fail(signal.reason || new Error('验证已取消'));
    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const data = event.data;
      if (data?.type !== POPUP_CALLBACK || data.intent !== 'verify' || data.provider !== provider || data.state !== state) return;
      cleanup();
      if (data.error && !data.code) reject(new Error('第三方账户验证已取消'));
      else if (typeof data.code === 'string' || typeof data.error === 'string') resolve(data);
      else reject(new Error('第三方验证返回内容无效'));
    };
    const closedCheck = window.setInterval(() => {
      if (popup.closed) fail(new Error('第三方验证窗口已关闭'));
    }, 400);
    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = window.setTimeout(() => fail(new Error('第三方验证超时，请重试')), 10 * 60_000);
  });
}

function oauthAuthorizationUrl(provider, state, status = {}) {
  if (!state) return '';
  if (provider === 'github' && status.github_client_id) {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', status.github_client_id);
    url.searchParams.set('state', state);
    url.searchParams.set('scope', 'user:email');
    return url.href;
  }
  if (provider === 'discord' && status.discord_client_id) {
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id', status.discord_client_id);
    url.searchParams.set('redirect_uri', `${window.location.origin}/oauth/discord`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'identify openid');
    url.searchParams.set('state', state);
    return url.href;
  }
  if (provider === 'oidc' && status.oidc_authorization_endpoint && status.oidc_client_id) {
    const url = new URL(status.oidc_authorization_endpoint);
    url.searchParams.set('client_id', status.oidc_client_id);
    url.searchParams.set('redirect_uri', `${window.location.origin}/oauth/oidc`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid profile email');
    url.searchParams.set('state', state);
    return url.href;
  }
  if (provider === 'linuxdo' && status.linuxdo_client_id) {
    const url = new URL('https://connect.linux.do/oauth2/authorize');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', status.linuxdo_client_id);
    url.searchParams.set('state', state);
    return url.href;
  }
  const custom = status.custom_oauth_providers?.find((item) => item.slug === provider);
  if (custom?.authorization_endpoint && custom.client_id) {
    const url = new URL(custom.authorization_endpoint);
    url.searchParams.set('client_id', custom.client_id);
    url.searchParams.set('redirect_uri', `${window.location.origin}/oauth/${encodeURIComponent(provider)}`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    if (custom.scopes) url.searchParams.set('scope', custom.scopes);
    return url.href;
  }
  return '';
}

function base64UrlToArrayBuffer(value = '') {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0)).buffer;
}

function arrayBufferToBase64Url(value) {
  const bytes = new Uint8Array(value);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll(/=+$/g, '');
}

function buildAssertion(credential) {
  const response = credential.response;
  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    response: {
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle ? arrayBufferToBase64Url(response.userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
  };
}

export function passwordPolicyError(currentPassword, password, confirmation) {
  const length = [...password].length;
  if (password !== confirmation) return '两次输入的新密码不一致';
  if (length < 8 || length > 128) return '新密码需要为 8–128 个字符';
  if (currentPassword && password === currentPassword) return '新密码不能与当前密码相同';
  return '';
}
