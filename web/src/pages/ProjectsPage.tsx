import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Page, Project, ProjectDetail } from '../api/types';
import { useUser } from '../auth/auth-context';
import { isImmo } from '../auth/roles';
import { MapView } from '../components/MapView';
import type { MapMarker } from '../components/map';
import { Button, Empty, ErrorMessage, Loading, StatusBadge, Tile } from '../components/ui';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import type { MessageKey } from '../i18n/messages';

type State = 'open' | 'closed' | 'all';

/** Job phases in which a job is still open: asked for, but not yet done and approved. */
const OPEN_PHASES = new Set(['REQUESTED', 'PLANNED', 'IN_PROGRESS', 'WORK_DONE']);

/**
 * The customer's projects (the office sees the same list): figures counted from the loaded projects,
 * a search, the list next to a map, and a summary on the right of the project that is picked.
 */
export function ProjectsPage() {
  const { t, label, date } = useI18n();
  const user = useUser();
  const config = useConfig();
  const navigate = useNavigate();
  const [state, setState] = useState<State>('open');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const projects = useInfiniteQuery({
    queryKey: ['projects', state, q],
    queryFn: ({ pageParam }) => api.get<Page<Project>>('/projects', { state, q, cursor: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = useMemo(() => projects.data?.pages.flatMap((p) => p.items) ?? [], [projects.data]);

  const counts = {
    active: rows.filter((p) => p.phase !== 'CLOSED').length,
    closing: rows.filter((p) => p.phase === 'CLOSING').length,
    noLocation: rows.filter((p) => p.phase !== 'CLOSED' && !p.location).length,
  };

  const markers: MapMarker[] = rows.flatMap((p) =>
    p.location ? [{ id: p.id, position: p.location, kind: 'pin' as const, selected: p.id === selected, title: formatAddress(p) }] : [],
  );

  const pick = useCallback((id: string) => {
    setSelected(id);
    document.getElementById(`project-row-${id}`)?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const close = useCallback(() => setSelected(null), []);
  const current = rows.find((p) => p.id === selected);

  return (
    <section className="projects">
      <div className="page-header">
        <h1>{t('projects.title')}</h1>
        {isImmo(user.role) && (
          <Button variant="primary" onClick={() => navigate('/projects/new')}>
            {t('projects.new')}
          </Button>
        )}
      </div>

      {!projects.isPending && (
        <div className="tiles">
          <Tile icon="🏠" value={counts.active} label={t('projects.tile.active')} hint={t('projects.tile.hint')} />
          <Tile icon="⏳" value={counts.closing} label={t('projects.tile.closing')} hint={t('projects.tile.hint')} />
          <Tile icon="📍" value={counts.noLocation} label={t('projects.tile.noLocation')} hint={t('projects.tile.hint')} attention={counts.noLocation > 0} />
        </div>
      )}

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
          role="search"
        >
          <input
            type="search"
            placeholder={t('projects.search')}
            aria-label={t('projects.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => setQ(search.trim())}
          />
        </form>
      </div>

      <ErrorMessage error={projects.error} />
      {projects.isPending ? (
        <Loading />
      ) : (
        <div className="projects-board">
          <div className="projects-list">
            {rows.length === 0 ? (
              <Empty>{t('projects.none')}</Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('projects.address')}</th>
                      <th>{t('common.status')}</th>
                      <th>{t('projects.purpose')}</th>
                      <th>{t('projects.created')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr
                        key={p.id}
                        id={`project-row-${p.id}`}
                        className={`clickable${p.id === selected ? ' selected' : ''}`}
                        aria-selected={p.id === selected}
                        onClick={() => setSelected(p.id)}
                      >
                        <td>
                          <button type="button" className="row-link" onClick={() => setSelected(p.id)}>
                            {formatAddress(p)}
                          </button>
                          {p.reference && <div className="muted small-text">{p.reference}</div>}
                        </td>
                        <td>
                          <StatusBadge row={config.row('project-statuses', p.statusId)} />
                        </td>
                        <td>{label(config.row('purposes', p.purposeId)?.label)}</td>
                        <td>{date(p.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="projects-foot">
              <span className="muted small-text">{t('projects.count', { n: rows.length })}</span>
              {projects.hasNextPage && (
                <Button onClick={() => projects.fetchNextPage()} busy={projects.isFetchingNextPage}>
                  {t('common.more')}
                </Button>
              )}
            </div>
          </div>
          <div className="projects-map">
            <MapView markers={markers} onMarkerClick={pick} className="map-fill" />
            {rows.length > 0 && markers.length === 0 && <p className="muted small-text">{t('projects.mapEmpty')}</p>}
          </div>
        </div>
      )}

      {current && <ProjectPanel project={current} onClose={close} />}
    </section>
  );
}

/** The project picked in the list or on the map: address, status, its advertising with each open task, and a link to the project. */
function ProjectPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const detail = useQuery({ queryKey: ['project', project.id], queryFn: () => api.get<ProjectDetail>(`/projects/${project.id}`) });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const jobPhase = (statusId: string) => config.row('job-statuses', statusId)?.phase ?? '';
  const ads = detail.data?.advertisements ?? [];
  const jobs = detail.data?.jobs ?? [];

  return (
    <aside className="stop-panel" aria-label={t('projects.panel')}>
      <div className="stop-panel-head">
        <div>
          <span className="muted small-text">{project.reference ?? t('projects.panel')}</span>
          <h2>{formatAddress(project)}</h2>
          <StatusBadge row={config.row('project-statuses', project.statusId)} />
        </div>
        <Button variant="ghost" className="small" onClick={onClose} aria-label={t('plan.close')}>
          ✕
        </Button>
      </div>

      <dl className="stop-facts">
        <dt>{t('projects.purpose')}</dt>
        <dd>{label(config.row('purposes', project.purposeId)?.label)}</dd>
        <dt>{t('projects.urgency')}</dt>
        <dd>{label(config.row('urgencies', project.urgencyId)?.label)}</dd>
        {!project.location && (
          <>
            <dt>{t('projects.location')}</dt>
            <dd>{t('projects.tile.noLocation')}</dd>
          </>
        )}
        {project.accessNotes && (
          <>
            <dt>{t('projects.accessNotes')}</dt>
            <dd className="prewrap">{project.accessNotes}</dd>
          </>
        )}
      </dl>

      <ErrorMessage error={detail.error} />
      {detail.isPending ? (
        <Loading />
      ) : (
        detail.data && (
          <>
            <h3>{t('projects.ads', { n: ads.length })}</h3>
            {ads.length === 0 ? (
              <p className="muted small-text">{t('ads.none')}</p>
            ) : (
              <ul className="plain stop-jobs">
                {ads.map((ad) => {
                  const open = jobs.filter((j) => j.advertisementId === ad.id && OPEN_PHASES.has(jobPhase(j.statusId))).at(-1);
                  return (
                    <li key={ad.id} className="stop-job">
                      <div className="stop-job-top">
                        <strong>{label(config.row('advertisement-types', ad.typeId)?.label)}</strong>
                        <StatusBadge row={config.row('advertisement-states', ad.stateId)} />
                      </div>
                      {open ? (
                        <div className="small-text">
                          {t('projects.openJob')}: {label(config.row('job-types', open.typeId)?.label)}{' '}
                          <StatusBadge row={config.row('job-statuses', open.statusId)} />
                          <div className="muted">
                            {open.plannedDate ? t('jobs.plannedFor', { date: date(open.plannedDate) }) : `${t('jobs.deadline')}: ${date(open.deadline)}`}
                          </div>
                        </div>
                      ) : (
                        <div className="muted small-text">{t('projects.noOpenJob')}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )
      )}

      <Link to={`/projects/${project.id}`} className="btn btn-primary">
        {t('projects.open')} →
      </Link>
    </aside>
  );
}
