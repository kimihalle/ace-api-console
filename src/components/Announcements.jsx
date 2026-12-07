import { useMemo } from 'react';
import { ArrowRight, Bell } from './icons.jsx';
import Dialog from './Dialog.jsx';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { useLanguage } from '../lib/use-language.js';
import './announcements.css';

export function AnnouncementContent({ content, className = '' }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(content || '', { breaks: true, gfm: true }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'video', 'audio'],
    FORBID_ATTR: ['style', 'id', 'name', 'target'],
  }), [content]);
  return <div className={`announcement-content ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function AnnouncementReminder({ selected, onClose, onList }) {
  const { t, locale } = useLanguage();
  if (!selected) return null;
  const published = Date.parse(selected.published);
  return <Dialog title={t('新公告')} onClose={onClose} className="announcement-reminder">
    <article className="announcement-reminder-entry">
      <div className="announcement-reminder-meta">
        <span><Bell size={16} aria-hidden="true" />{t('服务通知')}</span>
        {Number.isFinite(published) && <time dateTime={selected.published}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(published)}</time>}
      </div>
      {selected.title && <h3>{selected.title}</h3>}
      <AnnouncementContent content={selected.content} />
      {selected.extra && <p className="announcement-extra">{selected.extra}</p>}
    </article>
    <div className="modal-actions announcement-reminder-actions">
      <button type="button" className="announcement-reminder-link" onClick={onList}>{t('查看全部公告')}<ArrowRight size={15} aria-hidden="true" /></button>
      <button type="button" className="button primary" onClick={onClose}>{t('我知道了')}</button>
    </div>
  </Dialog>;
}
