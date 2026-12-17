import type { CSSProperties, DragEvent, MouseEvent } from 'react';
import { useConfig } from '../api/config';
import type { DayPlan, PlanStop } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { JobLink } from './DetailLink';
import { effectClass, effectLabel, effectsOf, multiStripe, stopEffect } from './effects';
import { navigationUrl } from './map';
import { loadLine, minuteOfDay, stopLocked, timeWindow } from './plan';
import { RestrictionNote } from './PlanningRestriction';
import { StatusBadge } from './ui';

/** Drives shorter than this are not drawn: they would be a sliver. */
const MIN_DRIVE_MINUTES = 3;

type Props = {
  plan: DayPlan;
  /** The minutes since midnight at the top and bottom; by default the hours the plan covers. */
  start?: number;
  end?: number;
  /** Pixels per minute. */
  scale?: number;
  /** Stack the blocks one under the other (on a tablet), instead of placing them on the clock. */
  flow?: boolean;
  showNavigation?: boolean;
  /** Makes the visits clickable: a click (or Enter) reports the stop. */
  onSelect?: (stop: PlanStop) => void;
  /** The stop to show as selected. */
  selectedId?: string | null;
  /** Makes the visits draggable (in the planner); a visit whose work has started is shown locked instead. */
  onDragStart?: (stop: PlanStop) => void;
  onDragEnd?: () => void;
  /** The stop being dragged, shown faded. */
  draggingId?: string | null;
};

/**
 * A day plan as a timeline: leaving home, the drives between stops, the warehouse stop with what to load,
 * the visits with their jobs, and back home. Each block sits at its planned time and is as tall as it lasts.
 */
