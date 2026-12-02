// Small shared components: buttons, badges, field status, menus, toasts, segmented control.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

export function Button({ variant = '', size = '', icon, children, className = '', ...rest }) {
  return (
    <button type="button" className={`btn ${variant} ${size} ${className}`} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export const Spinner = () => <span className="spinner" aria-hidden="true" />;

export function Badge({ tone = '', icon, children, title }) {
  return <span className={`badge ${tone}`} title={title}>{icon ? <Icon name={icon} /> : null}{children}</span>;
}

/** How each field status looks everywhere in the app. */
export const STATUS = {
  auto: { label: 'Auto-accepted', short: 'Auto', tone: 'ok', icon: 'checkCircle', cls: 'ok-ic', hint: 'Quote found word for word in the cited section, high confidence' },
  approved: { label: 'Approved', short: 'Approved', tone: 'ok', icon: 'shield', cls: 'ok-ic', hint: 'Approved by you' },
  edited: { label: 'Edited', short: 'Edited', tone: 'info', icon: 'edit', cls: 'info-ic', hint: 'Value changed by you' },
  review: { label: 'Needs review', short: 'Review', tone: 'warn', icon: 'review', cls: 'warn-ic', hint: 'A person should check this value' },
  absent: { label: 'Confirm absent', short: 'Absent?', tone: 'warn', icon: 'minusCircle', cls: 'warn-ic', hint: 'The model found no such term; absence can’t be proven with a quote' },
  rejected: { label: 'Rejected', short: 'Rejected', tone: 'bad', icon: 'xCircle', cls: 'bad-ic', hint: 'Marked wrong by you' },
  failed: { label: 'Failed', short: 'Failed', tone: 'bad', icon: 'alert', cls: 'bad-ic', hint: 'The model call for this group failed' },
  pending: { label: 'Pending', short: '…', tone: '', icon: 'clock', cls: 'mute-ic', hint: 'Not extracted yet' },
};

export function StatusIcon({ status }) {
  const s = STATUS[status] || STATUS.pending;
  return <span className={s.cls} title={s.label}><Icon name={s.icon} /></span>;
}
export function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.pending;
  return <Badge tone={s.tone} icon={s.icon} title={s.hint}>{s.label}</Badge>;
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}{o.n != null ? <span className="n">{o.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Menu({ button, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      {button({ open, toggle: () => setOpen((v) => !v) })}
      {open ? <div className="menu" role="menu" onClick={() => setOpen(false)}>{children}</div> : null}
    </div>
  );
}

export function Empty({ icon = 'file', title, children, action }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <b>{title}</b>
      {children ? <div>{children}</div> : null}
      {action || null}
    </div>
  );
}

// ---------- toasts ----------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, icon = 'check') => {
    const id = Math.random();
    setItems((xs) => [...xs, { id, text, icon }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => <div className="toast" key={t.id}><Icon name={t.icon} />{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Set the browser tab title for a view. */
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · Tearsheet Agent` : 'Tearsheet Agent';
  }, [title]);
}
