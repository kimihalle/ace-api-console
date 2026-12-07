import { useEffect, useState } from 'react';
import { RefreshCw } from './icons.jsx';
import { newApi } from '../lib/newapi.js';
import { formatNumber, formatQuotaDisplay } from '../lib/usage-format.js';
import { useLanguage } from '../lib/use-language.js';

const pageSize = 10;

function orderStatus(status) {
  const values = {
    success: ['已完成', 'success'],
    pending: ['待支付', 'pending'],
    failed: ['未完成', 'failure'],
    expired: ['已过期', 'neutral'],
  };
  return values[String(status || '').toLowerCase()] || ['未知状态', 'neutral'];
}

function paidAmount(order, locale) {
  const amount = order.checkout_amount;
  const currency = String(order.checkout_currency || '').trim().toUpperCase();
  if (amount !== '' && amount != null && currency) {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount));
    } catch {
      return `${currency} ${amount}`;
    }
  }
  if (order.money == null || order.money === '' || !Number.isFinite(Number(order.money))) return '—';
  return Number(order.money).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function orderDate(value, locale) {
  const timestamp = Number(value);
  return timestamp > 0
    ? new Date(timestamp * 1000).toLocaleString(locale, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—';
}

function paymentMethod(order, t) {
  const value = String(order.payment_method || order.payment_provider || '').trim();
  if (!value) return '—';
  const key = value.toLowerCase().replace(/[\s-]+/g, '_');
  const labels = { alipay: '支付宝', wxpay: '微信支付', wechat: '微信支付', wechat_pay: '微信支付', stripe: 'Stripe', creem: 'Creem', epay: '在线支付', waffo: 'Waffo', waffo_pancake: 'Waffo Pancake' };
  return t(labels[key] || value);
}

export default function TopUpHistory({ status }) {
  const { t, locale } = useLanguage();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: '' });

  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: '' }));
    newApi.topUpOrders(page, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({ rows: Array.isArray(result?.items) ? result.items : [], total: Number(result?.total) || 0, loading: false, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState((previous) => ({ ...previous, loading: false, error: error.message || t('充值记录加载失败') }));
      });
    return () => controller.abort();
  }, [page, revision, t]);

  const pageCount = Math.max(1, Math.ceil(state.total / pageSize));
  return <section className="panel usage-topup-panel" role="tabpanel" id="usage-section-topups-panel" aria-labelledby="usage-section-topups-tab" tabIndex={0}>
    <header className="usage-topup-heading">
      <div><h2 id="usage-topup-title">{t('我的充值订单')}</h2><p>{t('显示最近 30 天的充值订单，兑换码可凭订单号再次查看。')}</p></div>
      <button className="usage-log-refresh" type="button" onClick={() => setRevision((value) => value + 1)} disabled={state.loading} aria-label={t('刷新充值记录')}><RefreshCw size={14} />{t('刷新列表')}</button>
    </header>
    <div className="usage-topup-table-wrap" role="region" aria-label={t('充值记录')} tabIndex={0}>
      <table className="usage-topup-table">
        <thead><tr><th>{t('创建时间')}</th><th>{t('订单号')}</th><th>{t('到账额度')}</th><th>{t('支付金额')}</th><th>{t('支付方式')}</th><th>{t('交付方式')}</th><th>{t('订单状态')}</th><th>{t('到账时间')}</th></tr></thead>
        <tbody>{state.rows.map((order) => {
          const [label, style] = orderStatus(order.status);
          const delivery = order.delivery_mode === 'redemption' ? t('额度兑换码') : t('余额充值');
          const credits = Number(order.credited_quota) > 0 ? order.credited_quota : order.amount;
          return <tr key={order.id || order.trade_no}>
            <td>{orderDate(order.create_time, locale)}</td>
            <td><code title={order.trade_no || ''}>{order.trade_no || '—'}</code></td>
            <td className="usage-topup-credit">{formatQuotaDisplay(credits, status)}</td>
            <td>{paidAmount(order, locale)}</td>
            <td>{paymentMethod(order, t)}</td>
            <td>{delivery}</td>
            <td><span className={`usage-topup-status ${style}`}>{t(label)}</span></td>
            <td>{orderDate(order.complete_time, locale)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {state.loading && <div className="usage-topup-empty" role="status">{t('正在读取充值记录…')}</div>}
    {!state.loading && state.error && <div className="usage-topup-empty error" role="alert">{t('充值记录加载失败')} <button className="button outline small" type="button" onClick={() => setRevision((value) => value + 1)}>{t('重试')}</button></div>}
    {!state.loading && !state.error && !state.rows.length && <div className="usage-topup-empty">{t('暂无充值订单')}</div>}
    {state.total > 0 && <div className="usage-pagination"><span>{t('共 {count} 条', { count: formatNumber(state.total) })}</span>{pageCount > 1 && <><small>{t('第 {page} / {pages} 页', { page, pages: pageCount })}</small><button className="button outline small" type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || state.loading}>{t('上一页')}</button><button className="button outline small" type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount || state.loading}>{t('下一页')}</button></>}</div>}
  </section>;
}
