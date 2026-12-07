import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, X } from './icons.jsx';
import { announcementPreview } from '../lib/announcement-center.js';
import { useLanguage } from '../lib/use-language.js';
import { AnnouncementContent } from './Announcements.jsx';
import './announcement-center-dialog.css';

function Published({ item, locale, full = false }) {
  const timestamp = Date.parse(item.published);
  if (!Number.isFinite(timestamp)) return null;
  const options = full ? { dateStyle: 'medium', timeStyle: 'short' } : { month: 'short', day: 'numeric' };
  return <time dateTime={new Date(timestamp).toISOString()}>{new Intl.DateTimeFormat(locale, options).format(timestamp)}</time>;
}

function outsideCard(event) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export default function AnnouncementCenterDialog({ id, triggerRef, items, read, unreadCount, onRead, onMarkAllRead, onClose }) {
  const { t, locale } = useLanguage();
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const pressedBackdrop = useRef(false);
  const [selectedVersion, setSelectedVersion] = useState(() => items[0]?.version);
  const rows = useMemo(() => items.map(item => ({ item, ...announcementPreview(item) })), [items]);
  const selected = (rows.find(({ item }) => item.version === selectedVersion) || rows[0])?.item;

  useLayoutEffect(() => {
    const card = dialog.current;
    const opener = triggerRef.current;
    const overflow = document.body.style.overflow;
    card.showModal(); // Native top layer keeps the entire workspace inert, including the header.
    document.body.style.overflow = 'hidden';
    closeButton.current.focus({ preventScroll: true });
    return () => {
      card.close();
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [triggerRef]);

  useEffect(() => {
    // Only the article actually displayed gets a read receipt, not every visible list entry.
    if (selected && !read.has(selected.version)) onRead(selected);
  }, [selected, read, onRead]);

  const headline = selected?.title || t('系统公告');
  return createPortal(
    <dialog ref={dialog} id={id} className="announcement-popover" data-layout={rows.length > 1 ? 'split' : 'single'}
      aria-modal="true" aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onPointerDown={event => { pressedBackdrop.current = outsideCard(event); }}
      onClick={event => { if (pressedBackdrop.current && outsideCard(event)) onClose(); }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), a[href], [tabindex="0"]')].filter(el => el.getClientRects().length);
        if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
        if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
      }}>
      <header className="ac-heading">
        <div className="ac-brand"><span className="ac-mark"><Bell size={24} aria-hidden="true" /></span>
          <div><h2 id={`${id}-title`}>{t('公告中心')}</h2>
            <p>{t('共 {count} 条公告', { count: items.length })}{items.length > 0 && <><span aria-hidden="true"> · </span>{unreadCount ? t('{count} 条未读', { count: unreadCount }) : t('全部已读')}</>}</p>
          </div>
        </div>
        <div className="ac-actions">
          {unreadCount > 0 && <button type="button" className="ac-read-all" onClick={onMarkAllRead}
            aria-label={t('全部标为已读')} title={t('全部标为已读')}><CheckCheck size={16} aria-hidden="true" /><span>{t('全部标为已读')}</span></button>}
          <button type="button" className="ac-close" ref={closeButton} aria-label={t('关闭')} onClick={onClose}><X size={19} aria-hidden="true" /></button>
        </div>
      </header>
      {selected ? <div className="ac-body">
        {rows.length > 1 && <aside className="ac-index" aria-label={t('公告列表')}>
          <h3>{t('公告列表')}</h3>
          <ul>{rows.map(({ item, title, summary }) => {
            const unread = !read.has(item.version);
            return <li key={item.version}><button type="button" className="announcement-popover-row"
              aria-current={selected.version === item.version ? 'true' : undefined}
              onClick={() => setSelectedVersion(item.version)}>
              <span className="ac-row-meta"><Published item={item} locale={locale} />{unread && <span className="ac-unread">{t('未读')}</span>}</span>
              <strong>{title || t('系统公告')}</strong>
              {summary && <span className="ac-summary">{summary}</span>}
            </button></li>;
          })}</ul>
        </aside>}
        <article key={selected.version} className="announcement-popover-detail" tabIndex={0} aria-label={t('公告详情')}>
          <div className="ac-article-meta"><span>{t('服务通知')}</span><Published item={selected} locale={locale} full /></div>
          {selected.title && <h3>{headline}</h3>}
          <AnnouncementContent content={selected.content} />
          {selected.extra && <p className="ac-extra">{selected.extra}</p>}
        </article>
      </div> : <div className="ac-empty"><Bell size={30} aria-hidden="true" /><h3>{t('当前暂无公告')}</h3><p>{t('有新的公告时会在这里显示。')}</p></div>}
    </dialog>, document.body,
  );
}
