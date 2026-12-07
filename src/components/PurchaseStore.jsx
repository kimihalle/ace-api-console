import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlipayCircleFilled, WechatFilled } from '@ant-design/icons';
import CopyIconButton, { CopyGlyph } from './CopyIconButton.jsx';
import { CheckCircle2, Clock3, CreditCard, ExternalLink, Gift, RefreshCw, WalletCards } from './icons.jsx';
import { newApi } from '../lib/newapi.js';
import { useLanguage } from '../lib/use-language.js';
import { formatQuotaDisplay } from '../lib/usage-format.js';
import { topUpDestination } from '../lib/site-content.js';
import { copyText } from '../lib/clipboard.js';
import { storeCheckout, storeDeliveryModes, storeOrderPayload } from '../lib/store.js';
import Dialog from './Dialog.jsx';
import './purchase-store.css';

function PaymentPrice({ payment, locale }) {
  const { t } = useLanguage();
  if (!payment || payment.estimated) return <>{t('收银台确认金额')}</>;
  return <>{payment.currency ? new Intl.NumberFormat(locale, { style: 'currency', currency: payment.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(payment.money)) : payment.money}</>;
}


export function OrderReceipt({ tradeNo, checkout, status, onClose, onPaid, onToast }) {
  const { t, locale } = useLanguage();
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [revision, setRevision] = useState(0);
  const paid = useRef(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let polling = true;
    const load = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await newApi.storeOrder(tradeNo, controller.signal);
        if (controller.signal.aborted) return;
        setState({ data, loading: false, error: '' });
        polling = data.order?.status === 'pending';
        if (data.order?.status === 'success' && !paid.current) { paid.current = true; onPaidRef.current?.(); }
      } catch (error) { if (!controller.signal.aborted) setState((previous) => ({ ...previous, loading: false, error: error.message })); }
      finally { inFlight = false; }
    };
    load();
    const timer = setInterval(() => { if (polling) load(); }, 4000);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load); };
  }, [tradeNo, revision]);
  const order = state.data?.order;
  const code = state.data?.redemption;
  // For a real order, use the immutable values persisted by the server. The
  // checkout snapshot is only a temporary fallback while the receipt loads.
  const creditedQuota = Number(order?.credited_quota) > 0
    ? Number(order.credited_quota)
    : Number(checkout?.payment?.quota) || 0;
  const bonusQuota = order
    ? Number(order.bonus_quota) || 0
    : Number(checkout?.bonusQuota) || 0;
  const success = order?.status === 'success';
  const pending = !order || order.status === 'pending';
  let heading = '等待付款';
  let detail = '';
  if (success) {
    heading = order.delivery_mode === 'redemption' ? '兑换码已发放' : '充值已到账';
    if (order.delivery_mode === 'redemption') detail = '可复制兑换码自用或赠送，仅可兑换一次。';
  } else if (!pending) {
    heading = order.status === 'expired' ? '订单已过期' : '订单未完成';
    detail = '请关闭窗口后重新下单。';
  } else if (checkout?.url) {
    detail = '请扫码进入支付，付款成功后此窗口会自动更新。';
  }
  const copy = async (value, message) => { try { await copyText(value); onToast(t(message)); } catch (error) { onToast(error.message); } };
  return <Dialog title={t('订单详情')} onClose={onClose} className="store-dialog store-receipt-dialog">
    {checkout && <div className="store-payment-product"><PaymentMethodIcon payment={checkout.payment} /><div><h3>{checkout.name}</h3><p>{t('预计到账额度')} · {formatQuotaDisplay(creditedQuota, status)}</p>{bonusQuota > 0 && <p className="store-bonus-note"><Gift size={14} aria-hidden="true" />{t('含充值赠额')} · {formatQuotaDisplay(bonusQuota, status)}</p>}<strong><PaymentPrice payment={checkout.payment} locale={locale} /></strong><span>{paymentLabel(checkout.payment, t)}</span></div></div>}
    {pending && checkout?.url && <div className="store-qr-panel"><div className="store-qr-code"><QRCodeSVG value={checkout.url} size={224} level="M" marginSize={4} title={t('付款二维码')} /></div></div>}
    <div className={`store-receipt-state${success ? ' success' : ''}`} role="status">{success ? <CheckCircle2 size={30} /> : !checkout?.url && <Clock3 size={30} />}<h3>{t(heading)}</h3>{detail && <p>{t(detail)}</p>}</div>
    {code && <div className="store-code-box"><label>{t(code.status === 3 ? '兑换码已使用' : code.status === 2 ? '兑换码已停用' : '你的兑换码')}</label><div><code>{code.key}</code><CopyIconButton label={t('复制兑换码')} onClick={() => copy(code.key, '兑换码已复制')} /></div></div>}
    <div className="store-receipt-meta"><span>{t('订单号')}</span><code>{tradeNo}</code></div>
    {order && <dl className="store-order-summary"><div><dt>{t('创建时间')}</dt><dd>{new Date(order.create_time * 1000).toLocaleString(locale)}</dd></div>{creditedQuota > 0 && <div><dt>{t('到账额度')}</dt><dd>{formatQuotaDisplay(creditedQuota, status)}</dd></div>}{bonusQuota > 0 && <div><dt>{t('充值赠额')}</dt><dd className="store-order-bonus"><Gift size={14} aria-hidden="true" />+{formatQuotaDisplay(bonusQuota, status)}</dd></div>}</dl>}
    {state.data?.redemption_unavailable && <p className="form-error">{t('兑换码已被移除，请凭订单号联系管理员。')}</p>}
    {state.error && <p className="form-error" role="alert">{t(state.error)}</p>}
    <div className="modal-actions">{pending ? <><button className="button outline" onClick={() => setRevision((value) => value + 1)}><RefreshCw size={15} />{t('检查支付结果')}</button>{checkout?.url && <button className="button primary" onClick={() => copy(checkout.url, '付款链接已复制')}><CopyGlyph size={15} />{t('复制付款链接')}</button>}</> : <button className="button primary" onClick={onClose}>{t('关闭')}</button>}</div>
  </Dialog>;
}

