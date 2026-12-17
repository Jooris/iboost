import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import type { PlanningRestrictionRule } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';
import { ALL_DAYS, WORKING_DAYS, partOf, restrictionValid, useDescribeRestriction, withPart, type DayPart } from './planning-restriction';
import { Button, Dialog, ErrorMessage } from './ui';

const PARTS: DayPart[] = ['DAY', 'MORNING', 'AFTERNOON', 'HOURS'];

/**
 * Edits a planning restriction: no rules = any time. Each rule is a set of days with a part of
 * the day (whole day, morning, afternoon) or specific hours; more rules for more specific cases.
 */
export function RestrictionEditor({ value, onChange }: { value: PlanningRestrictionRule[]; onChange: (rules: PlanningRestrictionRule[]) => void }) {
  const { t } = useI18n();
  const setRule = (i: number, rule: PlanningRestrictionRule) => onChange(value.map((r, j) => (j === i ? rule : r)));
  const toggleDay = (i: number, day: number, on: boolean) => {
    const days = on ? [...value[i].weekdays, day].sort((a, b) => a - b) : value[i].weekdays.filter((d) => d !== day);
    setRule(i, { ...value[i], weekdays: days });
  };

  if (value.length === 0) {
    return (
      <div className="stack">
        <p className="muted">{t('restriction.any')}</p>
        <div>
          <Button onClick={() => onChange([{ weekdays: WORKING_DAYS, from: null, to: null }])}>{t('restriction.add')}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="stack restriction-editor">
      {value.map((rule, i) => {
        const part = partOf(rule);
        return (
          <fieldset key={i} className="checkbox-group restriction-rule">
            <legend className="field-label">{value.length > 1 ? t('restriction.ruleN', { n: i + 1 }) : t('restriction.days')}</legend>
            <div className="checkbox-options">
              {ALL_DAYS.map((d) => (
                <label key={d}>
                  <input type="checkbox" checked={rule.weekdays.includes(d)} onChange={(e) => toggleDay(i, d, e.target.checked)} />
                  <span>{t(`weekday.${d}` as MessageKey)}</span>
                </label>
              ))}
            </div>
            {rule.weekdays.length === 0 && <p className="field-hint">{t('restriction.noDays')}</p>}
            <label className="field">
              <span className="field-label">{t('restriction.when')}</span>
              <select value={part} onChange={(e) => setRule(i, withPart(rule, e.target.value as DayPart))}>
                {PARTS.map((p) => (
                  <option key={p} value={p}>
                    {t(`restriction.part.${p}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            {part === 'HOURS' && (
              <div className="row">
                <input type="time" value={rule.from ?? ''} onChange={(e) => setRule(i, { ...rule, from: e.target.value || null })} aria-label={t('restriction.from')} />
                <span>–</span>
                <input type="time" value={rule.to ?? ''} onChange={(e) => setRule(i, { ...rule, to: e.target.value || null })} aria-label={t('restriction.to')} />
              </div>
            )}
            <div>
              <Button variant="link" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                {value.length > 1 ? t('restriction.removeRule') : t('restriction.clear')}
              </Button>
            </div>
          </fieldset>
        );
      })}
      <div>
        <Button variant="link" onClick={() => onChange([...value, { weekdays: WORKING_DAYS, from: null, to: null }])}>
          ＋ {t('restriction.addRule')}
        </Button>
      </div>
    </div>
  );
}

/** "⏰ Only Mon–Fri mornings", for the planner and the installer: a line, or a pill among others. Nothing without a restriction. */
export function RestrictionNote({ rules, pill = false }: { rules: PlanningRestrictionRule[] | null | undefined; pill?: boolean }) {
  const { t } = useI18n();
  const text = useDescribeRestriction()(rules);
  if (!text) return null;
  const content = `⏰ ${t('restriction.only', { text })}`;
  return pill ? (
    <span className="pill pill-restriction" title={t('restriction.title')}>
      {content}
    </span>
  ) : (
    <p className="tl-sub restriction-note" title={t('restriction.title')}>
      {content}
    </p>
  );
}

/** The project's restriction on its page, with a dialog to change it for those who may. */
export function ProjectRestriction({ projectId, rules, canEdit }: { projectId: string; rules: PlanningRestrictionRule[] | null | undefined; canEdit: boolean }) {
  const { t } = useI18n();
  const describe = useDescribeRestriction();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PlanningRestrictionRule[] | null>(null);
  const save = useMutation({
    mutationFn: (planningRestriction: PlanningRestrictionRule[]) => api.put(`/projects/${projectId}/planning-restriction`, { planningRestriction }),
    onSuccess: () => {
      setDraft(null);
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    },
  });
  return (
    <section aria-label={t('restriction.title')}>
      <dl className="stop-facts">
        <dt>{t('restriction.title')}</dt>
        <dd>
          {describe(rules) ?? t('restriction.any')}
          {canEdit && (
            <>
              {' '}
              <Button
                variant="link"
                onClick={() => {
                  save.reset();
                  setDraft(rules ?? []);
                }}
              >
                {t('restriction.edit')}
              </Button>
            </>
          )}
        </dd>
      </dl>
      {draft && (
        <Dialog title={t('restriction.title')} open onClose={() => setDraft(null)}>
          <div className="stack">
            <p className="muted">{t('restriction.intro')}</p>
            <RestrictionEditor value={draft} onChange={setDraft} />
            <ErrorMessage error={save.error} />
            <div className="actions">
              <Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
              <Button variant="primary" busy={save.isPending} disabled={!restrictionValid(draft)} onClick={() => save.mutate(draft)}>
                {t('restriction.save')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
