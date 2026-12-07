import { useState } from 'react';
import CopyIconButton from './CopyIconButton.jsx';
import { Eye, EyeOff, KeyRound, Search, Settings2, Trash2, Plus } from './icons.jsx';
import { t, getLocale } from '../lib/i18n.js';
import { maskedTokenKey } from '../lib/tokens.js';
import { formatQuotaDisplay } from '../lib/usage-format.js';
import ApiEndpoint from './ApiEndpoint.jsx';
import CCSwitchDialog from './CCSwitchDialog.jsx';
import Dialog from './Dialog.jsx';
import './toolbar-text-action.css';
import './api-keys.css';

const columns = ['密钥名称', '分组', '状态', '累计消费', '剩余额度', '创建时间', '到期时间', '操作'];
const dateLabel = (timestamp, fallback = '—') => Number(timestamp) > 0
  ? new Date(Number(timestamp) * 1000).toLocaleString(getLocale()) : fallback;

function KeySecret({ secret, loading, onReveal, onCopy }) {
  const [revealedSecret, setRevealedSecret] = useState('');
  const visible = Boolean(secret) && revealedSecret === secret;
  return <div className="key-secret-row">
    <code className="key-preview">{secret ? visible ? secret : maskedTokenKey(secret) : t(loading ? '读取中' : '密钥读取失败')}</code>
    {!loading && !secret && <button className="text-button" onClick={onReveal}>{t('重试')}</button>}
    <button type="button" className="icon-button inline-icon" aria-label={t(visible ? '隐藏密钥' : '显示密钥')} title={t(visible ? '隐藏密钥' : '显示密钥')} aria-pressed={visible} onClick={() => setRevealedSecret(visible ? '' : secret)} disabled={loading || !secret}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    <CopyIconButton label={t('复制完整密钥')} onClick={onCopy} disabled={loading} />
  </div>;
}

function KeyCell({ column, children, className }) {
  return <td className={className}><span className="key-mobile-label" aria-hidden="true">{t(column)}</span>{children}</td>;
}

export default function ApiKeys({ keys, search, onSearch, page, total, loading, onCreate, onPage, onConfigure, onReveal, onCopy, onToggle, onDelete, onToast, catalog, status, catalogLoading }) {
  const [ccSwitchKey, setCCSwitchKey] = useState(null);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const pages = Math.max(1, Math.ceil(total / 20));
  return <div className="page-stack">
    <ApiEndpoint onToast={onToast} />
    <section className="panel table-panel api-keys-panel" aria-label={t('API 密钥')}>
      <div className="api-keys-toolbar">
        <label className="filter-control"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t('搜索密钥')} placeholder={t('搜索密钥')} value={search} onChange={(event) => onSearch(event.target.value)} /></label>
        <div className="api-keys-toolbar-actions">
          {!loading && <span>{t('共 {v0} 个密钥', { v0: total.toLocaleString(getLocale()) })}</span>}
          <button type="button" className="toolbar-text-action" onClick={onCreate}><Plus size={14} aria-hidden="true" />{t('创建新密钥')}</button>
        </div>
      </div>
      {keys.length > 0 && <div className="table-wrap api-keys-scroll" role="region" aria-label={t('API 密钥')} tabIndex={0}>
        <table className="workspace-key-table" role="table" aria-label={t('API 密钥')}>
          <colgroup>{columns.map((column) => <col key={column} />)}</colgroup>
          <thead><tr>{columns.map((column) => <th key={column} scope="col">{t(column)}</th>)}</tr></thead>
          <tbody>{keys.map((key) => {
            const enabled = Number(key.raw?.status) === 1;
            return <tr key={key.id}>
              <td className="key-identity-cell">
                <strong className="key-name">{key.name}</strong>
                <KeySecret secret={key.secret} loading={loading} onReveal={() => onReveal(key.id)} onCopy={() => onCopy(key.id)} />
                <small className="key-last-use">{t('最近使用：')}{dateLabel(key.raw?.accessed_time, t('从未使用'))}</small>
              </td>
              <KeyCell column="分组">{key.raw?.group || t('默认分组')}</KeyCell>
              <KeyCell column="状态"><button type="button" role="switch" aria-checked={enabled} aria-label={`${key.name} · ${t(key.status)}`} className="key-state-control" onClick={() => onToggle(key.id)} disabled={![1, 2, 3, 4].includes(Number(key.raw?.status))}><span aria-hidden="true" />{t(key.status)}</button></KeyCell>
              <KeyCell column="累计消费">{formatQuotaDisplay(key.used, status)}</KeyCell>
              <KeyCell column="剩余额度">{key.raw?.unlimited_quota ? t('不限制') : formatQuotaDisplay(key.raw?.remain_quota, status)}</KeyCell>
              <KeyCell column="创建时间">{dateLabel(key.raw?.created_time)}</KeyCell>
              <KeyCell column="到期时间">{dateLabel(key.raw?.expired_time, t('永不过期'))}</KeyCell>
              <td className="key-action-cell"><div className="api-key-actions">
                <button type="button" className="key-cc-import" onClick={() => setCCSwitchKey(key)} disabled={loading || !key.secret} aria-label={t('导入CC')} title={t('导入CC')}>{t('导入CC')}</button>
                <button className="icon-button" title={t('配置')} aria-label={`${t('配置')} ${key.name}`} onClick={() => onConfigure(key)}><Settings2 size={16} /></button>
                <button type="button" className="icon-button key-delete" title={t('删除')} aria-label={`${t('删除')} ${key.name}`} onClick={() => setDeleteCandidate(key)}><Trash2 size={15} /></button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {loading && <div className="table-empty" role="status">{t('正在读取密钥…')}</div>}
      {!loading && !keys.length && <div className="empty-state"><KeyRound size={25} /><strong>{t(search ? '没有匹配的密钥' : '还没有 API 密钥')}</strong></div>}
      {pages > 1 && <div className="usage-pagination"><span>{t('第 {page} / {pages} 页', { page, pages })}</span><button className="button outline small" onClick={() => onPage(page - 1)} disabled={page <= 1 || loading}>{t('上一页')}</button><button className="button outline small" onClick={() => onPage(page + 1)} disabled={page >= pages || loading}>{t('下一页')}</button></div>}
    </section>
    {ccSwitchKey && <CCSwitchDialog token={ccSwitchKey} catalog={catalog} status={status} loading={catalogLoading} onClose={() => setCCSwitchKey(null)} />}
    {deleteCandidate && <Dialog className="key-delete-dialog" title={t('删除 API 密钥')} onClose={() => setDeleteCandidate(null)}>
      <div className="key-delete-confirmation">
        <p>{t('确定要删除密钥“{name}”吗？', { name: deleteCandidate.name })}</p>
        <p>{t('删除后，该密钥将立即失效，此操作无法撤销。')}</p>
        <div className="modal-actions">
          <button type="button" className="button outline" data-initial-focus onClick={() => setDeleteCandidate(null)}>{t('取消')}</button>
          <button type="button" className="button danger" onClick={() => { const id = deleteCandidate.id; setDeleteCandidate(null); onDelete(id); }}><Trash2 size={15} />{t('确认删除')}</button>
        </div>
      </div>
    </Dialog>}
  </div>;
}
