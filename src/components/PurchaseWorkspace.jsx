import { useId } from 'react';
import { CreditCard, Gift, Receipt, WalletCards } from './icons.jsx';
import { useLanguage } from '../lib/use-language.js';
import { formatUsdQuota } from '../lib/usage-format.js';
import WorkspaceTabs from './WorkspaceTabs.jsx';
import './purchase-workspace.css';

const tabs = [
  { value: 'purchase', label: '充值', icon: CreditCard },
  { value: 'bills', label: '账单中心', icon: Receipt },
];

export default function PurchaseWorkspace({ activeTab, onTabChange, purchase, bills, user, status, giftWallet }) {
  const { t } = useLanguage();
  const id = useId();
  return <div className="purchase-workspace">
    <section className="billing-overview" aria-label={t('账户余额概览')}>
      <article><span><WalletCards size={16} aria-hidden="true" />{t('当前余额')}</span><strong>{formatUsdQuota(user?.quota, status)}</strong></article>
      <article><span><Gift size={16} aria-hidden="true" />{t('赠送余额')}</span><strong>{formatUsdQuota(giftWallet?.available_quota, status)}</strong></article>
      <article><span><CreditCard size={16} aria-hidden="true" />{t('充值账户')}</span><strong title={user?.username || user?.email}>{user?.username || user?.email || '—'}</strong></article>
    </section>
    <WorkspaceTabs id={id} label={t('购买与账单')} className="purchase-workspace-tabs" items={tabs.map((tab) => ({ ...tab, label: t(tab.label) }))} value={activeTab} onChange={onTabChange} />
    {tabs.map(({ value }, index) => <div key={value} className="purchase-tab-panel" role="tabpanel" id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} hidden={activeTab !== value} tabIndex={0}>
      {activeTab === value && (value === 'purchase' ? purchase : bills)}
    </div>)}
  </div>;
}
