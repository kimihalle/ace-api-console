import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Activity, Calendar, CreditCard, LayoutDashboard, LogOut, Settings2, ShieldCheck, UserRoundPlus, X } from './icons.jsx';
import { AccountAvatar } from './Identity.jsx';
import { formatNumber, formatQuotaDisplay } from '../lib/usage-format.js';
import { t } from '../lib/i18n.js';
import { createAccountDrawerActions, customerSupportChannels } from '../lib/account-profile.js';
import './account-drawer.css';

export default function AccountDrawer({ user, status, isAdmin, onClose, onNavigate, onAdmin, onSignOut }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const closeHandler = useRef(onClose);
  const username = user?.username || user?.display_name || t('用户');
  const support = customerSupportChannels(status);
  const actions = useMemo(() => createAccountDrawerActions({ onClose, onNavigate, onSignOut, onAdmin }), [onClose, onNavigate, onSignOut, onAdmin]);

  useEffect(() => { closeHandler.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const opener = document.activeElement;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeHandler.current?.();
      if (event.key !== 'Tab') return;
      const focusable = panelRef.current?.querySelectorAll('button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])') || [];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const nav = [
    { label: '首页', icon: LayoutDashboard, onClick: actions.home },
    { label: '仪表盘', icon: Activity, onClick: actions.dashboard },
  ];

  return createPortal(
    <div className='account-drawer-backdrop' onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside ref={panelRef} className='account-drawer-panel' role='dialog' aria-modal='true' aria-labelledby='account-drawer-title'>
        <header className='account-drawer-topbar'>
          <span>{t('账户中心')}</span>
          <button ref={closeRef} type='button' className='account-drawer-close' aria-label={t('关闭账户菜单')} onClick={onClose}><X size={20} /></button>
        </header>
        <div className='account-drawer-scroll'>
          <section className='account-drawer-identity'>
            <AccountAvatar user={user} name={username} className='account-drawer-avatar' />
            <div className='account-drawer-name'>
              <h2 id='account-drawer-title'>{username}</h2>
              <p>{user?.email || t('未绑定邮箱')}</p>
              <span>{t('分组：')}{user?.group || '—'}</span>
            </div>
            <span className='account-drawer-role'><ShieldCheck size={14} />{isAdmin ? t('管理员') : t('用户')}</span>
          </section>

          <section className='account-drawer-stats' aria-label={t('账户概览')}>
            <div><span>{t('余额')}</span><strong>{formatQuotaDisplay(user?.quota, status)}</strong></div>
            <div><span>{t('已使用')}</span><strong>{formatQuotaDisplay(user?.used_quota, status)}</strong></div>
            <div><span>{t('调用次数')}</span><strong>{formatNumber(user?.request_count || 0)}</strong></div>
          </section>

          <div className='account-drawer-primary-actions'>
            <button type='button' className='account-drawer-topup' onClick={actions.recharge}><CreditCard size={17} />{t('充值')}</button>
            <button type='button' className='account-drawer-profile' onClick={actions.profile}><Settings2 size={17} />{t('个人设置')}</button>
          </div>

          <nav className='account-drawer-nav' aria-label={t('账户导航')}>
            {nav.map(({ label, icon: Icon, onClick }) => (
              <button type='button' key={label} onClick={onClick}><Icon size={19} /><span>{t(label)}</span></button>
            ))}
            {isAdmin && <button type='button' onClick={actions.admin}><ShieldCheck size={19} /><span>{t('进入管理后台')}</span></button>}
          </nav>

          {support.length > 0 && <section className='account-drawer-support'>
            <h3><UserRoundPlus size={16} />{t('客服信息')}</h3>
            {support.map((contact) => contact.href
              ? <a key={contact.type} href={contact.href} target='_blank' rel='noopener noreferrer'><span>{t(contact.label)}</span><strong>{contact.value}</strong></a>
              : <div key={contact.type}><span>{t(contact.label)}</span><strong>{contact.value}</strong></div>)}
          </section>}
        </div>
        <footer className='account-drawer-footer'>
          <button type='button' onClick={actions.signOut}><LogOut size={17} />{t('退出登录')}</button>
        </footer>
      </aside>
    </div>,
    document.body
  );
}
