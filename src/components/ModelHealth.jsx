import { useLayoutEffect, useState } from 'react';
import { Activity } from './icons.jsx';
import { healthDisplayBuckets, healthProbeSamples, healthProbeTimeline } from '../lib/usage-format.js';
import { useLanguage } from '../lib/use-language.js';

export default function ModelHealth({ model, metric: selectedMetric, scope, metrics, loading, error }) {
  const { t, locale } = useLanguage();
  const group = scope || t('全部分组');
  const probes = metrics?.source === 'channel_checks';
  const interval = probes && Number(metrics?.bucket_seconds) > 0 ? Number(metrics.bucket_seconds) : probes ? 300 : 3600;
  const [active, setActive] = useState(null);
  const excluded = probes && metrics?.excluded === true;
  const metric = selectedMetric !== undefined ? selectedMetric : metrics?.models?.find((item) => item.model_name === model);
  const displayStart = metrics?.window_start;
  const currentProbeBucket = Math.floor(Date.now() / 1000 / interval) * interval;
  const probeWindowEnd = Number.isFinite(Number(metrics?.window_end)) && Number(metrics.window_end) > 0
    ? Number(metrics.window_end)
    : currentProbeBucket;
  const probeTimeline = probes
    ? healthProbeTimeline(metric, probeWindowEnd, interval)
    : [];
  const buckets = excluded
    ? probeTimeline.map((bucket) => ({ ...bucket, rate: 100 }))
    : probes ? probeTimeline : healthDisplayBuckets(metric, displayStart, metrics?.window_end, interval);
  const displayBuckets = excluded
    ? buckets
    : buckets.length ? buckets : probes ? [] : Array.from({ length: 8 }, (_, index) => ({ ts: index, rate: null }));
  const recentProbeCount = probes && buckets.length
    ? healthProbeSamples(metric, buckets[0].ts, buckets.at(-1).ts).length
    : 0;
  const rate = excluded ? 100 : metric?.success_rate;
  const hasData = excluded || rate != null && Number.isFinite(Number(rate)) && buckets.some((bucket) => bucket.rate != null);
  const current = active == null ? null : buckets[active];
  const label = error ? t('暂不可用') : excluded ? `${Number(rate).toFixed(1)}%` : hasData ? `${Number(rate).toFixed(1)}%` : loading ? t('读取中') : t('暂无数据');
  const tone = hasData ? Number(rate) === 100 ? 'healthy' : Number(rate) === 0 ? 'failed' : 'degraded' : 'unknown';
  const time = (ts) => new Date(ts * 1000).toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const clockTime = (ts) => new Date(ts * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const latestSample = buckets.at(-1)?.ts;
  useLayoutEffect(() => { setActive(null); }, [probes, model, latestSample]);
  return <div className="model-health">
    <div className="model-health-heading" title={t(excluded ? '该分组已排除健康检测，当前默认显示100%成功率' : probes ? '{scope}的渠道检测成功率；每格代表一个检测时段，灰色表示该时段暂无检测' : '{scope}的实际调用成功率；每格一小时，灰色表示暂无请求', { scope: group })}><span><Activity size={13} />{t('状态趋势')}</span><strong className={`health-rate ${error ? 'unknown' : tone}`}>{label}</strong><small>{excluded ? t('已排除检测') : probes ? t('最近 {count} 次检测', { count: recentProbeCount }) : t('近 8 小时')}</small></div>
    <div className={`health-history ${probes ? 'probe-history' : ''}`}>
    <div className={`health-timeline ${probes ? 'probe-timeline' : ''}`} role="group" tabIndex={buckets.length ? 0 : undefined}
      aria-label={t(excluded ? '{model}已排除健康检测，默认显示{label}' : '{model}，{label}。左右方向键查看时段。', { model, label })}
      onFocus={() => setActive(displayBuckets.length - 1)} onBlur={() => setActive(null)} onMouseLeave={(event) => { if (document.activeElement !== event.currentTarget) setActive(null); }}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        setActive((index) => event.key === 'Escape' ? null : event.key === 'Home' ? 0 : event.key === 'End' ? displayBuckets.length - 1 : Math.max(0, Math.min(displayBuckets.length - 1, (index ?? displayBuckets.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))));
      }}>
      {displayBuckets.map((bucket, index) => <span key={bucket.ts} aria-hidden="true" data-ts={bucket.ts}
        className={`health-bar ${error || bucket.rate == null ? 'unknown' : bucket.rate === 100 ? 'healthy' : bucket.rate === 0 ? 'failed' : 'degraded'} ${active === index ? 'inspected' : ''}`}
        onMouseEnter={() => setActive(displayBuckets.length ? index : null)} />)}
    </div>
    {current && <div className="health-tooltip" role="status">{time(current.ts)}{!probes && ` – ${time(Math.min(current.ts + interval, Number(metrics.window_end)))}`}<br />{error ? t('监测数据读取失败') : current.rate == null ? t(probes ? '该时段暂无检测' : '该时段暂无请求') : t(probes ? '{scope} · 检测成功率 {rate}%' : '{scope} · 调用成功率 {rate}%', { scope: group, rate: current.rate.toFixed(1) })}</div>}
    {buckets.length > 0 && <div className="mp-health-axis"><span title={time(buckets[0].ts)}>{probes ? clockTime(buckets[0].ts) : t('8 小时前')}</span>{(!probes || buckets.length > 1) && <span title={time(probes ? latestSample : metrics.window_end)}>{probes ? clockTime(latestSample) : t('最新')}</span>}</div>}
    </div>
  </div>;
}
