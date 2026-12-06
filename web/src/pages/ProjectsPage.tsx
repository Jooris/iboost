import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Page, Project } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isImmo } from '../auth/roles';
import { Button, Empty, ErrorMessage, Loading, StatusBadge } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

type State = 'open' | 'closed' | 'all';

export function ProjectsPage() {
  const { t, label, date } = useI18n();
  const user = useUser();
  const config = useConfig();
  const navigate = useNavigate();
  const [state, setState] = useState<State>('open');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');

  const projects = useInfiniteQuery({
    queryKey: ['projects', state, q],
    queryFn: ({ pageParam }) => api.get<Page<Project>>('/projects', { state, q, cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = projects.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section>
      <div className="page-header">
        <h1>{t('projects.title')}</h1>
        {isImmo(user.role) && (
          <Button variant="primary" onClick={() => navigate('/projects/new')}>
            {t('projects.new')}
          </Button>
        )}
      </div>
      <div className="toolbar">
        <div className="segmented" role="tablist">
          {(['open', 'closed', 'all'] as State[]).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={state === s} className={state === s ? 'active' : ''} onClick={() => setState(s)}>
              {t(`projects.state.${s}` as MessageKey)}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search.trim());
          }}
          className="search"
        >
          <input type="search" placeholder={t('projects.search')} value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setQ(search.trim())} />
        </form>
      </div>
      <ErrorMessage error={projects.error} />
      {projects.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{t('projects.none')}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('projects.address')}</th>
                <th>{t('projects.reference')}</th>
                <th>{t('projects.purpose')}</th>
                <th>{t('common.status')}</th>
                <th>{t('projects.created')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                  <td>
                    <Link to={`/projects/${p.id}`}>{formatAddress(p)}</Link>
                  </td>
                  <td>{p.reference}</td>
                  <td>{label(config.row('purposes', p.purposeId)?.label)}</td>
                  <td>
                    <StatusBadge row={config.row('project-statuses', p.statusId)} />
                  </td>
                  <td>{date(p.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {projects.hasNextPage && (
        <Button onClick={() => projects.fetchNextPage()} busy={projects.isFetchingNextPage}>
          {t('common.more')}
        </Button>
      )}
    </section>
  );
}
