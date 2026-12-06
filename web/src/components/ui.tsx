import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ApiError } from '../api/client';
import type { ConfigRow } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

export function Button({ variant = 'secondary', busy, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'link'; busy?: boolean }) {
  return (
    <button type="button" {...props} className={`btn btn-${variant} ${props.className ?? ''}`} disabled={props.disabled || busy} aria-busy={busy || undefined}>
      {children}
    </button>
  );
}

/** A labelled form control. The hint sits outside the label, so screen readers don't read it as the name. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label className="field">
        <span className="field-label">{label}</span>
        {children}
      </label>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Shows what went wrong; API validation messages as a list. */
export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (!error) return null;
  const lines =
    error instanceof ApiError
      ? error.status === 403
        ? [t('error.forbidden')]
        : error.status === 413
          ? [t('error.tooLarge')]
          : error.status === 415
            ? [t('error.fileType')]
            : error.messages.length
              ? error.messages
              : [t('error.generic')]
      : [t('error.network')];
  return (
    <div className="alert alert-error" role="alert">
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

export function Loading() {
  const { t } = useI18n();
  return <div className="loading" aria-live="polite">{t('common.loading')}</div>;
}

/** A configured status or state, in its configured colour. */
export function StatusBadge({ row }: { row: ConfigRow | undefined }) {
  const { label } = useI18n();
  if (!row) return null;
  return (
    <span className="badge" style={row.color ? { ['--badge' as string]: row.color } : undefined}>
      {label(row.label)}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** A modal dialog using the native <dialog> element. */
export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <header className="dialog-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="×">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
