import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronRight, CircleHelp, Clock3, Coins, Download, PieChart, RefreshCw, WalletCards, X } from './icons.jsx';
import CopyIconButton from './CopyIconButton.jsx';
import VendorIcon from './VendorIcon.jsx';
import GroupRatioBadge from './GroupRatioBadge.jsx';
import { decodeBillingExprB64, formatLogDuration, formatLoggedAmount, formatMoney, formatNumber, formatUsdQuota, logTiming, logTokensPerSecond, logUsage, readLogOther, usageGroupLabel, usageTimingTone } from '../lib/usage-format.js';
import { parseMarketExpressionPricing } from '../lib/model-marketplace-expression.js';
import { usagePricingBreakdown } from '../lib/usage-pricing.js';
import { useLanguage } from '../lib/use-language.js';
import UsageFilters from './UsageFilters.jsx';
import './usage-console.css';

function dateLabel(value, locale) {
  const timestamp = Number(value);
  return timestamp > 0 ? new Date(timestamp * 1000).toLocaleString(locale, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}

function auditParams(row) {
  const params = readLogOther(row).op?.params;
  return params && typeof params === 'object' ? params : {};
}

function managementAction(row, t) {
  const action = row?.action || readLogOther(row).op?.action || '';
  const labels = {
    'token.create': '创建 API 令牌',
    'token.update': '编辑 API 令牌',
    'token.status_update': '修改 API 令牌状态',
    'token.delete': '删除 API 令牌',
    'token.delete_batch': '批量删除 API 令牌',
    'token.key_view': '查看 API 令牌密钥',
    'token.key_view_batch': '批量查看 API 令牌密钥',
    'access_token.generate': '创建访问令牌',
    'access_token.rename': '重命名访问令牌',
    'access_token.update': '编辑访问令牌',
    'access_token.revoke': '撤销访问令牌',
    'user.password_change': '修改账户密码',
    'user.2fa_setup': '设置两步验证',
    'user.2fa_enable': '开启两步验证',
    'user.2fa_disable_self': '关闭两步验证',
    'user.2fa_backup_codes': '重置两步验证备用码',
    'user.passkey_register': '添加通行密钥',
    'user.passkey_delete': '删除通行密钥',
    'user.binding_bind': '绑定账户',
    'user.binding_unbind': '解除账户绑定',
  };
  return t(labels[action] || action || row?.content || '管理操作');
}

function topupParams(row) {
  return readLogOther(row).content_parts?.[0]?.params || {};
}

function topupDescription(row, t) {
  const part = readLogOther(row).content_parts?.[0] || {};
  const params = part.params || {};
  const quota = formatLoggedAmount(params.quota);
  const amount = formatLoggedAmount(params.amount, { payment: true });
  if (/redemption code/i.test(part.key || '')) return t('兑换码入账 · {v0} · 记录 {v1}', { v0: quota, v1: params.id ?? '—' });
  if (/online top-up succeeded/i.test(part.key || '')) return t('在线充值 · 到账 {v0} · 支付 {v1}', { v0: quota, v1: amount });
  if (/top-up succeeded/i.test(part.key || '')) return t('{v0}充值 · 到账 {v1} · 支付 {v2}', { v0: params.provider || '在线', v1: quota, v2: amount });
  return row?.content || t('额度入账');
}

function topupPaymentMethod(row) {
  const params = topupParams(row);
  return params.provider || params.method || params.payment_method || '';
}

function configuredPriceText(value, status) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const type = status?.quota_display_type || (status?.display_in_currency === false ? 'TOKENS' : 'USD');
  const rate = Number(type === 'CNY' ? status?.usd_exchange_rate : type === 'CUSTOM' ? status?.custom_currency_exchange_rate : 1);
  const symbol = type === 'CNY' ? '¥' : type === 'CUSTOM' ? status?.custom_currency_symbol || '¤' : '$';
  return formatMoney(Number(value) * (Number.isFinite(rate) && rate > 0 ? rate : 1), symbol);
}

