import { useEffect, useState } from 'react';
import CopyIconButton from './CopyIconButton.jsx';
import { ChevronLeft, ChevronRight, Coins, Gift, Mail, RefreshCw, UserRoundPlus } from './icons.jsx';
import { newApi } from '../lib/newapi.js';
import { formatQuotaDisplay } from '../lib/usage-format.js';
import { useLanguage } from '../lib/use-language.js';
import './referral-card.css';

export default function ReferralCard({ user, status, promotion, code, loading, error, onRetry, onCopy, onTransfer }) {
  const { t, locale } = useLanguage();
  const promoted = promotion?.enabled === true;
  const [registrations, setRegistrations] = useState({ page: 0, items: [], total: 0 });
  const [registrationsPage, setRegistrationsPage] = useState(1);
  const [registrationsLoading, setRegistrationsLoading] = useState(false);
  const [registrationsError, setRegistrationsError] = useState(false);
  const [registrationsRevision, setRegistrationsRevision] = useState(0);
  const codeAvailable = promoted ? promotion.code_enabled && promotion.code : code;
  const link = codeAvailable ? `${location.origin}/register?aff=${encodeURIComponent(codeAvailable)}` : '';

  useEffect(() => {
    if (!promoted) return undefined;
    let active = true;
    setRegistrationsLoading(true);
    setRegistrationsError(false);
    newApi.promotionReferrals(registrationsPage, 8).then((result) => {
      if (active) {
        setRegistrations({ page: registrationsPage, items: Array.isArray(result?.items) ? result.items : [], total: Number(result?.total) || 0 });
        setRegistrationsPage((current) => {
          const lastPage = Math.max(1, Math.ceil((Number(result?.total) || 0) / 8));
          return current > lastPage ? lastPage : current;
        });
      }
    }).catch(() => {
      if (active) setRegistrationsError(true);
    }).finally(() => {
      if (active) setRegistrationsLoading(false);
    });
    return () => { active = false; };
  }, [promoted, registrationsPage, registrationsRevision, user?.id]);

  const registrationPages = Math.max(1, Math.ceil(registrations.total / 8));
  function formatRegistrationTime(value) {
    const timestamp = Number(value);
    if (!Number.isFinite(timestamp) || timestamp <= 0) return '—';
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp < 1e12 ? timestamp * 1000 : timestamp);
  }

  return <section className="panel referral-panel">
    {Number(user?.aff_quota) > 0 && <header className="referral-header"><button className="button outline small" onClick={onTransfer}>{t('转入余额')}</button></header>}
    <div className="referral-stats">
      <article className="dm-card referral-stat referral-stat--invitees">
        <header className="dm-heading"><span className="dm-icon" aria-hidden="true"><UserRoundPlus size={17} /></span><h3>{t('邀请人数')}</h3></header>
        <strong className="dm-value">{Number(promoted ? promotion.referred_count : user?.aff_count ?? 0).toLocaleString(locale)}</strong>
      </article>
      <article className="dm-card referral-stat referral-stat--rewarded">
        <header className="dm-heading"><span className="dm-icon" aria-hidden="true"><Gift size={17} /></span><h3>{t(promoted ? '获得奖励人数' : '已获得额度')}</h3></header>
        <strong className="dm-value">{promoted ? Number(promotion.rewarded_count ?? 0).toLocaleString(locale) : formatQuotaDisplay(user?.aff_history_quota ?? 0, status)}</strong>
      </article>
      <article className="dm-card referral-stat referral-stat--balance">
        <header className="dm-heading"><span className="dm-icon" aria-hidden="true"><Coins size={17} /></span><h3>{t(promoted ? '累计奖励余额' : '可转入额度')}</h3></header>
        <strong className="dm-value">{formatQuotaDisplay(promoted ? promotion.reward_quota ?? 0 : user?.aff_quota ?? 0, status)}</strong>
      </article>
    </div>
    {promoted && <div className="promotion-reward-details"><span>{t('新用户注册奖励')} <strong>{formatQuotaDisplay(promotion.signup_gift_quota ?? 0, status)}</strong></span><span>{t('邀请人奖励')} <strong>{formatQuotaDisplay(promotion.inviter_gift_quota ?? 0, status)}</strong></span></div>}
    <div className="referral-link"><div><strong>{t(promoted ? '我的邀请码链接' : '我的邀请链接')}</strong><span>{link || (promoted && !promotion.code_enabled ? t('邀请码暂未启用') : t(loading ? '正在获取邀请链接…' : '邀请链接暂时不可用'))}</span></div>{error ? <button className="button outline" onClick={onRetry}>{t('重试')}</button> : <CopyIconButton label={t('复制链接')} disabled={!link || loading} onClick={() => onCopy(link)}>{t('复制链接')}</CopyIconButton>}</div>
    {promoted && <p className="referral-restriction">{t('赠送余额仅可在指定分组使用。')}</p>}
    {promoted && <section className="referral-registrations" aria-labelledby="referral-registrations-title">
      <header className="referral-registrations-heading">
        <div><span className="referral-registrations-icon"><UserRoundPlus size={17} aria-hidden="true" /></span><div><h2 id="referral-registrations-title">{t('邀请注册详情')}</h2><p>{t('仅展示脱敏后的账号和邮箱')}</p></div></div>
        <span className="referral-registrations-total">{t('共 {count} 位', { count: registrations.total })}</span>
      </header>
      {registrationsError ? <div className="referral-registrations-state"><span>{t('暂时无法读取邀请注册信息')}</span><button type="button" onClick={() => setRegistrationsRevision((revision) => revision + 1)}><RefreshCw size={14} aria-hidden="true" />{t('重试')}</button></div>
        : registrations.page !== registrationsPage ? <div className="referral-registrations-state">{t('正在读取邀请注册信息…')}</div>
          : registrations.items.length ? <>
            <div className="referral-registrations-scroll"><table className="referral-registrations-table">
              <thead><tr><th>{t('注册账号（已脱敏）')}</th><th>{t('邮箱（已脱敏）')}</th><th>{t('注册时间')}</th><th>{t('邀请奖励')}</th></tr></thead>
              <tbody>{registrations.items.map((item, index) => <tr key={`${item.created_at}-${item.username}-${index}`}>
                <td><strong>{item.username}</strong></td>
                <td>{item.email ? <span className="referral-registration-email"><Mail size={13} aria-hidden="true" />{item.email}</span> : <span className="referral-registration-muted">{t('未提供邮箱')}</span>}</td>
                <td>{formatRegistrationTime(item.created_at)}</td>
                <td><span className={`referral-registration-status${item.rewarded ? ' is-complete' : ''}`}>{item.rewarded ? t('首充奖励已发放') : t('暂无首充奖励')}</span>
                  {item.rewarded && Number(item.reward_quota) > 0 && <small className="referral-registration-reward">{formatQuotaDisplay(item.reward_quota, status)}</small>}</td>
              </tr>)}</tbody>
            </table></div>
            {registrationPages > 1 && <footer className="referral-registrations-pagination"><span>{t('第 {page} / {pages} 页', { page: registrationsPage, pages: registrationPages })}</span><div>
              <button type="button" aria-label={t('上一页')} disabled={registrationsPage <= 1 || registrationsLoading} onClick={() => setRegistrationsPage((page) => page - 1)}><ChevronLeft size={16} /></button>
              <button type="button" aria-label={t('下一页')} disabled={registrationsPage >= registrationPages || registrationsLoading} onClick={() => setRegistrationsPage((page) => page + 1)}><ChevronRight size={16} /></button>
            </div></footer>}
          </> : <div className="referral-registrations-empty"><span className="referral-registrations-empty-icon"><UserRoundPlus size={19} aria-hidden="true" /></span><div><strong>{t('还没有人通过你的邀请码注册')}</strong><p>{t('分享上方邀请链接，新用户注册后会显示在这里。')}</p></div></div>}
    </section>}
    {error && <p className="referral-error" role="alert">{t(error)}</p>}
  </section>;
}