export function PlanStops({ plan, start, end, scale = 1.3, flow, showNavigation, onSelect, selectedId, onDragStart, onDragEnd, draggingId }: Props) {
  const { t, label, time } = useI18n();
  const config = useConfig();
  const span = timeWindow([plan]);
  const top = start ?? span.start;
  const bottom = end ?? span.end;
  const draft = plan.status === 'DRAFT';

  const place = (from: number, to: number, min: number): CSSProperties =>
    ({ top: (from - top) * scale, ['--h' as string]: `${Math.max((to - from) * scale, min)}px` }) as CSSProperties;


  return (
    <ol className={`tl-col${flow ? ' tl-flow' : ''}${draft ? ' tl-draft' : ''}`} style={flow ? undefined : { height: (bottom - top) * scale + 12 }}>
      {plan.stops.map((stop) => {
        const arrival = minuteOfDay(stop.plannedArrival);
        const departure = minuteOfDay(stop.plannedDeparture);
        const driveMin = Math.round(stop.driveSecondsFromPrevious / 60);
        const where = stop.project?.location ?? stop.warehouse?.location;
        const drive =
          driveMin >= MIN_DRIVE_MINUTES ? (
            <li key={`${stop.id}-drive`} className="tl-item tl-drive" style={place(arrival - driveMin, arrival, 14)}>
              🚐 {t('plan.drive', { min: driveMin, km: (stop.distanceMetersFromPrevious / 1000).toFixed(1) })}
            </li>
          ) : null;

        if (stop.type === 'START' || stop.type === 'END') {
          const at = stop.type === 'START' ? departure : arrival;
          return [
            drive,
            <li key={stop.id} className="tl-item tl-mark" style={place(at, at, 0)}>
              <span>{time(stop.type === 'START' ? stop.plannedDeparture : stop.plannedArrival)}</span> 🏠 {stop.type === 'START' ? t('plan.start') : t('plan.end')}
            </li>,
          ];
        }

        const navigate = showNavigation && where && (
          <a href={navigationUrl(where)} target="_blank" rel="noreferrer" className="btn btn-secondary small">
            {t('jobs.navigate')}
          </a>
        );
        const when = (
          <span className="tl-when">
            {time(stop.plannedArrival)} – {time(stop.plannedDeparture)}
          </span>
        );

        if (stop.type === 'BREAK') {
          return [
            <li key={stop.id} className="tl-item tl-blk tl-break" style={place(arrival, departure, 18)}>
              {when} ☕ {t('plan.break')}
            </li>,
          ];
        }

        if (stop.type === 'WAREHOUSE') {
          const loads = stop.loads.map((l) => loadLine(t, l));
          return [
            drive,
            <li key={stop.id} className="tl-item tl-blk tl-depot" style={place(arrival, departure, 30)} tabIndex={0} title={loads.join('\n')}>
              {when}
              <strong>
                🏭 {t('plan.warehouse')}: {stop.warehouse?.name}
              </strong>
              <ul className="loads">
                {stop.loads.map((l, i) => (
                  <li key={l.itemId} className={l.quantity < 0 ? 'unload' : 'load'}>
                    {loads[i]}
                  </li>
                ))}
              </ul>
              {navigate}
            </li>,
          ];
        }

        // A click on a link inside the block follows the link; anywhere else it selects the visit.
        // The address is the button (for the keyboard and screen readers).
        const select = onSelect && {
          onClick: (e: MouseEvent<HTMLLIElement>) => {
            if (!(e.target as HTMLElement).closest('a, button')) onSelect(stop);
          },
        };
        const address = stop.project ? formatAddress(stop.project) : '';
        const locked = !!onDragStart && stopLocked(plan, stop);
        // The colour says what the work does; the tooltip names the kinds, so a mixed stop says which.
        const effects = effectsOf(stop.jobs.map((j) => config.row('job-types', j.typeId)?.effect));
        const effect = stopEffect(effects);
        const kinds = effects.length > 0 && t('plan.stop.kinds', { list: effects.map((e) => t(effectLabel(stopEffect([e])))).join(', ') });
        const dragHint = onDragStart && (locked ? t(plan.status === 'DONE' ? 'plan.edit.lockedDone' : 'plan.edit.lockedStarted') : t('plan.edit.dragStop'));
        const style = place(arrival, departure, 34);
        if (effect === 'MULTI') (style as Record<string, string>)['--eff-stripe'] = multiStripe(effects);
        const drag = onDragStart && {
          draggable: !locked,
          ...(!locked && {
            onDragStart: (e: DragEvent<HTMLLIElement>) => {
              e.dataTransfer?.setData('text/plain', stop.id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              onDragStart(stop);
            },
            onDragEnd: () => onDragEnd?.(),
          }),
        };
        return [
          drive,
          <li
            key={stop.id}
            className={`tl-item tl-blk ${effectClass(effect)}${onSelect ? ' tl-selectable' : ''}${selectedId === stop.id ? ' selected' : ''}${locked ? ' tl-locked' : ''}${draggingId === stop.id ? ' dragging' : ''}`}
            style={style}
            tabIndex={0}
            title={[kinds, dragHint].filter(Boolean).join('\n') || undefined}
            {...select}
            {...drag}
          >
            {locked && (
              <span className="tl-lock" role="img" aria-label={t('plan.edit.locked')}>
                🔒
              </span>
            )}
            {when}
            {stop.project && (
              <>
                {onSelect ? (
                  <button type="button" className="tl-open" aria-pressed={selectedId === stop.id} title={t('plan.stop.open', { address })} onClick={() => onSelect(stop)}>
                    {address}
                  </button>
                ) : (
                  <strong>{address}</strong>
                )}
                {stop.project.immoCompany && <span className="tl-sub">{stop.project.immoCompany}</span>}
              </>
            )}
            <ul className="plain tl-jobs">
              {stop.jobs.map((j) => (
                <li key={j.id}>
                  <JobLink id={j.id}>{label(config.row('job-types', j.typeId)?.label)}</JobLink> <span className="tl-sub">{t('jobs.minutes', { n: j.estimatedMinutes })}</span>
                  {j.phase !== 'PLANNED' && j.phase !== 'REQUESTED' && (
                    <>
                      {' '}
                      <StatusBadge row={config.row('job-statuses', j.statusId)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
            <RestrictionNote rules={stop.project?.planningRestriction} />
            {stop.project?.accessNotes && <p className="tl-sub prewrap">{stop.project.accessNotes}</p>}
            {navigate}
          </li>,
        ];
      })}
    </ol>
  );
}