function expressionPricingFor(row, model) {
  const other = readLogOther(row);
  const expression = other.billing_mode === 'tiered_expr' ? decodeBillingExprB64(other.expr_b64) : '';
  if (expression) {
    const snapshot = parseMarketExpressionPricing({ billing_mode: 'tiered_expr', billing_expr: expression });
    if (snapshot) return snapshot;
  }
  return parseMarketExpressionPricing(model?.pricing);
}

function BillingBreakdown({ row, usage, status, groupLabel, model, t }) {
  const other = readLogOther(row);
  const pricing = usagePricingBreakdown(row, model, expressionPricingFor(row, model));
  const billed = formatUsdQuota(usage.quota, status);
  const unitPriceText = (entry, value) => `${configuredPriceText(value, status)} / ${entry.unit === '1M Token' ? '1M Token' : t(entry.unit)}`;
  const renderPriceEntries = (key) => pricing.entries.length
    ? pricing.entries.map((entry) => <p key={`${key}-${entry.label}`}>{t(entry.label)}: <strong>{unitPriceText(entry, key === 'original' ? entry.value : entry.actual)}</strong></p>)
    : <p className="usage-price-unavailable">{t('未找到可用的模型后台定价')}</p>;

  return <div className="usage-cost-breakdown">
    <div className="usage-price-cards">
      <section className="usage-price-card original">
        <h4><span className="usage-price-icon"><Coins size={16} aria-hidden="true" /></span>{t('原始价格')}</h4>
        {pricing.matchedTier && <p>{t('适用档位')}: <strong>{pricing.matchedTier}</strong></p>}
        {renderPriceEntries('original')}
      </section>
      <section className="usage-price-card ratio">
        <h4><span className="usage-price-icon"><PieChart size={16} aria-hidden="true" /></span>{t('分组倍率')}</h4>
        <p>{t('分组')}: <strong>{groupLabel}</strong></p>
        <p>{t('倍率')}: <GroupRatioBadge value={pricing.groupRatio} fallback="—" /></p>
        {pricing.groupRatioSource === 'user' && <small>{t('用户专属倍率')}</small>}
      </section>
      <section className="usage-price-card actual">
        <h4><span className="usage-price-icon"><WalletCards size={16} aria-hidden="true" /></span>{t('实际价格')}</h4>
        {pricing.matchedTier && <p>{t('适用档位')}: <strong>{pricing.matchedTier}</strong></p>}
        {renderPriceEntries('actual')}
      </section>
    </div>
    <section className="usage-price-final">
      <h4><span className="usage-price-icon"><Coins size={16} aria-hidden="true" /></span>{t('最终计算')}</h4>
      <strong>{billed}</strong>
      <p>{t('本次实际扣费')}: <b>{billed}</b><span>{other.billing_source === 'subscription' ? t('订阅') : t('余额')}</span></p>
    </section>
  </div>;
}

