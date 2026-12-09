import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { AdminUser, Job, JobDetail, NextStatus, Page } from '../api/types';
import { Button, Card, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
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
    <section>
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

/** One finished job: where, who, when, the photos, and the statuses the office may move it to. */
function ReviewCard({ job, installer }: { job: Job; installer: string | null }) {
  const { t, label, date, time } = useI18n();
  const config = useConfig();
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ['job', job.id], queryFn: () => api.get<JobDetail>(`/jobs/${job.id}`) });
  const next = useQuery({ queryKey: ['job', job.id, 'next'], queryFn: () => api.get<NextStatus[]>(`/jobs/${job.id}/next-statuses`) });
  const [choice, setChoice] = useState<NextStatus | null>(null);
  const [comment, setComment] = useState('');

  const change = useMutation({
    mutationFn: (s: { toStatusId: string; comment?: string }) => api.post(`/jobs/${job.id}/status`, { ...s, expectedFromStatusId: job.statusId }),
    onSuccess: () => {
      setChoice(null);
      setComment('');
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['job', job.id] });
      queryClient.invalidateQueries({ queryKey: ['project'] });
    },
  });
  const choose = (s: NextStatus) => (s.requiresComment ? setChoice(s) : change.mutate({ toStatusId: s.toStatusId }));

  const photos = detail.data?.photos ?? [];
  const title = `${label(config.row('job-types', job.typeId)?.label)} · ${label(config.row('advertisement-types', job.advertisementTypeId)?.label)}`;

  return (
    <Card
      aria-label={formatAddress(job.address)}
      title={<Link to={`/jobs/${job.id}`}>{title}</Link>}
      subtitle={
        <span className="meta">
          <StatusBadge row={config.row('job-statuses', job.statusId)} />
          <Link to={`/projects/${job.projectId}`}>{formatAddress(job.address)}</Link>
          <span>
            {t('review.installer')}: {installer ?? t('review.unknownInstaller')}
          </span>
          <span>
            {t('review.doneOn', { date: date(job.statusChangedAt) })} {time(job.statusChangedAt)}
          </span>
        </span>
      }
      actions={(next.data ?? []).map((s) => {
        const to = config.row('job-statuses', s.toStatusId);
        return (
          <Button
            key={s.toStatusId}
            variant={s.requiresComment ? 'danger' : 'primary'}
            busy={change.isPending && change.variables?.toStatusId === s.toStatusId}
            onClick={() => choose(s)}
          >
            {t('jobs.moveTo', { status: label(to?.label) })}
          </Button>
        );
      })}
    >
      <ErrorMessage error={change.error ?? detail.error ?? next.error} />
      {detail.isPending ? (
        <Loading />
      ) : photos.length === 0 ? (
        <Empty>{t('jobs.noPhotos')}</Empty>
      ) : (
        <div className="photos">
          {photos.map((p) => (
            <figure key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer">
                <img src={p.url} alt={t('jobs.photoAlt', { date: date(p.takenAt ?? p.createdAt) })} loading="lazy" />
              </a>
              <figcaption>
                {date(p.takenAt ?? p.createdAt)} {time(p.takenAt ?? p.createdAt)}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      <Dialog title={choice ? t('jobs.moveTo', { status: label(config.row('job-statuses', choice.toStatusId)?.label) }) : ''} open={!!choice} onClose={() => setChoice(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) change.mutate({ toStatusId: choice.toStatusId, comment });
          }}
        >
          <Field label={t('review.reason')}>
            <textarea rows={4} required value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <ErrorMessage error={change.error} />
          <div className="actions">
            <Button onClick={() => setChoice(null)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" busy={change.isPending}>
              {t('common.confirm')}
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
}
