import { useEffect, useMemo, useState } from 'react';
import { Search, RotateCcw, ChevronDown, SlidersHorizontal, Code2, Boxes, KeyRound, Layers3, Calendar } from './icons.jsx';
import { useLanguage } from '../lib/use-language.js';
import { usageFilterQuery } from '../lib/usage-filters.js';
import ModelSelect from './ModelSelect.jsx';
import './toolbar-text-action.css';
import './usage-filters.css';

export default function UsageFilters({ filters, range, models, groups, onApply }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState(filters);
  const [error, setError] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  useEffect(() => {
    setDraft({ requestId: '', tokenName: '', ...filters, startDate: range === 'custom' ? filters.startDate : '', endDate: range === 'custom' ? filters.endDate : '' });
    setError('');
    if (range === 'custom' || filters.tokenName || filters.group) setAdvancedOpen(true);
  }, [filters, range]);
  const change = (field, value) => setDraft((current) => ({ ...current, [field]: value }));
  const modelOptions = useMemo(() => [{ value: '', label: t('全部模型') }, ...[...new Set(models.map((model) => typeof model === 'string' ? model : model.model_name || model.name).filter(Boolean))].sort().map((name) => ({ value: name, label: name }))], [models, t]);
  const groupOptions = useMemo(() => [{ value: '', label: t('全部分组') }, ...groups.map(({ value, label }) => ({ value, label }))], [groups, t]);
  const today = new Date().toLocaleDateString('sv-SE');
  const activeAdvancedCount = [filters.tokenName, filters.group, range === 'custom'].filter(Boolean).length;
  return <form className="usage-filter-form" aria-label={t('调用记录筛选')} onSubmit={(event) => {
    event.preventDefault();
    const nextRange = draft.startDate || draft.endDate ? 'custom' : range === 'custom' ? '24h' : range;
    try {
      usageFilterQuery(nextRange, draft);
      setError('');
      onApply({ ...draft, requestId: draft.requestId?.trim() || '', tokenName: draft.tokenName?.trim() || '', model: draft.model.trim(), group: draft.group?.trim() || '' }, nextRange);
    } catch (failure) { setError(failure.message); }
  }}>
    <div className="usage-filter-primary">
      <label className="usage-filter-field"><span>{t('请求 ID')}</span><span className="usage-filter-control"><Code2 size={16} aria-hidden="true" /><input type="search" value={draft.requestId || ''} onChange={(event) => change('requestId', event.target.value)} placeholder={t('输入完整 Request ID')} autoComplete="off" /></span></label>
      <div className="usage-filter-field"><span>{t('模型关键词')}</span><span className="usage-filter-control usage-filter-select-control"><Boxes size={16} aria-hidden="true" /><ModelSelect searchable allowCustom allowEmpty value={draft.model} onChange={(value) => change('model', value)} options={modelOptions} placeholder={t('搜索或选择模型')} ariaLabel={t('模型关键词')} /></span></div>
      <div className="usage-filter-actions"><button className="toolbar-text-action" type="submit"><Search size={14} aria-hidden="true" />{t('搜索')}</button><button className="button outline small usage-filter-reset" type="button" onClick={() => { setError(''); setAdvancedOpen(false); onApply({ requestId: '', tokenName: '', model: '', group: '', status: 'all', startDate: '', endDate: '' }, '24h'); }}><RotateCcw size={14} />{t('重置')}</button></div>
    </div>
    <details className="usage-filter-advanced-wrap" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
      <summary><SlidersHorizontal size={14} /><span>{t('更多筛选')}</span>{activeAdvancedCount > 0 && <b>{t('{count} 项已设置', { count: activeAdvancedCount })}</b>}<ChevronDown size={14} className="usage-filter-chevron" /></summary>
      <div className="usage-filter-advanced">
        <label className="usage-filter-field"><span>{t('令牌名称')}</span><span className="usage-filter-control"><KeyRound size={16} aria-hidden="true" /><input value={draft.tokenName || ''} onChange={(event) => change('tokenName', event.target.value)} placeholder={t('搜索令牌名称')} autoComplete="off" /></span></label>
        <div className="usage-filter-field"><span>{t('分组')}</span><span className="usage-filter-control usage-filter-select-control"><Layers3 size={16} aria-hidden="true" /><ModelSelect searchable allowEmpty value={draft.group || ''} onChange={(value) => change('group', value)} options={groupOptions} placeholder={t('全部分组')} ariaLabel={t('分组')} /></span></div>
        <label className="usage-filter-field"><span>{t('开始日期')}</span><span className="usage-filter-control"><Calendar size={16} aria-hidden="true" /><input type="date" value={draft.startDate} max={today} onChange={(event) => change('startDate', event.target.value)} /></span></label>
        <label className="usage-filter-field"><span>{t('结束日期')}</span><span className="usage-filter-control"><Calendar size={16} aria-hidden="true" /><input type="date" value={draft.endDate} max={today} min={draft.startDate || undefined} onChange={(event) => change('endDate', event.target.value)} /></span></label>
      </div>
    </details>
    {error && <p className="usage-filter-error" role="alert">{error}</p>}
    {range === 'custom' && <p className="usage-filter-hint">{t('当前日期范围：{start} 至 {end}（包含结束日期）', { start: filters.startDate, end: filters.endDate })}</p>}
  </form>;
}
