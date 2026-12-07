import { useEffect, useId, useMemo, useState } from 'react';
import { Bird, Clock3, Grid2X2, Layers3, RefreshCw } from './icons.jsx';
import { request } from '../lib/newapi.js';
import { pelicanGalleryView, pelicanTargetKey, pelicanWorkKey } from '../lib/pelican-preview.js';
import { useLanguage } from '../lib/use-language.js';
import PelicanHistory from './PelicanHistory.jsx';
import PelicanGalleryGroup from './PelicanGalleryGroup.jsx';
import PelicanWorkViewer from './PelicanWorkViewer.jsx';
import WorkspaceTabs from './WorkspaceTabs.jsx';
import './pelican-samples.css';

export default function PelicanSamples() {
  const { t } = useLanguage();
  const [state, setState] = useState({ data: null, loading: true, error: false });
  const [group, setGroup] = useState(null);
  const tabId = useId();
  const [detail, setDetail] = useState(null);
  const [work, setWork] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    let inFlight = false;
    const load = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await request('/pelican/catalog');
        if (active) setState({ data, loading: false, error: false });
      } catch { if (active) setState((previous) => ({ ...previous, loading: false, error: true })); }
      finally { inFlight = false; }
    };
    load();
    const timer = setInterval(load, 60000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load); };
  }, [revision]);
  const targets = state.data?.targets || [];
  const { tabs, active, shelves } = useMemo(() => pelicanGalleryView(targets, group), [targets, group]);
  const isPublished = (target) => target && targets.some((item) => pelicanTargetKey(item) === pelicanTargetKey(target));
  const isPublicWork = (target) => isPublished(target) && target.latest?.status === 'success';
  const publicDetail = isPublished(detail) && detail;
  const publicWork = isPublicWork(work) && work;
  const openWork = (target) => { setDetail(null); setWork(target); };
  const openHistory = (target) => { setWork(null); setDetail(target); };

  if (!state.loading && state.data?.public_enabled === false) return null;
  return <section className="pelican-samples" aria-label={t('鹈鹕测智')} aria-busy={state.loading}>
    <div className="pelican-browser-bar">
      {tabs.length > 0 && <WorkspaceTabs id={tabId} label={t('公开实测分组')} className="pelican-group-tabs"
        items={tabs.map((name) => ({ value: name, label: name ?? t('全部分组'), icon: name === null ? Grid2X2 : Layers3 }))}
        value={active} onChange={setGroup} />}
      <div className="pelican-page-actions">
        <span className="pelican-cadence"><Clock3 size={14} />{t('每小时一次')}</span>
        <button type="button" className="icon-button" aria-label={t('刷新实测结果')} title={t('刷新实测结果')} onClick={() => setRevision((value) => value + 1)}><RefreshCw size={15} /></button>
      </div>
    </div>
    {state.data && !state.data.enabled && <div className="pelican-note">{t('定时实测已暂停，历史结果仍可查看。')}</div>}
    {state.error && <div role="alert" className="pelican-retry">{t('实测记录暂时无法加载')}<button onClick={() => setRevision((n) => n + 1)}><RefreshCw size={14} />{t('重试')}</button></div>}
    {state.loading ? <div className="pelican-gallery-empty" role="status">{t('正在读取实测记录…')}</div> : !targets.length && !state.error ? <div className="pelican-gallery-empty" role="status"><Bird size={30} /><p>{t('管理员尚未配置公开实测模型')}</p></div> : <>
      {tabs.map((tab, index) => <div key={JSON.stringify(tab)} role="tabpanel" className="pelican-tab-panel"
        id={`${tabId}-panel-${index}`} aria-labelledby={`${tabId}-tab-${index}`} hidden={active !== tab} tabIndex={0}>
        {active === tab && <div className="pelican-gallery">{shelves.map(([name, groupTargets]) =>
          <PelicanGalleryGroup key={name} name={name} showName={active === null} targets={groupTargets}
            revision={revision}
            onOpen={openWork} onHistory={openHistory} />)}</div>}
      </div>)}
    </>}
    {publicWork && <PelicanWorkViewer key={pelicanWorkKey(publicWork)} work={publicWork} onClose={() => setWork(null)} onHistory={() => openHistory(publicWork)} />}
    {publicDetail && <PelicanHistory key={pelicanTargetKey(publicDetail)} target={publicDetail} initialId={publicDetail.latest?.id} onClose={() => setDetail(null)} />}
  </section>;
}
