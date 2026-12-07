import { useRef } from 'react';
import './workspace-tabs.css';

// Panel owners use the same id prefix and tab order for their ARIA connections.
export default function WorkspaceTabs({ id, label, items, value, onChange, className = '' }) {
  const buttons = useRef([]);
  function navigate(event, index) {
    let next;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % items.length; break;
      case 'ArrowLeft': next = (index + items.length - 1) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons.current[next]?.focus();
    onChange(items[next].value);
  }
  return <div className={`workspace-tabs ${className}`} role="tablist" aria-label={label}>
    {items.map(({ value: key, label: text, icon: Icon }, i) => <button key={JSON.stringify(key)} ref={(node) => { buttons.current[i] = node; }}
      id={`${id}-tab-${i}`} aria-controls={`${id}-panel-${i}`} type="button" role="tab" aria-selected={value === key} tabIndex={value === key ? 0 : -1}
      onClick={() => onChange(key)} onKeyDown={(event) => navigate(event, i)}>
      {Icon && <Icon size={16} aria-hidden="true" />}{text}
    </button>)}
  </div>;
}
