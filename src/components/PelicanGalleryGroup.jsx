import { useEffect, useMemo, useRef, useState } from 'react';
import { Bird, ChevronDown, Clock3, History, RefreshCw } from './icons.jsx';
import { request } from '../lib/newapi.js';
import { mergePelicanHistory, pelicanGalleryRecords, pelicanTargetKey, pelicanWorkKey } from '../lib/pelican-preview.js';
import { useLanguage } from '../lib/use-language.js';
import SampleImage from './PelicanSamplePreview.jsx';

export default function PelicanGalleryGroup({ name, showName, targets, revision, onOpen, onHistory }) {
  const { t, locale } = useLanguage();
  const host = useRef(null);
  const pageRequest = useRef(null);
  const [visible, setVisible] = useState(false);
  const [histories, setHistories] = useState({});
  const [limit, setLimit] = useState(12);
  const [retry, setRetry] = useState(0);
  const [paging, setPaging] = useState(false);
  const signature = JSON.stringify(targets);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '300px' });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    pageRequest.current?.abort();
    setPaging(false);
    const items = JSON.parse(signature);
    setHistories({});
    setLimit(12);
    let index = 0;
    const load = async () => {
      while (index < items.length && !controller.signal.aborted) {
        const target = items[index++];
        const key = pelicanTargetKey(target);
        try {
          const data = await request(`/pelican/history?${new URLSearchParams({ group: target.group, model: target.model })}`, { signal: controller.signal });
          if (!controller.signal.aborted) setHistories((previous) => ({ ...previous, [key]: { records: data.records || [], next: data.next_before || 0, loaded: true, error: false } }));
        } catch {
          if (!controller.signal.aborted) setHistories((previous) => ({ ...previous, [key]: { loaded: false, error: true } }));
        }
      }
    };
    for (let worker = 0; worker < Math.min(items.length, 3); worker++) void load();
    return () => { controller.abort(); pageRequest.current?.abort(); };
  }, [signature, revision, retry, visible]);

  const works = useMemo(() => pelicanGalleryRecords(targets, histories), [targets, histories]);
  const displayed = works.slice(0, limit);
  const loading = visible && targets.some((target) => !histories[pelicanTargetKey(target)]);
  const failed = targets.some((target) => histories[pelicanTargetKey(target)]?.error);
  const pageable = targets.filter((target) => histories[pelicanTargetKey(target)]?.next > 0);
  const hasMore = works.length > limit || pageable.length > 0;
  const latest = Math.max(0, ...works.map((work) => work.latest.checked_at));
  const shortTime = (time) => new Date(time * 1000).toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

  const loadMore = async () => {
    if (works.length > limit) { setLimit((value) => value + 12); return; }
    if (paging) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setPaging(true);
    await Promise.allSettled(pageable.map(async (target) => {
      const key = pelicanTargetKey(target);
      const before = histories[key].next;
      try {
        const data = await request(`/pelican/history?${new URLSearchParams({ group: target.group, model: target.model, before: String(before) })}`, { signal: controller.signal });
        if (!controller.signal.aborted) setHistories((previous) => ({ ...previous, [key]: { ...previous[key], records: mergePelicanHistory(previous[key]?.records || [], data.records || []), next: data.next_before || 0, error: false } }));
      } catch { if (!controller.signal.aborted) setHistories((previous) => ({ ...previous, [key]: { ...previous[key], error: true } })); }
    }));
    if (!controller.signal.aborted) { setLimit((value) => value + 12); setPaging(false); }
  };
  return <section ref={host} className="pelican-gallery-group" aria-label={name} aria-busy={loading}>
    <header className="pelican-group-heading">
      {showName && <h3>{name}</h3>}
      <p>{t('{count} 个模型', { count: targets.length })}{latest > 0 && <><span aria-hidden="true">·</span>{t('最近检测 {time}', { time: shortTime(latest) })}</>}</p>
    </header>
    {failed && <div className="pelican-group-error" role="alert">{t('部分历史记录加载失败，已显示可用结果。')}<button onClick={() => setRetry((value) => value + 1)}><RefreshCw size={13} />{t('重试')}</button></div>}
    <div className="pelican-gallery-grid" role="region" aria-label={t('{group} 的作品', { group: name })}>
      {displayed.map((work) => {
        const sample = work.latest;
        const key = pelicanWorkKey(work);
        return <article className="pelican-work-card" key={key} data-sample-id={sample.id}>
          <div className="pelican-work-thumbnail"><SampleImage compact sample={sample} model={work.model} /><button className="pelican-open-work" aria-label={t('查看 {model} 在 {time} 的作品', { model: work.model, time: shortTime(sample.checked_at) })} onClick={() => onOpen(work)}></button></div>
          <footer>
            <div className="pelican-work-card-title">
              <strong title={work.model}>{work.model}</strong>
              <button type="button" className="pelican-card-history" onClick={() => onHistory(work)}><History size={14} />{t('模型历史')}</button>
            </div>
            <div className="pelican-work-card-meta">
              <time dateTime={new Date(sample.checked_at * 1000).toISOString()}>{shortTime(sample.checked_at)}</time>
              <span><Clock3 size={12} />{t('耗时 {seconds} 秒', { seconds: (sample.latency_ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) })}</span>
            </div>
          </footer>
        </article>;
      })}
      {!displayed.length && <div className="pelican-gallery-empty" role="status"><Bird size={28} /><p>{t(loading || !visible ? '正在读取实测记录…' : '暂无可展示的作品')}</p></div>}
    </div>
    {hasMore && <div className="pelican-gallery-more"><button className="button outline small" disabled={loading || paging} onClick={loadMore}>{paging ? t('正在读取实测记录…') : t('加载更多作品')}<ChevronDown size={15} /></button><span>{t('已加载 {count} 条', { count: works.length })}</span></div>}
  </section>;
}