function paymentBrand(payment) {
  const identity = [payment?.id || '', payment?.name || '', payment?.method || ''].join(' ').toLocaleLowerCase();
  if (/(alipay|ali[ _-]?pay|支付宝)/i.test(identity)) return 'alipay';
  if (/(wechat|weixin|wx[ _-]?pay|微信)/i.test(identity)) return 'wechat';
  return '';
}

function paymentLabel(payment, t) {
  const brand = paymentBrand(payment);
  if (brand === 'alipay') return t('支付宝');
  if (brand === 'wechat') return t('微信支付');
  return payment?.name || payment?.id || t('支付方式');
}

function PaymentMethodIcon({ payment }) {
  const brand = paymentBrand(payment);
  if (brand === 'alipay') return <span className="store-payment-brand-icon alipay" aria-label="Alipay" role="img"><AlipayCircleFilled aria-hidden="true" /></span>;
  if (brand === 'wechat') return <span className="store-payment-brand-icon wechat" aria-label="WeChat Pay" role="img"><WechatFilled aria-hidden="true" /></span>;
  return <span className="store-payment-brand-icon generic" aria-hidden="true"><CreditCard size={22} /></span>;
}

export default function PurchaseStore({ user, status, onBalanceChange, onToast }) {
  const { t, locale } = useLanguage();
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [activeProductId, setActiveProductId] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [delivery, setDelivery] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const checkoutInFlight = useRef(false);
  const [receipt, setReceipt] = useState(() => {
    const orderId = new URLSearchParams(window.location.search).get('order')?.slice(0, 255);
    return orderId ? { orderId } : null;
  });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true, error: '' }));
    newApi.storeCatalog(controller.signal).then((data) => { if (!controller.signal.aborted) setState({ data, loading: false, error: '' }); }).catch((error) => { if (!controller.signal.aborted) setState((previous) => ({ ...previous, loading: false, error: error.message })); });
    return () => controller.abort();
  }, [revision]);

  const products = state.data?.products || [];
  const activeProduct = products.find((product) => String(product.id) === activeProductId) || products[0] || null;
  const paymentOptions = activeProduct?.payments || [];
  const activePayment = paymentOptions.find((payment) => payment.id === paymentId) || paymentOptions[0] || null;
  // The catalog quote is produced by the server and already uses raw quota
  // units. Never derive the displayed bonus from the editable client config.
  const activeBonusQuota = Number(activePayment?.bonus_quota) || 0;
  const deliveryModes = storeDeliveryModes(state.data);
  const deliveryKey = deliveryModes.join('|');
  const destination = topUpDestination(state.data);
  const external = destination && new URL(destination).origin === window.location.origin && new URL(destination).pathname.replace(/\/$/, '') === '/console/plans' ? '' : destination;

  useEffect(() => { setPaymentId(activeProduct?.payments?.[0]?.id || ''); setCheckoutError(''); }, [activeProduct?.id]);
  useEffect(() => { if (!deliveryModes.includes(delivery)) setDelivery(deliveryModes[0] || ''); }, [deliveryKey]);

  const closeReceipt = () => {
    setReceipt(null);
    if (new URLSearchParams(window.location.search).has('order')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('order');
      window.history.replaceState(window.history.state, '', url);
    }
  };

  const submitPayment = async () => {
    if (checkoutInFlight.current || !activeProduct || !activePayment || !deliveryModes.includes(delivery)) return;
    checkoutInFlight.current = true;
    setCheckoutBusy(true);
    setCheckoutError('');
    try {
      const result = await newApi.createStoreOrder(storeOrderPayload(activeProduct, activePayment.id, delivery));
      const name = activeProduct.name || t('{amount} 额度包', { amount: formatQuotaDisplay(activePayment.quota, status) });
      setReceipt({ ...storeCheckout(result), name, payment: activePayment, delivery, bonusQuota: activeBonusQuota });
    } catch (error) {
      setCheckoutError(error.message || t('创建订单失败，请重试'));
    } finally {
      checkoutInFlight.current = false;
      setCheckoutBusy(false);
    }
  };

  return <section className="purchase-store">
    <div className={'store-purchase-layout' + (!activeProduct ? ' no-selection' : '')}>
      <section className="store-package-panel">
        <header><h2><span className="store-step-number">01</span>{t('选择充值额度')}</h2><div className="store-toolbar-actions">{external && <a href={external} target="_blank" rel="noopener noreferrer" className="button outline small"><ExternalLink size={14} />{t('外部充值入口')}</a>}<button className="icon-button" disabled={state.loading || checkoutBusy} aria-label={t('刷新购买页面')} title={t('刷新购买页面')} onClick={() => { setRevision((value) => value + 1); }}><RefreshCw size={16} /></button></div></header>
        <p className="store-purchase-subtitle">{t('按需充值，不必购买固定套餐。')}</p>
        {state.error && <p className="form-error" role="alert">{t('商品暂时无法加载，请重试。')} <button className="button outline small" onClick={() => setRevision((value) => value + 1)}>{t('重试')}</button></p>}
        {state.loading && !state.data ? <div className="store-empty" role="status">{t('正在加载商品…')}</div> : products.length ? <div className="store-package-grid">{products.map((product) => {
          const packagePayment = product.payments?.[0];
          const selectedPackage = String(product.id) === String(activeProduct?.id);
          const bonusQuota = Number(packagePayment?.bonus_quota) || 0;
          return <button type="button" className={'store-package' + (selectedPackage ? ' selected' : '')} key={product.id} aria-pressed={selectedPackage} disabled={!packagePayment || state.loading || checkoutBusy} onClick={() => setActiveProductId(String(product.id))}>
            <div className="store-package-heading"><strong>{formatQuotaDisplay(packagePayment?.quota, status)}</strong>{bonusQuota > 0 && <span className="store-bonus-badge"><Gift size={13} aria-hidden="true" />{t('赠 {amount}', { amount: formatQuotaDisplay(bonusQuota, status) })}</span>}</div>{product.name && <span>{product.name}</span>}<small>{t('应付金额')} · <PaymentPrice payment={packagePayment} locale={locale} /></small>
          </button>;
        })}</div> : !state.error && <div className="store-empty"><CreditCard size={22} aria-hidden="true" /><strong>{t('暂未开放在线购买')}</strong></div>}

        {activeProduct && <fieldset className="store-method-fieldset" disabled={state.loading || checkoutBusy}>
          <legend><span className="store-step-number">02</span>{t('选择支付方式')}</legend>
          <p>{t('选择支付渠道后，确认对应的付款金额。')}</p>
          {paymentOptions.length ? <div className="store-payment-grid" role="radiogroup" aria-label={t('支付方式')}>
            {paymentOptions.map((method) => <label key={method.id} className={'store-payment-option' + (activePayment?.id === method.id ? ' selected' : '')}>
              <input type="radio" name="store-payment" value={method.id} checked={activePayment?.id === method.id} onChange={() => { setPaymentId(method.id); setCheckoutError(''); }} />
              <PaymentMethodIcon payment={method} />
              <span className="store-payment-copy"><strong>{paymentLabel(method, t)}</strong><small>{method.currency || method.id} · <PaymentPrice payment={method} locale={locale} /></small></span>
            </label>)}
          </div> : <p className="store-method-empty">{t('暂无可用支付方式')}</p>}
        </fieldset>}
      </section>

      {activeProduct && <aside className="store-checkout-panel">
        <h2><span className="store-step-number">03</span>{t('确认充值')}</h2>
        <div className="store-checkout-credit"><span>{t('预计到账额度')}</span><strong>{activePayment ? formatQuotaDisplay(activePayment.quota, status) : '—'}<small>{t('额度')}</small></strong><p>{t('用于 API 调用，不是模型 Token 数量。')}</p>{activeBonusQuota > 0 && <p className="store-bonus-note"><Gift size={14} aria-hidden="true" />{t('已含充值赠额 {amount}', { amount: formatQuotaDisplay(activeBonusQuota, status) })}</p>}</div>
        <dl>
          <div><dt>{t('充值金额')}</dt><dd><PaymentPrice payment={activePayment} locale={locale} /></dd></div>
          <div><dt>{t('支付方式')}</dt><dd className="store-summary-payment">{activePayment && <PaymentMethodIcon payment={activePayment} />}<span>{activePayment ? paymentLabel(activePayment, t) : '—'}</span></dd></div>
          <div><dt>{t('到账账户')}</dt><dd>{user.email || user.username}</dd></div>
        </dl>
        {deliveryModes.length > 1 ? <fieldset className="store-delivery-fieldset" disabled={checkoutBusy}><legend>{t('交付方式')}</legend><div className="store-delivery-options">{[['balance', '直接充值', WalletCards], ['redemption', '领取兑换码', Gift]].filter(([value]) => deliveryModes.includes(value)).map(([value, label, Icon]) => <label key={value} className={delivery === value ? 'selected' : ''}><input type="radio" name="store-delivery" value={value} checked={delivery === value} onChange={() => setDelivery(value)} /><Icon size={17} aria-hidden="true" /><span>{t(label)}</span></label>)}</div></fieldset> : delivery && <p className="store-delivery-summary"><span>{t('交付方式')}</span><strong>{t(delivery === 'redemption' ? '领取兑换码' : '直接充值')}</strong></p>}
        {activePayment?.estimated && <p className="store-checkout-note">{t('实际支付金额及优惠以网关收银台为准。')}</p>}
        {checkoutError && <p className="form-error" role="alert">{t(checkoutError)}</p>}
        <button className="button primary full store-pay-now" disabled={!activeProduct || !activePayment || state.loading || checkoutBusy || !deliveryModes.length} onClick={submitPayment}>{checkoutBusy ? t('正在创建订单…') : t('立即支付')}</button>
        <p className="store-checkout-footnote">{t('下一步将创建订单并打开支付页面或二维码；最终金额以支付结算页为准。')}</p>
      </aside>}
    </div>
    {receipt && <OrderReceipt key={receipt.orderId} tradeNo={receipt.orderId} checkout={receipt.url ? receipt : null} status={status} onClose={closeReceipt} onPaid={() => { onBalanceChange(); setRevision((value) => value + 1); }} onToast={onToast} />}
  </section>;
}
