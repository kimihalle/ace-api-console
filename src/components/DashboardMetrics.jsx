import { useEffect, useId, useState } from 'react';
import { Activity, ArrowUpRight, Coins, Database, Gift, Layers3, WalletCards } from './icons.jsx';
import CheckInCard from './CheckInCard.jsx';
import { request } from '../lib/newapi.js';
import { formatCompactTokenCount, formatNumber, formatUsdQuota } from '../lib/usage-format.js';
import { sparklineRuns } from '../lib/usage-trend.js';
import { useLanguage } from '../lib/use-language.js';
import './DashboardMetrics.css';

const measures = [
  { field: 'count', title: '今日请求', icon: Activity },
  { field: 'quota', title: '今日消费', icon: Coins },
  { field: 'tokens', title: '今日 Token', icon: Layers3 },
];

function Sparkline({ hourly, field }) {
  const { t, locale } = useLanguage();
  const id = useId();
  const runs = sparklineRuns(hourly, field);
  const time = (ts) => new Date(ts * 1000).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const start = time(hourly[0].ts), end = time(hourly.at(-1).ts);
  return <svg className="dm-spark" viewBox="0 0 160 36" preserveAspectRatio="none" role="img" aria-labelledby={id}>
    <title id={id}>{t('分时趋势：{range}', { range: start === end ? start : `${start} – ${end}` })}</title>
    <defs><linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
      <stop stopColor="currentColor" stopOpacity=".17" /><stop offset="1" stopColor="currentColor" stopOpacity=".015" />
    </linearGradient></defs>
    {runs.map(({ line, area, dot }, i) => dot
      ? <circle key={i} cx={dot.x} cy={dot.y} r="1.9" fill="currentColor" />
      : <g key={i}><path d={area} fill={`url(#${id}-fill)`} /><path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></g>)}
  </svg>;
}

function CardHeader({ icon: Icon, children, action }) {
  return <header className="dm-heading"><span className="dm-icon" aria-hidden="true"><Icon size={24} /></span><h3>{children}</h3>{action}</header>;
}

function BalanceCard({ user, status, promotion, onNavigate }) {
  const { t, locale } = useLanguage();
  const restricted = user?.status != null && user.status !== 1;
  return <article className="dm-card dm-balance">
    <CardHeader icon={WalletCards} action={restricted && <span className="dm-status">{t('受限')}</span>}>{t(promotion?.enabled ? '充值余额' : '账户余额')}</CardHeader>
    <strong className="dm-value">{formatUsdQuota(user?.quota, status)}</strong>
    <button className="dm-topup" type="button" onClick={() => onNavigate('plans')}>{t('去充值')}<ArrowUpRight size={13} aria-hidden="true" /></button>
  </article>;
}

function GiftBalanceCard({ status, giftWallet, onNavigate }) {
  const { t, locale } = useLanguage();
  const quota = Number(giftWallet?.available_quota);
  const expiresAt = Number(giftWallet?.next_expiry) > 0 ? new Date(Number(giftWallet.next_expiry) * 1000) : null;
  const expiringSoonQuota = Number(giftWallet?.expiring_soon_quota);
  const expiringSoonAt = Number(giftWallet?.expiring_soon_at) > 0 ? new Date(Number(giftWallet.expiring_soon_at) * 1000) : expiresAt;
  const available = Number.isFinite(quota) && quota > 0;
  const expiryDate = (expiringSoonAt || expiresAt)?.toLocaleDateString(locale);
  const expiryText = expiringSoonQuota > 0
    ? t('未来 7 天将过期 {amount} · 最近到期 {date}', { amount: formatUsdQuota(expiringSoonQuota, status), date: expiryDate || '—' })
    : expiresAt && `${t('最早到期')} · ${expiresAt.toLocaleDateString(locale)}`;
  return <article className="dm-card dm-gift-balance" aria-label={t('赠送余额')}>
    <CardHeader icon={Gift}>{t('赠送余额')}</CardHeader>
    <strong className="dm-value">{Number.isFinite(quota) ? formatUsdQuota(quota, status) : '—'}</strong>
    <div className="dm-gift-actions">
      <button className="dm-topup" type="button" onClick={() => onNavigate('referrals')}>{t('邀请好友')}<ArrowUpRight size={13} aria-hidden="true" /></button>
      {available && expiryText && <span className="dm-gift-expiry" title={expiryText}>{expiryText}</span>}
    </div>
  </article>;
}

