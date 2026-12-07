import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n.js';
import { useLanguage } from '../lib/use-language.js';
import { completeOAuthLogin, newApi } from '../lib/newapi.js';
import { consumeOAuthLogin, OAUTH_LOGIN_KEY } from '../lib/auth-methods.js';
import { clearReferralCode } from '../lib/referrals.js';
import { SiteBrand } from './Identity.jsx';
import AuthPage from './AuthPage.jsx';

export default function OAuthCallback({ provider, onNavigate, onAuthenticated, branding }) {
  useLanguage();
  const [error, setError] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [redirect, setRedirect] = useState('/console/dashboard');
  const [popupCallback, setPopupCallback] = useState('');
  const exchange = useRef(null);
  const handlers = useRef({ onAuthenticated });
  handlers.current = { onAuthenticated };
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const callbackState = params.get('state') || '';
    const markerKey = `oauth_popup_flow:${provider}`;
    let popupMarker = null;
    try { popupMarker = JSON.parse(sessionStorage.getItem(markerKey) || 'null'); } catch { popupMarker = null; }
    if (window.opener && !window.opener.closed && popupMarker?.intent === 'verify' && popupMarker.state === callbackState) {
      try { sessionStorage.removeItem(markerKey); } catch { /* optional browser storage */ }
      window.history.replaceState(window.history.state, '', window.location.pathname);
      const message = {
        type: 'oauth:popup:callback', intent: 'verify', provider, state: callbackState,
        code: params.get('code') || undefined,
        error: params.get('error') || undefined,
        errorDescription: params.get('error_description') || undefined,
      };
      window.opener.postMessage(message, window.location.origin);
      setPopupCallback('pending');
      const receiveResult = (event) => {
        if (event.origin !== window.location.origin || event.source !== window.opener) return;
        const result = event.data;
        if (result?.type !== 'oauth:popup:result' || result.intent !== 'verify' || result.provider !== provider || result.state !== callbackState) return;
        setPopupCallback(result.success ? 'success' : 'error');
        if (!result.success) setError(result.message || t('第三方验证未完成，请返回页面重试。'));
      };
      window.addEventListener('message', receiveResult);
      return () => { active = false; window.removeEventListener('message', receiveResult); };
    }
    if (!exchange.current) exchange.current = (async () => {
      const search = window.location.search;
      if (!sessionStorage.getItem(OAUTH_LOGIN_KEY)) {
        // Native admin authorization/binding flows keep their original callback handler.
        window.location.replace(`/newapi-admin/oauth/${encodeURIComponent(provider)}${search}`);
        return null;
      }
      window.history.replaceState(window.history.state, '', window.location.pathname);
      const destination = await consumeOAuthLogin(sessionStorage, provider, params.get('state') || '');
      if (params.has('error')) throw new Error(t('已取消第三方授权，请返回登录页重试。'));
      if (!params.get('code')) throw new Error(t('未收到授权码，请返回登录页重试。'));
      const result = await completeOAuthLogin(provider, params.get('code'), params.get('state'));
      return { result, destination };
    })();
    exchange.current.then(async (completed) => {
      if (!active || !completed) return;
      const { result, destination } = completed;
      if (result.requiresVerification) {
        if (!result.challenge?.methods?.some((method) => method.available && ['2fa', 'passkey'].includes(method.method))) throw new Error(t('当前账户没有可用的验证方式，请联系管理员。'));
        setRedirect(destination); setChallenge(result.challenge);
      } else {
        const user = result.user || await newApi.currentUser();
        if (active) { clearReferralCode(); handlers.current.onAuthenticated(user, destination); }
      }
    }).catch((issue) => { if (active) setError(issue.message || t('请求失败，请稍后再试。')); });
    return () => { active = false; };
  }, [provider]);
  if (popupCallback) return <main className="auth-page">
    <section className="auth-form-side"><div className="auth-form-wrap">
      <div className="auth-inline-brand"><SiteBrand status={branding} onNavigate={onNavigate} /></div>
      <h1 className="auth-heading">{t(popupCallback === 'success' ? '验证已完成' : popupCallback === 'error' ? '验证未完成' : '正在完成安全验证…')}</h1>
      <p className="auth-description">{t(popupCallback === 'success' ? '请返回 25code 继续操作。' : popupCallback === 'error' ? '请关闭此窗口并返回 25code 重试。' : '验证完成后，此窗口会自动关闭。')}</p>
    </div></section>
  </main>;
  if (challenge) return <AuthPage branding={branding} mode="login" initialChallenge={challenge} onNavigate={onNavigate} onAuthenticated={(user) => onAuthenticated(user, redirect)} />;
  return <main className="auth-page">
    <section className="auth-form-side"><div className="auth-form-wrap">
      <div className="auth-inline-brand"><SiteBrand status={branding} onNavigate={onNavigate} /></div>
      <h1 className="auth-heading" aria-live="polite">{t(error ? '登录未完成' : '正在验证第三方授权…')}</h1>
      {error && <><div className="form-error" role="alert">{t(error)}</div><button className="auth-submit" onClick={() => onNavigate('/login')}>{t('返回登录')}</button></>}
    </div></section>
  </main>;
}
