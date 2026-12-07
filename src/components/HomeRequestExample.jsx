import { useState } from 'react';
import { CopyGlyph } from './CopyIconButton.jsx';
import { t } from '../lib/i18n.js';
import { copyText } from '../lib/clipboard.js';

export default function HomeRequestExample() {
  const [copied, setCopied] = useState(false);
  const request = [
    'curl "$API_BASE/v1/chat/completions" \\',
    '  -H "Authorization: Bearer $API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    "  -d '{",
    '    "model": "MODEL_ID",',
    '    "messages": [',
    '      {"role":"user","content":"Hello"}',
    '    ]',
    "  }'",
  ].join('\n');

  const copy = async () => {
    try {
      await copyText(request);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };

  return <div className="relay-code-card">
    <div className="relay-code-head"><span><i />{t('兼容 API')}</span><b>POST</b><button type="button" onClick={copy} aria-live="polite" aria-label={t(copied ? '已复制' : '复制代码')}><CopyGlyph size={15} copied={copied} />{t(copied ? '已复制' : '复制代码')}</button></div>
    <pre><code>{request}</code></pre>
    <div className="relay-code-foot"><span><i />{t('兼容 Chat Completions')}</span><span>JSON</span></div>
  </div>;
}
