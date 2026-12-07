import { useEffect, useState } from 'react';
import { ArrowUpRight, X } from './icons.jsx';
import { t } from '../lib/i18n.js';
import './site-banner.css';

function bannerHref(value) {
  const raw = String(value || '').trim();
  if (!raw || /[\\\u0000-\u001f]/.test(raw)) return '';
  if (raw.startsWith('/')) return raw.startsWith('//') ? '' : raw;
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? raw : '';
  } catch {
    return '';
  }
}

export default function SiteBanner({ status, className = '' }) {
  const banner = status?.site_banner;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(false);
  }, [banner?.enabled, banner?.text, banner?.actionLabel, banner?.url, banner?.theme]);

  const message = typeof banner?.text === 'string' ? banner.text.trim() : '';
  const href = bannerHref(banner?.url);
  if (!banner?.enabled || !message || dismissed) return null;

  const theme = ['amber', 'coral', 'ink'].includes(banner.theme) ? banner.theme : 'amber';
  const external = href.startsWith('http:') || href.startsWith('https:');
  const rootClass = ['site-banner', `site-banner-${theme}`, className].filter(Boolean).join(' ');

  return <aside className={rootClass} role="region" aria-label={t('系统公告')}>
    <div className="site-banner-inner">
      <p title={message}>{message}</p>
      {href && banner.actionLabel && <a href={href} title={banner.actionLabel} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
        <span>{banner.actionLabel}</span><ArrowUpRight size={14} aria-hidden="true" />
      </a>}
      <button type="button" aria-label={t('关闭')} title={t('关闭')} onClick={() => setDismissed(true)}><X size={17} aria-hidden="true" /></button>
    </div>
  </aside>;
}
