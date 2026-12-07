import { t } from '../lib/i18n.js';
import './console-badges.css';

// A multiplier is the same kind of value everywhere: keep its brand tone
// consistent instead of coloring it differently based on its numeric value.
export default function GroupRatioBadge({ value, className = '', fallback = null }) {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return fallback;
  const ratio = Number(value);
  return <span className={`console-badge group-ratio-badge ${className}`.trim()} data-tone="violet"
    aria-label={t('倍率 {value}', { value: ratio })}>×{ratio}</span>;
}
