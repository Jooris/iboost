import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api } from '../api/client';
import type { DayPlan } from '../api/types';
import { addDays, addMonths, isoWeek, mondayOf, monthWeeks, today } from '../dates';
import { useI18n } from '../i18n/i18n-context';

/** The first day of the month the date is in. */
const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

type Mark = 'published' | 'draft';

/** Per day of the month: a published plan (or one under way or done) wins over a draft. One call: a month is at most 31 days. */
function useMonthMarks(month: string, enabled: boolean) {
  const from = month;
  const to = addDays(addMonths(month, 1), -1);
  const plans = useQuery({ queryKey: ['day-plans', from, to], queryFn: () => api.get<DayPlan[]>('/day-plans', { from, to }), enabled });
  const marks = new Map<string, Mark>();
  for (const p of plans.data ?? []) {
    if (p.status === 'DRAFT') {
      if (!marks.has(p.date)) marks.set(p.date, 'draft');
    } else marks.set(p.date, 'published');
  }
  return marks;
}

/**
 * A button that opens a month calendar under it (a sheet at the bottom on a phone).
 * In the day mode a click on a day picks that day; in the week mode a day or a week number picks its week.
 * Arrows move a day or a week, PageUp and PageDown a month, Enter picks, Esc closes.
 */
export function DatePicker({
  value,
  mode = 'day',
  onPick,
  showPlans = false,
  className,
  children,
}: {
  value: string;
  mode?: 'day' | 'week';
  onPick: (date: string) => void;
  /** A dot under the days with a day plan: full when published, open for a draft. */
  showPlans?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t, date } = useI18n();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(value);
  const [month, setMonth] = useState(monthOf(value));
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const titleId = useId();
  const week = mode === 'week';
  const now = today();
  const marks = useMonthMarks(month, open && showPlans);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const toggle = () => {
    if (open) return close(false);
    setFocused(value);
    setMonth(monthOf(value));
    setOpen(true);
  };
  const pick = (d: string) => {
    onPick(week ? mondayOf(d) : d);
    close();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  // The focused day has the focus: on opening, and after each move with the keyboard or the month buttons.
  useEffect(() => {
    if (!open) return;
    grid.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }, [open, focused, month]);

  /** Moves the focus to a day, and the calendar to its month. */
  const focusDay = (d: string) => {
    setFocused(d);
    setMonth(monthOf(d));
  };
  const changeMonth = (n: number) => {
    const next = addMonths(month, n);
    setMonth(next);
    setFocused(addMonths(focused, n));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, () => string> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      PageUp: () => addMonths(focused, -1),
      PageDown: () => addMonths(focused, 1),
      Home: () => mondayOf(focused),
      End: () => addDays(mondayOf(focused), 6),
    };
    if (steps[e.key]) {
      e.preventDefault();
      focusDay(steps[e.key]());
    } else if (e.key === 'Enter' || e.key === ' ') {
      const d = (e.target as HTMLElement).dataset.date;
      if (d) {
        e.preventDefault();
        pick(d);
      }
    }
  };

  const weeks = monthWeeks(month);
  const isSelected = (d: string) => (week ? mondayOf(d) === mondayOf(value) : d === value);
  const markLabel = { published: t('datePicker.published'), draft: t('datePicker.draft') };

  return (
    <div className="datepicker" ref={ref}>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={toggle}
      >
        {children}
      </button>
      {open && (
        <>
          <div className="datepicker-backdrop" onClick={() => close()} />
          <div className="datepicker-panel" id={dialogId} role="dialog" aria-modal="false" aria-labelledby={titleId}>
            <div className="datepicker-head">
              <button type="button" className="btn btn-ghost" onClick={() => changeMonth(-1)} aria-label={t('datePicker.previousMonth')}>
                ‹
              </button>
              <h2 className="datepicker-title" id={titleId} aria-live="polite">
                {date(month, { month: 'long', year: 'numeric' })}
              </h2>
              <button type="button" className="btn btn-ghost" onClick={() => changeMonth(1)} aria-label={t('datePicker.nextMonth')}>
                ›
              </button>
            </div>
            <div
              className={`datepicker-grid${week ? ' week-mode' : ''}`}
              role="grid"
              aria-labelledby={titleId}
              ref={grid}
              onKeyDown={onKeyDown}
            >
              <div role="row" className="datepicker-row">
                <span role="columnheader" className="datepicker-wk" title={t('datePicker.weekColumn')}>
                  {t('datePicker.weekShort')}
                </span>
                {weeks[0].map((d) => (
                  <span key={d} role="columnheader" className="datepicker-dow" aria-label={date(d, { weekday: 'long' })}>
                    {date(d, { weekday: 'short' })}
                  </span>
                ))}
              </div>
              {weeks.map((days) => {
                const n = isoWeek(days[0]);
                const chosenWeek = week && isSelected(days[0]);
                return (
                  <div role="row" key={days[0]} className={`datepicker-row${chosenWeek ? ' chosen-week' : ''}`}>
                    {week ? (
                      <span role="rowheader" className="datepicker-wk">
                        <button type="button" tabIndex={-1} aria-label={t('datePicker.week', { n })} onClick={() => pick(days[0])}>
                          {n}
                        </button>
                      </span>
                    ) : (
                      <span role="rowheader" className="datepicker-wk" aria-label={t('datePicker.week', { n })}>
                        {n}
                      </span>
                    )}
                    {days.map((d) => {
                      const mark = marks.get(d);
                      const label = date(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
                      return (
                        <button
                          key={d}
                          type="button"
                          role="gridcell"
                          data-date={d}
                          tabIndex={d === focused ? 0 : -1}
                          aria-selected={isSelected(d)}
                          aria-current={d === now ? 'date' : undefined}
                          aria-label={mark ? `${label}, ${markLabel[mark]}` : label}
                          className={['datepicker-day', d.slice(0, 7) !== month.slice(0, 7) && 'outside', d === now && 'today', isSelected(d) && 'selected']
                            .filter(Boolean)
                            .join(' ')}
                          onClick={() => pick(d)}
                          onFocus={() => setFocused(d)}
                        >
                          {Number(d.slice(8))}
                          {mark && <span className={`datepicker-dot ${mark}`} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="datepicker-foot">
              <button type="button" className="btn btn-secondary small" onClick={() => pick(now)}>
                {t('datePicker.today')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
