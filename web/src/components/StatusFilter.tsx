import { useState } from 'react';
import type { ConfigRow } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { groupByPhase, matchingPreset, PRESETS, presetIds, type Preset } from './job-status-filter';
import { Button } from './ui';

/**
 * The job statuses as on/off chips, grouped per phase, with quick choices for the usual lists.
 * Nothing chosen means every status. On a phone the chips fold into a "Filter (n)" panel.
 */
export function StatusFilter({ statuses, selected, onChange }: { statuses: ConfigRow[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const { t, label } = useI18n();
  const [open, setOpen] = useState(false);
  const chosen = new Set(selected);
  const current = matchingPreset(statuses, selected);
  const summary = selected.length === 0 ? t('jobs.filter.all') : selected.length === 1 ? t('jobs.filter.one') : t('jobs.filter.many', { n: selected.length });

  const toggle = (id: string) => onChange(chosen.has(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const togglePhase = (ids: string[]) => {
    const allOn = ids.every((id) => chosen.has(id));
    onChange(allOn ? selected.filter((s) => !ids.includes(s)) : [...selected, ...ids.filter((id) => !chosen.has(id))]);
  };

  return (
    <div className="status-filter">
      <Button className="status-filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('jobs.filter.toggle', { n: selected.length })}
      </Button>
      <div className={`status-filter-panel ${open ? 'open' : ''}`}>
        <div className="status-filter-head">
          <div className="segmented" role="group" aria-label={t('jobs.filter.quick')}>
            {(Object.keys(PRESETS) as Preset[]).map((p) => (
              <button key={p} type="button" aria-pressed={current === p} className={current === p ? 'active' : ''} onClick={() => onChange(presetIds(statuses, p))}>
                {t(`jobs.filter.${p}` as MessageKey)}
              </button>
            ))}
          </div>
          <span className="status-filter-summary" aria-live="polite">
            {summary}
          </span>
          <Button variant="ghost" onClick={() => onChange([])} disabled={selected.length === 0}>
            {t('jobs.filter.clear')}
          </Button>
        </div>
        <div className="status-filter-groups" role="group" aria-label={t('jobs.filter.statuses')}>
          {groupByPhase(statuses).map((g) => {
            const ids = g.statuses.map((s) => s.id);
            const on = ids.filter((id) => chosen.has(id)).length;
            const phase = t(`phase.job.${g.phase}` as MessageKey);
            return (
              <div key={g.phase} className="status-filter-group">
                <button
                  type="button"
                  className="status-filter-phase"
                  aria-pressed={on === ids.length ? true : on > 0 ? 'mixed' : false}
                  title={t('jobs.filter.phaseHint', { phase })}
                  onClick={() => togglePhase(ids)}
                >
                  {phase}
                </button>
                {g.statuses.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="badge status-chip"
                    aria-pressed={chosen.has(s.id)}
                    style={s.color ? { ['--badge' as string]: s.color } : undefined}
                    onClick={() => toggle(s.id)}
                  >
                    <i className="badge-dot" aria-hidden="true" />
                    {label(s.label)}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
