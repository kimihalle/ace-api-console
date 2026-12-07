import { Fragment, useEffect, useId, useRef } from 'react';
import CopyIconButton from './CopyIconButton.jsx';
import { ChevronDown, ChevronLeft, ChevronRight, X } from './icons.jsx';
import VendorIcon from './VendorIcon.jsx';
import GroupRatioBadge from './GroupRatioBadge.jsx';
import { useLanguage } from '../lib/use-language.js';
import { marketModelKind, marketPriceDisplay } from '../lib/model-marketplace.js';
import { parseMarketExpressionPricing } from '../lib/model-marketplace-expression.js';
import { groupTrendBarCount, readGroupTrend, summarizeMarketPrice } from '../lib/marketplace-results.js';
import './marketplace-results.css';

const kindLabels = { llm: 'LLM', image: '生图', embedding: '向量', other: '其他' };
const protocolLabels = {
  openai: 'OpenAI 兼容', 'openai-response': 'OpenAI Responses', 'openai-response-compact': 'Responses Compact',
  'openai-alpha-search': 'OpenAI Search', 'deepseek-tools-search': 'DeepSeek Search', 'deepseek-tools-fetch': 'DeepSeek Fetch',
  anthropic: 'Anthropic API', gemini: 'Gemini API', 'image-generation': '生图 API', embeddings: 'Embeddings API', 'jina-rerank': 'Rerank API',
};
const fields = ['模型名称', '供应商', '输入价格', '输出价格', '计费方式', '所属分组成功率', '详情'];
const healthWindow = '该成功率和检测趋势来自当前所属分组；组内所有模型共用此状态';
const emptyBars = Array(groupTrendBarCount).fill(null);

function Availability({ metric, fallback, t }) {
  return <span className="mpr-availability" title={t(metric?.excluded ? '该分组已排除健康检测，当前默认显示100%成功率' : healthWindow)}>
    <span className="mpr-bars" aria-hidden="true">{(metric?.bars || emptyBars).map((rate, index) =>
      <i key={index} data-state={rate == null ? 'unknown' : rate === 100 ? 'healthy' : rate === 0 ? 'failed' : 'degraded'} />)}</span>
    <span>{metric ? metric.rate.toFixed(1) + '%' : fallback}</span>
  </span>;
}

function PriceDetails({ id, pricing, protocols, ratio, t }) {
  return <div className="mpr-details" id={id}>
    <dl className="mpr-meta">
      <div><dt>{t('API 类型')}</dt><dd>{protocols.map((p) => p.label).join(' · ') || '—'}</dd></div>
      <div><dt>{t('调用端点')}</dt><dd>{protocols.filter((p) => p.path).map((p) => [p.method, p.path].filter(Boolean).join(' ')).join(' · ') || '—'}</dd></div>
      <div><dt>{t('分组倍率')}</dt><dd><GroupRatioBadge value={ratio} fallback="—" /></dd></div>
    </dl>
    <div className="mpr-pricing-details"><strong>{t('价格详情')}</strong>
      <dl>{(pricing.items || []).map(([label, base, sale], index) =>
        <div key={index}><dt>{t(label)}</dt><dd>{t('上游价格')} {base} · {t('分组后价格')} <b>{sale}</b></dd></div>)}</dl>
      <p>{t(pricing.mode || pricing.unit)}{pricing.note ? ' · ' + t(pricing.note) : ''}</p>
    </div>
  </div>;
}

const billingColors = { usage: 'mint', request: 'blue', rule: 'amber', image: 'violet', neutral: 'gray' };
function billingPill(method, kind) {
  return <span className={`console-badge mpr-billing-pill is-${kind}`} data-tone={billingColors[kind]}>{method}</span>;
}

