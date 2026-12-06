import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Job, Page } from '../api/types';
import { Button, Empty, ErrorMessage, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { today } from '../dates';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

const FILTERS: Record<string, string> = {
  open: 'REQUESTED,PLANNED,IN_PROGRESS',
  toPlan: 'REQUESTED',
  review: 'WORK_DONE',
  toInvoice: 'ACCEPTED',
};

/** The office's list of work, by deadline. */
export function JobsPage() {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('open');
  const [now] = useState(today);

  const jobs = useInfiniteQuery({
    queryKey: ['jobs', filter],
    queryFn: ({ pageParam }) => api.get<Page<Job>>('/jobs', { phases: FILTERS[filter], cursor: pageParam, limit: 100 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = jobs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section>
      <div className="page-header">
        <h1>{t('jobs.title')}</h1>
      </div>
      <div className="toolbar">
        <div className="segmented" role="tablist">
          {Object.keys(FILTERS).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {t(`jobs.filter.${f}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>
      <ErrorMessage error={jobs.error} />
      {jobs.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('jobs.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('jobs.deadline')}</th>
                <th>{t('jobs.type')}</th>
                <th>{t('projects.address')}</th>
                <th>{t('projects.urgency')}</th>
                <th>{t('common.status')}</th>
                <th>{t('jobs.planned')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((j) => (
                <tr key={j.id} className={`clickable ${j.deadline < now && ['REQUESTED', 'PLANNED'].includes(j.phase) ? 'late' : ''}`} onClick={() => navigate(`/jobs/${j.id}`)}>
                  <td>{date(j.deadline)}</td>
                  <td>
                    <Link to={`/jobs/${j.id}`}>{label(config.row('job-types', j.typeId)?.label)}</Link>
                  </td>
                  <td>
                    {formatAddress(j.address)}
                    {!j.location && <span className="badge badge-warning">{t('jobs.noLocation')}</span>}
                  </td>
                  <td>{label(config.row('urgencies', j.urgencyId)?.label)}</td>
                  <td>
                    <StatusBadge row={config.row('job-statuses', j.statusId)} />
                  </td>
                  <td>{j.plannedDate ? date(j.plannedDate) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
