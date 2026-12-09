import { t } from '../lib/i18n.js';
import { useEffect, useMemo, useState } from 'react';
import { Code2, Gift, Grid2X2, ImageIcon, Layers3, List, Search, SlidersHorizontal, Sparkles, WalletCards, X } from './icons.jsx';
import VendorIcon from './VendorIcon.jsx';
import ModelHealth from './ModelHealth.jsx';
import GroupRatioBadge from './GroupRatioBadge.jsx';
import MarketplaceResults from './MarketplaceResults.jsx';
import { useLanguage } from '../lib/use-language.js';
import { newApi } from '../lib/newapi.js';
import { copyText } from '../lib/clipboard.js';
import { formatQuotaDisplay } from '../lib/usage-format.js';
import { configuredGroupRatio, estimatedGroupCredit, filterMarketModels, groupForMarketVendor, groupsForBalanceMode, marketGroupVendors, marketModelKind, marketVendorDirectory } from '../lib/model-marketplace.js';
import './model-marketplace.css';

const modelKinds = [
  { value: 'all', label: '全部', icon: Grid2X2 },
  { value: 'llm', label: '对话', icon: Sparkles },
  { value: 'image', label: '生图', icon: ImageIcon },
  { value: 'embedding', label: '向量', icon: Layers3 },
  { value: 'other', label: '其他', icon: Code2 },
];

