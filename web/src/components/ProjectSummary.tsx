import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { useConfig } from '../api/config';
import type { Advertisement, JobDetail, ProjectDetail } from '../api/types';
import { useI18n } from '../i18n/i18n-context';
import { CommentsLog } from './CommentsLog';
import { CallButtons } from './Contacts';
import { JobLink } from './DetailLink';
import { PriceTag } from './JobPriceView';
import { JobEventLog } from './JobEventLog';
import { MapView } from './MapView';
import { jobWhen, useProjectView, type ProjectView } from './project-view';
import { Empty, ErrorMessage, Loading, StatusBadge } from './ui';

/** The project's status, reference, purpose, kind of property and urgency, on one line. */
export function ProjectMeta({ project: p }: { project: ProjectDetail }) {
  const { t, label } = useI18n();
  const config = useConfig();
  return (
    <div className="meta">
      <StatusBadge row={config.row('project-statuses', p.statusId)} />
      {p.reference && <span>{p.reference}</span>}
      <span>{label(config.row('purposes', p.purposeId)?.label)}</span>
      <span>{label(config.row('real-estate-types', p.realEstateTypeId)?.label)}</span>
      <span>
        {t('projects.urgency')}: {label(config.row('urgencies', p.urgencyId)?.label).toLowerCase()}
      </span>
    </div>
  );
}

/** The advertisements of a project with their state, facts and open job; `actions` adds buttons under each one. */
export function AdList({ project: p, view, actions }: { project: ProjectDetail; view: ProjectView; actions?: (ad: Advertisement) => ReactNode }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  return (
    <>
      {p.advertisements.length === 0 && <Empty>{t('ads.none')}</Empty>}
      <ul className="plain ad-list">
        {p.advertisements.map((ad) => {
          const job = view.openJob(ad);
          const method = view.methodOf(ad);
          const facts = [
            method && label(method.label),
            label(config.row('ground-types', ad.groundTypeId ?? '')?.label),
            ad.widthCm && ad.heightCm ? t('detail.size', { w: ad.widthCm, h: ad.heightCm }) : '',
            ad.hasSignedSticker ? t('detail.stickerDone') : '',
          ].filter(Boolean);
          return (
            <li key={ad.id} className="ad-row" aria-label={view.adTitle(ad)}>
              <div className="ad-row-top">
                <strong>{view.adTitle(ad)}</strong>
                <StatusBadge row={config.row('advertisement-states', ad.stateId)} />
              </div>
              {facts.length > 0 && <div className="muted small-text">{facts.join(' · ')}</div>}
              {ad.placementNotes && <div className="quote">“{ad.placementNotes}”</div>}
              {job ? (
                <div className="small-text">
                  {t('projects.openJob')}: <JobLink id={job.id}>{label(config.row('job-types', job.typeId)?.label)}</JobLink>{' '}
                  <StatusBadge row={config.row('job-statuses', job.statusId)} />{' '}
                  <span className="muted">{jobWhen(job, view.jobPhase(job), t, date)}</span>
                  {job.price && <> · <PriceTag price={job.price} /></>}
                </div>
              ) : (
                <div className="muted small-text">{t('projects.noOpenJob')}</div>
              )}
              {actions?.(ad)}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * Every job of the project, newest change first, as a timeline; each one opens on its steps and photos.
 * With `limit`, only the newest ones and how many more there are.
 */
export function ProjectHistory({ project, adTitle, limit }: { project: ProjectDetail; adTitle: (adId: string) => string; limit?: number }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  const all = [...project.jobs].sort((a, b) => b.statusChangedAt.localeCompare(a.statusChangedAt));
  const jobs = limit === undefined ? all : all.slice(0, limit);
  return (
    <section aria-label={t('detail.history')}>
      <h2>{t('detail.history')}</h2>
      {jobs.length === 0 ? (
        <Empty>{t('detail.historyNone')}</Empty>
      ) : (
        <ol className="plain timeline">
          {jobs.map((j) => {
            const status = config.row('job-statuses', j.statusId);
            return (
              <li key={j.id} className="timeline-item">
                <i className="timeline-dot" style={status?.color ? { background: status.color } : undefined} aria-hidden="true" />
                <div className="timeline-head">
                  <JobLink id={j.id}>
                    <strong>{label(config.row('job-types', j.typeId)?.label)}</strong>
                  </JobLink>
                  <StatusBadge row={status} />
                  <PriceTag price={j.price} />
                </div>
                <div className="muted small-text">
                  {[adTitle(j.advertisementId), date(j.statusChangedAt), `${t('projects.urgency').toLowerCase()} ${label(config.row('urgencies', j.urgencyId)?.label).toLowerCase()}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {j.description && <div className="quote">“{j.description}”</div>}
                <JobSteps jobId={j.id} />
              </li>
            );
          })}
        </ol>
      )}
      {all.length > jobs.length && <p className="muted small-text">{t('panel.historyMore', { n: all.length - jobs.length })}</p>}
    </section>
  );
}

/** A job's event log (who did each step, remarks, photos); loaded only when opened. */
function JobSteps({ jobId }: { jobId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const detail = useQuery({ queryKey: ['job', jobId], queryFn: () => api.get<JobDetail>(`/jobs/${jobId}`), enabled: open });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('detail.steps')}</summary>
      <ErrorMessage error={detail.error} />
      {open && detail.isPending && <Loading />}
      {detail.data && <JobEventLog job={detail.data} />}
    </details>
  );
}

/** How many jobs the short history in the side panel shows. */
const SHORT_HISTORY = 5;

/**
 * A project at a glance, for the side panel of the planner: the customer, the status, the map, who to call,
 * the advertisements with their open job, the comments and the latest of its history.
 * Adding advertisements and approving work stay on the full page.
 */
export function ProjectSummary({ project: p, customer }: { project: ProjectDetail; customer?: string | null }) {
  const { t, label } = useI18n();
  const config = useConfig();
  const view = useProjectView(p);
  return (
    <div className="project-summary">
      {customer && <div className="muted">{customer}</div>}
      <ProjectMeta project={p} />
      {p.location ? <MapView markers={[{ position: p.location, kind: 'pin' }]} className="stop-panel-map" /> : <p className="alert alert-warning">{t('projects.noLocation')}</p>}
      {p.accessNotes && (
        <dl className="stop-facts">
          <dt>{t('projects.accessNotes')}</dt>
          <dd className="prewrap">{p.accessNotes}</dd>
        </dl>
      )}
      <CallButtons contacts={p.contacts} />
      <section aria-label={t('projects.ads', { n: view.onSite })}>
        <h2>{t('projects.ads', { n: view.onSite })}</h2>
        <AdList project={p} view={view} />
      </section>
      <CommentsLog
        target={{ kind: 'project', id: p.id }}
        jobs={p.jobs.map((j) => ({ id: j.id, name: `${label(config.row('job-types', j.typeId)?.label)} · ${view.adTitleOf(j.advertisementId)}` }))}
      />
      <ProjectHistory project={p} adTitle={view.adTitleOf} limit={SHORT_HISTORY} />
    </div>
  );
}
