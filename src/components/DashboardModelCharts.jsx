import { useId, useMemo, useState } from 'react';
import { ChartSpline, CircleHelp, PieChart, RefreshCw } from './icons.jsx';
import { useLanguage } from '../lib/use-language.js';
import { formatNumber, formatUsdQuota } from '../lib/usage-format.js';
import { aggregateModelUsage } from '../lib/model-usage.js';
import { buildUsageTrendChart } from '../lib/usage-trend.js';
import './dashboard-model-charts.css';

const palette = ['#c66a4d', '#d9995e', '#879779', '#8d9dab', '#b7848c', '#b4a47a'];

function modelColor(name, names) {
  const index = names.indexOf(name);
  if (index >= 0) return palette[index % palette.length];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

function UsageState({ state, onRetry, t }) {
  if (state === 'loading') return <div className="model-chart-state" role="status"><span className="model-chart-loader" />{t('正在读取模型统计…')}</div>;
  if (state === 'disabled') return <div className="model-chart-state">{t('站点尚未启用消费聚合统计，请联系管理员。')}</div>;
  if (state === 'error') return <div className="model-chart-state is-error"><CircleHelp size={16} /><span>{t('模型统计暂时无法加载')}</span><button type="button" onClick={onRetry}>{t('重试')}<RefreshCw size={13} /></button></div>;
  return <div className="model-chart-state">{t('当前周期暂无请求')}</div>;
}

function SpendTrend({ days, status }) {
  const { t, locale } = useLanguage();
  const fillId = useId();
  const [picked, setPicked] = useState(null);
  const chart = useMemo(() => buildUsageTrendChart(days.map((day) => ({
    ...day, quota: day.totalQuota,
  }))), [days]);
  const selected = Math.min(picked ?? days.findLastIndex((day) => day.recorded), days.length - 1);
  const active = days[selected];
  const dateLabel = (day) => day.date.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
  const amount = (day) => day.recorded ? formatUsdQuota(day.totalQuota, status) : t('无聚合记录');
  const requests = (day) => t('{count} 次请求', { count: formatNumber(day.totalCount) });
  const moveFocus = (event, index) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: days.length - 1 }[event.key];
    if (next == null) return;
    event.preventDefault();
    event.currentTarget.parentElement.children[Math.max(0, Math.min(next, days.length - 1))]?.focus();
  };
  return <div className="model-spend-trend" role="group" aria-label={t('每日消费曲线图')}>
    <div className="spend-trend-graph">
      <div className="spend-trend-y" aria-hidden="true">{chart.ticks.map((tick) =>
        <span key={tick.value} style={{ top: `${tick.y / chart.height * 100}%` }}>{formatUsdQuota(tick.value, status)}</span>
      )}</div>
      <div className="spend-trend-plot">
        <svg viewBox={`0 0 ${chart.width} ${chart.height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".17" /><stop offset="1" stopColor="currentColor" stopOpacity=".025" />
          </linearGradient></defs>
          {chart.ticks.map((tick) => <line key={tick.value} x1="0" x2={chart.width} y1={tick.y} y2={tick.y} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
          {chart.curves.map((curve, i) => <g key={i}><path d={curve.area} fill={`url(#${fillId})`} /><path d={curve.line} fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></g>)}
        </svg>
        <div className="spend-trend-days">
          {chart.points.map((day, i) => {
            const label = [dateLabel(day), amount(day), ...(day.recorded ? [requests(day)] : [])].join(' · ');
            const modelTotals = Object.entries(day.segments).filter(([, value]) => value > 0)
              .map(([name, value]) => `${name}: ${formatUsdQuota(value, status)}`);
            const isolated = day.recorded && !days[i - 1]?.recorded && !days[i + 1]?.recorded;
            return <button key={day.date.getTime()} type="button" className="spend-trend-day" aria-label={label}
              title={[label, ...modelTotals].join('\n')} aria-pressed={selected === i} tabIndex={selected === i ? 0 : -1}
              onMouseEnter={() => setPicked(i)} onClick={() => setPicked(i)} onFocus={() => setPicked(i)} onKeyDown={(event) => moveFocus(event, i)}>
              {day.recorded && (selected === i || isolated) && <i aria-hidden="true" style={{ top: `${day.y / chart.height * 100}%` }} />}
              <span aria-hidden="true">{dateLabel(day)}</span>
            </button>;
          })}
        </div>
      </div>
    </div>
    <div className="spend-trend-readout"><time dateTime={active.date.toISOString()}>{dateLabel(active)}</time>
      <strong>{amount(active)}</strong>{active.recorded && <span>{requests(active)}</span>}
    </div>
  </div>;
}

export default function DashboardModelCharts({ rows, window: period, state = 'loading', status, onRetry }) {
  const { t } = useLanguage();
  const aggregate = useMemo(() => {
    if (state !== 'ready') return null;
    try {
      return aggregateModelUsage(rows, period, { otherLabel: t('其他模型'), unknownLabel: t('未标记模型') });
    } catch {
      return null;
    }
  }, [rows, period, state, t]);
  const chartState = state === 'ready' && !aggregate ? 'error' : state;
  const hasUsage = aggregate?.hasRecords && aggregate.totalCount > 0;
  const ringTotal = aggregate?.requests.reduce((sum, model) => sum + model.count, 0) || 0;
  let offset = 0;
  const ring = aggregate?.requests.map((model) => {
    const percent = ringTotal > 0 ? model.count / ringTotal * 100 : 0;
    const segment = { ...model, percent, offset };
    offset += percent;
    return segment;
  }) || [];

  return <section className="dashboard-model-charts" aria-label={t('近七日模型统计')}>
    <article className="panel model-spend-panel">
      <div className="model-chart-heading"><div><h2><ChartSpline size={22} />{t('模型消费趋势')}</h2></div><div className="model-chart-total"><span>{t('近 7 天已统计')}</span><strong>{chartState === 'ready' && aggregate?.hasRecords ? formatUsdQuota(aggregate.totalQuota, status) : '—'}</strong></div></div>
      {aggregate?.hasRecords ? <SpendTrend days={aggregate.bars} status={status} />
        : <UsageState state={chartState === 'ready' ? 'empty' : chartState} onRetry={onRetry} t={t} />}
    </article>

    <article className="panel model-share-panel">
      <div className="model-chart-heading"><div><h2><PieChart size={22} />{t('模型请求占比')}</h2></div></div>
      {hasUsage ? <>
        <div className="model-share-donut" role="img" aria-label={`${t('模型请求占比')} · ${formatNumber(ringTotal)} ${t('次请求')}`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle className="model-share-track" cx="60" cy="60" r="47" />
            {ring.map((model) => <circle key={model.name} className="model-share-ring-segment" cx="60" cy="60" r="47" pathLength="100" stroke={modelColor(model.name, aggregate.chartNames)} strokeDasharray={`${model.percent} ${100 - model.percent}`} strokeDashoffset={-model.offset} transform="rotate(-90 60 60)"><title>{model.name}: {formatNumber(model.count)} · {model.percent.toFixed(1)}%</title></circle>)}
          </svg>
          <div className="model-share-center"><span>{t('总请求数')}</span><strong>{formatNumber(ringTotal)}</strong></div>
        </div>
        <div className="model-share-legend">
          {ring.map((model) => <div key={model.name} title={`${model.name}: ${formatNumber(model.count)} · ${model.percent.toFixed(1)}%`}><i style={{ backgroundColor: modelColor(model.name, aggregate.chartNames) }} /><span>{model.name}</span><strong>{formatNumber(model.count)}</strong></div>)}
        </div>
      </> : <UsageState state={chartState === 'ready' ? 'empty' : chartState} onRetry={onRetry} t={t} />}
    </article>
  </section>;
}
