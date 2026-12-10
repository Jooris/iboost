import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n/i18n-context';
import type { InstallerRow } from './installers';
import { Button } from './ui';

/** "Installers: all / n chosen": a drop-down with a checkbox per installer, and All and None. */
export function InstallerFilter({ rows, hidden, onChange }: { rows: InstallerRow[]; hidden: Set<string>; onChange: (hidden: Set<string>) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const chosen = rows.filter((r) => !hidden.has(r.id)).length;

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

  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  // Keep the hidden ones that are not in view (an installer with plans in another week only).
  const showAll = () => onChange(new Set([...hidden].filter((id) => !rows.some((r) => r.id === id))));
  const hideAll = () => onChange(new Set([...hidden, ...rows.map((r) => r.id)]));

  return (
    <div className="picker" ref={ref}>
      <Button aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        👷 {t('plan.filter.label')}: {chosen === rows.length ? t('plan.filter.all') : t('plan.filter.some', { n: chosen })} ▾
      </Button>
      {open && (
        <div className="picker-panel" id={panelId} role="group" aria-label={t('plan.filter.label')}>
          <div className="picker-quick">
            <Button variant="ghost" className="small" onClick={showAll}>
              {t('plan.filter.selectAll')}
            </Button>
            <Button variant="ghost" className="small" onClick={hideAll}>
              {t('plan.filter.selectNone')}
            </Button>
          </div>
          <ul className="plain picker-list">
            {rows.map((r) => (
              <li key={r.id}>
                <label>
                  <input type="checkbox" checked={!hidden.has(r.id)} onChange={() => toggle(r.id)} />
                  {r.name}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