export default function MarketplaceResults({ view, models, group, status, ratio, endpoints, copied, onCopy, expanded, onExpand, groupTrend }) {
  const { t } = useLanguage();
  const prefix = useId();
  const drawerRef = useRef(null);
  const openerRef = useRef(null);
  const drawerOpen = view === 'grid' && Boolean(expanded);
  const groupAvailability = readGroupTrend(groupTrend?.data);
  const healthFallback = t(groupTrend?.error ? '暂不可用' : groupTrend?.loading ? '读取中' : '暂无数据');
  useEffect(() => {
    if (!drawerOpen || !drawerRef.current) return undefined;
    const drawer = drawerRef.current;
    const closeButton = drawer.querySelector('.mpr-drawer-close');
    closeButton?.focus();
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onExpand('');
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = drawer.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      root.style.overflow = previousOverflow;
    };
  }, [drawerOpen, onExpand]);
  useEffect(() => {
    if (drawerOpen) return;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus();
  }, [drawerOpen]);
  if (!models.length) return null;
  const grid = view === 'grid';
  const rows = models.map((model, index) => {
    const name = model.name;
    const raw = model.pricing;
    const pricing = marketPriceDisplay(model, group, status, parseMarketExpressionPricing(raw));
    const { method, input, output, inputUnit, outputUnit, requestPrice, imagePrice } = summarizeMarketPrice(pricing);
    const methodPill = () => billingPill(method, pricing.billingKind);
    const protocols = (Array.isArray(raw?.supported_endpoint_types) ? raw.supported_endpoint_types : [])
      .filter((type) => typeof type === 'string').map((type) => {
        const info = endpoints?.[type];
        return { label: t(protocolLabels[type] || type), path: typeof info === 'string' ? info : info?.path, method: info?.method };
      });
    const open = expanded === name, detailId = prefix + '-' + index;
    const copy = <CopyIconButton className="mpr-copy" copied={copied === name} onClick={() => onCopy(name)}
      label={t('复制模型名称 {v0}', { v0: name })} title={t('复制模型名称')} />;
    const drawerId = prefix + '-drawer-' + index;
    const toggleLabel = open ? '关闭详情' : '查看详情';
    const actions = <div className="mpr-actions"><button type="button" className="mpr-button mpr-toggle" aria-expanded={open}
      aria-controls={open ? (grid ? drawerId : detailId) : undefined} aria-label={t(toggleLabel) + ' · ' + name}
      title={t(toggleLabel)} onClick={(event) => {
        if (!open) openerRef.current = event.currentTarget;
        onExpand(open ? '' : name);
      }}>
      {grid ? (open ? <ChevronLeft size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />)
        : <ChevronDown size={14} aria-hidden="true" />}
    </button></div>;
    const identity = <><div className="mpr-name"><strong title={name}>{name}</strong>{copy}</div>
      <small className="mpr-subname" aria-hidden="true" title={name}>{name}</small>
      <span className="mpr-tags"><span>{t(kindLabels[marketModelKind(model)])}</span>{method !== '—' && methodPill()}
      {protocols[0] && <span title={protocols.map((p) => p.label).join(' · ')}>{protocols[0].label}</span>}</span></>;
    const priceCell = (value, unit) => <span className="mpr-price"><strong>{value}</strong>{unit && <small>{unit}</small>}</span>;
    const unitPrices = [requestPrice && { value: requestPrice, unit: '每次请求' }, imagePrice && { value: imagePrice, unit: '每张图片' }].filter(Boolean);
    const inputCell = unitPrices.length || input !== '—'
      ? <span className="mpr-input-pricing">
        {input !== '—' && priceCell(input, inputUnit)}
        {unitPrices.map(({ value, unit }) => <span className="console-badge mpr-unit-price-tag" data-tone="blue" key={unit}><strong>{value}</strong><small>{t(unit)}</small></span>)}
      </span>
      : priceCell(input, inputUnit);
    const cells = [
      <span className="mpr-vendor"><span aria-hidden="true"><VendorIcon name={model.vendorIcon} size={15} fallback={model.vendor?.slice(0, 1)} /></span><span className="mpr-vendor-name" title={model.vendor || '—'}>{model.vendor || '—'}</span></span>,
      inputCell, priceCell(output, outputUnit),
      <span className="mpr-billing">{methodPill()}</span>,
      <Availability metric={groupAvailability} fallback={healthFallback} t={t} />,
    ];
    const details = open && <PriceDetails id={detailId} pricing={pricing} protocols={protocols} ratio={ratio} t={t} />;
    if (grid) return <Fragment key={name}>
      <article className={'mpr-card' + (open ? ' is-active' : '')}>
        <header>{identity}</header><dl className="mpr-card-values">{cells.map((cell, i) => <div key={fields[i + 1]}><dt>{t(fields[i + 1])}</dt><dd>{cell}</dd></div>)}</dl>
        <footer>{actions}</footer>
      </article>
      {open && <>
        <button type="button" className="mpr-drawer-scrim" aria-label={t('关闭详情')} onClick={() => onExpand('')} />
        <aside ref={drawerRef} className="mpr-detail-drawer" id={drawerId} role="dialog" aria-modal="true" aria-labelledby={drawerId + '-title'}>
          <header className="mpr-drawer-header">
            <div><span>{t('模型详情')}</span><h2 id={drawerId + '-title'} title={name}>{name}</h2></div>
            <button type="button" className="mpr-drawer-close" aria-label={t('关闭详情')} title={t('关闭详情')} onClick={() => onExpand('')}><X size={18} aria-hidden="true" /></button>
          </header>
          <div className="mpr-drawer-content">{details}</div>
        </aside>
      </>}
    </Fragment>;
    return <Fragment key={name}><tr className={'mpr-row' + (open ? ' mpr-open' : '')}>
      <th scope="row">{identity}</th>{cells.map((cell, i) => <td key={fields[i + 1]} data-label={t(fields[i + 1])}>{cell}</td>)}<td>{actions}</td>
    </tr>{details && <tr className="mpr-details-row"><td colSpan={fields.length}>{details}</td></tr>}</Fragment>;
  });
  if (grid) return <div className="mpr-results mpr-grid">{rows}</div>;
  return <div className="mpr-results mpr-list"><table aria-label={t('模型价格对比')}>
    <colgroup>{fields.map((field, i) => <col key={field} className={'mpr-c' + i} />)}</colgroup>
    <thead><tr>{fields.map((field, i) => <th scope="col" key={field} title={i === 5 ? t(healthWindow) : undefined}>
      {i === fields.length - 1 ? <span className="sr-only">{t(field)}</span> : t(field)}</th>)}</tr></thead>
    <tbody>{rows}</tbody></table></div>;
}