export default function ModelMarketplace({ models, groups, catalog, quota, giftQuota, userGroup, status, loading, error, onToast }) {
  useLanguage();
  // Keep the marketplace on paid balance after every page load. Gift balance
  // is an explicit opt-in for this visit, not a persisted/default selection.
  const [balanceChoice, setBalanceMode] = useState('paid');
  const [vendor, setVendor] = useState('');
  const [group, setGroup] = useState('');
  const [search, setSearch] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [vendorSearch, setVendorSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [view, setView] = useState('list');
  const [copied, setCopied] = useState('');
  const [expandedModel, setExpandedModel] = useState('');
  const [monitor, setMonitor] = useState({ group: '', data: null, loading: true, error: false });
  // Browse groups come from the user's effective invitation tier and remain
  // visible even when the wallet has no gift grant. Actual request billing
  // still validates the gift wallet on the server.
  const giftGroups = catalog.gift_display_groups ?? catalog.gift_groups ?? [];
  const giftOnlyGroups = catalog.gift_only_groups || [];
  const showBalanceTabs = catalog.promotion_enabled && giftGroups.length > 0;
  const giftQuotaKnown = giftQuota != null && giftQuota !== '' && Number.isFinite(Number(giftQuota));
  const balanceMode = showBalanceTabs ? balanceChoice : 'paid';
  const giftLabel = t(catalog.trial_tab_name || '新人测试');
  const paidLabel = t(catalog.paid_tab_name || '正常消费');
  const groupOptions = useMemo(() => groupsForBalanceMode(groups, balanceMode, giftGroups, giftOnlyGroups), [balanceMode, groups, giftGroups, giftOnlyGroups]);
  const directory = useMemo(() => marketVendorDirectory(models, groupOptions), [models, groupOptions]);
  const selected = groupOptions.find((item) => item.value === group)
    || groupOptions.find((item) => item.value === userGroup)
    || groupOptions.find((item) => filterMarketModels(models, { group: item.value }).length > 0)
    || groupOptions[0];
  const selectedGroup = selected?.value || '';
  const ratio = configuredGroupRatio(catalog.group_ratio, selectedGroup);
  const routeVendors = useMemo(() => new Map(groups.map((item) => [item.value, marketGroupVendors(models, item.value)])), [models, groups]);
  const selectedModels = selectedGroup ? filterMarketModels(models, { group: selectedGroup }) : [];
  const providerModels = vendor ? selectedModels.filter((model) => (model.vendor || '兼容模型') === vendor) : selectedModels;
  const visible = filterMarketModels(providerModels, { kind, search });
  const availableKinds = modelKinds.map((option) => ({ ...option, count: option.value === 'all' ? providerModels.length : providerModels.filter((model) => marketModelKind(model) === option.value).length })).filter((option) => option.value !== 'other' || option.count > 0 || kind === 'other');
  const visibleGroups = groupOptions.filter((item) => item.label.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase()) || item.value.toLocaleLowerCase().includes(groupSearch.trim().toLocaleLowerCase()));
  const vendorTerm = vendorSearch.trim().toLocaleLowerCase();
  const visibleVendors = directory.vendors.filter((item) => item.name.toLocaleLowerCase().includes(vendorTerm));
  useEffect(() => { setExpandedModel(''); }, [selectedGroup, kind, vendor, search, view]);
  const currentMonitor = monitor.group === selectedGroup ? monitor : { data: null, loading: true, error: false };
  function changeBalance(mode) {
    setBalanceMode(mode); setGroup(''); setVendor(''); setKind('all'); setGroupSearch(''); setVendorSearch('');
  }
  const balanceTabs = <section className="mp-sidebar-balance">
    <div className="mp-side-heading"><h2>{t("选择额度类型")}</h2>{showBalanceTabs && <span>{t("可切换")}</span>}</div>
    <div className="mp-balance-tabs" role="group" aria-label={t('余额类型')}>
      <button type="button" disabled={!showBalanceTabs} className={balanceMode === 'gift' ? 'selected' : ''} aria-pressed={balanceMode === 'gift'} onClick={() => changeBalance('gift')}><span className="mp-balance-icon gift"><Gift size={15} aria-hidden="true" /></span><span className="mp-balance-copy"><strong title={giftLabel}>{giftLabel}</strong><small>{showBalanceTabs ? <>{t('余额 ')}<b className="mp-balance-amount">{formatQuotaDisplay(giftQuota, status)}</b></> : t('暂不可用')}</small></span></button>
      <button type="button" className={balanceMode === 'paid' ? 'selected' : ''} aria-pressed={balanceMode === 'paid'} onClick={() => changeBalance('paid')}><span className="mp-balance-icon"><WalletCards size={15} aria-hidden="true" /></span><span className="mp-balance-copy"><strong title={paidLabel}>{paidLabel}</strong><small>{t('余额 ')}<b className="mp-balance-amount">{formatQuotaDisplay(quota, status)}</b></small></span></button>
    </div>
    <p className="mp-balance-hint">{t(showBalanceTabs ? (!giftQuotaKnown || Number(giftQuota) > 0 ? '赠送余额仅可在指定分组使用。' : '当前赠送余额为 0，仅展示新人测试分组；实际调用仍需有可用额度。') : '当前没有可用的新人测试分组')}</p>
  </section>;

  useEffect(() => { if (group && !groupOptions.some((item) => item.value === group)) setGroup(''); }, [group, groupOptions]);
  // If a refreshed catalog moves or removes this vendor, never keep an
  // impossible vendor/group combination active.
  useEffect(() => {
    if (!vendor) return;
    const entry = directory.vendors.find((item) => item.name === vendor);
    if (!entry) { setVendor(''); return; }
    const route = groupForMarketVendor(entry, selectedGroup);
    if (route !== selectedGroup) setGroup(route);
  }, [vendor, selectedGroup, directory]);
  function chooseVendor(entry) {
    setGroup(groupForMarketVendor(entry, selectedGroup));
    setVendor(entry.name);
    setKind('all');
  }
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(''), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (!selectedGroup) return;
    let active = true;
    let inFlight = false;
    setMonitor({ group: selectedGroup, data: null, loading: true, error: false });
    const load = async () => {
      if (!active || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await newApi.channelHealthSummary(`?${new URLSearchParams({ limit: '96', group: selectedGroup })}`);
        if (active) setMonitor({ group: selectedGroup, data, loading: false, error: false });
      } catch {
        if (active) setMonitor({ group: selectedGroup, data: null, loading: false, error: true });
      } finally { inFlight = false; }
    };
    load();
    const timer = window.setInterval(load, 30000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [selectedGroup]);

  const copyModel = async (name) => {
    try {
      await copyText(name);
      setCopied(name);
      onToast(t("模型名称已复制"));
    } catch { onToast(t("复制失败，请手动复制模型名称")); }
  };
  const clearFilters = () => { setSearch(''); setVendor(''); setKind('all'); setGroupSearch(''); setVendorSearch(''); };

  return <section className="model-marketplace" aria-label={t("模型目录")} aria-busy={loading}>
    <header className="mp-page-intro">
      <div className="mp-intro-copy">
        <div className="mp-eyebrow">MODEL DIRECTORY</div>
        <h1 id="marketplace-title">{t("模型广场")}</h1>
        <p>{t("浏览当前可用模型、分组价格与线路状态。切换分组可查看可调用的模型和价格。")}</p>
      </div>
      {!loading && !error && selected && <div className="mp-balance-note" aria-live="polite">
        <span>{t("额度类型")}</span><strong>{balanceMode === 'gift' ? giftLabel : paidLabel}</strong>
        <i aria-hidden="true">·</i><span>{t("{count} 个模型", { count: selectedModels.length })}</span>
        <i aria-hidden="true">·</i><span>{t("实时配置")}</span>
      </div>}
    </header>
    {loading ? <div className="mp-empty" role="status"><Layers3 size={26} aria-hidden="true" />{t("正在加载模型目录…")}</div>
      : error ? <div className="mp-empty" role="alert"><SlidersHorizontal size={26} aria-hidden="true" /><strong>{t("模型目录暂时无法加载")}</strong></div>
        : !groupOptions.length ? <div className="mp-layout mp-layout-empty">{balanceTabs && <aside className="mp-sidebar">{balanceTabs}</aside>}<div className="mp-catalog"><div className="mp-empty"><SlidersHorizontal size={26} aria-hidden="true" /><strong>{t("暂无可用分组")}</strong></div></div></div>
          : <div className="mp-layout">
              <aside className="mp-sidebar" aria-label={t("模型筛选")}>
                {balanceTabs}
                <div className="mp-sidebar-filter-scroll">
                  <section className="mp-sidebar-section mp-group-section">
                    <label className="mp-side-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label={t("搜索分组")} placeholder={t("搜索分组")} value={groupSearch} onChange={(event) => setGroupSearch(event.target.value)} />{groupSearch && <button type="button" aria-label={t("清除搜索")} onClick={() => setGroupSearch('')}><X size={13} /></button>}</label>
                    <div className="mp-side-heading"><h2>{t("可用分组")}</h2><span>{groupOptions.length}</span></div>
                    <div className="mp-route-list" aria-label={t("线路分组")}>
                      {visibleGroups.map((item) => {
                        const count = filterMarketModels(models, { group: item.value }).length;
                        const groupRatio = configuredGroupRatio(catalog.group_ratio, item.value);
                        const brands = routeVendors.get(item.value) || [];
                        const brandLabel = brands.length ? t("厂商：{v0}", { v0: brands.map((brand) => brand.name).join('、') }) : t("暂无可用模型");
                        return <button type="button" key={item.value} className={`mp-route ${selectedGroup === item.value ? 'selected' : ''}`} aria-pressed={selectedGroup === item.value} title={`${item.label} · ${brandLabel}`} onClick={() => { setGroup(item.value); setVendor(''); setKind('all'); }}>
                          <span className="mp-route-brands" aria-hidden="true">{brands.length
                            ? <>{brands.slice(0, 3).map((brand) => <span className="mp-route-brand" key={`${brand.name}-${brand.icon}`} title={brand.name}><VendorIcon name={brand.icon} fallback={brand.name.slice(0, 1)} size={14} /></span>)}{brands.length > 3 && <span className="mp-route-brand mp-route-brand-more">+{brands.length - 3}</span>}</>
                            : <span className="mp-route-brand"><Layers3 size={13} /></span>}</span>
                          <strong className="mp-group-name">{item.label}</strong><small className="mp-group-count" aria-label={t("{count} 个模型", { count })}>{count}</small>
                          <GroupRatioBadge value={groupRatio} className="mp-group-rate" />
                        </button>;
                      })}
                      {!visibleGroups.length && <div className="mp-sidebar-empty">{t("没有匹配的分组")}</div>}
                    </div>
                  </section>
                  <section className="mp-sidebar-section mp-provider-section">
                    <div className="mp-side-heading"><h2>{t("可用厂商")}</h2><span>{directory.vendors.length}</span></div>
                    <label className="mp-side-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label={t("搜索厂商")} placeholder={t("搜索厂商")} value={vendorSearch} onChange={(event) => setVendorSearch(event.target.value)} />{vendorSearch && <button type="button" aria-label={t("清除搜索")} onClick={() => setVendorSearch('')}><X size={13} /></button>}</label>
                    <div className="mp-provider-list" aria-label={t("厂商")}>
                      <button type="button" className={`mp-provider ${!vendor ? 'selected' : ''}`} aria-pressed={!vendor} onClick={() => setVendor('')}><span className="mp-provider-icon all"><Grid2X2 size={15} /></span><span className="mp-provider-name">{t("全部厂商")}</span><span className="mp-provider-count">{directory.modelCount}</span></button>
                      {visibleVendors.map((item) => <button type="button" key={item.name} className={`mp-provider ${vendor === item.name ? 'selected' : ''}`} aria-pressed={vendor === item.name} onClick={() => chooseVendor(item)}><span className="mp-provider-icon"><VendorIcon name={item.icon} fallback={item.name.slice(0, 1)} size={16} /></span><span className="mp-provider-name" title={item.name}>{item.name}</span><span className="mp-provider-count">{item.count}</span></button>)}
                      {!visibleVendors.length && <div className="mp-sidebar-empty">{t(vendorTerm ? "没有匹配的厂商" : "暂无可用厂商")}</div>}
                    </div>
                  </section>
                </div>
              </aside>
              <div className="mp-catalog">
                <header className="mp-route-detail">
                  <div className="mp-route-overview">
                    <div className="mp-detail-title">
                      {selected.description && selected.description !== selected.label
                        ? <details key={selectedGroup} className="mp-route-description"><summary><h2>{selected.label}</h2></summary><p>{selected.description}</p></details>
                        : <h2>{selected.label}</h2>}
                      <span className="mp-count-pill">{t("{count} 个模型", { count: selectedModels.length })}</span>
                      <GroupRatioBadge value={ratio} className="mp-ratio-current" />
                    </div>
                    <div className="mp-credit"><span>{t("预计可用额度")}</span><strong>{estimatedGroupCredit(balanceMode === 'gift' ? giftQuota : quota, ratio, status)}</strong><small>{t(balanceMode === 'gift' ? '赠送余额 ' : '充值余额 ')}{formatQuotaDisplay(balanceMode === 'gift' ? giftQuota : quota, status)}</small></div>
                  </div>
                  <ModelHealth model={selected.label} metric={currentMonitor.data?.summary ? { ...currentMonitor.data.summary, recent_success_series: currentMonitor.data.success_series || [] } : null} scope={t("当前线路分组")} metrics={currentMonitor.data || { source: 'channel_checks' }} loading={currentMonitor.loading} error={currentMonitor.error} />
                </header>
                <div className="mp-toolbar">
                  <label className="mp-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("搜索模型、供应商")} placeholder={t("搜索模型、供应商")} value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button type="button" aria-label={t("清除搜索")} onClick={() => setSearch('')}><X size={16} /></button>}</label>
                  <span className="mp-model-count">{t("{count} 个模型", { count: visible.length })}</span>
                  <div className="mp-view-toggle" role="group" aria-label={t("模型展示方式")}><button type="button" className={view === 'list' ? 'selected' : ''} aria-label={t("列表视图")} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} /></button><button type="button" className={view === 'grid' ? 'selected' : ''} aria-label={t("网格视图")} aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 size={15} /></button></div>
                </div>
                <div className="mp-kind-tabs" role="group" aria-label={t("模型类型")}>
                  {availableKinds.map(({ value, label, icon: Icon, count }) => <button type="button" key={value} className={`mp-kind-tab ${kind === value ? 'selected' : ''}`} aria-pressed={kind === value} onClick={() => setKind(value)}><Icon size={16} aria-hidden="true" /><span>{t(label)}</span><small>{count}</small></button>)}
                </div>
                <MarketplaceResults view={view} models={visible} group={selectedGroup} status={status} ratio={ratio} endpoints={catalog.supported_endpoint} copied={copied} onCopy={copyModel} expanded={expandedModel} onExpand={setExpandedModel} groupTrend={currentMonitor} />
                {!visible.length && <div className="mp-empty"><Search size={27} aria-hidden="true" /><strong>{search || vendor || kind !== 'all' ? t("没有匹配的模型") : t("此分组暂无可用模型")}</strong>{(search || vendor || kind !== 'all') && <button type="button" className="mp-reset" onClick={clearFilters}>{t("清除筛选")}</button>}</div>}
                <footer className="mp-catalog-foot"><span>{t('价格已按当前分组倍率计算。')}</span><strong>{t('当前展示 {count} 个模型', { count: visible.length })}</strong></footer>
              </div>
            </div>}
  </section>;
}
