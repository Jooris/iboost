import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { AdminUser, Job, Page } from '../api/types';
import { DecisionCard } from '../components/DecisionCard';
import { Button, Empty, ErrorMessage, Loading } from '../components/ui';
import { useI18n } from '../i18n/i18n-context';

/** The status an installer sets when the work is done; the office reviews jobs in it. */
const FINISHED = 'FINISHED';

/** The office checks finished work, with the installer's photos, and validates or rejects it. */
export function ReviewPage() {
  const { t } = useI18n();
  const config = useConfig();
  const finished = config.list('job-statuses').find((s) => s.code === FINISHED);
  const statusId = finished?.id;

  const jobs = useInfiniteQuery({
    queryKey: ['jobs', 'review', statusId],
    queryFn: ({ pageParam }) => api.get<Page<Job>>('/jobs', { phases: 'WORK_DONE', statusId, cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!statusId,
  });
  const installers = useQuery({
    queryKey: ['users', 'INSTALLER'],
    queryFn: () => api.get<AdminUser[]>('/users', { role: 'INSTALLER' }),
    staleTime: 10 * 60_000,
  });
  const installerName = (id: string | null) => {
    const u = id ? installers.data?.find((i) => i.id === id) : undefined;
    return u ? `${u.firstName} ${u.lastName}` : null;
  };
  const rows = (jobs.data?.pages.flatMap((p) => p.items) ?? []).filter((j) => j.statusId === statusId);

  return (
    <section className="readable">
      <div className="page-header">
        <div>
          <h1>{t('review.title')}</h1>
          <p className="muted">{t('review.intro')}</p>
        </div>
      </div>
      <ErrorMessage error={config.error ?? jobs.error} />
      {config.isPending || (statusId && jobs.isPending) ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('review.none')}</Empty>
      ) : (
        <div className="stack">
          {rows.map((j) => (
            <ReviewCard key={j.id} job={j} installer={installerName(j.assignedInstallerId)} />
          ))}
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

/** One finished job, with who did it and when. */
function ReviewCard({ job, installer }: { job: Job; installer: string | null }) {
  const { t, date, time } = useI18n();
  return (
    <DecisionCard
      job={job}
      meta={
        <>
          <span>
            {t('review.installer')}: {installer ?? t('review.unknownInstaller')}
          </span>
          <span>
            {t('review.doneOn', { date: date(job.statusChangedAt) })} {time(job.statusChangedAt)}
          </span>
          {job.materialDeviates && <span className="badge badge-warning">{t('used.deviates')}</span>}
        </>
      }
    />
  );
}
