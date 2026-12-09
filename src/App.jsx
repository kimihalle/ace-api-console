import { t, getLocale, formatDuration } from './lib/i18n.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Bell, Bird, BookOpen, Boxes, Check, CheckCircle2, CircleHelp, Clock3, CreditCard,
  ImageIcon, KeyRound, LayoutDashboard, Menu, PanelLeftClose, PanelLeftOpen, Plus,
  Sparkles, Ticket, UserRoundPlus, X, Moon, Sun,
} from './components/icons.jsx';
import { apiBaseLabel, clearAccessToken, login, logout, newApi, newApiConsoleUrl, register, restoreSession } from './lib/newapi.js';
import { PublicHome } from './components/PublicPages.jsx';
import AuthPage from './components/AuthPage.jsx';
import OAuthCallback from './components/OAuthCallback.jsx';
import { AccountAvatar, ConsoleSidebarBrand } from './components/Identity.jsx';
import AccountDrawer from './components/AccountDrawer.jsx';
import AccountSettings from './components/AccountSettings.jsx';
import AccountPassword from './components/AccountPassword.jsx';
import Keys from './components/ApiKeys.jsx';
import CopyIconButton from './components/CopyIconButton.jsx';
import ModelMarketplace from './components/ModelMarketplace.jsx';
import PelicanSamples from './components/PelicanSamples.jsx';
import ImageStudio from './components/ImageStudio.jsx';
import SiteBanner from './components/SiteBanner.jsx';
import { formatQuotaDisplay, formatUsdQuota, formatLoggedAmount, formatNumber, formatLogDuration, readLogOther, logUsage, usageLogQuery, usageColumns, usageCsvRow, csvLine } from './lib/usage-format.js';
import { availableMarketGroups, configuredGroupRatio, marketGroupVendors } from './lib/model-marketplace.js';
import { consolePage, consolePath, consoleReturnPath, isConsolePath, isBillingPath } from './lib/routes.js';
import { CONSOLE_THEME_KEY, readConsoleTheme, saveConsoleTheme, applyConsoleTheme } from './lib/console-theme.js';
import { useLanguage } from './lib/use-language.js';
import LanguageSwitcher from './components/LanguageSwitcher.jsx';
import AnnouncementCenterDialog from './components/AnnouncementCenterDialog.jsx';
import { useAnnouncements } from './lib/use-announcements.js';
import { tokenRows, fullTokenKey } from './lib/tokens.js';
import { copyText } from './lib/clipboard.js';
import KeyDialog from './components/KeyDialog.jsx';
import Dialog from './components/Dialog.jsx';
import ReferralCard from './components/ReferralCard.jsx';
import DashboardMetrics from './components/DashboardMetrics.jsx';
import DashboardModelCharts from './components/DashboardModelCharts.jsx';
import { aggregateDashboardUsage, dailyUsageWindow, todayUsageWindow } from './lib/usage-trend.js';
import UsageDashboard from './components/UsageDashboard.jsx';
import PurchaseStore from './components/PurchaseStore.jsx';
import PurchaseWorkspace from './components/PurchaseWorkspace.jsx';
import { usageFilterQuery } from './lib/usage-filters.js';
import { applySiteBranding, cacheSiteBranding, readCachedBranding } from './lib/site-branding.js';
import VendorIcon from './components/VendorIcon.jsx';
import { isExternalDocsHref, resolveDocsHref } from './lib/docs-link.js';

const navItems = [
  { id: 'dashboard', label: '仪表盘', icon: LayoutDashboard },
  { id: 'usage', label: '使用统计', icon: Activity },
  { id: 'keys', label: 'API 密钥', icon: KeyRound },
  { id: 'models', label: '模型广场', icon: Boxes },
  { id: 'images', label: '图片生成', icon: ImageIcon },
  { id: 'pelican', label: '鹈鹕测智', icon: Bird },
  { id: 'plans', label: '充值与账单', icon: CreditCard },
  { id: 'referrals', label: '邀请推广', icon: UserRoundPlus },
];

const asList = (value) => Array.isArray(value) ? value : value?.items || value?.list || value?.data || [];
const SIDEBAR_PREFERENCE = 'relay.console.sidebar.collapsed';

