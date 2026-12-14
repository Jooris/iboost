import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { ApiError } from '../api/client';
import type { ConfigRow } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link' | 'ghost';

/** primary: the one main action (lime); secondary: other actions; danger: removes or refuses; link: inline; ghost: quiet, in bars and lists. */
export function Button({ variant = 'secondary', busy, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean }) {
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
      <i className="badge-dot" aria-hidden="true" />
      {label(row.label)}
    </span>
  );
}

/** A fixed state that is not a configured status (active, inactive, waiting), in the shape of StatusBadge. */
export function Chip({ tone, children }: { tone: 'on' | 'off' | 'wait'; children: ReactNode }) {
  return (
    <span className={`badge badge-${tone}`}>
      <i className="badge-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

/** The chip beside the name of something that is switched off. */
export function Inactive() {
  const { t } = useI18n();
  return <Chip tone="off">{t('common.inactive')}</Chip>;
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

/** A framed panel, with an optional header: title, subtitle and actions on the right. */
export function Card({ title, subtitle, actions, className, children, ...props }: Omit<HTMLAttributes<HTMLElement>, 'title'> & { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  const hasHeader = title != null || subtitle != null || actions != null;
  return (
    <section {...props} className={className ? `card ${className}` : 'card'}>
      {hasHeader && (
        <header className="card-header">
          <div>
            {title != null && <h2 className="card-title">{title}</h2>}
            {subtitle != null && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions != null && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 * A key figure: a number with its label and an optional hint and icon.
 * With onClick it is a button (a filter, say); active marks the chosen one, attention one that needs action.
 * title explains the figure on hover, without making the tile taller.
 */
export function Tile({ label, value, hint, title, icon, active, attention, onClick }: { label: ReactNode; value: ReactNode; hint?: ReactNode; title?: string; icon?: ReactNode; active?: boolean; attention?: boolean; onClick?: () => void }) {
  const className = ['tile', active && 'active', attention && 'attention'].filter(Boolean).join(' ');
  const content = (
    <>
      {icon != null && (
        <span className="tile-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="tile-body">
        <span className="tile-value">{value}</span>
        <span className="tile-label">{label}</span>
        {hint != null && <span className="tile-hint">{hint}</span>}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className={className} title={title} onClick={onClick} aria-pressed={active ?? false}>
      {content}
      <span className="tile-chevron" aria-hidden="true">›</span>
    </button>
  ) : (
    <div className={className} title={title}>{content}</div>
  );
}
