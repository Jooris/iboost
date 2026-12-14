import type { ReactNode } from 'react';
import { useConfig } from '../api/config';
import type { JobDetail } from '../api/types';
import { formatAddress } from '../format';
import { useI18n } from '../i18n/i18n-context';
import { CommentsLog } from './CommentsLog';
import { CallButtons } from './Contacts';
import { ProjectLink } from './DetailLink';
import { JobEventLog } from './JobEventLog';
import { StatusBadge } from './ui';

type Photo = JobDetail['photos'][number];

/** A job's head: its status, when, its type as the title and its address; `children` come under it (navigation, calls). */
export function JobHead({ job, heading: Heading = 'h1', children }: { job: JobDetail; heading?: 'h1' | 'h2'; children?: ReactNode }) {
  const { t, label, date } = useI18n();
  const config = useConfig();
  return (
    <header className="job-head">
      <div className="job-meta">
        <StatusBadge row={config.row('job-statuses', job.statusId)} />
        <span className="muted small">
          {job.plannedDate && `${t('jobs.plannedFor', { date: date(job.plannedDate) })} · `}
          {t('jobs.deadline')} {date(job.deadline)} · {t('jobs.minutes', { n: job.estimatedMinutes })}
        </span>
      </div>
      <Heading>{label(config.row('job-types', job.typeId)?.label)}</Heading>
      <p className="job-address">{formatAddress(job.address)}</p>
      {children}
    </header>
  );
}

/** What the job is about: the kind of advertisement, and the description. */
export function JobSign({ job }: { job: JobDetail }) {
  const { t, label } = useI18n();
  const config = useConfig();
  return (
    <div className="job-section">
      <h2>{t('job.sign')}</h2>
      <p>{label(config.row('advertisement-types', job.advertisementTypeId)?.label)}</p>
      {job.description && (
        <p className="job-note prewrap">
          {t('jobs.description')}: “{job.description}”
        </p>
      )}
    </div>
  );
}

/** What to take along and what to bring back. */
export function JobMaterials({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const out = job.items.filter((i) => i.direction === 'OUT');
  const back = job.items.filter((i) => i.direction === 'IN');
  const itemList = (items: JobDetail['items']) => items.map((i) => `${i.quantity}× ${i.name}${i.kind === 'TOOL' ? ` ${t('jobs.tool')}` : ''}`).join(', ');
  return (
    <div className="job-section">
      <h2>{t('jobs.materials')}</h2>
      {out.length > 0 && (
        <p>
          {t('jobs.bring')}: <strong>{itemList(out)}</strong>
        </p>
      )}
      {back.length > 0 && (
        <p>
          {t('jobs.bringBack')}: <strong>{itemList(back)}</strong>
        </p>
      )}
      {job.items.length === 0 && <p className="muted">{t('job.toolsOnly')}</p>}
    </div>
  );
}

/** The photos of a job, each opening full size; with `onRemove`, a remove button on those `canRemove` allows. `children` come last (an add button). */
export function JobPhotos({ photos, canRemove, onRemove, children }: { photos: Photo[]; canRemove?: (photo: Photo) => boolean; onRemove?: (photo: Photo) => void; children?: ReactNode }) {
  const { t, date, time } = useI18n();
  return (
    <div className="job-photos">
      {photos.map((p) => (
        <figure key={p.id}>
          <a href={p.url} target="_blank" rel="noreferrer">
            <img src={p.url} alt={t('jobs.photoAlt', { date: date(p.takenAt ?? p.createdAt) })} loading="lazy" />
          </a>
          <figcaption>
            {time(p.takenAt ?? p.createdAt)}
            {onRemove && canRemove?.(p) && (
              <button type="button" className="btn btn-link" onClick={() => onRemove(p)}>
                {t('common.remove')}
              </button>
            )}
          </figcaption>
        </figure>
      ))}
      {children}
    </div>
  );
}

/** The event log: every step with who did it, the remark and the photos of that step. */
export function JobHistory({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  return (
    <div className="job-section">
      <h2>{t('jobs.history')}</h2>
      <JobEventLog job={job} />
    </div>
  );
}

/**
 * A job at a glance, for the side panel of the planner: the head with the project and the call buttons,
 * the sign, the materials, the photos, the event log and the comments. Changing its status stays on the full page.
 */
export function JobSummary({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  return (
    <div className="job-summary">
      <JobHead job={job} heading="h2">
        <p className="small-text">
          <ProjectLink id={job.projectId}>🏠 {t('plan.stop.openProject')}</ProjectLink>
        </p>
        <CallButtons contacts={job.contacts} />
      </JobHead>
      <JobSign job={job} />
      <JobMaterials job={job} />
      <div className="job-section">
        <h2>{t('jobs.photos')}</h2>
        <JobPhotos photos={job.photos} />
        {job.photos.length === 0 && <p className="muted">{t('jobs.noPhotos')}</p>}
      </div>
      <JobHistory job={job} />
      <div className="job-section">
        <CommentsLog target={{ kind: 'job', id: job.id }} />
      </div>
    </div>
  );
}
