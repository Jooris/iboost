import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../../api/client';
import type { NightlyAction, NightlyJob, NightlyRun } from '../../api/types';
import { Button, Card, Chip, Empty, ErrorMessage, Loading } from '../../components/ui';
import { euros } from '../../format';
import { useI18n } from '../../i18n/i18n-context';
import { fullName } from './admin-shared';

const JOBS: NightlyJob[] = ['PUBLISH_PLANS', 'RETURN_OPEN_WORK', 'CHECK_PAYMENTS'];

/** The nightly jobs: what each does, the last run, running one now, and the log of every run with what it did. */
export function NightlyAdmin() {
  const { t, date, time } = useI18n();
  const queryClient = useQueryClient();
  const runs = useQuery({ queryKey: ['nightly-runs'], queryFn: () => api.get<NightlyRun[]>('/nightly-runs') });
  const run = useMutation({
    mutationFn: (job: NightlyJob) => api.post<NightlyRun>('/nightly-runs', { job }),
    // A run changes plans, jobs and payments.
    onSuccess: () => queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }),
  });
  const when = (at: string) => `${date(at, { day: 'numeric', month: 'short', year: 'numeric' })} ${time(at)}`;

  return (
    <section className="stack">
      <div className="page-header">
        <h1>{t('admin.nightly')}</h1>
      </div>
      <p className="muted">{t('nightly.intro')}</p>
      <ErrorMessage error={runs.error ?? run.error} />
      <div className="nightly-jobs">
        {JOBS.map((job) => {
          const last = runs.data?.find((r) => r.job === job);
          return (
            <Card
              key={job}
              title={t(`nightly.job.${job}`)}
              actions={
                <Button className="small" busy={run.isPending && run.variables === job} disabled={run.isPending} onClick={() => run.mutate(job)}>
                  {t('nightly.runNow')}
                </Button>
              }
            >
              <p className="muted">{t(`nightly.jobIntro.${job}`)}</p>
              <p>{last ? <>{t('nightly.lastRun', { when: when(last.startedAt) })} <RunStatus run={last} /></> : t('nightly.neverRan')}</p>
            </Card>
          );
        })}
      </div>

      <h2>{t('nightly.log')}</h2>
      {runs.isPending ? (
        <Loading />
      ) : (runs.data ?? []).length === 0 ? (
        <Empty>{t('nightly.noRuns')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table nightly-log">
            <thead>
              <tr>
                <th>{t('nightly.col.started')}</th>
                <th>{t('nightly.col.job')}</th>
                <th>{t('common.status')}</th>
                <th>{t('nightly.col.by')}</th>
                <th>{t('nightly.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {runs.data!.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.startedAt)}</td>
                  <td>{t(`nightly.job.${r.job}`)}</td>
                  <td>
                    <RunStatus run={r} />
                  </td>
                  <td>{r.startedBy ? fullName(r.startedBy) : t('nightly.scheduled')}</td>
                  <td>
                    {r.error && <p className="danger-text">{r.error}</p>}
                    {r.actions.length === 0 ? (
                      !r.error && <span className="muted">{t('nightly.nothingToDo')}</span>
                    ) : (
                      <ul className="plain nightly-actions">
                        {r.actions.map((a, i) => (
                          <li key={i}>
                            <ActionText action={a} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RunStatus({ run }: { run: NightlyRun }) {
  const { t } = useI18n();
  return <Chip tone={run.status === 'OK' ? 'on' : run.status === 'FAILED' ? 'off' : 'wait'}>{t(`nightly.status.${run.status}`)}</Chip>;
}

function ActionText({ action: a }: { action: NightlyAction }) {
  const { t, date } = useI18n();
  const day = (d: string) => date(d, { weekday: 'short', day: 'numeric', month: 'short' });
  switch (a.kind) {
    case 'PLAN_PUBLISHED':
      return <Link to={`/planning?date=${a.date}`}>{t('nightly.action.PLAN_PUBLISHED', { installer: a.installer, date: day(a.date), n: a.jobs })}</Link>;
    case 'DAY_CLOSED':
      return <Link to={`/planning?date=${a.date}&changes=1`}>{t('nightly.action.DAY_CLOSED', { installer: a.installer, date: day(a.date), n: a.returnedJobs })}</Link>;
    case 'STATEMENT_READ':
      return <>{t('nightly.action.STATEMENT_READ', { ...a })}</>;
    case 'STATEMENT_FAILED':
      return <span className="danger-text">{t('nightly.action.STATEMENT_FAILED', { ...a })}</span>;
    case 'PAYMENT_OK':
      return <>{t('nightly.action.PAYMENT_OK', { invoice: a.invoiceNumber ?? '?', company: a.company ?? '?', amount: euros(a.amountCents) })}</>;
    case 'PAYMENT_DEVIATING':
      return (
        <span className="danger-text">
          {t('nightly.action.PAYMENT_DEVIATING', { invoice: a.invoiceNumber ?? '?', company: a.company ?? '?', amount: euros(a.amountCents), paid: euros(a.paidCents), total: euros(a.totalCents) })}
        </span>
      );
    case 'PAYMENT_UNMATCHED':
      return <>{t('nightly.action.PAYMENT_UNMATCHED', { amount: euros(a.amountCents), counterparty: a.counterparty ?? '?', communication: a.communication ?? '' })}</>;
    case 'ERROR':
      return <span className="danger-text">{t('nightly.action.ERROR', { ...a })}</span>;
  }
}
