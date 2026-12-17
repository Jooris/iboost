import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, api } from '../api/client';
import type { PlanEditResult, PlanEditWarning, PlanningMove } from '../api/types';
import { useI18n } from '../i18n/i18n-context';

/** A change by hand: move a stop or plan open jobs (POST /planning/moves), or take a stop out (DELETE /planning/stops/:id). */
export type PlanEdit = { kind: 'move'; move: PlanningMove } | { kind: 'unplan'; routeStopId: string };

/** The warnings of a 409 answer to a change by hand; null for any other error (a real refusal). */
export function editWarnings(error: unknown): PlanEditWarning[] | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const warnings = (error.body as { warnings?: unknown } | null)?.warnings;
  return Array.isArray(warnings) && warnings.length > 0 ? (warnings as PlanEditWarning[]) : null;
}

const send = (edit: PlanEdit, force: boolean) =>
  edit.kind === 'move'
    ? api.post<PlanEditResult>('/planning/moves', force ? { ...edit.move, force: true } : edit.move)
    : api.delete<PlanEditResult>(`/planning/stops/${edit.routeStopId}${force ? '?force=true' : ''}`);

/**
 * Sends changes by hand. With warnings the API saves nothing and answers 409: `confirm` then holds the change and
 * its warnings, for the planner to send it again with force or to leave it. After a save, the plans and jobs are fetched again.
 */
export function usePlanEdits(onSaved: (edit: PlanEdit, result: PlanEditResult) => void) {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<{ edit: PlanEdit; warnings: PlanEditWarning[] } | null>(null);
  const mutation = useMutation({
    mutationFn: ({ edit, force }: { edit: PlanEdit; force: boolean }) => send(edit, force),
    onSuccess: (result, { edit }) => {
      setConfirm(null);
      queryClient.invalidateQueries({ queryKey: ['day-plans'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['job'] });
      onSaved(edit, result);
    },
    onError: (error, { edit, force }) => {
      const warnings = force ? null : editWarnings(error);
      if (warnings) setConfirm({ edit, warnings });
    },
  });
  const warned = editWarnings(mutation.error) !== null;
  return {
    run: (edit: PlanEdit) => mutation.mutate({ edit, force: false }),
    busy: mutation.isPending,
    /** A refusal to show on the page (not the warnings, which go in the dialog). */
    error: confirm || warned ? null : mutation.error,
    confirm,
    /** A refusal of the forced change, for the dialog. */
    confirmError: confirm && !warned ? mutation.error : null,
    force: () => confirm && mutation.mutate({ edit: confirm.edit, force: true }),
    cancel: () => {
      setConfirm(null);
      mutation.reset();
    },
  };
}

/** Plain sentences for a warning; a published-plan warning gives one per plan. */
export function useWarningLines(nameOf: (installerId: string) => string, jobName: (jobId: string) => string) {
  const { t, date } = useI18n();
  const short = (d: string) => date(d, { day: 'numeric', month: 'numeric' });
  return (w: PlanEditWarning): string[] => {
    if (w.code === 'PUBLISHED_PLAN') {
      return w.plans.map((p) => t('plan.warning.PUBLISHED_PLAN', { name: nameOf(p.installerId), date: date(p.date, { weekday: 'long', day: 'numeric', month: 'numeric' }) }));
    }
    const name = nameOf(w.installerId);
    switch (w.code) {
      case 'DAY_TOO_LONG':
        return [t('plan.warning.DAY_TOO_LONG', { name, minutes: w.minutesLate })];
      case 'VAN_OVER_CAPACITY': {
        const excess = [w.excessLiters > 0 && `${Math.ceil(w.excessLiters)} l`, w.excessKg > 0 && `${Math.ceil(w.excessKg)} kg`].filter(Boolean).join(', ');
        return [t('plan.warning.VAN_OVER_CAPACITY', { name, excess })];
      }
      case 'RESTRICTION':
        return [t('plan.warning.RESTRICTION', { job: jobName(w.jobId) })];
      case 'DEADLINE':
        return [t('plan.warning.DEADLINE', { job: jobName(w.jobId), days: w.daysLate, deadline: short(w.deadline) })];
      default:
        return [t(`plan.warning.${w.code}`, { name, date: short(w.date) })];
    }
  };
}
