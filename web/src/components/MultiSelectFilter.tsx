import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/i18n-context';
import { Button } from './ui';

export interface FilterOption {
  id: string;
  name: string;
  /** A muted hint after the name, such as "inactive". */
  note?: string;
}

/** From this many options on, the list gets a search field. */
export const SEARCH_FROM = 9;

/**
 * "<label>: all / n chosen": a drop-down with a checkbox per option, All and None at the top, and a search
 * field above a long list. Which option is checked, and what All and None do, is up to the caller.
 */
export function MultiSelectFilter({
  icon,
  label,
  summary,
  options,
  checked,
  onToggle,
  onAll,
  onNone,
}: {
  icon?: ReactNode;
  label: string;
  summary: string;
  options: FilterOption[];
  checked: (id: string) => boolean;
  onToggle: (id: string) => void;
  onAll: () => void;
  onNone: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const searchable = options.length >= SEARCH_FROM;
  const needle = search.trim().toLocaleLowerCase();
  const shown = searchable && needle ? options.filter((o) => o.name.toLocaleLowerCase().includes(needle)) : options;

  return (
    <div className="picker" ref={ref}>
      <Button
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
          setSearch('');
        }}
      >
        {icon && <>{icon} </>}
        {label}: {summary} ▾
      </Button>
      {open && (
        <div className="picker-panel" id={panelId} role="group" aria-label={label}>
          <div className="picker-quick">
            <Button variant="ghost" className="small" onClick={onAll}>
              {t('plan.filter.selectAll')}
            </Button>
            <Button variant="ghost" className="small" onClick={onNone}>
              {t('plan.filter.selectNone')}
            </Button>
          </div>
          {searchable && (
            <input
              type="search"
              className="picker-search"
              placeholder={t('filter.search')}
              aria-label={t('filter.searchIn', { label })}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          )}
          <ul className="plain picker-list">
            {shown.map((o) => (
              <li key={o.id}>
                <label>
                  <input type="checkbox" checked={checked(o.id)} onChange={() => onToggle(o.id)} />
                  {o.name}
                  {o.note && <span className="muted small-text">{o.note}</span>}
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="muted small-text">{t('filter.noMatch')}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
