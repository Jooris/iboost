import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Job, Page } from '../api/types';
import { DEFAULT_PRESET, JOB_PHASES, parseIds, presetIds, readStoredFilter, storeFilter } from '../components/job-status-filter';
import { StatusFilter } from '../components/StatusFilter';
import { Button, Empty, ErrorMessage, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { today } from '../dates';
import { useI18n } from '../i18n/i18n-context';

/** The office's list of work, by deadline, filtered on the statuses in ?status=. */
export function JobsPage() {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [now] = useState(today);

  const statuses = config.list('job-statuses');
  const raw = params.get('status');
  const known = new Set(statuses.map((s) => s.id));
  // Ids no longer active in the configuration are dropped. Nothing chosen means every status.
  const selected = raw === null || !config.data ? null : parseIds(raw).filter((id) => known.has(id));

  const setStatus = (value: string) =>
    setParams(
      (p) => {
        p.set('status', value);
        return p;
      },
      { replace: true },
    );
  // Without ?status=, the last choice, else Open: written into the address so it can be shared.
  const fallback = raw === null && config.data ? (readStoredFilter() ?? presetIds(statuses, DEFAULT_PRESET).join(',')) : null;
  useEffect(() => {
    if (fallback !== null) setStatus(fallback);
  });
  useEffect(() => {
    if (raw !== null) storeFilter(raw);
  }, [raw]);
  const choose = (ids: string[]) => setStatus(ids.join(','));

  const jobs = useInfiniteQuery({
    queryKey: ['jobs', { statusIds: selected }],
    queryFn: ({ pageParam }) =>
      api.get<Page<Job>>('/jobs', {
        ...(selected?.length ? { statusIds: selected.join(',') } : { phases: JOB_PHASES.join(',') }),
        cursor: pageParam,
        limit: 100,
      }),
    enabled: selected !== null,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = jobs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section>
      <div className="page-header">
        <h1>{t('jobs.title')}</h1>
      </div>
      <div className="toolbar">{selected && <StatusFilter statuses={statuses} selected={selected} onChange={choose} />}</div>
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
