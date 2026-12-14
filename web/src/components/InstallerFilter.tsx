import { useI18n } from '../i18n/i18n-context';
import type { InstallerRow } from './installers';
import { MultiSelectFilter } from './MultiSelectFilter';

/** "Installers: all / n chosen": the installers the planner shows, kept as the set left out. */
export function InstallerFilter({ rows, hidden, onChange }: { rows: InstallerRow[]; hidden: Set<string>; onChange: (hidden: Set<string>) => void }) {
  const { t } = useI18n();
  const chosen = rows.filter((r) => !hidden.has(r.id)).length;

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
    <MultiSelectFilter
      icon="👷"
      label={t('plan.filter.label')}
      summary={chosen === rows.length ? t('plan.filter.all') : t('plan.filter.some', { n: chosen })}
      options={rows}
      checked={(id) => !hidden.has(id)}
      onToggle={toggle}
      onAll={showAll}
      onNone={hideAll}
    />
  );
}
