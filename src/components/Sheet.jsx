import { useEffect } from 'react';

export default function Sheet({ open, title, onClose, onMinimize, children, footer, centered = false, tall = false }) {
  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className={`sheet-backdrop${centered ? ' centered' : ''}`} onClick={onMinimize ?? onClose} role="presentation">
      <div className={`sheet${centered ? ' centered' : ''}${tall ? ' tall' : ''}`} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        {centered ? null : <div className="sheet-grip" />}
        <header className="sheet-head">
          <h2>{title}</h2>
          {onMinimize ? (
            <button type="button" className="icon-btn sheet-min" onClick={onMinimize} aria-label="Minimize">—</button>
          ) : null}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer ? <footer className="sheet-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}
