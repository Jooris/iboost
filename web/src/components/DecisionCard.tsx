import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Job, JobDetail, NextStatus } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { PriceTag } from './JobPriceView';
import { Button, Card, Dialog, Empty, ErrorMessage, Field, Loading, StatusBadge } from './ui';

/**
 * A job waiting for someone's decision (the office's review, the customer's approval): where,
 * its status, the photos, and a button per status the user may move it to. A status that needs
 * a comment asks for the reason first. `meta` adds what the page wants to say about the job.
 */
export function DecisionCard({ job, meta }: { job: Job; meta?: ReactNode }) {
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
          {meta}
          <PriceTag price={detail.data?.price} />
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