function UsageDetailsDrawer({ row, status, groups, modelDirectory, locale, t, onClose, onRefresh, loading }) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const [copied, setCopied] = useState(false);
  const isTopup = Number(row.type) === 1;
  const usage = logUsage(row);
  const timing = logTiming(row);
  const failed = Number(row.type) === 5;
  const paymentParams = isTopup ? topupParams(row) : {};
  const creditedQuota = Number(row.quota) > 0 ? row.quota : paymentParams.quota;
  const creditedDisplay = creditedQuota == null ? '—' : formatUsdQuota(creditedQuota, status);
  const paidDisplay = formatLoggedAmount(paymentParams.amount, { payment: true });
  const paymentMethod = topupPaymentMethod(row) || '—';
  const modelName = row.model_name || row.model || '—';
  const model = modelDirectory.get(String(modelName).toLocaleLowerCase());
  const groupLabel = usageGroupLabel(row.group, groups);
  const requestId = row.request_id || '';
  const requestPreview = requestId.length > 28 ? `${requestId.slice(0, 12)}…${requestId.slice(-8)}` : requestId;

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const opener = document.activeElement;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onCloseRef.current();
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])') || [];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    closeButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const copyRequestId = async () => {
    if (!requestId || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(requestId);
      setCopied(true);
    } catch { /* Clipboard access can be unavailable on non-secure origins. */ }
  };

  const info = isTopup ? [
    [t('时间'), dateLabel(row.created_at, locale)], [t('类型'), t('充值')],
    [t('支付方式'), paymentMethod], [t('支付金额'), paidDisplay],
    [t('到账额度'), creditedDisplay], [t('订单号'), paymentParams.order || paymentParams.trade_no],
    [t('来源 IP'), row.ip],
  ] : [
    [t('令牌'), row.token_name], [t('分组'), groupLabel], [t('类型'), t(failed ? '失败' : '消费')],
    [t('时间'), dateLabel(row.created_at, locale)], [t('输入 Token'), formatNumber(usage.input)],
    [t('输出 Token'), formatNumber(usage.output)], [t('缓存创建 Token'), formatNumber(usage.cacheWrite)],
    [t('缓存读取 Token'), formatNumber(usage.cacheRead)], [t('首字 / 耗时'), `${timing.firstToken} / ${timing.total}`],
    [t('上游 Request ID'), row.upstream_request_id],
  ];

  return <div className="usage-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCloseRef.current(); }}>
    <aside ref={dialogRef} className="usage-details-drawer" role="dialog" aria-modal="true" aria-labelledby="usage-drawer-title">
      <header className="usage-drawer-header">
        <span className="usage-drawer-eyebrow">{t(isTopup ? '账单记录' : '调用日志')}</span>
        <div className="usage-drawer-title-wrap"><span className={'status-dot ' + (failed ? 'failure' : 'success')} aria-hidden="true" /><h2 id="usage-drawer-title">{isTopup ? t('充值') : modelName}</h2><span className={'status-pill ' + (failed ? 'failure' : 'success')}>{t(isTopup ? '已入账' : failed ? '失败' : '成功')}</span></div>
        <button ref={closeButtonRef} type="button" className="usage-drawer-close" onClick={onCloseRef.current} aria-label={t('关闭详情')}><X size={18} /></button>
        <div className="usage-drawer-meta"><span><Clock3 size={14} aria-hidden="true" />{dateLabel(row.created_at, locale)}</span>{!isTopup && requestPreview && <span className="usage-drawer-id-preview" title={requestId}>{t('请求 ID')} · {requestPreview}</span>}</div>
      </header>
      <div className="usage-drawer-scroll">
        <div className="usage-drawer-summary">
          <div className="usage-drawer-stat"><span>{t(isTopup ? '类型' : '结果')}</span><strong className={failed ? 'is-failure' : 'is-success'}>{t(isTopup ? '充值' : failed ? '失败' : '成功')}</strong></div>
          <div className="usage-drawer-stat"><span>{t(isTopup ? '支付方式' : '总耗时')}</span><strong>{isTopup ? paymentMethod : timing.total}</strong></div>
          <div className="usage-drawer-stat"><span>{t(isTopup ? '支付金额' : '首字延迟')}</span><strong>{isTopup ? paidDisplay : timing.firstToken}</strong></div>
          <div className="usage-drawer-stat cost"><span>{t(isTopup ? '到账额度' : '费用')}</span><strong>{isTopup ? creditedDisplay : formatUsdQuota(usage.quota, status)}</strong></div>
        </div>
        {isTopup && <section className="usage-drawer-section"><h3>{t('充值详情')}</h3><div className="usage-recharge-description">{topupDescription(row, t)}</div></section>}
        {!isTopup && <section className="usage-drawer-section"><h3>{t('计费')}</h3><BillingBreakdown row={row} usage={usage} status={status} groupLabel={groupLabel} model={model} t={t} /></section>}
        <section className="usage-drawer-section usage-drawer-info-section">
          <h3>{t(isTopup ? '账单信息' : '请求信息')}</h3>
          <div className="usage-drawer-info">
            {!isTopup && <div className="usage-drawer-info-item usage-drawer-request-id"><span>{t('请求 ID')}</span><strong title={requestId || '—'}>{requestId || '—'}</strong><CopyIconButton onClick={copyRequestId} disabled={!requestId} label={t('复制请求 ID')} copied={copied}><span aria-live="polite">{copied ? t('已复制') : t('复制')}</span></CopyIconButton></div>}
            {info.map(([label, value]) => <div className="usage-drawer-info-item" key={label}><span>{label}</span><strong title={value == null ? '' : String(value)}>{value == null || value === '' ? '—' : value}</strong></div>)}
          </div>
        </section>
      </div>
      <footer className="usage-drawer-footer"><button type="button" className="button outline small" onClick={onRefresh} disabled={loading}><RefreshCw size={14} />{t('刷新列表')}</button></footer>
    </aside>
  </div>;
}