function DailyCard({ measure: { field, title, icon }, points, hourly, pointsState, status, tokenSummary }) {
  const { t } = useLanguage();
  const values = pointsState === 'ready' ? points.map((point) => point.recorded && Number.isFinite(point[field]) && point[field] >= 0 ? point[field] : null) : [];
  const hasData = values.some((value) => value !== null);
  const total = hasData ? values.reduce((sum, value) => sum + (value ?? 0), 0) : null;
  const show = field === 'quota' ? (value) => formatUsdQuota(value, status) : formatNumber;
  const tokenReady = Boolean(tokenSummary?.data);
  const todayTokens = tokenReady && tokenSummary.data
    ? Number(tokenSummary.data.today_input_tokens) + Number(tokenSummary.data.today_output_tokens)
    : values.at(-1);
  const displayValue = field === 'tokens'
    ? formatCompactTokenCount(todayTokens)
    : show(values.at(-1));
  return <article className={`dm-card dm-daily dm-${field}`}>
    <CardHeader icon={icon}>{t(title)}</CardHeader>
    <strong className="dm-value">{displayValue}</strong>
    {hasData && hourly.length > 0 && <Sparkline hourly={hourly} field={field} />}
    <div className="dm-foot">{hasData ? <><span>{t('近 7 天已统计')}</span><b>{show(total)}</b></> : <span>{t(({ loading: '读取近 7 天数据中…', disabled: '消费统计已关闭', error: '近 7 天统计暂时不可用' })[pointsState] || '近 7 天暂无数据')}</span>}</div>
  </article>;
}

export default function DashboardMetrics({ user, status, giftWallet, promotion, onNavigate, points = [], hourly = [], pointsState = 'loading', tokenSummary }) {
  const { t } = useLanguage();
  const [quotaOverride, setQuotaOverride] = useState(null);
  useEffect(() => { setQuotaOverride(null); }, [user?.id, user?.quota]);
  const handleCheckin = async (awarded) => {
    try {
      const latest = await request('/user/self', { cache: 'no-store' });
      const quota = Number(latest?.quota);
      if (Number.isFinite(quota)) { setQuotaOverride(quota); return; }
    } catch { /* Keep the just-awarded amount visible if refreshing the profile fails. */ }
    setQuotaOverride((Number(user?.quota) || 0) + (Number(awarded) || 0));
  };
  const displayUser = quotaOverride === null ? user : { ...user, quota: quotaOverride };
  return <>
    <section className="dm-metrics" aria-label={t('账户概览')}>
      <BalanceCard {...{ user: displayUser, status, giftWallet, promotion, onNavigate }} />
      <GiftBalanceCard {...{ status, giftWallet, onNavigate }} />
      {measures.map((measure) => <DailyCard key={measure.field} measure={measure} points={points} hourly={hourly} pointsState={pointsState} status={status} tokenSummary={tokenSummary} />)}
      <article className="dm-card dm-lifetime-tokens" aria-busy={tokenSummary?.state === 'loading' || tokenSummary?.state === 'refreshing'}>
        <CardHeader icon={Database}>{t('累计 Token')}</CardHeader>
        <strong className="dm-value">{tokenSummary?.data ? formatCompactTokenCount(tokenSummary.data.total_tokens) : '—'}</strong>
        <div className="dm-foot"><span>{t('累计消费统计')}</span><b>{tokenSummary?.data ? formatUsdQuota(tokenSummary.data.total_quota, status) : '—'}</b></div>
      </article>
    </section>
    <CheckInCard status={status} userId={user?.id} onSuccess={handleCheckin} />
  </>;
}
