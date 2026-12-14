import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import type { Absence, FullConfig, ScheduleRow } from '../../api/types';
import { SelectInput, TextInput } from '../../components/form';
import { Button, Card, Empty, ErrorMessage, Loading } from '../../components/ui';
import { useI18n } from '../../i18n/i18n-context';
import type { MessageKey } from '../../i18n/messages';
import { fullName, useInstallers } from './admin-shared';
import { TransferCard } from '../../components/TransferCard';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** An installer's weekly hours and absences: what the planner may use. */
export function SchedulesAdmin() {
  const { t } = useI18n();
  const installers = useInstallers();
  const [picked, setPicked] = useState<string | null>(null);
  const active = (installers.data ?? []).filter((u) => u.active);
  const installerId = picked ?? active[0]?.id ?? null;

  return (
    <section className="stack">
      <div className="page-header">
        <h1>{t('admin.schedules')}</h1>
      </div>
      <ErrorMessage error={installers.error} />
      {installers.isPending ? (
        <Loading />
      ) : active.length === 0 ? (
        <Empty>{t('schedules.noInstallers')}</Empty>
      ) : (
        <>
          <div className="toolbar filters">
            <SelectInput label={t('fleet.installer')} value={installerId} onChange={setPicked} required options={active.map((u) => ({ value: u.id, label: fullName(u) }))} />
          </div>
          {installerId && <WeekSchedule key={`w-${installerId}`} installerId={installerId} />}
          {installerId && <Absences key={`a-${installerId}`} installerId={installerId} />}
        </>
      )}
      <TransferCard section="schedules" />
    </section>
  );
}

function WeekSchedule({ installerId }: { installerId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const schedule = useQuery({ queryKey: ['schedule', installerId], queryFn: () => api.get<ScheduleRow[]>(`/installers/${installerId}/work-schedule`) });
  const settings = useQuery({ queryKey: ['config'], queryFn: () => api.get<FullConfig>('/config') });
  const [draft, setDraft] = useState<ScheduleRow[] | null>(null);
  const rows = draft ?? schedule.data ?? [];
  const save = useMutation({
    mutationFn: () => api.put<ScheduleRow[]>(`/installers/${installerId}/work-schedule`, rows),
    onSuccess: (saved) => {
      queryClient.setQueryData(['schedule', installerId], saved);
      setDraft(null);
    },
  });
  const s = settings.data?.settings;
  const start = String(s?.defaultWorkdayStart ?? '08:00');
  const end = String(s?.defaultWorkdayEnd ?? '16:30');
  const workingDays = (s?.workingWeekdays as number[] | undefined) ?? [1, 2, 3, 4, 5];
  const edit = (next: ScheduleRow[]) => setDraft([...next].sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime)));
  const setRow = (index: number, row: Partial<ScheduleRow>) => edit(rows.map((r, i) => (i === index ? { ...r, ...row } : r)));

  if (schedule.isPending) return <Loading />;
  return (
    <Card className="stack" title={t('schedules.week')} subtitle={rows.length === 0 ? t('schedules.defaultHours', { start, end, days: workingDays.map((d) => t(`weekday.${d}` as MessageKey)).join(', ') }) : undefined}>
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="week">
        {WEEKDAYS.map((d) => (
          <div key={d} className="week-day">
            <strong>{t(`weekday.${d}` as MessageKey)}</strong>
            {rows.map((r, i) =>
              r.weekday !== d ? null : (
                <div key={i} className="period">
                  <input type="time" value={r.startTime} onChange={(e) => setRow(i, { startTime: e.target.value })} required aria-label={t('schedules.from')} />
                  –
                  <input type="time" value={r.endTime} onChange={(e) => setRow(i, { endTime: e.target.value })} required aria-label={t('schedules.until')} />
                  <button type="button" className="icon-button" aria-label={t('common.remove')} onClick={() => edit(rows.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </div>
              ),
            )}
            <button type="button" className="btn btn-link" onClick={() => edit([...rows, { weekday: d, startTime: start, endTime: end }])}>
              + {t('schedules.addPeriod')}
            </button>
          </div>
        ))}
      </div>
      <ErrorMessage error={save.error} />
      <div className="actions">
        {draft && <Button onClick={() => setDraft(null)}>{t('common.cancel')}</Button>}
        {rows.length > 0 && <Button onClick={() => setDraft([])}>{t('schedules.useDefault')}</Button>}
        <Button type="submit" variant="primary" disabled={!draft} busy={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
    </Card>
  );
}

function Absences({ installerId }: { installerId: string }) {
  const { t, date } = useI18n();
  const queryClient = useQueryClient();
  const [from] = useState(() => new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10));
  const absences = useQuery({ queryKey: ['absences', installerId], queryFn: () => api.get<Absence[]>(`/installers/${installerId}/absences?from=${from}`) });
  const [startDate, setStart] = useState('');
  const [endDate, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['absences', installerId] });
  const add = useMutation({
    mutationFn: () => api.post(`/installers/${installerId}/absences`, { startDate, endDate: endDate || startDate, reason: reason.trim() || null }),
    onSuccess: () => {
      setStart('');
      setEnd('');
      setReason('');
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (a: Absence) => api.delete(`/installers/${installerId}/absences/${a.id}`), onSuccess: refresh });

  return (
    <Card className="stack" title={t('schedules.absences')} subtitle={t('schedules.absencesAbout')}>
      {absences.isPending ? (
        <Loading />
      ) : (absences.data ?? []).length === 0 ? (
        <Empty>{t('schedules.noAbsences')}</Empty>
      ) : (
        <table className="table compact">
          <tbody>
            {(absences.data ?? []).map((a) => (
              <tr key={a.id}>
                <td>
                  {date(a.startDate)}
                  {a.endDate !== a.startDate && ` – ${date(a.endDate)}`}
                </td>
                <td>{a.reason}</td>
                <td className="num">
                  <Button variant="link" onClick={() => remove.mutate(a)}>
                    {t('common.remove')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="row align-end"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <TextInput label={t('schedules.from')} type="date" value={startDate} onChange={setStart} required />
        <TextInput label={t('schedules.until')} type="date" value={endDate} onChange={setEnd} hint={t('schedules.untilHint')} />
        <TextInput label={t('schedules.reason')} value={reason} onChange={setReason} maxLength={200} />
        <Button type="submit" busy={add.isPending}>
          {t('common.add')}
        </Button>
      </form>
      <ErrorMessage error={absences.error ?? add.error ?? remove.error} />
    </Card>
  );
}
