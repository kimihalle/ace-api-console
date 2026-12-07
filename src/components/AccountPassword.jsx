import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LoaderCircle, ShieldCheck } from './icons.jsx';
import { createPasswordSecurityProof, getPasswordVerificationRequirements, passwordPolicyError, updateAccountPassword } from '../lib/password-security.js';
import { acceptAuthRotation } from '../lib/newapi.js';
import { t } from '../lib/i18n.js';
import './account-password.css';

const methodLabels = {
  password: '当前密码验证',
  '2fa': '身份验证器',
  passkey: '通行密钥',
  oauth: '已绑定的第三方账户',
  session: '当前登录会话',
};
const methodOrder = ['passkey', '2fa', 'password', 'oauth', 'session'];
const setBoundedPassword = (setter, value) => { if ([...value].length <= 128) setter(value); };

export default function AccountPassword({ user, onBack, onRequireLogin }) {
  const hasPassword = user?.has_password !== false;
  const scope = hasPassword ? 'account.password.change' : 'account.password.set';
  const [requirements, setRequirements] = useState(null);
  const [requirementsBusy, setRequirementsBusy] = useState(true);
  const [requirementsError, setRequirementsError] = useState('');
  const [method, setMethod] = useState('');
  const [provider, setProvider] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setRequirementsBusy(true);
    setRequirementsError('');
    getPasswordVerificationRequirements(scope, controller.signal).then((result) => {
      setRequirements(result);
      const available = result.methods.filter((item) => item.available).map((item) => item.method);
      setMethod((current) => available.includes(current) ? current : methodOrder.find((item) => available.includes(item)) || '');
      setProvider(result.oauth_providers?.[0]?.slug || '');
    }).catch((issue) => {
      if (!controller.signal.aborted) setRequirementsError(issue.message || t('读取安全验证方式失败，请稍后重试。'));
    }).finally(() => { if (!controller.signal.aborted) setRequirementsBusy(false); });
    return () => controller.abort();
  }, [scope]);

  const availableMethods = useMemo(() => (requirements?.methods || [])
    .filter((item) => item.available && (item.method !== 'oauth' || requirements.oauth_providers?.length))
    .sort((a, b) => methodOrder.indexOf(a.method) - methodOrder.indexOf(b.method)), [requirements]);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (requirementsBusy || busy) return;
    if (requirementsError || !requirements || !method) {
      setError(requirementsError || t('当前账户没有可用的安全验证方式，请联系管理员。'));
      return;
    }
    const policyError = passwordPolicyError(currentPassword, password, confirmation);
    if (policyError) { setError(t(policyError)); return; }
    if (hasPassword && !currentPassword) { setError(t('请输入当前密码')); return; }
    if (method === '2fa' && !verificationCode.trim()) { setError(t('请输入身份验证器代码')); return; }
    if (method === 'oauth' && !provider) { setError(t('请选择已绑定的验证账户')); return; }

    const controller = new AbortController();
    setBusy(true);
    try {
      const proofToken = await createPasswordSecurityProof({
        scope, method, password: currentPassword, code: verificationCode,
        provider, requirements, signal: controller.signal,
      });
      const rotatedSession = await updateAccountPassword({ password, originalPassword: currentPassword, proofToken, signal: controller.signal });
      acceptAuthRotation(rotatedSession);
      setCurrentPassword(''); setPassword(''); setConfirmation(''); setVerificationCode('');
      setSuccess(true);
      // End the rotated session immediately; the next visit must use the new password.
      if (onRequireLogin) await onRequireLogin();
    } catch (issue) {
      setError(issue.message || t('修改密码失败，请稍后重试。'));
    } finally {
      setBusy(false);
    }
  };

  const availableReason = requirements?.methods?.filter((item) => !item.available && item.reason).map((item) => item.reason);

  return <div className="page-stack account-password-page">
    <div className="account-settings-heading">
      <div>
        <span className="account-settings-eyebrow">{t('账户中心')}</span>
        <h1>{t(hasPassword ? '修改登录密码' : '设置登录密码')}</h1>
        <p>{t('使用 25code 账户中心安全更新密码，无需进入管理后台。')}</p>
      </div>
      <button type="button" className="button outline" onClick={onBack}><ArrowLeft size={16} />{t('返回个人设置')}</button>
    </div>

    {success ? <section className="account-password-success">
      <span><CheckCircle2 size={22} /></span>
      <div><h2>{t('密码已更新')}</h2><p>{t('你的登录密码已安全更新。下次登录请使用新密码。')}</p></div>
      <button className="button primary" type="button" onClick={onBack}>{t('完成')}</button>
    </section> : <section className="account-password-panel">
      <div className="account-password-intro">
        <span className="account-password-icon"><ShieldCheck size={20} /></span>
        <div><strong>{t('账户安全验证')}</strong><p>{t('提交前会按账户已启用的方式验证身份，密码不会显示在地址栏中。')}</p></div>
      </div>

      {requirementsBusy ? <div className="account-password-loading"><LoaderCircle size={17} className="is-spinning" />{t('正在读取安全验证方式…')}</div> : <form className="account-password-form" onSubmit={submit}>
        {hasPassword && <label className="account-password-field">
          <span>{t('当前密码')}</span>
          <div className="account-password-input-wrap"><input autoComplete="current-password" type={showPasswords ? 'text' : 'password'} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} disabled={busy} required /><button type="button" aria-label={t(showPasswords ? '隐藏密码' : '显示密码')} onClick={() => setShowPasswords((value) => !value)}>{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
        </label>}

        <div className="account-password-field">
          <span>{t('身份验证方式')}</span>
          {!availableMethods.length ? <p className="account-password-method-empty">{t('当前账户没有可用于此操作的验证方式。')}{availableReason?.length > 0 && <small>{t(availableReason[0])}</small>}</p> : <div className="account-password-methods" role="radiogroup" aria-label={t('身份验证方式')}>
            {availableMethods.map((item) => <button type="button" role="radio" aria-checked={method === item.method} className={method === item.method ? 'is-selected' : ''} key={item.method} onClick={() => setMethod(item.method)} disabled={busy}>{t(methodLabels[item.method] || item.method)}</button>)}
          </div>}
        </div>

        {method === '2fa' && <label className="account-password-field"><span>{t('身份验证器代码')}</span><input className="account-password-control" autoComplete="one-time-code" inputMode="text" maxLength={9} value={verificationCode} onChange={(event) => setVerificationCode(event.target.value)} disabled={busy} placeholder={t('输入 6 位验证码或备用码')} /></label>}
        {method === 'oauth' && <label className="account-password-field"><span>{t('验证账户')}</span><select className="account-password-control" value={provider} onChange={(event) => setProvider(event.target.value)} disabled={busy}>{(requirements?.oauth_providers || []).map((item) => <option value={item.slug} key={item.slug}>{item.name}</option>)}</select><small>{t('点击提交后会打开第三方账户验证窗口。')}</small></label>}

        <div className="account-password-divider" />
        <label className="account-password-field"><span>{t('新密码')}</span><div className="account-password-input-wrap"><input autoComplete="new-password" type={showPasswords ? 'text' : 'password'} minLength={8} value={password} onChange={(event) => setBoundedPassword(setPassword, event.target.value)} disabled={busy} required /><button type="button" aria-label={t(showPasswords ? '隐藏密码' : '显示密码')} onClick={() => setShowPasswords((value) => !value)}>{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}</button></div><small>{t('密码需要 8–128 个字符。')}</small></label>
        <label className="account-password-field"><span>{t('确认新密码')}</span><div className="account-password-input-wrap"><input autoComplete="new-password" type={showPasswords ? 'text' : 'password'} minLength={8} value={confirmation} onChange={(event) => setBoundedPassword(setConfirmation, event.target.value)} disabled={busy} required /><button type="button" aria-label={t(showPasswords ? '隐藏密码' : '显示密码')} onClick={() => setShowPasswords((value) => !value)}>{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
        {(error || requirementsError) && <p className="account-password-error" role="alert">{t(error || requirementsError)}</p>}
        <div className="account-password-actions"><button className="button outline" type="button" onClick={onBack} disabled={busy}>{t('取消')}</button><button className="button primary" type="submit" disabled={busy || requirementsBusy || !availableMethods.length}>{busy && <LoaderCircle size={16} className="is-spinning" />}{t(busy ? '正在安全更新…' : hasPassword ? '确认修改密码' : '确认设置密码')}</button></div>
      </form>}
    </section>}
  </div>;
}
