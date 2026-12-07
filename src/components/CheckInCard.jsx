import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Gift, RefreshCw, Sparkles } from './icons.jsx';
import Turnstile from './Turnstile.jsx';
import { request } from '../lib/newapi.js';
import { formatQuotaDisplay } from '../lib/usage-format.js';
import { useLanguage } from '../lib/use-language.js';
import './check-in-card.css';

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function CheckInCard({ status, userId, onSuccess }) {
  const { t } = useLanguage();
  const enabled = status?.checkin_enabled === true;
  const turnstileEnabled = Boolean(status?.turnstile_check || status?.turnstile_check_enabled);
  const siteKey = status?.turnstile_site_key || '';
  const month = useMemo(currentMonth, []);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileVisible, setTurnstileVisible] = useState(false);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [fallbackAward, setFallbackAward] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    request(`/user/checkin?month=${encodeURIComponent(month)}`, {
      cache: 'no-store',
      signal: controller.signal,
    }).then((result) => {
      if (active) setData(result);
    }).catch((reason) => {
      if (active && reason?.name !== 'AbortError') setError(t('签到状态暂时无法加载'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; controller.abort(); };
  }, [enabled, month, revision, userId]);

  const submitCheckIn = useCallback(async (token = '') => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      const path = token ? `/user/checkin?turnstile=${encodeURIComponent(token)}` : '/user/checkin';
      const result = await request(path, { method: 'POST' });
      const awarded = Number(result?.quota_awarded);
      setFallbackAward(Number.isFinite(awarded) ? awarded : 0);
      setMessage(Number.isFinite(awarded)
        ? t('签到成功，获得 {v0}', { v0: formatQuotaDisplay(awarded, status) })
        : t('签到成功'));
      setTurnstileVisible(false);
      onSuccess?.(Number.isFinite(awarded) ? awarded : 0);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(reason?.message ? t(reason.message) : t('签到失败，请重试'));
      if (token) setTurnstileKey((value) => value + 1);
    } finally {
      setSubmitting(false);
    }
  }, [onSuccess, status, submitting, t]);

  if (!enabled) return null;

  const checkedToday = data?.stats?.checked_in_today === true || fallbackAward !== null;
  const records = Array.isArray(data?.stats?.records) ? data.stats.records : [];
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const todayRecord = records.find((record) => record.checkin_date === todayKey);
  const todayAward = todayRecord?.quota_awarded ?? fallbackAward;
  const rewardRange = data
    ? `${formatQuotaDisplay(data.min_quota, status)} – ${formatQuotaDisplay(data.max_quota, status)}`
    : '—';

  return <section className={`check-in-card${checkedToday ? ' is-checked' : ''}`} aria-label={t('每日签到')} aria-busy={loading || submitting}>
    <span className="check-in-icon" aria-hidden="true">{checkedToday ? <CheckCircle2 size={22} /> : <Gift size={22} />}</span>
    <div className="check-in-copy">
      <div className="check-in-title-row">
        <h2>{t('每日签到')}</h2>
        {checkedToday && <span className="check-in-badge"><Sparkles size={13} aria-hidden="true" />{t('今日已签到')}</span>}
      </div>
      <p>{loading
        ? t('正在读取签到状态…')
        : checkedToday
          ? (todayAward !== null && todayAward !== undefined ? t('今日奖励：{v0}', { v0: formatQuotaDisplay(todayAward, status) }) : t('今日奖励已领取'))
          : t('签到可随机领取 {v0}–{v1}', { v0: formatQuotaDisplay(data?.min_quota, status), v1: formatQuotaDisplay(data?.max_quota, status) })}</p>
      {!loading && data?.stats && <span className="check-in-month">{t('本月已签到 {v0} 天', { v0: data.stats.checkin_count || 0 })}</span>}
      {message && <span className="check-in-success" role="status">{message}</span>}
      {error && <span className="check-in-error" role="alert">{error}</span>}
      {turnstileVisible && <div className="check-in-challenge"><Turnstile siteKey={siteKey} resetKey={turnstileKey} onToken={(token) => { if (token) submitCheckIn(token); }} /></div>}
      {!loading && !data && error && <button className="check-in-retry" type="button" onClick={() => setRevision((value) => value + 1)}><RefreshCw size={13} aria-hidden="true" />{t('重新加载')}</button>}
    </div>
    <div className="check-in-action">
      {checkedToday
        ? <span className="check-in-done"><CheckCircle2 size={15} aria-hidden="true" />{t('已领取')}</span>
        : <button type="button" disabled={loading || submitting || !data || turnstileVisible} onClick={() => {
          setError('');
          setMessage('');
          if (turnstileEnabled) {
            if (!siteKey) { setError(t('安全验证尚未配置，请联系管理员。')); return; }
            setTurnstileVisible(true);
            setTurnstileKey((value) => value + 1);
          } else {
            submitCheckIn();
          }
        }}>{submitting ? t('正在签到…') : t('领取今日奖励')}<Sparkles size={15} aria-hidden="true" /></button>}
      {!checkedToday && data && <small>{t('奖励随机发放')}</small>}
    </div>
  </section>;
}