function timestampToLocalInput(value) {
  const timestamp = Number(value);
  if (timestamp <= 0) return '';
  const date = new Date(timestamp * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function tokenStatusLabel(value) {
  return ({ 1: '启用中', 2: '已停用', 3: '已过期', 4: '额度耗尽' })[Number(value)] || '未知状态';
}

function InvitationGiftFab({ imageUrl, onClick }) {
  if (!imageUrl) return null;
  return <button type="button" className="invitation-gift-fab" onClick={onClick} aria-label={t('邀请好友，领取赠送额度')} title={t('邀请好友，领取赠送额度')}>
    <img src={imageUrl} alt="" />
  </button>;
}

function normalizeModelCatalog(modelData, pricing) {
  const pricingRows = Array.isArray(pricing?.data) ? pricing.data : [];
  const vendorMap = new Map((pricing?.vendors || []).map((item) => [Number(item.id), item]));
  const pricingByName = new Map(pricingRows.map((item) => [item.model_name, item]));
  const userModelMap = new Map(asList(modelData).map((model) => [typeof model === 'string' ? model : model.id || model.name || model.model_name, model]));
  const catalogModels = Array.isArray(pricing?.data) ? pricingRows.map((price) => userModelMap.get(price.model_name) || price.model_name) : asList(modelData);
  return catalogModels.map((model) => {
    const name = typeof model === 'string' ? model : model.id || model.name || model.model_name;
    const modelDetail = typeof model === 'string' ? '' : model.description;
    const price = pricingByName.get(name);
    const groups = Array.isArray(price?.enable_groups) ? price.enable_groups : [];
    const vendorInfo = price ? vendorMap.get(Number(price.vendor_id)) : null;
    return {
      name,
      vendor: vendorInfo?.name || model.provider || model.vendor || 'OpenAI-compatible',
      vendorIcon: vendorInfo?.icon || price?.icon || '',
      detail: price?.description || modelDetail || '可通过 OpenAI 兼容接口调用',
      groups,
      pricing: price,
      groupRatios: pricing?.group_ratio || {},
      tag: groups.map((group) => {
        const info = pricing?.usable_group?.[group];
        return typeof info === 'string' ? info : info?.desc || group;
      }).join(' · '),
    };
  }).filter((model) => model.name);
}

function getPlanPaymentOptions(plan, paymentInfo) {
  const options = [];
  if (plan?.allow_balance_pay !== false) options.push({ value: 'balance', label: t("账户余额"), description: t("直接从账户余额扣款") });
  if (paymentInfo?.enable_online_topup) {
    (paymentInfo.pay_methods || []).filter((method) => !['stripe', 'creem', 'waffo', 'waffo_pancake'].includes(method.type)).forEach((method) => {
      options.push({ value: `epay:${method.type}`, label: method.name || method.type, description: t("在线支付") });
    });
  }
  if (paymentInfo?.enable_stripe_topup && plan?.stripe_price_id) options.push({ value: 'stripe', label: 'Stripe', description: t("银行卡及国际支付") });
  if (paymentInfo?.enable_creem_topup && plan?.creem_product_id) options.push({ value: 'creem', label: 'Creem', description: t("国际在线支付") });
  if (paymentInfo?.enable_waffo_pancake_topup && plan?.waffo_pancake_product_id) options.push({ value: 'pancake', label: 'Waffo Pancake', description: t("安全托管结账") });
  return options;
}

function App() {
  const { language } = useLanguage();
  const [route, setRoute] = useState(window.location.pathname);
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(isConsolePath(window.location.pathname));
  const inConsole = isConsolePath(route);
  const page = consolePage(route);
  const billingActive = isBillingPath(route);
  useEffect(() => {
    if (route !== '/console/announcements' && route !== '/console/announcements/') return;
    const path = consolePath('dashboard');
    window.history.replaceState(window.history.state, '', path);
    setRoute(path);
  }, [route]);
  const [keys, setKeys] = useState([]);
  const [keyPage, setKeyPage] = useState(1);
  const [keyTotal, setKeyTotal] = useState(0);
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyRevision, setKeyRevision] = useState(0);
  const [keyError, setKeyError] = useState('');
  const [modal, setModal] = useState('');
  const [toast, setToast] = useState('');
  const [keyName, setKeyName] = useState('');
  const [keyLimit, setKeyLimit] = useState('');
  const [keyExpiry, setKeyExpiry] = useState('');
  const [keySaving, setKeySaving] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [giftWallet, setGiftWallet] = useState(null);
  const [promotionInfo, setPromotionInfo] = useState(null);
  const [referralLoading, setReferralLoading] = useState(false);
  const [referralError, setReferralError] = useState('');
  const [referralRevision, setReferralRevision] = useState(0);
  const [referralBusy, setReferralBusy] = useState(false);
  const [referralTransferError, setReferralTransferError] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [keySearch, setKeySearch] = useState('');
  const [redeem, setRedeem] = useState('');
  const [backendError, setBackendError] = useState('');
  const [userModels, setUserModels] = useState([]);
  const [plans, setPlans] = useState([]);
  const [userSummary, setUserSummary] = useState(null);
  const [usageRows, setUsageRows] = useState([]);
  const [usageRange, setUsageRange] = useState('24h');
  const [usageFilters, setUsageFilters] = useState({ requestId: '', tokenName: '', model: '', group: '', status: 'all', startDate: '', endDate: '' });
  const [usageRecordTab, setUsageRecordTab] = useState('usage');
  const [usageRevision, setUsageRevision] = useState(0);
  const [usagePage, setUsagePage] = useState(1);
  const [usageTotal, setUsageTotal] = useState(0);
  const [usageLoading, setUsageLoading] = useState(false);
  const [billRows, setBillRows] = useState([]);
  const [billPage, setBillPage] = useState(1);
  const [billTotal, setBillTotal] = useState(0);
  const [billLoading, setBillLoading] = useState(false);
  const [createdKey, setCreatedKey] = useState('');
  const [editingKey, setEditingKey] = useState(null);
  const [topUpInfo, setTopUpInfo] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [announcementCardOpen, setAnnouncementCardOpen] = useState(false);
  const [sidebarPreference, setSidebarPreference] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_PREFERENCE) === '1'; }
    catch { return false; }
  });
  const [consoleTheme, setConsoleTheme] = useState(readConsoleTheme);
  // Entering the model directory uses the compact rail by default.
  const sidebarCollapsed = sidebarPreference;
  const sidebarRef = useRef(null);
  const mobileToggleRef = useRef(null);
  const announcementTriggerRef = useRef(null);
  useEffect(() => { setAnnouncementCardOpen(false); }, [route, authUser?.id, modal, workspaceMenuOpen]);
  useLayoutEffect(() => {
    if (page !== 'models') return;
    setSidebarPreference(true);
    setWorkspaceMenuOpen(false);
    try { localStorage.setItem(SIDEBAR_PREFERENCE, '1'); }
    catch { /* The collapsed state still applies for this session. */ }
  }, [page]);
  function toggleDesktopSidebar() {
    setProfileOpen(false);
    const collapsed = !sidebarPreference;
    setSidebarPreference(collapsed);
    try { localStorage.setItem(SIDEBAR_PREFERENCE, collapsed ? '1' : '0'); }
    catch { /* The preference still works for this session. */ }
  }
  function toggleMobileSidebar() {
    setProfileOpen(false);
    const open = !workspaceMenuOpen;
    setWorkspaceMenuOpen(open);
    if (open) window.setTimeout(() => sidebarRef.current?.querySelector('.console-sidebar-close')?.focus({ preventScroll: true }), 80);
    else mobileToggleRef.current?.focus({ preventScroll: true });
  }
  const [siteStatus, setSiteStatus] = useState(null);
  const [cachedBranding] = useState(readCachedBranding);
  const siteBranding = siteStatus || cachedBranding;
  useEffect(() => { applySiteBranding(siteBranding, route); }, [siteBranding, route, language]);
  useLayoutEffect(() => {
    applyConsoleTheme(inConsole, consoleTheme);
  }, [inConsole, consoleTheme]);
  useEffect(() => {
    const syncTheme = (event) => {
      if (event.key === CONSOLE_THEME_KEY || event.key === null) setConsoleTheme(readConsoleTheme());
    };
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);
  const [siteNotice, setSiteNotice] = useState('');
  const [pricingCatalog, setPricingCatalog] = useState({ vendors: [], usable_group: {}, group_ratio: {}, supported_endpoint: {}, promotion_enabled: false, gift_groups: [], gift_display_groups: [], gift_only_groups: [], trial_tab_name: '', paid_tab_name: '', promo_icon_enabled: false, promo_icon_url: '' });
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const [pelicanMenuEnabled, setPelicanMenuEnabled] = useState(true);
  const imageStudioMenuEnabled = siteStatus?.image_studio_enabled === true;
  const [keyGroup, setKeyGroup] = useState('');
  const groups = useMemo(() => availableMarketGroups(pricingCatalog.usable_group, pricingCatalog.group_ratio, pricingCatalog.group_display_order), [pricingCatalog, language]);
  const keyGroupOptions = useMemo(() => groups.map(({ value, label }) => {
    const brands = marketGroupVendors(userModels, value).slice(0, 3);
    return {
      value,
      label,
      ratio: configuredGroupRatio(pricingCatalog.group_ratio, value),
      icon: <span className="key-group-icons" role="img" aria-label={brands.map((brand) => brand.name).join('、') || t('暂无可用模型')}>
        {brands.length ? brands.map((brand) => <span className="key-group-icon" key={`${brand.name}-${brand.icon}`} aria-hidden="true"><VendorIcon name={brand.icon} fallback={brand.name.slice(0, 1)} size={18} /></span>) : <span className="key-group-icon is-empty" aria-hidden="true"><Activity size={16} /></span>}
      </span>,
    };
  }), [groups, pricingCatalog.group_ratio, userModels, language]);
  // Keep announcement reading on the bell's single shared center. Never
  // interrupt users with the legacy reminder dialog while navigating pages.
  const announcements = useAnnouncements({ userId: inConsole && !authLoading ? authUser?.id : null, status: siteStatus, notice: siteNotice, blocked: true, inboxActive: announcementCardOpen });

  useEffect(() => {
    if (!groups.length) return;
    if (!groups.some((item) => item.value === keyGroup)) setKeyGroup(groups[0].value);
  }, [groups, keyGroup]);

  const go = (path) => {
    const [pathname, searchParams = ''] = path.split('?');
    const nextPath = `${pathname}${searchParams ? `?${searchParams}` : ''}`;
    if (isConsolePath(pathname) && !inConsole) setAuthLoading(true);
    window.history.pushState({}, '', nextPath);
    setRoute(pathname);
  };

  useEffect(() => {
    if (!/^\/console\/bills\/?$/.test(route)) return;
    const path = consolePath('bills');
    window.history.replaceState(window.history.state, '', `${path}${window.location.search}${window.location.hash}`);
    setRoute(path);
  }, [route]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let refreshAgain = false;
    const refresh = async () => {
      if (!active || document.hidden) return;
      if (inFlight) { refreshAgain = true; return; }
      inFlight = true;
      try {
        await Promise.allSettled([
          newApi.publicStatus().then((status) => {
            if (!active) return;
            cacheSiteBranding(status);
            setSiteStatus(status);
          }),
          newApi.notice().then((notice) => { if (active) setSiteNotice(typeof notice === 'string' ? notice : ''); }),
        ]);
      } finally {
        inFlight = false;
        if (refreshAgain && active && !document.hidden) {
          refreshAgain = false;
          refresh();
        }
      }
    };
    const refreshBranding = (event) => {
      if (event instanceof StorageEvent && !['ace-branding-updated', 'ace-image-studio-updated', 'ace-status-updated'].includes(event.key)) return;
      refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refreshBranding);
    window.addEventListener('ace-branding-updated', refreshBranding);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('storage', refreshBranding); window.removeEventListener('ace-branding-updated', refreshBranding); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  // The customer-facing promotion entry is configured by the public pricing
  // endpoint, so fetch its public fields on marketing/auth pages too. The
  // authenticated console refreshes the full catalog in its own effect below.
  useEffect(() => {
    if (inConsole) return undefined;
    let active = true;
    const refreshPromoIcon = async () => {
      try {
        const pricing = await newApi.pricing();
        if (!active || pricing?.success === false) return;
        setPricingCatalog((current) => ({
          ...current,
          promo_icon_enabled: pricing?.promo_icon_enabled === true,
          promo_icon_url: pricing?.promo_icon_url || '',
        }));
      } catch { /* Keep public pages usable if pricing is unavailable. */ }
    };
    refreshPromoIcon();
    window.addEventListener('focus', refreshPromoIcon);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshPromoIcon);
    };
  }, [inConsole]);

  useEffect(() => {
    if (!inConsole || !authUser?.id || authLoading) return;
    let active = true;
    newApi.topUpInfo().then((info) => { if (active) setTopUpInfo(info); }).catch(() => {});
    return () => { active = false; };
  }, [inConsole, authUser?.id, authLoading]);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (isConsolePath(path) && !inConsole) setAuthLoading(true);
      setRoute(path);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [inConsole]);

  useEffect(() => {
    if (!inConsole) return;
    let active = true;
    setAuthLoading(true);
    restoreSession({ force: true }).then((user) => {
      if (!active) return;
      if (!user) { setAuthUser(null); go(`/login?redirect=${encodeURIComponent(window.location.pathname)}`); }
      else setAuthUser(user);
    }).catch(() => { if (active) { setAuthUser(null); go(`/login?redirect=${encodeURIComponent(window.location.pathname)}`); } }).finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [inConsole]);

  useEffect(() => {
    if (!inConsole || !authUser) return;
    let active = true;
    let inFlight = false;
    let refreshAgain = false;
    setCatalogLoading(true);
    const refreshCatalog = async () => {
      if (!active) return;
      if (inFlight) { refreshAgain = true; return; }
      inFlight = true;
      try {
        const [modelResult, pricingResult] = await Promise.allSettled([newApi.userModels(), newApi.pricing()]);
        if (!active) return;
        const modelData = modelResult.status === 'fulfilled' ? modelResult.value : [];
        const pricing = pricingResult.status === 'fulfilled' && pricingResult.value?.success !== false ? pricingResult.value : null;
        setUserModels(normalizeModelCatalog(modelData, pricing));
        setPricingCatalog({ vendors: pricing?.vendors || [], usable_group: pricing?.usable_group || {}, group_ratio: pricing?.group_ratio || {}, group_display_order: pricing?.group_display_order || [], supported_endpoint: pricing?.supported_endpoint || {}, promotion_enabled: pricing?.promotion_enabled === true, gift_groups: pricing?.gift_groups || [], gift_display_groups: pricing?.gift_display_groups ?? pricing?.gift_groups ?? [], gift_only_groups: pricing?.gift_only_groups || [], trial_tab_name: pricing?.trial_tab_name || '', paid_tab_name: pricing?.paid_tab_name || '', promo_icon_enabled: pricing?.promo_icon_enabled === true, promo_icon_url: pricing?.promo_icon_url || '' });
        setCatalogError(!pricing);
        setCatalogLoading(false);
        if (page === 'models' && pricing?.promotion_enabled) {
          const wallet = await newApi.giftWallet().catch(() => null);
          if (active) setGiftWallet(wallet);
        }
      } finally {
        inFlight = false;
        if (refreshAgain && active) {
          refreshAgain = false;
          refreshCatalog();
        }
      }
    };
    const refreshVisible = () => { if (!document.hidden) refreshCatalog(); };
    const onPricingUpdated = (event) => { if (!event.key || event.key === 'ace-pricing-updated') refreshVisible(); };
    refreshCatalog();
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('storage', onPricingUpdated);
    window.addEventListener('ace-pricing-updated', onPricingUpdated);
    const timer = page === 'models' ? window.setInterval(refreshVisible, 60000) : null;
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('storage', onPricingUpdated);
      window.removeEventListener('ace-pricing-updated', onPricingUpdated);
    };
  }, [route, authUser?.id, authUser?.group, page === 'models']);

  useEffect(() => {
    if (!inConsole || !authUser || authLoading) return;
    let active = true;
    let inFlight = false;
    const load = async () => {
      if (!active || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await newApi.pelicanCatalog();
        if (active) setPelicanMenuEnabled(data?.public_enabled !== false);
      } catch {
        // Preserve the current navigation state while the endpoint is unavailable.
      } finally {
        inFlight = false;
      }
    };
    load();
    const timer = window.setInterval(load, 60000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [inConsole, authUser?.id, authLoading]);

  useEffect(() => {
    if (inConsole && page === 'pelican' && !pelicanMenuEnabled) {
      const dashboardPath = consolePath('dashboard');
      window.history.replaceState({}, '', dashboardPath);
      setRoute(dashboardPath);
      setWorkspaceMenuOpen(false);
    }
  }, [inConsole, page, pelicanMenuEnabled]);

  useEffect(() => {
    if (inConsole && page === 'images' && siteStatus && !imageStudioMenuEnabled) {
      const dashboardPath = consolePath('dashboard');
      window.history.replaceState({}, '', dashboardPath);
      setRoute(dashboardPath);
    }
  }, [inConsole, page, siteStatus, imageStudioMenuEnabled]);

  useEffect(() => {
    if (route === '/admin') window.location.replace(newApiConsoleUrl());
  }, [route]);

  useEffect(() => {
    if (!workspaceMenuOpen) return;
    const panel = sidebarRef.current;
    const trigger = mobileToggleRef.current;
    const desktop = window.matchMedia('(min-width: 981px)');
    const onResize = () => { if (desktop.matches) setWorkspaceMenuOpen(false); };
    requestAnimationFrame(() => requestAnimationFrame(() => panel?.querySelector('.console-sidebar-close')?.focus({ preventScroll: true })));
    const closeOutside = (event) => {
      if (!event.target.closest('.console-sidebar') && !event.target.closest('.workspace-menu-toggle')) setWorkspaceMenuOpen(false);
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') { setWorkspaceMenuOpen(false); return; }
      if (event.key !== 'Tab' || !panel) return;
      const links = Array.from(panel.querySelectorAll('a[href], button:not([disabled])')).filter((el) => el.getClientRects().length);
      const first = links[0], last = links.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', handleKey);
    desktop.addEventListener('change', onResize);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', handleKey);
      desktop.removeEventListener('change', onResize);
      if (!desktop.matches && (panel?.contains(document.activeElement) || document.activeElement === document.body || document.querySelector(':focus')?.closest('.console-main-area'))) trigger?.focus({ preventScroll: true });
    };
  }, [workspaceMenuOpen]);

  useEffect(() => {
    if (!inConsole || !authUser) return;
    let active = true;
    setBackendError('');
    const load = async () => {
      try {
        if (page === 'dashboard' || page === 'referrals') {
          setReferralLoading(true);
          setReferralError('');
          if (page === 'dashboard') setUserSummary(null);
          const [self, affiliate, gift, promotion, recent] = await Promise.allSettled([newApi.currentUser(), newApi.affiliateCode(), newApi.giftWallet(), newApi.promotion(), ...(page === 'dashboard' ? [newApi.usageLogs('?p=1&size=5&type=2&usage_only=true')] : [])]);
          if (!active) return;
          if (self.status === 'fulfilled') setAuthUser(self.value);
          setUserSummary({ userId: authUser?.id, scope: page, ...(page === 'dashboard' ? { recent: recent?.status === 'fulfilled' ? asList(recent.value) : [], recentError: recent?.status === 'rejected' } : {}) });
          const promotionData = promotion.status === 'fulfilled' ? promotion.value : null;
          const promotionEnabled = promotionData?.enabled === true;
          setPromotionInfo(promotionData);
          setGiftWallet(gift.status === 'fulfilled' ? gift.value : null);
          const code = promotionEnabled
            ? (promotionData.code_enabled ? promotionData.code || '' : '')
            : affiliate.status === 'fulfilled' && typeof affiliate.value === 'string' ? affiliate.value : '';
          setReferralCode(code);
          if (!code && !(promotionEnabled && promotionData?.code_enabled === false)) {
            setReferralError((promotionEnabled ? promotion.reason?.message : affiliate.reason?.message) || t('邀请链接暂时不可用'));
          }
        } else if (page === 'redeem') {
          const info = await newApi.topUpInfo();
          if (active) setTopUpInfo(info);
        } else if (page === 'keys') {
          setKeyLoading(true);
          setKeys([]);
          const result = keySearch
            ? await newApi.searchTokens(keySearch, keyPage, 20)
            : await newApi.tokens(`?p=${keyPage}&size=20`);
          const data = asList(result);
          if (active) {
            const rows = tokenRows(data);
            setKeys(rows.map((key) => ({ ...key, status: tokenStatusLabel(key.raw.status) })));
            setKeyTotal(Number(result?.total ?? result?.count ?? data.length));
            if (rows.length) {
              const secrets = await newApi.tokenKeys(rows.map((key) => key.id));
              if (active) setKeys(tokenRows(data, secrets?.keys).map((key) => ({ ...key, status: tokenStatusLabel(key.raw.status) })));
            }
          }
        } else if (page === 'usage') {
          setUsageLoading(true);
          setUsageRows([]);
          setUsageTotal(0);
          setUserSummary({ userId: authUser?.id, scope: 'usage', usage: null });
          if (usageRecordTab === 'management') {
            const params = new URLSearchParams({ category: 'security', p: String(usagePage), size: '20' });
            const logs = await newApi.auditLogs(`?${params.toString()}`);
            if (active) {
              setUsageRows(asList(logs));
              setUsageTotal(Number(logs?.total || 0));
            }
          } else {
            const queryFilters = usageRecordTab === 'topups'
              ? { startDate: usageFilters.startDate, endDate: usageFilters.endDate, status: 'all' }
              : usageFilters;
            const rangeParams = usageFilterQuery(usageRange, queryFilters);
            const pageParams = usageRecordTab === 'topups' ? rangeParams : usageLogQuery(rangeParams);
            if (usageRecordTab === 'topups') pageParams.set('type', '1');
            pageParams.set('p', String(usagePage));
            pageParams.set('size', '20');
            const pageQuery = pageParams.toString();
            const statsParams = usageLogQuery(rangeParams);
            // The current-user statistics endpoint has no request_id predicate.
            // Skip it for exact-ID searches rather than requesting an unrelated aggregate.
            const [stats, logs] = usageRecordTab === 'topups'
              ? [null, await newApi.usageLogs(`?${pageQuery}`)]
              : await Promise.all([usageFilters.requestId ? Promise.resolve(null) : newApi.usageStats(`?${statsParams}`), newApi.usageLogs(`?${pageQuery}`)]);
            if (active) {
              setUserSummary((current) => ({ ...current, userId: authUser?.id, scope: 'usage', usage: stats }));
              setUsageRows(asList(logs));
              setUsageTotal(Number(logs?.total || 0));
            }
          }
        } else if (billingActive) {
          setBillLoading(true);
          setBillRows([]);
          setBillTotal(0);
          const params = new URLSearchParams({ type: '1', p: String(billPage), size: '20' });
          const logs = await newApi.usageLogs(`?${params.toString()}`);
          if (active) {
            setBillRows(asList(logs));
            setBillTotal(Number(logs?.total || 0));
          }
        }
      } catch (error) { if (active) setBackendError(error.message || t("服务请求失败")); }
      finally {
        if (active && page === 'usage') setUsageLoading(false);
        if (active && page === 'keys') setKeyLoading(false);
        if (active && billingActive) setBillLoading(false);
        if (active && (page === 'dashboard' || page === 'referrals')) setReferralLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [route, page, billingActive, authUser?.id, usageRange, usageFilters, usageRecordTab, usagePage, usageRevision, keySearch, keyPage, billPage, keyRevision, referralRevision]);

  useEffect(() => {
    if (page !== 'usage' || !authUser?.id) return;
    let active = true;
    newApi.currentUser().then((user) => { if (active) setAuthUser(user); }).catch(() => { /* Keep the last known cumulative usage if refresh is unavailable. */ });
    return () => { active = false; };
  }, [page, authUser?.id]);

  const signOut = async (destination = '/') => {
    try { await logout(); } catch { clearAccessToken(); }
    setAuthUser(null);
    setKeys([]);
    setUserSummary(null);
    setCreatedKey('');
    setReferralCode('');
    setGiftWallet(null);
    setPromotionInfo(null);
    setModal('');
    go(destination);
  };

  const invitationGiftFab = pricingCatalog.promo_icon_enabled && pricingCatalog.promo_icon_url
    ? <InvitationGiftFab imageUrl={pricingCatalog.promo_icon_url} onClick={() => go(consolePath('referrals'))} />
    : null;

  if (route === '/') return <><PublicHome onNavigate={go} status={siteStatus} branding={siteBranding} />{invitationGiftFab}</>;
  if (/^\/oauth\/[a-zA-Z0-9_-]+\/?$/.test(route)) return <><OAuthCallback key={route} branding={siteBranding} provider={route.split('/')[2]} onNavigate={go} onAuthenticated={(user, destination) => { setAuthUser(user); go(destination); }} />{invitationGiftFab}</>;
  if (['/login', '/register', '/forgot-password', '/user/reset', '/reset'].includes(route)) return <><AuthPage key={route} branding={siteBranding} mode={route === '/user/reset' || route === '/reset' ? 'reset' : route.slice(1)} onNavigate={go} onAuthenticated={(user) => { setAuthUser(user); go(consoleReturnPath(window.location.search)); }} />{invitationGiftFab}</>;
  if (route === '/admin') return null;
  if (inConsole && (authLoading || !authUser)) return null;
  if (!inConsole || !authUser) return <><PublicHome onNavigate={go} status={siteStatus} branding={siteBranding} />{invitationGiftFab}</>;
  if (!consolePage(route)) return <><div className="route-loading"><LanguageSwitcher /><h1>{t('页面不存在')}</h1><button className="button primary" onClick={() => go(consolePath('dashboard'))}>{t('返回仪表盘')}</button></div>{invitationGiftFab}</>;
  if (page === 'images' && (!siteStatus || !imageStudioMenuEnabled)) return invitationGiftFab;

  const visibleNavItems = navItems.filter((item) => item.id !== 'redeem' && (item.id !== 'pelican' || pelicanMenuEnabled) && (item.id !== 'images' || imageStudioMenuEnabled));
  const current = page === 'profile' || page === 'password'
    ? { label: page === 'password' ? '修改密码' : '个人设置' }
    : visibleNavItems.find((item) => item.id === (page === 'redeem' ? 'plans' : page)) ?? visibleNavItems[0];
  const announcementLabel = announcements.unreadCount ? t('查看公告，未读 {count} 条', { count: announcements.unreadCount }) : t('查看公告');
  const sidebarDocsHref = resolveDocsHref(siteStatus?.docs_link);
  const sidebarExternalDocs = isExternalDocsHref(sidebarDocsHref);
  const sidebarGroups = [
    { label: '工作区', ids: ['dashboard', 'models'] },
    { label: '用量与账户', ids: ['usage', 'keys', 'plans', 'referrals'] },
    { label: '创作工具', ids: ['images', 'pelican'] },
  ].map((group) => ({ ...group, items: visibleNavItems.filter((item) => group.ids.includes(item.id)) })).filter((group) => group.items.length);
  sidebarGroups.push({ label: '资源', items: [{ id: 'docs', label: '查看文档', icon: BookOpen, href: sidebarDocsHref, external: sidebarExternalDocs }] });

  const notify = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  };

  function toggleConsoleTheme() {
    const next = consoleTheme === 'dark' ? 'light' : 'dark';
    setConsoleTheme(next);
    saveConsoleTheme(next);
  }

  const createKey = async (event) => {
    event.preventDefault();
    const name = keyName.trim();
    if (!name) return;
    if (!keyGroup) return setKeyError(t("当前账户没有可用于创建密钥的分组"));
    if (keyExpiry && Date.parse(keyExpiry) <= Date.now()) return setKeyError(t("密钥到期时间必须晚于当前时间"));
    try {
      setKeyError('');
      setBackendError('');
      setKeySaving(true);
      const unlimitedQuota = keyLimit === '';
      const remainQuota = unlimitedQuota ? 0 : Number(keyLimit);
      const result = await newApi.createToken({ name, group: keyGroup, remain_quota: remainQuota, expired_time: keyExpiry ? Math.floor(Date.parse(keyExpiry) / 1000) : -1, unlimited_quota: unlimitedQuota, model_limits_enabled: false, model_limits: '' });
      const token = result?.token || result;
      const secret = fullTokenKey(token?.key);
      setCreatedKey(secret);
      // Always reload the authoritative page; never insert a row without a server id.
      setKeyRevision((value) => value + 1);
      setKeyPage(1);
      setKeySearch('');
      setKeyName('');
      setKeyLimit('');
      setKeyExpiry('');
      setKeyGroup(groups[0]?.value || '');
      setModal(secret ? 'new-key-created' : '');
      if (!secret) notify(t('密钥已创建，可在列表中查看和复制'));
    } catch (error) { setKeyError(error.message || t("创建密钥失败")); }
    finally { setKeySaving(false); }
  };

  const openKeyConfig = (key) => {
    setKeyError('');
    const raw = key.raw || {};
    setEditingKey(raw);
    setKeyName(key.name);
    setKeyGroup(groups.some((item) => item.value === raw.group) ? raw.group : (groups[0]?.value || ''));
    setKeyLimit(raw.unlimited_quota ? '' : String(raw.remain_quota ?? 0));
    setKeyExpiry(timestampToLocalInput(raw.expired_time));
    setModal('edit-key');
  };

  const updateKey = async (event) => {
    event.preventDefault();
    if (!editingKey?.id || !keyName.trim()) return;
    if (!keyGroup) return setKeyError(t("请选择可用分组"));
    if (keyExpiry && Date.parse(keyExpiry) <= Date.now()) return setKeyError(t("密钥到期时间必须晚于当前时间"));
    try {
      setKeyError('');
      setKeySaving(true);
      const unlimitedQuota = keyLimit === '';
      const payload = {
        id: editingKey.id,
        name: keyName.trim(),
        group: keyGroup,
        remain_quota: unlimitedQuota ? 0 : Number(keyLimit),
        unlimited_quota: unlimitedQuota,
        expired_time: keyExpiry ? Math.floor(Date.parse(keyExpiry) / 1000) : -1,
        model_limits_enabled: Boolean(editingKey.model_limits_enabled),
        model_limits: editingKey.model_limits || '',
        allow_ips: editingKey.allow_ips || '',
        allow_user_quota_query: Boolean(editingKey.allow_user_quota_query),
        auto_groups: editingKey.auto_groups || [],
        cross_group_retry: Boolean(editingKey.cross_group_retry),
      };
      await newApi.updateToken(payload);
      setKeys((items) => items.map((key) => String(key.id) === String(editingKey.id) ? {
        ...key,
        name: payload.name,
        group: payload.group,
        raw: { ...key.raw, ...payload },
      } : key));
      setModal('');
      setEditingKey(null);
      notify(t("密钥配置已更新"));
    } catch (error) { setKeyError(error.message || t("更新密钥配置失败")); }
    finally { setKeySaving(false); }
  };

  const revealKey = async (id) => {
    try {
      const result = await newApi.tokenKey(id);
      const secret = fullTokenKey(result?.key);
      if (!secret) throw new Error(t('密钥读取失败，请重试'));
      setKeys((items) => items.map((key) => key.id === id ? { ...key, secret } : key));
    } catch (error) { setBackendError(error.message || t("读取密钥失败")); }
  };

  const copyKey = async (id) => {
    try {
      let secret = keys.find((key) => key.id === id)?.secret;
      if (!secret) {
        const result = await newApi.tokenKey(id);
        secret = fullTokenKey(result?.key);
        if (!secret) throw new Error(t('密钥读取失败，请重试'));
        setKeys((items) => items.map((key) => key.id === id ? { ...key, secret } : key));
      }
      await copyText(secret);
      notify(t("密钥已复制"));
    } catch (error) { setBackendError(error.message || t("复制密钥失败")); }
  };

  const toggleKey = async (id) => {
    const key = keys.find((item) => String(item.id) === String(id));
    if (!key) return;
    const currentStatus = Number(key.raw?.status);
    if (![1, 2, 3, 4].includes(currentStatus)) return notify(t("当前密钥状态不支持此操作"));
    if (currentStatus !== 1) {
      const expires = Number(key.raw?.expired_time);
      if (expires > 0 && expires <= Math.floor(Date.now() / 1000)) return notify(t("请先更新密钥到期时间，再启用"));
      if (!key.raw?.unlimited_quota && Number(key.raw?.remain_quota) <= 0) return notify(t("请先增加密钥额度，再启用"));
    }
    const status = currentStatus === 1 ? 2 : 1;
    try {
      await newApi.setTokenStatus(id, status);
      setKeys((items) => items.map((item) => String(item.id) === String(id) ? { ...item, status: tokenStatusLabel(status), raw: { ...item.raw, status } } : item));
    }
    catch (error) { setBackendError(error.message || t("更新密钥状态失败")); }
  };

  const removeKey = async (id) => {
    try {
      await newApi.deleteToken(id);
      setKeys((items) => items.filter((key) => String(key.id) !== String(id)));
      if (keys.length === 1 && keyPage > 1) setKeyPage((currentPage) => currentPage - 1);
      setKeyTotal((total) => Math.max(0, total - 1));
      notify(t("密钥已删除"));
    }
    catch (error) { setBackendError(error.message || t("删除密钥失败")); }
  };

  const exportUsage = async () => {
    try {
      setExportBusy(true);
      const responseText = await newApi.exportUsageLogs(`?${usageLogQuery(usageFilterQuery(usageRange, usageFilters))}`);
      if (responseText && typeof responseText === 'object' && responseText.success === false) throw new Error(responseText.message || t("日志导出失败"));
      const lines = String(responseText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const records = lines.map((line) => JSON.parse(line));
      const result = records.at(-1);
      if (!result || !Object.hasOwn(result, 'success')) throw new Error(t("导出未完成，请重试"));
      records.pop();
      if (!result.success) throw new Error(result.message || t("日志导出失败"));
      if (!records.length) return notify(t("当前周期没有可导出的调用记录"));
      const blob = new Blob(['\uFEFF', [csvLine(usageColumns.map((column) => t(column))), ...records.map((record) => csvLine(usageCsvRow(record, siteStatus, groups)))].join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `usage-logs-${usageRange}-${new Date().toLocaleDateString('sv-SE')}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
      notify(t("已导出 {v0} 条调用记录", { v0: records.length }));
    } catch (error) { setBackendError(error.message || t("日志导出失败")); }
    finally { setExportBusy(false); }
  };

  const navigate = (id) => {
    setProfileOpen(false);
    setWorkspaceMenuOpen(false);
    go(consolePath(id));
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  };

  const isAdmin = Number(authUser?.role) >= 10 || authUser?.role === 'admin' || authUser?.is_admin === true;
  const username = authUser?.username || authUser?.display_name || t("用户");
  const summaryValue = (value) => value == null ? '—' : Number(value).toLocaleString(getLocale());
  const purchasePaymentOptions = selectedPlan ? getPlanPaymentOptions(selectedPlan, topUpInfo) : [];
  const copyReferral = async (link) => {
    try { await copyText(link); notify(t('邀请链接已复制')); }
    catch (error) { setReferralError(error.message); }
  };
  const transferReferral = async () => {
    if (referralBusy) return;
    setReferralTransferError('');
    const quota = Number(authUser?.aff_quota);
    if (!Number.isSafeInteger(quota) || quota <= 0) return setReferralTransferError(t('没有可转入的奖励额度'));
    try {
      setReferralBusy(true);
      await newApi.transferAffiliate(quota);
      setModal('');
      const self = await newApi.currentUser().catch(() => null);
      if (self) setAuthUser(self);
      setReferralRevision((value) => value + 1);
      notify(t('奖励已转入账户余额'));
    } catch (error) {
      const minimum = error.message?.match(/^Minimum transfer quota is (.*)!$/);
      setReferralTransferError(minimum ? t('最低转入额度为 {amount}', { amount: minimum[1] }) : error.message || t('奖励转入失败，请重试'));
    }
    finally { setReferralBusy(false); }
  };
  const redeemCode = async () => {
    if (!redeem.trim()) return notify(t("请输入兑换码"));
    if (topUpInfo?.enable_redemption === false) return notify(t("当前实例未启用兑换功能"));
    try { await newApi.redeem(redeem.trim()); setRedeem(''); notify(t("兑换已完成")); go(consolePath('dashboard')); }
    catch (error) {
      const message = error.message === 'Redemption failed, please try again later'
        ? t("兑换失败，请稍后重试或联系管理员核验。")
        : error.message || t("兑换失败");
      setBackendError(message);
    }
  };
  const buyPlan = (planId) => {
    const plan = plans.map((item) => item.plan || item).find((item) => String(item.id) === String(planId));
    if (!plan) return setBackendError(t("套餐信息已失效，请刷新页面"));
    const options = getPlanPaymentOptions(plan, topUpInfo);
    setSelectedPlan(plan);
    setPaymentMethod(options[0]?.value || '');
    setModal('purchase-plan');
  };

  const submitPlanPayment = async () => {
    if (!selectedPlan || !paymentMethod) return notify(t("当前套餐没有可用的支付方式"));
    try {
      setPaymentBusy(true);
      const payload = { plan_id: selectedPlan.id };
      if (paymentMethod === 'balance') {
        await newApi.buySubscription(payload);
        const self = await newApi.currentUser();
        setAuthUser(self);
        setModal('');
        go(consolePath('dashboard'));
        notify(t("订阅已开通"));
        return;
      }

      let result;
      let checkoutUrl = '';
      if (paymentMethod.startsWith('epay:')) {
        result = await newApi.paySubscriptionEpay({ ...payload, payment_method: paymentMethod.slice(5) });
        checkoutUrl = result?.url || '';
        if (!checkoutUrl) throw new Error(result?.message === 'error' ? (result?.data || t("在线支付创建失败")) : t("支付服务未返回收银台地址"));
        const form = document.createElement('form');
        form.action = checkoutUrl;
        form.method = 'POST';
        form.target = '_blank';
        Object.entries(result.data || {}).forEach(([name, value]) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = name;
          input.value = String(value);
          form.appendChild(input);
        });
        document.body.appendChild(form);
        form.submit();
        form.remove();
        setModal('');
        notify(t("支付页面已打开"));
        return;
      }
      if (paymentMethod === 'stripe') result = await newApi.paySubscriptionStripe(payload);
      else if (paymentMethod === 'creem') result = await newApi.paySubscriptionCreem(payload);
      else if (paymentMethod === 'pancake') result = await newApi.paySubscriptionPancake(payload);
      checkoutUrl = result?.pay_link || result?.checkout_url || '';
      if (!checkoutUrl) throw new Error(t("支付服务未返回收银台地址"));
      window.location.assign(checkoutUrl);
    } catch (error) { setBackendError(error.message || t("订阅购买失败")); }
    finally { setPaymentBusy(false); }
  };

  return (
    <div className="app-shell console-shell console-sidebar-layout" data-page={page} data-theme={consoleTheme} data-rail={sidebarCollapsed ? 'compact' : 'full'}>
      <SiteBanner status={siteStatus} className="site-banner-global" />
      {workspaceMenuOpen && <button className="console-mobile-scrim" tabIndex={-1} aria-label={t("关闭导航菜单")} onClick={() => setWorkspaceMenuOpen(false)} />}
      <aside ref={sidebarRef} id="workspace-sidebar" className={`console-sidebar ${workspaceMenuOpen ? 'sidebar-open' : ''}`} aria-label={t("工作区导航")}>
        <div className="console-sidebar-brand-row"><ConsoleSidebarBrand status={siteBranding} collapsed={sidebarCollapsed} className="brand console-sidebar-brand" logoClassName="brand-mark console-brand-mark" nameClassName="brand-word" onNavigate={() => { setWorkspaceMenuOpen(false); go('/'); }} /><button type="button" className="console-sidebar-close" aria-label={t("关闭导航菜单")} onClick={() => { setProfileOpen(false); setWorkspaceMenuOpen(false); }}><X size={18} /></button></div>
        <nav id="workspace-navigation" className="console-nav" aria-label={t("工作区导航")}>
          {sidebarGroups.map((group) => <div className="console-nav-group" key={group.label} role="group" aria-label={t(group.label)}>
            {group.items.map(({ id, label, icon: Icon, href, external }) => {
              const active = page === id || (page === 'redeem' && id === 'plans');
              const navLabel = id === 'plans' ? t('充值订阅') : t(label);
              return <a key={id} href={href || consolePath(id)} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}
                className={`console-nav-link ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={navLabel} title={sidebarCollapsed ? navLabel : undefined}
                onClick={(event) => {
                  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  if (id === 'docs') { setWorkspaceMenuOpen(false); return; }
                  event.preventDefault();
                  navigate(id);
                }}>
                <span className="console-nav-icon" aria-hidden="true"><Icon size={22} /></span>
                <span className="console-nav-label">{navLabel}</span>
              </a>;
            })}
          </div>)}
        </nav>
      </aside>
      <div className="console-main-area">
        <header className="workspace-header">
          <div className="workspace-header-main">
            <div className="workspace-header-context">
              <button type="button" ref={mobileToggleRef} className="workspace-menu-toggle" onClick={toggleMobileSidebar} aria-label={workspaceMenuOpen ? t("关闭导航菜单") : t("打开导航菜单")} aria-controls="workspace-sidebar" aria-expanded={workspaceMenuOpen}>{workspaceMenuOpen ? <X size={19} /> : <Menu size={19} />}</button>
              <button type="button" className="workspace-rail-toggle" onClick={toggleDesktopSidebar} aria-controls="workspace-sidebar" aria-expanded={!sidebarCollapsed}
                title={t(sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏')} aria-label={t(sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏')}>
                {sidebarCollapsed ? <PanelLeftOpen size={22} aria-hidden="true" /> : <PanelLeftClose size={22} aria-hidden="true" />}
              </button>
              {page === 'models'
                ? <div className="workspace-breadcrumb" id="workspace-page-title"><span>{t("工作台")}</span><span aria-hidden="true">/</span><strong>{t(current.label)}</strong></div>
                : <h1 id="workspace-page-title">{t(current.label)}</h1>}
            </div>
            <div className="workspace-header-actions">
              {page === 'models' && !catalogLoading && !catalogError && <span className="workspace-catalog-state"><i aria-hidden="true" />{t('目录已同步')}</span>}
              <button type="button" className="workspace-theme-toggle" onClick={toggleConsoleTheme}
                aria-label={t(consoleTheme === 'dark' ? '切换到浅色模式' : '切换到暗色模式')}
                title={t(consoleTheme === 'dark' ? '切换到浅色模式' : '切换到暗色模式')}
                aria-pressed={consoleTheme === 'dark'}>
                {consoleTheme === 'dark' ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
              </button>
              <div className="workspace-announcement-anchor">
                <button type="button" ref={announcementTriggerRef} className="workspace-announcement-button" onClick={() => {
                  setAnnouncementCardOpen(true);
                }} title={announcementLabel} aria-label={announcementLabel} aria-haspopup="dialog"
                  aria-expanded={announcementCardOpen} aria-controls={announcementCardOpen ? 'workspace-announcement-center' : undefined}>
                  <Bell size={19} aria-hidden="true" />
                  {announcements.unreadCount > 0 && <span className="workspace-announcement-count" aria-hidden="true">{announcements.unreadCount}</span>}
                </button>
              </div>
              <LanguageSwitcher />
              <button type="button" className="workspace-account-button" onClick={() => setProfileOpen(true)}
                aria-label={t('账户菜单')} title={t('账户菜单')} aria-haspopup="dialog" aria-expanded={profileOpen}>
                <AccountAvatar user={authUser} name={username} />
              </button>
            </div>
          </div>
        </header>
        <main className={`main-content ${page === 'dashboard' ? 'dashboard-view' : ''}`} aria-labelledby="workspace-page-title">
        {backendError && <div className="backend-error-banner"><CircleHelp size={16} /><span>{t(backendError)}</span><button onClick={() => setBackendError('')}>{t("关闭")}</button></div>}
        {page === 'profile' && <AccountSettings user={authUser} status={siteStatus} onBack={() => navigate('dashboard')} onChangePassword={() => navigate('password')} />}
        {page === 'password' && <AccountPassword user={authUser} onBack={() => navigate('profile')} onRequireLogin={() => signOut('/login?password_changed=1')} />}
        {page === 'dashboard' && <Dashboard key={authUser?.id} user={authUser} status={siteStatus} summary={userSummary?.userId === authUser?.id && userSummary?.scope === 'dashboard' ? userSummary : null} giftWallet={giftWallet} promotion={promotionInfo} models={userModels} onNavigate={navigate} onToast={notify} />}
        {page === 'referrals' && <div className="page-stack referral-page"><ReferralCard key={authUser?.id} user={authUser} status={siteStatus} promotion={promotionInfo} code={referralCode} loading={referralLoading} error={referralError} onRetry={() => setReferralRevision((value) => value + 1)} onCopy={copyReferral} onTransfer={() => { setReferralTransferError(''); setModal('transfer-referral'); }} /></div>}
        {page === 'usage' && <UsageDashboard data={userSummary?.usage} status={siteStatus} rows={usageRows} recordTab={usageRecordTab} onRecordTab={(value) => { setUsageRecordTab(value); setUsagePage(1); }} range={usageRange} onRange={(value) => { setUsageRange(value); setUsagePage(1); }} filters={usageFilters} models={userModels} groups={groups} onApplyFilters={(filters, range) => { setUsageFilters(filters); setUsageRange(range); setUsagePage(1); }} page={usagePage} total={usageTotal} loading={usageLoading} onPage={setUsagePage} onRefresh={() => setUsageRevision((value) => value + 1)} onExport={exportUsage} exportBusy={exportBusy} />}
        {page === 'keys' && <Keys keys={keys} search={keySearch} onSearch={(value) => { setKeySearch(value); setKeyPage(1); }} page={keyPage} total={keyTotal} loading={keyLoading} onCreate={() => { setKeyError(''); setKeyName(''); setKeyLimit(''); setKeyExpiry(''); setModal('new-key'); }} onPage={setKeyPage} onConfigure={openKeyConfig} onReveal={revealKey} onCopy={copyKey} onToggle={toggleKey} onDelete={removeKey} onToast={notify} catalog={userModels} status={siteStatus} catalogLoading={catalogLoading} />}
        {page === 'models' && <ModelMarketplace models={userModels} groups={groups} catalog={pricingCatalog} quota={authUser?.quota} giftQuota={giftWallet?.available_quota} userGroup={authUser?.group} status={siteStatus} loading={catalogLoading} error={catalogError} onToast={notify} />}
        {page === 'images' && imageStudioMenuEnabled && <ImageStudio models={userModels} userId={authUser?.id} onToast={notify} />}
        {page === 'pelican' && <PelicanSamples />}
        {(page === 'plans' || page === 'redeem') && <PurchaseWorkspace activeTab={billingActive ? 'bills' : 'purchase'} user={authUser} status={siteStatus} giftWallet={giftWallet} onTabChange={(tab) => { const path = consolePath(tab === 'bills' ? 'bills' : 'plans'); if (path !== route) go(path); }}
          purchase={<div className="billing-purchase-stack"><PurchaseStore user={authUser} status={siteStatus} onToast={notify} onBalanceChange={() => { newApi.currentUser().then(setAuthUser).catch(() => {}); }} /><Redeem value={redeem} enabled={topUpInfo?.enable_redemption !== false} onChange={setRedeem} onSubmit={redeemCode} /></div>}
          bills={<Bills rows={billRows} page={billPage} total={billTotal} loading={billLoading} onPage={setBillPage} user={authUser} status={siteStatus} />} />}
        </main>
      </div>
      {invitationGiftFab}
      {modal === 'transfer-referral' ? <Dialog title={t('转入余额')} className="referral-transfer-dialog" onClose={() => { if (!referralBusy) setModal(''); }}><p className="transfer-description">{t('将全部邀请奖励转入账户余额，用于模型调用。')}</p><div className="transfer-amount">{formatQuotaDisplay(authUser?.aff_quota, siteStatus)}</div>{referralTransferError && <p className="form-error" role="alert">{t(referralTransferError)}</p>}<div className="modal-actions"><button className="button outline" disabled={referralBusy} onClick={() => setModal('')}>{t('取消')}</button><button className="button primary" disabled={referralBusy} onClick={transferReferral}>{t(referralBusy ? '正在转入…' : '确认转入')}</button></div></Dialog>
        : modal && <KeyDialog type={modal} name={keyName} setName={setKeyName} keyLimit={keyLimit} setKeyLimit={setKeyLimit} keyExpiry={keyExpiry} setKeyExpiry={setKeyExpiry} keySaving={keySaving} createdKey={createdKey} error={keyError} onClose={() => { if (keySaving) return; setModal(''); setCreatedKey(''); setKeyError(''); setEditingKey(null); }} onCreate={createKey} onUpdate={updateKey} onToast={notify} keyGroup={keyGroup} onKeyGroup={setKeyGroup} keyGroupOptions={keyGroupOptions} />}
      {toast && <div className="toast"><CheckCircle2 size={17} />{t(toast)}</div>}
      {profileOpen && <AccountDrawer user={authUser} status={siteStatus} isAdmin={isAdmin} onClose={() => setProfileOpen(false)} onNavigate={(destination) => destination === 'home' ? go('/') : navigate(destination)} onAdmin={() => window.location.assign(newApiConsoleUrl())} onSignOut={signOut} />}
      {announcementCardOpen && <AnnouncementCenterDialog id="workspace-announcement-center" triggerRef={announcementTriggerRef}
        items={announcements.items} read={announcements.read} unreadCount={announcements.unreadCount}
        onRead={announcements.markRead} onMarkAllRead={announcements.markAllRead} onClose={() => setAnnouncementCardOpen(false)} />}
    </div>
  );
}

function dashboardLogTime(value) {
  const timestamp = Number(value);
  return timestamp > 0
    ? new Date(timestamp * 1000).toLocaleString(getLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
}

function Dashboard({ user, status, summary, giftWallet, promotion, models = [], onNavigate, onToast }) {
  const [trend, setTrend] = useState({ userId: user?.id, state: 'loading', rows: [], period: null });
  const [trendRevision, setTrendRevision] = useState(0);
  const [tokenSummaryRevision, setTokenSummaryRevision] = useState(0);
  const [tokenSummary, setTokenSummary] = useState({ userId: user?.id, state: 'loading', data: null });
  const recent = Array.isArray(summary?.recent) ? summary.recent : [];
  const modelDirectory = useMemo(() => new Map(models.map((model) => [String(model.name || '').toLocaleLowerCase(), model])), [models]);
  const endpoint = `${apiBaseLabel().replace(/\/+$/, '')}/v1`;
  const slash = String.fromCharCode(92);
  const exampleRequest = [
    `curl "${endpoint}/chat/completions" ${slash}`,
    `  -H "Authorization: Bearer YOUR_API_KEY" ${slash}`,
    `  -H "Content-Type: application/json" ${slash}`,
    `  -d '${JSON.stringify({ model: 'YOUR_MODEL', messages: [{ role: 'user', content: '你好' }] })}'`,
  ].join('\n');
  const copyExample = async () => {
    try { await copyText(exampleRequest); onToast(t('示例请求已复制')); }
    catch { onToast(t('复制失败，请手动复制')); }
  };
  const trendState = status?.enable_data_export === false ? 'disabled' : (trend.userId === user?.id ? trend.state : 'loading');
  const trendPeriod = trend.userId === user?.id ? trend.period : null;
  const trendRows = trend.userId === user?.id ? trend.rows : [];
  const chartData = trendState === 'ready' ? trend.chartData : null;

  useEffect(() => {
    if (status?.enable_data_export === false) {
      setTrend({ userId: user?.id, state: 'disabled', rows: [], period: null });
      return undefined;
    }
    const controller = new AbortController();
    const period = dailyUsageWindow(7);
    // A background refresh should not blank the cards or replay their entrance.
    setTrend((previous) => previous.userId === user?.id && previous.state === 'ready'
      ? previous : { userId: user?.id, state: 'loading', rows: [], period });
    const query = new URLSearchParams({ start_timestamp: String(period.start), end_timestamp: String(period.end) });
    newApi.usageTrend(`?${query}`, controller.signal).then((rows) => {
      // Validate before accepting the response so malformed data is an error, not a fake zero.
      const chartData = aggregateDashboardUsage(rows, period);
      if (!controller.signal.aborted) setTrend({ userId: user?.id, state: 'ready', rows, period, chartData });
    }).catch(() => {
      if (!controller.signal.aborted) setTrend({ userId: user?.id, state: 'error', rows: [], period });
    });
    return () => controller.abort();
  }, [user?.id, status?.enable_data_export, trendRevision]);

  useEffect(() => {
    const controller = new AbortController();
    const period = todayUsageWindow();
    setTokenSummary((previous) => ({
      userId: user?.id,
      state: previous.userId === user?.id && previous.data ? 'refreshing' : 'loading',
      data: previous.userId === user?.id ? previous.data : null,
    }));
    const query = new URLSearchParams({ start_timestamp: String(period.start), end_timestamp: String(period.end) });
    newApi.usageTokenSummary(`?${query}`, controller.signal).then((data) => {
      const fields = ['total_tokens', 'total_quota', 'total_input_tokens', 'total_output_tokens', 'total_cache_tokens', 'today_input_tokens', 'today_output_tokens', 'today_cache_tokens'];
      if (!data || fields.some((field) => !Number.isFinite(Number(data[field])) || Number(data[field]) < 0)) throw new Error('Invalid token summary');
      if (!controller.signal.aborted) setTokenSummary({ userId: user?.id, state: 'ready', data });
    }).catch(() => {
      if (!controller.signal.aborted) setTokenSummary((previous) => ({
        userId: user?.id,
        state: 'error',
        data: previous.userId === user?.id ? previous.data : null,
      }));
    });
    return () => controller.abort();
  }, [user?.id, tokenSummaryRevision]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') setTokenSummaryRevision((value) => value + 1);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [user?.id]);

  useEffect(() => {
    if (status?.enable_data_export === false) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') setTrendRevision((value) => value + 1);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [status?.enable_data_export]);

  return <div className="page-stack dashboard-content">
    <DashboardMetrics user={user} status={status} giftWallet={giftWallet} promotion={promotion} onNavigate={onNavigate} points={chartData?.daily} hourly={chartData?.hourly} pointsState={trendState} tokenSummary={tokenSummary.userId === user?.id ? tokenSummary : { state: 'loading', data: null }} />
    <section className="dashboard-main-grid">
      <article className="panel dashboard-connect-panel">
        <div className="dashboard-section-heading"><div><h2>{t('快速接入')}</h2></div><button type="button" className="button outline small dashboard-key-manage" onClick={() => onNavigate('keys')}><KeyRound size={16} />{t('管理 API 密钥')}</button></div>
        <div className="dashboard-endpoint-block"><span>{t('API 接入地址')}</span><div><code title={endpoint}>{endpoint}</code><CopyIconButton label={t('复制 API 接入地址')} onClick={async () => { try { await copyText(endpoint); onToast(t('API 接入地址已复制')); } catch { onToast(t('复制失败，请手动复制')); } }}>{t('复制')}</CopyIconButton></div></div>
        <div className="dashboard-example-block"><div className="dashboard-example-heading"><span><i />{t('示例请求')}</span><CopyIconButton label={t('复制代码')} onClick={copyExample}>{t('复制')}</CopyIconButton></div><pre><code>{exampleRequest}</code></pre></div>
      </article>

      <article className="panel dashboard-recent-panel">
        <div className="dashboard-panel-heading"><h2>{t('最近消费记录')}</h2><button className="dashboard-view-all" onClick={() => onNavigate('usage')}>{t('全部日志')}<span aria-hidden="true">↗</span></button></div>
        <div className="dashboard-recent-list" aria-busy={!summary}>
          {!summary ? <div className="dashboard-recent-state"><span className="dashboard-loading-dot" />{t('正在读取调用记录…')}</div>
            : summary.recentError ? <div className="dashboard-recent-state is-error"><CircleHelp size={17} />{t('调用记录暂时无法加载')}</div>
              : recent.length === 0 ? <div className="dashboard-recent-state"><Clock3 size={18} />{t('当前没有调用记录')}</div>
                : recent.slice(0, 5).map((row, index) => {
                  const tokens = logUsage(row);
                  const modelName = row.model_name || row.model || '';
                  const model = modelDirectory.get(String(modelName).toLocaleLowerCase());
                  const providerName = model?.vendor || row.vendor || row.provider || '';
                  const providerIcon = model?.vendorIcon || row.vendor_icon || row.vendorIcon || row.provider_icon || row.icon || '';
                  return <div className="dashboard-recent-row" key={row.id ?? `${row.created_at}-${row.model_name}-${index}`}>
                    <span className="dashboard-recent-mark" aria-hidden="true">{providerIcon || providerName ? <VendorIcon name={providerIcon} fallback={providerName.trim().slice(0, 1) || '·'} size={22} /> : <Sparkles size={15} />}</span>
                    <div className="dashboard-recent-copy"><strong title={modelName}>{modelName || '—'}</strong><span><i />{dashboardLogTime(row.created_at)}<b>·</b>{formatLogDuration(row.use_time)}<b>·</b>{formatNumber((tokens.input || 0) + (tokens.output || 0))} Token</span></div>
                    <strong className="dashboard-recent-cost">{formatUsdQuota(row.quota, status)}</strong>
                  </div>;
                })}
        </div>
      </article>
    </section>

    <section className="dashboard-analytics-grid">
      <DashboardModelCharts rows={trendRows} window={trendPeriod} state={trendState} status={status} onRetry={() => setTrendRevision((value) => value + 1)} />
    </section>
  </div>;
}

function summaryValueFor(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString(getLocale()) : '—';
}

function billingDescription(row) {
  const part = readLogOther(row).content_parts?.[0];
  const key = part?.key || '';
  const params = part?.params || {};
  const value = (name) => ['quota', 'amount'].includes(name) ? formatLoggedAmount(params[name], { payment: name === 'amount' }) : params[name] == null ? '—' : String(params[name]);
  const descriptions = {
    'Topped up {{quota}} with a redemption code, code ID {{id}}': t("兑换码入账 · {v0} · 记录 {v1}", { v0: value('quota'), v1: value('id') }),
    'Online top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}': t("在线充值 · 到账 {v0} · 支付 {v1}", { v0: value('quota'), v1: value('amount') }),
    '{{provider}} top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}': t("{v0}充值 · 到账 {v1} · 支付 {v2}", { v0: value('provider'), v1: value('quota'), v2: value('amount') }),
    'Administrator completed the order, amount added: {{quota}}, payment amount: {{amount}}': t("订单入账 · 到账 {v0} · 支付 {v1}", { v0: value('quota'), v1: value('amount') }),
    'Payment received; redemption code issued for order {{order}}': t('已付款并发放兑换码 · 订单 {order}', { order: value('order') }),
    'Subscription purchased, plan: {{plan}}, payment amount: {{amount}}, payment method: {{method}}': t("订阅购买 · {v0} · 支付 {v1}（{v2}）", { v0: value('plan'), v1: value('amount'), v2: value('method') }),
    'Subscription purchased with balance, plan: {{plan}}, payment amount: {{amount}}, quota deducted: {{quota}}': t("余额购买订阅 · {v0} · 扣除 {v1}", { v0: value('plan'), v1: value('quota') }),
  };
  return descriptions[key] || row?.content || key || t("额度入账");
}

function billingCategory(row) {
  const key = readLogOther(row).content_parts?.[0]?.key || row?.content || '';
  if (/redemption code/i.test(key)) return t("兑换码");
  if (/subscription purchased/i.test(key)) return t("订阅");
  if (/top.?up|completed the order/i.test(key)) return t("充值");
  return t("额度入账");
}

function logDate(value) {
  const timestamp = Number(value);
  return timestamp > 0 ? new Date(timestamp * 1000).toLocaleString(getLocale()) : '—';
}

function ReceiptBrand({ status }) {
  const logo = status?.logo || status?.logo_url || status?.system_logo;
  const name = status?.system_name || t('模型工作台');
  const [failedLogo, setFailedLogo] = useState(null);
  return <div className="bill-preview-brand">
    {logo && failedLogo !== logo
      ? <img src={logo} alt={name} onError={() => setFailedLogo(logo)} />
      : <strong>{name}</strong>}
    <span>{t('账户充值记录')}</span>
  </div>;
}

function Bills({ rows, page, total, loading, onPage, user, status }) {
  const [previewId, setPreviewId] = useState(null);
  const previewRef = useRef(null);
  const pageCount = Math.max(1, Math.ceil(total / 20));
  const selectedRow = rows.find((row, index) => String(row.id ?? `${row.created_at}-${index}`) === previewId) || null;
  const previewOther = selectedRow ? readLogOther(selectedRow) : {};
  const previewPart = previewOther.content_parts?.[0] || {};
  const previewParams = previewPart.params || {};
  const previewQuota = previewParams.quota ?? selectedRow?.quota;
  const previewAmount = formatLoggedAmount(previewParams.amount, { payment: true });
  const previewProvider = previewParams.provider || previewParams.method || previewOther.callback_payment_method || previewOther.payment_method || '';
  const previewReference = previewParams.order || previewParams.trade_no || previewParams.id || selectedRow?.id || '—';

  useEffect(() => {
    if (previewId) previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [previewId]);

  return <div className="page-stack">
    <section className="panel table-panel usage-table-panel">
      <div className="table-wrap billing-table-wrap" tabIndex={0} role="region" aria-label={t("账单明细")}><table aria-label={t("账单明细")}><thead><tr><th>{t("类型")}</th><th>{t("时间")}</th><th>{t("说明")}</th><th>{t("操作")}</th></tr></thead><tbody>
        {rows.map((row, index) => <tr key={row.id ?? `${row.created_at}-${index}`}>
          <td><span className="status-pill success">{billingCategory(row)}</span></td>
          <td>{logDate(row.created_at)}</td>
          <td>{billingDescription(row)}</td>
          <td className="billing-actions"><button type="button" className="button outline small" aria-expanded={previewId === String(row.id ?? `${row.created_at}-${index}`)} onClick={() => setPreviewId((current) => current === String(row.id ?? `${row.created_at}-${index}`) ? null : String(row.id ?? `${row.created_at}-${index}`))}>{t(previewId === String(row.id ?? `${row.created_at}-${index}`) ? '收起预览' : '预览账单')}</button>{readLogOther(row).content_parts?.[0]?.params?.order && <a className="button outline small" href={`/console/plans?order=${encodeURIComponent(readLogOther(row).content_parts[0].params.order)}`}>{t('查看订单')}</a>}</td>
        </tr>)}
      </tbody></table></div>
      {loading && <div className="table-empty">{t("正在读取账单…")}</div>}
      {!loading && !rows.length && <div className="table-empty">{t("暂无账单记录")}</div>}
      {selectedRow && <section ref={previewRef} className="bill-preview-sheet" aria-label={t('账单预览')}>
        <header className="bill-preview-header"><ReceiptBrand key={status?.logo || status?.logo_url || status?.system_logo} status={status} /><div className="bill-preview-title"><h2>{t('充值付款凭证')}</h2><span>{t('已入账')}</span></div></header>
        <p className="bill-preview-caption">{t('预览 · 记录已由后台确认')}</p>
        <div className="bill-preview-parties"><div><span>{t('出具方')}</span><strong>{status?.system_name || t('模型工作台')}</strong><p>{t('在线服务额度充值')}</p></div><div><span>{t('账单接收方')}</span><strong>{user?.username || user?.email || '—'}</strong><p>{user?.email || '—'}</p><small>{t('出具日期')} · {logDate(selectedRow.created_at)}</small><small>{t('关联编号')} · {previewReference}</small></div></div>
        <div className="bill-preview-items"><div className="bill-preview-item-head"><span>{t('项目')}</span><span>{t('金额')}</span></div><div className="bill-preview-item"><div><strong>{t(billingCategory(selectedRow))}</strong><span>{t('到账额度')} · {previewQuota == null ? '—' : formatQuotaDisplay(previewQuota, status)}{previewProvider && ` · ${previewProvider}`}</span></div><strong>{previewAmount}</strong></div></div>
        <div className="bill-preview-total"><span>{t('合计')}</span><strong>{previewAmount}</strong></div>
        <footer className="bill-preview-footer">{t('本凭证用于核对已支付的充值记录，不是税务发票，也无需再次付款。')}</footer>
      </section>}
      {total > 0 && <div className="usage-pagination"><span>{t("共 {v0} 条记录", { v0: total.toLocaleString(getLocale()) })}{pageCount > 1 && <> · {t("第 {page} / {pages} 页", { page, pages: pageCount })}</>}</span>{pageCount > 1 && <><button className="button outline small" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1 || loading}>{t("上一页")}</button><button className="button outline small" onClick={() => onPage(Math.min(pageCount, page + 1))} disabled={page >= pageCount || loading}>{t("下一页")}</button></>}</div>}
    </section>
  </div>;
}

function Redeem({ value, enabled, onChange, onSubmit }) {
  return <section className="panel redeem-inline-panel">
    <header><span className="redeem-inline-icon"><Ticket size={17} /></span><div><h2>{t("兑换码")}</h2>{!enabled && <p>{t("当前实例未启用兑换功能。")}</p>}</div></header>
    <div className="redeem-inline-form"><label className="sr-only" htmlFor="redeem-code">{t("兑换码")}</label><div className="input-with-icon"><input id="redeem-code" value={value} disabled={!enabled} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onSubmit(); } }} placeholder={t("请输入兑换码")} autoCapitalize="off" autoCorrect="off" spellCheck="false" /><Ticket size={17} /></div><button className="button primary" onClick={onSubmit} disabled={!enabled || !value.trim()}>{t("立即兑换")}</button></div>
  </section>;
}

function Plans({ plans: apiPlans, paymentInfo, onNavigate, onBuy }) {
  const plans = apiPlans.map((item) => item.plan || item).map((plan) => ({
    ...plan,
    name: plan.title || plan.name || t("订阅套餐"),
    paymentOptions: getPlanPaymentOptions(plan, paymentInfo),
  }));
  return <div className="page-stack">
    {plans.length ? <section className="plan-grid">{plans.map((plan) => <article className={`panel plan-card ${plan.sort_order === 0 ? 'featured' : ''}`} key={plan.id}>
      {plan.sort_order === 0 && <span className="plan-ribbon">{t("推荐")}</span>}
      <div className="plan-icon"><Sparkles size={19} /></div><h2>{plan.name}</h2>{plan.subtitle && <p className="plan-detail">{plan.subtitle}</p>}
      <div className="plan-price">{plan.price_amount == null ? '—' : `${plan.currency || 'USD'} ${Number(plan.price_amount).toFixed(2)}`}<small>{`/ ${formatDuration(plan)}`}</small></div>
      <ul><li><Check size={15} />{t("额度：")}{summaryValueFor(plan.total_amount ?? 0)}</li><li><Check size={15} />{t("有效期：")}{formatDuration(plan)}</li><li><Check size={15} />{t("可用支付：")}{plan.paymentOptions.map((option) => option.label).join(getLocale() === 'en-US' ? ', ' : '、') || t("暂无")}</li></ul>
      <button className={`button ${plan.sort_order === 0 ? 'primary' : 'outline'} full`} onClick={() => onBuy(plan.id)} disabled={!plan.paymentOptions.length}>{t("选择此套餐")}</button>
    </article>)}</section> : <section className="panel empty-state plans-empty"><CreditCard size={27} /><strong>{t("当前暂无可购买套餐")}</strong><p>{t("请稍后再查看可用方案。")}</p><button className="button outline" onClick={() => onNavigate('dashboard')}>{t("返回额度概览")}</button></section>}
  </div>;
}

export default App;
