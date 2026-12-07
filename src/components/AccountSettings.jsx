import { AccountAvatar } from './Identity.jsx';
import { ArrowLeft, Calendar, ExternalLink, Mail, ShieldCheck, UserRoundPlus } from './icons.jsx';
import { accountProfile, customerSupportChannels } from '../lib/account-profile.js';
import { formatNumber, formatQuotaDisplay } from '../lib/usage-format.js';
import { getLocale, t } from '../lib/i18n.js';
import './account-drawer.css';

function registeredAt(seconds) {
  if (!seconds) return '—';
  const ms = seconds > 1e12 ? seconds : seconds * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(getLocale());
}

export default function AccountSettings({ user, status, onBack, onChangePassword }) {
  const profile = accountProfile(user);
  const support = customerSupportChannels(status);
  const info = [
    { label: '用户名', value: profile.username },
    { label: '邮箱', value: profile.email },
    { label: '注册时间', value: registeredAt(profile.createdAt), icon: Calendar },
    { label: '用户类型', value: profile.role, icon: ShieldCheck },
    { label: '当前分组', value: profile.group },
  ];

  return <div className='page-stack account-settings-page'>
    <div className='account-settings-heading'>
      <div>
        <span className='account-settings-eyebrow'>{t('账户中心')}</span>
        <h1>{t('个人设置')}</h1>
        <p>{t('查看账户资料、安全设置和客服联系方式。')}</p>
      </div>
      <button type='button' className='button outline' onClick={onBack}><ArrowLeft size={16} />{t('返回控制台')}</button>
    </div>

    <section className='account-settings-overview' aria-label={t('账户概览')}>
      <div className='account-settings-user'>
        <AccountAvatar user={user} name={profile.username} className='account-settings-avatar' />
        <div className='account-settings-user-copy'>
          <h2>{profile.username}</h2>
          <span><Mail size={14} />{profile.email}</span>
        </div>
        <span className='account-settings-role'><ShieldCheck size={14} />{t(profile.role)}</span>
      </div>
      <div className='account-settings-metrics'>
        <div><span>{t('余额')}</span><strong>{formatQuotaDisplay(user?.quota, status)}</strong></div>
        <div><span>{t('已使用')}</span><strong>{formatQuotaDisplay(user?.used_quota, status)}</strong></div>
        <div><span>{t('调用次数')}</span><strong>{formatNumber(user?.request_count || 0)}</strong></div>
      </div>
    </section>

    <section className='account-settings-section'>
      <header><div><h2>{t('账户信息')}</h2><p>{t('这些信息来自当前登录账户。')}</p></div></header>
      <div className='account-settings-info-list'>
        {info.map(({ label, value, icon: Icon }) => <div className='account-settings-info-row' key={label}>
          <span>{Icon && <Icon size={15} />}{t(label)}</span>
          <strong>{value || '—'}</strong>
        </div>)}
      </div>
    </section>

    <section className='account-settings-section account-settings-security'>
      <header><div><h2>{t('账户安全')}</h2><p>{t('在 25code 账户中心完成密码修改和身份验证。')}</p></div></header>
      <div className='account-settings-password-entry'>
        <div><strong>{t(profile.hasPassword ? '修改登录密码' : '设置登录密码')}</strong><span>{t('提交时会验证当前密码、身份验证器、通行密钥或已绑定账户。')}</span></div>
        <button className='button primary' type='button' onClick={onChangePassword}>{t(profile.hasPassword ? '修改密码' : '设置密码')}</button>
      </div>
    </section>

    {support.length > 0 && <section className='account-settings-section account-settings-customer-service'>
      <header><div><h2><UserRoundPlus size={18} />{t('客服信息')}</h2><p>{t('如需帮助，请通过以下已配置的客服渠道联系。')}</p></div></header>
      <div className='account-settings-support-list'>
        {support.map((contact) => contact.href
          ? <a key={contact.type} href={contact.href} target='_blank' rel='noopener noreferrer'><span>{t(contact.label)}</span><strong>{contact.value}</strong><ExternalLink size={14} /></a>
          : <div key={contact.type}><span>{t(contact.label)}</span><strong>{contact.value}</strong></div>)}
      </div>
    </section>}
  </div>;
}
