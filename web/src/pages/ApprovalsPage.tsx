import { useConfig } from '../api/config';
import { useUser } from '../auth/auth-context';
import { DecisionCard } from '../components/DecisionCard';
import { Button, Empty, ErrorMessage, Loading } from '../components/ui';
import { useI18n } from '../i18n/i18n-context';
import { useApprovals } from './approvals';

/** The immo company's inbox: finished, validated work waiting for their approval or rejection. */
export function ApprovalsPage() {
  const user = useUser();
  const { t, label, date } = useI18n();
  const config = useConfig();
  const { waiting, rows, jobs, error, loading } = useApprovals(user.role);

  return (
    <section className="readable">
      <div className="page-header">
        <div>
          <h1>{t('approvals.title')}</h1>
          <p className="muted">{t('approvals.intro')}</p>
        </div>
      </div>
      <ErrorMessage error={error} />
      {loading ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('approvals.none')}</Empty>
      ) : (
        <div className="stack">
          {rows.map((j) => {
            const auto = waiting.find((w) => w.status.id === j.statusId)?.auto;
            return (
              <DecisionCard
                key={j.id}
                job={j}
                meta={
                  <>
                    <span>{t('approvals.since', { date: date(j.statusChangedAt) })}</span>
                    {auto?.autoAfterWorkingDays != null && (
                      <span>{t('approvals.auto', { n: auto.autoAfterWorkingDays, status: label(config.row('job-statuses', auto.toStatusId)?.label).toLowerCase() })}</span>
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      )}
      {jobs.hasNextPage && (
        <Button onClick={() => jobs.fetchNextPage()} busy={jobs.isFetchingNextPage}>
          {t('common.more')}
        </Button>
      )}
    </section>
  );
}
