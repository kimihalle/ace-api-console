import { Copy, Check } from './icons.jsx';
import './copy-icon-button.css';

// Button state is controlled by the caller; never pass the value being copied
// here (it may be a secret). The tooltip and accessible name describe the action.
export function CopyGlyph({ copied = false, size = 15 }) {
  const Icon = copied ? Check : Copy;
  return <Icon size={size} aria-hidden="true" />;
}

export default function CopyIconButton({ label, title = label, copied = false, className = '', children, ...props }) {
  return <button {...props} type="button" aria-label={label} title={title}
    className={['copy-icon-button', children && 'copy-icon-button--labeled', className].filter(Boolean).join(' ')}>
    <CopyGlyph copied={copied} />{children}
  </button>;
}