function ManagementDetailsDrawer({ row, locale, t, onClose, onRefresh, loading }) {
  const other = readLogOther(row);
  const params = auditParams(row);
  const action = managementAction(row, t);
  const details = [
    [t('令牌名称'), params.name],
    [t('令牌编号'), params.token_id],
    [t('权限范围'), Array.isArray(params.scopes) ? params.scopes.join(', ') : params.scopes],
    [t('有效期'), params.expires_at ? dateLabel(params.expires_at, locale) : undefined],
    [t('操作结果'), t(row.success === false ? '失败' : '成功')],
    [t('来源 IP'), row.ip],
    [t('请求方式'), row.method],
    [t('请求路径'), row.route],
  ].filter(([, value]) => value != null && value !== '');
  const content = action;
  return <div className="usage-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="usage-details-drawer management-details-drawer" role="dialog" aria-modal="true" aria-labelledby="management-drawer-title">
      <header className="usage-drawer-header"><span className="usage-drawer-eyebrow">{t('管理操作记录')}</span>
        <div className="usage-drawer-title-wrap"><span className="status-dot success" aria-hidden="true" /><h2 id="management-drawer-title">{content}</h2><span className="usage-type-pill management">{t('管理')}</span></div>
        <button type="button" className="usage-drawer-close" onClick={onClose} aria-label={t('关闭详情')}><X size={18} /></button>
        <div className="usage-drawer-meta"><span><Clock3 size={14} aria-hidden="true" />{dateLabel(row.created_at, locale)}</span></div>
      </header>
      <div className="usage-drawer-scroll">
        <div className="usage-recharge-description">{other.op?.action || row.action || content}</div>
        <section className="usage-drawer-section"><h3>{t('操作信息')}</h3><div className="usage-drawer-info">{details.map(([label, value]) => <div className="usage-drawer-info-item" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></section>
      </div>
      <footer className="usage-drawer-footer"><button type="button" className="button outline small" onClick={onRefresh} disabled={loading}><RefreshCw size={14} />{t('刷新列表')}</button></footer>
    </aside>
  </div>;
}

export default function UsageDashboard({ data, status, rows, recordTab = 'usage', onRecordTab, range, onRange, filters, models, groups, onApplyFilters, page, total, loading, onPage, onRefresh, onExport, exportBusy }) {
  const { t, locale } = useLanguage();
  const [expandedCostRow, setExpandedCostRow] = useState(null);
  const [selectedDetailRow, setSelectedDetailRow] = useState(null);
  const [selectedManagementRow, setSelectedManagementRow] = useState(null);
  const tableViewport = useRef(null);
  const pageCount = Math.max(1, Math.ceil(total / 20));
  const selectedStatus = filters.status || 'all';
  const modelDirectory = useMemo(() => new Map((models || []).map((model) => [String(model.name || '').toLocaleLowerCase(), model])), [models]);
  const showAggregate = recordTab === 'usage' && Boolean(data) && !filters.requestId;
  const aggregateSpend = showAggregate && selectedStatus !== 'failed' ? formatUsdQuota(data.quota, status) : '—';
  const aggregateRequests = showAggregate ? formatNumber(data.request_count) : '—';
  const averageDuration = showAggregate && Number(data.request_count) > 0 ? formatLogDuration(data.average_duration) : '—';
  const tabItems = [['all', '全部'], ['success', '成功'], ['failed', '失败'], ['topups', '充值'], ['management', '管理']];

  useEffect(() => { setExpandedCostRow(null); setSelectedDetailRow(null); setSelectedManagementRow(null); }, [rows, page, filters, range, recordTab]);
  useEffect(() => { if (tableViewport.current) tableViewport.current.scrollLeft = 0; }, [page, filters, range, recordTab]);

  const selectTab = (value) => {
    if (['all', 'success', 'failed'].includes(value)) {
      onRecordTab('usage');
      onApplyFilters({ ...filters, status: value }, range);
      return;
    }
    onRecordTab(value);
  };

  return <div className="page-stack usage-page-stack">
    <section className="panel usage-log-panel">
      <header className="usage-log-heading">
        <div className="usage-log-tabs" role="tablist" aria-label={t('使用统计分类')}>
          {tabItems.map(([value, label]) => {
            const selected = value === 'topups' ? recordTab === 'topups' : value === 'management' ? recordTab === 'management' : recordTab === 'usage' && selectedStatus === value;
            return <button type="button" role="tab" key={value} aria-selected={selected} aria-pressed={selected} className={selected ? 'selected' : ''} onClick={() => selectTab(value)}>{t(label)}</button>;
          })}
        </div>
        <div className="usage-log-heading-actions">
          {recordTab !== 'management' && <div className="segmented" role="group" aria-label={t('统计周期')}>{[['24h', t('24 小时')], ['7d', t('7 天')], ['30d', t('30 天')]].map(([value, label]) => <button type="button" key={value} aria-pressed={range === value} className={range === value ? 'selected' : ''} onClick={() => onRange(value)}>{label}</button>)}</div>}
          {recordTab === 'usage' && <button className="button outline small usage-log-export" onClick={onExport} disabled={exportBusy}><Download size={15} />{exportBusy ? t('正在导出') : t('导出 CSV')}</button>}
          {recordTab === 'management' && <button className="usage-log-refresh" type="button" onClick={onRefresh} disabled={loading}><RefreshCw size={14} />{t('刷新列表')}</button>}
        </div>
      </header>
      {recordTab === 'usage' && <UsageFilters filters={filters} range={range} models={models} groups={groups} onApply={onApplyFilters} />}
      {recordTab === 'usage' && <div className={'usage-log-summary' + (loading ? ' is-loading' : '')} aria-busy={loading}>
        <div className="usage-log-summary-main"><WalletCards size={17} /><span>{t('筛选总消费')}</span><strong>{aggregateSpend}</strong></div>
        <div className="usage-log-summary-meta"><span className="usage-summary-metric"><Activity size={14} aria-hidden="true" /><span>{t('总请求数')}</span><b>{aggregateRequests}</b></span><i aria-hidden="true" /><span className="usage-summary-metric"><Clock3 size={14} aria-hidden="true" /><span>{t('平均耗时')}</span><b>{averageDuration}</b></span>{filters.requestId && <small>{t('请求 ID 筛选后，消费汇总不支持该条件')}</small>}{selectedStatus === 'failed' && <small>{t('失败日志不纳入消费额度统计')}</small>}</div>
        <button className="usage-log-refresh" type="button" onClick={onRefresh} disabled={loading} aria-label={t('刷新列表')}><RefreshCw size={14} />{t('刷新列表')}</button>
      </div>}
      {recordTab === 'management' ? <div className="usage-log-table-wrap" ref={tableViewport} tabIndex={0} role="region" aria-label={t('管理操作记录')}>
        <table className="usage-detail-table usage-log-table management-log-table">
          <colgroup><col className="usage-col-time" /><col className="usage-col-token" /><col className="usage-col-type" /><col className="usage-col-model" /><col className="usage-col-cost" /><col className="usage-col-duration" /><col className="usage-col-input" /><col className="usage-col-output" /><col className="usage-col-details" /></colgroup>
          <thead><tr><th>{t('时间')}</th><th>{t('令牌')}</th><th>{t('类型')}</th><th>{t('操作')}</th><th className="numeric">{t('额度')}</th><th>{t('结果')}</th><th className="numeric">{t('输入')}</th><th className="numeric">{t('输出')}</th><th>{t('详情')}</th></tr></thead>
          <tbody>{rows.map((row, index) => {
            const params = auditParams(row);
            const action = managementAction(row, t);
            const key = String(row.id ?? row.event_id ?? `${row.created_at}-${index}`);
            return <tr key={key}>
              <td className="usage-time">{dateLabel(row.created_at, locale)}</td>
              <td><div className="usage-token-cell"><span className="usage-token-name" title={params.name || ''}>{params.name || '—'}</span></div></td>
              <td><span className="usage-type-pill management">{t('管理')}</span></td>
              <td><span className="management-action" title={action}>{action}</span></td>
              <td className="numeric usage-cost">{formatUsdQuota(0, status)}</td>
              <td><span className={'usage-result-pill ' + (row.success === false ? 'failure' : 'success')}>{t(row.success === false ? '失败' : '成功')}</span></td>
              <td className="numeric usage-count">0</td><td className="numeric usage-count">0</td>
              <td><button className="usage-detail-toggle" type="button" aria-haspopup="dialog" onClick={() => setSelectedManagementRow(row)}>{t('查看详情')}<ChevronRight size={14} /></button></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <div className="usage-log-table-wrap" ref={tableViewport} tabIndex={0} role="region" aria-label={t(recordTab === 'topups' ? '充值记录' : '调用记录')}>
        <table className="usage-detail-table usage-log-table">
          <colgroup><col className="usage-col-time" /><col className="usage-col-token" /><col className="usage-col-type" /><col className="usage-col-model" /><col className="usage-col-cost" /><col className="usage-col-duration" /><col className="usage-col-input" /><col className="usage-col-output" /><col className="usage-col-details" /></colgroup>
          <thead><tr><th>{t('时间')}</th><th>{t('令牌')}</th><th>{t('类型')}</th><th>{t('模型')}</th><th className="numeric">{t('额度')}</th><th><span className="usage-duration-heading">{t('耗时')}<CircleHelp size={13} aria-hidden="true" title={t('总耗时 / 首字延迟，底部为输出速度')} /></span></th><th className="numeric">{t('输入')}</th><th className="numeric">{t('输出')}</th><th>{t('详情')}</th></tr></thead>
          <tbody>{rows.map((row, index) => {
            const isTopup = Number(row.type) === 1;
            const usage = logUsage(row);
            const timing = logTiming(row);
            const tokensPerSecond = logTokensPerSecond(row);
            const failed = Number(row.type) === 5;
            const modelName = row.model_name || row.model || '';
            const model = modelDirectory.get(String(modelName).toLocaleLowerCase());
            const providerName = model?.vendor || row.vendor || row.provider || '';
            const providerIcon = model?.vendorIcon || row.vendor_icon || row.vendorIcon || row.provider_icon || row.icon || '';
            const groupLabel = usageGroupLabel(row.group, groups);
            const firstTone = usageTimingTone(timing.firstToken, 'first');
            const totalTone = usageTimingTone(timing.total, 'total');
            const throughputTone = tokensPerSecond == null ? 'missing' : tokensPerSecond >= 30 ? 'fast' : tokensPerSecond >= 15 ? 'moderate' : 'slow';
            const rowId = String(row.id ?? (String(row.created_at) + '-' + index));
            const costExpanded = !isTopup && expandedCostRow === rowId;
            return <Fragment key={rowId}>
              <tr className={costExpanded ? 'is-expanded' : ''}>
                <td className="usage-time">{dateLabel(row.created_at, locale)}</td>
                <td><div className="usage-token-cell"><span className="usage-token-name" title={isTopup ? topupPaymentMethod(row) : row.token_name || ''}>{isTopup ? topupPaymentMethod(row) || '—' : row.token_name || '—'}</span>{!isTopup && groupLabel !== '—' && <span className="usage-token-group" title={groupLabel}>{groupLabel}</span>}</div></td>
                <td><span className={'usage-type-pill ' + (isTopup ? 'topup' : failed ? 'failure' : 'consumption')}>{t(isTopup ? '充值' : failed ? '失败' : '消费')}</span></td>
                <td>{isTopup ? <span className="usage-empty-model">—</span> : <span className="usage-model-identity"><span className="usage-model-brand" aria-hidden="true"><VendorIcon name={providerIcon} fallback={String(providerName || '').trim().slice(0, 1) || String(modelName || '').trim().slice(0, 1) || '·'} size={18} /></span><strong className="mono usage-model" title={modelName}>{modelName || '—'}</strong>{(row.is_stream === true || row.is_stream === 1 || row.is_stream === 'true') && <span className="usage-stream-tag">Stream</span>}</span>}</td>
                <td className="numeric usage-cost">{isTopup ? formatUsdQuota(usage.quota, status) : <button className="usage-cost-toggle" type="button" aria-expanded={costExpanded} aria-controls={costExpanded ? `usage-cost-row-${index}` : undefined} onClick={() => setExpandedCostRow(costExpanded ? null : rowId)} title={t(usage.source)}>{formatUsdQuota(usage.quota, status)}<ChevronDown size={13} /></button>}</td>
                <td className="usage-duration">{isTopup ? <span className="usage-topup-no-duration">{t('无')}</span> : <div className="usage-timing-cell" aria-label={t('总耗时 {total}，首字延迟 {first}，输出速度 {speed}', { total: timing.total, first: timing.firstToken, speed: tokensPerSecond == null ? '—' : formatNumber(tokensPerSecond) })}><div className="usage-timing-pair"><strong className={'usage-timing-value is-' + totalTone} title={t('总耗时')}>{timing.total}</strong><span className="usage-timing-divider">/</span><strong className={'usage-timing-value is-' + firstTone} title={t('首字延迟')}>{timing.firstToken}</strong></div><span className={'usage-throughput is-' + throughputTone}>{tokensPerSecond == null ? '—' : `${formatNumber(tokensPerSecond)} t/s`}</span></div>}</td>
                <td className="numeric usage-count" title={formatNumber(isTopup ? 0 : usage.input)}>{formatNumber(isTopup ? 0 : usage.input)}</td>
                <td className="numeric usage-count" title={formatNumber(isTopup ? 0 : usage.output)}>{formatNumber(isTopup ? 0 : usage.output)}</td>
                <td><button className="usage-detail-toggle" type="button" aria-haspopup="dialog" onClick={() => setSelectedDetailRow(row)}>{t('查看详情')}<ChevronRight size={14} /></button></td>
              </tr>
              {costExpanded && <tr className="usage-cost-expanded"><td colSpan={9}><div id={`usage-cost-row-${index}`}><BillingBreakdown row={row} usage={usage} status={status} groupLabel={groupLabel} model={model} t={t} /></div></td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      </div>}
      {loading && <div className="table-empty">{t(recordTab === 'management' ? '正在读取管理记录…' : recordTab === 'topups' ? '正在读取充值记录…' : '正在读取调用记录…')}</div>}
      {!loading && !rows.length && <div className="table-empty">{t(recordTab === 'management' ? '暂无管理操作记录' : recordTab === 'topups' ? '当前周期没有充值记录' : '当前周期没有调用记录')}</div>}
      {total > 0 && <div className="usage-pagination"><span>{t('共 {v0} 条记录', { v0: total.toLocaleString(locale) })}</span>{pageCount > 1 && <><label className="usage-page-picker"><span>{t('跳转到')}</span><select aria-label={t('选择页码')} value={page} disabled={loading} onChange={(event) => onPage(Number(event.target.value))}>{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select><span>{t('页')} / {pageCount}</span></label><button className="button outline small" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1 || loading}>{t('上一页')}</button><button className="button outline small" onClick={() => onPage(Math.min(pageCount, page + 1))} disabled={page >= pageCount || loading}>{t('下一页')}</button></>}</div>}
    </section>
    {selectedDetailRow && <UsageDetailsDrawer row={selectedDetailRow} status={status} groups={groups} modelDirectory={modelDirectory} locale={locale} t={t} onClose={() => setSelectedDetailRow(null)} onRefresh={onRefresh} loading={loading} />}
    {selectedManagementRow && <ManagementDetailsDrawer row={selectedManagementRow} locale={locale} t={t} onClose={() => setSelectedManagementRow(null)} onRefresh={onRefresh} loading={loading} />}
  </div>;
}
