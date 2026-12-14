import { useState } from 'react';
import { useI18n } from '../i18n/i18n-context';
import { EFFECTS, effectClass, effectLabel, type StopEffect } from './effects';

const LEGEND_OPEN_KEY = 'planner.legendOpen';

function readOpen(): boolean {
  try {
    return localStorage.getItem(LEGEND_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * What the colours and borders of the planner mean. The swatches carry the same classes as the timeline
 * (tl-blk, eff-…, tl-depot, tl-break, tl-draft) and the week (week-plan), so the legend always matches.
 * Open or closed is kept in localStorage.
 */
export function PlanLegend({ week }: { week: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      if (next) localStorage.setItem(LEGEND_OPEN_KEY, '1');
      else localStorage.removeItem(LEGEND_OPEN_KEY);
    } catch {
      // Private mode: the choice lasts as long as the page.
    }
  };
  const effects: StopEffect[] = [...EFFECTS, 'MULTI', 'OTHER'];

  return (
    <div className="plan-legend">
      <button type="button" className="legend-toggle" aria-expanded={open} aria-controls="plan-legend-items" onClick={toggle}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span> {t('plan.legend')}
      </button>
      {open && (
        <ul id="plan-legend-items" className="plain legend-items" aria-label={t('plan.legend')}>
          {!week && (
            <>
              {effects.map((e) => (
                <li key={e} data-legend={e}>
                  <span className={`legend-swatch tl-blk ${effectClass(e)}`} aria-hidden="true" />
                  {t(effectLabel(e))}
                </li>
              ))}
              <li data-legend="depot">
                <span className="legend-swatch tl-blk tl-depot" aria-hidden="true" />
                {t('plan.legend.depot')}
              </li>
              <li data-legend="break">
                <span className="legend-swatch tl-blk tl-break" aria-hidden="true" />
                {t('plan.break')}
              </li>
              <li data-legend="draft">
                <span className="tl-draft" aria-hidden="true">
                  <span className="legend-swatch tl-blk eff-other" />
                </span>
                {t('plan.legend.draft')}
              </li>
              <li data-legend="published">
                <span className="legend-swatch tl-blk eff-other" aria-hidden="true" />
                {t('plan.legend.published')}
              </li>
            </>
          )}
          {week && (
            <>
              <li data-legend="draft">
                <span className="legend-swatch week-plan draft" aria-hidden="true" />
                {t('plan.legend.draft')}
              </li>
              <li data-legend="published">
                <span className="legend-swatch week-plan" aria-hidden="true" />
                {t('plan.legend.published')}
              </li>
            </>
          )}
          <li data-legend="locked">
            <span className="legend-lock" aria-hidden="true">
              🔒
            </span>
            {t('plan.legend.locked')}
          </li>
        </ul>
      )}
    </div>
  );
}
