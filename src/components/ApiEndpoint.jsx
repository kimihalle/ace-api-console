import { t } from '../lib/i18n.js';
import { useEffect, useState } from 'react';
import CopyIconButton from './CopyIconButton.jsx';
import { apiBaseLabel } from '../lib/newapi.js';
import './ApiEndpoint.css';

export default function ApiEndpoint({ onToast }) {
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const [protocol, setProtocol] = useState('openai');
  const base = apiBaseLabel().replace(/\/+$/, '');
  const address = `${base}${protocol === 'gemini' ? '/v1beta' : '/v1'}`;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyAddress = async () => {
    setCopying(true);
    setCopied(false);
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(address);
      setCopied(true);
      onToast?.(t("API 接入地址已复制"));
    } catch {
      onToast?.(t("复制失败，请手动复制接入地址"));
    } finally {
      setCopying(false);
    }
  };

  return <div className="api-endpoint" role="group" aria-label={t("本站 API 接入地址")}>
    <div className="api-protocols" role="group" aria-label={t('接入协议')}>{[['openai', 'OpenAI'], ['claude', 'Claude'], ['gemini', 'Gemini']].map(([value, label]) => <button type="button" key={value} aria-pressed={protocol === value} className={protocol === value ? 'selected' : ''} onClick={() => { setProtocol(value); setCopied(false); }}>{label}</button>)}</div>
    <span className="api-endpoint-label">{t("API 接入地址")}</span>
    <div className="api-endpoint-value">
      <code className="api-endpoint-address" title={address}>{address}</code>
      <CopyIconButton className="api-endpoint-copy" label={t("复制 API 接入地址")} disabled={copying} onClick={copyAddress} copied={copied}>
        <span aria-live="polite">{copied ? t("已复制") : t("复制")}</span>
      </CopyIconButton>
    </div>
  </div>;
}
