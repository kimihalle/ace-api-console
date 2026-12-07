import { t } from '../lib/i18n.js';
import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowRight, ArrowUpRight, Boxes, ChevronDown, CreditCard, KeyRound, LogOut,
} from './icons.jsx';
import { clearAccessToken, logout, newApi } from '../lib/newapi.js';
import { AccountAvatar, SiteBrand } from './Identity.jsx';
import SiteBanner from './SiteBanner.jsx';
import { useLanguage } from '../lib/use-language.js';
import { isExternalDocsHref, resolveDocsHref } from '../lib/docs-link.js';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import HomeRequestExample from './HomeRequestExample.jsx';
import './public-home.css';

export function PublicHome({ onNavigate, status, branding }) {
  useLanguage();
  const [content, setContent] = useState(null);
  const [initialStatus, setSiteStatus] = useState(null);
  const siteStatus = status || initialStatus;
  const [sessionUser, setSessionUser] = useState(null);
  const [catalog, setCatalog] = useState({ items: [], state: 'loading' });

  useEffect(() => {
    let active = true;
    newApi.publicStatus().then((data) => {
      if (active) setSiteStatus(data);
    }).catch(() => {});
    newApi.homeContent().then((data) => { if (active) setContent(data); }).catch(() => {});
    newApi.restoreSession({ force: true }).then((user) => { if (active && user) setSessionUser(user); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!sessionUser) return;
    setCatalog({ items: [], state: 'loading' });
    newApi.userModels().then((data) => {
      const list = Array.isArray(data) ? data : data?.items || data?.data || data?.list || [];
      if (!active) return;
      const items = list.map((model) => {
        const name = typeof model === 'string' ? model : model.id || model.name || t("兼容模型");
        return {
          name,
          provider: typeof model === 'string' ? '' : model.provider || model.vendor || '',
          detail: typeof model === 'string' ? '' : model.description || '',
        };
      }).slice(0, 4);
      setCatalog({ items, state: 'ready' });
    }).catch(() => { if (active) setCatalog({ items: [], state: 'error' }); });
    return () => { active = false; };
  }, [sessionUser]);

  const managedText = typeof content === 'string' ? content.replace(/<[^>]+>/g, ' ').replace(/[#*_`]/g, '').replace(/\s+/g, ' ').trim() : '';
  const title = content?.title || content?.home_page_title;
  const subtitle = content?.subtitle || content?.home_page_content || managedText || t('通过 OpenAI 兼容接口调用模型，在同一处管理密钥、用量和账单。');
  const brandStatus = siteStatus || branding;
  const displayName = brandStatus?.system_name || '';
  const loggedInName = sessionUser?.username || sessionUser?.display_name || t("进入工作台");
  const signOut = async () => {
    try { await logout(); } catch { clearAccessToken(); }
    setSessionUser(null);
    onNavigate('/');
  };

  return <HomeLanding onNavigate={onNavigate} branding={brandStatus} siteStatus={siteStatus} displayName={displayName} title={title} subtitle={subtitle} sessionUser={sessionUser} loggedInName={loggedInName} catalog={catalog} onSignOut={signOut} />;
}

const workspaceLinks = [
  { path: '/console/models', label: '模型广场', icon: Boxes, anchor: 'models' },
  { path: '/console/keys', label: 'API 密钥', icon: KeyRound },
  { path: '/console/usage', label: '使用统计', icon: Activity },
  { path: '/console/plans', label: '充值订阅', icon: CreditCard, anchor: 'plans' },
];

function HomeLanding({ onNavigate, siteStatus, branding, displayName, title, subtitle, sessionUser, loggedInName, catalog, onSignOut }) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const goTo = (target) => onNavigate(target);
  const docsHref = resolveDocsHref(siteStatus?.docs_link);
  const docsExternal = isExternalDocsHref(docsHref);
  const registrationOpen = Boolean(siteStatus) && siteStatus.register_enabled !== false && siteStatus.password_register_enabled !== false;
  const forAccount = (path) => sessionUser ? path : `/login?${new URLSearchParams({ redirect: path })}`;
  const startPath = sessionUser ? '/console' : registrationOpen ? '/register' : '/login';
  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const onPointerDown = (event) => { if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false); };
    const onKeyDown = (event) => { if (event.key === 'Escape') setAccountMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const docsProps = { href: docsHref, ...(docsExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {}) };
  return <div className="relay-home">
    <SiteBanner status={siteStatus} />
    <header className="relay-nav relay-container">
      <SiteBrand status={branding} name={displayName} onNavigate={goTo} />
      <nav className="relay-nav-links">
        <a {...docsProps} className="relay-nav-docs">{t('查看文档')}</a>
        <LanguageSwitcher />
        {sessionUser
          ? <div className="profile-menu-wrap home-account-menu" ref={accountMenuRef}>
              <button className="site-user-link" type="button" onClick={() => setAccountMenuOpen(open => !open)} aria-expanded={accountMenuOpen} aria-haspopup="menu" aria-label={t('打开账户菜单')}><AccountAvatar user={sessionUser} name={loggedInName} /><span>{loggedInName}</span><ChevronDown size={14} /></button>
              {accountMenuOpen && <div className="profile-menu" role="menu"><button type="button" role="menuitem" onClick={() => { setAccountMenuOpen(false); goTo('/console'); }}>{t('进入控制台')}</button><button type="button" role="menuitem" className="profile-menu-danger" onClick={onSignOut}><LogOut size={14} />{t('退出登录')}</button></div>}
            </div>
          : <a className="relay-nav-login" href="/login">{t('登录')}<ArrowRight size={15} aria-hidden="true" /></a>}
      </nav>
    </header>
    <main>
      <section className="relay-hero" aria-labelledby="relay-title">
        <div className="relay-screen">
          <iframe title="PELICAN // OVERDRIVE" src="/pelican-overdrive.html?theme=daybreak" sandbox="allow-scripts" />
        </div>
        <div className="relay-stage relay-container">
          <div className="relay-intro">
            <h1 id="relay-title">{title || <>{t('一个 API，')}<br />{t('连接多种模型。')}</>}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="relay-actions">
              <a className="relay-start" href={startPath}>{t(sessionUser ? '进入工作台' : registrationOpen ? '创建账户' : '登录')}<ArrowRight size={17} aria-hidden="true" /></a>
              <a className="relay-see-example" href="#steps">{t('查看调用示例')}<ChevronDown size={15} aria-hidden="true" /></a>
          </div>
        </div>
      </section>

      <section className="relay-directory relay-container" aria-label={t('工作台功能')}>
        {workspaceLinks.map(({ path, label, icon: Icon, anchor }) => <a href={forAccount(path)} key={path} id={anchor}>
          <Icon className="relay-directory-symbol" size={23} aria-hidden="true" />
          <span>{t(label)}</span><ArrowUpRight className="relay-directory-arrow" size={16} aria-hidden="true" />
        </a>)}
      </section>

      {sessionUser && <section className="relay-catalog relay-container" aria-labelledby="catalog-title">
        <h2 id="catalog-title">{t('模型目录')}</h2>
        {catalog.items.length ? <ul>
          {catalog.items.map(model => <li key={model.name}><strong>{model.name}</strong>{model.provider && <span>{model.provider}</span>}{model.detail && <small>{model.detail}</small>}</li>)}
        </ul> : <p role="status">{t(catalog.state === 'loading' ? '正在加载模型目录…' : catalog.state === 'error' ? '模型目录暂时无法加载' : '暂无可用模型')}</p>}
      </section>}
      <section className="relay-example relay-container" id="steps" aria-labelledby="example-title">
        <div className="relay-example-intro">
          <h2 id="example-title">{t('API 请求示例')}</h2>
          <p>{t('将示例中的地址、密钥和模型替换为你自己的配置。')}</p>
          <a {...docsProps}>{t('查看接入文档')}<ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
        <HomeRequestExample />
      </section>
    </main>
    <footer className="relay-footer relay-container"><span>© {new Date().getFullYear()} {displayName || t('模型工作台')}</span><a {...docsProps}>{t('文档')}<ArrowUpRight size={13} aria-hidden="true" /></a></footer>
  </div>;
}
